# GTEX Design System & 2D/3D Product Standards

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Brand Identity:** Executive Institutional Football Gaming & Club Ownership Platform (Dark Navy & Gold · FM23-Class Broadcast Authority)  
**Targets:** React Web (`frontend/react-shell`) + Flutter (`frontend/lib`) unified onto one canonical token architecture  
**Updated:** 2026-12-09

---

## 1. Brand Positioning & Visual Authority
GTEX operates at the intersection of private football club ownership, institutional talent markets, and FM23-class matchday broadcast. Every surface is built on deep executive navy canvases, tonal elevation, crisp `1px` hairlines, and restrained bullion gold accents.

GTEX is **not** a generic SaaS card-grid dashboard, and it is **not** a football manager pitch simulator.

---

## 2. Canonical Unified Color Tokens (React + Flutter)

| Token Role | Hex | React CSS Custom Property | Tailwind / shadcn HSL | Flutter (`GtexNavyColors` / `GteThemeTokens`) | Semantic Usage |
| --- | --- | --- | --- | --- | --- |
| **Canvas Base** | `#08111E` | `--gx-bg` | `215 58% 7%` (`--background`) | `bgBase` | Primary viewport canvas |
| **Inset / Well** | `#050B14` | `--gx-bg-inset` | `216 60% 5%` | `bgInset` | Recessed ledger wells, data troughs, input fields |
| **Surface Raised** | `#0F1C30` | `--gx-surface` | `216 52% 12%` (`--card`) | `bgRaised` | Primary panels, navigation rails, top bars |
| **Surface Elevated** | `#162742` | `--gx-surface-elevated` | `217 50% 17%` (`--popover`) | `bgOverlay` | Modals, sheets, drawers, elevated menus |
| **Border Subtle** | `#1E3250` | `--gx-line` | `216 45% 22%` (`--border`) | `lineSubtle` | Standard `1px` structural dividers & panel strokes |
| **Border Strong** | `#2E4A73` | `--gx-line-strong` | `216 43% 32%` | `lineStrong` | Focus rings, active borders, table header rules |
| **Text Primary** | `#F2F5FA` | `--gx-text-primary` | `218 44% 96%` (`--foreground`) | `textPrimary` | Headings, primary prose, key ledger values |
| **Text Secondary** | `#9BAAC2` | `--gx-text-secondary` | `217 24% 68%` (`--muted-foreground`) | `textSecondary` | Navy-tinted slate metadata (never flat gray) |
| **Text Muted** | `#6B7E9B` | `--gx-text-muted` | `216 20% 51%` | `textMuted` | Captions, timestamps, inactive controls |
| **Brand Gold Primary** | `#D4AF37` | `--gx-gold` | `46 65% 52%` (`--primary`) | `gold500` | Primary CTAs, charter prestige, `ICON · 1 OF 1` (inverse `#08111E`, ≤10% viewport) |
| **Gold Highlight** | `#E8C766` | `--gx-gold-light` | `45 74% 65%` | `gold300` | Fan Coin (`FAN`), gold hover states, honours |
| **Gold Deep** | `#A8862A` | `--gx-gold-dark` | `44 60% 41%` | `gold700` | Pressed gold states, subtle gold hairline accents |
| **Operational Emerald** | `#22C58B` | `--gx-emerald` | `159 71% 45%` | `success` | GTEX Coin (`GTX`), positive delta, live readiness |
| **Telemetry Blue** | `#4E8DF5` | `--gx-info` | `217 89% 63%` | `info` | Telemetry links, informational notices, active tabs |
| **Broadcast Live** | `#F0523A` | `--gx-live` | `8 86% 58%` | `live` | Live matchday pills, active broadcast telemetry |
| **Warning** | `#EFA83B` | `--gx-warning` | `36 85% 58%` | `warning` | Escrow pending, deadline alerts, caution banners |
| **Danger** | `#E5534B` | `--gx-danger` | `3 74% 59%` (`--destructive`) | `danger` | Destructive actions, negative deltas, holds |

---

## 3. Unified Currency Semantics
Resolves the prior React/Flutter coin-color and ticker inversion permanently:
- **GTEX Coin (`GTX`):** Operational Emerald (`#22C58B`) — treasury, transfers, capital, **withdrawable**.
- **Fan Coin (`FAN`):** Champagne Gold (`#E8C766`) — wages, supporter gifts, club economy, **non-withdrawable**.
- **Fiat (`NGN` / `₦`):** Navy-Slate (`#9BAAC2`) — tabular valuation and settlement reference.
- **Retired Tickers:** `GTC` and `FNC` are prohibited in UI output and retained strictly for backward-compatible data parsing.

