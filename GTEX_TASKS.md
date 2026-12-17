# GTEX Task Gates

This file records the completed Unity Windows 64 (`Gtex_Test_Migration`) build/bridge gates (`P0`–`P6V`, `P7-FE`, `P7-FEV`, `P9-SHELL`) and establishes the canonical execution pointer for the active **GTEX Immersive 3D World & Living Hub Overhaul**.

## Architecture Scope Clarification (Updated 2026-12-17)
- **Active Primary Browser 3D Overhaul (Phases 0–10):** Governed by `GTEX_PHASED_IMPLEMENTATION_PLAN.md`, `GTEX_ARCHITECTURE_DECISIONS.md`, and `GTEX_PHASE_1_READINESS_GATE.md`. Primary browser runtime is **React + Three.js** (`frontend/react-shell/src/lib/3d/`), backed by **FastAPI** (`backend/app/`), with **Flutter** (`frontend/lib/`) as the mobile companion.
- **Preserved Unity Windows 64 Runtime (`Gtex_Test_Migration`):** Historical phases `P0` through `P6V` below apply exclusively to the standalone Windows 64 Unity runtime (`GTEX_OriginalVisualRuntime` + `VisualBridge`). Unity is preserved intact and must never have its batchmode builds broken, but it is **not** a competing source of truth for the primary browser 3D experience.

Rules:
- Only implement phases marked `READY`
- Do not start phases marked `BLOCKED`
- A blocked phase becomes ready only after its gate is satisfied
- Preserve build stability before expanding architecture

## Current Target

- Visual product bar is locked to Football Manager 23 class — see `Docs/GTEX_VISUAL_QUALITY_BAR.md` and `GTEX_ARCHITECTURE_DECISIONS.md`
- Primary browser 3D visual path is **React + Three.js** (`frontend/react-shell/src/lib/3d/`)
- Standalone Windows 64 Unity visual path remains `GTEX_OriginalVisualRuntime` + `VisualBridge` (`P6V` `COMPLETE`)
- Flat / fake 2.5D placeholders must not be shipped as the product 3D match visual
- `P5`, `P6`, `P6V`, `P7-FE`, `P7-FEV`, and `P9-SHELL` are `COMPLETE`
- Browser 3D Overhaul **Phase 0 Remediation** is complete; **Phase 1** remains `BLOCKED` pending `GTEX_PHASE_1_READINESS_GATE.md` authorisation.

## Phases

### P0 Baseline
Status: `COMPLETE`

Scope:
- Confirm Unity project location and version
- Confirm existing engine ownership
- Add root project guidance

### P1 Build Hardening
Status: `COMPLETE`

Source prompt:
- `Prompt A` in `GTEX_PHASED_PROMPTS.md`

Scope:
- Harden `GtexBuildTools.cs`
- Improve scene validation and build logging
- Add companion build trace file
- Safely harden `GtexMatchRuntime.cs` startup for batchmode/headless contexts

Exit gate:
- Project compiles
- Windows batch build entrypoint provides actionable logs
- No new batchmode startup regressions are introduced
- Existing GTEX gameplay flow is unchanged

### P2 Windows Build Verification
Status: `COMPLETE`

Scope:
- Run the Windows batch build
- Use the improved logs to identify build failures
- Fix only concrete build blockers

Exit gate:
- Windows batch build completes successfully, or remaining failures are isolated to content-heavy late-stage packaging with clear logs

### P3 GTEX Simulation Core
Status: `COMPLETE`

Source prompt:
- `Prompt B` in `GTEX_PHASED_PROMPTS.md`

Scope:
- Add pure C# GTEX simulation core under `Assets/Code/GTEX/Simulation/`
- Add `GtexSimState`, `GtexSimClock`, `GtexSimEngine`, and `GtexSimEventSystem`

Exit gate:
- Simulation core compiles
- No changes to existing live playback flow

