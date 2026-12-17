# GTEX — Phase 1 Readiness Gate

**Date:** `2026-12-17`  
**Repository:** `https://github.com/wandemcphill/Global-Talent-Exchange.git`  
**Verified GitHub HEAD (`refs/heads/main`):** `0a2baadf72472f6026120ec5c965ce94e7d936ba` *(verified live via `git ls-remote` on 2026-12-17; supersedes prior audit SHA `06afecd69dce5732da966b3fa13ae5bc909936a8`)*  
**Canonical Production API:** `https://gtex-api-2gtu.onrender.com`  
**Revision:** `1.2` (Phase 0 Administrative Closeout & Build Authorisation — 2026-12-17)  
**Authorisation Status:** **`GO — AUTHORISED FOR FULL PHASES 1–10 IMPLEMENTATION BUILD`** *(Two-stage workflow: Google AI Studio / Gemini 4 Neon builds complete Phases 1–10 deliverables + integration-ready package first; Antigravity performs authenticated GitHub branch creation, repository integration, and deployment verification strictly AFTER all phases are complete.)*

---

## Revision History

| Version | Date | Summary of Changes |
| :---: | :--- | :--- |
| `1.0` | 2026-12-17 | Initial readiness gate against `06afecd` (`NO-GO` pending workspace & asset decisions). |
| `1.2` | 2026-12-17 | Verified current GitHub `main` HEAD (`0a2baadf72472f6026120ec5c965ce94e7d936ba`); formally separated Gemini 4 Neon full-phase build responsibility from later Antigravity GitHub integration handoff (removing local Git branch creation as a pre-build blocker); recorded owner-confirmed asset permissions separately from independently verified licences; excluded paid Phase 9 jet model (in-house / free assets only); locked owner-protected files (`src/domain/types.ts`, AI Studio paste artefact) and deployment scripts (`ops/cloudflare/build-frontend.sh`, `GTEX_SHELL_V3`) against modification; updated gate verdict to **`GO`** for Phases 1–10 implementation. |

---

## 1. Verified Repository Identity & Commit SHA

- **Git Remote (`origin`):** `https://github.com/wandemcphill/Global-Talent-Exchange.git`
- **Verified `main` Branch HEAD:** `0a2baadf72472f6026120ec5c965ce94e7d936ba` *(confirmed via live `git ls-remote`)*
- **Prior Phase 0 Remediation Baseline:** `06afecd69dce5732da966b3fa13ae5bc909936a8` (parent `559abe7278b3be252c0aef2f013f22f000a641d3`)
- **Protected Non-Production Files (DO NOT delete, archive, rename, or modify without separate owner approval):**
  - `src/domain/types.ts`
  - `public/assets/aistudio/Paste_December_17__2026_-_3_12PM_c08719c0`

---

## 2. Two-Stage Execution & Workspace Governance

| Stage | Owner | Responsibility | Status |
| :--- | :--- | :--- | :--- |
| **Stage A: Full Implementation Build (Phases 1–10)** | **Google AI Studio / Gemini 4 Neon** | Build all product components, 2D/3D match engine, Three.js WebGL scenes, footballers & animations, Ara staff rigs, `GtexCinematicDirector`, living club world, academy, hub interfaces, Zero-SVG replacements, backend-compatible integration contracts/patches, Flutter Zero-SVG parity patches, automated tests, browser visual verification, and Antigravity handover package. | **ACTIVE — AUTHORISED (`GO`)** |
| **Stage B: Repository Integration & Deployment** | **Antigravity (Strictly After All Phases Complete)** | Create/verify GitHub implementation branch, integrate completed deliverables into the full authenticated GTEX repository (`backend/`, `frontend/react-shell/`, `frontend/lib/`, `Gtex_Test_Migration/`), wire live FastAPI & PostgreSQL runtime, run full repo E2E suites, and prepare production deployment. | **DEFERRED UNTIL STAGE A COMPLETE** |

*Note: Creating a Git branch is NOT a prerequisite for Stage A implementation work. Components awaiting final live backend/repo connection in Stage B are explicitly labeled with exact FastAPI contract paths and marked `NOT VERIFIED` for live production integration until Stage B completes.*

---

