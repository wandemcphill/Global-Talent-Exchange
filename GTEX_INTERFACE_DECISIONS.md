# GTEX Interface & Design System Decisions

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Status:** Active Governance Record  
**Updated:** 2026-12-09

---

## ADR-001: Unified Dark Navy & Gold Token Architecture (React + Flutter)
- **Context:** React (`frontend/react-shell`) and Flutter (`frontend/lib`) previously drifted on surface hex values, muted slate tones, gold saturation, and border radii.
- **Decision:** Lock both clients onto a single canonical token table (`DESIGN.md` & `GTEX_DESIGN_SYSTEM.md`):
  - Canvas `#08111E`, Inset `#050B14`, Raised `#0F1C30`, Elevated `#162742`, Hairlines `#1E3250` / `#2E4A73`.
  - Text Primary `#F2F5FA`, Secondary `#9BAAC2` (navy-tinted slate, never neutral gray), Muted `#6B7E9B`.
  - Brand Gold `#D4AF37` (inverse `#08111E`, ≤10% viewport budget), Highlight `#E8C766`, Deep `#A8862A`.
  - Semantics: Operational Emerald `#22C58B`, Telemetry Blue `#4E8DF5`, Broadcast Live `#F0523A`, Warning `#EFA83B`, Danger `#E5534B`.
- **Consequence:** React CSS custom properties (`--gx-*`), Tailwind/shadcn HSL tokens, and Flutter `GtexNavyColors`/`GteThemeTokens` must remain 1:1 synchronized.

---

## ADR-002: Coin Color & Ticker Unification (Fixing React/Flutter Inversion)
- **Context:** Historical React and Flutter surfaces inverted GTEX Coin and Fan Coin colors and inconsistently displayed legacy `GTC` / `FNC` tickers alongside `GTX` / `FAN`.
- **Decision:**
  - **GTEX Coin (`GTX`)** = Operational Emerald (`#22C58B`) — treasury, transfers, capital, withdrawable.
  - **Fan Coin (`FAN`)** = Champagne Gold (`#E8C766`) — wages, supporter gifts, club economy, non-withdrawable.
  - **Fiat (`NGN` / `₦`)** = Navy-Slate (`#9BAAC2`) tabular reference.
  - Legacy tickers `GTC` and `FNC` are banned from all UI output and kept solely for backward-compatible parsing.
- **Consequence:** Every wallet, transfer, coin-trader, and reward readout across React and Flutter uses identical visual coding, preventing financial misinterpretation.

---

## ADR-003: Eight Differentiated Page Archetypes & Craft-Floor Bans
- **Context:** Generic SaaS card grids, eyebrow kickers above every heading, neon glows, fake sparklines, and nested cards flatten domain meaning and erode institutional authority.
- **Decision:** Every core workflow adopts one of 8 domain-specific archetypes:
  1. Club HQ / Ownership Ledger
  2. Transfer Exchange
  3. Live Matchday Broadcast (FM23-class protected)
  4. Player Dossier
  5. Wallet & Treasury
  6. Competitions (Free-Entry Pyramid)
  7. Trader Exchange (P2P Order Book)
  8. Settings & Preferences
- **Strict Bans:** No eyebrow kickers above headings, no zero-offset colored halos, no `blur-2xl` panel glow blobs, no fake decorative SVG sparklines, no `4px` colored left accent bars on cards, no nested cards, no uniform KPI card grids, no emojis as icons, no decorative glassmorphism.
- **Typography:** `Barlow Condensed` (`600–800`) display, `Inter` (`400–600`) body (`14px` base, `65–75ch` measure), `JetBrains Mono` (React) / `DMMono` (Flutter) with mandatory `tabular-nums` / `FontFeature.tabularFigures()`.

---

## ADR-004: Strict Owner ≠ Manager Separation
- **Context:** GTEX is a club ownership and talent exchange platform, not a touchline football manager simulator. Conflating owner and manager copy confuses the product's value proposition.
- **Decision:**
  - Ownership workspaces (`ControlCenter`, `MyClubs`, Flutter `HomeScreen`, `OwnerConsole`) present capital, valuation, governance, managerial hiring/review, and club-level briefings.
  - Managerial surfaces (`Lineup`, `Squad`, `StaffMarket`) frame tactical setup as delegation/oversight rather than replacing the hired manager.
  - Flutter workspace switcher labels (`GtexWorkspaceKind.club`) and React shell navigation must reflect ownership authority first.

---

## ADR-005: Free Competition Entry Governance
- **Context:** Legacy competition screens and copy risked implying paid buy-ins, entry fees, or tier fees.
- **Decision:** Every GTEX competition (club and national-team) is strictly free to enter:
  - Zero buy-ins, entry fees, or division tier fees in any UI copy, CTA, or validation flow.
  - National teams charge only the squad rental fee; competition entry itself is free.
  - Club division placement is strictly merit-based (foundation division → promotion/relegation).
  - Prize pools are funded exclusively by GTEX and never calculated from entrant buy-ins.

---

## ADR-006: 1-of-1 Legend & Active Marquee Player Governance
- **Context:** Market trust depends on unambiguous scarcity between historical icons and active superstars.
- **Decision:**
  - Legends (`real_player_tier = 'legend'`, `total_shares = 1`, `released_shares = 1`) MUST display the `ICON · 1 OF 1` badge in Brand Gold (`#D4AF37`). Purchasing a legend never mints extra shares.
  - Active superstars (`real_player_tier = 'marquee'`, `legendary_profile_id = NULL`) MUST display `200 SHARES` (`total_shares = 200`, `released_shares = 200`) and never receive legend badges.
  - Retired duplicate legend records (`archived_duplicate`, `is_tradable = false`) are excluded from all UI search, market listings, and dossiers.
  - GSI rating display honors canonical calibration (only 4 players at `98`; Tier 2 Pantheon `96`; legend floor `80`).

---

## ADR-007: Honest Tooling Availability & Design-System Operations
To prevent false assumptions across sessions and agents, the exact tooling state for this mission is recorded transparently:
- **Impeccable CLI:** Active (requires manual `detect` invocation; backed by root `PRODUCT.md` and `DESIGN.md`).
- **UI/UX Pro Max:** Active (`search.py` available for design intelligence queries).
- **Local `shadcn/ui`:** Active (46 Radix UI primitives installed in `frontend/react-shell`).
- **Figma MCP:** Connected as `vidzimedialtd` (Starter/View seat — read/inspect capable; paid write features limited by seat).
- **Unavailable / Disk-Cache Only:** Mobbin, Refero, Magic Patterns, and Graphify are cached on disk only with **no connected MCP server or runnable CLI** in this session. Do not claim live queries against them.
