# GTEX — Immersive World Master Audit (Phase 0)

**Repository Audited:** `https://github.com/wandemcphill/Global-Talent-Exchange.git`  
**Verified Main Branch & Commit SHA:** `main` @ `06afecd69dce5732da966b3fa13ae5bc909936a8` (parent baseline `559abe7278b3be252c0aef2f013f22f000a641d3`)  
**Canonical Production API:** `https://gtex-api-2gtu.onrender.com`  
**Revision:** `1.1` (Phase 0 Remediation & Authorisation Gate Pass — 2026-12-17)  
**Phase Gate Status:** Phase 0 Remediation Complete — **Phase 1 Authorisation: NO-GO** (see `GTEX_PHASE_1_READINESS_GATE.md`)

---

## Revision History

| Version | Date | Summary of Changes |
| :---: | :--- | :--- |
| `1.0` | 2026-12-17 | Initial Phase 0 repository map, subsystem audit, business rules review, and risk register against commit `559abe7`. |
| `1.1` | 2026-12-17 | Verified complete checkout at `06afecd69dce5732da966b3fa13ae5bc909936a8` (11,687 files); reconciled commit `06afecd` non-production file additions (`src/domain/types.ts`, AI Studio paste artefact); resolved runtime architecture & deployment doc discrepancies; reclassified all 13+ feature domains using strict 4-tier evidence levels (`CODE PRESENT` / `AUTOMATED TESTED` / `END-TO-END VERIFIED` / `PRODUCTION VERIFIED` / `NOT VERIFIED`); documented all 15 protected production systems that must not be broken. |

---

## 1. Workspace Verification & Commit `06afecd` Reconciliation

### 1.1 Complete Repository Checkout Verification vs. AI Studio Workspace Gap
A complete, non-sparse checkout of `https://github.com/wandemcphill/Global-Talent-Exchange.git` (`branch: main`) was executed and verified at `/tmp/Global-Talent-Exchange`:

- **Verified Branch & Commit SHA:** `main` @ `06afecd69dce5732da966b3fa13ae5bc909936a8`
- **Verified Remote:** `origin https://github.com/wandemcphill/Global-Talent-Exchange.git (fetch/push)`
- **Verified Working Tree:** Clean (`git status --short` empty)
- **Verified Tracked File Count:** **11,687 tracked files** across all required directories: `backend/` (2,966 files), `frontend/react-shell/` & `frontend/lib/` (4,562 files in `frontend/`), `Gtex_Test_Migration/` (3,283 files), `docs/` (292 files), `ops/` (59 files), `services/`, `qa/`, `staff_portraits/`, `fifa_regen_faces/`, and `.git/`.
- **Critical Workspace Blocker for Implementation:**
  - The AI Studio synced workspace (`/app/applet`) is **still a partial snapshot** (lacking `backend/`, `frontend/`, `docs/`, `ops/`, `Gtex_Test_Migration/Assets/Code/`, and `.git/`).
  - `/tmp/Global-Talent-Exchange` is container-ephemeral and has **no GitHub push credentials** configured in this sandbox.
  - **Correct Location for Future Phase 1+ Work:** A persistent, authenticated Git checkout of `https://github.com/wandemcphill/Global-Talent-Exchange.git` (e.g., local developer machine or GitHub-authenticated cloud workspace) on a dedicated feature branch created from `main` (e.g., `feat/gtex-immersive-3d-world`). Do **not** implement Phase 1 inside `/app/applet` or simulate a checkout on the partial AI Studio snapshot.

### 1.2 Reconciliation of Commit `06afecd` Additions (Exact Transparency Record)
Inspecting `git diff --name-status 559abe7..06afecd69dce5732da966b3fa13ae5bc909936a8` confirms exactly **8 added files and 0 modified production files**:

