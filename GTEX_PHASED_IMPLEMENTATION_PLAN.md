# GTEX — Phased Implementation Plan (Phases 1–10 + Release Gate)

**Baseline Commit:** `06afecd69dce5732da966b3fa13ae5bc909936a8` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`, `main`)  
**Revision:** `1.1` (Phase 0 Remediation & Authorisation Gate Pass — 2026-12-17)  
**Execution Governance:** Execute **strictly one phase at a time** on a dedicated feature branch from `main` inside a complete, Git-authenticated checkout of `Global-Talent-Exchange`. No phase begins until `GTEX_PHASE_1_READINESS_GATE.md` flips to **`GO`** and each preceding phase passes all unit, integration, build, mobile, asset, console, Protected Production System regression, and visual playthrough gates and publishes `GTEX_PHASE_X_IMPLEMENTATION_REPORT.md`.

---

## Revision History

| Version | Date | Summary of Changes |
| :---: | :--- | :--- |
| `1.0` | 2026-12-17 | Initial 10-phase roadmap + final release gate against `559abe7`. |
| `1.1` | 2026-12-17 | Updated baseline SHA to `06afecd69dce5732da966b3fa13ae5bc909936a8`; split Phase 1 internal acceptance into the **4 required gates** (Asset/WebGL, React+Backend SVG elimination, Flutter SVG elimination, Cross-platform build/DOM/asset/perf verification); moved the reusable **`GtexCinematicDirector`** event contract & controller foundation into **Phase 4** (covering all 10 required cinematic event types so Phases 5–10 extend it directly); mandated **immediate backend + hub integration in Phases 2–8** (never postponing core integration to Phase 9); refocused Phase 9 on platform-wide cross-department integration, remaining hub modules, and regression testing; corrected `3dassets.dev` count to 17 and `cc0_championship_trophy.glb` geometry verdict; added mandatory 15 Protected Production Systems regression check to every phase. |

---

## Pre-Phase-1 Authorisation Prerequisite (Currently `NO-GO`)
Before any Phase 1 code or asset work starts, all blockers in `GTEX_PHASE_1_READINESS_GATE.md` MUST be resolved:
1. Run inside a **complete, persistent, Git-authenticated checkout** of `https://github.com/wandemcphill/Global-Talent-Exchange.git` at `main` (`06afecd69dce5732da966b3fa13ae5bc909936a8`, 11,687 files, clean working tree) — NOT the partial AI Studio `/app/applet` snapshot.
2. Create dedicated feature branch `feat/gtex-immersive-3d-world` from `main`.
3. Resolve Phase 0 cleanup disposition (`src/domain/types.ts`, `public/assets/aistudio/Paste_December_17__2026_-_3_12PM_c08719c0`) and Phase 1 asset licence approvals (`@phosphor-icons/web`, `lightweight-charts`, Ara 3D Gen approval, purchased Mixamo mesh receipt, `3dassets.dev` per-item URL logging, unverified `football_pbr.glb` / `cc0_championship_trophy.glb` / `cc0_ceremony_stage.glb` decision).
4. Apply the smallest safe documentation update to `docs/REACT_CONSOLE_RENDER.md` and `README.md` (ADR-008) without changing live deployment scripts.

---

## Mandatory Cross-Phase Rule: Immediate Integration & Protected Systems Guard
1. **No Postponed Integration:** Every feature built in Phases 2–8 MUST connect immediately to its authoritative FastAPI endpoints and its live GTEX hub surfaces (`AppShell`, `ControlCenter`, navigation, relevant notifications/history) in the same phase.
2. **15 Protected Production Systems Regression Guard:** Every phase must verify zero breaking regressions across Auth/Sessions, Existing Clubs/Ownership, Player Identities/Duplicates, Real Portraits, Share-Market Supply (1-of-1 Legends & 200-Share Actives), Transfers, Staff Payroll/Contracts, Wallets/GTX-FAN/KYC, Match History (`gtex-possession-1` replay), Competitions (Free Entry), National-Team Rental, Comms, Newsroom (OpenAI), API Backward Compatibility, and Production Deployment / Unity Batchmode builds.

---

## Phase 1 — Shared 3D & Asset Foundation + Absolute Zero-SVG Enforcement

