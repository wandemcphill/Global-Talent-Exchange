# GTEX — 3D Asset & Compatibility Register (Phase 0)

**Audited Commit:** `559abe7` (`https://github.com/wandemcphill/Global-Talent-Exchange.git`)  
**Total GLB/GLTF Files Inspected (Binary Header Analysis):** **113 files**  
**HDRI Environment Maps Inspected:** **4 files** (`frontend/react-shell/public/textures/env/*.hdr`)  
**Audit Date:** 2026-12-17

---

## 1. Executive Asset Summary

Every single one of the **113 GLB files** in the repository was inspected directly via binary glTF 2.0 JSON chunk parsing (measuring exact file size, triangle count, meshes, materials, embedded textures, external URI dependencies, skins/joints, animation clips, bounding box dimensions, pivot `minY`, required extensions, and generator metadata).

| Asset Group | Location | File Count | Total Size | Quality Verdict |
| :--- | :--- | ---: | ---: | :--- |
| **Footballer Rigs & Mixamo Clips** | `frontend/react-shell/public/models/footballer/` | 4 | 29.04 MB | **Mixamo kit + 69 clips reusable**, but needs Draco/WebP compression (`14.46 MB` single mesh is too heavy) & missing clips added; legacy `gtex_humanoid_footballer.glb` has cm-scale (`177.27`) and should be retired once migrated. |
| **Match Stadium, Ball & Pitch Props** | `frontend/react-shell/public/models/match/` | 4 | 14.10 MB | `football-stadium.glb` (`32,644 tris`, 21 textures, real meters) and `football_pbr.glb` (`4,296 tris`, 3 textures) are **production-worthy** after compression; `dugout_shelter.glb` & `goal_frame.glb` are untextured quantized primitives. |
| **Presentation & Ceremony Assets** | `frontend/react-shell/public/models/presentation/` | 7 | 12.30 MB | `cc0_football_stadium.glb` is a **11.29 MB byte-for-byte duplicate** of `football-stadium.glb`; **`cc0_championship_trophy.glb` has a broken `0×0×0` bounding box**; `cc0_trophy_plinth.glb` is 48 tris. |
| **Campus Buildings & Construction Stages** | `frontend/react-shell/public/models/campus/` | 28 | 1.54 MB | Geometrically clean grid-aligned massing (`Y=0` grounded, `24×18` grid contract), **but 0 embedded textures (`img: 0`)** and tabletop scale (`2.7–5.7 units`, `126–3,328 tris`). Adequate for strategic overview; needs PBR texture atlas + close-up architectural LODs. |
| **Campus Source Masters** | `frontend/assets/campus_masters/` | 28 | 1.98 MB | Higher-segment source masters (`168–4,728 tris`, 0 textures) for the 28 runtime campus GLBs above. Not shipped directly to browser. |
| **Executive Office Furniture** | `frontend/react-shell/public/models/furniture/` | 6 | 80.6 KB | Kenney CC0 miniatures (`62–588 tris`, 0 textures, toy-like proportions e.g. desk height `0.38m`). **Inadequate for realistic executive owner office / boardroom.** |
| **Showroom Luxury Assets (Web)** | `frontend/react-shell/public/assets/showroom/` | 12 | 3.24 MB | **Major defects:** `royal_penthouse_box.glb` is **byte-for-byte identical to `dugout_shelter.glb` (372 tris)**; `sovereign_900x_jet.glb`, `gulfstream_g700_exec_jet.glb`, and `superyacht.glb` are **exterior-only**, untextured (`img: 0`), with **no cabin interior and no cockpit**; `arena_imperiale_stadium.glb` & `golden_stadium.glb` duplicate `cc0_club_ground.glb`. |
| **Showroom Masters (Flutter/Shared)** | `frontend/assets/showroom/` | 6 | 3.23 MB | `THREE.GLTFExporter r186` procedural exports (`2,116–17,568 tris`, 0 textures, up to `188` unmerged meshes/materials per model — severe draw-call overhead!). |
| **Unity Crowd Characters** | `Gtex_Test_Migration/Assets/External/FreeAssets/Models/Crowd/` | 18 | 1.99 MB | Kenney CC0 Blocky Characters (`character-a.glb`..`character-r.glb`, **72 tris**, 1 texture, 27 anims each). Usable **only** for ultra-distant instanced stadium crowds; unsuitable for close-up NPCs or staff. |
| **Unity Match Assets (FBX/WAV)** | `Gtex_Test_Migration/Assets/Arts/` | 926 files (FBX/WAV/mats) | — | **License Unverified for Web Redistribution** (FStudio / Unity Asset Store origin). Keep strictly inside Unity Windows runtime until commercial web redistribution rights are confirmed. |

