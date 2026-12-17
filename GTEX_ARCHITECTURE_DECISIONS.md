# GTEX — Architecture Decisions Record (Phase 0)

**Audited Commit:** `06afecd69dce5732da966b3fa13ae5bc909936a8` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`, `main`)  
**Revision:** `1.1` (Phase 0 Remediation & Authorisation Gate Pass — 2026-12-17)

---

## Revision History

| Version | Date | Summary of Changes |
| :---: | :--- | :--- |
| `1.0` | 2026-12-17 | Initial 7 ADRs covering platform authority, WebGL host lifecycle, Mixamo/Ara dual character pipeline, backend authority, OpenAI preservation, Zero-SVG, and cinematic engine. |
| `1.1` | 2026-12-17 | Updated baseline SHA to `06afecd69dce5732da966b3fa13ae5bc909936a8`; documented completed reconciliation of conflicting project instructions (`AGENTS.md`, `GTEX_TASKS.md`, `GTEX_PHASED_PROMPTS.md`) in ADR-001; separated Mixamo clips vs Unity-retargeted clips vs purchased mesh & Ara's 5 component licences in ADR-003; updated ADR-006 with Phase 1's 4 internal acceptance gates; moved `GtexCinematicDirector` introduction to **Phase 4** supporting all 10 required reusable cinematic event categories in ADR-007; added **ADR-008** resolving the deployment documentation discrepancy (`README.md` & `docs/REACT_CONSOLE_RENDER.md` vs `ops/render/build-frontend.sh` & `render.yaml`) without silently altering live deployment routing. |

---

## ADR-001: Platform Authority & Resolution of Unity vs. React Three.js vs. Flutter Conflict

### Context
Prior repository instructions (`AGENTS.md`, `GTEX_TASKS.md`, `GTEX_PHASED_PROMPTS.md`, `Docs/GTEX_VISUAL_QUALITY_BAR.md`) referred exclusively to Unity (`GTEX_OriginalVisualRuntime.unity` + `VisualBridge`) as the canonical FM23-class 3D visual runtime, creating an active instruction conflict with the newer production React Three.js/WebGL application (`frontend/react-shell/src/lib/3d/`) deployed at `/` and `/console`, and the Flutter companion (`frontend/lib/`).

### Decision
Establish one explicit, non-competing **three-client, one-backend** canonical architecture across all project instruction files:

| Runtime / Client | Directory | Authoritative Role | 3D Technology | Status & Boundaries |
| :--- | :--- | :--- | :--- | :--- |
| **Canonical Backend** | `backend/app/` (FastAPI + SQLAlchemy + PostgreSQL/SQLite) | **Sole source of truth** for all gameplay, simulation, economy, player ownership, club management, staff, academy, comms, news, competitions, and persistence (`https://gtex-api-2gtu.onrender.com`). | Authoritative spatial & event simulation (`match_engine`, `authoritative_spatial_simulation.py`) | Never replaced by Node.js or duplicated. |
| **Primary Browser Web Product** | `frontend/react-shell/` (deployed at `/` and `/console`) | **Primary browser-based 3D football experience & ownership platform** (Club World, Matchday 2D/3D, Staff Market, Identity Studio, Academy, Showroom, Competitions, Comms, Newsroom). | **React + Three.js / WebGL** via single shared `GtexWebGLHost` + `GtexSceneViewport` + `GtexSceneRegistry` | Primary target of Phases 1–10. Zero competing browser 3D engines allowed. |
| **Mobile & Cross-Platform Companion** | `frontend/lib/` (Flutter) | **Mobile & cross-platform companion** consuming the exact same FastAPI contracts. | Protected Flutter client + raster/Canvas UI | Kept in domain/API/Zero-SVG parity (`flutter_svg` removed in Phase 1 Gate 3). |
| **Native Windows 64 Experience** | `Gtex_Test_Migration/` (Unity 6000.3, `GTEX_OriginalVisualRuntime.unity` + `VisualBridge`) | **Preserved separate native Windows 64 experience**, NOT a competing source of truth. | Unity 6000.3 URP | Never deleted or abandoned; Windows batchmode builds never broken; Unity Asset Store assets never copied into browser WebGL without verified EULA rights. |

