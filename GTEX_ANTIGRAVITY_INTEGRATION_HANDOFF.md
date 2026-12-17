# GTEX — Antigravity Stage B Integration Handover Package

**Prepared By:** Google AI Studio / Gemini 4 Neon (Primary Builder — Stage A Complete)  
**Handover Target:** Antigravity (Stage B Authenticated GitHub Repository Integration & Live E2E Verification)  
**Verified GitHub Baseline (`refs/heads/main`):** `0a2baadf72472f6026120ec5c965ce94e7d936ba` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`)  
**Canonical Production API:** `https://gtex-api-2gtu.onrender.com` (NEVER `https://gtex-api.onrender.com`)  
**Phase 0 Readiness Gate:** `GTEX_PHASE_1_READINESS_GATE.md` Rev `1.2` (`GO — AUTHORISED FOR FULL PHASES 1–10 IMPLEMENTATION BUILD`)

---

## 1. Stage A Completion & Evidence Classification Matrix

Every deliverable is honestly classified into one of four evidence levels:
- `END-TO-END VERIFIED` — Verified live in headless Chromium via Playwright (`playwright-cli`) + automated unit tests + production Vite build (`dist/`).
- `AUTOMATED TESTED` — Verified via deterministic automated tests (`node:test`, `python3`, `tsc --noEmit`, `verify_zero_svg.mjs`).
- `CODE PRESENT` — Written and integration-ready, awaiting Stage B authenticated repository/SDK environment (e.g., Flutter SDK, live PostgreSQL/Render FastAPI).
- `NOT VERIFIED` — Explicitly deferred to Stage B Antigravity full-repo execution.

