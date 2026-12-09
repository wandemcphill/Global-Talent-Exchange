# GTEX Visual Verification Report

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Updated:** 2026-12-09  
**Browser Tooling:** `cursor-ide-browser` + Chrome DevTools Protocol (`browser_cdp`)

## 1. `ClubTakeoverScene` (`/visual-review?scene=takeover`)
- **Initial Live Browser Check (Defect Found):**
  - First render showed an 8–10s blank `#060d17` frame during sequential 8 MB `cc0_football_stadium.glb` streaming.
  - Second render (`page-2026-12-09T13-43-48-286Z.png`) exposed 3 visual defects:
    1. Blown-out pure-white stadium exterior from overly hot floodlight intensities (`14`) and `toneMappingExposure = 1.18`.
    2. Camera Shot 1 was too low (`y = 34` outside the stadium cylinder), hiding the pitch and letting roof trusses cut across the north-stand fascia.
    3. Corner floodlight towers (`±78, ±54`) obstructed the interior fascia sightline.
- **Fixes Applied:**
  - Immediate first-frame architecture + concurrent `Promise.allSettled` GLB streaming.
  - Calibrated exposure (`0.78`), balanced night HDRI (`0.55`), softer floodlights (`3.6`), elevated stadium-bowl arrival camera (`[76, 86, 128]`), unobstructed fascia at `[0, 20, -45]`, and floodlight towers moved outside the stadium perimeter (`±98, ±76`).
  - Responsive portrait FOV (`58deg` below `0.85` aspect) added after inspecting the `390×844` mobile capture (`page-2026-12-09T13-46-38-898Z.png`).
- **Post-Fix Visual Verification:**
  - **Desktop `1440×900` (`page-2026-12-09T13-46-30-541Z.png`):** Verified live WebGL render — balanced night-match lighting, detailed tiered stadium seating bowl, metallic roof trusses, floodlight tower + soft volumetric cones, lush green pitch + glowing touchline LEDs, and crisp emerald/gold `"Harbour Athletic · OFFICIAL FOUNDING OWNERSHIP CHARTER"` fascia anchored on structural struts. **Status: Browser-Verified & Visually Accepted (Desktop).**
  - **Mobile `390×844` (`page-2026-12-09T14-01-12-533Z.png`):** Re-verified after adding responsive `58°` portrait FOV — entire `"Harbour Athletic · OFFICIAL FOUNDING OWNERSHIP CHARTER"` fascia, center-circle `"HA"` emblem, and both touchline LED boards frame cleanly inside the 390px viewport with zero right-edge clipping. **Status: Browser-Verified & Visually Accepted (Desktop + Mobile).**

## 2. `AcademyGroundScene` (`/visual-review?scene=academy` — Production Build)
- **Desktop `1440×900` (`page-2026-12-09T14-57-02-692Z.png`):** Verified live in compiled production build (`http://127.0.0.1:4175/visual-review?scene=academy`). Both `wonderkid_emergence` (left: Mixamo footballer, striped pitch, `elite_academy_complex.glb`, `"GTEX FC · ACADEMY PRODIGY"` fascia) and `academy_upgrade` (right: elevated youth complex, drill cones, agility poles, `cc0_training_corner.glb`, animated youth player) rendered cleanly with HTTP `200` on all 11 GLB/HDR requests. **Status: Browser-Verified & Visually Accepted (Production Build).**

## 3. `AdminRouteGuard` (`/admin/advertising` — Production Build)
- **Live Browser Verification:** Navigating unauthenticated to `http://127.0.0.1:4175/admin/advertising` displayed `"Verifying GTEX Admin Access..."` and redirected immediately to `/login`. **Status: Browser-Verified (Production Build).**

## 4. `CeremonyScene` (`world_gala`, `competition_final`, `trophy_podium`), `TunnelWalkoutScene` (`signing_walkout`), `StadiumCampusScene` (`facility_upgrade`) & `SponsorshipBowlScene` (`stadium_sponsor`)
- **Correction:** the first captures at 4.5 s were taken before the 11 MB stadium GLB finished streaming, so they showed placeholder geometry. Re-captures with a 14 s wait (`tmp/gtex_scene_recapture.mjs`) show the stadium loaded in all four scenes.
- **Ceremony (upgraded):** `trophy_plinth.glb` contains only a plinth, so the "trophy" was a brown block. A procedural gold championship cup (lathed profile, physical gold material, club-coloured band, twin handles, scale 1.45) now sits on the loaded plinth and rotates with it. Verified in a four-frame sequence (`seq_ceremony_*.png`). Stage and plinth are still simple geometry.
- **Walkout (upgraded):** the tunnel walls use a procedural board-formed concrete texture with panel joints, and the roof fittings are warm white instead of neon. Club colours remain on the side ribs. Verified at 1440 px (`v2_walkout_1440.png`).
- **Facility and Sponsorship:** rendered correctly after the longer wait. Not changed in this pass. Facility is dim, and the sponsorship bowl is clean but simple.
- **Status:** 18/18 scene unit tests pass. Production build compiles. The walkout and ceremony scenes are browser-verified, but the visual quality is still below the FM23 bar.

## 5. Redesigned 2D Executive Pages & `AppShell.tsx` 360px Overflow Fix
- **Browser Sweep:** All 13 redesigned 2D routes (`/app`, `/app/my-clubs`, `/app/market`, `/app/transfers`, `/app/finance`, `/app/coin-traders`, `/app/squad`, `/app/lineup`, `/app/staff`, `/app/academy`, `/app/competitions`, `/app/community`, `/club/harbour-athletic`) verified across `1440px`, `1366px`, `768px`, `390px`, and `360px`.
- **Defect Found & Fixed:** Initial `360px` sweep caught a `21–28px` horizontal overflow caused by the topbar wallet pill and `"Sign out"` button label in `AppShell.tsx`. Made the label and pill padding responsive (`hidden sm:inline`), rebuilt, and re-verified **0 horizontal overflows across all 13 routes at `360px`**.

## 5. `PlayerCard.tsx` & `ApexWidgets.tsx` (Pseudo-3D Elimination)
- **Status:** Implemented & Unit-Tested (8/8 Jest tests passing); all `preserve-3d` / `translateZ` / `rotateX` / `rotateY` transforms removed and replaced with 2D editorial elevation + pointer sheen. `ICON · 1 OF 1` legend badge preserved. Pending live `/app/market` screenshot verification.