### Instruction Reconciliation Completed (Rev 1.1)
To guarantee every future AI coding agent follows one consistent architecture:
- **`AGENTS.md`**: Updated "Goals", "Rules", and added an explicit **Canonical Runtime Architecture** section aligning React + Three.js (browser primary), FastAPI (authoritative backend), Flutter (mobile companion), Unity (preserved separate Windows 64 runtime), OpenAI (sole in-product AI), and Zero-SVG.
- **`GTEX_TASKS.md`**: Added an architecture scope header preserving completed Unity `P0–P6V` records while separating the active Browser Overhaul (`GTEX_PHASED_IMPLEMENTATION_PLAN.md`, Phase 1 explicitly `BLOCKED` pending readiness gate).
- **`GTEX_PHASED_PROMPTS.md`**: Scoped explicitly as the prompt source of truth for the preserved native Windows 64 Unity runtime, pointing browser overhaul agents to `GTEX_PHASED_IMPLEMENTATION_PLAN.md` and `GTEX_PHASE_1_READINESS_GATE.md`.
- **`README.md` & `docs/REACT_CONSOLE_RENDER.md`**: Not present in the partial `/app/applet` snapshot; documented exact smallest safe doc updates in ADR-008 to execute inside the full repository checkout once Phase 1 is authorised.

---

## ADR-002: Single Shared Three.js Lifecycle, Streaming Cache & Quality Governor

### Decision
All browser 3D scenes MUST mount exclusively through the unified React WebGL foundation in `frontend/react-shell/src/lib/3d/`:
- **Renderer Host:** `GtexWebGLHost.ts` (`useGtexWebGLHost`, context restoration, frame scheduler, hard disposal on unmount/route change).
- **Viewport Shell:** `GtexSceneViewport.tsx` (WebGL capability detection, graceful degradation/error recovery — never an endless spinner).
- **Scene Registry & Loaders:** `GtexSceneRegistry.ts` + `productSceneLoaders.ts` (lazy dynamic chunk loading per scene).
- **Asset Cache & Budget:** `AssetStreamingCache.ts` upgraded in Phase 1 Gate 1 with a canonical typed `AssetManifest` (unique asset ID, verified source URL, exact commercial licence metadata, Draco + KTX2/WebP decoder support, LOD profile, GPU memory accounting, ref-counted disposal).
- **Device Adaptation:** `AdaptiveQualityGovernor.ts` unified across broadcast AND hub scenes (`desktop-high`, `laptop-balanced`, `tablet-medium`, `mobile-low`, `fallback-safe`), adapting DPR, shadow map resolution, texture resolution, crowd instancing density, post-processing, and animation tick rate.

---

## ADR-003: Dual Character Pipeline — Mixamo (Footballers) vs. Ara 3D Gen (Non-Playing Staff)

### Decision
Maintain a strict architectural and licensing separation between playing and non-playing human character pipelines:

1. **Playing Footballers (Pitch, Tunnel, Dressing Room, Training, Jersey Studio):**
   - **Exclusive Source:** **Mixamo 65-bone Humanoid Rig** + compiled/baked Mixamo animation library (never commit or serve raw downloadable Mixamo FBX files).
   - **Provenance Separation Enforced (`GTEX_3D_ASSET_REGISTER.md` Rev 1.1):**
     - **65 Adobe Mixamo clips** inside `gtex_mixamo_clips.glb`: Approved under Adobe Mixamo Royalty-Free Terms.
     - **4 Unity-retargeted clips** inside `gtex_mixamo_clips.glb` (`Gtex_Dribble_Run`, `Gtex_Strike`, `Gtex_Standing_Tackle`, `Gtex_Slump`): **HOLD** — must be replaced with 4 pure Adobe Mixamo clips in Phase 2 unless the owner provides verified Unity Asset Store WebGL redistribution rights.
     - **Purchased Footballer Mesh** (`gtex_gt_mixamo_kit.glb`, `gtex_home_kit_mixamo.glb`): **HOLD** — owner must archive purchase invoice/EULA proving commercial WebGL bundling before Phase 1 Gate 1 compression/consolidation.
     - **Legacy 26-bone cm-scale mesh** (`gtex_humanoid_footballer.glb`): Retire in Phase 2 once `FootballAnimationStateMachine.ts` maps 100% onto the 65-bone Mixamo clips.