## 3. Final Canonical Runtime Architecture (Locked)

1. **FastAPI (`backend/app/`):** Sole authoritative backend and source of truth (`https://gtex-api-2gtu.onrender.com`) for gameplay outcomes, player ownership, 4,134-player `legendary_player_profiles` database (Sportmonks 2,539 / FM23 1,483 / SoFIFA 86), market supply, clubs (max 3 clubs per owner), staff & contracts, competitions (free entry), national-team rental, finances (`GTX`/`FAN`/`NGN`), messaging, and newsroom.
2. **React + Three.js (`frontend/react-shell/`):** Primary browser 3D football experience deployed at `/` and `/console`.
3. **Flutter (`frontend/lib/`):** Mobile & cross-platform companion consuming the same FastAPI contracts (Zero-SVG parity).
4. **Unity (`Gtex_Test_Migration/`):** Preserved as a separate native Windows 64 runtime; never merged into browser or deleted.
5. **AI Provider:** **OpenAI** remains the only in-product AI provider. Gemini is a development/build tool only.
6. **Zero-SVG Mandate:** Absolute zero SVG across all shipped browser, backend-served frontend, and Flutter deliverables (`document.querySelectorAll('svg').length === 0`).

---

## 4. Deployment & Protected Configuration Restrictions

- **Live Deployment Truth (Unchanged):** `ops/render/build-frontend.sh` and `render.yaml` build React (`frontend/react-shell`) and publish it at `/` and `/console`.
- **Documented Discrepancy (Preserved Without Behaviour Change):** `README.md` and `docs/REACT_CONSOLE_RENDER.md` still describe Flutter at `/` and React under `/console`. Do **not** alter production routing or deployment scripts to resolve this; Antigravity will apply the doc-only alignment during Stage B.
- **Locked Deployment Artifacts (DO NOT MODIFY):**
  - `ops/cloudflare/build-frontend.sh`
  - `GTEX_SHELL_V3` in `render.yaml`
  - Production routing, database migrations, and deployment scripts.

---

## 5. Asset Permissions & Licence Governance (Separating Owner Confirmation vs. Independent Verification)

**Strict Governance Rule:** Owner-confirmed project permission is recorded **separately** from independently verified licences. No asset is ever falsely labelled CC0, MIT, or another specific licence without independent evidence. **Zero paid asset purchases are authorised.**

| Asset / Category | Independent Licence Evidence | Owner-Confirmed Project Permission | Implementation Directive |
| :--- | :--- | :--- | :--- |
| **Existing Purchased Mixamo Footballer Model** (`gtex_gt_mixamo_kit.glb`, `gtex_home_kit_mixamo.glb`) | Commercial purchase (repository invoice unarchived) | **CONFIRMED BY OWNER FOR GTEX USE** | **PRESERVE & REUSE** — do not discard due to missing repo receipt. |
| **65 Adobe Mixamo Clips** (`gtex_mixamo_clips.glb`) | Verified Adobe Mixamo Royalty-Free Terms (baked runtime only) | **APPROVED** | Reuse & extend with free Mixamo / procedural locomotion blending. |
| **4 Unity-Retargeted Clips** (`Gtex_Dribble_Run`, `Gtex_Strike`, `Gtex_Standing_Tackle`, `Gtex_Slump`) | Unity Asset Store FBX origin (web EULA not independently verified) | **APPROVED FOR FREE REPLACEMENT** | Use free Mixamo / procedural skeletal alternatives in React browser WebGL where required. |
| **`cc0_championship_trophy.glb`** | Valid geometry (`0.165×0.292×0.119m`, 1,016 verts); source URL not independently verified (do NOT infer CC0 from filename) | **EXISTING PROJECT ASSET — PRESERVE** | Keep geometry and **center X/Z pivot** (`+8.8cm, -7.3cm`); do not automatically discard. |
| **`royal_penthouse_box.glb`** | Confirmed defect: byte-for-byte duplicate of `dugout_shelter.glb` | **REPLACE WITH FREE / IN-HOUSE** | **REJECTED** as penthouse; build authentic in-house PBR VIP Executive Box. |
| **`sovereign_900x_jet.glb`** | Confirmed exterior-only (`14.67×4.65×15.85m`, 0 cabin/cockpit nodes) | **NO PAID JET — IN-HOUSE / FREE ONLY** | Paid Phase 9 jet model ($150–$400) **EXCLUDED**. Build modular in-house PBR cabin + cockpit. |
| **Training Field & Unverified GLBs** (`training-field/`, `football_pbr.glb`, `cc0_ceremony_stage.glb`) | Source/web EULA not independently verified | **APPROVED FOR FREE / IN-HOUSE ALTERNATIVES** | Use verified free or in-house PBR alternatives where technically or legally necessary. |
| **17 `3dassets.dev` GLBs, Innerscene Stadium, Poly Haven HDRIs, Kenney Kits, Mixkit Audio** | Platform CC0 / Mixkit Free (per-item URLs logged in manifest) | **APPROVED** | Reuse valid assets; deduplicate 5 identical groups; exclude `royal_penthouse_box.glb`. |
| **Ara 3D Gen (`olatunde85/3d-gen`)** | MIT Core / User-Owned Outputs / MakeHuman CC0 / CMU Mocap Free / **GPL-3.0 Blender Add-on OFFLINE ONLY** | **APPROVED BY OWNER** | Use for non-playing staff parametric archetypes; never ship GPL-3.0 scripts in runtime. |
| **Zero-SVG UI Libraries** (`@phosphor-icons/web`, Canvas2D / `lightweight-charts`) | Verified MIT / Apache 2.0 ($0) | **APPROVED** | Replace `lucide-react` & `recharts` completely; achieve `svg === 0`. |

