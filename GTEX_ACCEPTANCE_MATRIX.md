# GTEX Acceptance Matrix

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Updated:** 2026-12-09

| Domain / Workstream | Implemented | Unit / Integration Tested | TypeScript / Prod Build | Browser / CDP Verified | Visually Accepted | Notes / Remaining |
| --- | --- | --- | --- | --- | --- | --- |
| **Tooling & Architecture Audit** | Yes | Yes | N/A | Yes (`cursor-ide-browser` + Figma MCP) | N/A | `GTEX_TOOLING_READINESS_REPORT.md` published |
| **Dedicated `ClubTakeoverScene` (`club_takeover`)** | Yes | Yes (25/25 3D suite) | Yes | Yes (CDP + 1440px & 390px) | **Yes (1440px + 390px)** | Fixed blown-out lighting, camera framing, mobile portrait FOV |
| **Onboarding Charter Overlay (`Onboarding.tsx`)** | Yes | Yes (7/7 Onboarding suite) | Yes | Partial (scene verified) | Pending full flow capture | Preserves `/owner/clubs/{id}/activate` & dynamic grant |
| **Dedicated `AcademyGroundScene`** (`academy_*`, `wonderkid_emergence`, `build_a_son`) | Yes | Yes (5/5 suite) | Yes | **Yes (Prod build + CDP)** | **Yes (1440px prod screenshot)** | All 11 GLB/HDR requests HTTP `200` |
| **Dedicated `TunnelWalkoutScene`, `CeremonyScene`, `StadiumCampusScene`, `SponsorshipBowlScene`** | Yes | Yes (18/18 suites) | Yes | Pending live capture | Pending live capture | 100% of `PRODUCT_SCENE_LOADERS` migrated off generic `PresentationStage` |
| **Pseudo-3D Elimination (`PlayerCard`, `ApexWidgets`)** | Yes | Yes (8/8 suite) | Yes | Pending `/app/market` capture | Pending | `ICON · 1 OF 1` legend badge preserved |
| **Security: `AdminRouteGuard` (`/admin/advertising/*`)** | Yes | Yes (12/12 suite) | Yes | **Yes (Prod build redirect)** | N/A | Unauthenticated `/admin/advertising` -> `/login` verified live |
| **2D Overhaul: Club Ownership (`ControlCenter`, `MyClubs`)** | Yes | Yes (8/8 suites) | Yes | Pending auth capture | Pending | Owner ≠ Manager boundaries preserved |
| **2D Overhaul: Recruitment (`Market`, `TransferHub`)** | Yes | Yes (15/15 suite) | Yes | Pending auth capture | Pending | Legend 1-of-1 & 200-share invariants preserved |
| **2D Overhaul: Coin Economy (`Finance`, `CoinTraders`)** | Yes | Yes (5/5 suite) | Yes | Pending auth capture | Pending | Zero changes to rates, spreads, KYC, or settlement |
| **Protected Matchday Stack (`MatchCenter`, `MatchPitchLiveScene`, `CinematicGiftingEngine`)** | Preserved | Untouched / Protected | Yes | N/A | N/A | Backend authority & match engine strictly preserved |
| **2D Overhaul: Squad, Lineup & Staff (`Squad`, `Lineup`, `StaffMarket`)** | Yes | Yes (6/6 suite) | Yes | Pending auth capture | Pending | Owner ≠ Manager boundaries preserved |
| **2D Overhaul: Academy & Competitions (`Academy`, `Competitions`, `CompetitionDetail`)** | Yes | Yes (22/22 suites) | Yes | Pending auth capture | Pending | Free competition entry & GTEX-funded prize pools strictly preserved |
| **2D Overhaul: Supporter & Public Showcase (`Community`, `PublicClubProfile`)** | Yes | Yes (10/10 suite) | Yes | Pending auth capture | Pending | Added honest legacy showroom fallback notice |
