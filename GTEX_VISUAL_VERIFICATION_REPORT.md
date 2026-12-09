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
  - **Mobile `390×844` (`page-2026-12-09T13-46-38-898Z.png`):** Responsive FOV fix applied; ready for post-FOV mobile screenshot re-check.

## 2. `TunnelWalkoutScene` (`signing_walkout`)
- **Status:** Implemented & Unit-Tested (4/4 Jest tests passing); wired into `PRODUCT_SCENE_LOADERS.signing_walkout`. Pending live browser screenshot verification.

## 3. `PlayerCard.tsx` & `ApexWidgets.tsx` (Pseudo-3D Elimination)
- **Status:** Implemented & Unit-Tested (8/8 Jest tests passing); all `preserve-3d` / `translateZ` / `rotateX` / `rotateY` transforms removed and replaced with 2D editorial elevation + pointer sheen. `ICON · 1 OF 1` legend badge preserved. Pending live `/app/market` screenshot verification.