---

## 2. Critical Asset Defects & Byte-for-Byte Duplicates

### 2.1 Five Verified Duplicate Groups (Wasted Bundle / Misnamed Assets)
1. **11.29 MB Wasted Duplicate:** `frontend/react-shell/public/models/match/football-stadium.glb` === `frontend/react-shell/public/models/presentation/cc0_football_stadium.glb` (identical MD5, `11,289.6 KB`, `32,644 tris`).
2. **Misnamed Placeholder Asset (CRITICAL):** `frontend/react-shell/public/assets/showroom/royal_penthouse_box.glb` === `frontend/react-shell/public/models/match/dugout_shelter.glb` (identical MD5, `19.8 KB`, `372 tris`, node name literally `dugout-shelter`!). A luxury VIP penthouse box currently renders a concrete dugout bench.
3. **3-Way Stadium Duplicate:** `showroom/arena_imperiale_stadium.glb` === `showroom/golden_stadium.glb` === `presentation/cc0_club_ground.glb` (`268.0 KB`, `6,076 tris`, 0 textures).
4. **2-Way Plinth Duplicate:** `showroom/trophy_plinth.glb` === `presentation/cc0_trophy_plinth.glb` (`4.2 KB`, `48 tris`).
5. **2-Way Watch Duplicate:** `frontend/assets/showroom/chronos_tourbillon_watch.glb` === `frontend/react-shell/public/assets/showroom/chronos_tourbillon_watch.glb` (`680.3 KB`, `10,180 tris`, **188 separate meshes & 188 materials** — must be merged to ≤4 draw calls!).

### 2.2 Broken / Scale-Mismatched / Non-Compliant Assets
- **`presentation/cc0_championship_trophy.glb`** (`43.4 KB`, `518 tris`): Bounding box accessor reports `[0.0, 0.0, 0.0]` — corrupt/micro-scale geometry; must be replaced with a proper PBR championship trophy set.
- **`footballer/gtex_humanoid_footballer.glb`** (`1.54 MB`, `3,296 tris`, 26 joints): Exported in **centimeters** (`[89.05, 177.27, 32.81]`) rather than meters (`1.74m`). Retire after migrating `FootballAnimationStateMachine.ts` fully onto the 65-bone Mixamo kit rig.
- **`footballer/gtex_gt_mixamo_kit.glb`** (`14.46 MB`!) & **`gtex_home_kit_mixamo.glb`** (`5.64 MB`): Identical `29,085 tris` / 65 joints / 5 textures, completely uncompressed. Applying Draco geometry compression + 1024px WebP/KTX2 textures will reduce download size by ~85% (to ~1.2–1.8 MB) and eliminate a duplicate base mesh by dynamically tinting/texturing one canonical kit rig.
- **Exterior-Only Luxury Vehicles:** Forensic node inspection proved:
  - `sovereign_900x_jet.glb`: nodes `business-jet_0..6` + `landing-main/nose` ONLY — **0 cabin nodes, 0 cockpit nodes, 0 textures**.
  - `gulfstream_g700_exec_jet.glb`: nodes `regional-airliner_0..6` + `landing-*` ONLY — **exterior only, 0 textures**.
  - `superyacht.glb`: nodes `flybridge-yacht_0..5` + `steering-wheel` ONLY — **exterior only, 0 textures**.
  - Per Section 13.4, GTEX must **not** pretend these contain interactive cabins or cockpits; full interior + cockpit models must be sourced and approved.
