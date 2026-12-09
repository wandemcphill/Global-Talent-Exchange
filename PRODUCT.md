# PRODUCT — Global Talent Exchange (GTEX)

**Platform:** Executive Institutional Football Gaming, Club Ownership & Talent Exchange  
**Surfaces:** React Web (`frontend/react-shell`), Flutter Web/Mobile (`frontend/lib`), Unity Windows 3D Matchday Runtime (`Gtex_Test_Migration`), FastAPI Backend (`https://gtex-api-2gtu.onrender.com`)  
**Branch:** `gtex/autonomous-product-experience-overhaul`

---

## 1. Product Purpose & Positioning
GTEX is an institutional-grade football club ownership, player-share exchange, and live matchday platform. Users operate as **Club Owners**, **Talent Scouts / Investors**, **P2P Coin Traders**, **Creators**, or **Supporters** inside a persistent, autonomous football world governed by a synchronized GTEX World Clock.

GTEX is **not** a generic SaaS card-grid dashboard, and it is **not** a traditional football manager pitch simulator where the user micro-manages touchline tactics on every screen. It is an executive football ownership and capital-allocation platform paired with FM23-class broadcast matchday immersion.

---

## 2. Core User Roles & Workspace Separation
- **Club Owner (`user` with owned club):** Controls ownership charter, treasury capital, transfers, manager hiring/firing, campus upgrades, and governance decisions. **Owner ≠ Manager:** owners appoint and evaluate managers rather than substituting for the touchline coach.
- **Investor / Player Market Participant:** Scouts active marquee players (`200 SHARES`), 1-of-1 historical legends (`ICON · 1 OF 1`), regens, and club sale listings.
- **P2P Coin Trader (`coin_trader`):** Dedicated liquidity desk account providing buy/sell order-book settlement between fiat (`NGN`) and platform coins.
- **Creator (`creator`):** Dedicated creator studio, supporter competitions, and media placements.
- **Commercial Advertiser (`advertiser`):** Isolated commercial portal (`/advertise`, `/advertiser/*`) for brand and music campaign placements.
- **Platform Admin (`admin` / `super_admin`):** Trust operations, launch control, referral governance, and commercial ad administration.

---

## 3. Non-Negotiable Domain & Economic Invariants

### Dual-Currency Economy (Unified Across React & Flutter)
| Currency | Ticker | Semantic Role | Withdrawable | Canonical Color |
| --- | --- | --- | --- | --- |
| **GTEX Coin** | `GTX` | Treasury, transfers, club capital, liquidity settlement | Yes | Operational Emerald `#22C58B` |
| **Fan Coin** | `FAN` | Wages, supporter gifts, club economy, matchday rewards | No | Champagne Gold `#E8C766` |
| **Fiat Reference** | `NGN` / `₦` | Local settlement and valuation reference | Fiat rails | Navy-Slate `#9BAAC2` |

*Legacy tickers `GTC` and `FNC` are retired from all UI display and kept only for backward-compatible API/storage parsing.*

### Football Legends & Market Governance
1. **1-of-1 Legend Assets:** Every legend has `real_player_tier = 'legend'`, `is_tradable = true`, `total_shares = 1`, `released_shares = 1`, and displays `ICON · 1 OF 1`. Purchasing a legend never mints additional shares.
2. **Zero Duplicate Legends:** Retired duplicates (`archived_duplicate`, `is_tradable = false`) are excluded from all markets, search queries, and UI read models.
3. **Active Superstars ≠ Legends:** Active players maintain `real_player_tier = 'marquee'`, `legendary_profile_id = NULL`, and `200 SHARES` (`total_shares = 200`, `released_shares = 200`).
4. **GSI Ratings Calibration:** Only 4 players in history are rated `98` (Pelé, Diego Maradona, Cristiano Ronaldo, Lionel Messi); Messi and Cristiano Ronaldo remain peak age `20`; Tier 2 Pantheon is `96`; legend minimum floor is `80` on the dot.

### Free Competition Entry (Strict)
- **Every GTEX competition is free to enter** (club and national-team). Zero buy-ins, entry fees, or league tier fees.
- **National Teams:** Users only pay the squad rental cost; competition entry itself is free.
- **Club Pyramid:** New clubs enter at the foundation division and advance strictly by promotion and relegation. Money never buys division placement.
- **Prize Pools:** Funded exclusively by GTEX, never derived from entrant buy-ins.

---

## 4. Primary User Journeys & 8 Workspace Archetypes
1. **Club HQ / Ownership Ledger** — Club identity, valuation/treasury strip, owner briefing, 3D club operations, capital actions.
2. **Transfer Exchange** — Dense scouting, filtering, share order books, and transfer negotiations.
3. **Live Matchday Broadcast** — Protected FM23-class broadcast HUD and authoritative 3D/2D match engine.
4. **Player Dossier** — High-authority scouting profile contrasting `ICON · 1 OF 1` legends vs `200 SHARES` active marquee players.
5. **Wallet & Treasury** — Private banking ledger, GTX/FAN separation, settlement desk, KYC/withdrawal controls.
6. **Competitions** — Free-entry football pyramid ladder, cup brackets, and GTEX-funded prize schedules.
7. **Trader Exchange** — P2P liquidity order book, transparent spreads, escrow and settlement telemetry.
8. **Settings & Preferences** — Appearance studio, kit/crest identity studio, and account controls.

---

## 5. Quality Bar & Protected Surfaces
- **Matchday 3D Bar:** FM23-class broadcast authority (`GTEX_OriginalVisualRuntime` + `VisualBridge` on Unity Windows; calibrated WebGL `GtexSceneViewport` on React). Never ship flat 2.5D/canvas placeholders as the product match visual.
- **Canonical Production API:** `https://gtex-api-2gtu.onrender.com` (never `https://gtex-api.onrender.com`).
- **Accessibility & Craft:** WCAG AA contrast on dark navy surfaces, mandatory `tabular-nums` on every financial and match figure, responsive mobile framing (`360px–390px` portrait safety), zero decorative clutter.