- **Objective:** Establish one verified, commercially licensed, budgeted 3D asset & character foundation and achieve **100% Zero-SVG** across React, Backend, and Flutter before building any new feature scenes.
- **Internal Acceptance Split into 4 Mandatory Gates (All 4 Required for Phase 1 Sign-Off):**

### Gate 1.1 — Asset Manifest, Commercial Licence Verification & WebGL Infrastructure
- **Modules:** `frontend/react-shell/src/lib/3d/` (`GtexWebGLHost.ts`, `GtexSceneViewport.tsx`, `GtexSceneRegistry.ts`, `productSceneLoaders.ts`, `disposeScene.ts`, `broadcast/AssetStreamingCache.ts`, `broadcast/AdaptiveQualityGovernor.ts`), plus new `lib/3d/assets/assetManifest.ts`, `lib/3d/assets/validateModels.ts`, `lib/3d/characters/AraCharacterRig.ts`, `lib/3d/characters/NpcAnimationController.ts`.
- **Asset & Licensing Actions:**
  - Archive verified commercial licence metadata for every runtime GLB/HDRI/texture in `assetManifest.ts` (including logging per-item `3dassets.dev` URLs for the 17 ingested GLBs, verifying the purchased Mixamo footballer mesh receipt, flagging the 4 Unity-retargeted clips & `training-field` for EULA clearance/replacement, and resolving `football_pbr.glb`, `cc0_championship_trophy.glb` [valid `0.165×0.292×0.119m` cup needing pivot centering + licence proof], and `cc0_ceremony_stage.glb`).
  - Deduplicate the 5 byte-identical GLB groups (saves >12 MB immediately); retire misnamed `royal_penthouse_box.glb` (dugout duplicate).
  - Draco + WebP/KTX2 compress `football-stadium.glb` (`11.29 MB → ≤3.5 MB`) and consolidate footballer base mesh (`20.1 MB → ≤1.8 MB`) with local offline WASM decoders in `public/decoders/`.
  - Establish shared **Ara 3D Gen** archetype loader contract (`AraCharacterRig.ts` + `NpcAnimationController.ts`; GPL-3.0 Blender add-on strictly excluded from runtime).
- **Gate 1.1 Exit Check:** Automated GLB validator passes all registered assets (world-space bbox verified, triangle budgets, `Y=0` pivot check, non-empty verified licence metadata, zero unapproved assets) + WebGL context-loss & graceful degradation test passes (never spins forever).

### Gate 1.2 — React & Backend SVG Elimination
- **React Modules:** Uninstall `lucide-react` & `recharts` in `frontend/react-shell/package.json`; install `@phosphor-icons/web` (MIT, pure WOFF2) + Canvas charting (`lightweight-charts` or GTEX Canvas2D); create `components/ui/GtexIcon.tsx`; migrate all **116 `lucide-react` files**; refactor `ApexWidgets.tsx`, `PlayerCard.tsx`, `RegenCard.tsx`, `PriceHistoryChart.tsx`, `MatchCenter.tsx`, `MatchTimelineScrubber.tsx`, `clubIdentityDefaults.ts`, `index.css`; remove `public/favicon.svg` & `public/branding/gtex-wordmark.svg` and replace with WebP/PNG.
- **Backend Modules:** Replace `backend/app/club_identity/crest_svg_builder.py` with structured 3D crest spec + raster WebP thumbnail generator; update `ai_studio_service.py`, `owner_console/storytelling.py` (remove `data:image/svg+xml` badges), `services/player_face_service.py`, and `players/router.py` (retire `?format=svg`, return WebP/PNG).
- **Gate 1.2 Exit Check:** Zero `.svg` files, zero inline `<svg>`, zero `data:image/svg+xml`, zero SVG CSS backgrounds, zero `lucide-react`/`recharts` in `frontend/react-shell` and `backend/app`; Pytest confirms zero `image/svg+xml` API responses.

### Gate 1.3 — Flutter SVG Elimination
- **Flutter Modules:** Remove `flutter_svg` from `frontend/pubspec.yaml`; migrate `gtex_22_auth_gateway.dart`, `gtex_account_signup_screens.dart`, `gtex_conversion_and_footer_section.dart`, `living_football_os_background.dart` to raster PNG/WebP + `phosphor_flutter` font icons + `CustomPainter`; remove all 3 `.svg` files (`gtex_app_icon.svg`, `gtex_crest_mark.svg`, `gtex_wordmark.svg`) and replace with high-DPI PNG/WebP.
- **Gate 1.3 Exit Check:** `flutter analyze` and `flutter test` pass with zero `flutter_svg` dependency and zero `.svg` assets in `frontend/`.

