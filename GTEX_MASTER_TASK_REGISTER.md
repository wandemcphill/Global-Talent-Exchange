# GTEX Master Task Register

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Updated:** 2026-12-09

| ID | Task | Domain | Files Owned | Status | Verification |
| --- | --- | --- | --- | --- | --- |
| **T-001** | Tooling bootstrap & readiness verification | Tooling | `GTEX_TOOLING_READINESS_REPORT.md` | **Done** | CLI + MCP `whoami` + `browser_tabs` tested |
| **T-002** | Repository & 3D architecture audit | Architecture | `GTEX_MASTER_ROADMAP.md`, `GTEX_MASTER_TASK_REGISTER.md` | **Done** | Inspected `App.tsx`, `GtexSceneRegistry.ts`, `sceneKit.ts`, 59 GLBs |
| **T-003** | Dedicated `ClubTakeoverScene` 3D implementation | 3D / WebGL | `frontend/react-shell/src/lib/3d/scenes/ClubTakeoverScene.tsx`, `productSceneLoaders.ts`, `GtexSceneRegistry.ts` | **Implemented & Unit-Tested** | 25/25 3D unit tests pass; browser visual check next |
| **T-004** | Executive Ownership Overlay in `Onboarding.tsx` `IdentityStep` | 2D / React | `frontend/react-shell/src/pages/Onboarding.tsx` | **Implemented & Unit-Tested** | 7/7 Onboarding tests pass; preserves `/owner/clubs/{id}/activate` + dynamic grant |
| **T-005** | Browser & CDP verification of `ClubTakeoverScene` | QA / Visual | `VisualReviewPage.tsx` / `/onboarding` | **In Progress** | Screenshot + zero console/network errors |
| **T-006** | Audit & clean remaining `preserve-3d`/`translateZ` | 2D / 3D | `ApexWidgets.tsx`, `PlayerCard.tsx` | **Queued** | Unit tests + visual check |
| **T-007** | Systematic 2D overhaul: Control Center & Club Ownership | 2D / React | `ControlCenter.tsx`, `MyClubs.tsx` | **Queued** | Responsive + browser verification |
| **T-008** | Systematic 2D overhaul: Player Recruitment & Market | 2D / React | `Market.tsx`, `TransferHub.tsx`, `PlayerDrawer.tsx` | **Queued** | Responsive + browser verification |
| **T-009** | Systematic 2D overhaul: Coin Economy & Finance | 2D / React | `CoinTraders.tsx`, `Finance.tsx` | **Queued** | Economic invariants preserved + browser verification |