- **Quantized Extension Dependency (`KHR_mesh_quantization`):** 14 GLBs from `3dassets.dev ingest` require `KHR_mesh_quantization` (supported by Three.js `0.158` `GLTFLoader`, but raw accessor bounds read `65534` and require runtime `Box3.setFromObject()` normalization).

---

## 3. Complete Inventory Tables (All 113 GLBs)

### 3.1 Footballers & Animations (`frontend/react-shell/public/models/footballer/` — 4 files)
| Asset Path | Size | Tris | Mats / Imgs | Rig / Anims | Dimensions (m) | License Class | Compatibility & Action |
| :--- | ---: | ---: | :---: | :---: | :---: | :--- | :--- |
| `gtex_gt_mixamo_kit.glb` | 14,460 KB | 29,085 | 5 / 5 | 1 skin (65j) / 0 | 1.57×1.74×0.28 | **Unverified / Mixamo** | **Optimize:** Merge with home kit into single Draco+KTX2 base mesh + dynamic kit texture atlas (target <1.8 MB). Verify Mixamo license record. |
| `gtex_home_kit_mixamo.glb` | 5,642 KB | 29,085 | 5 / 5 | 1 skin (65j) / 0 | 1.57×1.74×0.28 | **Unverified / Mixamo** | **Consolidate:** Redundant mesh duplicate of `gtex_gt_mixamo_kit.glb`; replace with dynamic material/texture swap on single rig. |
| `gtex_mixamo_clips.glb` | 7,394 KB | 0 | 0 / 0 | 0 / **69 clips** | N/A (anim bank) | **Mixamo (Commercial Allowed)** | **Reuse + Extend:** Split/stream or compress animation tracks; add missing celebration, exhaustion, crossing, and sharp-turn clips. |
| `gtex_humanoid_footballer.glb` | 1,539 KB | 3,296 | 1 / 0 | 1 skin (26j) / 29 | 89.1×177.3×32.8 (cm!) | **Internal / Legacy** | **Deprecate in Phase 2:** Wrong scale (cm), untextured, superseded by 65-bone Mixamo rig; keep only as optional low-tier LOD if rescaled to meters. |

#### Mixamo Clip Audit (`gtex_mixamo_clips.glb` — 69 Clips Present vs. Missing)
- **Present (69 clips):**
  - *Locomotion (11):* `Breathing_Idle`, `Walking_Forwards`, `Soccer_Jog_Forward`, `Soccer_Jog_Backward`, `Soccer_Jog_Diagonal_Forward_Left/Right`, `Soccer_Jog_Diagonal_Backward_Left/Right`, `Running_Forwards`, `Soccer_Strafe_Left`, `Soccer_Strafe_Right`.
  - *Ball Control / Dribble / Receive / Juggle (14):* `Forward_Jog_Dribbling_Soccer_Ball`, `Gtex_Dribble_Run`, `Offensive_Soccer_Idle`, `Playing_With_Ball_Idle`, `Receiving_A_Soccerball_And_Playing_With_It`, `Soccer_Idle_Chest_Receive`, `Soccer_360_Spin`, `Kicking_Up_A_Soccer_Ball`, plus 6 juggling clips.
  - *Passing / Shooting / Headers / Set Pieces (9):* `Soccer_Pass_From_Idle_Pose`, `Jogging_And_Kicking_A_Soccerball_Forward`, `Male_Soccer_Penalty_Kick`, `Soccer_Chip_Shot_While_Jogging`, `Gtex_Strike`, `Soccer_Scissor_Kick_To_Goal`, `Soccer_Header_In_Place`, `Idle_Soccer_Header`, `Soccer_Sideline_Throw_In`.
  - *Tackles / Falls / Injury (7):* `Soccer_Slide_Tackle`, `Gtex_Standing_Tackle`, `Running_Fall_Over_A_Soccer_Slide_Tackle`, `Standing_Fall_Over_A_Soccer_Slide_Tackle`, `Standing_Up_From_A_Soccer_Fall`, `Hurt_Ground_Idle_From_A_Soccer_Fall`, `Gtex_Slump`.
  - *Goalkeeping (21):* `Goalkeeper_Idle_Without_Ball`, `Goalkeeper_Idle_Holding_Ball`, `Goalkeeper_Left/Right_Sidestep`, `Goalkeeper_Left/Right_Diving_Save`, `Goalkeeper_Left/Right_Body_Block`, `Goalkeeper_Left_Body_Block_2`, `Goalkeeper_Catching_Ball_Low/Medium_Height`, `Goalkeeper_Jump_Catching_Ball_High_Height`, `Goalkeeper_Running_Jump_Catch_Ball_High_Height`, `Goalkeeper_Jump_And_Miss`, `Goalkeeper_Scooping_The_Ball_From_A_Roll`, `Goalkeeper_Drop_Kicking_Ball`, `Goalie_Overhand_Throw`, `Goalkeeper_Far_Overhand_Throw`, `Goalkeeper_Rolling_Pass`, `Goalkeeper_Placing_Ball_To_Short/Long_Pass`, `Goalkeeper_Directing_The_Defensive/Offensive_Players*`.