---

## 4. Typography & Numeric Discipline
- **Display:** `Barlow Condensed` (`600–800`), tight leading (`1.05–1.15`). **NO eyebrow kickers above headings.**
- **Body:** `Inter` (`400–600`), `14px` base, `65–75ch` max reading measure.
- **Tabular Data:** `JetBrains Mono` (React) / `DMMono` (Flutter), with mandatory `tabular-nums` (React) and `FontFeature.tabularFigures()` (Flutter) on all GTX, FAN, NGN, valuation, share count, OVR, and match-clock readouts.

---

## 5. Geometry, Elevation & Craft-Floor Bans
- **Radii:**
  - `6px` — Inputs, filter chips, compact tags
  - `10px` — Panels, buttons, table containers
  - `14px` — Modals, sheets, drawers
  - `999px` — Status pills only
- **Elevation:** Tonal surface hierarchy (`#050B14` → `#08111E` → `#0F1C30` → `#162742`) + `1px` `#1E3250` hairline + directional offset shadow (`0 8px 24px rgba(2, 6, 13, 0.45)`).
- **BANNED Anti-Patterns (Zero Tolerance):**
  - Eyebrow kickers above headings
  - Zero-offset colored halos
  - `blur-2xl` panel glow blobs
  - Fake decorative SVG sparklines
  - `4px` colored left accent bars on cards
  - Nested cards
  - Uniform KPI card grids
  - Emojis used as icons
  - Decorative glassmorphism

---

## 6. Eight Differentiated Page Archetypes
1. **Club HQ / Ownership Ledger** (`ControlCenter`, `MyClubs`, Flutter `HomeScreen`) — Executive ownership header, treasury/valuation ledger strip, daily briefing & 3D operations, capital/governance actions. Strict Owner ≠ Manager separation.
2. **Transfer Exchange** (`Market`, `TransferHub`, Flutter `TransferMarket`) — Dense scouting & order-book comparison workspace with crisp 2D hover elevation (`PlayerCard` without pseudo-3D CSS tilt).
3. **Live Matchday Broadcast** (`MatchCenter`, Flutter `MatchViewer`) — Protected FM23-class broadcast HUD & authoritative 3D/2D match engine.
4. **Player Dossier** (`PlayerDrawer`, Flutter `PlayerDetail`) — Authoritative player profile distinguishing `ICON · 1 OF 1` legends vs `200 SHARES` active marquee players.
5. **Wallet & Treasury** (`Finance`, Flutter `WalletOverview`) — Private banking ledger & settlement desk with strict GTX/FAN separation and compliance controls.
6. **Competitions** (`Competitions`, `CompetitionDetail`, Flutter `CompetitionsHub`) — Free-entry pyramid ladder, division tables, cup brackets, and GTEX-funded prize pools.
7. **Trader Exchange** (`CoinTraders`, Flutter `CoinTraderDesk`) — P2P liquidity order book, transparent spreads, escrow & settlement telemetry.
8. **Settings & Preferences** (`AppearanceStudio`, `ProfileSettings`) — Two-column configuration workbench for visual identity, appearance, and account controls.

---

## 7. Canonical 3D / WebGL Engineering Standards
- **Single Lifecycle Host:** `GtexSceneViewport` + `GtexSceneRegistry` + `PRODUCT_SCENE_LOADERS` + `useGtexWebGLHost`.
- **Instant First Frame:** Every dedicated scene mounts architectural base geometry, grounded signage, and lighting synchronously before streaming GLBs concurrently via `Promise.allSettled`.
- **Calibrated PBR Exposure:** ACES Filmic tone mapping (`0.78–0.90` exposure) with PolyHaven HDRIs (`0.55–0.85` intensity) to prevent blown-out white facades.
- **Responsive Mobile Framing:** Every dedicated scene adapts camera FOV on portrait viewports (`aspect < 0.85` → `56°–58°`) in `resize(width, height)` so architectural signage never clips on `360px`–`390px` screens.
- **Strict Disposal Hygiene:** Every geometry, material, texture, HDRI, and `AnimationMixer` is tracked and disposed in `dispose()`.