### Gate 1.4 — Cross-Platform Production Build, Browser DOM Scan, Asset Scan & Performance Verification
- **CI & Automated Gates:** Add `scripts/verify_zero_svg.py` and wire into `.github/workflows/quality-gates.yml` and `.github/workflows/react-shell-build.yml`.
- **Verification Required:**
  - Production builds pass for React (`ops/render/build-frontend.sh`), Backend (`pytest`), and Flutter (`flutter test` / build check).
  - Live Playwright browser DOM scan across all core routes at desktop (`1440×900`) and mobile (`390×844`) verifies **`document.querySelectorAll('svg').length === 0`**, zero `data:image/svg+xml` in computed CSS/images, and zero console/network errors.
  - Asset scan confirms zero `.svg` files in shipped bundles and all WebGL scenes stay within memory/FPS budgets.
  - Publish `GTEX_PHASE_1_IMPLEMENTATION_REPORT.md`.

---

## Phase 2 — Fully Playable 2D and 3D Football Gameplay (Highest Gameplay Priority)

- **Objective:** Upgrade the authoritative football simulation and 2D/3D presentation so all 22 players move intelligently, manager tactics visibly govern team behaviour, individual stamina/fatigue authentically degrades performance and visuals, and football actions look & feel real — integrated directly into live Matchday & squad fitness systems.
- **Exact Files / Modules Affected:**
  - *Backend:* `backend/app/match_engine/simulation/models.py`, `event_generator.py`, `possession_chain.py`, `decision_ai.py`, `squad_shape.py`, `ball_physics.py`, `strength.py`, `live_execution.py`; `backend/app/services/authoritative_spatial_simulation.py`; `backend/app/match_engine/services/match_simulation_service.py` + persistent club fitness bridge (`OwnerSquadPlayer.fitness`).
  - *Frontend 3D & 2D:* `frontend/react-shell/src/lib/3d/broadcast/MatchPitchLiveScene.tsx`, `SpatialInterpolator.ts`, `MixamoKitFootballer.ts`, `FootballAnimationStateMachine.ts`, `clipContact.json`, `GoalNetPhysicsAndSetPieces.ts`, `BroadcastOverlayHUD.tsx`; `frontend/react-shell/src/match2d/OrthographicPitch.tsx`, `matchStateAdapter.ts`, `playerRig.ts`; `frontend/react-shell/src/pages/MatchCenter.tsx`.
- **APIs Reused / Extended:** Reuse `/live-match/sessions/*`, `/matches/{id}/*`, `/match-engine/*`; extend `MatchViewerPlayerState` frame schema with per-player `stamina_pct`, `fatigue_state`, `tactical_role_intent`, `velocity`, and `animation_hint` under `SIMULATION_VERSION = "gtex-possession-2"`.
- **Assets Reused / Acquired:** Reuse compressed Mixamo kit rig + verified 65 Mixamo clips + verified `football-stadium.glb` + verified/CC0 football. Replace the 4 Unity-retargeted clips (`Gtex_Dribble_Run`, `Gtex_Strike`, `Gtex_Standing_Tackle`, `Gtex_Slump`) with pure Mixamo clips (unless EULA-cleared) and add missing Mixamo clips (sprint, 90°/180° turns, lofted cross, celebrations, exhausted idle, substitution wave) into `gtex_mixamo_clips_v2.glb`; retire legacy 26-bone `gtex_humanoid_footballer.glb`.
- **Immediate Hub Integration:** Connects directly to live club squads, hired manager tactical profiles, post-match `OwnerSquadPlayer.fitness`, Matchday history, and 2D/3D switching in `MatchCenter.tsx`.
- **Tests & Definition of Done:** Pytest A/B proofs (tactics + individual stamina + sub freshness + persistent fitness + `gtex-possession-1` historical replay compatibility), full 90' live browser playthroughs in 2D and 3D (0 console errors, zero open-play teleporting, all 22 players + referee active), `GTEX_PHASE_2_IMPLEMENTATION_REPORT.md`.

---

## Phase 3 — Computer Opponents (GTEX Challenge Matches) & TV-Style Spectators

