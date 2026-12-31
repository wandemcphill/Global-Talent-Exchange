# GTEX — TypeScript V2 Prototype (`gtex-possession-2`) Mechanics Extraction & Quarantine Plan

## Archive Snapshot Guarantee (Recoverability Before Any Quarantine)

Before extracting, porting, or quarantining any part of the disconnected root TypeScript V2 prototype (`src/`, `server.ts`, root `public/`), an immutable annotated Git tag was created and pushed to `origin`:

- **Archive Tag:** `archive/v2-ts-prototype-20261231`
- **Target Commit:** `0c36ea6` (`main` pre-port baseline)
- **Covered Surfaces:**
  - `src/engine/match/footballMatchEngine.ts` (2,248 lines — continuous 20Hz `gtex-possession-2` engine)
  - `src/engine/match/matchHighlightDirector.ts` (highlight package & clip framing)
  - `src/engine/match/liveCommentaryEngine.ts` (deterministic commentary templates)
  - `src/lib/3d/scenes/MatchPitch3DScene.ts` (1,198 lines — standalone 3D scene & overhead nameplates)
  - `src/lib/3d/assets/gtexGlbLoader.ts` & `assetManifest.ts` (HOLD clip filter & Meshopt loader patterns)
  - `server.ts` (438 lines — standalone Vite/Express shell)
  - Root `public/` (`43.60 MB` duplicate asset tree)

> **Quarantine Policy:** Root `src/`, `server.ts`, and root `public/` are **NOT deleted** in this stage. They remain intact and recoverable until every selected mechanic below has been ported into Python (`backend/app/match_engine/`) and React (`frontend/react-shell/`), validated by automated tests, and explicitly approved for quarantine in Stage 5.

---

## Mechanics Extracted for Porting into Authoritative Python Engine (`backend/app/match_engine/`)