- **Missing Animations Required for Phase 2 & 4 (Acquire via Mixamo):**
  1. High-speed **Sprint** (distinct from `Running_Forwards` medium pace).
  2. **Sharp 90° & 180° Pivot / Deceleration Cut** (prevents robotic sliding turns).
  3. **Lofted Cross / Driven Through-Ball** wind-up & follow-through.
  4. **Goal Celebrations** (knee slide, arms-wide run, fist pump, team huddle).
  5. **Exhaustion / Heavy Breathing** (hands-on-knees fatigued idle, heavy-legged late-match jog).
  6. **Substitution Walk-Off / High-Five Clap** & **Tunnel Walkout / Lineup Stand**.

### 3.2 Match & Presentation Assets (`models/match/` & `models/presentation/` — 11 files)
| Asset Path | Size | Tris | Mats / Imgs | Ext Req | Dimensions | License Class | Compatibility & Action |
| :--- | ---: | ---: | :---: | :---: | :---: | :--- | :--- |
| `match/football-stadium.glb` | 11,290 KB | 32,644 | 17 / 21 | None | 209.2×38.5×169.2m | **CC0** (per `cc0_` copy — verify source) | **Primary Stadium:** Compress with Draco+WebP (target ≤3.5 MB), create LOD0/LOD1/LOD2; delete duplicate `cc0_football_stadium.glb`. |
| `presentation/cc0_football_stadium.glb` | 11,290 KB | 32,644 | 17 / 21 | None | 209.2×38.5×169.2m | **CC0** | **Remove Duplicate** & alias loader path to `match/football-stadium.glb`. |
| `match/football_pbr.glb` | 2,696 KB | 4,296 | 1 / 3 | None | 0.23×0.31×0.22m | **Unverified** | **Optimize:** Re-center `minY` pivot (`-0.11`), compress textures to ≤250 KB, verify CC0 provenance. |
| `match/goal_frame.glb` | 99 KB | 2,080 | 1 / 0 | `KHR_mesh_quantization` | Normalized | **3dassets.dev (Verify)** | Reusable fallback; primary match uses `football-stadium.glb` goals + dynamic net physics. |
| `match/dugout_shelter.glb` | 20 KB | 372 | 3 / 0 | `KHR_mesh_quantization` | Normalized | **3dassets.dev (Verify)** | Basic touchline shelter; add PBR materials + seated Ara staff. |
| `presentation/cc0_ceremony_stage.glb` | 420 KB | 6,388 | 5 / 0 | None | 0.31×0.12×0.30 (rescale!) | **CC0 (Verify)** | Rescale to real stage meters & apply metallic/wood PBR textures. |
| `presentation/cc0_championship_trophy.glb` | 43 KB | 518 | 1 / 1 | None | **0.0×0.0×0.0 (BROKEN)** | **CC0 (Verify)** | **Replace:** Degenerate geometry; source real multi-tier trophy GLBs for Phase 5/8. |
| `presentation/cc0_club_ground.glb` | 268 KB | 6,076 | 7 / 0 | `KHR_mesh_quantization` | Normalized | **3dassets.dev (Verify)** | Starter 5,000-seat ground; deduplicate against showroom copies & add PBR textures. |
| `presentation/cc0_scoreboard.glb` | 10 KB | 156 | 4 / 0 | `KHR_mesh_quantization` | Normalized | **3dassets.dev (Verify)** | Reusable jumbotron housing with dynamic CanvasTexture score feed. |
| `presentation/cc0_training_corner.glb` | 264 KB | 5,876 | 6 / 0 | `KHR_mesh_quantization` | Normalized | **3dassets.dev (Verify)** | Reusable for academy/training drills; apply grass & net PBR textures. |
| `presentation/cc0_trophy_plinth.glb` | 4 KB | 48 | 4 / 0 | `KHR_mesh_quantization` | Normalized | **3dassets.dev (Verify)** | Replace with sculpted marble/gold pedestal with plaque CanvasTexture. |

