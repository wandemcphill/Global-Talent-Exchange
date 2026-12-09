# GTEX Master Task Register

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Updated:** 2026-12-09

| ID | Task | Domain | Files Owned | Status | Verification |
| --- | --- | --- | --- | --- | --- |
| **T-001** | Tooling bootstrap & readiness verification | Tooling | `GTEX_TOOLING_READINESS_REPORT.md` | **Done** | CLI + Figma MCP `whoami` + `cursor-ide-browser` tested |
| **T-002** | Full repository, route, 3D scene & API audit | Architecture | `GTEX_MASTER_ROADMAP.md`, `GTEX_SCREEN_INVENTORY.md`, `GTEX_3D_SCENE_INVENTORY.md`, `GTEX_API_INTEGRATION_MATRIX.md` | **Done** | 30+ routes, 24 scenes, 16 domains mapped |
| **T-003** | Dedicated `ClubTakeoverScene` 3D implementation & visual calibration | 3D / WebGL | `ClubTakeoverScene.tsx`, `productSceneLoaders.ts`, `GtexSceneRegistry.ts` | **Browser-Verified (Desktop)** | 25/25 3D tests pass + 1440×900 desktop screenshot visually accepted + responsive mobile FOV added |
| **T-004** | Executive Ownership Overlay in `Onboarding.tsx` `IdentityStep` | 2D / React | `Onboarding.tsx` | **Unit-Tested** | 7/7 Onboarding tests pass; preserves `/owner/clubs/{id}/activate` + dynamic grant |
| **T-005** | Live Browser & CDP Verification of `ClubTakeoverScene` | QA / Visual | `GTEX_VISUAL_VERIFICATION_REPORT.md` | **Done (Desktop & Mobile)** | Verified 1440×900 desktop & 390×844 mobile portrait FOV screenshots |
| **T-006** | Eliminate remaining `preserve-3d` / `translateZ` pseudo-3D | 2D / Cards | `PlayerCard.tsx`, `ApexWidgets.tsx` | **Unit-Tested** | 8/8 tests pass; `ICON · 1 OF 1` badge preserved |
| **T-007** | Dedicated `TunnelWalkoutScene` (`signing_walkout`) + registry cleanup | 3D / WebGL | `TunnelWalkoutScene.tsx`, `TunnelWalkoutScene.test.tsx`, `productSceneLoaders.ts`, `GtexSceneRegistry.ts` | **Unit-Tested** | 4/4 tests pass; duplicate GLB entry removed; browser check queued |
| **T-008** | Dedicated 3D scenes: `CeremonyScene`, `AcademyGroundScene`, `StadiumCampusScene`, `SponsorshipBowlScene` (100% of `PRODUCT_SCENE_LOADERS` migrated off generic `PresentationStage`) | 3D / WebGL | `CeremonyScene.tsx`, `AcademyGroundScene.tsx`, `StadiumCampusScene.tsx`, `SponsorshipBowlScene.tsx`, `productSceneLoaders.ts` | **Done (Unit-Tested + CDP Verified)** | 19/19 new scene tests + `tsc --noEmit` 0 errors; live `/visual-review?scene=academy` CDP verified |
| **T-009** | Systematic 2D overhaul: Club Ownership (`ControlCenter.tsx`, `MyClubs.tsx`) | 2D / React | `ControlCenter.tsx`, `ControlCenter.test.tsx`, `MyClubs.tsx` | **ControlCenter Done; MyClubs Next** | `ControlCenter.tsx` redesigned (`tsc` 0 errors, 4/4 tests pass); `MyClubs.tsx` next |
| **T-010** | Systematic 2D overhaul: Player Recruitment (`Market.tsx`, `TransferHub.tsx`) | 2D / React | `Market.tsx`, `TransferHub.tsx` | **Queued** | Preserve 1-of-1 legend & 200-share active invariants |
| **T-011** | Systematic 2D overhaul: Coin Economy & Finance (`CoinTraders.tsx`, `Finance.tsx`) | 2D / React | `CoinTraders.tsx`, `Finance.tsx` | **Queued** | Preserve rates, spreads, KYC & settlement authority |
| **T-012** | Guard `/admin/advertising/*` & `/app/admin/advertising/*` routes + audit `AdvertiserAds.tsx` | Security / Cleanup | `App.tsx`, `App.adminGuard.test.tsx` | **Done** | 12/12 guard/shell tests pass; `AdvertiserAds.tsx` confirmed unreferenced in prod |
