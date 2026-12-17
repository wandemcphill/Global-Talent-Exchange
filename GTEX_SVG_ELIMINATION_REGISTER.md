# GTEX — Zero-SVG Elimination Register (Phase 0)

**Audited Commit:** `06afecd69dce5732da966b3fa13ae5bc909936a8` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`)  
**Policy:** **ABSOLUTE PROHIBITION ON SVG** across React Web, Flutter, Backend APIs, CSS, HTML, dependencies, and production build outputs. Zero SVG files, inline `<svg>`, generated SVG markup, `data:image/svg+xml`, SVG CSS backgrounds, SVG icons, or SVG charts may remain in the shipped GTEX application.  
**Revision:** `1.1` (Phase 1 Four-Gate Alignment — 2026-12-17)

---

## Revision History

| Version | Date | Summary of Changes |
| :---: | :--- | :--- |
| `1.0` | 2026-12-17 | Exhaustive line-level scan across React, Flutter, Backend, CSS, static files, and npm/pub dependencies against `559abe7`. |
| `1.1` | 2026-12-17 | Updated baseline SHA to `06afecd69dce5732da966b3fa13ae5bc909936a8`; mapped every remediation task explicitly to **Phase 1 Gate 2 (React + Backend SVG Elimination)**, **Phase 1 Gate 3 (Flutter SVG Elimination)**, and **Phase 1 Gate 4 (Cross-Platform Build, DOM, Asset & Performance Verification)**; reaffirmed that deleting the 5 tracked `.svg` files alone does NOT complete SVG elimination. |

---

## 1. Executive Summary of Full SVG Footprint

Deleting the 5 static `.svg` files alone covers **less than 5%** of GTEX's actual SVG output. The full shipped SVG surface spans **130+ files** across four layers:

| Phase 1 Gate | Surface | Category | Files Affected | Occurrences | Dependency Action |
| :---: | :--- | :--- | ---: | ---: | :--- |
| **Gate 2** | **React (`frontend/react-shell`)** | `lucide-react` (`0.516.0`) SVG icons | **116** | 116 imports (hundreds of `<svg>` nodes) | **Uninstall `lucide-react`** → replace with non-SVG WOFF2 font (`@phosphor-icons/web` via `<GtexIcon />`) |
| **Gate 2** | **React (`frontend/react-shell`)** | `recharts` (`3.6.0`) SVG charts | 1 | 1 (`PriceHistoryChart.tsx`) | **Uninstall `recharts`** → replace with pure HTML5 `<canvas>` chart |
| **Gate 2** | **React (`frontend/react-shell`)** | Inline `<svg>`, `data:image/svg+xml`, CSS `feTurbulence` | 7 (+1 CSS, +2 tests) | 18 | Replace with Three.js 3D geometry (crests/kits), Canvas2D (radars, sparklines, xG wave, pitch overlay), WebP/PNG rasters & CSS |
| **Gate 2** | **React Public Static** | `.svg` files in `frontend/react-shell/public/branding/` | 2 | 2 files | Replace with high-DPI WebP/PNG + 3D crest where depth adds value |
| **Gate 2** | **Backend (`backend/app`)** | Dynamic `<svg>` markup, `data:image/svg+xml`, `image/svg+xml` | 5 | 21 | Replace with structured 3D crest/avatar JSON specs + Pillow/raster `image/webp`/`image/png`; remove `?format=svg` |
| **Gate 3** | **Flutter (`frontend/lib` & `assets/`)** | `flutter_svg: ^2.1.0` + `SvgPicture` + 3 `.svg` assets | 4 (+1 guard, +3 files) | 6 calls + 3 files | **Remove `flutter_svg`** from `pubspec.yaml`; replace with `Image.asset` WebP/PNG & native `CustomPainter` |

*Note:* Flutter already uses `phosphor_flutter: ^2.0.0` (TrueType font glyphs) and `fl_chart: ^0.68.0` (Canvas/Impeller rendering) — neither emits SVG.

---

## 2. Gate-by-Gate Remediation Register

### 2.1 Phase 1 Gate 2 — Backend SVG Generation Paths (5 Python Modules)

| File & Exact Lines | Current SVG Behavior | Visual Purpose | Proposed Non-SVG Replacement |
| :--- | :--- | :--- | :--- |
| `backend/app/club_identity/crest_svg_builder.py` (L6–L175) | `render_crest_svg()` constructs raw `<svg viewBox="0 0 200 240">` markup | Procedural football club crest | Retire `render_crest_svg()`; replace with `crest_3d_spec_builder.py` returning structured `Crest3DDefinition` JSON (for real Three.js 3D relief rendering) + Pillow/Skia `image/webp` raster thumbnail for 2D compact surfaces. |
| `backend/app/club_identity/ai_studio_service.py` (L8, L31, L69–71, L162–244, L449–461) | Calls `render_crest_svg` & `_to_data_uri` returning `data:image/svg+xml;base64,...` | AI-assisted club identity concepts (OpenAI-backed) | Return `Crest3DDefinition` JSON + `image/webp` preview data URI/URL. Preserve OpenAI integration untouched. |
| `backend/app/owner_console/storytelling.py` (L366–374, L431–439) | Generates two inline `<svg>` badges encoded as `data:image/svg+xml;utf8,...` | Fallback story/club badges in owner narrative cards | Emit structured crest descriptor JSON (3D/Canvas) + raster `image/webp` badge. |
| `backend/app/services/player_face_service.py` (L169–176, L253–344, L491–493) | `_build_svg()`, `_hair_svg()`, `_beard_svg()`, `_svg_data_uri()` build layered `<svg>` avatars | Fallback player/regen face portraits | Emit structured avatar appearance JSON (for 3D Mixamo/Ara heads) + raster `image/webp`/`image/png` composited from `fifa_regen_faces/` / Pillow. Remove `layered_svg` & SVG data URIs. |
| `backend/app/players/router.py` (L534–546) | Accepts `format="svg"` and serves `Response(media_type="image/svg+xml")` | `GET /players/{id}/avatar?format=svg` | Remove `"svg"` from allowed formats (`{"json", "webp", "png", "model"}`); return `image/webp` or `400`; never emit `image/svg+xml`. |

### 2.2 Phase 1 Gate 2 — React Explicit Inline `<svg>`, Charts, CSS & Static Files

| File & Exact Lines | Current SVG Usage | Visual Purpose | Proposed Non-SVG Replacement |
| :--- | :--- | :--- | :--- |
| `frontend/react-shell/src/pages/clubIdentityDefaults.ts` (L20, L452–550, L825–850) | `renderCrestSvg()` + 124×188 jersey preview `data:image/svg+xml` | Default onboarding crests & kit previews | 3D `Crest3DDefinition` + `Kit3DDefinition` presets rendered via Three.js (`CrestStudio3D` / `JerseyStudio3D`) + Canvas2D/WebP thumbnail bake. |
| `frontend/react-shell/src/components/gtex/PlayerCard.tsx` (L132–133, L376–391, L473–492) | Fallback portrait `data:image/svg+xml` + 2 inline `<svg>` radar/emblem elements | Player card fallback silhouette, attribute radar, badge ornament | High-contrast WebP silhouette (`player_silhouette.webp`) + HiDPI `<canvas>` attribute radar + CSS metallic border. |
| `frontend/react-shell/src/components/gtex/ApexWidgets.tsx` (L257–276, L308, L397–413, L725–790) | 3 inline `<svg>` blocks: radial gauge, telemetry sparkline, tactical pitch/chemistry links | HQ gauge, live telemetry trend, formation chemistry view | CSS `conic-gradient`/Canvas2D gauge; Canvas2D real-data telemetry line chart; Canvas2D tactical pitch & chemistry links. |
| `frontend/react-shell/src/components/gtex/RegenCard.tsx` (L315–330) | 1 inline `<svg>` emblem/radar | Youth regen card visual | Canvas2D mini-radar + WebP tier badge. |
| `frontend/react-shell/src/components/gtex/PriceHistoryChart.tsx` (L3) | `recharts` (`AreaChart`, `ResponsiveContainer`) SVG chart | Player share price history chart | Pure HTML5 `<canvas>` chart (`lightweight-charts` Apache 2.0 or custom Canvas2D) + **uninstall `recharts`**. |
| `frontend/react-shell/src/pages/MatchCenter.tsx` (L1335–1380) | Inline `<svg viewBox="0 0 1000 560">` | Tactical/heatmap/shot pitch overlay | Render natively on `<canvas>` (`OrthographicPitch.tsx`) or WebGL (`BroadcastTacticalAROverlay.ts`). |
| `frontend/react-shell/src/pages/match-center/MatchTimelineScrubber.tsx` (L232, L320–333) | Inline `<svg>` upper/lower xG momentum wave | Match momentum timeline scrubber | HiDPI HTML5 `<canvas>` momentum wave renderer. |
| `frontend/react-shell/src/index.css` (L322, L543) | `url("data:image/svg+xml;utf8,<svg...feTurbulence...")` + `.gx-ad-placeholder-icon svg` | Surface grain noise texture & ad icon rule | `64×64` tileable WebP grain texture (`/textures/ui/navy_grain_64.webp`, <2 KB) + remove `.svg` CSS rule. |
| `frontend/react-shell/public/branding/gtex_mark_22.svg`, `gtex_wordmark_22.svg` | Static brand `.svg` files | Web brand mark & wordmark | High-DPI transparent PNG/WebP (`gtex_mark_22.webp`, `gtex_wordmark_22.webp`) + 3D crest in WebGL scenes. |
| **116 React `.tsx`/`.ts` files importing `lucide-react`** | `lucide-react` (`0.516.0`) mounts inline `<svg>` DOM elements for every UI icon | Small functional UI symbols across nav, modals, tables, HUD | Replace with `<GtexIcon />` backed by non-SVG WOFF2 font (`@phosphor-icons/web`, MIT — matching Flutter `phosphor_flutter`), audit Radix/shadcn wrappers, and **uninstall `lucide-react`**. |
| `clubIdentityDefaults.test.ts`, `WorldClockBriefing.test.tsx`, `SkinEngine.test.tsx` | Unit test fixtures referencing `.svg` / `svg_markup` | Automated tests | Update to assert zero SVG markup and valid 3D/WebP outputs. |

### 2.3 Phase 1 Gate 3 — Flutter SVG Elimination (`frontend/lib/` & `frontend/assets/`)

| File & Exact Lines | Current SVG Usage | Replacement |
| :--- | :--- | :--- |
| `frontend/pubspec.yaml` (L25) | `flutter_svg: ^2.1.0` | **Remove `flutter_svg`** completely from `pubspec.yaml` & `pubspec.lock`. |
| `frontend/lib/screens/auth/gtex_22_auth_gateway.dart` (L2, L38–39, L360–361) | `SvgPicture.asset('assets/branding/gtex_wordmark_22.svg')` & `gtex_mark_22.svg` | `Image.asset('assets/branding/gtex_wordmark_22.png')` & `gtex_mark_22.png` (`@1x/@2x/@3x`). |
| `frontend/lib/screens/auth/gtex_account_signup_screens.dart` (L2, L70–71, L674–675) | `SvgPicture.asset('assets/branding/gtex_wordmark_22.svg')` (2×) | `Image.asset('assets/branding/gtex_wordmark_22.png')`. |
| `frontend/lib/features/onboarding_redesign/components/gtex_conversion_and_footer_section.dart` (L2, L165–166) | `SvgPicture.asset('assets/branding/gtex_wordmark_22.svg')` | `Image.asset('assets/branding/gtex_wordmark_22.png')`. |
| `frontend/lib/ui_gtex/backgrounds/living_football_os_background.dart` (L4, L193–194) | `SvgPicture.asset('assets/media/gtex_living_football_os_wallpaper.svg')` | `Image.asset('assets/media/gtex_living_football_os_wallpaper.webp')` or Flutter `CustomPainter`. |
| `frontend/assets/branding/gtex_mark_22.svg`, `gtex_wordmark_22.svg`, `frontend/assets/media/gtex_living_football_os_wallpaper.svg` | 3 static Flutter `.svg` files | Delete after replacing all `SvgPicture` references with PNG/WebP equivalents. |
| `frontend/lib/widgets/player_card_avatar.dart` (L88, L156–161) | Defensive `_isSvgImage()` URL filter | Retain defensive rejection of any malformed external SVG URL (falling back to raster silhouette) while backend emits zero SVG. |

---

## 3. Phase 1 Gate 4 — Automated Zero-SVG Verification & CI Enforcement

Wire `scripts/verify_zero_svg.py` into `.github/workflows/quality-gates.yml` and `.github/workflows/react-shell-build.yml`:
1. **Dependency Ban:** Fail if `frontend/react-shell/package.json` contains `lucide-react`, `recharts`, `react-icons`, or `@svgr/*`, or if `frontend/pubspec.yaml` contains `flutter_svg`.
2. **Asset Tree Ban:** Fail if any `*.svg` exists under `frontend/react-shell/public/`, `frontend/react-shell/src/`, `frontend/assets/`, `frontend/lib/`, or `frontend/build/`.
3. **Production Bundle Scan:** Scan compiled `frontend/react-shell/build/` (HTML, JS, CSS) and Flutter build output for `<svg`, `data:image/svg+xml`, `image/svg+xml`, or `.svg"` — zero matches allowed.
4. **Backend API Guard (Pytest):** Assert crest, AI studio, storytelling, player face, and avatar routes never return `image/svg+xml` or `<svg` substrings.
5. **Live Browser DOM Scan (Playwright):** Assert `document.querySelectorAll('svg').length === 0` across every audited React route on desktop (`1440×900`) and mobile (`390×844`).