| Phase | Scope / Deliverable | Primary Files Delivered | Evidence Status |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Readiness Gate Rev 1.2 administrative closeout & live GitHub SHA check | `GTEX_PHASE_1_READINESS_GATE.md` | `AUTOMATED TESTED` |
| **Phase 1** | Canonical 3D Asset Manifest, Licence/Permission Register & Validator (`validateAssetManifest`) | `src/lib/3d/assets/assetManifest.ts` | `AUTOMATED TESTED` |
| **Phase 1** | Absolute Zero-SVG React UI (WOFF2 Phosphor Icons, Canvas2D charts, zero `lucide-react`/`recharts`, zero `.svg` in `src/` or `dist/`) | `src/components/ui/GtexIcon.tsx`, `public/fonts/Phosphor*.woff2`, `src/index.css`, `scripts/verify_zero_svg.mjs` | `END-TO-END VERIFIED` |
| **Phase 1** | Shared Three.js WebGL Host (`RoomEnvironment`, `ACESFilmicToneMapping`, software-WebGL `fenceSync` pacing, `forceContextLoss` disposal) | `src/lib/3d/GtexWebGLHost.ts`, `src/lib/3d/proceduralTextures.ts` | `END-TO-END VERIFIED` |
| **Phase 2** | Authoritative 22-Player `gtex-possession-2` Match Engine (seeded determinism, role off-ball AI, Tactical A/B line height, individual fatigue & auto-subs, zero teleportation, slow-mo replay) | `src/engine/match/matchTypes.ts`, `src/engine/match/footballMatchEngine.ts`, `src/engine/match/footballMatchEngine.test.ts` | `END-TO-END VERIFIED` |
| **Phase 3** | 3D Floodlit Championship Stadium + 22 Articulated Footballers + 6 Broadcast Cameras + 2D Canvas Tactical Pitch + Web Audio SFX + Challenge Ladder + TV Spectator Mode | `src/lib/3d/characters/FootballerRig.ts`, `src/lib/3d/scenes/MatchPitch3DScene.ts`, `src/components/match/Pitch2DCanvas.tsx`, `src/components/match/MatchdayWorkspace.tsx`, `src/engine/audio/matchAudioEngine.ts` | `END-TO-END VERIFIED` |
| **Phase 4 & 10** | Reusable Event-Driven `GtexCinematicDirector` supporting all **10 event categories** with strict `backendReceiptId` validation guardrail | `src/lib/3d/cinematics/GtexCinematicDirector.ts`, `src/components/cinematics/CinematicDirectorOverlay.tsx` | `END-TO-END VERIFIED` |
| **Phase 5** | Living Club World (8 3D locations: Stadium Campus, Owner Office, in-house PBR VIP Box replacing defective `royal_penthouse_box.glb`, Boardroom, pivot-centered Trophy Room, Dressing Room, Academy Pitch, in-house PBR Private Jet Cabin & Cockpit) + Multi-Club (max 3) | `src/lib/3d/scenes/ClubWorldScene.ts`, `src/components/world/ClubWorldWorkspace.tsx` | `END-TO-END VERIFIED` |
| **Phase 6** | Ara 3D Non-Playing Staff Market, 3D Showcase, Pose Switcher, Owner ≠ Manager Hiring & Boardroom Dismissal with Severance & Cinematic Triggers | `src/lib/3d/characters/AraStaffRig.ts`, `src/lib/3d/scenes/StaffShowcase3DScene.ts`, `src/components/staff/StaffMarketWorkspace.tsx` | `END-TO-END VERIFIED` |
| **Phase 7** | Zero-SVG 3D Metallic Club Crest & Rotatable 3D Humanoid Home/Away/Third Jersey Studio propagating live to Matchday & Club World | `src/lib/3d/scenes/IdentityStudio3DScene.ts`, `src/components/studio/IdentityAndAcademyWorkspace.tsx` | `END-TO-END VERIFIED` |
| **Phase 8** | Youth Academy Pipeline, First-Team Promotion, Regional/Global Trophy Ceremonies & Protected 4,134-Player Legendary Registry Governance | `src/components/studio/IdentityAndAcademyWorkspace.tsx`, `src/domain/gtexWorldState.ts` | `END-TO-END VERIFIED` |
| **Phase 9** | GTEX Hub Ecosystem: Player Share Exchange (`ICON · 1 OF 1` Legends vs 200-Share Active Pools, Canvas2D price charts), Free-Entry Competitions (`0 GTX`), National-Team Rental, Isolated Confidential Inbox vs OpenAI Grounded Newsroom, Dual-Currency GTX/FAN Ledger | `src/components/hub/HubEcosystemWorkspace.tsx`, `src/components/hub/PriceHistoryCanvasChart.tsx`, `src/domain/gtexWorldState.ts`, `src/domain/gtexInvariants.test.ts` | `END-TO-END VERIFIED` |
| **Stage B Patches** | FastAPI Canonical Contracts, Python Zero-SVG Backend Replacement (`crest_svg_builder`, `storytelling`, `player_face_service`) & Flutter Zero-SVG Widgets (eliminating `flutter_svg`) | `src/integration/fastApiContracts.ts`, `src/integration/backendZeroSvgPatch.py`, `src/integration/flutterZeroSvgPatch.dart` | `AUTOMATED TESTED` (Python + TS) / `CODE PRESENT` (Dart) |
| **Full Repo / Prod** | GitHub branch creation, live PostgreSQL migrations, live Render API calls, Flutter SDK `flutter test`, Unity Windows batchmode check | Requires authenticated GitHub & full repo checkout | `NOT VERIFIED` (Stage B Antigravity Scope) |

---

## 2. Protected Files & Invariants Verified Untouched

- **Protected files (UNMODIFIED, UNMOVED, UNDELETED):**
  - `/src/domain/types.ts`
  - `/public/assets/aistudio/Paste_December_17__2026_-_3_12PM_c08719c0`
- **Zero-SVG Absolute Proof:**
  - `node scripts/verify_zero_svg.mjs` -> `ZERO-SVG VERIFICATION PASSED: 0 .svg files, 0 inline <svg>, 0 SVG data URIs, 0 SVG UI libraries.` (scanned `src/`, `public/`, `dist/`, `index.html`, `package.json`).
  - Live Playwright DOM audit across all 6 workspaces + Cinematic Modal + 390×844 mobile -> `document.querySelectorAll('svg').length === 0` everywhere.