| Mechanic | Source in `src/engine/match/footballMatchEngine.ts` | Target in Python Backend (`backend/app/match_engine/`) | Port Notes & Authority Guardrails |
| --- | --- | --- | --- |
| **Continuous 22-Player Kinematic Solver** | `updateAllPlayers(dt)` (L546–927) | `backend/app/match_engine/simulation/continuous_engine.py` | Decouple internal physics step (`dt = 0.05s`, 20Hz, configurable via `GTE_SIMULATION_PHYSICS_DT_SECONDS`) from broadcast cadence (`1` match-min per `5–10s`). Smooth exponential accel/decel blending (`1 - exp(-7.5*dt)` / `exp(-9.0*dt)`), `10.6 m/s` physical anti-teleport cap, action locks during dives/tackles/falls, backpedaling defenders facing ball, soft pairwise separation (`<1.35m`) with ball-carrier weight priority (`15%` carrier / `85%` non-carrier). |
| **Individual Stamina & Fatigue Physics** | `updateAllPlayers` (L765–836) & `resolveBallDecisions` (L947–958) | `backend/app/match_engine/simulation/continuous_engine.py` & `live_execution.py` | Per-player `stamina_pct` (`12..100`) drained by sprint (`0.58/s`), jog (`0.22/s`), walk (`0.05/s`), scaled by team `pressing` + `tempo` load and divided by individual stamina resistance (`0.6 + (stamina/100)*0.9`). Piecewise speed multiplier (`1.0` above `65%`, `0.78..1.0` on `35..65%`, `0.56..0.78` below `35%`), technical composure multiplier (`0.58..1.0`), `+7%` halftime recovery, and fatigue-aware autonomous substitutions restoring `100%` stamina for fresh substitutes. |
| **Formation-Aware Anchors & Role Off-Ball Intelligence** | `FORMATION_ANCHORS` (L41–107), `updateAllPlayers` (L654–760) | `backend/app/match_engine/simulation/continuous_engine.py` | Extend anchor library across `4-3-3`, `4-2-3-1`, `3-5-2`, `5-4-1`, `4-4-2`, `5-3-2`, `3-4-3`. Shift defensive block visibly by `defensive_line` (`±16m`), `mentality` (`±11m`), and `width` (`0.68..1.26×`). Role-specific off-ball intents: `overlap_run` (fullbacks/wingers), `decoy_run` (strikers timing shoulder of opponent's second-last defender), `support_triangle` (midfield rondo around carrier), `press_ball` (1st + 2nd pressing trigger when `pressing >= 65`), `mark_channel`, `breakaway_drive`, `gk_cone`. |
| **3D Ball Physics + Swept Collision + Magnus Curve** | `stepBallPhysics(dt)` (L1515–1744) | `backend/app/match_engine/simulation/continuous_engine.py` & `ball_physics.py` | Explicit 3D velocity integration (`g = 14.5 m/s²`, bounce restitution `0.48`, turf drag `exp(-1.9*dt)`, air drag `exp(-0.35*dt)`), **plus Magnus lateral curve acceleration from `ball.spin`** (fixing V2's visual-only spin), **swept segment closest-point collision** preventing fast-shot tunneling past defenders and goalkeepers, defender box shot blocks, and woodwork post/crossbar rebounds. |
| **Passing, Shooting, Tackles & Goalkeeper Synergy** | `resolveBallDecisions` (L929–1412) + existing Python `football_intelligence.py` & `goalkeeper_ai.py` | `backend/app/match_engine/simulation/continuous_engine.py` | Combine V2's continuous breakaway/pass/shot/tackle duel scoring with GTEX's **superior existing Python capabilities**: 2D passing-lane defender occlusion (`football_intelligence.py`) and 3D goalkeeper parry/rebound/punch/tip-for-corner outcomes (`goalkeeper_ai.py`), avoiding V2's clean-catch-only save limitation. |
| **Complete Football Laws & Set Pieces** | Existing Python `event_generator.py`, `offside_var.py`, `set_pieces` + V2 penalties/red-cards | `backend/app/match_engine/simulation/continuous_engine.py` | Implement full rules **missing in V2**: corners (in-swinging/out-swinging + short corners), direct & indirect free kicks, real throw-ins (replacing V2's sideline bounce), Law 11 open-play offside whistle + VAR review, fouls, yellow/second-yellow/red cards (sent-off player exits pitch; 10-man spacing), penalties, injuries, up to 5 substitutions, stoppage time, and extra time / penalty shootouts. |
| **Minute-by-Minute xG & Momentum Timeline** | `rollXgTimelineToMinute`, `recordEvent` (L2082–2246) | `backend/app/match_engine/simulation/continuous_engine.py` | Deterministic Opta-style shot xG (`0.03..0.44` open play, `0.76` penalty), per-minute cumulative xG + territorial momentum curve, and authoritative replay frames shared identically across 2D, 3D, Flutter, and spectator streams. |

---

## Visual / Client Mechanics Extracted for Future Porting into `frontend/react-shell/`

1. **HOLD Animation Clip Governance (`src/lib/3d/assets/gtexGlbLoader.ts:18-23`):**
   - Explicitly blocks the 4 unverified Unity-retargeted clips (`Gtex_Dribble_Run`, `Gtex_Strike`, `Gtex_Standing_Tackle`, `Gtex_Slump`) until commercial EULA rights are confirmed, remapping those states to verified Adobe Mixamo clips already present in `gtex_mixamo_clips.glb` while preserving existing Mixamo footballer and Ara staff GLB files untouched.
2. **Projected Overhead Broadcast Nameplates (`src/lib/3d/scenes/MatchPitch3DScene.ts` + `playerNameplateSelector.ts`):**
   - Selects at most 5 contextually relevant players (carrier, receiver/nearest presser, shooter, keeper) for crisp projected HUD labels with live stamina bars (candidate for Stage 4 visual polish).
3. **Spring-Damped Goal Net Ripples & Zero-SVG Canvas HUD (`src/lib/3d/scenes/MatchPitch3DScene.ts`):**
   - Lightweight vertex displacement on goal impact and Canvas2D momentum/shot-map widgets matching GTEX's Zero-SVG policy (candidate for Stage 4).

---

## Explicitly Rejected Mechanics (NEVER Port)

- **Browser-authoritative match execution & outcome generation:** The React client MUST NEVER compute match winners, scores, stats, or economic rewards.
- **Fabricated local `rcpt-*` receipts & client wallet crediting:** All match settlement, economy, and ledger updates remain exclusively in FastAPI (`CanonicalLiveExecutionService` + Postgres).
- **Sideline bounce throw-in shortcut, clean-catch-only GK saves, and zero-corner simplification:** Replaced by full authoritative football rules in Python.
- **Stale 65-clip `public/models/footballer/gtex_mixamo_clips.glb` copy:** Production retains `frontend/react-shell/public/models/footballer/gtex_mixamo_clips.glb` (72 approved Mixamo clips + 4 HOLD-gated clips) and Ara staff GLBs.

---

## Staged Quarantine Checklist (Gate for Stage 5)

Root `src/`, `server.ts`, and root `public/` may only be quarantined after ALL of the following are verified green:
1. Archive tag `archive/v2-ts-prototype-20261231` verified present on `origin`.
2. Authoritative Python continuous 22-player engine (`backend/app/match_engine/simulation/continuous_engine.py`) passes deterministic seeded replay, tactical differentiation, stamina/fatigue, full rules/set-pieces, and statistical calibration tests.
3. 2D, 3D, Flutter, and spectator clients consume the unified server-authoritative match state and Redis Streams event log.
4. Explicit user approval is granted before quarantining root prototype files.
