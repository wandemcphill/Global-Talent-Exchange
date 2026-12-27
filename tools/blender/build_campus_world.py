"""
GTEX Phase E — Blender 5.3.1 Campus & Academy Modular Assets (`build_campus_world.py`)

Strictly honors existing campus coordinate contract verified in
`frontend/react-shell/public/models/campus/manifest.json` and `CampusBuilder3D.tsx`:
  - Right-handed Y-up (exported glTF), origin center-bottom (0,0,0)
  - 1.0 scene unit = 1 campus grid tile (12m x 12m)
  - Footprints strictly bounded inside W x D tile box (zero adjacent-tile overhang)

Run via:
  blender --background --python tools/blender/build_campus_world.py --python-exit-code 1
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gtex_blender_lib as lib  # noqa: E402

OUT_DIR = lib.WORLD_PUBLIC_DIR / "campus"
MANIFEST_PATH = lib.WORLD_PUBLIC_DIR / "manifest.json"
UNIT_NOTE = "1 unit = 1 campus grid tile (12m x 12m), center-bottom origin"


def add_glass_tower_wing(p, name, loc, size, storeys=3, accent=None):
    w, d, h = size
    cx, cy, cz = loc
    am = accent or p["emerald"]
    lib.add_beveled_box(f"{name}_core", (w - 0.08, d - 0.08, h), (cx, cy, cz + h * 0.5), p["concrete"], bevel=0.015)
    lib.add_beveled_box(f"{name}_glass", (w, d, h - 0.06), (cx, cy, cz + h * 0.5), p["glass"], bevel=0.008)
    for s in range(storeys + 1):
        fz = cz + (h * s) / storeys
        lib.add_beveled_box(f"{name}_slab_{s}", (w + 0.04, d + 0.04, 0.035), (cx, cy, fz), p["slate"], bevel=0.005)
    lib.add_beveled_box(f"{name}_crown", (w + 0.06, d + 0.06, 0.04), (cx, cy, cz + h + 0.02), am, bevel=0.006)


def build_campus_club_hq() -> dict[str, Any]:
    """Footprint: 3 x 2 tiles."""
    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_beveled_box("HQPlinth", (2.82, 1.88, 0.08), (0, 0, 0.04), p["marble_dark"], bevel=0.01)
    add_glass_tower_wing(p, "HQWest", (-0.65, 0.0, 0.08), (1.15, 1.48, 1.25), storeys=4, accent=p["gold"])
    add_glass_tower_wing(p, "HQEast", (0.72, 0.08, 0.08), (1.02, 1.28, 0.92), storeys=3, accent=p["emerald"])
    # Skybridge glass atrium + entrance canopy
    lib.add_beveled_box("Skybridge", (0.78, 0.56, 0.34), (0.04, 0.04, 0.72), p["glass_dark"], bevel=0.01)
    lib.add_beveled_box("Canopy", (1.28, 0.44, 0.05), (0.0, -0.78, 0.34), p["gold"], bevel=0.008)
    lib.add_door_portal("door_hq_main", 0.38, 0.28, (0, -0.72, 0.08), (0, 0, 0), p["gold"], p["glass_dark"], p["emerald"], target_room="hq_atrium")
    return lib.save_and_export_asset(
        "campus_club_hq", "campus", OUT_DIR / "campus_club_hq.glb",
        unit_scale_note=UNIT_NOTE, used_in=["CampusBuilder3D", "ClubOperationsCentre3D"], ground_to_z_zero=True,
    )


def build_campus_elite_academy() -> dict[str, Any]:
    """Footprint: 4 x 3 tiles."""
    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_beveled_box("AcadPlinth", (3.76, 2.76, 0.08), (0, 0, 0.04), p["slate"], bevel=0.015)
    # Show-pitch lawn
    lib.add_beveled_box("AcadPitch", (1.85, 1.25, 0.04), (-0.82, -0.62, 0.09), p["turf"], bevel=0.005)
    # Boarding residence wing & learning atrium
    add_glass_tower_wing(p, "BoardingWing", (0.95, 0.58, 0.08), (1.58, 1.25, 1.05), storeys=3, accent=p["gold"])
    add_glass_tower_wing(p, "ClassroomWing", (-0.85, 0.72, 0.08), (1.72, 1.02, 0.72), storeys=2, accent=p["emerald"])
    lib.add_beveled_box("SolarA", (1.2, 0.7, 0.03), (0.95, 0.58, 1.18), p["solar"], bevel=0.005)
    lib.add_door_portal("door_academy_hub", 0.34, 0.28, (-0.85, 0.20, 0.08), (0, 0, 0), p["emerald"], p["glass_dark"], p["gold"], target_room="academy_department")
    return lib.save_and_export_asset(
        "campus_elite_academy", "campus", OUT_DIR / "campus_elite_academy.glb",
        unit_scale_note=UNIT_NOTE, used_in=["CampusBuilder3D", "AcademyGroundScene"], ground_to_z_zero=True,
    )


def build_campus_fleet_terminal() -> dict[str, Any]:
    """Footprint: 3 x 2 tiles with rooftop VIP helipad."""
    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_beveled_box("FleetPlinth", (2.82, 1.84, 0.08), (0, 0, 0.04), p["slate"], bevel=0.01)
    add_glass_tower_wing(p, "FleetLounge", (-0.42, 0.0, 0.08), (1.78, 1.44, 0.62), storeys=2, accent=p["gold"])
    # Helipad deck on east terrace supported by structural steel columns down to plinth (zero overhang float!)
    lib.add_cylinder("HelipadDeck", 0.68, 0.68, 0.06, (0.68, 0.0, 0.74), p["slate"], segments=28)
    lib.add_torus("HelipadRing", 0.56, 0.025, (0.68, 0.0, 0.78), p["gold"], major_seg=28, minor_seg=8)
    for sy in (-0.36, 0.36):
        lib.add_cylinder(f"HelipadPillar_{sy:.2f}", 0.055, 0.065, 0.64, (1.12, sy, 0.40), p["steel"], segments=12)
    lib.add_cylinder("HelipadPillarMid", 0.06, 0.07, 0.64, (1.28, 0.0, 0.40), p["steel"], segments=12)
    lib.add_socket("socket_helicopter_pad", (0.68, 0.0, 0.77), role="helicopter")
    return lib.save_and_export_asset(
        "campus_fleet_terminal", "campus", OUT_DIR / "campus_fleet_terminal.glb",
        unit_scale_note=UNIT_NOTE, used_in=["CampusBuilder3D", "PrestigeShowroomScene"], ground_to_z_zero=True,
    )


def build_campus_recovery_hydro() -> dict[str, Any]:
    """Footprint: 3 x 3 tiles."""
    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_beveled_box("HydroPlinth", (2.82, 2.82, 0.08), (0, 0, 0.04), p["marble_ivory"], bevel=0.015)
    add_glass_tower_wing(p, "MedicalWing", (-0.1, 0.76, 0.08), (2.42, 1.05, 0.78), storeys=2, accent=p["medical_teal"])
    lib.add_beveled_box("SpaTimberWing", (0.78, 1.56, 0.56), (0.94, -0.52, 0.36), p["terracotta"], bevel=0.015)
    lib.add_beveled_box("OutdoorLapPool", (1.42, 1.32, 0.08), (-0.42, -0.52, 0.12), p["water"], bevel=0.01)
    lib.add_door_portal("door_medical_centre", 0.34, 0.28, (-0.1, 0.22, 0.08), (0, 0, 0), p["medical_teal"], p["glass_dark"], p["gold"], target_room="medical_department")
    return lib.save_and_export_asset(
        "campus_recovery_hydro", "campus", OUT_DIR / "campus_recovery_hydro.glb",
        unit_scale_note=UNIT_NOTE, used_in=["CampusBuilder3D", "ClubOperationsCentre3D"], ground_to_z_zero=True,
    )


def main() -> None:
    entries = [
        build_campus_club_hq(),
        build_campus_elite_academy(),
        build_campus_fleet_terminal(),
        build_campus_recovery_hydro(),
    ]
    lib.write_manifest_entries(MANIFEST_PATH, entries)


if __name__ == "__main__":
    main()