### P4 GTEX Simulation Adapters
Status: `COMPLETE`

Scope:
- Add `GtexSimRenderer`
- Add `GtexSimCrowdController`
- Keep them opt-in and logging-only

Exit gate:
- Adapters compile and react to simulation events
- No batchmode regressions

### P5 GTEX Bridge Work
Status: `COMPLETE`

Scope:
- Introduce a clean mode switch between live playback and local simulation
- Bridge simulation outputs into existing UI or GTEX systems carefully

Exit gate:
- Local sim mode is explicit, stable, and does not break live mode

### P6 GTEX Current-Engine Integration Hardening
Status: `COMPLETE`

Source prompt:
- `Prompt C` in `GTEX_PHASED_PROMPTS.md`

Execution addendum:
- `docs/reports/GTEX_P6_PRODUCTION_GAP_BACKLOG.md`

Scope:
- Keep `MatchManager`, `MatchEngineLoader`, and the current 3D engine as the default shipped runtime owners
- Use `Assets/Code/GTEX/Engine/` for additive seams, adapters, parity logging, and observability
- Route new GTEX integration work through GTEX-owned interfaces instead of adding fresh direct calls into legacy engine classes
- Keep legacy/current-engine bootstrap as the default path, with controller ownership remaining opt-in and reversible
- Stabilize live playback, local simulation, and Unity build behavior on top of the current engine
- Stabilize hosted live match generation and deployed Unity playback on the current engine path
- Remove debug overlays and complete render/content validation for desktop and mobile
- Add CI gating for Unity Windows batch builds and targeted backend live-motion tests
- Add soak testing, transport/auth monitoring, provisioning verification, and rollback-ready operator workflows

Exit gate:
- GTEX ships on top of the current engine without introducing ownership regressions
- New GTEX work plugs into GTEX-owned interfaces or adapters instead of adding fresh direct legacy coupling
- Legacy/current-engine bootstrap remains the default and is stable for live playback and local simulation
- Windows batch build remains stable
- Hosted live match generation is reliable and verified after deploy
- Unity live playback runs a full session with moving players, moving ball, stable camera, and no debug overlays
- `main` is gated by backend checks and Unity Windows batch build verification before deploy
- Staging passes a 15-minute soak run and production has actionable observability plus rollback-ready procedures

### P6V Original Visual Runtime Pivot
Status: `COMPLETE`

Source prompt:
- `Prompt C2` in `GTEX_PHASED_PROMPTS.md`

Supersedence:
- This phase explicitly supersedes the old P6/P7/P8 current-engine-only restriction for the controlled visual-runtime pivot.
- The supersedence is limited to a separate original-visual scene and bridge path.
- It does not authorize deleting current GTEX systems or rewriting the existing shipped scene.

Scope:
- Create branch `feature/original-visual-runtime`
- Preserve all existing GTEX work and scenes
- Create `Assets/Scenes/GTEX_OriginalVisualRuntime.unity`
- Store/reference the clean original simulator package under `Assets/ThirdParty/OriginalFootballSimulator/`
- Do not import duplicate active `FStudio.MatchEngine` code from the original simulator package
- Add a runtime mode `OriginalVisualRuntime`, separate from live playback, local simulation, and external transform playback
- Add `Assets/Code/GTEX/VisualBridge/` as the only integration point between GTEX match authority and original simulator visuals
- Route backend/local-sim events into high-level football commands, not per-frame transform playback
- Keep `MatchManager.SetExternalPlayback(false)` in the original-visual scene so original simulator movement, ball, keeper, and camera systems win
- Keep `GtexScoreAuthority` as the single score source

Exit gate:
- Original-visual scene runs original simulator camera, player movement, ball control, pass, shot, dribble, and keeper behavior without GTEX backend
- Scripted command replay can execute kickoff, possession, carry, pass, through pass, cross, shot saved, goal, and reset kickoff
- Local GTEX simulation events can drive the visual bridge to half-time and full-time
- Live/backend playback uses visual commands only on this path
- `DrivePlayers` and `DriveBall` transform playback are inactive in `OriginalVisualRuntime`
- Current GTEX scenes remain intact and build-stable
- Windows batch build remains stable

