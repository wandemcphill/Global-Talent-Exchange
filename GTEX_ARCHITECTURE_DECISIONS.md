# GTEX — Architecture Decisions Record (Phase 0)

**Audited Commit:** `559abe7` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`)  
**Date:** 2026-12-17

---

## ADR-001: Platform Authority & Resolution of Unity vs. React Three.js vs. Flutter Conflict

### Context
The repository contains older Unity-focused architecture docs (`AGENTS.md`, `GTEX_TASKS.md`, `Docs/GTEX_VISUAL_QUALITY_BAR.md`) alongside a newer production React Three.js/WebGL architecture (`frontend/react-shell/src/lib/3d/`) and a full Flutter client (`frontend/lib/`). `ops/render/build-frontend.sh` and `vercel.json` deploy React directly at `/` and `/console`.

### Decision
Establish a clean, non-competing **three-client, one-backend** architecture:

| Runtime / Client | Directory | Authoritative Role | 3D Technology | Status & Boundaries |
| :--- | :--- | :--- | :--- | :--- |
| **Canonical Backend** | `backend/app/` (FastAPI + SQLAlchemy + PostgreSQL/SQLite) | **Sole source of truth** for all sporting, financial, market, staff, academy, comms, news, and competition state (`https://gtex-api-2gtu.onrender.com`). | Authoritative spatial & event simulation (`match_engine`, `authoritative_spatial_simulation.py`) | Never replaced by Node.js or duplicated. |
| **Primary Browser Web Product** | `frontend/react-shell/` (deployed at `/` and `/console`) | **Primary interactive 3D & ownership web platform** (Club World, Matchday 2D/3D, Staff Market, Identity Studio, Academy, Showroom, Competitions, Comms, Newsroom). | **Three.js / WebGL** via single shared `GtexWebGLHost` + `GtexSceneViewport` + `GtexSceneRegistry` | Primary target of Phases 1–10. Zero competing browser 3D engines allowed. |
| **Peer Mobile / Cross-Platform Client** | `frontend/lib/` (Flutter) | **Mobile / native companion & cross-platform client** consuming the exact same FastAPI contracts. | Protected Flutter match viewer + raster/Canvas UI | Kept in domain/API/Zero-SVG parity (`flutter_svg` removed in Phase 1). |
| **Windows 64 Native 3D Runtime** | `Gtex_Test_Migration/` (Unity 6000.3, `GTEX_OriginalVisualRuntime.unity` + `VisualBridge`) | **Standalone Windows 64 matchday client** consuming the exact same FastAPI match/replay APIs. | Unity 6000.3 URP | Preserved completely intact; batchmode Windows builds never broken; purchased Unity assets never blindly copied into web without license verification. |

### Consequences
- Zero competing browser simulation engines exist.
- Every 3D environment built in Phases 1–10 lives inside `frontend/react-shell` and is immediately reachable by real users at `/` and `/console`.

---

## ADR-002: Single Shared Three.js Lifecycle, Streaming Cache & Quality Governor

### Decision
All browser 3D scenes MUST mount exclusively through the existing unified React WebGL foundation in `frontend/react-shell/src/lib/3d/`:
- **Renderer Host:** `GtexWebGLHost.ts` (`useGtexWebGLHost`, context restoration, frame scheduler, hard disposal on unmount/route change).
- **Viewport Shell:** `GtexSceneViewport.tsx` (WebGL capability detection, graceful degradation/error recovery — never an endless spinner).
- **Scene Registry & Loaders:** `GtexSceneRegistry.ts` + `productSceneLoaders.ts` (lazy dynamic chunk loading per scene).
- **Asset Cache & Budget:** `AssetStreamingCache.ts` upgraded with a canonical typed `AssetManifest` (unique asset ID, license metadata, Draco + KTX2/WebP decoder support, LOD profile, GPU memory accounting, ref-counted disposal).
- **Device Adaptation:** `AdaptiveQualityGovernor.ts` unified across broadcast AND hub scenes (`desktop-high`, `laptop-balanced`, `tablet-medium`, `mobile-low`, `fallback-safe`), adapting DPR, shadow map resolution, texture resolution, crowd instancing density, post-processing, and animation tick rate.

---

## ADR-003: Dual Character Pipeline — Mixamo (Footballers) vs. Ara 3D Gen (Non-Playing Staff)

### Decision
Maintain a strict separation between playing and non-playing human character pipelines:
1. **Playing Footballers (Pitch, Tunnel, Dressing Room, Training, Jersey Studio):**
   - **Exclusive Source:** **Mixamo 65-bone Humanoid Rig** (`gtex_gt_mixamo_kit.glb` compressed into one canonical Draco+KTX2 base mesh + dynamic kit/skin/hair/boot material shader + `gtex_mixamo_clips_v2.glb`).
   - Retire legacy 26-bone cm-scale `gtex_humanoid_footballer.glb` once `FootballAnimationStateMachine.ts` maps 100% onto Mixamo clip tracks.
