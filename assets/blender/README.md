# GTEX Blender 5.3.1 Asset Production Pipeline

All new 3D world assets, character archetypes, club interiors, stadium families, campus upgrades, and luxury hero gifting assets are authored repeatably using **Blender 5.3.1** Python scripts under `tools/blender/`.

## Directory Structure

- `assets/blender/characters/` — Native `.blend` rigged/animated character archetypes
- `assets/blender/interiors/` — Native `.blend` HQ atrium & 12 connected club rooms
- `assets/blender/campus/` — Native `.blend` campus & construction modules (1 unit = 12m grid tile)
- `assets/blender/stadiums/` — Native `.blend` stadium family (Community, Regional, Sovereign, Golden)
- `assets/blender/luxury/` — Native `.blend` showroom & gifting hero assets
- `frontend/react-shell/public/models/gtex_world/` — Runtime `.glb` exports & `manifest.json`
- `frontend/react-shell/public/assets/showroom/` — Active showroom/gift GLBs (replaced duplicates & unoptimized watch live here too)

## Coordinate & Scale Convention

| Domain | Blender Authoring | Exported glTF 2.0 (Three.js) | Origin | Scale |
| --- | --- | --- | --- | --- |
| Interiors / Props / Characters / Luxury | Right-handed Z-up (`-Y` front) | Right-handed Y-up (`+Z` front) | Center-bottom `(0,0,0)` | `1 unit = 1 meter` |
| Campus Grid Modules | Right-handed Z-up | Right-handed Y-up | Center-bottom `(0,0,0)` | `1 unit = 1 campus grid tile (12m × 12m)` |

## Named Runtime Binding Node Contract

| Prefix | Meaning | Runtime Behavior |
| --- | --- | --- |
| `screen_*` | Flat quad mesh with exact `[0..1]` UVs | Three.js binds live dynamic `CanvasTexture` dashboards, scores, or ticker text. Never bake changing text into Blender textures. |
| `hotspot_*` | Empty marker with `extras.gtex_action` & `extras.gtex_label` | Raycastable interaction target triggering modals/actions. |
| `door_*` | Portal pivot with `extras.gtex_target_room` | Room transition doorway / clickable navigation gate. |
| `socket_*` | Empty mount point with `extras.gtex_role` | Spawn anchor for characters, trophies, vehicles, or kit items. |
| `camera_*` | Camera reference transform & FOV | Cinematic/preset camera framing anchor. |

## Running the Pipeline

```powershell
# Generate and validate everything
python tools/blender/export_and_validate.py --suite all

# Run a single suite
python tools/blender/export_and_validate.py --suite luxury

# Validate manifest and all GLB exports strictly
python tools/blender/validate_world_assets.py --strict
```

## Licensing & Provenance

Every asset exported by this pipeline carries `"provenance": "original_gtex_blender (GTEX proprietary, authored in Blender 5.3.1)"` in `manifest.json`. Zero unverified third-party downloads or protected brand copies are used.