- **Objective:** Enable owners to schedule & play fair, transparent friendly matches against computer-controlled clubs using canonical players/legends (zero market pollution) and let other users watch matches live as a TV broadcast — integrated directly into Competitions, Control Center, and Matchday navigation.
- **Exact Files / Modules Affected:**
  - *Backend:* New `backend/app/simulation_matchmaking/challenge_service.py` (simulation-only roster builder referencing canonical player/legend IDs read-only, transparent difficulty ladder, AI manager profile/substitution intelligence); extend `backend/app/simulation_matchmaking/router.py`, `backend/app/ai_manager/router.py`, `backend/app/live_matches/router.py` (live spectator session discovery & privacy-scrubbed stream).
  - *Frontend:* New `frontend/react-shell/src/pages/ChallengeMatches.tsx` (wired immediately into `AppShell` & `Competitions.tsx` / Matchday hub); upgrade `lib/3d/broadcast/CameraDirector.ts`, `SpectatorImmersionLayer.ts`, `useMatchSpectatorStream.ts`, `spectatorContract.ts`, `BroadcastOverlayHUD.tsx`, `MatchCenter.tsx`.
- **APIs Reused / Added:** Reuse `POST /simulation-matchmaking/quick-game`, `/ai-manager/*`, `/live-matches/{id}/*`. Add `GET /simulation-matchmaking/challenges`, `POST /simulation-matchmaking/challenges/{club_key}/start`, `GET /live-matches/spectator/feed`.
- **Strict Invariants:** Zero market share minting, zero `available_shares`/ownership/price mutation, zero hidden AI difficulty multipliers, zero private owner data leaked in spectator payloads.
- **Tests & Definition of Done:** Backend invariant tests verifying `total_shares`, `released_shares`, `available_shares`, and market prices stay byte-identical across 10 challenge matches; multi-session browser E2E proof (Owner A plays Challenge Match while User B joins as live TV spectator with multi-camera TV direction); `GTEX_PHASE_3_IMPLEMENTATION_REPORT.md`.

---

## Phase 4 — Complete Cinematic Matchday Experience & `GtexCinematicDirector` Foundation

- **Objective:** Transform matchday into a continuous broadcast event from stadium flyover through post-match studio AND **introduce the reusable `GtexCinematicDirector` event contract & controller foundation** (ADR-007) so all subsequent phases extend one unified cinematic engine.
- **Exact Files / Modules Affected:**
  - *Cinematic Foundation (New, Reusable Across Phases 4–10):* `frontend/react-shell/src/lib/3d/cinematics/GtexCinematicDirector.ts`, `cinematicContract.ts` (typed event contract for all **10 required event categories**: manager hiring/arrival, manager dismissal/departure, new player introductions, staff recruitment, trophy ceremonies, stadium openings, academy graduations, club milestones, major transfers, national-team presentations + matchday sequences), `ConversationalStageController.ts`, `CameraChoreographyPresets.ts`.
  - *Backend:* Extend `backend/app/live_matches/router.py` (`/pre-match`, `/lineups`, `/post-match`), `backend/app/live_match/router.py` (`/halftime/ready`), `backend/app/match_engine/services/match_report.py`, `backend/app/ai_gateway/*` (OpenAI-grounded post-match studio report from stored events only).
  - *Frontend Matchday:* `TunnelWalkoutScene.tsx`, `StadiumCeremonySystem.ts`, `MatchdayLineupBroadcast.tsx`, `MatchCenter.tsx`, `ReplayDirectorStudio.ts`, `useMatchFullTimeGovernance.ts`, plus new `lib/3d/scenes/DressingRoomScene.tsx`, `MatchHalfTimeStudio.tsx`, `MatchPostMatchStudio.tsx`.
- **Assets Reused / Acquired:** Reuse verified `football-stadium.glb`, Mixamo footballer rig, Ara manager rig, Poly Haven HDRIs, Mixkit sports audio. Build modular PBR dressing room interior (lockers, club jerseys, tactical board) using Poly Haven CC0 textures.
- **Immediate Hub Integration:** Post-match reports feed directly into Matchday history & Newsroom editorial triggers; every cinematic trigger enforces verified `backendReceiptId` from FastAPI.
- **Tests & Definition of Done:** Unit tests verifying `GtexCinematicDirector` supports all 10 event contracts, rejects unverified/client-invented triggers, and disposes cleanly; full live visual playthrough of Aerial Flyover → Dressing Room → Tunnel Walkout → Lineup → Live Event Camera Cuts → Half-Time Studio → Full-Time & MOTM → Post-Match Studio (zero fabricated OpenAI facts); `GTEX_PHASE_4_IMPLEMENTATION_REPORT.md`.