2. **Non-Playing Staff & World NPCs (Managers, GMs, Medical Directors, Scouts, Coaches, Heads of Youth Dev, Board Members, Executives, Agents):**
   - **Exclusive Source:** **Ara 3D Gen** (`https://github.com/olatunde85/3d-gen`, MIT core / MakeHuman CC0 base meshes / CMU Mocap animations; GPL-3.0 Blender add-on isolated strictly offline and never bundled in runtime).
   - **Scalability Architecture for 17,000 Regen Staff (`regen_staff_catalog.py`):**
     - NEVER generate 17,000 separate GLB files.
     - Author **16–24 reusable Ara archetype base GLBs** (male/female × age brackets × body builds × professional suit / coaching tracksuit / medical coat attire) cached via `AssetStreamingCache`.
     - Map each staff member's deterministic backend `staff_id` / `portrait_seed` / `age` / `gender` / `role` / `nation` to a lightweight JSON `AraCharacterProfile` (morph weights, skin tone, hair/beard sub-mesh variant, suit/tracksuit club-colour accent, expression presets).
     - Preserve real-person portrait mappings (`staff_portraits/`) — never invent synthetic likenesses overriding verified real-person identities.
     - Share one reusable NPC animation state controller (`walk`, `sit`, `stand`, `talk`, `gesture_meeting`, `handshake`, `celebrate`, `disappointed`, `frustrated`, `angry_dismissal`, `walk_away`).

---

## ADR-004: Strict Backend Authority & Honesty of Presentation

### Decision
1. **No Client-Side Outcome Invention:** Three.js scenes never determine goals, transfers, contract outcomes, dismissals, facility completions, academy attribute boosts, or awards.
2. **Authoritative Trigger Gate:** Every cinematic or conversational sequence is triggered only after the authoritative FastAPI endpoint returns a committed database state (e.g., `POST /owner/clubs/{id}/living-world/staff-market/dismiss` succeeds → boardroom dismissal sequence plays using real severance & reason payload).
3. **Simulation-Only Computer Opponents:** Computer clubs in Phase 3 use an isolated `SimulationRoster` structure referencing canonical `Player` and `Legend` IDs read-only. Database-level invariants and tests ensure zero share minting, zero `available_shares` mutation, and zero market price impact.

---

## ADR-005: Preservation of OpenAI as Sole Application AI Provider

### Decision
- Retain `backend/app/ai_gateway/*` (`OPENAI_API_KEY`, `OPENAI_ENABLED`, `gpt-4o-mini`, `gpt-4.1-mini`, `gpt-4.1`, `gpt-4o`, guardrails, usage tracking) and `backend/app/services/gtex_news_engine.py`, `match_engine/commentary/live_engine.py`, `pundits/debate.py`, `viral/captions.py` **100% on OpenAI**.
- Never introduce Gemini, Claude, Grok, or any competing LLM SDK into the GTEX application backend or frontend.
- Ground all OpenAI-assisted newsroom editorial copy, post-match studio reports, and conversational staff responses strictly in structured backend match/club facts (no fabricated goals, injuries, or real-person quotes).

---

## ADR-006: Zero-SVG Production Architecture

### Decision
Eliminate 100% of SVG across all shipped artifacts via four clean replacements:
1. **Interactive 3D Objects** (club crests, trophies, kits, facilities, stadium signage, showroom items) → Three.js PBR geometry + persisted JSON definitions (`Crest3DDefinition`, `Kit3DDefinition`).
2. **Data Visualizations & Tactical Overlays** (`PriceHistoryChart`, `MatchTimelineScrubber`, `PlayerCard` radar, `ApexWidgets` sparkline/pitch) → HiDPI HTML5 `<canvas>` / WebGL renderers (`lightweight-charts` or custom Canvas2D).
3. **Functional UI Icons** (replacing `lucide-react` across 116 React files) → Non-SVG WOFF2 icon font (`@phosphor-icons/web` wrapped in `<GtexIcon />`, matching Flutter's `phosphor_flutter` font icons).
4. **Conventional Branding & Backgrounds** (wordmarks, favicon, wallpaper, noise grain, fallback silhouettes) → Optimized WebP/PNG raster assets and CSS gradients.
5. **Enforcement:** Automated CI script `scripts/verify_zero_svg.py` + Playwright DOM check (`document.querySelectorAll('svg').length === 0`) + Pytest backend media-type guard.

---

## ADR-007: Reusable Event-Driven Cinematic Presentation Engine

### Decision
Instead of coding isolated one-off cutscenes across Phases 4, 5, 6, 7, 8, and 10, introduce a single reusable `GtexCinematicDirector` (`frontend/react-shell/src/lib/3d/cinematics/GtexCinematicDirector.ts`) built on top of `GtexSceneRegistry` + `CameraDirector` + Ara/Mixamo character controllers:
- **Contract Payload:** `{ eventId, eventCategory, entityIds, sceneId, characterIds, animationProfile, dialoguePayload, environmentPreset, cameraChoreography, audioProfile, triggerVerifiedAt, backendReceiptId }`.
- **Modes:** Supports both **Cinematic Mode** (arrivals, stadium openings, expansion unveilings, tunnel walkouts, trophy lifts, awards galas, jet arrivals) and **Conversational Mode** (owner–manager meetings, contract negotiations, context-sensitive dismissals, staff hiring, boardroom disputes, academy reviews) with synchronized eye contact, facial expressions, posture, gestures, and skippable/accessible controls.