| Category | Exact Files | Origin & Reason | Required by GTEX? | Recommended Disposition (Not Executed Yet) |
| :--- | :--- | :--- | :---: | :--- |
| **Existing production application code modified** | *(None — 0 files)* | Strict Phase 0 read-only audit rule preserved. | N/A | None. |
| **New Phase 0 audit deliverables added** | `GTEX_IMMERSIVE_WORLD_MASTER_AUDIT.md`, `GTEX_3D_ASSET_REGISTER.md`, `GTEX_SVG_ELIMINATION_REGISTER.md`, `GTEX_GAMEPLAY_GAP_ANALYSIS.md`, `GTEX_PHASED_IMPLEMENTATION_PLAN.md`, `GTEX_ARCHITECTURE_DECISIONS.md` | Requested Phase 0 deliverables at repo root. | **Yes** | Keep at root (or archive under `docs/audits/immersive-world/` after Phase 10). |
| **Unintended non-production file #1** | `src/domain/types.ts` | Created via an earlier AI Studio UI action inside the local `/app/applet` Vite stub shell before the GTEX repository audit prompt was submitted. **Not imported by `frontend/react-shell`, `frontend/lib`, `backend`, or `Gtex_Test_Migration`.** | **No** | **Remove** in a dedicated cleanup commit on the Phase 1 branch (along with checking whether root Vite stub files `src/index.css`, `index.html`, `package.json`, `vite.config.ts`, `tsconfig.json`, `metadata.json` exist in `main` — confirmed **none** of those other Vite stub files were committed to `06afecd`, only `src/domain/types.ts`). |
| **Unintended non-production file #2** | `public/assets/aistudio/Paste_December_17__2026_-_3_12PM_c08719c0` | Automatically written by AI Studio when the master prompt text was pasted as a media attachment. Contains a verbatim copy of the Phase 0–10 master prompt text (57.8 KB). | **No** | **Remove** (or move into `docs/prompts/GTEX_IMMERSIVE_WORLD_MASTER_PROMPT.md` if you wish to version-control the master prompt). |
| **Existing project instruction docs updated in Rev 1.1 remediation** | `AGENTS.md`, `GTEX_TASKS.md`, `GTEX_PHASED_PROMPTS.md` | Updated explicitly per Remediation Requirement #2 to eliminate Unity-vs-React architecture conflicts for future AI coding agents. **Zero application code modified.** | **Yes** | Keep & sync into `main`/feature branch alongside the 7 readiness docs. |

*Per Requirement #3, neither `src/domain/types.ts` nor `public/assets/aistudio/Paste_December_17__2026_-_3_12PM_c08719c0` has been deleted or moved yet pending your confirmation.*

---

## 2. Repository Structure & Scale Map (`06afecd`, 11,687 Files)