---

## 6. Resolved Blockers & Remaining Stage B Dependencies

- **Resolved for Stage A Build Start:**
  - ~~B1 (Local Git branch prerequisite)~~ → Resolved: Stage A build runs in Gemini workspace; Antigravity owns Stage B Git branch & repo integration.
  - ~~B2 (Purchased Mixamo model permission)~~ → Resolved: Owner explicitly confirmed project-use permission.
  - ~~B3 & B4 (Unverified GLBs, Unity clips, training field, Ara, Zero-SVG libs, Phase 9 jet)~~ → Resolved: Owner explicitly authorised free/in-house alternatives, Ara workflow, Zero-SVG libraries, and excluded paid Phase 9 jet.
  - ~~B5 (`src/domain/types.ts` & paste artefact cleanup)~~ → Resolved: Owner explicitly locked both files as protected (do not modify/delete).
- **Explicitly Deferred to Stage B (Antigravity Integration):**
  - Full PostgreSQL/FastAPI live server execution against production DB (`https://gtex-api-2gtu.onrender.com`).
  - Final `flutter build` execution inside full Dart SDK environment (Flutter Zero-SVG replacement patches & verification scripts are authored and delivered in Stage A).
  - Doc-only alignment of `README.md` and `docs/REACT_CONSOLE_RENDER.md` inside full repo.

---

## 7. Phase 1 Acceptance Criteria & Execution Authorisation

All 4 Phase 1 gates are now authorised to execute immediately, followed sequentially by Phases 2 through 10:
- **Gate 1.1:** Asset manifest, permission/licence register, WebGL lifecycle host (`GtexWebGLHost`, `GtexSceneViewport`, `GtexSceneRegistry`, `AssetStreamingCache`, `AdaptiveQualityGovernor`), software-WebGL guard, procedural PBR/environment infrastructure.
- **Gate 1.2:** 100% React & Backend Zero-SVG elimination (`lucide-react` removed, `@phosphor-icons/web` WOFF2 `<GtexIcon />`, Canvas2D charts/pitch overlays, Backend Zero-SVG crest/avatar/storytelling integration modules).
- **Gate 1.3:** Flutter Zero-SVG replacement module & parity deliverables for `frontend/lib/` + `pubspec.yaml` integration patch.
- **Gate 1.4:** Production build, automated unit tests (`node:test`), Playwright browser DOM scan (`document.querySelectorAll('svg').length === 0`), static zero-SVG repository scanner (`scripts/verify_zero_svg.mjs`), and performance verification.

**Final Gate Verdict:** **`GO`** — Begin Phase 1 Gate 1.1 immediately and execute through Phase 10 + Antigravity Integration Package.
