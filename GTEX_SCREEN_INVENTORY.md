# GTEX Screen Inventory

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Source of Truth:** `frontend/react-shell/src/App.tsx`  
**Updated:** 2026-12-09

## Public, Auth, Commercial & Top-Level Routes

| Route | Page File | Domain | Status / Notes |
| --- | --- | --- | --- |
| `/` | `Landing.tsx` | Marketing / Entry | Public landing wrapped in `GtexAdvertisingProvider` |
| `/nigeria` | `NigeriaPlay.tsx` | Regional Landing | Nigeria onboarding overview |
| `/login`, `/signup` | `AuthPage.tsx` | Authentication | Consumer/creator/trader auth |
| `/onboarding` | `Onboarding.tsx` | Onboarding | **Upgraded:** Executive Ownership Charter + dedicated `ClubTakeoverScene` in `IdentityStep` |
| `/payment/callback` | `PaymentCallback.tsx` | Payments | Payment provider callback verification |
| `/club/:clubSlug`, `/clubs/:clubSlug` | `PublicClubProfile.tsx` | Public Club Profile | Public club dossier & challenge dispatch |
| `/visual-review`, `/gift-capture` | `VisualReviewPage.tsx`, `GiftCapturePage.tsx` | QA / Capture | Internal 3D/UI visual review & gift capture harnesses |
| `/advertise/*` | `CommercialPublicPortal.tsx` | Commercial Network | Brand & music placements, pricing |
| `/advertiser/*` | `AdvertiserAuthPage.tsx`, `AdvertiserWorkspacePortal.tsx` | Advertiser Workspace | Guarded (`AdvertiserRouteGuard`) campaign workspace |
| `/admin/advertising/*` | `AdminAdvertising.tsx` | Commercial Admin | Needs explicit route guard wrapper in `App.tsx` |

## Authenticated `/app/*` Routes (`AppShell`)

| Route | Page File | Domain | Redesign Priority |
| --- | --- | --- | --- |
| `/app` | `ControlCenter.tsx` | Club Ownership HQ | **P1 — Next** |
| `/app/clubs` | `MyClubs.tsx` | Multi-Club Ownership | **P1 — Next** |
| `/app/governance`, `/app/authority` | `ClubAuthorityPage.tsx` | Club Governance | P2 |
| `/app/showroom` | `Showroom.tsx` | Prestige Showroom | P2 |
| `/app/campus` | `ClubCampus.tsx` | 3D Campus Builder | P2 |
| `/app/story`, `/app/trophies`, `/app/dynasty` | `ClubStory.tsx` | Club Story / Dynasty | P3 |
| `/app/newsroom` | `Newsroom.tsx` | Media / Newsroom | P3 |
| `/app/market` | `Market.tsx` | Player / Share / Club Market | **P1** (`PlayerCard` pseudo-3D cleaned) |
| `/app/transfer-hub` | `TransferHub.tsx` | Transfers & Negotiations | **P1** |
| `/app/regen-world`, `/app/awards` | `RegenWorld.tsx`, `RegenAwards.tsx` | Regens & Awards | P2 |
| `/app/competitions`, `/app/competitions/:id` | `Competitions.tsx`, `CompetitionDetail.tsx` | Competitions | P2 |
| `/app/match/:id` | `MatchCenter.tsx` | Live Matchday Broadcast | **Protected** (authoritative engine + 3D/2D broadcast) |
| `/app/squad`, `/app/lineup`, `/app/staff-market` | `Squad.tsx`, `Lineup.tsx`, `StaffMarket.tsx` | Squad, Lineup & Staff | P2 |
| `/app/academy`, `/app/build-a-son` | `Academy.tsx` | Youth Academy & Regens | P2 |
| `/app/national` | `NationalTeam.tsx` | National Team | P2 |
| `/app/finance`, `/app/coin-traders`, `/app/referrals` | `Finance.tsx`, `CoinTraders.tsx`, `Referrals.tsx` | Coin Economy & Finance | **P1** (financial invariants strict) |
| `/app/jackpot`, `/app/creator-access`, `/app/inbox`, `/app/community` | `Jackpot.tsx`, `CreatorAccess.tsx`, `Inbox.tsx`, `Community.tsx` | Supporter & Social | P2 |
| `/app/admin`, `/app/admin/referrals`, `/app/admin/advertising` | `Admin.tsx`, `ReferralAdmin.tsx`, `AdminAdvertising.tsx` | Platform Admin | P3 |
| `/app/club/studio`, `/app/settings/appearance` | `ClubIdentityStudio.tsx`, `AppearanceStudio.tsx` | Identity & Appearance | P3 |

**Orphaned Legacy Page:** `AdvertiserAds.tsx` (unmounted, superseded by `AdvertiserWorkspacePortal.tsx`).