- **Asset Licensing Governance:**
  - Owner-confirmed project permission (`OWNER_CONFIRMED_PROJECT_PERMISSION`) recorded separately from independently verified licences for the purchased Mixamo rig (`gtex_gt_mixamo_kit.glb`) and `cc0_championship_trophy.glb` (pivot offset `[-0.088, 0, 0.073]` applied; never falsely labelled CC0/MIT).
  - Defective `royal_penthouse_box.glb` (dugout duplicate) strictly rejected and replaced by in-house PBR VIP Box.
  - Paid Phase 9 jet ($150–$400) strictly excluded and replaced by in-house PBR Sovereign Executive Jet Cabin & Cockpit.
  - Ara Blender Add-on (`GPL-3.0`) strictly isolated offline (`bundleInBrowserWebGL: false`).
  - 4 Unity-retargeted FBX animation clips strictly kept `unity-only` (`bundleInBrowserWebGL: false`).
- **Product & Governance Invariants (All proven via `src/domain/gtexInvariants.test.ts`):**
  - Strictly 1 share (`ICON · 1 OF 1`, `totalShares === 1`) for legends; zero share minting on purchase.
  - Strictly 200 shares (`legendaryProfileId === null`) for active marquee superstars.
  - Retired duplicate legend IDs (`106bbc0a...`, `55f70b9b...`, `0704b985...`, `862d907b...`) strictly blocked.
  - Ratings calibrated: strictly 4 players rated 98 (Pelé, Maradona, CR7 age 20, Messi age 20); legend floor 80.
  - Free Competition Entry (`entryFeeGtx === 0`) for club & national competitions; national-team pays squad rental only; GTEX funds prize pools.
  - Owner ≠ Manager; max 3 clubs per owner; newly chartered clubs start in Foundation Division.
  - OpenAI remains the SOLE in-product AI provider (zero Gemini SDK in product code).

---

## 3. Antigravity Stage B Execution Checklist

1. **Create Implementation Branch from Verified Main:**
   - Checkout `https://github.com/wandemcphill/Global-Talent-Exchange.git` at `main` (`0a2baadf72472f6026120ec5c965ce94e7d936ba` or latest verified HEAD) and create `feat/gtex-immersive-3d-world`.
   - Do **not** alter `ops/cloudflare/build-frontend.sh`, `GTEX_SHELL_V3`, or production routing (`/` and `/console`).
2. **Integrate React + Three.js Modules into `frontend/react-shell/`:**
   - Copy `src/engine/`, `src/lib/3d/`, `src/domain/gtexWorldState.ts`, `src/components/`, `src/integration/fastApiContracts.ts`, `public/fonts/Phosphor*.woff2`, and `scripts/verify_zero_svg.mjs`.
   - Connect `App.tsx` action handlers to live FastAPI endpoints specified in `src/integration/fastApiContracts.ts` against `https://gtex-api-2gtu.onrender.com` (using Bearer JWT auth from `/api/v2/auth/login`).
   - Map Draco-compressed `football-stadium.glb` and purchased `gtex_gt_mixamo_kit.glb` into `MatchPitch3DScene.ts` / `FootballerRig.ts` using the identical animation state vocabulary and `assetManifest.ts` bounds.
3. **Apply Backend FastAPI Zero-SVG Patch (`src/integration/backendZeroSvgPatch.py`):**
   - Integrate `build_zero_svg_crest_payload`, `resolve_protected_player_portrait_url`, and `build_grounded_story_card` into `backend/app/services/crest_svg_builder.py`, `player_face_service.py`, and `storytelling.py`.
   - Verify 4,134 `legendary_player_profiles` records and existing Cloudinary portraits remain untouched.
   - Run `pytest` across backend test suites.
4. **Apply Flutter Mobile Companion Zero-SVG Patch (`src/integration/flutterZeroSvgPatch.dart`):**
   - Add `GtexRasterLogo`, `GtexNonSvgCrest`, and `GtexLivingBackgroundPainter` to `frontend/lib/widgets/`.
   - Remove `flutter_svg` from `frontend/pubspec.yaml` and unused `.svg` assets from `frontend/assets/`.
   - Run `flutter test` and Flutter web build verification.
5. **Run Repository-Wide End-to-End Verification:**
   - Re-run `npx tsx --test`, `npm run build`, `npm run lint`, `node scripts/verify_zero_svg.mjs`, Playwright E2E against live FastAPI (`http://127.0.0.1:8000` / staging), and verify Unity Windows 64 batchmode build remains unbroken on Windows host.