### P7-FE GTEX Frontend Product Parity & Design System
Status: `COMPLETE`

Independence:
- This is independent Flutter frontend work and may proceed without changing Unity P6/P6V status, scope, or sequencing.
- GTEX remains a Flutter product. Visual experimentation must use the real Flutter component system and a Flutter-compatible Design Lab; do not introduce a separate React or Next frontend solely for prototyping.

Source of truth:
- `docs/audits/gtex-product-parity-ux-baseline.md`
- Current frontend, backend API contracts, and verified product behavior take precedence over stale audits or assumptions.

Scope:
- Establish a GTEX Flutter Design Lab that reuses and extends canonical production tokens and components.
- Deliver frontend/backend product parity, route and surface completeness, navigation discoverability, state completeness, responsive quality, a coherent GTEX visual language, reusable design-system primitives, browser-driven visual validation, Playwright/e2e coverage, visual regression coverage, and premium product presentation.
- Prioritize verified issues from the canonical baseline: the Match Viewer indefinite verification/loading stall (P0), mobile lineup/substitute overflow (P1), notification deep-linking (P1), technical route-gate presentation (P2), and competition discoverability/parity where a complete backend workflow genuinely exists (P2).
- For Match Viewer, use an authoritative replay only when it exists; otherwise show a truthful, recoverable unavailable state with a useful next action. Never fabricate gameplay.

Rules:
- Do not create fake or demo production workflows, fabricated gameplay, financial results, user balances, or backend capabilities.
- Do not weaken authorization, perform destructive frontend rewrites, make unnecessary backend rewrites, create a duplicate design system, or copy external football-game products.
- Preserve real backend business rules and expose capabilities only through complete, authorized workflows.
- Every completed surface must handle relevant loading, empty, error, success, disabled, locked, permission, pending, expired, and unavailable states without raw technical messaging or indefinite loaders.

Exit gate:
- P7-FE has implemented and documented the selected vertical slices with real backend integration, canonical Flutter components/tokens, responsive behavior, and no fabricated production functionality.
- Critical completed-scope P0/P1 workflows are traceable end-to-end and have no known dead controls.

### P7-FEV GTEX Frontend Visual & Browser Verification
Status: `COMPLETE`

Gate:
- P7-FE exit gate is satisfied for the surfaces under verification.

Scope:
- Exercise important routes, actions, and API interactions in a real browser.
- Verify loading, empty, error, success, locked, and permission states at desktop and mobile breakpoints.
- Maintain Playwright/e2e coverage, captured visual screenshots, and reviewed visual regressions for critical flows.

Exit gate:
- Important completed-scope routes and actions have been browser-verified on desktop and mobile.
- Playwright coverage and visual evidence exist for critical flows.
- No known critical dead buttons, unintentionally hidden major backend capabilities, or fake/demo production functionality remain within completed scope.

### P7 Evidence For Engine Replacement
Status: `READY`

Gate:
- `P6` exit gate satisfied

Source prompt:
- `Prompt D` in `GTEX_PHASED_PROMPTS.md`

Scope:
- Gather objective evidence on whether replacing any part of the current engine is justified
- Measure parity, stability, live-motion correctness, reconnection behavior, build/runtime complexity, and operating cost on the current engine path
- Add instrumentation and comparison hooks for controller-boundary experiments without making them the shipped default
- Produce an evidence pack that identifies what should stay, what should be wrapped, and what specific subsystem might be worth replacing

Exit gate:
- There is measured evidence for or against replacement, not just architectural preference
- Any proposed replacement target is specific, bounded, and backed by runtime/build data
- A replacement decision can be made explicitly with rollback and success metrics defined

