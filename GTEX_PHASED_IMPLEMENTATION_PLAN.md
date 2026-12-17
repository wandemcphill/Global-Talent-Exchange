# GTEX — Phased Implementation Plan (Phases 1–10 + Release Gate)

**Baseline Commit:** `559abe7` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`)  
**Execution Governance:** Execute **strictly one phase at a time** on a dedicated feature branch from `main` inside the existing GTEX repository. No phase begins until the preceding phase passes all unit, integration, build, mobile, asset, console, and visual playthrough gates and publishes `GTEX_PHASE_X_IMPLEMENTATION_REPORT.md`.

---

## Pre-Phase-1 Prerequisite
- Sync into a full Git checkout of `https://github.com/wandemcphill/Global-Talent-Exchange.git`, verify clean `main` baseline, create feature branch `feat/gtex-immersive-3d-world`, and preserve all existing user work.

---

## Phase 1 — 3D Foundation, Asset Infrastructure & Zero-SVG Enforcement

- **Objective:** Establish one verified, budgeted 3D asset & character foundation and achieve **100% Zero-SVG** across React, Flutter, and Backend before building new feature scenes.
- **Exact Files / Modules Affected:**
  - *3D Foundation:* `frontend/react-shell/src/lib/3d/GtexWebGLHost.ts`, `GtexSceneViewport.tsx`, `GtexSceneRegistry.ts`, `productSceneLoaders.ts`, `disposeScene.ts`, `broadcast/AssetStreamingCache.ts`, `broadcast/AdaptiveQualityGovernor.ts`, plus new `lib/3d/assets/assetManifest.ts`, `lib/3d/assets/validateModels.ts`, `lib/3d/characters/AraCharacterRig.ts`, `lib/3d/characters/NpcAnimationController.ts`.
  - *Zero-SVG React:* Uninstall `lucide-react` & `recharts` in `frontend/react-shell/package.json`; add `@phosphor-icons/web` + `components/ui/GtexIcon.tsx`; migrate all 116 `lucide-react` files; refactor `ApexWidgets.tsx`, `PlayerCard.tsx`, `RegenCard.tsx`, `PriceHistoryChart.tsx`, `MatchCenter.tsx`, `MatchTimelineScrubber.tsx`, `clubIdentityDefaults.ts`, `index.css`; delete 2 public `.svg` files and replace with WebP/PNG.
  - *Zero-SVG Flutter:* Remove `flutter_svg` in `frontend/pubspec.yaml`; update `gtex_22_auth_gateway.dart`, `gtex_account_signup_screens.dart`, `gtex_conversion_and_footer_section.dart`, `living_football_os_background.dart`; replace 3 `.svg` files with PNG/WebP.
  - *Zero-SVG Backend:* Replace `backend/app/club_identity/crest_svg_builder.py`, update `ai_studio_service.py`, `owner_console/storytelling.py`, `services/player_face_service.py`, and `players/router.py` (`format=svg` removed).
  - *CI Gate:* `scripts/verify_zero_svg.py`, `.github/workflows/quality-gates.yml`, `.github/workflows/react-shell-build.yml`.
- **APIs Reused / Modified:** Modify `GET /players/{id}/avatar`, `POST /owner/clubs/*/studio/*`, and storytelling responses to return structured 3D specs + `image/webp` raster thumbnails (zero `image/svg+xml`).
- **Assets Reused & Optimized:** Deduplicate the 5 identical GLB groups (saves >12 MB immediately); Draco + WebP/KTX2 compress `football-stadium.glb` (`11.29 MB → ≤3.5 MB`) and consolidate `gtex_gt_mixamo_kit.glb` + `gtex_home_kit_mixamo.glb` (`20.1 MB → ≤1.8 MB`); reuse all 4 Poly Haven HDRIs.
- **Assets to Acquire / License Gates:** Verify licenses for the 14 `3dassets.dev ingest` GLBs; integrate verified **Ara 3D Gen** (`olatunde85/3d-gen`, MIT/CC0/CMU) base archetype template GLBs (16–24 archetypes) for shared NPC character infrastructure.
- **Risks & Dependencies:** 116-file icon migration could introduce missing icon names or layout shifts; Draco/KTX2 WASM decoders must load offline/locally from `public/decoders/`.
- **Tests & Definition of Done:**
  - `scripts/verify_zero_svg.py` passes with **0 SVG files, 0 SVG deps, 0 `<svg>` in build output, 0 `image/svg+xml` backend responses**.
  - Automated GLB validator passes all registered assets (triangle budgets, valid non-zero bbox, `Y=0` pivot check, license field non-empty).
  - WebGL context-loss & fallback test proves failed GLB loads degrade gracefully without spinning forever.
  - Desktop (`1440×900`) and mobile (`390×844`) browser verification + `GTEX_PHASE_1_IMPLEMENTATION_REPORT.md`.