2. **Non-Playing Staff & World NPCs (Managers, GMs, Medical Directors, Scouts, Coaches, Heads of Youth Dev, Board Members, Executives, Agents):**
   - **Exclusive Source:** **Ara 3D Gen** (`https://github.com/olatunde85/3d-gen`) — never reuse Mixamo footballer models for non-playing staff.
   - **Strict Component & Licence Separation:**
     - Ara Core Code: **MIT License** (retain notice).
     - Ara Exported Character Outputs: **User-owned, commercial allowed, no attribution**.
     - Underlying Base Meshes (MakeHuman): **CC0 1.0 Universal**.
     - Underlying NPC Animations (CMU Mocap): **Free commercial use** (credit recommended).
     - Ara Studio Blender Add-on: **GPL-3.0 — STRICTLY OFFLINE TOOLING ONLY** (never imported, bundled, or shipped in GTEX web/backend/mobile runtimes).
   - **Scalability Architecture for 17,000+ Regen Staff (`regen_staff_catalog.py`):**
     - NEVER generate 17,000 separate GLB files.
     - Author **16–24 reusable Ara archetype base GLBs** (male/female × age brackets × body builds × suit / coaching tracksuit / medical coat attire) cached via `AssetStreamingCache`.
     - Map each staff member's deterministic backend `staff_id` / `portrait_seed` / `age` / `gender` / `role` / `nation` to a lightweight JSON `AraCharacterProfile` (morph weights, skin tone, hair/beard sub-mesh variant, suit/tracksuit club-colour accent, expression presets).
     - Preserve real-person portrait mappings (`staff_portraits/`) — never override verified real-person identities with synthetic likenesses.

---

## ADR-004: Strict Backend Authority & Honesty of Presentation

### Decision
1. **No Client-Side Outcome Invention:** Three.js scenes never determine goals, transfers, contract outcomes, dismissals, facility completions, academy attribute boosts, or awards.
2. **Authoritative Trigger Gate:** Every cinematic or conversational sequence is triggered only after the authoritative FastAPI endpoint returns a committed database state (e.g., `POST /owner/clubs/{id}/living-world/staff-market/dismiss` succeeds → boardroom dismissal sequence plays using real severance & reason payload).
3. **Simulation-Only Computer Opponents:** Computer clubs in Phase 3 use an isolated `SimulationRoster` structure referencing canonical `Player` and `Legend` IDs read-only. Database-level invariants and tests ensure zero share minting, zero `available_shares` mutation, and zero market price impact.
4. **Immediate Per-Phase Integration:** Features connect directly to their authoritative FastAPI endpoints and live GTEX hub surfaces in the phase they are implemented — never left as disconnected prototypes waiting for Phase 9.

---

## ADR-005: Preservation of OpenAI as Sole Application AI Provider

### Decision
- Retain `backend/app/ai_gateway/*` (`OPENAI_API_KEY`, `OPENAI_ENABLED`, `gpt-4o-mini`, `gpt-4.1-mini`, `gpt-4.1`, `gpt-4o`, guardrails, usage tracking) and `backend/app/services/gtex_news_engine.py`, `match_engine/commentary/live_engine.py`, `pundits/debate.py`, `viral/captions.py` **100% on OpenAI**.
- Never introduce Gemini, Claude, Grok, or any competing LLM SDK into the GTEX application backend or frontend. Gemini is a development tool only.
- Ground all OpenAI-assisted newsroom editorial copy, post-match studio reports, and conversational staff responses strictly in structured backend match/club facts (zero fabricated goals, injuries, or quotes).

---

## ADR-006: Zero-SVG Production Architecture & 4-Gate Phase 1 Enforcement