### 3.3 Campus Models (`models/campus/` — 28 runtime GLBs + `assets/campus_masters/` — 28 master GLBs = 56 files)
- **Origin / License:** Authored in-house (`GTEX-ClubDynasty-Phase2.1-WebG` procedural generator) — **100% GTEX-owned / MIT-equivalent internal assets**.
- **Inventory (28 keys, each paired with a `.master.glb`):**
  - *Stadium & Stands (6):* `stadium_main` (3,328 tri), `stadium_bowl_core` (2,872 tri), `stadium_stand_expansion` (648 tri), `north_stand_expansion` (816 tri), `floodlight_pylon_array` (772 tri), `floodlight_tower` (512 tri).
  - *Construction Sequence (6):* `construction_crane_site` (436 tri), `stage_1_site_prep` (366 tri), `stage_2_groundworks` (352 tri), `stage_3_foundations` (506 tri), `stage_4_structural` (546 tri), `stage_5_finishing` (650 tri).
  - *HQ & Hospitality (5):* `club_hq` (864 tri), `club_hq_operations` (918 tri), `vip_hospitality` (540 tri), `vip_skybox_concourse` (744 tri), `executive_fleet_terminal` (510 tri).
  - *Training, Medical & Academy (9):* `training_pitch` (664 tri), `first_team_pitch_alpha` (652 tri), `first_team_pitch_beta` (772 tri), `high_performance_centre` (852 tri), `indoor_training_arena` (984 tri), `recovery_hydro_hub` (486 tri), `academy_complex` (1,294 tri), `elite_academy_complex` (1,252 tri), `academy_youth_pitch` (628 tri).
  - *Site & Landscaping (2):* `campus_road_plaza_segment` (126 tri), `campus_tree_cluster` (669 tri).
- **Assessment:** Clean `Y=0` pivot and strict `24×18` grid footprints, **zero external textures**. Suitable as LOD1 strategic campus tiles, **must be upgraded** with shared PBR material/normal/roughness maps (concrete, glass, turf, steel) and high-detail hero exterior/interior meshes for close-up owner inspection in Phase 5.

### 3.4 Furniture (`models/furniture/` — 6 files) & Crowd (`Gtex_Test_Migration/.../Crowd/` — 18 files)
- **Furniture (`books`, `chairDesk`, `computerScreen`, `desk`, `laptop`, `loungeChair`):** 5.4–38.1 KB, `62–588 tris`, 0 textures, **Kenney CC0 1.0**. Too stylized/miniature for photorealistic executive office/boardroom; replace with Poly Haven / CC0 realistic executive furniture in Phase 5.
- **Crowd (`character-a.glb` .. `character-r.glb`, 18 files):** 110.9 KB each, `72 tris`, 1 texture, 27 anims, **Kenney CC0 1.0** (`License.txt` verified in repo). Keep strictly as distant instanced crowd LOD2/LOD3 seats.