### P8 Selective Engine Replacement
Status: `BLOCKED`

Gate:
- `P7` exit gate satisfied

Source prompt:
- `Prompt E` in `GTEX_PHASED_PROMPTS.md`

Scope:
- Replace only the specific legacy subsystem(s) justified by the evidence pack
- Keep replacement targeted, reversible, and measured
- Preserve the shipped current-engine path until the replacement path proves materially better
- Define success metrics and rollback metrics before any ownership transfer

Exit gate:
- Replacement delivers measurable benefit against the current-engine baseline
- Rollback remains available until the replacement path is proven in staging and production-like verification
- No build, live-runtime, or deploy regressions are introduced by the targeted replacement

### P9-SHELL GTEX Flutter Shell Upgrade
Status: `COMPLETE`

Independence:
- Independent Flutter shell, navigation, design-system, and workflow-coherence upgrade. Does not change Unity `P6`, `P6V`, `P7`, or `P8` status, scope, or sequencing, and does not change `P7-FE` or `P7-FEV` task definitions.
- GTEX remains a single canonical Flutter application (`frontend/`) with Unity (`GTEX_OriginalVisualRuntime` + `VisualBridge`) owning 3D match visuals.

Source of truth:
- Master Plan Documents A–O (`GTEX_MASTER_PLAN_PART1_A-E.md` through `GTEX_MASTER_PLAN_PART5_O_and_Review.md`).
- Current repository code, `shared/api_contract.json`, and verified backend API contracts take precedence over stale audits.

Recorded Phase A0 Product Decisions:
- **O-01 (Club & Boardroom stack separation):** Main club stack (`/api/clubs/*`, growth, lifecycle) powers sporting operations under the **Club** lane; owner console stack (`/api/v2/owner/*` via `api_only=True`) powers executive storytelling, inbox decisions, showroom, facilities, and delegation under **Boardroom**, linked by canonical club ID (`OwnerClubState.club_id == ClubProfile.id`).
- **O-02 (Currencies & competition systems):** Keep main ledger currencies (`GTC` / `FNC`) and owner-console ledger currencies (`GTX` / `FAN`), as well as main competitions vs owner mini-league competitions, explicitly labelled and separated until backend convergence.
- **O-05 (Multi-role navigation):** Provide an explicit workspace switcher (`Club` · `Scouting` · `Trading` · `Creator` · `Explore` · `Admin`) for users holding multiple roles instead of hiding club navigation behind a rigid precedence ladder.
- **O-06 (Theme migration):** Adopt **GTEX Navy** (`#0B1626` base, `#13233A` raised, `#1A2E4A` overlay, `#D4AF37` primary gold) as the canonical brand theme via a reversible theme migration (legacy theme picker gated behind a flag for one release cycle).
- **O-09 (Public ticker & privacy rules):** Public private-jet, facility-upgrade, and player-gift broadcast announcements **include** the verified purchase price (`verified_price_gtex`), as specified by the product owner. Never expose `owner_user_id`, private club cash/budgets, confidential inbox items, or scouting dossiers on public surfaces.