---

## Phase 2 — Fully Playable 2D and 3D Football Gameplay (Highest Gameplay Priority)

- **Objective:** Upgrade the authoritative football simulation and 2D/3D presentation so all 22 players move intelligently, manager tactics visibly govern team behaviour, individual stamina/fatigue authentically degrades performance and visuals, and football actions look & feel real.
- **Exact Files / Modules Affected:**
  - *Backend:* `backend/app/match_engine/simulation/models.py`, `event_generator.py`, `possession_chain.py`, `decision_ai.py`, `squad_shape.py`, `ball_physics.py`, `strength.py`, `live_execution.py`; `backend/app/services/authoritative_spatial_simulation.py`; `backend/app/match_engine/services/match_simulation_service.py` + persistent club fitness bridge (`OwnerSquadPlayer.fitness`).
  - *Frontend 3D & 2D:* `frontend/react-shell/src/lib/3d/broadcast/MatchPitchLiveScene.tsx`, `SpatialInterpolator.ts`, `MixamoKitFootballer.ts`, `FootballAnimationStateMachine.ts`, `clipContact.json`, `GoalNetPhysicsAndSetPieces.ts`, `BroadcastOverlayHUD.tsx`; `frontend/react-shell/src/match2d/OrthographicPitch.tsx`, `matchStateAdapter.ts`, `playerRig.ts`; `frontend/react-shell/src/pages/MatchCenter.tsx`.
