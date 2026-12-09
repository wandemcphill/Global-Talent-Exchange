# GTEX API Integration Matrix & Agent Ownership

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Canonical Production API:** `https://gtex-api-2gtu.onrender.com`  
**Updated:** 2026-12-09

## Domain API Integration Matrix

| Domain | Page(s) | Authoritative Endpoints | Governance / Risk Notes |
| --- | --- | --- | --- |
| **Onboarding** | `Onboarding.tsx`, `PaymentCallback.tsx` | `GET /owner/onboarding`, `POST /clubs`, `POST /owner/clubs/{id}/activate`, `POST /owner/deposits/init`, `GET /owner/deposits/verify/{ref}`, `POST /owner/clubs/{id}/sign`, `POST /owner/clubs/{id}/finish-onboarding` | Preserves dynamic `launch_grant` and `launch_grant_owner_limit`. |
| **Club Ownership** | `ControlCenter.tsx`, `MyClubs.tsx`, `ClubAuthorityPage.tsx` | `GET /owner/control-center`, `GET /owner/finance`, `GET /owner/clubs/{id}`, `POST /owner/clubs/{id}/facilities/{kind}/upgrade`, `PUT /owner/clubs/{id}/delegation`, `PATCH /clubs/{id}` | Owner != Manager; preserve delegation boundaries. |
| **Player Recruitment** | `Market.tsx`, `TransferHub.tsx` | `GET /v2/players`, `GET /owner/market/quote`, `POST /owner/clubs/{id}/sign`, `GET /v2/players/{id}/shares/market`, `GET/POST /transfer-hub/listings`, `/transfer-hub/offers/*`, `/transfer-market/*` | Preserve 1-of-1 legend invariants (`ICON · 1 OF 1`, `total_shares = 1`) and active marquee 200-share supply. |
| **Squad & Staff** | `Squad.tsx`, `Lineup.tsx`, `StaffMarket.tsx` | `POST /owner/clubs/{id}/squad/{pid}/sell\|loan\|release\|sheet`, `GET /owner/clubs/{id}/matchday-selection`, `POST /owner/clubs/{id}/lineup-preference`, `POST /owner/clubs/{id}/living-world/staff-market/offers` | No owner touchline coaching overrides. |
| **Academy & Regens** | `Academy.tsx`, `RegenWorld.tsx`, `RegenAwards.tsx` | `GET/POST /regens/request-son`, `POST /regens/creation-orders/{id}/pay-with-wallet`, `POST /owner/clubs/{id}/academy/intake`, `GET /regen-universe/*` | Preserve portrait mappings and regen lifecycle. |
| **Competitions & Matchday** | `Competitions.tsx`, `CompetitionDetail.tsx`, `MatchCenter.tsx` | `GET/POST /owner/competitions`, `POST /owner/competitions/{id}/enter`, `POST /owner/competitions/{id}/play-next`, `GET /match-viewer/{id}` | Every competition is free to enter; prize coin funded by GTEX; match outcomes authoritative in backend. |
| **Coin Economy & Finance** | `Finance.tsx`, `CoinTraders.tsx`, `Referrals.tsx` | `GET /owner/finance`, `POST /owner/withdrawals`, `POST /owner/fan-coin/buy`, `GET/POST /coin-traders/orders`, `GET /v2/trader/security` | Never alter conversion rates, spreads, commissions, KYC, or settlement authority. |
| **Supporters & Commercial** | `Community.tsx`, `Showroom.tsx`, `PublicClubProfile.tsx`, `CommercialPublicPortal.tsx` | `/community/*`, `/social/follows`, `GET /owner/clubs/{id}/showroom`, `POST /owner/clubs/{id}/living-world/cinema-showroom/claim-yield`, `GET /clubs/{slug}/public-profile` | Risk: `PublicClubProfile` fallback to `/owner/public/showroom/{slug}` drops stadium/facility levels. |

## Active Workstream Ownership
- **Coordinator (Grok):** Integration (`productSceneLoaders.ts`, `GtexSceneRegistry.ts`, `AppShell.tsx`), Git commits, PR governance, browser verification, living docs.
- **Workstream A (Audit Lead):** Read-only architecture, route, 3D scene & API contract audits.
- **Workstream B (2D/Card Specialist):** `PlayerCard.tsx`, `ApexWidgets.tsx`, domain page overhauls (strict per-domain file locks).
- **Workstream C (3D/WebGL Specialist):** Dedicated scene modules under `frontend/react-shell/src/lib/3d/scenes/` (`ClubTakeoverScene.tsx`, `TunnelWalkoutScene.tsx`, next: `CeremonyScene.tsx` & `AcademyGroundScene.tsx`).