Recorded Pre-E1/E2 Backend Blockers (Phase `BK`, requires separate backend approval before Flutter exposes Inbox/Newsroom):
- **B1 (Save-scoped newsroom authorization):** `GET /owner/newsroom` (`backend/app/owner_console/router.py:667-682`) does not pass `save_context_id` to `storytelling.list_newsroom_articles`, leaking `visibility="save"` match reports across saves.
- **B2 (Owner identifier exposure):** `storytelling.broadcast_dict` (`backend/app/owner_console/storytelling.py:509-532`) includes raw `owner_user_id` in public ticker payloads; must be stripped while retaining `owner_display_name` and `verified_price_gtex`.
- **B3 (Canonical regen portrait resolution):** `storytelling.resolve_player_portrait_url` (`backend/app/owner_console/storytelling.py:190-217`) reads `manifest.get("items")` (actual manifest key is `"assets"`) and emits unmounted `/api/media/regen-faces/...` URLs; must delegate to `RegenPortraitService` via `player_ref`.
- **O-11 / J-M4 (Notification deep links):** `NotificationRecord` (`backend/app/notifications/router.py`) only routes `fixture_id` unless `metadata_json` contains an explicit route key (`deep_link_route`/`route`), and `Notification` (`backend/app/models/competitive_integrity.py:206`) is an outbox model without route fields.
- **O-16 / GAP-J1 (Owner API prefix & contract sync):** `owner_console` and `club_legacy` mount with `api_only=True` (`/api/*` and `/api/v2/*`); newer storytelling routes (`/owner/ticker`, `/owner/newsroom`, `/owner/inbox/{item_id}/read`, `/owner/inbox/{item_id}/archive`, `/owner/clubs/{club_id}/story`, `/owner/clubs/{club_id}/showroom*`, `/owner/clubs/{club_id}/watchlist*`) must be synced into `shared/api_contract.json` and `frontend/lib/data/generated/gte_api_contract.g.dart` before `GteAuthedApi` calls them.

Phase Sequence, Status & Dependencies:
- `A0` (`COMPLETE` — Governance & Decisions) -> `A1` (`COMPLETE` — Safe Repository Baseline)
- `A1` -> `A2` (`COMPLETE` — GTEX Navy Tokens & Reversible Theme Migration) and `A3` (`COMPLETE` — Shell Navigation Model, Workspace Switcher Model & Deep-Link Resolver)
- `A3` -> `B1` (`COMPLETE` — Shell Decomposition, Per-Lane State Retention, Session Gate Caching, `shell_v3` Flag)
- `A2` -> `B2` (`COMPLETE` — Canonical UI Components: `GtexPortrait`, `GtexStatusPresenter`, `GtexConfirmSheet`, `GtexAttentionCard`, `GtexMoney`, `GtexPolicyChip`)
- `B1` + `B2` -> `B3` (`COMPLETE` — Top Bar, Club Switcher, Workspace Switcher, More Sheet, `GtexShellScaffold`)
- `B2` + `B3` -> `C1` (`COMPLETE` — Role Dashboards on Home)
- `B1` + `B2` -> `C2` (`COMPLETE` — Club Lane Tabs & Re-homing Orphaned Club Screens), `C4` (`COMPLETE` — Matchday Lane), `C5` (`COMPLETE` — Market & Wallet Status Flows)
- `C2` -> `C3` (`COMPLETE` — Transfers Hub) and `D1` (`COMPLETE` — Staff, Academy & Recruitment Journeys)
- `C1` -> `D2` (`COMPLETE` — Role Workspaces & Admin Owner Review)
- `BK` (`COMPLETE` — Approved Backend Fixes for `B1`, `B2`, `B3`, `O-11`, `O-16`) + `C2` -> `E1` (`COMPLETE` — Unified Attention & Owner Inbox) and `E2` (`COMPLETE` — Grounded Newsroom & Global Ticker)
- `E1` -> `F1` (`COMPLETE` — Boardroom, Showroom, Facilities & Flagged Delegation UI)
- `C1`..`F1` -> `F2` (`COMPLETE` — Responsive, Accessibility & Performance Polish) -> `G1` (`COMPLETE` — Full Regression & Legacy Retirement)

Rules:
- Keep changes small, reviewable, and reversible (one phase/sub-phase per PR).
- Do not delete legacy screens until replacement routes and parity gates are verified in `G1`.
- Do not modify backend business rules, database schemas, financial authority, regen generation, face-bank mapping, or Unity integration during shell phases without explicit separate approval.

Exit gate:
- Each sub-phase satisfies its unit, widget, integration, accessibility, and responsive browser verification criteria (`360`, `390`, `768`, `1280` px) with zero new analyzer errors or test regressions.