- **APIs Reused / Extended:** Reuse `/live-match/sessions/*`, `/matches/{id}/*`, `/match-engine/*`; extend `MatchViewerPlayerState` frame schema with per-player `stamina_pct`, `fatigue_state`, `tactical_role_intent`, `velocity`, and `animation_hint` under `SIMULATION_VERSION = "gtex-possession-2"`.
- **Assets Reused / Acquired:** Reuse compressed Mixamo kit rig + `gtex_mixamo_clips.glb` + `football-stadium.glb` + `football_pbr.glb`. Acquire missing Mixamo clips (sprint, sharp 90°/180° turns, lofted cross, goal celebrations, exhausted hands-on-knees idle, substitution wave) into `gtex_mixamo_clips_v2.glb`.
- **Risks & Dependencies:** Depends on Phase 1 asset/rig foundation. Must preserve deterministic seeded replay (`gtex-possession-1` legacy replay compatibility) and strict Owner ≠ Manager authority.
- **Tests & Definition of Done:**
  - Pytest A/B proofs: tactics visibly alter defensive line/pressing/width; individual stamina degrades speed/passing/decision accuracy; fresh substitutes produce measurable late-match uplift; persistent squad fatigue updates post-match.
  - Full live browser playthroughs (kickoff → 90') in both **2D and 3D**: all 22 players active, zero teleporting in open play, ball physics & GK dives look believable, goals/stats/commentary/replay 100% consistent, 0 console errors.
  - `GTEX_PHASE_2_IMPLEMENTATION_REPORT.md`.

---

## Phase 3 — Computer Opponents (GTEX Challenge Matches) & TV-Style Spectators

- **Objective:** Enable owners to schedule & play fair, transparent friendly matches against computer-controlled clubs using canonical players/legends (zero market pollution) and let other users watch matches live as a TV broadcast.
- **Exact Files / Modules Affected:**
  - *Backend:* New `backend/app/simulation_matchmaking/challenge_service.py` (simulation-only roster builder referencing canonical player/legend IDs read-only, transparent difficulty ladder, AI manager profile/substitution intelligence); extend `backend/app/simulation_matchmaking/router.py`, `backend/app/ai_manager/router.py`, `backend/app/live_matches/router.py` (live spectator session discovery & privacy-scrubbed stream).
  - *Frontend:* New `frontend/react-shell/src/pages/ChallengeMatches.tsx` (integrated into Competitions/Matchday hub); upgrade `lib/3d/broadcast/CameraDirector.ts`, `SpectatorImmersionLayer.ts`, `useMatchSpectatorStream.ts`, `spectatorContract.ts`, `BroadcastOverlayHUD.tsx`, `MatchCenter.tsx`.
- **APIs Reused / Added:** Reuse `POST /simulation-matchmaking/quick-game`, `/ai-manager/*`, `/live-matches/{id}/*`. Add `GET /simulation-matchmaking/challenges` (tiered computer clubs + GSI + manager + difficulty preview), `POST /simulation-matchmaking/challenges/{club_key}/start`, `GET /live-matches/spectator/feed`.
- **Licensing / Invariants:** Zero market share minting, zero ownership/price mutation, zero hidden AI difficulty multipliers, zero private owner data leaked in spectator payloads.
- **Tests & Definition of Done:**
  - Backend invariant tests verifying `total_shares`, `released_shares`, `available_shares`, and market prices remain byte-identical before and after 10 computer challenge matches.
  - Multi-session browser E2E test: Owner A plays full Challenge Match while User B joins as live TV spectator with automatic multi-camera switching (broadcast, tactical, close-up, dugout, goal replay) and privacy-safe HUD.
  - `GTEX_PHASE_3_IMPLEMENTATION_REPORT.md`.

---

## Phase 4 — Complete Cinematic Matchday Experience

- **Objective:** Transform matchday into a continuous broadcast event from stadium flyover through post-match studio.
- **Exact Files / Modules Affected:**
  - *Backend:* Extend `backend/app/live_matches/router.py` (`/pre-match`, `/lineups`, `/post-match`), `backend/app/live_match/router.py` (`/halftime/ready`), `backend/app/match_engine/services/match_report.py`, `backend/app/ai_gateway/*` (OpenAI-grounded post-match studio report from stored events only).
  - *Frontend:* `TunnelWalkoutScene.tsx`, `StadiumCeremonySystem.ts`, `MatchdayLineupBroadcast.tsx`, `MatchCenter.tsx`, `ReplayDirectorStudio.ts`, `useMatchFullTimeGovernance.ts`, plus new `lib/3d/scenes/DressingRoomScene.tsx`, `MatchHalfTimeStudio.tsx`, `MatchPostMatchStudio.tsx`.
- **Assets Reused / Acquired:** Reuse `football-stadium.glb`, Mixamo footballer rig, Ara manager rig, HDRIs, stadium audio. Build modular PBR dressing room interior (lockers, club jerseys, tactical board) using Poly Haven CC0 textures.
- **Tests & Definition of Done:**
  - Visual playthrough of full arc: Aerial Flyover → Dressing Room → Tunnel Walkout → Official Starting XI/Subs Lineup → Kickoff → Live Event Camera Cuts (Goals/Cards/Subs/VAR-when-triggered) → Half-Time Studio (real stats, fatigue, permitted tactical adjustment affecting 2nd half) → Full-Time Reactions & MOTM → Post-Match Studio (zero fabricated facts).
  - `GTEX_PHASE_4_IMPLEMENTATION_REPORT.md`.

---

## Phase 5 — The Living Club World & Owner's Hub

- **Objective:** Turn club ownership into a cohesive, explorable 3D football institution connected seamlessly to backend club facilities, stadium capacity, trophies, and board governance.
- **Exact Files / Modules Affected:**
  - *Backend:* Reuse & verify `backend/app/club_infra_engine/router.py`, `backend/app/owner_console/router.py` (`/campus/layout`, `/campus/construct`, `/governance/*`), `backend/app/club_identity/trophies/router.py`.
  - *Frontend:* Upgrade `ClubOperationsCentre3D.tsx`, `CampusBuilder3D.tsx`, `StadiumCampusScene.tsx`, `BoardroomScene.tsx`, `CeremonyScene.tsx`, `ControlCenter.tsx`, `ClubCampus.tsx`, `ClubStory.tsx`, `AppShell.tsx`; add dedicated `ExecutiveOfficeScene.tsx`, `VipExecutiveBoxScene.tsx`, `TrophyRoomScene.tsx`.
- **Assets Reused / Acquired:**
  - Reuse `stage_1_site_prep.glb` .. `stage_5_finishing.glb`, `construction_crane_site.glb`, and all 28 campus GLBs upgraded with shared PBR texture maps.
  - **Replace broken placeholders:** Retire `royal_penthouse_box.glb` (dugout duplicate), `cc0_championship_trophy.glb` (`0×0×0`), and Kenney miniature furniture (`models/furniture/*`); build realistic PBR Executive Owner Office, VIP Executive Box overlooking the stadium, Boardroom with seated Ara participants, and Interactive 3D Trophy Room populated strictly from real earned trophies.
- **Tests & Definition of Done:**
  - E2E journey: navigate Owner's Office → VIP Box → Boardroom → Trophy Room → Stadium Expansion (order real backend upgrade from 5,000-seat starter stadium → observe construction stages → verify completed state matches DB) → Campus facilities.
  - `GTEX_PHASE_5_IMPLEMENTATION_REPORT.md`.

---

## Phase 6 — Ara Staff Characters & Staff Employment System

- **Objective:** Populate GTEX with believable, animated Ara 3D human staff across the rebuilt staff market, contract negotiations, manager unveiling ceremonies, and context-sensitive boardroom dismissals.
- **Exact Files / Modules Affected:**
  - *Backend:* Reuse authoritative `living_staff_market.py`, `regen_staff_catalog.py`, `staff_supply.py`, `autonomous_staff_engine.py`, `owner_console/router.py` (13 staff routes + manager hire/fire/dismiss routes); add deterministic `ara_character_profile` serializer field on staff DTOs (preserving `staff_portraits/` for real staff).
  - *Frontend:* Rebuild `frontend/react-shell/src/pages/StaffMarket.tsx` (currently 314L with no 3D), upgrade `StaffEmploymentModal.tsx`, `ManagerArrivalScene.tsx`, `BoardroomScene.tsx`; add `StaffCandidateViewport3D.tsx` and `ManagerDismissalScene.tsx`.
- **Assets & Licensing:** Ara 3D Gen (`olatunde85/3d-gen`, MIT core / MakeHuman CC0 / CMU mocap; zero GPL-3.0 in runtime) — 16–24 cached archetype GLBs driving all 17,000+ regen staff parametrically.
- **Tests & Definition of Done:**
  - Full verified backend+browser journey: identify vacancy → search/filter/compare candidates → inspect 3D Ara profile → make offer / negotiate contract terms → ratify contract → watch manager arrival/handshake ceremony → trigger backend-confirmed dismissal → observe context-aware boardroom dismissal & severance → confirm vacancy re-opened & staff member enters free agency with career history intact (zero duplicate staff records).
  - `GTEX_PHASE_6_IMPLEMENTATION_REPORT.md`.

---

## Phase 7 — Complete Club Creation & 3D Identity Studio

- **Objective:** Rebuild club onboarding with genuine interactive 3D Crest Studio, 3D Jersey Studio on a humanoid player model, squad/manager connection, and cinematic stadium inauguration — with zero SVG anywhere.
- **Exact Files / Modules Affected:**
  - *Backend:* `backend/app/club_identity/ai_studio_service.py` (3D crest spec + OpenAI rationale + WebP preview), `club_identity/jerseys/router.py`, `owner_console/router.py` (`/onboarding`, `/clubs/claim`, `/clubs/{id}/activate`, `/confirm-squad`, `/onboarding/staff`).
  - *Frontend:* Upgrade `Onboarding.tsx`, `ClubIdentityStudio.tsx`, `clubIdentityDefaults.ts`, `ClubTakeoverScene.tsx`, `JerseyTurntable.tsx`; build `CrestStudio3D.tsx` (3D extruded shield/roundel/pennant/diamond, metallic gold/silver finishes, symbols, stars, relief, borders, initials, rotatable/zoomable, exported to jerseys/stadium/HQ/broadcast/trophies) and `JerseyStudio3D.tsx` (Home/Away/Third/GK kits on Mixamo footballer model with live patterns, collars, shorts, socks, numbers, crest, sponsor).
- **Tests & Definition of Done:**
  - E2E club creation flow from scratch: name/colors → 3D crest → 3D home/away/third/GK kits → squad selection → manager appointment → cinematic stadium inauguration → verify persistence in backend and live rendering of the custom 3D crest/kit in Club HQ & Matchday.
  - `GTEX_PHASE_7_IMPLEMENTATION_REPORT.md`.

---

## Phase 8 — Academy, Youth Development & Player Presentations

- **Objective:** Bring the youth academy to life as a 3D training & development hub connected to real academy profiles, prospects, training runs, first-team promotions, and regional/season awards.
- **Exact Files / Modules Affected:**
  - *Backend:* `backend/app/academy/api/router.py`, `backend/app/awards/router.py`, `backend/app/regen_universe/router.py`, `backend/app/regen_creation/router.py`, `owner_console/router.py` (`/academy/intake`, `/contract`, `/promote`).
  - *Frontend:* Upgrade `Academy.tsx` (connect `AcademyGroundScene.tsx` directly — currently disconnected!), `RegenWorld.tsx`, `RegenAwards.tsx`, `CeremonyScene.tsx`; add `AcademyTraining3DScene.tsx` (passing, shooting, finishing, defending, GK, set-piece drills with young Mixamo players & Ara coaches) and `PlayerEmergenceCeremony.tsx` (wonderkid intake, graduation, debut, regional awards with real eligibility/nominees/3D trophies).
- **Tests & Definition of Done:**
  - Verify training sessions trigger/read real backend development runs (no arbitrary animation-granted stats), promotion updates both academy & first-team squad records, and awards display strictly eligible backend nominees/winners.
  - `GTEX_PHASE_8_IMPLEMENTATION_REPORT.md`.

---

## Phase 9 — Connect the Entire GTEX Hub (Comms, Newsroom, Showroom, Competitions, National Team, Matchmaking)

- **Objective:** Unify every department around shared club state and real cross-department event propagation.
- **Exact Files / Modules Affected:**
  - *Owner's Console:* `ControlCenter.tsx`, `AppShell.tsx` (command environment linking all 16 hub destinations).
  - *Messaging:* `Inbox.tsx`, `Community.tsx`, `backend/app/owner_console/comms_persistence.py`, `community_engine/router.py` (DMs, staff/squad rooms, unread counts, search, filters, strict privacy).
  - *Newsroom:* `Newsroom.tsx`, `backend/app/news_engine/router.py`, `services/gtex_news_engine.py` (OpenAI editorial grounded in real club events; confidential comms strictly isolated from public news).
  - *Showroom & Private Jet:* `Showroom.tsx`, `LuxuryTurntableScene.tsx`, `PrestigeShowroomScene.tsx` — add airport tarmac + boarding stairs + **real 3D Executive Cabin Interior & Cockpit** (requires Phase 9 asset approval gate from `GTEX_3D_ASSET_REGISTER.md` Section 5; merge `chronos_tourbillon_watch.glb` 188 draw calls to ≤5).
  - *Competitions, National Team Rental & Friendly Matchmaking:* `Competitions.tsx`, `CompetitionDetail.tsx`, `NationalTeam.tsx`, `national_team_engine/router.py`, `competitions/router.py`, `simulation_matchmaking/router.py` (preserve strict `entryFee = 0`, rental-only national-team participation, club friendly challenge accept/confirm/play loop).
- **Tests & Definition of Done:**
  - Cross-department propagation E2E proof: (a) Stadium upgrade updates Campus 3D + Owner Console + Newsroom; (b) Manager dismissal updates Staff Market + Boardroom + Inbox + Club History; (c) Academy promotion updates Squad + Academy + Newsroom; (d) National-team rental completes 10-step journey with zero entry fee and zero share minting.
  - `GTEX_PHASE_9_IMPLEMENTATION_REPORT.md`.

---

## Phase 10 — Cinematic Storytelling, Human Emotion & Reusable Presentation Engine

- **Objective:** Consolidate all conversational and cinematic moments onto one expressive, honest, event-driven presentation engine.
- **Exact Files / Modules Affected:**
  - New `frontend/react-shell/src/lib/3d/cinematics/GtexCinematicDirector.ts`, `ConversationalStageController.ts`, `FacialExpressionController.ts`, `CameraChoreographyPresets.ts`.
  - Wire across: owner–manager meetings, contract negotiations, context-aware dismissals, staff hiring, player signings, boardroom disputes, academy emergence, trophy lifts, regional awards, stadium inauguration/expansion, jet arrivals, and club gala.
- **Honesty Guardrails:** Enforce `backendReceiptId` verification on every cinematic trigger so no sequence can ever fire for an uncommitted or fabricated event.
- **Tests & Definition of Done:**
  - Unit & integration tests verifying every cinematic/conversational event rejects unverified triggers, plays distinct emotional animations/dialogue matching context, disposes cleanly on exit, and hits frame-time budgets across desktop and mobile.
  - `GTEX_PHASE_10_IMPLEMENTATION_REPORT.md`.

---

## Final Release Gate (Post-Phase 10)
Execute full end-to-end verification across Gameplay, Club Environment, Employment, Academy, Club Ecosystem, Zero-SVG Verification, Financial & Market Integrity, and Device Performance Budgets, producing all 7 final release documents:
- `GTEX_FINAL_ACCEPTANCE_REPORT.md`
- `GTEX_FINAL_ASSET_AND_LICENSE_REGISTER.md`
- `GTEX_FINAL_SVG_ZERO_VERIFICATION.md`
- `GTEX_GAMEPLAY_ACCEPTANCE_REPORT.md`
- `GTEX_CINEMATIC_SCENE_INVENTORY.md`
- `GTEX_END_TO_END_TEST_REPORT.md`
- `GTEX_REMAINING_BLOCKERS.md`
