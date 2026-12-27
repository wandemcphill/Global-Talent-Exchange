# GTEX 3D Scene Inventory

**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Sources:** `GtexSceneRegistry.ts`, `productSceneLoaders.ts`, `frontend/react-shell/public/` (59 GLBs verified)  
**Updated:** 2026-12-09

| Scene ID | Category | Current Renderer | Status | Required Models |
| --- | --- | --- | --- | --- |
| `club_takeover` | `club` | **`ClubTakeoverScene.tsx` (Dedicated)** | **Upgraded & Live-Tested** | `cc0_football_stadium.glb`, `club_hq.glb`, `floodlight_tower.glb` |
| `signing_walkout` | `cinema` | **`TunnelWalkoutScene.tsx` (Dedicated)** | **Upgraded & Unit-Tested** | `cc0_football_stadium.glb`, `gtex_gt_mixamo_kit.glb`, `gtex_mixamo_clips.glb` |
| `stadium_match_broadcast` | `broadcast` | `MatchPitchLiveScene.tsx` | **Protected Canonical** | `stadium_main.glb`, `stadium_bowl_core.glb`, `floodlight_pylon_array.glb` |
| `campus_builder` | `campus` | `CampusBuilder3D.tsx` | Active | `stadium_main.glb`, `club_hq.glb`, `academy_complex.glb`, `training_pitch.glb` |
| `manager_arrival` | `club` | `ManagerArrivalScene.tsx` | Dedicated | `training_pitch.glb`, `gtex_gt_mixamo_kit.glb` |
| `negotiation_table`, `boardroom_meeting`, `boardroom_clash` | `club` | `BoardroomScene.tsx` | Dedicated (shared across 3 boardroom scenes) | `club_hq.glb`, `vip_skybox_concourse.glb` |
| `luxury_turntable`, `private_jet_flex` | `showroom` | `LuxuryTurntableScene.tsx` | Dedicated (`private_jet_flex` queued for tarmac upgrade) | `sovereign_900x_jet.glb`, `veloce_gt9_hypercar.glb`, `executive_suv.glb`, `chronos_tourbillon_watch.glb` |
| `luxury_inspection_turntable` | `showroom` | `PrestigeShowroomScene.tsx` | Dedicated (duplicate GLB entry cleaned) | `sovereign_900x_jet.glb`, `veloce_gt9_hypercar.glb`, `executive_suv.glb`, `vanguard_xii_coach.glb`, `chronos_tourbillon_watch.glb` |
| `world_gala`, `competition_final`, `trophy_podium` | `cinema`/`competition` | **`CeremonyScene.tsx` (Dedicated)** | **Upgraded & Unit-Tested** | `cc0_football_stadium.glb`, `trophy_plinth.glb` |
| `build_a_son`, `wonderkid_emergence`, `academy_upgrade`, `academy_training_pitch` | `academy` | **`AcademyGroundScene.tsx` (Dedicated)** | **Upgraded, Unit-Tested & CDP Verified** | `elite_academy_complex.glb`, `cc0_training_corner.glb`, `gtex_gt_mixamo_kit.glb` |
| `facility_upgrade` | `campus` | **`StadiumCampusScene.tsx` (Dedicated)** | **Upgraded & Unit-Tested** | `cc0_football_stadium.glb`, `club_hq.glb`, `elite_academy_complex.glb`, `training_pitch.glb` |
| `stadium_sponsor`, `stadium_ad_display`, `new_ad_deal` | `cinema` | **`SponsorshipBowlScene.tsx` (Dedicated)** | **Upgraded & Unit-Tested** | `cc0_football_stadium.glb` |
| `hq_living_world` | `club` | **`LivingFacilityRoomScene.tsx` (Blender 5.3.1)** | **New · Integrated** | `gtex_hq_atrium_hallway.glb`, `gtex_char_executive.glb` |
| `dressing_room` | `club` | **`LivingFacilityRoomScene.tsx` (Blender 5.3.1)** | **New · Integrated** | `room_dressing_room.glb`, `gtex_char_player.glb` |
| `press_conference` | `cinema` | **`LivingFacilityRoomScene.tsx` (Blender 5.3.1)** | **New · Integrated** | `room_press_conference.glb`, `gtex_char_manager.glb` |
| `scouting_office` | `club` | **`LivingFacilityRoomScene.tsx` (Blender 5.3.1)** | **New · Integrated** | `room_scouting_recruitment.glb`, `gtex_char_scout.glb` |
| `gym_performance` | `campus` | **`LivingFacilityRoomScene.tsx` (Blender 5.3.1)** | **New · Integrated** | `room_gym_performance.glb`, `gtex_char_player.glb` |
| `player_lounge` | `club` | **`LivingFacilityRoomScene.tsx` (Blender 5.3.1)** | **New · Integrated** | `room_player_lounge.glb`, `gtex_char_player.glb` |
| `academy_hub` | `academy` | **`LivingFacilityRoomScene.tsx` (Blender 5.3.1)** | **New · Integrated** | `room_academy_hub.glb`, `gtex_char_academy.glb` |
| `luxury_helicopter` | `showroom` | **`PrestigeShowroomScene.tsx` (Blender 5.3.1)** | **New · Integrated** | `gtex_luxury_helicopter.glb` |
| `club_announcement` | `club` | `EditorialAnnouncement.tsx` | Intentionally 2D editorial | None |
| `tactician_suite` | `club` | `TacticianSuiteScene.tsx` | Test-only scene (verified by `productSceneLoaders.test.ts`) | Procedural |

## Pseudo-3D Elimination Audit
- `Cinema3DStage.tsx`: Already removed prior to overhaul.
- `PlayerCard.tsx` & `ApexWidgets.tsx`: **Cleaned in this branch** — removed all `transformStyle: "preserve-3d"`, `translateZ(...)`, and `perspective(...) rotateX/rotateY` CSS hacks; replaced with crisp 2D editorial elevation and pointer-tracked sheen (8/8 tests passing, `ICON · 1 OF 1` legend badge preserved).
