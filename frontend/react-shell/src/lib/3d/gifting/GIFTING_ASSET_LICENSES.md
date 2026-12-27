# GTEX cinematic gifting — asset inventory and licence notes

The gift renderer now favours existing authored GLB assets. It does not generate substitute Eiffel towers, runways, crowns, crowds, trophy supports, player silhouettes, goal frames, or floating geometry when those models are missing.

## Authored assets reused from the existing GTEX product

| Gift scene | Existing model path |
| --- | --- |
| City / architecture reveal | `public/assets/showroom/royal_penthouse_box.glb` |
| Maracanã / stadium reveal | `public/assets/showroom/arena_imperiale_stadium.glb` |
| Golden stadium | `public/assets/showroom/golden_stadium.glb` |
| Private jet | `public/assets/showroom/sovereign_900x_jet.glb` |
| Gulfstream jet | `public/assets/showroom/gulfstream_g700_exec_jet.glb` |
| Superyacht | `public/assets/showroom/superyacht.glb` |
| Team coach / bus | `public/assets/showroom/vanguard_xii_coach.glb` |
| Executive SUV | `public/assets/showroom/executive_suv.glb` |
| Hypercar | `public/assets/showroom/veloce_gt9_hypercar.glb` |
| Performance campus / facility | `public/assets/showroom/apex_performance_campus.glb` |
| Award / trophy | `public/assets/showroom/trophy_plinth.glb` |
| Crown / watch | `public/assets/showroom/chronos_tourbillon_watch.glb` |
| Match stadium | `public/models/match/football-stadium.glb` |
| Goal frame | `public/models/match/goal_frame.glb` |
| Match ball | `public/models/match/football_pbr.glb` |
| Footballer rig and kit | `public/models/footballer/gtex_home_kit_mixamo.glb` |
| Footballer animation clips | `public/models/footballer/gtex_mixamo_clips.glb` |

These are existing GTEX product assets, not new external models introduced by this code change. Their authoritative licence/provenance records remain with the original asset packages and must be retained there; this inventory does not make a new licence claim for those showroom GLBs.

## Environment lighting

The gift renderer loads existing environment maps for image-based lighting and metallic reflections:

- `public/textures/env/modern_buildings_night_2k.hdr` — city and award scenes.
- `public/textures/env/kloofendal_43d_clear_puresky_2k.hdr` — private jet and yacht scenes.
- `public/textures/env/stadium_01_1k.hdr` — football and stadium scenes.

The Poly Haven environment assets are CC0 1.0. Poly Haven licence: https://polyhaven.com/license. Additional source manifest: `assets/incoming/free-3d/SOURCES.md`.

## Mixamo animation licence

The footballer rig/kit and baked Mixamo clips are based on Adobe Mixamo exports. Adobe's Mixamo terms allow use in commercial games; raw FBX downloads are not redistributed. The source manifest is `assets/incoming/free-3d/SOURCES.md`.

## Blender 5.3.1 Originally Authored Assets (Dec 2026 Overhaul)

The following defects and missing-asset gaps have been resolved with **100% originally authored GTEX assets** built via repeatable Blender 5.3.1 Python scripts (`tools/blender/`), with native `.blend` sources stored under `assets/blender/` and validated metadata in `public/models/gtex_world/manifest.json`:

| Asset ID | Runtime GLB Path | Resolution / Provenance |
| --- | --- | --- |
| `royal_penthouse_box` | `public/assets/showroom/royal_penthouse_box.glb` | **Replaced** byte-duplicate of `dugout_shelter.glb` with authentic multi-level glass & travertine penthouse residence (`original_gtex_blender`). |
| `chronos_tourbillon_watch` | `public/assets/showroom/chronos_tourbillon_watch.glb` | **Replaced** unoptimized 188-material mesh with sculpted skeleton tourbillon watch consolidated to 6 PBR materials (`socket_tourbillon_cage` rotates live). |
| `trophy_plinth` | `public/assets/showroom/trophy_plinth.glb` | **Replaced** 48-tri primitive block with sculpted fluted championship cup & stepped obsidian/brass plinth (`original_gtex_blender`). |
| `golden_stadium` | `public/assets/showroom/golden_stadium.glb` | **Replaced** 3-way byte-duplicate of `arena_imperiale_stadium.glb` with distinct gilded lotus-crown stadium citadel (`original_gtex_blender`). |
| `gtex_golden_boot` | `public/models/gtex_world/luxury/gtex_golden_boot.glb` | **New** sculpted golden boot award (`original_gtex_blender`). |
| `gtex_keeper_gloves` | `public/models/gtex_world/luxury/gtex_keeper_gloves.glb` | **New** sculpted goalkeeper gloves award (`original_gtex_blender`). |
| `gtex_sovereign_crown` | `public/models/gtex_world/luxury/gtex_sovereign_crown.glb` | **New** sculpted imperial crest crown (`original_gtex_blender`). |
| `gtex_tactics_board` | `public/models/gtex_world/luxury/gtex_tactics_board.glb` | **New** tactical glass easel with live `screen_tactics_gift` quad (`original_gtex_blender`). |
| `gtex_luxury_helicopter` | `public/models/gtex_world/luxury/gtex_luxury_helicopter.glb` | **New** twin-turbine VIP executive helicopter (`socket_main_rotor` animated live). |

## Known remaining gaps — do not fake these with primitives

- City-specific landmark/skyline models for Paris, New York, Rio, Lagos, Tokyo and Dubai are not yet present; those gift codes remain on clean atmospheric reveals rather than presenting a generic model as a real-world landmark.
- Player-card gifts stay on clean atmospheric lighting.
- Animal gifts (`super_eagle`, `black_jaguar`, `white_tiger`, `polar_bear` in `backend/app/gift_engine/catalog.py`) stay on particle/light reveals.
- `ballon_dor` carries `"legal_status": "requires_review"` in `backend/app/gift_engine/catalog.py`.
- Third-party `3dassets.dev` showroom GLBs (`sovereign_900x_jet.glb`, `gulfstream_g700_exec_jet.glb`, `superyacht.glb`, `vanguard_xii_coach.glb`, `executive_suv.glb`, `veloce_gt9_hypercar.glb`, `apex_performance_campus.glb`, `arena_imperiale_stadium.glb`) remain active pending either license receipt verification or sculpted replacement beyond our staged stylized Blender originals (`gtex_executive_jet.glb`, `gtex_superyacht_marina.glb`, `gtex_hypercar_showcase.glb`, `gtex_stadium_sovereign.glb`).
- Established **Ara 3D staff assets** (`public/models/staff/{The_Corporate_High-Flier,The_Doctor,The_Female_Executive,The_Gym_Instructor}.glb`, 12 animations each) are **preserved and active** for all club staff roles via `GtexCharacterSystem.ts`. Their licence/provenance receipt is not yet filed in the repo and is recorded for investigation rather than replacement.
- Established **Mixamo footballer assets** (`public/models/footballer/gtex_gt_mixamo_kit.glb` + `gtex_mixamo_clips.glb`, 69 clips) remain **preserved and active** for both matchday and living-club player/academy scenes.
