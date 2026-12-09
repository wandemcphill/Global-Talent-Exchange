# DESIGN — GTEX Canonical Design System

**Identity:** Executive Institutional Football Gaming & Club Ownership Platform  
**Visual Bar:** Dark Navy & Gold · FM23-Class Broadcast Authority  
**Targets:** React Web (`frontend/react-shell` — CSS custom properties + Tailwind/shadcn HSL) & Flutter (`frontend/lib` — `GtexNavyColors` / `GteThemeTokens`)  
**Updated:** 2026-12-09

---

## 1. Brand Direction
GTEX pairs the authority of a private football ownership boardroom with the precision of a live broadcast desk and institutional trading terminal. Surfaces are deep executive navy with disciplined tonal elevation, hairline structure, and restrained bullion gold accents reserved strictly for charter, prestige, and primary executive actions.

GTEX is **never** styled as a generic SaaS card-grid dashboard, a neon crypto casino, or a flat pitch-simulator utility.

---

## 2. Canonical Unified Color Tokens

| Role | Hex | React CSS Token | Tailwind / shadcn HSL | Flutter Token (`GtexNavyColors` / `GteThemeTokens`) | Usage Rule |
| --- | --- | --- | --- | --- | --- |
| **Canvas Base** | `#08111E` | `--gx-bg` | `215 58% 7%` (`--background`) | `bgBase` | Primary application backdrop |
| **Inset / Well** | `#050B14` | `--gx-bg-inset` | `216 60% 5%` | `bgInset` | Recessed data wells, ledger tables, input troughs |
| **Surface Raised** | `#0F1C30` | `--gx-surface` | `216 52% 12%` (`--card`) | `bgRaised` | Primary workspace panels, rails, header bars |
| **Surface Elevated** | `#162742` | `--gx-surface-elevated` | `217 50% 17%` (`--popover`) | `bgOverlay` | Modals, drawers, dropdowns, active hover states |
| **Border Subtle** | `#1E3250` | `--gx-line` | `216 45% 22%` (`--border`) | `lineSubtle` | Default `1px` structural hairlines |
| **Border Strong** | `#2E4A73` | `--gx-line-strong` | `216 43% 32%` | `lineStrong` | Focused inputs, active table dividers, selected states |
| **Text Primary** | `#F2F5FA` | `--gx-text-primary` | `218 44% 96%` (`--foreground`) | `textPrimary` | Headings, primary copy, active ledger figures |
| **Text Secondary** | `#9BAAC2` | `--gx-text-secondary` | `217 24% 68%` (`--muted-foreground`) | `textSecondary` | Navy-tinted slate metadata (never flat neutral gray) |
| **Text Muted** | `#6B7E9B` | `--gx-text-muted` | `216 20% 51%` | `textMuted` | Secondary captions, timestamps, disabled labels |
| **Brand Gold Primary** | `#D4AF37` | `--gx-gold` | `46 65% 52%` (`--primary`) | `gold500` | Primary CTAs, charter prestige, `ICON · 1 OF 1` (≤10% viewport; inverse text `#08111E`) |
| **Gold Highlight** | `#E8C766` | `--gx-gold-light` | `45 74% 65%` | `gold300` | Fan Coin (`FAN`), gold hover states, crest highlights |
| **Gold Deep** | `#A8862A` | `--gx-gold-dark` | `44 60% 41%` | `gold700` | Pressed gold controls, subtle gold hairline accents |
| **Operational Emerald** | `#22C58B` | `--gx-emerald` | `159 71% 45%` | `success` | GTEX Coin (`GTX`), positive delta, verified/ready states |
| **Telemetry Blue** | `#4E8DF5` | `--gx-info` | `217 89% 63%` | `info` | Informational telemetry, active selections, links |
| **Broadcast Live** | `#F0523A` | `--gx-live` | `8 86% 58%` | `live` | Live matchday indicator, breaking broadcast state |
| **Warning** | `#EFA83B` | `--gx-warning` | `36 85% 58%` | `warning` | Pending escrow, deadline alerts, caution banners |
| **Danger** | `#E5534B` | `--gx-danger` | `3 74% 59%` (`--destructive`) | `danger` | Destructive actions, negative delta, compliance holds |

---

## 3. Unified Currency Semantics
Fixes the historical React/Flutter ticker and color inversion:
- **GTEX Coin (`GTX`):** Operational Emerald (`#22C58B`). Treasury, transfers, club capital, liquidity settlement. **Withdrawable.**
- **Fan Coin (`FAN`):** Champagne Gold (`#E8C766`). Wages, supporter gifts, club economy, fan rewards. **Non-withdrawable.**
- **Fiat (`NGN` / `₦`):** Navy-Slate (`#9BAAC2`) tabular reference.
- **Ticker Governance:** Legacy `GTC` and `FNC` are banned from UI display (retained solely for backward-compatible parsing).