---

## Phase 5 — The Living Club World & Owner's Hub

- **Objective:** Turn club ownership into a cohesive, explorable 3D football institution connected immediately to backend club facilities, stadium capacity, trophies, board governance, and `GtexCinematicDirector` (stadium openings, trophy ceremonies, club milestones).
- **Exact Files / Modules Affected:**
  - *Backend:* Reuse & verify `backend/app/club_infra_engine/router.py`, `backend/app/owner_console/router.py` (`/campus/layout`, `/campus/construct`, `/governance/*`), `backend/app/club_identity/trophies/router.py`.
  - *Frontend:* Upgrade `ClubOperationsCentre3D.tsx`, `CampusBuilder3D.tsx`, `StadiumCampusScene.tsx`, `BoardroomScene.tsx`, `CeremonyScene.tsx`, `ControlCenter.tsx`, `ClubCampus.tsx`, `ClubStory.tsx`, `AppShell.tsx`; add dedicated `ExecutiveOfficeScene.tsx`, `VipExecutiveBoxScene.tsx`, `TrophyRoomScene.tsx`.
- **Assets Reused / Acquired:**
  - Reuse `stage_1_site_prep.glb` .. `stage_5_finishing.glb`, `construction_crane_site.glb`, and all 28 proprietary campus GLBs upgraded with verified Poly Haven / ambientCG CC0 PBR texture maps.
  - Replace misnamed `royal_penthouse_box.glb` (dugout duplicate) and miniature Kenney furniture with realistic PBR Executive Owner Office, VIP Executive Box overlooking the stadium, Boardroom with seated Ara participants, and Interactive 3D Trophy Room populated strictly from earned trophies (using in-house PBR trophies or licence-verified & pivot-centered `cc0_championship_trophy.glb`).
- **Immediate Hub Integration:** Stadium upgrades and facility completions immediately update `ControlCenter.tsx`, `ClubCampus.tsx`, `ClubStory.tsx`, and trigger `GtexCinematicDirector` (`stadium_opening`, `club_milestone`, `trophy_ceremony`) + Newsroom event hooks.
- **Tests & Definition of Done:** Live E2E journey navigating Owner's Office → VIP Box → Boardroom → Trophy Room → Stadium Expansion (real backend upgrade from 5,000-seat starter stadium → construction stages → completed DB state) → Campus facilities; `GTEX_PHASE_5_IMPLEMENTATION_REPORT.md`.

---

## Phase 6 — Ara Staff Characters & Staff Employment System

- **Objective:** Populate GTEX with believable, animated Ara 3D human staff across the rebuilt staff market, contract negotiations, manager unveiling ceremonies, and context-sensitive boardroom dismissals — extending `GtexCinematicDirector` (`manager_hiring_arrival`, `manager_dismissal_departure`, `staff_recruitment`).
- **Exact Files / Modules Affected:**
  - *Backend:* Reuse authoritative `living_staff_market.py`, `regen_staff_catalog.py`, `staff_supply.py`, `autonomous_staff_engine.py`, `owner_console/router.py` (13 staff + 3 manager/dismiss routes); add deterministic `ara_character_profile` serializer field on staff DTOs (strictly preserving `staff_portraits/` for real staff).
  - *Frontend:* Rebuild `frontend/react-shell/src/pages/StaffMarket.tsx`, upgrade `StaffEmploymentModal.tsx`, `ManagerArrivalScene.tsx`, `BoardroomScene.tsx`; add `StaffCandidateViewport3D.tsx` and `ManagerDismissalScene.tsx` registered into `GtexCinematicDirector`.
