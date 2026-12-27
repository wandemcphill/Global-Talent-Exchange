"""
GTEX Phase F — Blender 5.3.1 Distinct Stadium Family (`build_stadiums.py`)

Eliminates the 3-way byte-duplicate (`arena_imperiale_stadium.glb` ==
`golden_stadium.glb` == `cc0_club_ground.glb`) by authoring 4 genuinely distinct
stadium architectural styles:
  1. `gtex_stadium_community.glb` (Tier 1: intimate 12.5k open-corner municipal ground)
  2. `gtex_stadium_regional.glb`  (Tier 2: 36k two-tier sweeping bowl with truss roof)
  3. `gtex_stadium_sovereign.glb` (Tier 3: 68k diagrid super-arena with twin cable arches)
  4. `assets/showroom/golden_stadium.glb` (DISTINCT gilded championship lotus-crown citadel!)

Run via:
  blender --background --python tools/blender/build_stadiums.py --python-exit-code 1
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gtex_blender_lib as lib  # noqa: E402

OUT_DIR = lib.WORLD_PUBLIC_DIR / "stadiums"
MANIFEST_PATH = lib.WORLD_PUBLIC_DIR / "manifest.json"


def add_pitch(p: dict[str, bpy.types.Material], length: float = 105.0, width: float = 68.0, z: float = 0.0) -> None:
    lib.add_beveled_box("RunoffApron", (length + 14, width + 14, 0.30), (0, 0, z - 0.15), p["slate"], bevel=0.04)
    lib.add_beveled_box("TurfPitch", (length, width, 0.14), (0, 0, z + 0.02), p["turf"], bevel=0.01, uv_scale=0.08)
    # White perimeter & halfway markings
    lw = 0.35
    mz = z + 0.11
    lib.add_beveled_box("LineTop", (length, lw, 0.02), (0, width * 0.5, mz), p["white_line"], bevel=0.005)
    lib.add_beveled_box("LineBot", (length, lw, 0.02), (0, -width * 0.5, mz), p["white_line"], bevel=0.005)
    lib.add_beveled_box("LineLeft", (lw, width, 0.02), (-length * 0.5, 0, mz), p["white_line"], bevel=0.005)
    lib.add_beveled_box("LineRight", (lw, width, 0.02), (length * 0.5, 0, mz), p["white_line"], bevel=0.005)
    lib.add_beveled_box("LineHalf", (lw, width, 0.02), (0, 0, mz), p["white_line"], bevel=0.005)
    lib.add_torus("CenterCircle", 9.15, 0.22, (0, 0, mz), p["white_line"], major_seg=40, minor_seg=6)
    # Goal frames
    for sx in (-1, 1):
        gx = sx * length * 0.5
        for py in (-3.66, 3.66):
            lib.add_cylinder(f"Post_{sx}_{py}", 0.16, 0.16, 2.5, (gx, py, z + 1.25), p["white_line"], segments=10)
        lib.add_cylinder(f"Crossbar_{sx}", 0.16, 0.16, 7.5, (gx, 0, z + 2.48), p["white_line"], segments=10, rotation=(math.pi * 0.5, 0, 0))


def add_corner_floodlight(p, name: str, x: float, y: float, h: float = 34.0) -> None:
    lib.add_cylinder(f"{name}_mast", 1.15, 0.55, h, (x, y, h * 0.5), p["steel"], segments=12)
    ang = math.atan2(-y, -x)
    lib.add_beveled_box(f"{name}_head", (1.2, 6.2, 3.8), (x, y, h + 1.0), p["slate"], rotation=(0, 0.18, ang), bevel=0.1)
    lib.add_beveled_box(f"{name}_lamps", (0.4, 5.6, 3.2), (x * 0.985, y * 0.985, h + 0.9), p["led_cool"], rotation=(0, 0.18, ang), bevel=0.05)


# ---------------------------------------------------------------------------
# 1. COMMUNITY GROUND (Tier 1 — 12.5k open-corner municipal stadium)
# ---------------------------------------------------------------------------

def build_stadium_community() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    add_pitch(p)
    # Main West cantilevered stand (terracotta brick facade + sloped roof)
    lib.add_beveled_box("WestBase", (102, 16, 8.5), (0, -49, 4.25), p["terracotta"], bevel=0.12)
    lib.add_beveled_box("WestSeating", (98, 12, 5.8), (0, -44, 3.0), p["emerald"], rotation=(0.38, 0, 0), bevel=0.1)
    lib.add_beveled_box("WestRoof", (104, 19, 1.0), (0, -48, 11.2), p["steel"], rotation=(0.1, 0, 0), bevel=0.08)
    # Opposite East lower terrace + end terraces
    lib.add_beveled_box("EastTerrace", (94, 11, 5.2), (0, 46, 2.6), p["concrete"], rotation=(-0.32, 0, 0), bevel=0.1)
    for sx in (-1, 1):
        lib.add_beveled_box(f"EndTerrace_{sx}", (10, 58, 4.4), (sx * 64, 0, 2.2), p["concrete"], rotation=(0, -sx * 0.3, 0), bevel=0.1)
    for cx in (-60, 60):
        for cy in (-42, 42):
            add_corner_floodlight(p, f"Light_{cx}_{cy}", cx, cy, h=26.0)
    lib.add_dynamic_screen("screen_scoreboard_main", 14.0, 5.8, (64.0, 0, 12.5), (math.pi * 0.5, 0, math.pi * 0.5), frame_material=p["slate"])
    lib.add_socket("socket_tunnel_portal", (0, -39, 0.2), role="tunnel")
    return lib.save_and_export_asset(
        "gtex_stadium_community", "stadiums", OUT_DIR / "gtex_stadium_community.glb",
        used_in=["StadiumArenaEnvironment", "CampusBuilder3D"],
        extra_meta={"stadium_tier": 1, "capacity_archetype": 12500},
    )


# ---------------------------------------------------------------------------
# 2. REGIONAL ARENA (Tier 2 — 36k two-tier sweeping bowl)
# ---------------------------------------------------------------------------

def build_stadium_regional() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    add_pitch(p)
    lib.add_elliptic_ring("BowlTier1", 58, 41, 74, 55, 0, 2.2, 12.5, p["emerald"], segments=48)
    lib.add_elliptic_ring("VipGlassRing", 72, 53, 82, 62, 12.5, 16.5, 16.8, p["glass"], segments=48)
    lib.add_elliptic_ring("BowlTier2", 70, 51, 86, 65, 16.5, 17.8, 28.0, p["concrete"], segments=48)
    lib.add_elliptic_ring("RoofCanopy", 52, 37, 89, 68, 28.2, 29.5, 31.2, p["steel"], segments=48)
    for i in range(16):
        a = math.tau * i / 16.0
        lib.add_beam(f"RoofRib_{i}", (math.cos(a) * 88, math.sin(a) * 67, 1.0), (math.cos(a) * 85, math.sin(a) * 65, 33.5), 0.75, p["steel"])
    for sx in (-1, 1):
        lib.add_dynamic_screen(f"screen_scoreboard_{'w' if sx < 0 else 'e'}", 18.0, 6.5, (sx * 54, 0, 23.5), (math.pi * 0.5, 0, -sx * math.pi * 0.5), frame_material=p["slate"])
    lib.add_socket("socket_tunnel_portal", (0, -40, 0.2), role="tunnel")
    return lib.save_and_export_asset(
        "gtex_stadium_regional", "stadiums", OUT_DIR / "gtex_stadium_regional.glb",
        used_in=["StadiumArenaEnvironment", "CampusBuilder3D"],
        extra_meta={"stadium_tier": 2, "capacity_archetype": 36000},
    )


# ---------------------------------------------------------------------------
# 3. SOVEREIGN SUPER-ARENA (Tier 3 — 68k diagrid bowl + twin parabolic arches)
# ---------------------------------------------------------------------------

def build_stadium_sovereign() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    add_pitch(p)
    lib.add_beveled_box("PlazaPlinth", (208, 164, 1.2), (0, 0, -0.6), p["marble_dark"], bevel=0.2)
    lib.add_elliptic_ring("BowlLower", 57, 40, 74, 55, 0, 2.5, 13.5, p["emerald"], segments=64)
    lib.add_elliptic_ring("Skyboxes", 72, 53, 84, 64, 13.5, 18.2, 18.8, p["glass_dark"], segments=64)
    lib.add_elliptic_ring("BowlUpper", 72, 53, 94, 72, 18.5, 19.5, 34.0, p["slate"], segments=64)
    lib.add_elliptic_ring("CrownAccent", 92, 70, 96, 74, 31.5, 33.2, 33.6, p["emerald"], segments=64)
    lib.add_elliptic_ring("RoofOuter", 50, 35, 96, 74, 34.0, 35.8, 37.8, p["steel"], segments=64)
    lib.add_elliptic_ring("RoofInnerGlass", 46, 32, 51, 36, 34.8, 35.5, 35.9, p["glass"], segments=64)

    # Iconic twin sweeping cable-stayed arches anchored into concrete abutments on the plaza
    for sy in (-1, 1):
        steps = 20
        prev_pt = None
        for i in range(steps + 1):
            t = i / float(steps)
            ang = math.pi * t
            ax = -94 + 188 * t
            ay = sy * (48 + 10 * math.sin(ang))
            az = 0.0 + 58.0 * math.sin(ang) if i in (0, steps) else 22.0 + 38.0 * math.sin(ang)
            pt = (ax, ay, az)
            if prev_pt is not None:
                lib.add_beam(f"Arch_{sy}_{i}", prev_pt, pt, 1.45, p["steel"])
                if i % 2 == 0 and 1 < i < steps - 1:
                    lib.add_beam(f"Cable_{sy}_{i}", pt, (ax * 0.65, sy * 36.0, 35.2), 0.22, p["gold"])
            prev_pt = pt
        for sx in (-1, 1):
            lib.add_beveled_box(f"ArchPier_{sy}_{sx}", (6.5, 6.5, 6.0), (sx * 94, sy * 48, 3.0), p["slate"], bevel=0.3)

    lib.add_dynamic_screen("screen_jumbotron_w", 22.0, 7.5, (-51, 0, 29.0), (math.pi * 0.5, 0, -math.pi * 0.5), frame_material=p["gold"])
    lib.add_dynamic_screen("screen_jumbotron_e", 22.0, 7.5, (51, 0, 29.0), (math.pi * 0.5, 0, math.pi * 0.5), frame_material=p["gold"])
    lib.add_socket("socket_tunnel_portal", (0, -40, 0.2), role="tunnel")
    lib.add_camera_marker("camera_stadium_aerial", (128, -148, 72), (0, 0, 12), 40.0)
    return lib.save_and_export_asset(
        "gtex_stadium_sovereign", "stadiums", OUT_DIR / "gtex_stadium_sovereign.glb",
        used_in=["StadiumArenaEnvironment", "ClubTakeoverScene"],
        extra_meta={"stadium_tier": 3, "capacity_archetype": 68000},
    )


# ---------------------------------------------------------------------------
# 4. DISTINCT GOLDEN CHAMPIONSHIP STADIUM (Replaces byte-duplicate!)
# ---------------------------------------------------------------------------

def build_golden_stadium() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_cylinder("GoldCitadelPlinth", 104, 100, 2.0, (0, 0, -1.0), p["marble_dark"], segments=64)
    add_pitch(p, z=0.25)
    lib.add_elliptic_ring("GoldBowl", 56, 40, 80, 60, 0.2, 2.4, 21.0, p["marble_ivory"], segments=64)
    lib.add_elliptic_ring("GoldTrimLow", 78, 58, 84, 64, 10.5, 12.2, 12.6, p["gold"], segments=64)
    lib.add_elliptic_ring("GoldGlassCrown", 76, 56, 86, 66, 13.0, 20.0, 20.5, p["glass_dark"], segments=64)
    lib.add_elliptic_ring("GoldHaloRoof", 58, 42, 92, 70, 22.0, 24.5, 27.0, p["gold"], segments=64)

    # 12 Sculpted Golden Lotus Petals & Triumphal Obelisks (completely distinct silhouette!)
    for i in range(12):
        a = math.tau * i / 12.0
        px, py = math.cos(a) * 90, math.sin(a) * 69
        lib.add_beveled_box(
            f"LotusPetal_{i}", (10.5, 4.2, 26.0), (px, py, 17.0), p["gold"],
            rotation=(0.18 * math.sin(a), -0.18 * math.cos(a), a + math.pi * 0.5), bevel=0.45, smooth=True,
        )
        # Anchor ribs flush to outer petal top & inner halo roof rim (zero overhang into pitch opening!)
        lib.add_beam(
            f"CrownRib_{i}",
            (math.cos(a) * 89.0, math.sin(a) * 68.0, 29.6),
            (math.cos(a) * 59.0, math.sin(a) * 43.0, 27.1),
            0.65,
            p["led_amber"],
        )
    for sx in (-1, 1):
        for sy in (-1, 1):
            lib.add_cylinder(f"Obelisk_{sx}_{sy}", 2.6, 0.5, 44.0, (sx * 82, sy * 62, 22.0), p["gold"], segments=4)
            lib.add_uv_sphere(f"ObeliskBeacon_{sx}_{sy}", 1.8, (sx * 82, sy * 62, 45.2), p["led_warm"], segments=12, rings=8)

    lib.add_camera_marker("camera_golden_hero", (135, -145, 76), (0, 0, 14), 40.0)
    return lib.save_and_export_asset(
        "golden_stadium", "stadiums", lib.SHOWROOM_PUBLIC_DIR / "golden_stadium.glb",
        used_in=["CinematicGiftingEngine", "PrestigeShowroomScene"],
        extra_meta={"replaces_defect": "Replaced 3-way duplicate of arena_imperiale_stadium.glb"},
    )


def main() -> None:
    entries = [
        build_stadium_community(),
        build_stadium_regional(),
        build_stadium_sovereign(),
        build_golden_stadium(),
    ]
    lib.write_manifest_entries(MANIFEST_PATH, entries)


if __name__ == "__main__":
    main()