---

## 4. Typography System
- **Display Font:** `Barlow Condensed` (weights `600–800`), tight line-height (`1.05–1.15`), crisp uppercase or title-case authority. **NO eyebrow kickers above headings.**
- **Body Font:** `Inter` (weights `400–600`), `14px` base size, `1.5` line-height, `65–75ch` maximum reading measure for prose.
- **Tabular Data Font:** `JetBrains Mono` (React) / `DMMono` (Flutter). Mandatory `font-variant-numeric: tabular-nums` (React) and `FontFeature.tabularFigures()` (Flutter) on every currency amount, OVR rating, share count, match clock, and league table column.

---

## 5. Geometry, Elevation & Spacing
- **Border Radii:**
  - `6px` — Inputs, filter chips, compact badges
  - `10px` — Standard workspace panels, buttons, table containers
  - `14px` — Modals, sheets, drawers
  - `999px` — Status pills only (`LIVE`, `ICON · 1 OF 1`, `FREE ENTRY`)
- **Elevation:** Communicated through deliberate tonal steps (`#050B14` → `#08111E` → `#0F1C30` → `#162742`), `1px` `#1E3250` hairline borders, and directional offset shadows (`0 8px 24px rgba(2, 6, 13, 0.45)`).
- **Accent Budget:** Brand Gold (`#D4AF37`) must stay ≤10% of the visible viewport so high-value actions and prestige markers retain visual authority.

---

## 6. Craft-Floor Bans (Strict Enforcement)
The following anti-patterns are permanently banned across React and Flutter:
1. Eyebrow kickers above section or page headings.
2. Zero-offset colored halos or neon outer glows around cards/buttons.
3. `blur-2xl` (or large ambient) panel glow blobs.
4. Fake decorative SVG sparklines with synthetic data.
5. `4px` colored left accent bars on cards.
6. Nested cards (cards inside cards — use inset wells `#050B14` or hairline dividers `#1E3250` instead).
7. Uniform KPI card grids (e.g., 4 identical stat boxes stacked above every page).
8. Emojis used as UI icons (use Lucide/Radix icons on React, Material/custom vector icons on Flutter).
9. Decorative glassmorphism / frosted-glass overlays outside protected broadcast HUDs.

---

## 7. Eight Differentiated Page Archetypes
Each core workspace has a distinct structural layout derived from its domain workflow:
1. **Club HQ / Ownership Ledger** (`ControlCenter`, `MyClubs`, Flutter `HomeScreen`) — Executive identity & treasury/valuation ledger strip, daily owner briefing, 3D club operations, capital/governance actions.
2. **Transfer Exchange** (`Market`, `TransferHub`, Flutter `TransferMarket`) — Dense tabular/split-pane scouting & order-book workspace with crisp 2D hover elevation (no pseudo-3D CSS tilt).
3. **Live Matchday Broadcast** (`MatchCenter`, Flutter `MatchViewer`) — Protected FM23-class broadcast HUD, match clock, live telemetry, authoritative 3D/2D pitch viewport.
4. **Player Dossier** (`PlayerDrawer`, Flutter `PlayerDetail`) — High-authority scouting profile distinguishing `ICON · 1 OF 1` legends from `200 SHARES` active marquee players.
5. **Wallet & Treasury** (`Finance`, Flutter `WalletOverview`) — Private banking ledger & settlement desk with strict GTX vs FAN separation, escrow status, and withdrawal compliance.
6. **Competitions** (`Competitions`, `CompetitionDetail`, Flutter `CompetitionsHub`) — Free-entry football pyramid ladder, division tables, cup brackets, and GTEX-funded prize schedules.
7. **Trader Exchange** (`CoinTraders`, Flutter `CoinTraderDesk`) — P2P liquidity order book, live spreads, verified trader tiers, escrow & settlement telemetry.
8. **Settings & Preferences** (`AppearanceStudio`, `ProfileSettings`) — Clean two-column configuration workbench for identity, appearance, and account controls.

---

## 8. 3D / WebGL Engineering Bar
- **React WebGL Lifecycle:** Single host via `GtexSceneViewport` + `GtexSceneRegistry` + `PRODUCT_SCENE_LOADERS` + `useGtexWebGLHost`.
- **First Frame:** Mount base architectural geometry, grounded signage, and lighting synchronously; stream GLBs concurrently via `Promise.allSettled`.
- **Lighting & Tone Mapping:** ACES Filmic tone mapping (`0.78–0.90` exposure) with calibrated HDRIs (`0.55–0.85` intensity).
- **Mobile Portrait Framing:** Adapt camera FOV when `aspect < 0.85` (`56°–58°`) in `resize(width, height)` so signage never clips on `360px–390px` viewports.
- **Disposal:** Explicitly dispose all geometries, materials, textures, HDRIs, and `AnimationMixer` instances in `dispose()`.
