# GTEX Design System & 2D/3D Product Standards

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Design Authorities:** Impeccable + UI/UX Pro Max + shadcn/ui (Radix primitives + Tailwind CSS 3.4)  
**Updated:** 2026-12-09

## 1. Visual Identity & Surface Palette
- **Primary Canvas:** Deep Executive Navy `#050c15` / `#07111c`
- **Structural Dividers:** Crisp `1px` hairline borders (`#162638` / `#1d3345` / `white/10`)
- **Brand Gold Accent:** `#d4a24c` (founding charter, prestige, honours, Fan Coin highlights)
- **Operational Emerald:** `#00E676` / `#34d399` (GTEX Coin treasury, live readiness, active grants)
- **Rules:** No decorative gradients, no unnecessary glassmorphism, no excessive rounded cards, no generic KPI card grids. Every layout is derived from the user's real domain workflow.

## 2. Typography & Numeric Discipline
- **Tabular Financial & Match Figures:** Mandatory `tabular-nums` (`gx-mono`) on all GTX, FAN, Naira, valuation, OVR, and match-clock readouts.
- **Hierarchy:** Domain-specific executive headers with clear eyebrow labels (`STEP 1 · OWNERSHIP CHARTER`, `EXECUTIVE LEDGER`, etc.), avoiding oversized empty headers.

## 3. Domain-Specific Workspace Archetypes
- **Club Ownership (`ControlCenter`, `MyClubs`, `Onboarding`):** Executive ownership command environment (identity + treasury/valuation ledger strip → daily briefing & 3D operations → capital/governance actions). Strict owner ≠ manager separation.
- **Player Recruitment (`Market`, `TransferHub`, `PlayerDrawer`):** Dense scouting & comparison workspace with crisp 2D editorial hover elevation (`PlayerCard` without pseudo-3D CSS tilt) and mandatory `ICON · 1 OF 1` legend badges.
- **Coin Economy (`CoinTraders`, `Finance`):** Transaction-focused financial order book, transparent rates, escrow & settlement telemetry.
- **Matchday (`MatchCenter`):** Protected sports-broadcast HUD & authoritative WebGL/2D match engine.

## 4. Canonical 3D / WebGL Engineering Standards
- **Single Lifecycle Host:** `GtexSceneViewport` + `GtexSceneRegistry` + `PRODUCT_SCENE_LOADERS` + `useGtexWebGLHost`.
- **Instant First Frame:** Every dedicated scene mounts architectural base geometry, grounded signage, and lighting synchronously before streaming GLBs concurrently via `Promise.allSettled`.
- **Calibrated PBR Exposure:** ACES Filmic tone mapping (`0.78–0.90` exposure) with PolyHaven HDRIs (`0.55–0.85` intensity) to prevent blown-out white facades.
- **Responsive Mobile Framing:** Every dedicated scene adapts camera FOV on portrait viewports (`aspect < 0.85` → `56°–58°`) in `resize(width, height)` so architectural signage never clips on `360px`–`390px` screens.
- **Strict Disposal Hygiene:** Every geometry, material, texture, HDRI, and `AnimationMixer` is tracked and disposed in `dispose()`.
