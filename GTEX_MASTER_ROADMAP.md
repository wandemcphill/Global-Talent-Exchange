# GTEX Master Roadmap

**Canonical Branch:** `main`  
**Active Overhaul Branch:** `gtex/autonomous-product-experience-overhaul`  
**Production Reference:** `https://www.playgtex.app/` (API: `https://gtex-api-2gtu.onrender.com`)

## Programme Phases

### Phase 0 — Tooling Bootstrap & Architecture Audit (Completed)
- Verified active Cursor/Grok tooling, Figma MCP, `cursor-ide-browser` (with CDP), and local CLI runtimes.
- Audited `frontend/react-shell` routes, 3D scene registry (`GtexSceneRegistry.ts`), `productSceneLoaders.ts`, and 59 existing `.glb` assets in `public/`.
- Confirmed `Cinema3DStage` is already removed; `GtexSceneViewport` + `useGtexWebGLHost` is the canonical 3D host.
- Confirmed Matchday broadcast stack (`MatchPitchLiveScene`, `StadiumArenaEnvironment`, `HumanoidFootballerRig`, `CameraDirector`, `BroadcastOverlayHUD`, `useMatchSpectatorStream`) is isolated and protected.

### Phase 1 — Initial 3D Quality Pilot: Dedicated `ClubTakeoverScene` (In Progress)
- Replace generic `PresentationStage` `"takeover"` wrapper (which floated a 90m×24m billboard at `y=72` over a static camera) with a dedicated `frontend/react-shell/src/lib/3d/scenes/ClubTakeoverScene.tsx`.
- Compose real architectural GLB assets (`cc0_football_stadium.glb`, `club_hq.glb`, `floodlight_tower.glb`) with integrated stadium fascia signage, perimeter LED boards, center-circle club crest projection, floodlight atmosphere, and multi-shot cinematic camera choreography.
- Upgrade `Onboarding.tsx` `IdentityStep` executive overlay while preserving 100% of `/owner/clubs/{id}/activate`, dynamic `launch_grant`, and `launch_grant_owner_limit` logic.
- Verify with unit tests, production build, and live browser WebGL screenshot + CDP console/network audit.

### Phase 2 — Remaining 3D Scene Upgrades & Pseudo-3D Cleanup
- Audit and eliminate remaining `preserve-3d` / `translateZ` usages in `ApexWidgets.tsx` and `PlayerCard.tsx` where they degrade UX.
- Upgrade dedicated scenes for Campus (`StadiumCampusScene`), Signing Walkout (`TunnelWalkoutScene`), Academy (`AcademyGroundScene`), Ceremony/Gala (`CeremonyScene`), and Sponsorship (`SponsorshipBowlScene`).

### Phase 3 — Systematic 2D Product Experience Overhaul
- Redesign key domains screen by screen using Impeccable + UI/UX Pro Max standards:
  1. Club Ownership & Control Center (`ControlCenter.tsx`, `MyClubs.tsx`, `Onboarding.tsx`)
  2. Player Recruitment & Transfers (`Market.tsx`, `TransferHub.tsx`, `PlayerDrawer.tsx`)
  3. Squad & Staff (`Squad.tsx`, `Lineup.tsx`, `StaffMarket.tsx`)
  4. Youth & Regens (`Academy.tsx`, `RegenWorld.tsx`, `RegenAwards.tsx`)
  5. Competitions (`Competitions.tsx`, `CompetitionDetail.tsx`)
  6. Coin Economy & Finance (`CoinTraders.tsx`, `Finance.tsx`, `Referrals.tsx`)
  7. Supporter & Commercial (`Community.tsx`, `PublicClubProfile.tsx`, `Showroom.tsx`, `Jackpot.tsx`)

### Phase 4 — Continuous Browser Verification, Responsive Audit & PR Readiness
- Test desktop (1440px), laptop (1366px), tablet (768px), mobile (390px), and small mobile (360px).
- Capture visual evidence and zero-error CDP console/network logs.
- Prepare reviewable pull request into `main`.
