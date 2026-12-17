# GTEX — Zero-SVG Elimination Register (Phase 0)

**Audited Commit:** `559abe7` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`)  
**Policy:** **ABSOLUTE PROHIBITION ON SVG** across React Web, Flutter, Backend APIs, CSS, HTML, dependencies, and production build outputs (Prompt Section 2.3).  
**Audit Date:** 2026-12-17

---

## 1. Executive Summary of SVG Footprint

A full static scan across `frontend/react-shell/`, `frontend/lib/`, `frontend/assets/`, and `backend/app/` identified every remaining SVG file, inline `<svg>`, `data:image/svg+xml` URI, SVG-generating backend endpoint, and SVG-producing npm/pub dependency:

| Surface | Category | Files Affected | Occurrences | Dependency to Remove / Replace |
| :--- | :--- | ---: | ---: | :--- |
| **Static Assets** | `.svg` files in repo | 5 | 5 files | Replace with 3D / WebP / PNG rasters |
| **React (`frontend/react-shell`)** | `lucide-react` SVG icons | **116** | 116 imports (hundreds of rendered `<svg>` nodes) | **Uninstall `lucide-react`** → replace with non-SVG icon font (`<GtexIcon />`) |
| **React (`frontend/react-shell`)** | `recharts` SVG charts | 1 | 1 (`PriceHistoryChart.tsx`) | **Uninstall `recharts`** → replace with HTML5 `<canvas>` chart (`lightweight-charts` or custom Canvas2D) |
| **React (`frontend/react-shell`)** | Inline `<svg>` & `data:image/svg+xml` | 7 (+1 CSS, +2 tests) | 18 | Replace with 3D geometry, Canvas2D, WebP/PNG textures, CSS |
| **Flutter (`frontend/lib`)** | `flutter_svg` & `SvgPicture` | 4 (+1 guard file) | 6 calls + 1 helper | **Remove `flutter_svg: ^2.1.0`** from `pubspec.yaml` → replace with WebP/PNG `Image.asset` & `CustomPainter` |
| **Backend (`backend/app`)** | Dynamic SVG markup & `image/svg+xml` endpoints | 5 | 21 | Replace with structured 3D crest JSON + raster WebP/PNG renderer (Pillow/Skia or pre-rendered raster) |

---

## 2. Complete Remediation Inventory

### 2.1 Static `.svg` Files (5 Files — Delete After Reference Migration)

| File Path | Where Used | Visual Purpose | Proposed Replacement |
| :--- | :--- | :--- | :--- |
| `frontend/assets/branding/gtex_mark_22.svg` | Flutter `gtex_22_auth_gateway.dart` (L361) | GTEX hexagonal crest mark | High-DPI PNG/WebP (`@1x/@2x/@3x`) + interactive 3D metallic crest in WebGL scenes |
| `frontend/assets/branding/gtex_wordmark_22.svg` | Flutter `gtex_22_auth_gateway.dart` (L39), `gtex_account_signup_screens.dart` (L71, L675), `gtex_conversion_and_footer_section.dart` (L166) | GTEX horizontal brand wordmark | High-DPI transparent PNG/WebP wordmark (`gtex_wordmark_22.webp` / `.png`) + Barlow Condensed typographic lockup |
| `frontend/assets/media/gtex_living_football_os_wallpaper.svg` | Flutter `living_football_os_background.dart` (L194) | Ambient dark navy architectural background wallpaper | Compressed WebP/PNG raster background or native Flutter `CustomPainter` gradient mesh |
| `frontend/react-shell/public/branding/gtex_mark_22.svg` | React branding / favicons / tests | GTEX brand mark on web | PNG/WebP (`gtex_mark_22.webp`, `favicon.png`) + 3D crest badge where depth adds value |
| `frontend/react-shell/public/branding/gtex_wordmark_22.svg` | React headers / auth / landing | GTEX brand wordmark on web | PNG/WebP (`gtex_wordmark_22.webp`) |

---

### 2.2 Backend SVG Generation Paths (5 Python Modules — Must Stop Emitting SVG Markup & Data URIs)

| File & Lines | Current Behavior | Visual Purpose | Proposed Replacement | API / Schema Impact |
| :--- | :--- | :--- | :--- | :--- |
| `backend/app/club_identity/crest_svg_builder.py` (L6–L175) | `render_crest_svg(...)` concatenates `<svg viewBox="0 0 200 240">` with shield/icon/initials/stars | Procedural football club crest | **Retire & replace with `crest_3d_spec_builder.py` + Pillow/WebP thumbnail rasterizer.** Emit canonical 3D crest parameter JSON (`shape`, `outline`, `colors`, `metallic_finish`, `symbol_id`, `stars`, `initials`, `relief_depth`, `border_style`) + server-rendered PNG/WebP raster thumbnail URL/data URI (`image/webp` / `image/png`) for 2D lists/emails. | Remove `svg_markup` output; keep `crest_spec_3d` + `raster_thumbnail_url` / `preview_png_data_uri`. |
| `backend/app/club_identity/ai_studio_service.py` (L8, L31, L69–71, L162–244, L449–461) | Calls `render_crest_svg` & `_to_data_uri` returning `data:image/svg+xml;base64,...` in `CrestConcept` and conversational edit responses | AI-assisted club identity crest concepts | Return `CrestConcept` with structured 3D geometry spec (`Crest3DDefinition`) + raster WebP/PNG preview (`data:image/webp;base64,...` or cached asset URL). Preserve OpenAI backend integration for concept rationale/copy. | Update `CrestConcept` schema & frontend consumer `ClubIdentityStudio.tsx` / `Onboarding.tsx`. |
| `backend/app/owner_console/storytelling.py` (L366–374, L431–439) | Builds two inline `<svg>` strings (`100×100` and `120×120`) encoded as `data:image/svg+xml;utf8,...` | Fallback club/story emblems in owner storytelling cards | Replace with structured crest descriptor JSON rendered via 3D crest viewport or Pillow-generated PNG/WebP raster badge. | Stop emitting `data:image/svg+xml` in owner storytelling payloads. |
| `backend/app/services/player_face_service.py` (L169–176, L253–344, L491–493) | `_build_svg()`, `_hair_svg()`, `_beard_svg()`, `_svg_data_uri()` generate layered SVG avatars (`200×200`) | Procedural regen/player face fallback portraits | Replace with structured avatar appearance JSON (`skin_tone`, `hairstyle`, `beard_style`, `face_seed`) for 3D Mixamo/Ara head rendering + server-side raster PNG/WebP portrait composition from `fifa_regen_faces/` / Pillow layers. Remove `layered_svg` & SVG data URI entirely. | Deprecate `layered_svg` field; return `image/webp` or `image/png` for `static_image_data_uri`. |
| `backend/app/players/router.py` (L534–546) | Accepts `format="svg"` and returns `Response(content=..., media_type="image/svg+xml")` | Avatar endpoint `GET /players/{id}/avatar?format=svg` | Remove `"svg"` from allowed formats (`{"json", "webp", "png", "model"}`); return HTTP `400` or redirect/serve `image/webp` raster on legacy requests; never emit `image/svg+xml`. | Enforce zero `image/svg+xml` responses in API contract tests. |

---

### 2.3 React Explicit Inline `<svg>` & SVG Data URI Occurrences (8 Source Files + Tests)

| File & Lines | Current SVG Usage | Visual Purpose | Proposed Replacement |
| :--- | :--- | :--- | :--- |
| `frontend/react-shell/src/pages/clubIdentityDefaults.ts` (L20, L452–550, L825–850) | `renderCrestSvg()` (200×240 crest SVG + `data:image/svg+xml`) and 124×188 jersey preview SVG (`data:image/svg+xml`) | Default onboarding crests & fallback 2D jersey preview | **Replace with 3D `Crest3DDefinition` + `Kit3DDefinition` presets** rendered inside Three.js `CrestStudio3D` / `JerseyStudio3D` (Phase 7) and Canvas2D/WebP thumbnail bake for compact UI badges. |
| `frontend/react-shell/src/components/gtex/PlayerCard.tsx` (L132–133, L376–391, L473–492) | 1 fallback portrait `data:image/svg+xml` silhouette + 2 inline `<svg>` attribute radar/crest decorations | Player trading card portrait fallback, radar/shield ornament | Replace fallback portrait with high-contrast raster silhouette PNG/WebP (`player_silhouette.webp`); replace attribute radar with HTML5 `<canvas>` radar renderer; replace decorative crest/frame with CSS border/metal sheen or 3D card badge. |
| `frontend/react-shell/src/components/gtex/ApexWidgets.tsx` (L257–276, L308, L397–413, L725–790) | 3 inline `<svg>` blocks: (1) radial gauge/crest (`100×100`), (2) telemetry sparkline (`280×76` — also violates `DESIGN.md` craft ban!), (3) tactical pitch markings & chemistry links | Club HQ gauge, live telemetry sparkline, formation chemistry pitch | (1) CSS `conic-gradient` or Canvas2D gauge; (2) Canvas2D real-data telemetry line chart; (3) Canvas2D tactical pitch markings & chemistry connector layer (reusing `match2d` pitch renderer primitives). |
| `frontend/react-shell/src/components/gtex/RegenCard.tsx` (L315–330) | 1 inline `<svg>` card emblem/radar | Youth regen card visual | Canvas2D mini-radar / raster tier emblem WebP. |
| `frontend/react-shell/src/components/gtex/PriceHistoryChart.tsx` (L3) | `recharts` (`AreaChart`, `ResponsiveContainer`, `Area`, `XAxis`, `YAxis`, `Tooltip`) — renders SVG DOM | Player share price history chart | **Replace with HTML5 `<canvas>` charting** (e.g., TradingView `lightweight-charts` — pure Canvas, Apache-2.0 — or custom HiDPI `<canvas>` AreaChart) and **uninstall `recharts`**. |
| `frontend/react-shell/src/pages/MatchCenter.tsx` (L1335–1380) | Inline `<svg viewBox="0 0 1000 560">` | Tactical/heatmap/shot overlay on match center | Move directly onto the `<canvas>` 2D pitch overlay (`OrthographicPitch.tsx`) or WebGL `BroadcastTacticalAROverlay.ts`. |
| `frontend/react-shell/src/pages/match-center/MatchTimelineScrubber.tsx` (L232, L320–333) | Inline `<svg>` upper/lower xG momentum wave | Match momentum timeline scrubber | Replace with a HiDPI HTML5 `<canvas>` momentum wave renderer (zero SVG, sharper animations). |
| `frontend/react-shell/src/index.css` (L322, L543) | `background-image: url("data:image/svg+xml;utf8,<svg...feTurbulence...")` noise overlay + `.gx-ad-placeholder-icon svg` rule | Subtle surface grain texture & ad icon sizing | Replace SVG noise data URI with a tiny `64×64` tileable PNG/WebP noise texture (`/textures/ui/navy_grain_64.webp`, <2 KB) and remove `.svg` CSS selector. |
| `clubIdentityDefaults.test.ts`, `WorldClockBriefing.test.tsx`, `SkinEngine.test.tsx` | Test assertions checking `.svg` / `svg_markup` | Unit tests | Update assertions to verify zero SVG markup and valid 3D spec / raster WebP output. |

---

### 2.4 React Icon Library Migration (`lucide-react` — 116 Files)

- **Audit Finding:** `lucide-react` (`0.516.0`) is imported in **116 TypeScript/TSX files** across `frontend/react-shell/src/` (components, pages, governance, advertising, 3D HUD overlays). Every `lucide-react` icon mounts an inline `<svg>` element in the DOM, which violates Section 2.3 (*"No SVG-based icons... Any SVG-producing chart or icon library"*).
- **Remediation Strategy (Phase 1 — Clean, Zero-Regression Migration):**
  1. Adopt a **non-SVG WOFF2 icon font** — specifically **Phosphor Web Font (`@phosphor-icons/web`, MIT license, pure `.woff2` glyph font using `<i className="ph ph-..." />`, zero `<svg>` elements)**, which ALSO matches Flutter's existing `phosphor_flutter: ^2.0.0` font icon set for 100% cross-platform visual parity!
  2. Create a single typed wrapper component `frontend/react-shell/src/components/ui/GtexIcon.tsx` mapping every currently used Lucide icon name (approx. ~70 unique icons across the 116 files) to its exact Phosphor font glyph class (`<span className="ph ph-..." aria-hidden="true" />`), supporting `size`, `className`, and `weight` (`regular` | `bold` | `fill`).
  3. Run a deterministic AST/codemod across all 116 files replacing `lucide-react` imports with `<GtexIcon />` (or named icon exports backed by font glyphs — zero SVG).
  4. Audit all Radix UI primitives in `frontend/react-shell/src/components/ui/` (checkboxes, selects, dialogs, accordions) to ensure zero Lucide SVGs remain inside shadcn/ui wrappers.
  5. **Uninstall `lucide-react` and `recharts`** from `frontend/react-shell/package.json` and `package-lock.json`.

---

### 2.5 Flutter SVG Elimination (`frontend/lib/` & `frontend/pubspec.yaml`)

| File & Lines | Current Usage | Replacement |
| :--- | :--- | :--- |
| `frontend/pubspec.yaml` (L25) | `flutter_svg: ^2.1.0` dependency | **Remove `flutter_svg`** completely from `pubspec.yaml` & `pubspec.lock`. |
| `frontend/lib/screens/auth/gtex_22_auth_gateway.dart` (L2, L38–39, L360–361) | `SvgPicture.asset('assets/branding/gtex_wordmark_22.svg')` & `gtex_mark_22.svg` | `Image.asset('assets/branding/gtex_wordmark_22.png')` & `gtex_mark_22.png` (high-DPI `@2x/@3x` raster exports). |
| `frontend/lib/screens/auth/gtex_account_signup_screens.dart` (L2, L70–71, L674–675) | `SvgPicture.asset('assets/branding/gtex_wordmark_22.svg')` (2 places) | `Image.asset('assets/branding/gtex_wordmark_22.png')`. |
| `frontend/lib/features/onboarding_redesign/components/gtex_conversion_and_footer_section.dart` (L2, L165–166) | `SvgPicture.asset('assets/branding/gtex_wordmark_22.svg')` | `Image.asset('assets/branding/gtex_wordmark_22.png')`. |
| `frontend/lib/ui_gtex/backgrounds/living_football_os_background.dart` (L4, L193–194) | `SvgPicture.asset('assets/media/gtex_living_football_os_wallpaper.svg')` | `Image.asset('assets/media/gtex_living_football_os_wallpaper.webp')` or Flutter `CustomPainter`. |
| `frontend/lib/widgets/player_card_avatar.dart` (L88, L156–161) | `_isSvgImage(url)` guard skipping SVG data URIs from backend | Keep defensive rejection of any legacy SVG URLs (falling back to raster silhouette) while confirming backend never emits SVG anymore. |

*Note:* Flutter already uses `phosphor_flutter` (TrueType font glyphs) and `fl_chart` (Skia/Impeller Canvas rendering) — neither produces SVG.

---

## 3. Automated Zero-SVG Governance Gate (CI + Pre-Commit)

To guarantee SVG can **never** return to the shipped GTEX application, Phase 1 will add `scripts/verify_zero_svg.py` wired into `.github/workflows/quality-gates.yml` and `react-shell-build.yml`:

1. **Source & Dependency Check:** Fail CI if `package.json` contains `lucide-react`, `recharts`, `react-icons`, or `@svgr/*`, or if `pubspec.yaml` contains `flutter_svg`.
2. **Static File Check:** Fail CI if any `*.svg` exists under `frontend/react-shell/public/`, `frontend/react-shell/src/`, `frontend/assets/`, or `frontend/build/`.
3. **Production Build Output Scan:** Scan `frontend/react-shell/build/` (HTML, JS, CSS) for `<svg`, `data:image/svg+xml`, `image/svg+xml`, or `.svg"` — fail on any match.
4. **Backend API Response Guard:** Add pytest contract tests asserting `crest`, `ai_studio`, `storytelling`, `player_face`, and `/players/{id}/avatar` endpoints never return `image/svg+xml` or `<svg` substrings.
5. **Runtime DOM Check (Playwright):** In E2E browser verification, execute `document.querySelectorAll('svg').length === 0` across all core routes.