### Decision
Eliminate **100% of SVG** across all shipped artifacts (zero `.svg` files, zero inline `<svg>`, zero generated SVG markup, zero `data:image/svg+xml` URIs, zero SVG CSS backgrounds, zero SVG icon libraries, zero SVG chart libraries) via four clean replacements:
1. **Interactive 3D Objects** (club crests, trophies, kits, facilities, stadium signage, showroom items) → Three.js PBR geometry + persisted JSON definitions (`Crest3DDefinition`, `Kit3DDefinition`).
2. **Data Visualizations & Tactical Overlays** (`PriceHistoryChart`, `MatchTimelineScrubber`, `PlayerCard` radar, `ApexWidgets` sparkline/pitch) → HiDPI HTML5 `<canvas>` / WebGL renderers (`lightweight-charts` or custom Canvas2D).
3. **Functional UI Icons** (replacing `lucide-react` across 116 React files) → Non-SVG WOFF2 icon font (`@phosphor-icons/web` wrapped in `<GtexIcon />`, matching Flutter's `phosphor_flutter` font icons).
4. **Conventional Branding & Backgrounds** (wordmarks, favicon, wallpaper, noise grain, fallback silhouettes) → Optimized WebP/PNG raster assets and CSS gradients.
5. **Phase 1 Four-Gate Enforcement:**
   - *Gate 1:* Asset manifest, commercial licence verification & WebGL infrastructure.
   - *Gate 2:* React & Backend SVG elimination (`lucide-react`, `recharts`, inline SVGs, CSS/data-URI SVGs, `crest_svg_builder.py`, `storytelling.py`, `player_face_service.py`).
   - *Gate 3:* Flutter SVG elimination (`flutter_svg`, 3 `.svg` files, 4 Dart files).
   - *Gate 4:* Cross-platform production build, automated browser DOM scan (`document.querySelectorAll('svg').length === 0`), static/bundle asset scan (`scripts/verify_zero_svg.py`), and desktop/mobile performance verification.

---

## ADR-007: Reusable Event-Driven Cinematic Presentation Engine (`GtexCinematicDirector` — Introduced by Phase 4)

### Decision
Introduce the reusable **`GtexCinematicDirector`** event contract and controller foundation **by Phase 4** (`frontend/react-shell/src/lib/3d/cinematics/GtexCinematicDirector.ts`, `ConversationalStageController.ts`, `CameraChoreographyPresets.ts`) built on top of `GtexSceneRegistry` + `CameraDirector` + Ara/Mixamo character controllers, so Phases 5–10 extend one canonical presentation architecture rather than inventing isolated one-off cutscenes.

- **Canonical Event Contract Payload:**
  `{ eventId, eventCategory, entityIds, sceneId, characterIds, animationProfile, dialoguePayload, environmentPreset, cameraChoreography, audioProfile, triggerVerifiedAt, backendReceiptId }`
- **Supported Reusable Event Categories (Mandatory Contract Coverage):**
  1. `manager_hiring_arrival` — Manager hiring, boardroom contract ratification & arrival unveiling (extended in Phase 6).
  2. `manager_dismissal_departure` — Context-sensitive manager dismissal & departure sequence (extended in Phase 6).
  3. `new_player_introduction` — New player signing unveiling, shirt presentation & stadium walkout (extended in Phase 7 & 8).
  4. `staff_recruitment` — Key non-playing staff recruitment & office introduction (extended in Phase 6).
  5. `trophy_ceremony` — Competition trophy lift, stage celebration & trophy room placement (Phase 4/5/8/9).
  6. `stadium_opening` — Club stadium inauguration & major expansion ribbon-cutting (Phase 5 & 7).
  7. `academy_graduation` — Youth prospect promotion & first-team emergence ceremony (Phase 8).
  8. `club_milestone` — Landmark appearances, division promotion, club anniversaries & gala moments (Phase 5 & 10).
  9. `major_transfer` — Marquee & 1-of-1 Legend transfer arrival presentation (Phase 8 & 9).
  10. `national_team_presentation` — National-team rental squad unveiling & tournament departure (Phase 9).
  *(Plus Matchday Pre-Match / Dressing Room / Tunnel Walkout / Half-Time / Full-Time sequences wired directly in Phase 4.)*
- **Honesty Guardrail:** Every cinematic or conversational trigger MUST validate a non-empty `backendReceiptId` matching a committed backend event; unverified or client-invented triggers are rejected.
- **Modes:** Supports both **Cinematic Mode** and **Conversational Mode** (owner–manager meetings, negotiations, dismissals, academy reviews) with skippable/accessible controls and clean GPU disposal on exit.

---

## ADR-008: Production Deployment Routing & Documentation Reconciliation

### Investigation Findings (`06afecd`)
A direct audit of all deployment scripts, IaC manifests, routing helpers, and documentation uncovered a clear discrepancy between **live production deployment behaviour** and **stale documentation**:

| Artifact | Actual Behaviour / Claim | Status |
| :--- | :--- | :--- |
| **`ops/render/build-frontend.sh`** | Builds **`frontend/react-shell` ONLY** with `PUBLIC_URL=""` directly into `frontend/build/web` (serving `/`), then copies that same React build into `frontend/build/web/console` (serving `/console`). Does **NOT** run `flutter build web` and does **NOT** call `ops/render/publish-react-shell.sh`. | **LIVE PRODUCTION TRUTH (Render & Vercel)** |
| **`render.yaml` (`gtex-web`, L189–221)** | Executes `bash ops/render/build-frontend.sh`, publishes `frontend/build/web`, and rewrites `/console`, `/console/`, `/console/*`, AND `/*` all to `/index.html`. Still carries `GTEX_SHELL_V3: "true"`. | **LIVE PRODUCTION TRUTH (Render)** |
| **`vercel.json`** | Executes `bash ops/render/build-frontend.sh` and publishes `frontend/build/web`. | **LIVE PRODUCTION TRUTH (Vercel)** |
| **`.github/workflows/react-cloudflare-pages.yml`** | Builds `frontend/react-shell` at root (`/`). | **LIVE CI TRUTH (Cloudflare React)** |
| **`frontend/react-shell/src/lib/publicPath.ts`** | Dynamically resolves asset paths whether served at `/` or `/console`. | **CONFIRMS DUAL-PATH REACT DESIGN** |
| **`docs/REACT_CONSOLE_RENDER.md`** | Still states Flutter web is published at `/` and React is mounted under `/console` via `ops/render/publish-react-shell.sh`. | **STALE DOCUMENTATION** |
| **`README.md`** | Only documents Flutter web/local quickstart and omits React root deployment architecture. | **STALE DOCUMENTATION** |
| **`ops/render/publish-react-shell.sh`** | Legacy helper script no longer invoked by `ops/render/build-frontend.sh`. | **UNUSED / ROLLBACK ARTIFACT** |
| **`ops/cloudflare/build-frontend.sh`** | Still builds Flutter web (`flutter build web`) instead of React. | **POTENTIAL DRIFT — DO NOT ALTER WITHOUT APPROVAL** |

### Decision (Zero Silent Deployment Changes)
1. **Intended Production Routing Confirmed:** The live web product (`gtex-web` on Render and Vercel) intentionally serves **React (`frontend/react-shell`) at both `/` and `/console`** (preserving legacy `/console` bookmarks via copy + rewrite), backed by `https://gtex-api-2gtu.onrender.com`, while Flutter (`frontend/lib`) serves as the mobile & cross-platform companion.
2. **Smallest Safe Documentation Correction (No Deployment Behaviour Change):** Once Phase 1 begins inside the full repository checkout, update `docs/REACT_CONSOLE_RENDER.md` and `README.md` to accurately document the live `render.yaml` + `ops/render/build-frontend.sh` behaviour (React at `/` and `/console`, Flutter as mobile/cross-platform companion, Unity as separate Windows 64 runtime).
3. **Separate Owner Approval Required Before Any Deployment Script Change:** Do **not** delete or edit `ops/cloudflare/build-frontend.sh`, `ops/render/publish-react-shell.sh`, or the `GTEX_SHELL_V3` env var in `render.yaml` until the owner explicitly confirms whether Cloudflare Pages still uses `ops/cloudflare/build-frontend.sh` for a separate Flutter web preview or whether it should be retired/aligned.
