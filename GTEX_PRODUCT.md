# GTEX Product Specification & Domain Governance

**Product:** Global Talent Exchange (GTEX)  
**Canonical Production API:** `https://gtex-api-2gtu.onrender.com`  
**Clients:** React Web (`frontend/react-shell`), Flutter Web/Mobile (`frontend/lib`), Unity Windows 64 (`Gtex_Test_Migration`)  
**Updated:** 2026-12-09

---

## 1. Executive Summary
Global Talent Exchange (GTEX) is an institutional football club ownership, player-share exchange, and live matchday simulation platform. Players build football dynasties as **Club Owners**, allocate capital across active marquee players and 1-of-1 historical legends, compete in free-entry football pyramids with GTEX-funded prize pools, and watch matches unfold through an FM23-class broadcast experience.

---

## 2. Domain Architecture & Personas

### Account Lanes (Server-Derived Capabilities)
Capabilities are strictly derived from server session and ownership state—never invented on the client:
1. **Consumer / Club Owner (`user`):** Can explore, own one or more clubs, trade player shares, enter free competitions, rent national teams, and manage club finances.
2. **Coin Trader (`coin_trader`):** Dedicated P2P liquidity provider operating on the Trader Exchange (`CoinTraders` / `TraderDashboard`).
3. **Creator (`creator`):** Dedicated creator studio, supporter competitions, and creator share markets.
4. **Commercial Advertiser (`advertiser`):** Isolated portal for brand and music placements (`/advertise`, `/advertiser/*`).
5. **Platform Admin (`admin` / `super_admin`):** Trust operations, launch control, referral oversight, and commercial ad administration.

### Strict Owner ≠ Manager Rule
- A Club Owner governs **capital, strategy, recruitment budgets, facility expansion, and managerial appointments**.
- A hired Manager executes **tactics, training, and touchline matchday operations** within the owner's mandate.
- UI copy, navigation labels, and workflows must never conflate the owner's boardroom role with the manager's touchline role (e.g., `ControlCenter` and Flutter `HomeScreen` are Club Ownership HQs, while `Lineup` and `StaffMarket` are managerial delegation/oversight surfaces).

---

## 3. Economy & Market Governance (Strict Invariants)

### Unified Dual-Currency Model
- **GTEX Coin (`GTX`):** Withdrawable institutional capital currency (Operational Emerald `#22C58B`). Used for club treasury, player transfers, club acquisitions, and P2P liquidity settlement.
- **Fan Coin (`FAN`):** Non-withdrawable engagement and club-economy currency (Champagne Gold `#E8C766`). Used for wages, supporter gifts, fan wars, and matchday rewards.
- **Fiat (`NGN` / `₦`):** Reference valuation and local deposit/withdrawal rail (Navy-Slate `#9BAAC2`).
- **Display Rule:** `GTC` and `FNC` are deprecated and must never render in any React or Flutter UI component.

### Legends & Active Marquee Player Governance
1. **1-of-1 Legends:** Every legend (`real_player_tier = 'legend'`) is tradable (`is_tradable = true`) with `total_shares = 1` and `released_shares = 1`, displaying the `ICON · 1 OF 1` badge. Buying a legend transfers ownership of the sole share; no new shares may ever be minted.
2. **Duplicate Legend Elimination:** Retired duplicate IDs (`106bbc0a-a8b3-408e-b856-a4dad15799fd`, `55f70b9b-dae9-4a55-8721-ccf9bdaa0154`, `0704b985-6e51-49fc-bf74-45820da69183`, `862d907b-917a-4508-a19d-da3481ae778d`) have `real_player_tier = 'archived_duplicate'` and `is_tradable = false`, and are permanently excluded from all markets, search results, and read models.
3. **Active Marquee Players:** Active superstars (e.g., Harry Kane, Kylian Mbappé, Jude Bellingham, Vinícius Júnior, Rodri, Thibaut Courtois) are **not** legends. They hold `real_player_tier = 'marquee'`, `legendary_profile_id = NULL`, and `200 SHARES` (`total_shares = 200`, `released_shares = 200`).
4. **GSI Ratings Calibration:**
   - **98 (4 players only):** Pelé, Diego Maradona, Cristiano Ronaldo, Lionel Messi.
   - **Peak Age Lock:** Lionel Messi and Cristiano Ronaldo remain age `20`.
   - **96 (Tier 2 Pantheon):** Ronaldo Nazário (R9), Zinedine Zidane, Ronaldinho, Marco van Basten, Alfredo Di Stéfano, Paolo Maldini.
   - **90–95:** Ballon d'Or winners and top podium finishers.
   - **Floor:** No legend may be rated below `80` (exact floor `80`).

### Free Competition Entry (Strict)
- **Zero Entry Fees:** Every GTEX competition (club and national team) is free to enter. No buy-ins, entry fees, or league tier fees may ever be displayed or charged.
- **National Team Rental:** Users pay only the squad rental fee; competition entry itself is free.
- **Merit-Based Pyramid:** New clubs begin in the foundation division and move exclusively through promotion and relegation.
- **GTEX-Funded Prizes:** All prize coin is funded directly by GTEX, never calculated as `buy-in × entrants`.

---

## 4. World & Matchday Architecture
- **Synchronized World Clock:** All authenticated shells surface the live GTEX World Clock (`GtexWorldClockHeaderPill` on Flutter, top bar telemetry on React) driving autonomous fixtures, transfer windows, and season transitions.
- **15-Minute Event-Driven Matchday:** Authoritative backend simulation rendered via FM23-class 3D (`GTEX_OriginalVisualRuntime` + `VisualBridge` on Unity Windows; calibrated WebGL + 2D tactical fallback on React; protected viewer on Flutter).
- **Living Football World:** Regens, Youth Academy, Build-a-Son bloodlines, Dynasty/Era tracking, Trophy Cabinets, Federations, and Newsroom narratives persist across seasons.

---

## 5. Multi-Client Parity Principles
React (`frontend/react-shell`) and Flutter (`frontend/lib`) are peer product clients serving the same canonical API (`https://gtex-api-2gtu.onrender.com`):
- **Shared Visual Language:** Identical Dark Navy & Gold color tokens, currency semantics (`GTX` Emerald / `FAN` Gold), typography discipline, and craft-floor bans.
- **Shared Domain Invariants:** Identical `ICON · 1 OF 1` vs `200 SHARES` treatment, free competition entry copy, and Owner ≠ Manager separation.
- **Native Ergonomics:** React optimizes for dense desktop/responsive web workflows with WebGL 3D scenes; Flutter optimizes for cross-platform mobile/web navigation with adaptive bottom-bar/rail ergonomics.
