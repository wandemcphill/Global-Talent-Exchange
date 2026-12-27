"""
GTEX Phase G — Blender 5.3.1 Luxury Collection & Gifting Hero Assets (`build_luxury_collection.py`)

Directly resolves verified repo defects & missing-asset gaps:
1. REPLACES `assets/showroom/royal_penthouse_box.glb` (previously byte-duplicate of dugout_shelter.glb!)
   with an authentic multi-level architectural Royal Penthouse & Skybox Residence.
2. REPLACES `assets/showroom/chronos_tourbillon_watch.glb` (previously 188 draw-call unoptimized mesh!)
   with a sculpted skeleton tourbillon wristwatch consolidated to <= 6 PBR materials.
3. REPLACES `assets/showroom/trophy_plinth.glb` (previously 48-tri primitive block!) with a sculpted
   fluted championship cup on an obsidian/brass pedestal.
4. Authors original GTEX hero assets filling every gifting gap:
   - `gtex_golden_boot.glb`
   - `gtex_keeper_gloves.glb`
   - `gtex_sovereign_crown.glb`
   - `gtex_tactics_board.glb`
   - `gtex_luxury_helicopter.glb`
   - `gtex_hypercar_showcase.glb`
   - `gtex_executive_jet.glb`
   - `gtex_superyacht_marina.glb`
   - `gtex_city_skyline.glb`

Run via:
  blender --background --python tools/blender/build_luxury_collection.py --python-exit-code 1
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gtex_blender_lib as lib  # noqa: E402

LUX_DIR = lib.WORLD_PUBLIC_DIR / "luxury"
MANIFEST_PATH = lib.WORLD_PUBLIC_DIR / "manifest.json"


# ---------------------------------------------------------------------------
# 1. ROYAL PENTHOUSE RESIDENCE & SKYBOX TERRACE (Replaces dugout duplicate!)
# ---------------------------------------------------------------------------

def build_royal_penthouse() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    # Travertine / ivory marble podium terrace
    lib.add_beveled_box("TerraceSlab", (14.0, 9.6, 0.36), (0, 0, 0.18), p["marble_ivory"], bevel=0.04)
    lib.add_beveled_box("TerraceTrim", (14.2, 9.8, 0.08), (0, 0, 0.34), p["gold"], bevel=0.015)

    # Infinity sky pool on south-front terrace
    lib.add_beveled_box("PoolBasin", (6.2, 2.4, 0.24), (-2.6, -3.1, 0.40), p["slate"], bevel=0.02)
    lib.add_beveled_box("PoolWater", (5.9, 2.1, 0.14), (-2.6, -3.1, 0.46), p["water"], bevel=0.01)

    # Lounge patio deck & loungers
    for i, lx in enumerate((2.2, 3.6, 5.0)):
        lib.add_beveled_box(f"Lounger_{i}", (0.78, 1.85, 0.26), (lx, -3.1, 0.49), p["fabric_cream"], bevel=0.04, smooth=True)
        lib.add_beveled_box(f"LoungerBack_{i}", (0.76, 0.56, 0.22), (lx, -2.42, 0.68), p["fabric_cream"], rotation=(0.45, 0, 0), bevel=0.04, smooth=True)

    # Perimeter glass balustrade
    lib.add_beveled_box("GlassRailFront", (13.8, 0.05, 1.05), (0, -4.72, 0.88), p["glass"], bevel=0.008)
    lib.add_beveled_box("GlassRailLeft", (0.05, 9.4, 1.05), (-6.92, 0, 0.88), p["glass"], bevel=0.008)
    lib.add_beveled_box("GlassRailRight", (0.05, 9.4, 1.05), (6.92, 0, 0.88), p["glass"], bevel=0.008)
    lib.add_beveled_box("RailCapFront", (13.9, 0.09, 0.05), (0, -4.72, 1.42), p["gold"], bevel=0.01)

    # Lower double-height living salon core (architectural rear wall + steel columns + glass facade)
    lib.add_beveled_box("RearWall", (12.6, 0.36, 5.6), (0, 4.1, 3.16), p["marble_dark"], bevel=0.03)
    lib.add_beveled_box("SideWallL", (0.34, 5.8, 5.6), (-6.12, 1.2, 3.16), p["concrete"], bevel=0.03)
    lib.add_beveled_box("SideWallR", (0.34, 5.8, 5.6), (6.12, 1.2, 3.16), p["concrete"], bevel=0.03)
    lib.add_beveled_box("FloorSlab2", (12.8, 6.2, 0.28), (0, 1.25, 3.30), p["marble_ivory"], bevel=0.03)
    lib.add_beveled_box("RoofCantilever", (14.6, 8.8, 0.42), (0, 0.2, 6.08), p["slate"], bevel=0.05)
    lib.add_beveled_box("RoofGoldFascia", (14.7, 8.9, 0.10), (0, 0.2, 6.28), p["gold"], bevel=0.02)
    lib.add_beveled_box("RoofSoffitLED", (13.2, 0.18, 0.05), (0, -3.55, 5.85), p["led_warm"], bevel=0.01)

    # Floor-to-ceiling glazing mullions
    for mx in (-5.0, -2.5, 0.0, 2.5, 5.0):
        lib.add_beveled_box(f"Mullion_{mx}", (0.14, 0.22, 5.6), (mx, -1.55, 3.16), p["steel"], bevel=0.015)
    lib.add_beveled_box("GlassFacadeLower", (12.0, 0.06, 2.85), (0, -1.52, 1.78), p["glass"], bevel=0.005)
    lib.add_beveled_box("GlassFacadeUpper", (12.0, 0.06, 2.45), (0, -1.52, 4.66), p["glass"], bevel=0.005)

    # Interior luxury salon sofa & marble dining suite visible through glass
    lib.add_beveled_box("SalonSofaBase", (3.8, 1.15, 0.42), (-2.4, 1.4, 0.58), p["leather_cognac"], bevel=0.06, smooth=True)
    lib.add_beveled_box("SalonSofaBack", (3.8, 0.30, 0.58), (-2.4, 1.9, 0.96), p["leather_cognac"], bevel=0.06, smooth=True)
    lib.add_beveled_box("CoffeeTable", (1.8, 1.0, 0.36), (-2.4, 0.1, 0.54), p["marble_dark"], bevel=0.03)
    lib.add_beveled_box("DiningTableTop", (3.2, 1.25, 0.10), (2.6, 1.2, 1.12), p["walnut"], bevel=0.025)
    for lx in (1.5, 3.7):
        lib.add_cylinder(f"DiningPed_{lx}", 0.14, 0.10, 0.72, (lx, 1.2, 0.72), p["gold"], segments=16)

    # Mezzanine floating staircase & plants
    for s in range(9):
        lib.add_beveled_box(f"Stair_{s}", (1.1, 0.34, 0.07), (0.0, 3.3 - s * 0.28, 0.65 + s * 0.30), p["walnut"], bevel=0.015)
    lib.add_potted_plant("PenthousePlantL", (-5.2, -3.2, 0.36), p["marble_dark"], p["foliage"], p["bark"], 1.15)
    lib.add_potted_plant("PenthousePlantR", (5.8, -0.5, 0.36), p["marble_dark"], p["foliage"], p["bark"], 1.1)

    # Upper penthouse skybox terrace screen & sofa
    lib.add_beveled_box("UpperBedCanopy", (3.2, 2.2, 0.44), (-2.6, 2.0, 3.66), p["fabric_cream"], bevel=0.05)
    lib.add_dynamic_screen("screen_penthouse_media", 3.6, 1.9, (0, 3.85, 2.1), (math.pi * 0.5, 0, 0), frame_material=p["gold"])
    lib.add_socket("socket_penthouse_owner", (0, -0.8, 0.36), role="owner")
    lib.add_door_portal("door_penthouse_entry", 1.8, 2.4, (0, -1.55, 0.36), (0, 0, 0), p["steel"], p["glass_dark"], p["gold"], target_room="penthouse_interior")
    lib.add_hotspot("hotspot_penthouse_terrace", (-2.6, -3.1, 1.1), "inspect_interior", "Sky Pool Terrace")
    lib.add_camera_marker("camera_penthouse_hero", (13.5, -13.5, 6.2), (0, 0, 2.8), 38.0)

    return lib.save_and_export_asset(
        "royal_penthouse_box", "luxury", lib.SHOWROOM_PUBLIC_DIR / "royal_penthouse_box.glb",
        used_in=["PrestigeShowroomScene", "CinematicGiftingEngine", "Showroom"],
        extra_meta={"replaces_defect": "Replaced byte-duplicate of dugout_shelter.glb"},
        ground_to_z_zero=True,
    )


# ---------------------------------------------------------------------------
# 2. CHRONOS TOURBILLON WATCH (Consolidated <= 6 PBR materials, replaces 188-mat!)
# ---------------------------------------------------------------------------

def build_tourbillon_watch() -> dict[str, Any]:
    lib.clear_all_objects()
    # Strict 6-material budget!
    m_gold = lib.get_or_create_material("Watch_Gold", (0.91, 0.72, 0.28, 1.0), 0.96, 0.16, coat_weight=0.35)
    m_titanium = lib.get_or_create_material("Watch_Titanium", (0.28, 0.31, 0.36, 1.0), 0.92, 0.24)
    m_dial = lib.get_or_create_material("Watch_EmeraldDial", (0.02, 0.16, 0.12, 1.0), 0.72, 0.22, coat_weight=0.75)
    m_crystal = lib.get_or_create_material("Watch_SapphireCrystal", (0.85, 0.92, 0.98, 1.0), 0.08, 0.03, alpha=0.22, coat_weight=1.0)
    m_leather = lib.get_or_create_material("Watch_LeatherStrap", (0.07, 0.06, 0.06, 1.0), 0.05, 0.44, texture_pattern="leather", texture_color_b=(0.03, 0.03, 0.03))
    m_lume = lib.get_or_create_material("Watch_LumeAccent", (0.18, 0.92, 0.68, 1.0), 0.2, 0.22, emission=(0.18, 0.92, 0.68), emission_strength=1.6)

    # Display tilt wrapper so watch reads heroically upright on turntable
    root = lib.add_empty_marker("watch_hero_pivot", (0, 0, 1.15), rotation=(math.pi * 0.36, 0, 0.18))

    # Case body (chamfered octagonal-round luxury case)
    case = lib.add_lathe(
        "WatchCase",
        [(0.72, -0.18), (0.84, -0.16), (0.90, -0.06), (0.90, 0.10), (0.83, 0.19), (0.76, 0.19), (0.76, 0.02), (0.72, -0.10)],
        (0, 0, 0), m_gold, segments=48,
    )
    case.parent = root

    # Bezel & fluted screw accents
    bezel = lib.add_torus("WatchBezel", 0.80, 0.065, (0, 0, 0.175), m_titanium, major_seg=48, minor_seg=14)
    bezel.parent = root
    for i in range(8):
        a = math.tau * i / 8.0
        scr = lib.add_cylinder(f"BezelScrew_{i}", 0.028, 0.028, 0.035, (math.cos(a) * 0.80, math.sin(a) * 0.80, 0.228), m_gold, segments=10)
        scr.parent = root

    # Dial & inner chapter ring
    dial = lib.add_cylinder("WatchDial", 0.74, 0.74, 0.04, (0, 0, 0.05), m_dial, segments=48)
    dial.parent = root
    for i in range(12):
        a = math.tau * i / 12.0
        if i == 6:
            continue  # Leave window for flying tourbillon!
        marker = lib.add_beveled_box(
            f"Index_{i}", (0.045, 0.13, 0.026),
            (math.cos(a) * 0.62, math.sin(a) * 0.62, 0.095),
            m_lume if i in (0, 3, 9) else m_gold,
            rotation=(0, 0, a + math.pi * 0.5), bevel=0.006,
        )
        marker.parent = root

    # Sculpted flying tourbillon cage at 6 o'clock (addressable node for runtime spin!)
    cage = lib.add_empty_marker("socket_tourbillon_cage", (0.0, -0.34, 0.09))
    cage.parent = root
    cage_ring = lib.add_torus("TourbillonOuter", 0.18, 0.018, (0, 0, 0), m_gold, major_seg=28, minor_seg=8)
    cage_ring.parent = cage
    balance = lib.add_torus("TourbillonBalance", 0.125, 0.013, (0, 0, 0.02), m_titanium, major_seg=24, minor_seg=8)
    balance.parent = cage
    for i in range(3):
        a = math.tau * i / 3.0
        spoke = lib.add_beam(f"TourbillonSpoke_{i}", (0, 0, 0.015), (math.cos(a) * 0.18, math.sin(a) * 0.18, 0.015), 0.012, m_gold)
        spoke.parent = cage
    jewel = lib.add_uv_sphere("TourbillonCore", 0.032, (0, 0, 0.025), m_lume, segments=12, rings=8)
    jewel.parent = cage

    # Skeleton hands
    hour_hand = lib.add_beveled_box("HandHour", (0.055, 0.42, 0.018), (0.11, 0.16, 0.125), m_gold, rotation=(0, 0, -0.62), bevel=0.005)
    min_hand = lib.add_beveled_box("HandMin", (0.038, 0.58, 0.018), (-0.16, 0.18, 0.145), m_lume, rotation=(0, 0, 0.72), bevel=0.004)
    pinion = lib.add_cylinder("HandPinion", 0.048, 0.048, 0.06, (0, 0, 0.135), m_titanium, segments=16)
    for h in (hour_hand, min_hand, pinion):
        h.parent = root

    # Domed sapphire crystal
    crystal = lib.add_uv_sphere("SapphireCrystal", 0.75, (0, 0, 0.13), m_crystal, scale=(1.0, 1.0, 0.18), segments=36, rings=12)
    crystal.parent = root

    # Fluted crown & guards
    crown = lib.add_cylinder("Crown", 0.115, 0.105, 0.16, (0.98, 0, 0.01), m_gold, segments=20, rotation=(0, math.pi * 0.5, 0), bevel=0.015)
    crown.parent = root

    # Curved integrated lugs & clean upper/lower watch strap bands BEHIND case (zero dial clipping!)
    for sy in (-1, 1):
        for sx in (-0.36, 0.36):
            lug = lib.add_beveled_box(f"Lug_{sx}_{sy}", (0.14, 0.38, 0.19), (sx, sy * 0.92, -0.02), m_gold, rotation=(-sy * 0.28, 0, 0), bevel=0.025)
            lug.parent = root
    for sy in (-1, 1):
        # Upper & lower strap segments curving backward away from the crystal
        seg1 = lib.add_beveled_box(f"StrapA_{sy}", (0.76, 0.72, 0.085), (0, sy * 1.18, -0.22), m_leather, rotation=(-sy * 0.72, 0, 0), bevel=0.025, smooth=True)
        seg2 = lib.add_beveled_box(f"StrapB_{sy}", (0.72, 0.85, 0.080), (0, sy * 1.32, -0.82), m_leather, rotation=(-sy * 1.38, 0, 0), bevel=0.022, smooth=True)
        seg1.parent = root
        seg2.parent = root
    clasp = lib.add_beveled_box("StrapClasp", (0.78, 0.22, 0.10), (0, 0, -1.26), m_titanium, bevel=0.018)
    clasp.parent = root
    back_strap = lib.add_beveled_box("StrapBackJoin", (0.72, 2.35, 0.075), (0, 0, -1.20), m_leather, bevel=0.022, smooth=True)
    back_strap.parent = root

    # Minimal obsidian stand cushion
    stand = lib.add_cylinder("WatchPlinth", 0.95, 0.88, 0.18, (0, 0, 0.09), m_titanium, segments=32, bevel=0.02)
    lib.add_socket("socket_watch_center", (0, 0, 1.15), role="hero")
    lib.add_camera_marker("camera_watch_dial", (1.6, -3.4, 2.2), (0, 0, 1.15), 32.0)

    return lib.save_and_export_asset(
        "chronos_tourbillon_watch", "luxury", lib.SHOWROOM_PUBLIC_DIR / "chronos_tourbillon_watch.glb",
        used_in=["PrestigeShowroomScene", "CinematicGiftingEngine", "Showroom"],
        extra_meta={"replaces_defect": "Consolidated 188 materials -> 6 PBR materials"},
        ground_to_z_zero=True,
    )


# ---------------------------------------------------------------------------
# 3. SCULPTED CHAMPIONSHIP TROPHY & PLINTH (Replaces 48-tri primitive!)
# ---------------------------------------------------------------------------

def build_championship_trophy() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    # Stepped obsidian marble & brass pedestal
    lib.add_cylinder("PlinthBase", 0.76, 0.72, 0.16, (0, 0, 0.08), p["marble_dark"], segments=32, bevel=0.015)
    lib.add_cylinder("PlinthCol", 0.56, 0.50, 0.92, (0, 0, 0.62), p["marble_dark"], segments=32, bevel=0.015)
    lib.add_cylinder("PlinthCollarBot", 0.59, 0.59, 0.05, (0, 0, 0.18), p["gold"], segments=32)
    lib.add_cylinder("PlinthCollarTop", 0.54, 0.54, 0.07, (0, 0, 1.10), p["gold"], segments=32)
    lib.add_beveled_box("PlinthPlaque", (0.52, 0.04, 0.24), (0, -0.52, 0.66), p["gold"], bevel=0.008)

    # Sculpted golden championship cup
    cup = lib.add_lathe(
        "ChampionshipCup",
        [
            (0.32, 1.14), (0.30, 1.24), (0.19, 1.32), (0.12, 1.48),
            (0.16, 1.62), (0.11, 1.72), (0.28, 1.98), (0.44, 2.38),
            (0.49, 2.66), (0.45, 2.72), (0.39, 2.70), (0.34, 2.32), (0.18, 1.88),
        ],
        (0, 0, 0), p["gold"], segments=40,
    )
    # Fluted ornamental waist ribs
    for i in range(12):
        a = math.tau * i / 12.0
        lib.add_beam(f"Flute_{i}", (math.cos(a) * 0.19, math.sin(a) * 0.19, 1.84), (math.cos(a) * 0.44, math.sin(a) * 0.44, 2.52), 0.022, p["gold"])
    # Twin winged sculptural handles swept via smooth connected curve segments
    for sx in (-1, 1):
        # Smooth S-winged cup handle from waist (0.29, 1.98) bowing out to (0.76, 2.38) and into rim (0.45, 2.66)
        ctrl = [
            (sx * 0.25, 0.0, 1.98),
            (sx * 0.72, 0.0, 2.02),
            (sx * 0.80, 0.0, 2.62),
            (sx * 0.43, 0.0, 2.62),
        ]
        segs = 14
        pts = []
        for s in range(segs + 1):
            t = s / float(segs)
            u = 1.0 - t
            x = (u**3)*ctrl[0][0] + 3*(u**2)*t*ctrl[1][0] + 3*u*(t**2)*ctrl[2][0] + (t**3)*ctrl[3][0]
            z = (u**3)*ctrl[0][2] + 3*(u**2)*t*ctrl[1][2] + 3*u*(t**2)*ctrl[2][2] + (t**3)*ctrl[3][2]
            pts.append((x, 0.0, z))
        for s in range(segs):
            # Subtle tapering thickness from graceful mid-handle to sturdy rim/waist mounts
            t_mid = (s + 0.5) / float(segs)
            rad = 0.032 + 0.012 * math.sin(math.pi * t_mid)
            lib.add_beam(f"CupHandle_{sx}_{s}", pts[s], pts[s + 1], rad, p["gold"])
            lib.add_uv_sphere(f"CupHandleJoint_{sx}_{s}", rad * 0.99, pts[s], p["gold"], segments=10, rings=8)
    # Crown globe finial
    finial = lib.add_uv_sphere("CupFinialBase", 0.11, (0, 0, 2.75), p["steel"], segments=18, rings=12)
    finial.scale = Vector((1.0, 1.0, 0.85))
    lib.add_socket("socket_trophy", (0, 0, 1.14), role="trophy")
    lib.add_camera_marker("camera_trophy_hero", (2.6, -4.4, 2.4), (0, 0, 1.65), 34.0)

    return lib.save_and_export_asset(
        "trophy_plinth", "luxury", lib.SHOWROOM_PUBLIC_DIR / "trophy_plinth.glb",
        used_in=["CeremonyScene", "CinematicGiftingEngine", "PrestigeShowroomScene"],
        extra_meta={"replaces_defect": "Replaced 48-tri primitive plinth with sculpted GTEX championship cup"},
        ground_to_z_zero=True,
    )


# ---------------------------------------------------------------------------
# 4. GOLDEN BOOT, KEEPER GLOVES, SOVEREIGN CROWN, TACTICS BOARD
# ---------------------------------------------------------------------------

def build_golden_boot() -> dict[str, Any]:
    import bmesh

    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_cylinder("BootPlinth", 0.82, 0.78, 0.24, (0, 0, 0.12), p["marble_dark"], segments=32, bevel=0.02)
    lib.add_cylinder("BootTrim", 0.80, 0.80, 0.04, (0, 0, 0.25), p["gold"], segments=32)

    # Sculpted continuous lofted football boot upper (zero overlapping-sphere seam!)
    boot_pts = [(-0.48, -0.14), (0.34, -0.15), (0.56, -0.05), (0.56, 0.05), (0.34, 0.15), (-0.48, 0.14), (-0.54, 0.0)]
    lib.add_extruded_polygon("BootSole", boot_pts, 0.055, (0, 0, 0.36), p["carbon"], bevel=0.015, smooth=True)

    # Cross-sections: (x, z_center, half_width_y, half_height_z_top, half_height_z_bot)
    sections = [
        (-0.50, 0.62, 0.095, 0.22, 0.18),   # rounded heel counter
        (-0.40, 0.64, 0.132, 0.25, 0.23),   # heel cup / collar base
        (-0.26, 0.56, 0.138, 0.20, 0.18),   # midfoot arch
        (-0.08, 0.52, 0.145, 0.17, 0.14),   # lower instep
        (0.12, 0.48, 0.152, 0.135, 0.105),  # forefoot flex zone
        (0.32, 0.45, 0.148, 0.105, 0.075),  # vamp curve
        (0.48, 0.425, 0.115, 0.072, 0.050), # sleek toebox
        (0.565, 0.415, 0.052, 0.036, 0.028),# tapered toe tip
    ]
    bm = bmesh.new()
    ring_seg = 24
    rings = []
    for x, zc, ry, rzt, rzb in sections:
        ring = []
        for s in range(ring_seg):
            a = math.tau * s / ring_seg
            ca, sa = math.cos(a), math.sin(a)
            y = ca * ry
            rz = rzt if sa >= 0 else rzb
            z = zc + sa * rz
            # Slightly flatten underside to seat flush on soleplate
            if sa < 0:
                z = max(z, 0.375)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(ring_seg):
            sn = (s + 1) % ring_seg
            bm.faces.new((r0[s], r1[s], r1[sn], r0[sn]))
    bm.faces.new(reversed(rings[0]))
    bm.faces.new(rings[-1])
    lib.finalize_bmesh(bm, "BootUpperLoft", p["gold"], smooth=True, uv_scale=1.2)

    # Lace panel & crisp metallic cuff
    lib.add_beveled_box("BootLaceRidge", (0.34, 0.085, 0.042), (0.04, 0, 0.635), p["carbon"], rotation=(0, 0.25, 0), bevel=0.014, smooth=True)
    lib.add_cylinder("BootHeelCollar", 0.132, 0.118, 0.18, (-0.36, 0, 0.80), p["gold"], segments=24, rotation=(0, -0.10, 0))
    lib.add_torus("BootCollarTrim", 0.118, 0.022, (-0.37, 0, 0.89), p["gold"], major_seg=24, minor_seg=10)
    for sx, sy in ((-0.38, -0.08), (-0.38, 0.08), (-0.18, -0.09), (-0.18, 0.09), (0.14, -0.09), (0.14, 0.09), (0.36, -0.07), (0.36, 0.07)):
        lib.add_cylinder(f"Stud_{sx}_{sy}", 0.016, 0.024, 0.08, (sx, sy, 0.30), p["gold"], segments=10)
    lib.add_cylinder("BootMount", 0.042, 0.042, 0.18, (0, 0, 0.28), p["steel"], segments=14)
    lib.add_socket("socket_golden_boot", (0, 0, 0.27), role="award")
    return lib.save_and_export_asset(
        "gtex_golden_boot", "luxury", LUX_DIR / "gtex_golden_boot.glb",
        used_in=["CinematicGiftingEngine", "PrestigeShowroomScene"], ground_to_z_zero=True,
    )


def build_keeper_gloves() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_beveled_box("GlovePlinth", (1.45, 0.72, 0.20), (0, 0, 0.10), p["marble_dark"], bevel=0.025)
    lib.add_beveled_box("GloveTrim", (1.48, 0.75, 0.03), (0, 0, 0.20), p["gold"], bevel=0.008)

    for sgn, label in ((-1.0, "L"), (1.0, "R")):
        gx = sgn * 0.34
        lib.add_cylinder(f"Stand_{label}", 0.032, 0.028, 0.40, (gx, 0, 0.40), p["steel"], segments=12)
        lib.add_beveled_box(f"Palm_{label}", (0.30, 0.11, 0.36), (gx, 0, 0.74), p["medical_white"], rotation=(0.12, 0, sgn * 0.10), bevel=0.05, segments=3, smooth=True)
        lib.add_beveled_box(f"Strap_{label}", (0.28, 0.13, 0.12), (gx, 0.01, 0.52), p["slate"], rotation=(0.12, 0, sgn * 0.10), bevel=0.025, smooth=True)
        lib.add_beveled_box(f"StrapGold_{label}", (0.22, 0.03, 0.05), (gx, -0.055, 0.52), p["gold"], rotation=(0.12, 0, sgn * 0.10), bevel=0.008)
        for fi, fx in enumerate((-0.108, -0.038, 0.036, 0.106)):
            flen = (0.20, 0.25, 0.24, 0.18)[fi]
            # Seat gold rounded fingertip cleanly over cylinder end (0.0305 > 0.026) to avoid z-fighting!
            lib.add_cylinder(f"Finger_{label}_{fi}", 0.031, 0.025, flen, (gx + fx, -0.022, 0.94 + flen * 0.38), p["medical_white"], segments=16, rotation=(0.16, 0, sgn * 0.06))
            lib.add_uv_sphere(f"Tip_{label}_{fi}", 0.0305, (gx + fx, -0.038, 0.94 + flen * 0.84), p["gold"], segments=14, rings=10)
            lib.add_uv_sphere(f"Knuckle_{label}_{fi}", 0.032, (gx + fx, -0.010, 0.92), p["medical_white"], segments=12, rings=8)
        t_base = (gx - sgn * 0.135, -0.010, 0.67)
        t_tip = (gx - sgn * 0.255, -0.040, 0.84)
        lib.add_beam(f"Thumb_{label}", t_base, t_tip, 0.033, p["gold"])
        lib.add_uv_sphere(f"ThumbBase_{label}", 0.036, t_base, p["medical_white"], segments=12, rings=8)
        lib.add_uv_sphere(f"ThumbTip_{label}", 0.0345, t_tip, p["gold"], segments=14, rings=10)

    lib.add_socket("socket_keeper_gloves", (0, 0, 0.21), role="award")
    return lib.save_and_export_asset(
        "gtex_keeper_gloves", "luxury", LUX_DIR / "gtex_keeper_gloves.glb",
        used_in=["CinematicGiftingEngine", "PrestigeShowroomScene"], ground_to_z_zero=True,
    )


def build_sovereign_crown() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_cylinder("CrownPlinth", 0.78, 0.74, 0.20, (0, 0, 0.10), p["marble_dark"], segments=32, bevel=0.02)
    lib.add_uv_sphere("CrownVelvet", 0.44, (0, 0, 0.54), p["carpet_navy"], scale=(1.0, 1.0, 0.78), segments=24, rings=14)
    band = lib.add_torus("CrownBand", 0.46, 0.085, (0, 0, 0.36), p["gold"], major_seg=40, minor_seg=14)
    for i in range(8):
        a = math.tau * i / 8.0
        px, py = math.cos(a) * 0.46, math.sin(a) * 0.46
        # Sculpted imperial arch
        lib.add_beam(f"CrownArchA_{i}", (px, py, 0.44), (px * 0.85, py * 0.85, 0.82), 0.032, p["gold"])
        lib.add_beam(f"CrownArchB_{i}", (px * 0.85, py * 0.85, 0.82), (0, 0, 0.98), 0.028, p["gold"])
        gem = lib.add_uv_sphere(f"CrownGem_{i}", 0.048, (math.cos(a) * 0.54, math.sin(a) * 0.54, 0.36), p["emerald"] if i % 2 == 0 else p["led_cool"], scale=(0.6, 1.0, 1.0), segments=10, rings=8)
        lib.add_uv_sphere(f"FinialOrb_{i}", 0.042, (px * 1.02, py * 1.02, 0.52), p["gold"], segments=12, rings=8)
    lib.add_uv_sphere("CrownTopOrb", 0.095, (0, 0, 1.04), p["gold"], segments=18, rings=12)
    lib.add_socket("socket_crown", (0, 0, 0.22), role="award")
    return lib.save_and_export_asset(
        "gtex_sovereign_crown", "luxury", LUX_DIR / "gtex_sovereign_crown.glb",
        used_in=["CinematicGiftingEngine", "PrestigeShowroomScene"], ground_to_z_zero=True,
    )


def build_tactics_board() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    for sx in (-0.95, 0.95):
        lib.add_beveled_box(f"Leg_{sx}", (0.08, 0.72, 0.08), (sx, 0.08, 0.05), p["steel"], bevel=0.015)
        lib.add_beam(f"Upright_{sx}", (sx, 0.16, 0.08), (sx, 0.18, 2.04), 0.036, p["steel"])
    lib.add_beveled_box("BoardBacking", (2.16, 0.09, 1.38), (0, 0.12, 1.38), p["slate"], bevel=0.02)
    lib.add_beveled_box("BoardTrim", (2.24, 0.11, 0.06), (0, 0.12, 2.08), p["gold"], bevel=0.012)
    lib.add_beveled_box("MarkerTray", (1.65, 0.18, 0.05), (0, -0.02, 0.68), p["steel"], bevel=0.01)
    lib.add_dynamic_screen("screen_tactics_gift", 1.96, 1.18, (0, 0.065, 1.38), (math.pi * 0.5, 0, 0), frame_material=p["steel"])
    # Magnetic formation pucks hovering on display surface
    for i, (px, pz) in enumerate(((-0.55, 1.38), (-0.2, 1.15), (-0.2, 1.62), (0.18, 1.38), (0.58, 1.25), (0.58, 1.52))):
        lib.add_cylinder(f"Puck_{i}", 0.042, 0.042, 0.025, (px, 0.05, pz), p["emerald"] if i < 3 else p["gold"], segments=14, rotation=(math.pi * 0.5, 0, 0))
    return lib.save_and_export_asset(
        "gtex_tactics_board", "luxury", LUX_DIR / "gtex_tactics_board.glb",
        used_in=["CinematicGiftingEngine", "ManagerArrivalScene"], ground_to_z_zero=True,
    )


# ---------------------------------------------------------------------------
# 5. LUXURY VEHICLES, AVIATION, YACHT & SKYLINE
# ---------------------------------------------------------------------------

def build_luxury_helicopter() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    # Sculpted twin-turbine VIP fuselage
    body = lib.add_uv_sphere("HeliFuselage", 1.25, (0, -0.2, 1.55), p["car_paint_obsidian"], scale=(0.92, 2.35, 0.88), segments=32, rings=18)
    gold_stripe = lib.add_beveled_box("HeliStripe", (2.18, 3.8, 0.14), (0, -0.2, 1.48), p["gold"], bevel=0.03)
    canopy = lib.add_uv_sphere("HeliCanopy", 1.05, (0, -1.65, 1.72), p["glass_dark"], scale=(0.92, 1.28, 0.80), segments=28, rings=14)
    cowling = lib.add_uv_sphere("TurbineCowling", 0.72, (0, 0.4, 2.55), p["titanium"], scale=(0.98, 2.15, 0.58), segments=24, rings=12)

    # Tail boom, horizontal stabilizer & vertical fin
    lib.add_cylinder("TailBoom", 0.56, 0.24, 5.2, (0, 3.6, 1.92), p["car_paint_obsidian"], segments=22, rotation=(math.pi * 0.5 + 0.08, 0, 0))
    lib.add_beveled_box("TailFin", (0.16, 1.05, 1.85), (0, 6.2, 2.48), p["car_paint_emerald"], rotation=(0.35, 0, 0), bevel=0.04)
    lib.add_beveled_box("TailHStab", (2.6, 0.52, 0.10), (0, 5.3, 2.02), p["gold"], bevel=0.025)
    tail_rotor = lib.add_torus("FenestronShroud", 0.48, 0.09, (0, 6.25, 2.15), p["titanium"], rotation=(0, math.pi * 0.5, 0), major_seg=28, minor_seg=10)

    # Main 4-blade rotor pivot (animated in Three.js!)
    rotor_hub = lib.add_socket("socket_main_rotor", (0, 0.05, 3.05), role="rotor")
    mast = lib.add_cylinder("RotorMast", 0.14, 0.12, 0.58, (0, 0, -0.22), p["steel"], segments=16)
    mast.parent = rotor_hub
    for i in range(4):
        a = math.tau * i / 4.0
        blade = lib.add_beveled_box(f"Blade_{i}", (0.28, 4.9, 0.045), (math.sin(a) * 2.55, math.cos(a) * 2.55, 0.05), p["carbon"], rotation=(0, 0, -a), bevel=0.012)
        blade.parent = rotor_hub

    # Landing skids & struts
    for sx in (-1.08, 1.08):
        lib.add_cylinder(f"Skid_{sx}", 0.075, 0.075, 4.6, (sx, -0.1, 0.10), p["titanium"], segments=14, rotation=(math.pi * 0.5, 0, 0))
        lib.add_beam(f"StrutF_{sx}", (sx, -1.0, 0.14), (sx * 0.72, -0.8, 0.96), 0.06, p["steel"])
        lib.add_beam(f"StrutR_{sx}", (sx, 0.95, 0.14), (sx * 0.72, 0.8, 0.96), 0.06, p["steel"])

    lib.add_door_portal("door_helicopter_cabin", 1.1, 1.35, (1.06, -0.15, 0.95), (0, 0, -math.pi * 0.5), p["titanium"], p["glass_dark"], p["gold"], target_room="cabin_interior")
    lib.add_camera_marker("camera_heli_hero", (6.5, -8.5, 3.2), (0, 0.5, 1.6), 38.0)

    return lib.save_and_export_asset(
        "gtex_luxury_helicopter", "luxury", LUX_DIR / "gtex_luxury_helicopter.glb",
        used_in=["PrestigeShowroomScene", "CinematicGiftingEngine", "Showroom"], ground_to_z_zero=True,
    )


def build_hypercar_showcase() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    # Sculpted low-slung mid-engine chassis
    chassis = lib.add_beveled_box("Chassis", (1.98, 4.46, 0.56), (0, 0, 0.50), p["car_paint_emerald"], bevel=0.14, segments=3, smooth=True)
    splitter = lib.add_beveled_box("FrontSplitter", (2.02, 0.65, 0.07), (0, -2.06, 0.19), p["carbon"], bevel=0.02)
    diffuser = lib.add_beveled_box("RearDiffuser", (1.88, 0.52, 0.24), (0, 2.04, 0.27), p["carbon"], bevel=0.03)
    canopy = lib.add_uv_sphere("CabinCanopy", 0.96, (0, -0.18, 0.94), p["glass_dark"], scale=(0.88, 1.48, 0.56), segments=28, rings=14)
    engine_deck = lib.add_beveled_box("EngineDeck", (1.18, 1.35, 0.22), (0, 1.15, 0.86), p["carbon"], rotation=(-0.12, 0, 0), bevel=0.05)

    # Swan-neck rear aero wing
    lib.add_beveled_box("RearWing", (1.94, 0.42, 0.055), (0, 2.04, 1.18), p["carbon"], rotation=(0.12, 0, 0), bevel=0.015)
    for sx in (-0.42, 0.42):
        lib.add_beveled_box(f"WingPylon_{sx}", (0.04, 0.24, 0.36), (sx, 1.98, 0.98), p["gold"], bevel=0.008)

    # Headlights & LED taillight bar
    for sx in (-0.68, 0.68):
        lib.add_beveled_box(f"Headlight_{sx}", (0.42, 0.26, 0.06), (sx, -2.02, 0.62), p["led_cool"], bevel=0.015)
    lib.add_beveled_box("TailLightBar", (1.76, 0.08, 0.07), (0, 2.22, 0.68), p["led_amber"], bevel=0.015)

    # 4 sculpted wheels with alloys & brake calipers
    for label, wx, wy in (("FL", -0.96, -1.32), ("FR", 0.96, -1.32), ("RL", -0.98, 1.34), ("RR", 0.98, 1.34)):
        tire = lib.add_torus(f"Tire_{label}", 0.27, 0.115, (wx, wy, 0.37), p["rubber"], rotation=(0, math.pi * 0.5, 0), major_seg=28, minor_seg=12)
        rim = lib.add_cylinder(f"Rim_{label}", 0.25, 0.25, 0.18, (wx, wy, 0.37), p["gold"], segments=20, rotation=(0, math.pi * 0.5, 0))
        disc = lib.add_cylinder(f"Brake_{label}", 0.18, 0.18, 0.04, (wx * 0.92, wy, 0.37), p["steel"], segments=16, rotation=(0, math.pi * 0.5, 0))

    lib.add_socket("socket_cockpit_interior", (0, -0.15, 0.85), role="interior")
    lib.add_hotspot("hotspot_hypercar_door", (1.02, -0.25, 0.62), "inspect_interior", "Cockpit Interior")
    lib.add_camera_marker("camera_hypercar_hero", (4.6, -5.2, 1.85), (0, 0, 0.65), 34.0)

    return lib.save_and_export_asset(
        "gtex_hypercar_showcase", "luxury", LUX_DIR / "gtex_hypercar_showcase.glb",
        used_in=["PrestigeShowroomScene", "CinematicGiftingEngine"], ground_to_z_zero=True,
    )


def build_executive_jet() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    # Smooth intercontinental fuselage
    fuselage = lib.add_lathe(
        "JetFuselage",
        [
            (0.08, -7.8), (0.58, -7.1), (1.08, -5.8), (1.28, -4.0),
            (1.28, 3.2), (1.12, 5.4), (0.65, 7.6), (0.14, 9.2),
        ],
        (0, 0, 2.35), p["car_paint_pearl"], segments=36, rotation=(-math.pi * 0.5, 0, 0),
    )
    lib.add_cylinder("FuselageStripe", 1.30, 1.30, 7.6, (0, -0.2, 2.28), p["gold"], segments=32, rotation=(math.pi * 0.5, 0, 0))
    # Cockpit glazing & cabin windows
    cockpit = lib.add_uv_sphere("JetCockpitGlass", 0.96, (0, -5.8, 2.72), p["glass_dark"], scale=(0.98, 1.25, 0.62), segments=24, rings=12)
    for i in range(7):
        wy = -3.4 + i * 0.95
        for sx in (-1.22, 1.22):
            lib.add_uv_sphere(f"Win_{sx}_{i}", 0.16, (sx, wy, 2.55), p["glass_dark"], scale=(0.35, 1.15, 0.85), segments=10, rings=8)

    # Swept wings + winglets + twin aft nacelles + T-tail
    for sx in (-1.0, 1.0):
        wing = lib.add_extruded_polygon(
            f"Wing_{sx}",
            [(sx * 0.8, -1.6), (sx * 8.4, 2.4), (sx * 8.4, 3.3), (sx * 0.8, 1.4)],
            0.22, (0, 0, 1.85), p["car_paint_pearl"], bevel=0.05, smooth=True,
        )
        winglet = lib.add_beveled_box(f"Winglet_{sx}", (0.14, 1.05, 1.55), (sx * 8.35, 3.05, 2.65), p["car_paint_emerald"], rotation=(0.24, -sx * 0.25, 0), bevel=0.03)
        nacelle = lib.add_cylinder(f"Engine_{sx}", 0.62, 0.56, 3.4, (sx * 1.95, 3.2, 2.75), p["titanium"], segments=24, rotation=(math.pi * 0.5, 0, 0), bevel=0.04)
        pylon = lib.add_beveled_box(f"Pylon_{sx}", (0.95, 0.9, 0.16), (sx * 1.4, 3.2, 2.65), p["steel"], bevel=0.02)

    lib.add_beveled_box("TailFin", (0.28, 2.8, 3.4), (0, 7.6, 4.15), p["car_paint_emerald"], rotation=(0.32, 0, 0), bevel=0.06)
    lib.add_beveled_box("TailPlane", (5.8, 1.45, 0.18), (0, 8.2, 5.75), p["car_paint_pearl"], bevel=0.04)

    # Landing gear struts & tires
    for lx, ly in ((0, -5.2), (-2.1, 0.8), (2.1, 0.8)):
        lib.add_cylinder(f"GearStrut_{lx}", 0.085, 0.085, 1.45, (lx, ly, 0.95), p["steel"], segments=12)
        lib.add_cylinder(f"GearWheel_{lx}", 0.34, 0.34, 0.24, (lx, ly, 0.34), p["rubber"], segments=18, rotation=(0, math.pi * 0.5, 0))

    lib.add_door_portal("door_jet_cabin", 0.9, 1.65, (-1.24, -4.1, 1.55), (0, 0, math.pi * 0.5), p["titanium"], p["car_paint_pearl"], p["gold"], target_room="jet_cabin")
    lib.add_camera_marker("camera_jet_hero", (14.0, -16.0, 5.2), (0, 0, 2.4), 36.0)
    return lib.save_and_export_asset(
        "gtex_executive_jet", "luxury", LUX_DIR / "gtex_executive_jet.glb",
        used_in=["PrestigeShowroomScene", "CinematicGiftingEngine"], ground_to_z_zero=True,
    )


def build_superyacht_marina() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    # Sculpted 3-deck hull
    hull_pts = [(-2.6, 8.8), (2.6, 8.8), (3.1, 1.5), (2.2, -5.8), (0.0, -9.6), (-2.2, -5.8), (-3.1, 1.5)]
    lib.add_extruded_polygon("YachtHull", hull_pts, 1.85, (0, 0, 0.95), p["car_paint_obsidian"], bevel=0.14, smooth=True)
    lib.add_beveled_box("TeakAftDeck", (4.8, 12.2, 0.14), (0, 2.4, 1.92), p["terracotta"], bevel=0.03)
    lib.add_beveled_box("Deck1Salon", (4.6, 9.6, 1.65), (0, 0.8, 2.78), p["car_paint_pearl"], bevel=0.14, smooth=True)
    lib.add_beveled_box("Deck1Glass", (4.72, 7.6, 0.92), (0, 0.3, 2.86), p["glass_dark"], bevel=0.04)
    lib.add_beveled_box("Deck2Upper", (3.8, 7.4, 1.38), (0, 0.4, 4.28), p["car_paint_pearl"], bevel=0.12, smooth=True)
    lib.add_beveled_box("Deck2BridgeGlass", (3.92, 4.8, 0.78), (0, -0.7, 4.35), p["glass_dark"], bevel=0.03)
    lib.add_beveled_box("SunDeckCanopy", (3.2, 4.6, 0.18), (0, 0.8, 5.18), p["car_paint_pearl"], bevel=0.05)
    lib.add_cylinder("RadarMast", 0.16, 0.08, 2.6, (0, 0.6, 6.45), p["steel"], segments=14)
    lib.add_beveled_box("RadarArray", (1.6, 0.24, 0.16), (0, 0.6, 7.75), p["gold"], bevel=0.02)
    # Aft infinity plunge pool & bow helipad
    lib.add_beveled_box("AftPool", (2.6, 2.2, 0.22), (0, 6.4, 1.98), p["water"], bevel=0.03)
    lib.add_cylinder("BowHelipad", 1.55, 1.55, 0.08, (0, -5.8, 1.96), p["slate"], segments=28)
    lib.add_torus("HelipadRing", 1.35, 0.05, (0, -5.8, 2.02), p["gold"], major_seg=28, minor_seg=8)
    lib.add_socket("socket_yacht_salon", (0, 0.8, 2.05), role="interior")
    lib.add_camera_marker("camera_yacht_hero", (14.0, -14.0, 6.0), (0, 0, 2.2), 38.0)
    return lib.save_and_export_asset(
        "gtex_superyacht_marina", "luxury", LUX_DIR / "gtex_superyacht_marina.glb",
        used_in=["PrestigeShowroomScene", "CinematicGiftingEngine"], ground_to_z_zero=True,
    )


def build_city_skyline() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    lib.add_beveled_box("WaterfrontBase", (18.0, 14.0, 0.4), (0, 0, 0.2), p["marble_dark"], bevel=0.04)
    towers = [
        (0.0, 1.5, 2.4, 2.4, 12.8, p["glass_dark"]),
        (-3.2, 2.2, 2.6, 2.6, 9.2, p["slate"]),
        (3.4, 1.8, 2.2, 2.8, 10.6, p["glass_dark"]),
        (-5.8, -0.6, 2.2, 2.2, 6.8, p["concrete"]),
        (6.0, -0.4, 2.6, 2.4, 7.6, p["slate"]),
        (-2.2, -2.4, 2.0, 2.0, 5.4, p["glass"]),
        (2.4, -2.6, 2.4, 1.9, 6.1, p["glass"]),
    ]
    for i, (tx, ty, w, d, h, mat) in enumerate(towers):
        lib.add_beveled_box(f"Tower_{i}", (w, d, h), (tx, ty, 0.4 + h * 0.5), mat, bevel=0.05)
        lib.add_beveled_box(f"Crown_{i}", (w + 0.14, d + 0.14, 0.18), (tx, ty, 0.4 + h + 0.08), p["gold"], bevel=0.02)
    lib.add_cylinder("CentralSpire", 0.36, 0.04, 3.8, (0.0, 1.5, 15.1), p["gold"], segments=16)
    return lib.save_and_export_asset(
        "gtex_city_skyline", "luxury", LUX_DIR / "gtex_city_skyline.glb",
        used_in=["CinematicGiftingEngine"], ground_to_z_zero=True,
    )


def main() -> None:
    entries = [
        build_royal_penthouse(),
        build_tourbillon_watch(),
        build_championship_trophy(),
        build_golden_boot(),
        build_keeper_gloves(),
        build_sovereign_crown(),
        build_tactics_board(),
        build_luxury_helicopter(),
        build_hypercar_showcase(),
        build_executive_jet(),
        build_superyacht_marina(),
        build_city_skyline(),
    ]
    lib.write_manifest_entries(MANIFEST_PATH, entries)


if __name__ == "__main__":
    main()