- **Assets & Licensing:** Ara 3D Gen (`olatunde85/3d-gen`, MIT core / MakeHuman CC0 / CMU mocap; GPL-3.0 Blender add-on strictly offline) — 16–24 cached archetype GLBs parametrically driving all 17,000+ regen staff.
- **Immediate Hub Integration:** Hiring/dismissing immediately updates Owner Console staff roster, club payroll/severance ledger, `Inbox.tsx` notifications, `Newsroom.tsx` headlines, and club employment history — preserving Owner ≠ Manager authority.
- **Tests & Definition of Done:** Full live backend+browser E2E journey (vacancy → search/filter → 3D Ara inspection → offer/negotiate → ratify → `manager_hiring_arrival` ceremony → backend-confirmed dismissal → context-aware `manager_dismissal_departure` & severance → free agency with career history intact, zero duplicate staff records); `GTEX_PHASE_6_IMPLEMENTATION_REPORT.md`.

---

## Phase 7 — Complete Club Creation & 3D Identity Studio

- **Objective:** Rebuild club onboarding with genuine interactive 3D Crest Studio, 3D Jersey Studio on a humanoid Mixamo player model, squad/manager connection, and cinematic stadium inauguration via `GtexCinematicDirector` (`stadium_opening`, `new_player_introduction`) — with zero SVG anywhere.
- **Exact Files / Modules Affected:**
  - *Backend:* `backend/app/club_identity/ai_studio_service.py` (3D crest spec + OpenAI rationale + WebP preview), `club_identity/jerseys/router.py`, `owner_console/router.py` (`/onboarding`, `/clubs/claim`, `/clubs/{id}/activate`, `/confirm-squad`, `/onboarding/staff`).
  - *Frontend:* Upgrade `Onboarding.tsx`, `ClubIdentityStudio.tsx`, `clubIdentityDefaults.ts`, `ClubTakeoverScene.tsx`, `JerseyTurntable.tsx`; build `CrestStudio3D.tsx` and `JerseyStudio3D.tsx`.
- **Immediate Hub Integration:** Persisted 3D crest & Home/Away/Third/GK kits immediately propagate into Club HQ, Campus signage, Trophy Room, Broadcast HUD, and Matchday Mixamo footballers.
- **Tests & Definition of Done:** Full live E2E club creation flow from scratch through stadium inauguration and live matchday rendering with zero SVG; `GTEX_PHASE_7_IMPLEMENTATION_REPORT.md`.

---

## Phase 8 — Academy, Youth Development & Player Presentations

- **Objective:** Bring the youth academy to life as a 3D training & development hub connected immediately to real academy profiles, prospects, training runs, first-team promotions, marquee transfers, and regional/global awards — extending `GtexCinematicDirector` (`academy_graduation`, `new_player_introduction`, `major_transfer`, `trophy_ceremony`).
- **Exact Files / Modules Affected:**
  - *Backend:* `backend/app/academy/api/router.py`, `backend/app/awards/router.py`, `backend/app/regen_universe/router.py`, `backend/app/regen_creation/router.py`, `owner_console/router.py` (`/academy/intake`, `/contract`, `/promote`).
  - *Frontend:* Upgrade `Academy.tsx` (mount `AcademyGroundScene.tsx` directly — currently disconnected), `RegenWorld.tsx`, `RegenAwards.tsx`, `CeremonyScene.tsx`; add `AcademyTraining3DScene.tsx` (passing, shooting, finishing, defending, GK, set-piece drills with young Mixamo players & Ara coaches) and `PlayerEmergenceCeremony.tsx` wired through `GtexCinematicDirector`.
- **Asset Gate:** Resolve Unity `training-field` EULA check (or replace with clean CC0/in-house training pitch before Phase 8).
- **Immediate Hub Integration:** Training runs read/write real backend development endpoints; promotions immediately update First-Team Squad, Academy roster, `ControlCenter.tsx`, `Inbox.tsx`, and `Newsroom.tsx`.
- **Tests & Definition of Done:** Live E2E proof that training triggers real backend development runs (zero client-granted stats), promotion syncs across squad + academy + newsroom, and awards display strictly eligible backend nominees/winners with 3D trophies; `GTEX_PHASE_8_IMPLEMENTATION_REPORT.md`.

---

## Phase 9 — Platform-Wide Hub Completion, Remaining Ecosystem Modules & Cross-Department Regression

