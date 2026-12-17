# GTEX — Football Gameplay Gap Analysis (Phase 0)

**Audited Commit:** `06afecd69dce5732da966b3fa13ae5bc909936a8` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`, `main`)  
**Revision:** `1.1` (Phase 0 Remediation & Authorisation Gate Pass — 2026-12-17)  
**Audited Modules:**
- Backend Match Engine: `backend/app/match_engine/simulation/` (`event_generator.py` 3,849L, `possession_chain.py` 865L, `decision_ai.py` 331L, `squad_shape.py` 401L, `ball_physics.py` 338L, `models.py` 608L, `live_execution.py` 1,527L, `strength.py` 481L, `offside_var.py` 664L), `backend/app/match_engine/services/match_simulation_service.py` (695L)
- Spatial Synthesis: `backend/app/services/authoritative_spatial_simulation.py` (1,347L)
- React 3D Broadcast: `frontend/react-shell/src/lib/3d/broadcast/` (`MatchPitchLiveScene.tsx` 2,133L, `SpatialInterpolator.ts`, `MixamoKitFootballer.ts` 850L, `FootballAnimationStateMachine.ts`, `CameraDirector.ts`, `StadiumArenaEnvironment.ts`, `BroadcastOverlayHUD.tsx`, `spectatorContract.ts` 527L)
- React 2D Pitch: `frontend/react-shell/src/match2d/` (`OrthographicPitch.tsx`, `matchStateAdapter.ts`, `playerRig.ts`, `bakedAtlas.ts`)

---

## Revision History

| Version | Date | Summary of Changes |
| :---: | :--- | :--- |
| `1.0` | 2026-12-17 | Initial audit of match engine simulation, spatial steering, fatigue, Mixamo rig/clips, computer opponents, and broadcast parity against `559abe7`. |
| `1.1` | 2026-12-17 | Updated baseline SHA to `06afecd69dce5732da966b3fa13ae5bc909936a8`; added strict 4-tier evidence classification table (`CODE PRESENT` / `AUTOMATED TESTED` / `END-TO-END VERIFIED` / `PRODUCTION VERIFIED` / `NOT VERIFIED`) for all gameplay domains; separated the 65 verified Mixamo clips from the 4 Unity-retargeted clips (`Gtex_Dribble_Run`, `Gtex_Strike`, `Gtex_Standing_Tackle`, `Gtex_Slump`) inside `gtex_mixamo_clips.glb` and noted the purchased mesh licence verification hold; aligned Phase 4 matchday presentation with the reusable `GtexCinematicDirector` introduced by Phase 4 and immediate per-phase backend/hub integration. |

---

## 1. Gameplay Evidence Classification (Strict 4-Tier Audit)

No gameplay feature is marked "complete" merely because source code or endpoints exist. Classifications match `GTEX_IMMERSIVE_WORLD_MASTER_AUDIT.md` (Rev `1.1`):

| Gameplay Capability | Highest Verified Level | Automated Evidence | Live E2E / Production Evidence | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Authoritative Event & Possession Engine** | **`AUTOMATED TESTED`** | 53 match/live test files (`backend/tests/match_engine/`, `test_possession_chain_behaviour.py`, `test_live_match_router.py`) | E2E 90' browser playthrough: **`NOT VERIFIED`** · Prod: **`NOT VERIFIED`** | Strong authoritative core; needs Phase 2 steering & fatigue upgrades. |
| **22-Player Off-Ball Movement & Tactical Geometry** | **`AUTOMATED TESTED` (Static Anchor Baseline Only)** — Genuine 22-player off-ball AI: **`NOT VERIFIED` / MISSING** | `test_authoritative_spatial_simulation.py` | E2E: **`NOT VERIFIED`** · Prod: **`NOT VERIFIED`** | Static 90/10 ball blend (`_shift_toward_block`); fails FM23-class bar. |
| **Individual Player Stamina & Exhaustion** | **`CODE PRESENT` (Fields Stubbed Only)** — Individual runtime enforcement: **`NOT VERIFIED` / MISSING** | `possession_chain.py` uses team scalar only; **0** fatigue references in `decision_ai.py`, `squad_shape.py`, `ball_physics.py` | E2E: **`NOT VERIFIED`** · Prod: **`NOT VERIFIED`** | Critical Phase 2 deliverable; must connect to persistent squad fitness. |
| **2D & 3D Broadcast Renderers (`MatchCenter.tsx`)** | **`AUTOMATED TESTED`** (Isolated scene snapshots only) | `MatchPitchLiveScene.test.tsx`, `BroadcastOverlayHUD.test.tsx`, `match2d/*.test.ts` | Isolated `/visual-review` scenes checked; full 90' live match E2E: **`NOT VERIFIED`** · Prod: **`NOT VERIFIED`** | Contains inline `<svg>` violations (`MatchCenter.tsx`, `MatchTimelineScrubber.tsx`) and split 26-bone vs 65-bone rigs. |
| **Computer Opponents (GTEX Challenge Matches)** | **`CODE PRESENT` / `AUTOMATED TESTED` (Disconnected Primitives Only)** — Challenge ladder flow: **`NOT VERIFIED` / MISSING** | `test_simulation_matchmaking_api.py`, `test_ai_manager_api.py` | E2E: **`NOT VERIFIED`** · Prod: **`NOT VERIFIED`** | Must unify into simulation-only canonical roster ladder in Phase 3 with zero market share mutation. |
| **TV-Style Live Spectator Experience** | **`AUTOMATED TESTED` (Contract/Unit Only)** | 7 tests (`test_spectator_gateway.py`, `test_three_spectator_broadcast.py`, `spectatorContract.test.ts`, `CameraDirector.test.ts`) | Live multi-user broadcast E2E: **`NOT VERIFIED`** · Prod: **`NOT VERIFIED`** | Needs live discovery feed, multi-camera auto-director, and E2E privacy verification in Phase 3. |

---

## 2. Current Architecture Strengths (Keep & Build On)

1. **Single Authoritative Simulation Writer:** `MatchEventGenerator.simulate` (`event_generator.py`) and `CanonicalLiveExecutionService` (`live_execution.py`) are the sole writers of goals, events, bookings, substitutions, and seeded RNG checkpoints.
2. **Possession Chain Foundation:** `PossessionChainEngine` (`possession_chain.py`, `SIMULATION_VERSION = "gtex-possession-1"`) generates multi-step spells (`transition`, `central_combine`, `wide_overlap`, `set_piece`, `press_break`) with `render.origin` and `render.target` coordinates, `offside_var.py` supports real VAR/offside review snapshots, and `replay_builder.py` guarantees deterministic replay (which must remain backward-compatible for historical matches).
3. **Smooth Client Interpolation:** `SpatialInterpolator.ts` already implements C1 monotone-clamped cubic Hermite splines for player and ball motion, and `MixamoKitFootballer.ts` already loads the 65-bone Mixamo rig and 69-clip container.

---

## 3. Six Critical Gameplay Gaps

### Gap 1: Formation-Anchor Positioning Instead of Genuine 22-Player Off-Ball Behaviour
- **Code Evidence:** In `backend/app/services/authoritative_spatial_simulation.py`:
  - `_anchors_tuples()` (L168–L248) places all 22 players on fixed formation grid coordinates (`_LINE_Y`, `_LINE_X`).
  - `_shift_toward_block()` (L424–L485) merely shifts every off-ball player using a static linear blend (`lane_y = anchor["y"] * 0.9 + ball["y"] * 0.1`) and a tiny scalar `push` offset (L563).
- **Gameplay Consequence:** Only the ball carrier and immediate receiver/tackler move purposefully; the other 18–20 players drift mechanically in rigid formation blocks. There are no genuine overlapping full-back runs, underlapping inverted wingers, decoy center-forward runs dragging center-backs, coordinated pressing traps, passing-lane shadowing, counter-attack sprint waves, or dynamic goalkeeper angle-narrowing.
- **Required Phase 2 Upgrade (Immediate Backend + Hub Integration):** Upgrade `authoritative_spatial_simulation.py` + `squad_shape.py` into an **authoritative per-tick tactical steering & role-behaviour solver** (`SIMULATION_VERSION = "gtex-possession-2"`) generating continuous 22-player role vectors (carrier, support triangles, overlap/underlap runners, channel markers, pressing triggers, defensive line offside step-up, GK shot-cone positioning) serialized as compact keyframes for both 2D and 3D clients — keeping FastAPI 100% authoritative and preserving `gtex-possession-1` historical replay compatibility.

### Gap 2: Team-Level Scalar Fatigue Instead of Individual Player Stamina & Exhaustion
- **Code Evidence:**
  - `backend/app/match_engine/simulation/models.py`: `InternalPlayer` defines `fitness`, `stamina_curve`, and `fatigue_load`, and `TeamRuntimeState` defines a single team-wide `fatigue_level: float = 35.0`.
  - `backend/app/match_engine/simulation/possession_chain.py` (L408, L631): passes **`fatigue=attacking.fatigue_level`** (the team-wide scalar!) into `_resolve()`, applying an identical `fatigue_drag = max(0.0, fatigue - 40.0) / 260.0` to every player on the team regardless of whether they ran 11 km pressing or just came on as a 75th-minute substitute.
  - `decision_ai.py` (**0 fatigue refs**), `squad_shape.py` (**0 fatigue refs**), and `ball_physics.py` (**0 fatigue refs**) ignore individual player stamina completely.
- **Gameplay Consequence:** A 60-stamina winger pressing for 80 minutes performs identically to a 92-stamina midfielder or a fresh 75th-minute substitute; tired players do not visibly slow down, lose first touch, miss defensive recovery runs, or trigger exhaustion animations.
- **Required Phase 2 Upgrade:**
  - Maintain per-player `distance_covered_m`, `high_intensity_sprints`, `current_stamina_pct` (0–100), and `acute_fatigue` in `InternalPlayer` updated every tick from actual spatial distance travelled, sprint triggers, pressing intensity, defensive workload, position, tactical tempo, and player `stamina_curve`.
  - Feed individual `player.current_stamina_pct` into `possession_chain._resolve()`, `decision_ai.py`, `squad_shape.py` (max speed & acceleration cap, recovery lag), `event_generator.py` (injury risk, tactical auto-substitutions), and persistent post-match club squad fitness (`OwnerSquadPlayer.fitness`) immediately on match completion.
  - Stream `stamina_pct` on every `MatchViewerPlayerState` frame (field already stubbed in `SpatialInterpolator.ts` L92) so 2D and 3D visibly show slower sprint curves, heavy-breathing/slump animations, and tactical freshness impact of substitutes.

### Gap 3: Manager Tactics Insufficiently Visible on the Pitch
- **Code Evidence:** While `event_generator.py` references tactics 313 times, most tactical parameters (`mentality`, `pressing`, `width`, `tempo`, `defensive_line`, `directness`, `possession`) act primarily as hidden probability modifiers on event rolls rather than visibly transforming spatial team geometry and action tempo.
- **Required Phase 2 Upgrade:**
  - Bind the hired manager's full tactical instruction set (`formation`, `mentality`, `width`, `tempo`, `pressing_intensity`, `defensive_line`, `defensive_block`, `counter_attack`, `possession_preference`, `directness`, `passing_approach`, `player_roles`, `adaptability`, `tactical_familiarity`) directly into both `PossessionChainEngine` action selection AND `authoritative_spatial_simulation.py` movement layers:
    - *High Press* → visible front-3/midfield pressing triggers, compressed vertical spacing, higher stamina burn, faster turnovers.
    - *Low Block / Counter* → compact 25m deep shell, protected Zone 14, rapid vertical sprint releases on regain.
    - *Wide Wing-Play* → touchline-hugging wingers, overlapping full-backs, high crossing frequency.
    - *Possession / Short* → dense 8–12m passing triangles, higher circulation spells, patient switching of play.
    - *Direct* → early vertical passes behind the defensive line, rapid transitions.
  - **Strict Owner ≠ Manager Guard:** Preserve existing backend authorization (`POST /live-match/sessions/{id}/tactics` and `POST /matches/{id}/tactics` validate manager authority/delegation rules; owners govern strategy and staff employment and do not gain direct live touchline micro-override).

### Gap 4: Footballer Rig Split, Mixed Clip Provenance, Missing Animations & Ball/GK Contact Fidelity
- **Code Evidence:**
  - `FootballAnimationStateMachine.ts` (L150–L175) maps its 41 canonical states to legacy 26-bone clip names (`mocap_idle`, `mocap_walk`, `mocap_shoot`) from `gtex_humanoid_footballer.glb` (verified centimeter scale `89.05 × 177.27 × 32.81`, untextured), while `MixamoKitFootballer.ts` loads the 65-bone `gtex_mixamo_clips.glb` (69 clips).
  - **Rev 1.1 Provenance Finding (`GTEX_3D_ASSET_REGISTER.md`):** `gtex_mixamo_clips.glb` contains **65 genuine Adobe Mixamo clips** plus **4 Unity-retargeted clips** (`Gtex_Dribble_Run`, `Gtex_Strike`, `Gtex_Standing_Tackle`, `Gtex_Slump` sourced from `Gtex_Test_Migration/Assets/Arts/FootballPlayer/Animations/*.fbx`). In addition, `gtex_gt_mixamo_kit.glb` and `gtex_home_kit_mixamo.glb` are documented as a purchased Mixamo-rigged footballer mesh whose purchase receipt and WebGL redistribution licence are not yet archived in the repository.
  - Missing football clips in `gtex_mixamo_clips.glb`: true full-pace **Sprint**, sharp **90°/180° Pivot**, **Lofted Cross**, **Goal Celebrations** (knee slide, arms raised, team huddle), **Exhausted Idle / Heavy Jog**, and **Substitution Clap/Walk-Off**.
  - `ball_physics.py` computes trajectories, but 3D contact synchronization (`clipContact.json`) and reactive goalkeeper dive anticipation (reading shot vector, elevation, and dive direction rather than snapping to save point) need tight alignment.
- **Required Phase 2 Upgrade:**
  - Confirm purchase receipt/EULA for `gtex_gt_mixamo_kit.glb` (in Phase 1 Gate 1) and either obtain Unity EULA clearance for or **replace the 4 Unity-retargeted clips with 4 genuine Adobe Mixamo clips** so `gtex_mixamo_clips_v2.glb` is 100% cleanly licensed for browser WebGL.
  - Unify `FootballAnimationStateMachine.ts` directly onto the 65-bone Mixamo clip set (retiring the legacy 26-bone cm-scale mesh from active play).
  - Add missing Mixamo clips, foot-planting speed-matched locomotion blend trees, ball-spin/bounce physics coupling, and reactive GK dive-timing triggers driven by shot origin/target/speed.
  - Add anti-teleport clamp & kinematic continuity checks in `SpatialInterpolator.ts` and `authoritative_spatial_simulation.py` (except legitimate set-piece / kickoff / half-time resets).

### Gap 5: Computer Opponents (GTEX Challenge Matches) & Transparent Difficulty
- **Code Evidence:** `backend/app/simulation_matchmaking/router.py` (`POST /quick-game`) and `backend/app/ai_manager/router.py` (`POST /autopilot/run`, `/autopilot/live-decision`) exist as separate services, but there is no unified **GTEX Challenge Match** catalogue/ladder where an owner picks a tiered computer opponent, inspects its real-player/legend simulation squad, sees exact GSI/manager/formation/style before kickoff, and launches a 2D/3D match directly from the Competitions/Matchday hub.
- **Strict Market Safety Requirement:** Computer opponent squads must use a **simulation-only roster model** referencing canonical `Player` and `Legend` IDs read-only — zero share minting, zero `available_shares` change, zero `OwnerSquadPlayer` ownership claims, zero market price impact.
- **Strict Fairness Requirement:** Difficulty tiers (e.g., Foundation XI → Regional Contenders → Continental Elite → Pantheon Legends) must derive strength **solely from actual squad GSI, stamina, chemistry, formation fit, and AI manager decision quality** — zero hidden rubber-banding or artificial stat boosts.

### Gap 6: Complete Broadcast & Spectator Continuity (2D/3D Parity + Reusable Cinematic Arc)
- **Code Evidence:**
  - `MatchCenter.tsx` (3,414L) still has a 1000×560 inline `<svg>` overlay and `MatchTimelineScrubber.tsx` uses inline `<svg>` xG waves (both violate Zero-SVG and are eliminated in Phase 1 Gate 2).
  - Pre-match (`TunnelWalkoutScene.tsx`, `/pre-match`), live broadcast (`CameraDirector.ts`, `BroadcastOverlayHUD.tsx`), half-time (`/halftime/ready`), and full-time (`/post-match`, `useMatchFullTimeGovernance.ts`) are not chained into one seamless TV broadcast pipeline for both participants and live spectators.
- **Required Phase 3 & Phase 4 Upgrade:**
  - Phase 3 guarantees 100% single-source consistency across 2D (`OrthographicPitch`), 3D (`MatchPitchLiveScene`), Live Spectators (`useMatchSpectatorStream` + `spectatorContract.ts`), Stats, Commentary, and Replay, integrated directly into the live Matchday & Competitions hub.
  - **Phase 4 introduces the reusable `GtexCinematicDirector` event contract and controller foundation** (ADR-007) and chains the full Pre-Match → Dressing Room → Tunnel Walkout → Lineup → Live Broadcast → Half-Time Studio → Full-Time → Post-Match Studio choreography grounded exclusively in stored backend match data (OpenAI-assisted post-match editorial strictly grounded in real match facts).

---

## 4. Gameplay Verification Benchmarks (Phase 2 Exit Gate)

Before Phase 2 can be marked complete, automated simulation tests AND live 2D/3D browser playthroughs must advance gameplay verification from `AUTOMATED TESTED` to **`END-TO-END VERIFIED`**:
1. Full 90-minute match (15-minute scaled or live clock) completes kickoff → half-time → full-time with **0 console/network errors** and all **22 players + referee** continuously visible.
2. **Tactical A/B Proof:** Running the same seeded matchup with High-Press 4-3-3 vs. Low-Block 5-4-1 produces measurable, visible differences in average defensive line height (≥12m delta), pressing regains in final third, and stamina depletion rate.
3. **Fatigue A/B Proof:** A 55-stamina midfielder vs. 92-stamina midfielder after 75 minutes shows measurable speed drop, passing accuracy drop, visible exhaustion animation, statistically measurable impact when replaced by a fresh 100%-fitness substitute, and persistent post-match fitness update in the owner's squad table.
4. **Zero Teleportation Check:** Frame-to-frame player displacement never exceeds physical sprint threshold (`>11 m/s`) during live open play.
5. **Cross-View Determinism:** Goals, shots, cards, xG, possession, and commentary timestamps match identically across Backend API, 2D pitch, 3D pitch, Spectator view, and Replay, while historical `gtex-possession-1` matches still replay without regression.