| Directory / Subsystem | File Count | Stack / Runtime | Authoritative Role |
| :--- | ---: | :--- | :--- |
| `backend/app/` | 2,966 (in `backend/`) | FastAPI + SQLAlchemy + Alembic | **Sole authoritative backend** — 150 router files, 223 SQLAlchemy models, 309 Alembic migrations (latest: `20261122_0275_regen_staff_facebank_and_starter_squad_sync.py`) |
| `frontend/react-shell/` | ~900+ (of 4,562 in `frontend/`) | React 19, CRA + CRACO, TypeScript, Tailwind 3.4, Three.js `0.158.0`, Radix UI | **Primary browser-based 3D & ownership web platform** — built by `ops/render/build-frontend.sh` and deployed at `/` and `/console` |
| `frontend/lib/` | ~3,500+ (of 4,562 in `frontend/`) | Flutter (Dart `>=3.7.0`), Riverpod, GoRouter, `fl_chart`, `phosphor_flutter` | **Mobile & cross-platform companion** sharing `https://gtex-api-2gtu.onrender.com` |
| `Gtex_Test_Migration/` | 3,283 | Unity 6000.3 (C#, URP/Addressables, Windows 64) | **Preserved separate native Windows 64 experience** (`GTEX_OriginalVisualRuntime.unity` + 86 GTEX C# scripts) |
| `docs/` | 292 | Architecture, runbooks, deploy & domain specs | Engineering & operational documentation |
| `services/`, `ops/`, `qa/`, `infra/`, `workers/` | 204 | Render/Cloudflare scripts, Playwright QA, workers, ingestion | Deployment pipelines & QA harnesses |
| `staff_portraits/` & `fifa_regen_faces/` | 97 | Raster portrait banks | Real staff portraits & regen facebank assets |

---

## 3. Evidence-Based Feature Verification Matrix

All features are strictly classified under the four required evidence definitions (plus `NOT VERIFIED` where evidence is absent). No feature is called "complete" merely because code or endpoints exist.

**Evidence Definitions:**
1. **`CODE PRESENT`** — Relevant source files, UI components, services, and/or API routes exist in the repository.
2. **`AUTOMATED TESTED`** — Dedicated automated unit/integration/widget test files exist and recorded passing suites (verified in `backend/tests/`, `frontend/react-shell/src/**/*.test.*`, `frontend/test/`, `GTEX_END_TO_END_TEST_RESULTS.md`, `GTEX_VISUAL_VERIFICATION_REPORT.md` — 1,277 total test/spec files across the repo).
3. **`END-TO-END VERIFIED`** — A real multi-step user journey across UI + live backend has been executed and documented end-to-end.
4. **`PRODUCTION VERIFIED`** — Verified live on the deployed production environment (`https://gtex-api-2gtu.onrender.com` / `gtex-web`).
5. **`NOT VERIFIED`** — Missing live execution evidence at the stated level.

| # | Feature / Subsystem | Primary Files & Endpoints | Highest Verified Level | Automated Evidence | E2E / Production Evidence | Critical Functional & Visual Gaps |
| :- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Matchday Experience (2D/3D Broadcast)** | `backend/app/match_engine/`, `live_match/router.py`, `live_matches/router.py` (48 routes), `MatchCenter.tsx` (3,414L), `MatchPitchLiveScene.tsx` (2,133L), `match2d/*` | **`AUTOMATED TESTED`** (E2E: Partial; Prod: `NOT VERIFIED`) | 53 test files (match engine, live tick auth, manager tactics, `MatchPitchLiveScene.test.tsx`, `BroadcastOverlayHUD.test.tsx`, `match2d/*.test.ts`). | Visual verification captured isolated `/visual-review` scenes (`TunnelWalkout`, `Ceremony`), **NOT** a full 90' live browser playthrough with real backend login. | No continuous pre-match → half-time studio → post-match studio arc; inline `<svg>` in `MatchCenter.tsx` & `MatchTimelineScrubber.tsx`; Mixamo rig missing celebration/exhaustion/turn clips. |
| 2 | **Player Movement & Individual Fatigue** | `authoritative_spatial_simulation.py` (1,347L), `possession_chain.py` (865L), `event_generator.py` (3,849L), `decision_ai.py` (331L), `squad_shape.py` (401L), `SpatialInterpolator.ts` | **`AUTOMATED TESTED` (Baseline Only)** — Advanced 22-player off-ball AI & per-player fatigue: **`NOT VERIFIED` / MISSING** | 2 test files (`test_authoritative_spatial_simulation.py`, `test_possession_chain_behaviour.py`). | `NOT VERIFIED` end-to-end or in production. | Static formation-anchor 90/10 ball blend (`_shift_toward_block`); single team scalar `attacking.fatigue_level` in `possession_chain.py`; **0 fatigue refs** in `decision_ai.py`, `squad_shape.py`, `ball_physics.py`. |
| 3 | **Staff Recruitment & Dismissal** | `living_staff_market.py` (1,636L), `regen_staff_catalog.py` (288L), `staff_supply.py` (327L), `autonomous_staff_engine.py` (4,947L), `owner_console/router.py` (13 staff + 3 manager/dismiss routes), `StaffMarket.tsx` (314L), `StaffEmploymentModal.tsx` (1,132L) | **`AUTOMATED TESTED`** (E2E & Prod: **`NOT VERIFIED`**) | 10 test files (including `test_living_world_stage4_staff_career_market.py`, `test_autonomous_staff_and_living_club.py`, `StaffEmploymentModal.test.tsx`). | `NOT VERIFIED` in live browser against authenticated backend (local auth timed out in Round 2 QA). | `StaffMarket.tsx` has **0 3D character views**; zero Ara 3D Gen integration; no animated 3D hiring ceremony or context-sensitive boardroom dismissal choreography. |
| 4 | **Club Onboarding & Identity Studio** | `Onboarding.tsx` (2,969L), `ClubIdentityStudio.tsx` (892L), `clubIdentityDefaults.ts`, `ClubTakeoverScene.tsx`, `crest_svg_builder.py`, `ai_studio_service.py` (471L), `jerseys/router.py` | **`AUTOMATED TESTED`** (`ClubTakeoverScene` browser-verified isolated; full onboarding E2E & Prod: **`NOT VERIFIED`**) | 31 test files (`test_ai_studio.py`, `test_club_identity_jerseys_service.py`, `clubIdentityDefaults.test.ts`, Flutter `onboarding_redesign` 20 tests). | `ClubTakeoverScene` verified in `/visual-review` (desktop + 390px mobile); full registration→squad→manager→activation E2E: `NOT VERIFIED`. | **Violates Zero-SVG:** `crest_svg_builder.py`, `ai_studio_service.py`, and `clubIdentityDefaults.ts` emit raw `<svg>` & `data:image/svg+xml`; lacks 3D crest relief designer & 3D humanoid kit studio. |
| 5 | **Academy & Youth Development** | `Academy.tsx` (1,255L), `AcademyGroundScene.tsx`, `RegenWorld.tsx`, `RegenAwards.tsx`, `academy/api/router.py` (6 routes), `awards/router.py`, `owner_console/router.py` (3 academy routes) | **`AUTOMATED TESTED`** (`AcademyGroundScene` isolated visual-verified; E2E & Prod: **`NOT VERIFIED`**) | 15 test files (`test_academy_competition_engine.py`, `test_academy_facilities_economy.py`, `test_academy_contract_label.py`). | `AcademyGroundScene` verified in `/visual-review?scene=academy` (11/11 GLB/HDR HTTP 200); live academy training/promotion E2E: `NOT VERIFIED`. | `Academy.tsx` does **not mount** `AcademyGroundScene.tsx` (`3D: False`); no 3D training sessions tied to backend development runs; no unified player emergence / regional awards ceremony. |
| 6 | **Messaging & Direct Messages** | `Inbox.tsx` (1,522L), `Community.tsx`, `comms_persistence.py` (2,889L), `community_engine/router.py` (31 routes), `owner_console/router.py` (`/inbox`, `/communications/*`) | **`AUTOMATED TESTED`** (E2E & Prod: **`NOT VERIFIED`**) | 20 test files (`test_community_overhaul_e2e.py`, `test_community_social_feed.py`, React Inbox Jest tests). | `NOT VERIFIED` in live multi-user browser session or production. | `Inbox.tsx` mixes decisions, staff rooms, and DMs inconsistently; needs clean search, filters, unread indicators, and privacy-preserving separation. |
| 7 | **Newsroom & Editorial Feed** | `Newsroom.tsx` (802L), `news_engine/router.py` (3 routes), `gtex_news_engine.py` (OpenAI), `owner_console/storytelling.py` | **`AUTOMATED TESTED`** (E2E & Prod: **`NOT VERIFIED`**) | 2 test files (`test_gtex_news_engine.py`, `gtex_e2_newsroom_ticker_test.dart`). | `NOT VERIFIED` end-to-end or in production. | `storytelling.py` emits `data:image/svg+xml` badges (L366–374, L431–439); cross-department event sync into newsroom needs verification. |
| 8 | **Competitions & Tournaments** | `Competitions.tsx` (1,445L), `CompetitionDetail.tsx`, `competitions/router.py`, `hosted_competition_engine/router.py`, `champions_league/*` | **`AUTOMATED TESTED`** (E2E & Prod: **`NOT VERIFIED`**) | 76 test files (competition engine, calendar service, free-entry invariants, Flutter competition tests). | `NOT VERIFIED` live end-to-end tournament completion or in production. | Free-entry rules verified in tests; lacks seamless spectator launch & 3D trophy ceremony hook on tournament final completion. |
| 9 | **National-Team Rental** | `NationalTeam.tsx` (934L), `national_team_engine/router.py` (25 routes) | **`AUTOMATED TESTED`** (E2E & Prod: **`NOT VERIFIED`**) | 14 test files (`test_competition_governance.py`, `test_competition_lifecycle_router.py`, `test_world_cup_representative_rewards_and_staff.py`). | `NOT VERIFIED` live browser rental→entry flow or in production. | Needs streamlined 10-step rental wizard UX & 3D national-team presentation ceremony. |
| 10 | **Player Transfers & Market** | `Market.tsx`, `TransferHub.tsx`, `PlayerCard.tsx`, `PlayerDrawer.tsx`, `PriceHistoryChart.tsx`, `transfer_market/router.py`, `players/router.py`, `wallets/router.py` | **`AUTOMATED TESTED`** (E2E & Prod: **`NOT VERIFIED`**) | 84 test files (`test_marketplace_service.py`, `test_transfer_leaves_seller_sheet.py`, `PlayerCard` Jest tests). | `NOT VERIFIED` live end-to-end trade execution in browser or production. | **Zero-SVG violations:** `PlayerCard.tsx` (inline SVGs + SVG data URI), `RegenCard.tsx` (inline SVG), `PriceHistoryChart.tsx` (`recharts`), `player_face_service.py` + `players/router.py` (`?format=svg`). |
| 11 | **Stadium, Campus, HQ, Office, VIP Box & Trophy Room** | `ClubOperationsCentre3D.tsx` (3,878L), `CampusBuilder3D.tsx` (2,006L), `ClubCampus.tsx`, `Showroom.tsx`, `ClubStory.tsx`, `club_infra_engine/router.py`, `trophies/router.py` | **`AUTOMATED TESTED`** (Isolated scene visuals checked; E2E & Prod: **`NOT VERIFIED`**) | 22 test files (`test_club_infra_router.py`, `test_trophy_service.py`, `ClubOperationsCentre3D.*.test.tsx`, `test_living_world_stage7_cinema_showroom.py`). | `StadiumCampusScene` & `CeremonyScene` verified in `/visual-review`; live upgrade→construction→completion E2E: `NOT VERIFIED`. | `royal_penthouse_box.glb` is a dugout shelter duplicate; `sovereign_900x_jet.glb` / `superyacht.glb` are exterior-only; campus GLBs lack PBR textures; `ClubStory.tsx` has no 3D trophy viewport; Kenney miniature furniture in office/boardroom. |
| 12 | **Computer Opponents (Challenge Matches)** | `simulation_matchmaking/router.py` (14 routes), `ai_manager/router.py` (10 routes) | **`CODE PRESENT` / `AUTOMATED TESTED` (Disconnected Primitives Only)** — GTEX Challenge Match flow: **`NOT VERIFIED` / MISSING** | 4 test files (`test_simulation_matchmaking_api.py`, `test_ai_manager_api.py`). | `NOT VERIFIED` end-to-end or in production. | No unified Challenge Match ladder using simulation-only canonical player/legend rosters, transparent GSI preview, and direct 2D/3D launch. |
| 13 | **TV-Style Spectator Experience** | `live_matches/router.py`, `spectatorContract.ts` (527L), `useMatchSpectatorStream.ts`, `SpectatorImmersionLayer.ts`, `CameraDirector.ts` | **`AUTOMATED TESTED` (Contract/Backend Unit Only)** — Live multi-user broadcast E2E & Prod: **`NOT VERIFIED`** | 7 test files (`test_spectator_gateway.py`, `test_three_spectator_broadcast.py`, `spectatorContract.test.ts`, `CameraDirector.test.ts`). | `NOT VERIFIED` live multi-user spectator viewing in browser or production. | Missing live spectator discovery feed, automatic multi-camera TV direction across all match phases, and end-to-end privacy audit in live sessions. |
| 14 | **OpenAI Application AI Provider** | `backend/app/ai_gateway/*` (10 modules), `gtex_news_engine.py`, `live_engine.py`, `pundits/debate.py`, `viral/captions.py` | **`AUTOMATED TESTED`** (Live OpenAI Prod calls: **`NOT VERIFIED`** in this sandbox) | Covered by gateway & news engine pytest suites. | `NOT VERIFIED` live production OpenAI quota/latency in this audit. | **Must be preserved 100% on OpenAI.** Never substitute Gemini/Claude/Grok. |

---

## 4. Non-Negotiable GTEX Product & Domain Invariants

All implementation phases MUST preserve:
1. **One Coherent GTEX Platform:** Overhaul inside `Global-Talent-Exchange`, never a standalone game or duplicate backend.
2. **Owner ≠ Manager Authority:** The club owner governs capital, strategy, recruitment budgets, facilities, and hiring/firing; the hired manager executes tactics, training, and touchline matchday decisions.
3. **Football Manager-Class Gameplay:** All 22 footballers execute continuous meaningful movement; tactics visibly shape play; individual stamina/fatigue degrades performance & animations; Mixamo for footballers; Ara (or properly licensed NPCs) for non-playing staff.
4. **Legend 1-of-1 Scarcity & Active 200-Share Rules:** Legends (`real_player_tier = 'legend'`, `total_shares = 1`, `released_shares = 1`, `ICON · 1 OF 1`) never mint extra shares; retired duplicates stay `archived_duplicate`; active superstars remain `marquee` with `200 SHARES`; GSI ratings (`98` for Pelé/Maradona/CR7/Messi only, Messi & CR7 age `20`, Tier 2 `96`, legend floor `80`).
5. **Free Competition Entry:** Zero buy-ins or entry fees; national-team users pay squad rental only; promotion/relegation determines division; GTEX funds prizes.
6. **Dual-Currency Semantics:** `GTX` (Emerald `#22C58B`, withdrawable) vs. `FAN` (Champagne Gold `#E8C766`, non-withdrawable) vs. `NGN`; legacy `GTC`/`FNC` banned from UI.
7. **FastAPI Authoritative & OpenAI Preserved:** No client-invented results; OpenAI remains the in-product AI provider.
8. **Zero-SVG & Verified Asset Licences:** Absolute zero SVG across all shipped clients & APIs; zero unapproved paid assets or unverified licences.

---

## 5. Protected Production Systems That Must Not Be Broken

Before Phase 1 is authorised, the following **15 existing systems** are formally designated **Protected Surfaces**. No destructive database migration, schema wipe, service replacement, or breaking API change is authorised on any of them:

| # | Protected System | Key Authoritative Modules / Tables | Protection Requirement |
| :- | :--- | :--- | :--- |
| 1 | **Authentication & User Sessions** | `backend/app/auth/router.py`, JWT/session middleware, `AuthPage.tsx`, `AdminRouteGuard`, `AdvertiserRouteGuard`, Flutter `gtex_22_auth_gateway.dart` | Preserve all account lanes (`user`, `coin_trader`, `creator`, `advertiser`, `admin`, `super_admin`), Turnstile checks, and token flows. |
| 2 | **Existing Clubs & Club Ownership** | `backend/app/clubs/`, `club_ownership/`, `ownership_groups/`, `club_sale_market/`, `owner_console/` | Never reset or orphan owned clubs, charters, or multi-club ownership records. |
| 3 | **Player Database & Identities** | `backend/app/players/`, `backend/app/models/player*.py`, canonical player & legend UUIDs | Zero duplicate player creation; retired duplicate IDs remain `archived_duplicate`, `is_tradable = false`. |
| 4 | **Player Portraits & Staff Portrait Mappings** | `staff_portraits/` (81 files), `fifa_regen_faces/` (16 files), `regen_staff_catalog.py`, migration `0275` | Never overwrite authentic real-player or real-staff portrait mappings with synthetic faces. |
| 5 | **Player Ownership & Share-Market Supply** | `player_cards/`, `transfer_market/`, `total_shares` / `released_shares` / `available_shares` | Zero share minting on legend purchase or computer-opponent rosters; active `200 SHARES` preserved. |
| 6 | **Player Transfers** | `backend/app/transfer_market/router.py`, `TransferHub.tsx` | Preserve bid, settlement, escrow, and seller-sheet removal invariants. |
| 7 | **Staff Employment & Contracts** | `living_staff_market.py`, `regen_staff_catalog.py`, `staff_supply.py`, `autonomous_staff_engine.py`, migration `0273` | Preserve existing contracts, payroll, severance, career history, and 17,000-person regen continuity; never introduce a duplicate payroll system. |
| 8 | **Wallets, Coins & Financial Records** | `wallets/router.py`, `club_finance/router.py`, KYC & payment callbacks (`PaymentCallback.tsx`), `CoinTraders.tsx` | Zero destructive balance edits; preserve GTX/FAN ledger accounting, escrow, KYC, and payment-provider integrations. |
| 9 | **Match Simulation & Historical Results** | `backend/app/match_engine/`, `matches/router.py`, `live_match/`, `live_matches/`, `MatchEvent` persistence | Preserve deterministic historical replay (`gtex-possession-1` compatibility) and authoritative score writing. |
| 10 | **Competition Records** | `competitions/router.py`, `hosted_competition_engine/`, `champions_league/`, division tables & standings | Preserve existing standings, promotion/relegation ladders, free-entry invariant, and GTEX-funded prize schedules. |
| 11 | **National-Team Rental** | `national_team_engine/router.py` (25 routes), `gtex-national-team-worker` | Preserve rental-only cost model, nationality eligibility, and worker lifecycle. |
| 12 | **Messaging & Club Communications** | `owner_console/comms_persistence.py`, `community_engine/router.py` (31 routes) | Preserve existing threads, messages, privacy boundaries, and unread states. |
| 13 | **Newsroom** | `news_engine/router.py`, `gtex_news_engine.py` (OpenAI) | Preserve OpenAI editorial pipeline and strict separation between public news and confidential owner comms. |
| 14 | **Existing API Contracts** | All 150 FastAPI routers & Pydantic schemas | Additive/backward-compatible schema evolution only (except explicitly retiring `image/svg+xml` per Zero-SVG mandate with safe raster fallback). |
| 15 | **Existing Production Deployment Paths** | `render.yaml`, `vercel.json`, `ops/render/build-frontend.sh`, `.github/workflows/*` | Do not silently alter live deployment routing or break Unity Windows batchmode builds. |