### 3.5 Showroom Assets (`react-shell/public/assets/showroom/` — 12 files & `frontend/assets/showroom/` — 6 files = 18 files)
| Asset File | Size | Tris | Meshes/Mats | Imgs | Issues & Verdict |
| :--- | ---: | ---: | :---: | :---: | :--- |
| `sovereign_900x_jet.glb` (public) / master | 477 KB / 594 KB | 10,128 / 12,496 | 13/7 | 0 | **Exterior-only.** Missing cabin interior, cockpit, stairs, textures. Source full interior/cockpit asset (see Section 5). |
| `gulfstream_g700_exec_jet.glb` (public) | 543 KB | 11,528 | 13/7 | 0 | **Exterior-only** (`regional-airliner`). Missing cabin & cockpit. |
| `veloce_gt9_hypercar.glb` (public / master) | 370 KB / 569 KB | 10,042 / 9,600 | 19/6 vs 124/124 | 0 | Untextured; master has 124 unmerged materials! Use quantized public + PBR shader pack or source detailed CC0/commercial supercar. |
| `executive_suv.glb` (public) | 358 KB | 9,834 | 18/6 | 0 | Untextured exterior; add metallic clearcoat PBR + interior glazing. |
| `vanguard_xii_coach.glb` (public / master) | 374 KB / 457 KB | 10,578 / 9,440 | 18/6 vs 102/102 | 0 | Untextured team bus; master has 102 draw calls. |
| `superyacht.glb` (public) | 319 KB | 6,696 | 7/6 | 0 | **Exterior-only.** Needs textured teak/glass materials & cabin deck upgrade. |
| `chronos_tourbillon_watch.glb` (2× dup) | 680 KB | 10,180 | **188/188** | 0 | **Severe draw-call hazard (188 meshes)!** Merge by material into ≤5 draw calls and deduplicate. |
| `royal_penthouse_box.glb` (public) | 20 KB | 372 | 3/3 | 0 | **BROKEN PLACEHOLDER:** Byte-for-byte duplicate of `dugout_shelter.glb`. Must be replaced with a genuine 3D VIP Executive Hospitality Box interior! |
| `arena_imperiale_stadium.glb` / `golden_stadium.glb` / `apex_performance_campus.glb` / `trophy_plinth.glb` | 4–647 KB | 48–17,568 | — | 0 | Deduplicate against `presentation/` & `campus/`. |

### 3.6 HDRIs, Audio, Video & Portraits
- **HDRIs (`frontend/react-shell/public/textures/env/` — 4 files):** `kloofendal_43d_clear_puresky_2k.hdr`, `modern_buildings_night_2k.hdr`, `overcast_industrial_courtyard_2k.hdr`, `stadium_01_1k.hdr` — **Poly Haven CC0**. Production-ready; reuse across all outdoor/stadium/executive environments.
- **Audio & Video:** Mixkit crowd/whistle WAVs (`FreeAssets/Audio/` — Mixkit Free License, verify commercial terms) + `gtex_stadium_ambient.mp3` + gifting MP4 films/sounds. Unity `Gtex_Test_Migration/Assets/Arts/Sounds/Clips/FootballInGame/*.wav` (30+ kick/net/whistle SFX) are **Unity Asset Store origin — do NOT redistribute in browser without EULA check**.
- **Portraits:** `staff_portraits/` (81 files) and `fifa_regen_faces/` (16 files) — preserve real-person portrait mappings; never overwrite authentic real staff portraits with synthetic faces.

---

## 4. Ara 3D Gen Verification (Non-Playing Staff Character System)

Per Section 10.1, Ara was verified directly before any technical commitment:

| Attribute | Verified Fact |
| :--- | :--- |
| **Product Name** | **Ara 3D Gen** ("Ara" = Yoruba for *body*) |
| **Official Repository & Web** | `https://github.com/olatunde85/3d-gen` · `https://ara3dgen.com/` |
| **Core Code License** | **MIT License** (commercial use & modification allowed) |
| **Generated Character Output License** | **User-owned, commercial & non-commercial use allowed without attribution** |
| **Base Character Meshes** | **MakeHuman (CC0 1.0 Public Domain)** |
| **Built-in Motion Capture Animations** | **CMU Graphics Lab Motion Capture Database** (free for commercial use) |
| **Blender Export Add-on (`Ara Studio`)** | **GPL-3.0** — **STRICT ISOLATION RULE:** Never bundle GPL-3.0 code into the GTEX browser runtime or backend; use only offline if ever invoked during asset authoring. |
| **Technical Compatibility** | Native **Three.js** runtime & auto-rigged **GLB** output (Mixamo / Unity Humanoid compatible skeleton), morphable age/face/body/skin/hair/beard, clothing (suits, business attire, training tracksuits), facial expressions & lip-sync. |
| **GTEX Usage Scope** | **Non-playing characters ONLY** (managers, GMs, scouts, coaches, medical directors, heads of youth dev, board members, executives, agents). **Never replaces Mixamo for footballers.** |