- **Objective:** Complete remaining ecosystem upgrades (DMs/Messaging polish, OpenAI Newsroom sync, Prestige Showroom & Private Jet interior, Competitions/National-Team Rental UX & `national_team_presentation` / `major_transfer` cinematics) AND execute **platform-wide cross-department integration, full regression testing across all 15 Protected Production Systems, and coherent multi-journey verification** (building on features already integrated in Phases 2–8, NOT repairing disconnected prototypes).
- **Exact Files / Modules Affected:**
  - *Owner's Console & Shell:* `ControlCenter.tsx`, `AppShell.tsx` (unified command navigation across all 16 hub destinations).
  - *Messaging:* `Inbox.tsx`, `Community.tsx`, `backend/app/owner_console/comms_persistence.py`, `community_engine/router.py` (DMs, staff/squad rooms, unread counts, search, filters, strict privacy isolation).
  - *Newsroom:* `Newsroom.tsx`, `backend/app/news_engine/router.py`, `services/gtex_news_engine.py` (OpenAI editorial grounded in real club events; confidential comms strictly isolated from public news).
  - *Showroom & Private Jet:* `Showroom.tsx`, `LuxuryTurntableScene.tsx`, `PrestigeShowroomScene.tsx` — add airport tarmac + boarding stairs + **real 3D Executive Cabin Interior & Cockpit** (requires explicit owner approval of Phase 9 Jet Interior path in `GTEX_PHASE_1_READINESS_GATE.md`; merge `chronos_tourbillon_watch.glb` 188 draw calls to ≤5).
  - *Competitions, National-Team Rental & Friendly Matchmaking:* `Competitions.tsx`, `CompetitionDetail.tsx`, `NationalTeam.tsx`, `national_team_engine/router.py`, `competitions/router.py`, `simulation_matchmaking/router.py` (strict `entryFee = 0`, rental-only national-team participation, wired to `GtexCinematicDirector` `national_team_presentation` & `trophy_ceremony`).
- **Tests & Definition of Done:**
  - Cross-department E2E regression suite proving coherent multi-step owner journeys: (a) Stadium upgrade → Campus 3D + Owner Console + Newsroom; (b) Manager dismissal → Staff Market + Boardroom + Inbox + Club History; (c) Academy promotion → Squad + Academy + Newsroom; (d) National-team rental → 10-step rental + free entry + `national_team_presentation` + zero share minting; (e) Full regression pass over all 15 Protected Production Systems.
  - `GTEX_PHASE_9_IMPLEMENTATION_REPORT.md`.

---

## Phase 10 — Cinematic Storytelling Depth, Human Emotion & Full Polish Pass

- **Objective:** Elevate human expression, facial animation, conversational staging, audio ambience, and cross-scene pacing across all **10 `GtexCinematicDirector` event categories** established in Phase 4 and extended in Phases 5–9, ensuring every moment feels cohesive, responsive, and within strict frame-time/memory budgets.
- **Exact Files / Modules Affected:**
  - Extend `frontend/react-shell/src/lib/3d/cinematics/` (`FacialExpressionController.ts`, enhanced `ConversationalStageController.ts` eye contact / posture / gesture blending, `CinematicAudioDirector.ts`).
  - Final polish across owner–manager meetings, contract negotiations, context-aware dismissals, staff hiring, player signings, boardroom disputes, academy emergence, trophy lifts, regional/global awards, stadium inauguration/expansion, jet arrivals, and club milestones.
- **Tests & Definition of Done:** Full unit + integration + live browser playthrough verification across all 10 cinematic event categories confirming `backendReceiptId` honesty enforcement, distinct emotional performances, zero GPU memory leaks across 20 consecutive scene transitions, and desktop/mobile performance targets; `GTEX_PHASE_10_IMPLEMENTATION_REPORT.md`.

---

## Final Release Gate (Post-Phase 10)
Execute full end-to-end and staging/production-readiness verification across Gameplay, Club Environment, Employment, Academy, Club Ecosystem, Zero-SVG Verification, Financial & Market Integrity, All 15 Protected Production Systems, and Device Performance Budgets, producing all 7 final release documents:
- `GTEX_FINAL_ACCEPTANCE_REPORT.md`
- `GTEX_FINAL_ASSET_AND_LICENSE_REGISTER.md`
- `GTEX_FINAL_SVG_ZERO_VERIFICATION.md`
- `GTEX_GAMEPLAY_ACCEPTANCE_REPORT.md`
- `GTEX_CINEMATIC_SCENE_INVENTORY.md`
- `GTEX_END_TO_END_TEST_REPORT.md`
- `GTEX_REMAINING_BLOCKERS.md`