---

## 5. Missing Assets & Owner Approval Report

Per Section 15.4, assets that are missing, exterior-only, or require commercial licensing / owner approval are logged below. **No unverified or paid asset will be downloaded or shipped without explicit approval.**

| Asset Need | Target Phase | Why Necessary | Recommended Free / CC0 / MIT Path | Commercial / Paid Alternative (Needs Approval) | Blocks Phase? |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **Private Jet Full Model (Exterior + Executive Cabin + Cockpit + Boarding Stairs)** | Phase 9 | Current `sovereign_900x_jet.glb` is exterior-only (0 interior/cockpit nodes). | Assemble modular PBR cabin & cockpit using CC0 Poly Haven leather/wood/metal textures + CC0/Sketchfab CC-BY aircraft interior (verify exact license URL before import). | TurboSquid / CGTrader Gulfstream G700 with cabin+cockpit (~$150–$400 Commercial License). | **Yes (Phase 9.4 Jet Interior)** |
| **Executive Owner's Office & Boardroom Architectural Interior** | Phase 5 | Current Kenney furniture (`62–588 tris`, 0 textures) is miniature & cartoonish. | Poly Haven CC0 furniture/materials (`ambientCG` marble, oak, leather, brushed gold PBR textures) + custom GTEX modular architectural room geometry with stadium window views. | Commercial architectural interior pack (~$50–$150). | **No (solvable with CC0 + PBR)** |
| **VIP Executive Hospitality Box Interior** | Phase 5 | Current `royal_penthouse_box.glb` is literally a 372-tri dugout bench! | Build real PBR architectural skybox interior overlooking `football-stadium.glb` using Poly Haven CC0 furniture, catering counter, seating, screens, and club crest. | Commercial stadium VIP suite asset. | **No (solvable with CC0 + PBR)** |
| **Championship & Regional Award 3D Trophies (7 variants)** | Phase 5 & 8 | `cc0_championship_trophy.glb` has broken `0×0×0` geometry. | Author clean procedural/Blender lathe PBR metallic trophy GLBs (League Cup, Domestic Cup, Continental Trophy, Ballon/Regional POTY, Golden Boot, Golden Glove, Manager Award) under GTEX internal ownership + Poly Haven HDRI reflections. | Sketchfab CC-BY or commercial trophy packs. | **No (solvable cleanly in-house)** |
| **Additional Mixamo Football Clips (Celebrations, Exhaustion, Sprint, Sharp Turns, Cross)** | Phase 2 & 4 | Missing from current 69-clip `gtex_mixamo_clips.glb`. | Adobe Mixamo (free royalty-free commercial use under Adobe Terms — verify account export & bundle into `gtex_mixamo_clips_v2.glb`). | Paid football mocap pack (e.g., Kubold / ActorCore). | **Yes (Phase 2.5 & 4 visual bar)** |
| **Unity `Gtex_Test_Migration/Assets/Arts/` FBX & Audio** | N/A (Audit Gate) | Contains 30+ football SFX WAVs & animation FBXs. | **DO NOT migrate to browser** unless original Unity Asset Store invoice/EULA is verified to allow standalone WebGL redistribution. Use verified CC0/OpenGameArt/Freesound CC0 SFX for browser instead. | Re-license SFX for web (~$20–$50) or record/CC0 Freesound. | **No (CC0 audio available)** |
| **3dassets.dev Ingested Showroom & Match GLBs (14 files)** | Phase 1 | Generator tag `3dassets.dev ingest` lacks an explicit license file in repo. | Audit exact source URLs/licenses from `3dassets.dev` in Phase 1; replace any non-CC0/unverified model before production release. | Replace with Poly Haven / Sketchfab CC0 equivalents. | **Yes (Phase 1 license gate)** |
