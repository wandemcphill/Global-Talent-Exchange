"""
GTEX Phases C & D — Blender 5.3.1 Club HQ Atrium & 12 Interior Rooms (`build_club_interiors.py`)

Creates native `.blend` sources and runtime `.glb` exports for an interconnected,
walkable living football institution:
  - gtex_hq_atrium_hallway (central rotunda & connecting corridor portals)
  - room_executive_office
  - room_boardroom
  - room_managers_office
  - room_gm_office
  - room_finance_commercial
  - room_scouting_recruitment
  - room_medical_centre
  - room_gym_performance
  - room_dressing_room
  - room_press_conference
  - room_player_lounge
  - room_academy_hub

Every room preserves:
  - Cutaway front (-Y in Blender / +Z in Three.js) for seamless camera viewing AND door portals
  - `screen_*` flat quads with exact [0..1] UVs facing room center (live data bound at runtime!)
  - `hotspot_*` empties carrying `gtex_action` & `gtex_label`
  - `door_*` portal pivots connecting logically back to HQ atrium / adjacent rooms
  - `socket_*` character & prop mount positions
  - `camera_*` preset framing references

Run via:
  blender --background --python tools/blender/build_club_interiors.py --python-exit-code 1
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gtex_blender_lib as lib  # noqa: E402

OUT_DIR = lib.WORLD_PUBLIC_DIR / "interiors"
MANIFEST_PATH = lib.WORLD_PUBLIC_DIR / "manifest.json"


# ---------------------------------------------------------------------------
# Shared Architectural Room Shell (11m x 9m x 4.4m standard cutaway module)
# ---------------------------------------------------------------------------

def build_room_shell(
    p: dict[str, bpy.types.Material],
    w: float = 11.0,
    d: float = 9.0,
    h: float = 4.4,
    floor_mat=None,
    wall_mat=None,
    accent_mat=None,
    slatted_back: bool = True,
    window_view_back: bool = False,
) -> None:
    fm = floor_mat or p["marble_dark"]
    wm = wall_mat or p["plaster_wall"]
    am = accent_mat or p["emerald"]

    # Ground floor slab (top sits exactly at Z = 0)
    lib.add_beveled_box("FloorSlab", (w, d, 0.24), (0, 0, -0.12), fm, bevel=0.015, uv_scale=0.35)
    # Recessed skirting / perimeter LED cove
    lib.add_beveled_box("BaseboardBack", (w, 0.08, 0.14), (0, d * 0.5 - 0.06, 0.07), p["slate"], bevel=0.008)
    lib.add_beveled_box("FrontThresholdLED", (w - 0.8, 0.05, 0.03), (0, -d * 0.5 + 0.08, 0.015), am, bevel=0.005)

    # Rear (+Y) wall — optionally panoramic glass overlooking stadium!
    if window_view_back:
        lib.add_beveled_box("BackLowWall", (w, 0.22, 0.72), (0, d * 0.5 - 0.11, 0.36), wm, bevel=0.015)
        lib.add_beveled_box("BackGlass", (w - 0.4, 0.06, h - 0.9), (0, d * 0.5 - 0.11, 0.72 + (h - 0.9) * 0.5), p["glass"], bevel=0.005)
        lib.add_beveled_box("BackHeader", (w, 0.24, 0.28), (0, d * 0.5 - 0.11, h - 0.14), p["slate"], bevel=0.015)
        for mx in (-w * 0.36, -w * 0.12, w * 0.12, w * 0.36):
            lib.add_beveled_box(f"BackMullion_{mx:.2f}", (0.09, 0.18, h - 0.8), (mx, d * 0.5 - 0.11, 0.72 + (h - 0.8) * 0.5), p["steel"], bevel=0.01)
    else:
        lib.add_beveled_box("BackWall", (w, 0.24, h), (0, d * 0.5 - 0.12, h * 0.5), wm, bevel=0.015, uv_scale=0.35)
        if slatted_back:
            for i in range(18):
                sx = -w * 0.45 + i * (w * 0.9 / 17.0)
                if abs(sx) < 3.05:
                    continue
                lib.add_beveled_box(f"Slat_{i}", (0.07, 0.07, h - 0.5), (sx, d * 0.5 - 0.25, h * 0.5), p["walnut"], bevel=0.008)

    # Left (-X) & Right (+X) walls
    lib.add_beveled_box("LeftWall", (0.22, d, h), (-w * 0.5 + 0.11, 0, h * 0.5), wm, bevel=0.015, uv_scale=0.35)
    lib.add_beveled_box("RightWall", (0.22, d, h), (w * 0.5 - 0.11, 0, h * 0.5), wm, bevel=0.015, uv_scale=0.35)

    # Ceiling fascia ribs & linear warm architectural LED pendants
    lib.add_beveled_box("CeilingBeamBack", (w, 0.24, 0.16), (0, d * 0.5 - 0.2, h - 0.08), p["slate"], bevel=0.01)
    lib.add_beveled_box("CeilingCoveLED", (w - 0.8, 0.08, 0.05), (0, d * 0.5 - 0.28, h - 0.18), p["led_warm"], bevel=0.008)
    for rx in (-w * 0.28, 0.0, w * 0.28):
        lib.add_beveled_box(f"PendantBar_{rx:.1f}", (0.14, 3.6, 0.07), (rx, 0.2, h - 0.45), p["slate"], bevel=0.01)
        lib.add_beveled_box(f"PendantGlow_{rx:.1f}", (0.08, 3.4, 0.03), (rx, 0.2, h - 0.49), p["led_warm"], bevel=0.005)
    # Corner accent pilasters
    for sx in (-1, 1):
        lib.add_beveled_box(f"Pilaster_{sx}", (0.18, 0.22, h), (sx * (w * 0.5 - 0.24), d * 0.5 - 0.24, h * 0.5), am, bevel=0.015)

    # Front door portal reference connecting back to HQ Atrium
    lib.add_door_portal(
        "door_to_atrium", 1.35, 2.35, (-w * 0.5 + 0.22, -2.4, 0.0), (0, 0, -math.pi * 0.5),
        p["steel"], p["walnut"], p["gold"], target_room="hq_atrium",
    )


def add_desk_cluster(p, name: str, loc: tuple[float, float, float], rot_z: float = 0.0, width: float = 2.4) -> None:
    root = lib.add_empty_marker(name, loc, (0, 0, rot_z))
    top = lib.add_beveled_box(f"{name}_top", (width, 1.05, 0.08), (0, 0, 0.76), p["walnut"], bevel=0.018)
    modesty = lib.add_beveled_box(f"{name}_mod", (width - 0.4, 0.05, 0.56), (0, -0.35, 0.46), p["slate"], bevel=0.01)
    top.parent = root
    modesty.parent = root
    for sx in (-width * 0.42, width * 0.42):
        leg = lib.add_beveled_box(f"{name}_leg_{sx:.1f}", (0.12, 0.88, 0.72), (sx, 0, 0.36), p["steel"], bevel=0.012)
        leg.parent = root
    # Dual curved monitors
    for mx in (-0.36, 0.36):
        stand = lib.add_beveled_box(f"{name}_stand_{mx}", (0.06, 0.06, 0.20), (mx, 0.24, 0.88), p["titanium"], bevel=0.008)
        panel = lib.add_beveled_box(f"{name}_mon_{mx}", (0.58, 0.03, 0.34), (mx, 0.22, 1.08), p["slate"], bevel=0.008)
        glow = lib.add_beveled_box(f"{name}_scr_{mx}", (0.54, 0.01, 0.30), (mx, 0.20, 1.08), p["screen_placeholder"], bevel=0.002)
        for o in (stand, panel, glow):
            o.parent = root


# ---------------------------------------------------------------------------
# 0. CENTRAL HQ ATRIUM & WALKABLE HUB HALLWAY
# ---------------------------------------------------------------------------

def build_hq_atrium() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    # Grand circular-octagonal marble lobby
    lib.add_cylinder("AtriumFloor", 11.5, 11.5, 0.24, (0, 0, -0.12), p["marble_dark"], segments=48)
    lib.add_torus("AtriumInlayGold", 6.2, 0.05, (0, 0, 0.01), p["gold"], major_seg=48, minor_seg=8)
    lib.add_torus("AtriumInlayEmerald", 3.4, 0.06, (0, 0, 0.01), p["emerald"], major_seg=48, minor_seg=8)

    # Central sculptural crest plinth & reception desk
    lib.add_cylinder("ReceptionBase", 2.4, 2.3, 1.06, (0, 1.2, 0.53), p["marble_ivory"], segments=32, bevel=0.03)
    lib.add_cylinder("ReceptionTop", 2.55, 2.55, 0.08, (0, 1.2, 1.10), p["walnut"], segments=32, bevel=0.02)
    lib.add_cylinder("CrestPlinth", 0.9, 0.85, 0.92, (0, -2.6, 0.46), p["marble_dark"], segments=24, bevel=0.02)
    lib.add_mini_trophy("AtriumTrophy", (0, -2.6, 0.92), p["gold"], p["marble_dark"], scale=2.2)

    # Architectural columns & ring skylight cornice
    for i in range(8):
        a = math.tau * i / 8.0 + math.pi / 8.0
        cx, cy = math.cos(a) * 9.8, math.sin(a) * 9.8
        lib.add_cylinder(f"Col_{i}", 0.36, 0.34, 5.2, (cx, cy, 2.6), p["marble_ivory"], segments=20, bevel=0.02)
        lib.add_cylinder(f"ColCap_{i}", 0.44, 0.44, 0.14, (cx, cy, 5.2), p["gold"], segments=20)
    lib.add_elliptic_ring("AtriumCornice", 8.8, 8.8, 11.4, 11.4, 5.1, 5.4, 5.5, p["slate"], segments=48)
    lib.add_elliptic_ring("AtriumHaloLED", 8.7, 8.7, 8.9, 8.9, 5.05, 5.15, 5.15, p["led_warm"], segments=48)

    # 6 Named Department Door Portals fanning around the Atrium
    rooms = [
        ("executive_office", -65, "Executive Office"),
        ("managers_office", -28, "Manager's Office"),
        ("general_managers_office", 28, "GM & Sporting"),
        ("academy_department", 65, "Academy Hub"),
        ("medical_department", 120, "Medical Centre"),
        ("finance_commercial_office", -120, "Finance & Vault"),
    ]
    for rkey, deg, label in rooms:
        rad = math.radians(deg + 90)
        dx, dy = math.cos(rad) * 10.6, math.sin(rad) * 10.6
        lib.add_door_portal(
            f"door_{rkey}", 1.85, 2.85, (dx, dy, 0.0), (0, 0, rad + math.pi * 0.5),
            p["gold"], p["walnut"], p["emerald"], target_room=rkey,
        )
        lib.add_hotspot(f"hotspot_enter_{rkey}", (dx * 0.88, dy * 0.88, 1.4), f"enter:{rkey}", label)

    lib.add_dynamic_screen("screen_atrium_directory", 4.2, 1.65, (0, 6.2, 2.7), (math.pi * 0.5, 0, 0), frame_material=p["gold"])
    lib.add_potted_plant("AtriumPlantL", (-5.5, 5.2, 0), p["marble_dark"], p["foliage"], p["bark"], 1.35)
    lib.add_potted_plant("AtriumPlantR", (5.5, 5.2, 0), p["marble_dark"], p["foliage"], p["bark"], 1.35)
    lib.add_socket("socket_owner_spawn", (0, -6.2, 0), role="player_spawn")
    lib.add_socket("socket_receptionist", (0, 2.2, 0), role="staff")
    lib.add_camera_marker("camera_atrium_overview", (0, -14.5, 6.5), (0, 1.0, 1.2), 45.0)
    return lib.save_and_export_asset(
        "gtex_hq_atrium_hallway", "interiors", OUT_DIR / "gtex_hq_atrium_hallway.glb",
        used_in=["ClubOperationsCentre3D"], ground_to_z_zero=False,
    )


# ---------------------------------------------------------------------------
# 1. EXECUTIVE OFFICE (Owner Suite)
# ---------------------------------------------------------------------------

def build_executive_office() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["marble_dark"], wall_mat=p["plaster_wall"], accent_mat=p["gold"], window_view_back=False)
    lib.add_beveled_box("ExecutiveRug", (6.4, 4.4, 0.025), (0, 0.2, 0.012), p["carpet_navy"], bevel=0.01)

    # Grand owner desk & executive chair + two visitor chairs
    add_desk_cluster(p, "OwnerDesk", (0, 1.8, 0), rot_z=0.0, width=3.1)
    lib.add_executive_chair("OwnerChair", (0, 2.75, 0), math.pi, p["leather_cognac"], p["gold"])
    lib.add_executive_chair("VisitorChairL", (-1.1, 0.65, 0), 0.15, p["leather_dark"], p["steel"])
    lib.add_executive_chair("VisitorChairR", (1.1, 0.65, 0), -0.15, p["leather_dark"], p["steel"])

    # Trophy credenza on East wall + lounge sofa on West wall
    lib.add_beveled_box("TrophyCredenza", (0.72, 3.8, 0.92), (4.85, 0.6, 0.46), p["walnut"], bevel=0.02)
    for i, ty in enumerate((-0.7, 0.6, 1.9)):
        lib.add_mini_trophy(f"CredenzaTrophy_{i}", (4.85, ty, 0.92), p["gold"], p["marble_dark"], 1.05 + (i % 2) * 0.2)
    lib.add_beveled_box("LoungeSofa", (1.05, 2.6, 0.45), (-4.4, 0.6, 0.28), p["leather_cognac"], bevel=0.06, smooth=True)
    lib.add_beveled_box("LoungeSofaBack", (0.28, 2.6, 0.56), (-4.82, 0.6, 0.68), p["leather_cognac"], bevel=0.05, smooth=True)
    lib.add_beveled_box("LoungeTable", (0.72, 1.4, 0.38), (-3.2, 0.6, 0.19), p["marble_ivory"], bevel=0.025)

    lib.add_potted_plant("ExecPlantL", (-4.4, 3.4, 0), p["marble_dark"], p["foliage"], p["bark"], 1.2)
    lib.add_potted_plant("ExecPlantR", (4.4, 3.4, 0), p["marble_dark"], p["foliage"], p["bark"], 1.2)

    lib.add_dynamic_screen("screen_executive_banner", 3.8, 0.92, (0, 4.18, 3.62), (math.pi * 0.5, 0, 0), frame_material=p["gold"])
    lib.add_dynamic_screen("screen_boardroom_main", 3.4, 1.85, (0, 4.18, 2.02), (math.pi * 0.5, 0, 0), frame_material=p["gold"])
    lib.add_hotspot("hotspot_exec_briefing", (0, 1.4, 1.2), "inspect_briefing", "Executive Briefing")
    lib.add_hotspot("hotspot_exec_decisions", (2.6, 1.6, 1.2), "inspect_decisions", "Pending Decisions")
    lib.add_socket("socket_character_lead", (-2.2, 1.9, 0), rotation=(0, 0, -0.35), role="executive")
    lib.add_socket("socket_character_visitor", (1.2, -0.8, 0), rotation=(0, 0, 0.4), role="visitor")
    lib.add_camera_marker("camera_exec_hero", (0, -6.2, 2.9), (0, 1.5, 1.5), 42.0)
    return lib.save_and_export_asset("room_executive_office", "interiors", OUT_DIR / "room_executive_office.glb", used_in=["ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 2. MAIN BOARDROOM (Stadium Overlook + 8 Leather Chairs)
# ---------------------------------------------------------------------------

def build_boardroom() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, w=12.6, d=9.8, floor_mat=p["walnut"], wall_mat=p["plaster_wall"], accent_mat=p["gold"], window_view_back=True)

    # Sculpted curved-edge marble conference table
    lib.add_beveled_box("BoardTable", (5.8, 2.25, 0.12), (0, 0.4, 0.78), p["marble_dark"], bevel=0.05, smooth=True)
    lib.add_beveled_box("TableInlayGold", (4.8, 0.18, 0.02), (0, 0.4, 0.85), p["gold"], bevel=0.005)
    for tx in (-2.0, 2.0):
        lib.add_cylinder(f"TablePed_{tx}", 0.34, 0.28, 0.72, (tx, 0.4, 0.36), p["gold"], segments=20)
    # 8 chairs
    for i, cx in enumerate((-2.0, -0.68, 0.68, 2.0)):
        lib.add_executive_chair(f"BoardChairN_{i}", (cx, 1.85, 0), math.pi, p["leather_dark"], p["gold"])
        lib.add_executive_chair(f"BoardChairS_{i}", (cx, -1.05, 0), 0.0, p["leather_dark"], p["gold"])
    lib.add_executive_chair("ChairmanSeat", (-3.35, 0.4, 0), -math.pi * 0.5, p["leather_cognac"], p["gold"])

    # Side walls carry live addressable boardroom & finance screens
    lib.add_dynamic_screen("screen_boardroom_main", 4.0, 2.1, (-6.02, 0.4, 2.2), (math.pi * 0.5, 0, -math.pi * 0.5), frame_material=p["gold"])
    lib.add_dynamic_screen("screen_finance_dashboard", 3.6, 1.85, (6.02, 0.4, 2.2), (math.pi * 0.5, 0, math.pi * 0.5), frame_material=p["emerald"])
    lib.add_hotspot("hotspot_board_vote", (0, 0.4, 1.25), "inspect_decisions", "Boardroom Resolution")
    lib.add_socket("socket_chair_chairman", (-3.35, 0.4, 0), rotation=(0, 0, -math.pi * 0.5), role="executive")
    for i, cx in enumerate((-1.35, 1.35)):
        lib.add_socket(f"socket_board_north_{i}", (cx, 1.85, 0), rotation=(0, 0, math.pi), role="director")
    lib.add_socket("socket_board_manager", (1.35, -1.05, 0), rotation=(0, 0, 0), role="manager")
    lib.add_camera_marker("camera_boardroom_hero", (0, -7.2, 3.2), (0, 0.6, 1.5), 42.0)
    return lib.save_and_export_asset("room_boardroom", "interiors", OUT_DIR / "room_boardroom.glb", used_in=["BoardroomScene", "ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 3. MANAGER'S OFFICE & TACTICAL WAR ROOM
# ---------------------------------------------------------------------------

def build_managers_office() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["slate"], wall_mat=p["plaster_wall"], accent_mat=p["emerald"])

    # Illuminated tactical pitch projection table
    lib.add_beveled_box("TacticTableBase", (3.6, 2.2, 0.78), (0, 0.4, 0.39), p["slate"], bevel=0.03)
    lib.add_beveled_box("TacticTableTurf", (3.25, 1.9, 0.04), (0, 0.4, 0.80), p["turf"], bevel=0.01)
    lib.add_beveled_box("TacticTrim", (3.45, 2.08, 0.03), (0, 0.4, 0.78), p["emerald"], bevel=0.008)
    # Magnetic formation discs
    for i, (px, py) in enumerate(((-1.2, 0.4), (-0.6, -0.2), (-0.6, 0.4), (-0.6, 1.0), (0.0, 0.1), (0.0, 0.7), (0.7, 0.4))):
        lib.add_cylinder(f"MagPuck_{i}", 0.065, 0.065, 0.04, (px, py, 0.84), p["gold"] if i % 2 == 0 else p["white_line"], segments=14)

    # Dugout-style bench seating on East side
    for bi in range(4):
        lib.add_beveled_box(f"BenchSeat_{bi}", (0.68, 0.56, 0.12), (4.4, -1.2 + bi * 0.88, 0.46), p["leather_dark"], bevel=0.03)
        lib.add_beveled_box(f"BenchBack_{bi}", (0.14, 0.56, 0.78), (4.72, -1.2 + bi * 0.88, 0.88), p["leather_dark"], bevel=0.03)
    add_desk_cluster(p, "AnalysisDesk", (-3.2, 1.6, 0), rot_z=-0.45, width=1.9)

    lib.add_dynamic_screen("screen_managers_banner", 3.6, 0.88, (0, 4.18, 3.62), (math.pi * 0.5, 0, 0), frame_material=p["emerald"])
    lib.add_dynamic_screen("screen_tactics_main", 4.2, 2.0, (0, 4.18, 2.0), (math.pi * 0.5, 0, 0), frame_material=p["steel"])
    lib.add_hotspot("hotspot_set_mentality", (0, 0.4, 1.2), "set_mentality", "Tactical Mentality")
    lib.add_hotspot("hotspot_win_bonus", (-3.2, 1.6, 1.3), "pledge_win_bonus", "Matchday Preparation")
    lib.add_socket("socket_character_lead", (1.9, 1.2, 0), rotation=(0, 0, 0.55), role="manager")
    lib.add_camera_marker("camera_manager_hero", (0, -6.2, 2.9), (0, 1.2, 1.4), 42.0)
    return lib.save_and_export_asset("room_managers_office", "interiors", OUT_DIR / "room_managers_office.glb", used_in=["ClubOperationsCentre3D", "TacticianSuiteScene"])


# ---------------------------------------------------------------------------
# 4. GENERAL MANAGER / SPORTING DIRECTOR SUITE
# ---------------------------------------------------------------------------

def build_gm_office() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["oak"], wall_mat=p["plaster_wall"], accent_mat=p["steel"])
    add_desk_cluster(p, "GMDesk", (-0.6, 1.4, 0), rot_z=0.0, width=2.8)
    lib.add_executive_chair("GMChair", (-0.6, 2.35, 0), math.pi, p["leather_dark"], p["steel"])
    # Glass dossier partition & shelving wall
    lib.add_beveled_box("DossierGlass", (0.06, 3.8, 2.8), (2.6, 1.2, 1.4), p["glass"], bevel=0.008)
    for shelf_z in (0.45, 1.05, 1.65, 2.25):
        lib.add_beveled_box(f"Shelf_{shelf_z:.2f}", (0.65, 3.4, 0.06), (4.85, 0.8, shelf_z), p["walnut"], bevel=0.01)
    lib.add_potted_plant("GMPlant", (-4.4, 3.2, 0), p["slate"], p["foliage"], p["bark"], 1.15)
    lib.add_dynamic_screen("screen_gm_banner", 3.6, 0.88, (0, 4.18, 3.62), (math.pi * 0.5, 0, 0), frame_material=p["steel"])
    lib.add_dynamic_screen("screen_gm_operations", 3.5, 1.75, (-0.6, 4.18, 2.02), (math.pi * 0.5, 0, 0), frame_material=p["emerald"])
    lib.add_hotspot("hotspot_gm_delegation", (-0.6, 1.2, 1.2), "configure_delegation", "Delegation Policy")
    lib.add_hotspot("hotspot_gm_campus", (3.6, 0.8, 1.3), "inspect_campus", "Campus Projects")
    lib.add_socket("socket_character_lead", (-2.6, 1.0, 0), rotation=(0, 0, -0.3), role="executive")
    return lib.save_and_export_asset("room_gm_office", "interiors", OUT_DIR / "room_gm_office.glb", used_in=["ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 5. FINANCE & COMMERCIAL OFFICE (Vault Door + Trading Desks)
# ---------------------------------------------------------------------------

def build_finance_commercial() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["marble_dark"], wall_mat=p["slate"], accent_mat=p["gold"])
    add_desk_cluster(p, "FinanceDesk", (0.2, 1.3, 0), width=2.8)
    # Sculpted steel treasury vault door on West wall
    lib.add_beveled_box("VaultFrame", (0.65, 2.6, 3.1), (-4.95, 1.4, 1.55), p["steel"], bevel=0.04)
    lib.add_beveled_box("VaultDoor", (0.28, 2.1, 2.6), (-4.65, 1.4, 1.55), p["titanium"], bevel=0.04)
    wheel = lib.add_torus("VaultWheel", 0.44, 0.045, (-4.45, 1.4, 1.55), p["gold"], rotation=(0, math.pi * 0.5, 0), major_seg=28, minor_seg=10)
    for i in range(6):
        a = math.tau * i / 6.0
        lib.add_beam(f"VaultSpoke_{i}", (-4.45, 1.4, 1.55), (-4.45, 1.4 + math.cos(a) * 0.44, 1.55 + math.sin(a) * 0.44), 0.025, p["gold"])
    lib.add_beveled_box("VaultBeacon", (0.14, 0.48, 0.12), (-4.72, 1.4, 3.22), p["emerald"], bevel=0.015)

    lib.add_dynamic_screen("screen_finance_banner", 3.6, 0.88, (0, 4.18, 3.62), (math.pi * 0.5, 0, 0), frame_material=p["gold"])
    lib.add_dynamic_screen("screen_finance_dashboard", 3.8, 1.9, (0.2, 4.18, 2.02), (math.pi * 0.5, 0, 0), frame_material=p["gold"])
    lib.add_hotspot("hotspot_finance_ledger", (-3.8, 1.4, 1.4), "inspect_ledger", "Club Ledger")
    lib.add_hotspot("hotspot_sign_sponsor", (3.2, 1.2, 1.4), "sign_sponsor", "Sponsor Offers")
    lib.add_socket("socket_character_lead", (2.4, 1.5, 0), rotation=(0, 0, 0.4), role="executive")
    return lib.save_and_export_asset("room_finance_commercial", "interiors", OUT_DIR / "room_finance_commercial.glb", used_in=["ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 6. SCOUTING & RECRUITMENT HUB
# ---------------------------------------------------------------------------

def build_scouting_recruitment() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["carpet_navy"], wall_mat=p["plaster_wall"], accent_mat=p["emerald"])
    # Central scouting globe pedestal & 3 analyst pods
    lib.add_cylinder("GlobePed", 0.52, 0.42, 0.92, (0, 0.0, 0.46), p["slate"], segments=24, bevel=0.02)
    lib.add_uv_sphere("ScoutingGlobe", 0.48, (0, 0.0, 1.48), p["glass_dark"], segments=28, rings=16)
    lib.add_torus("GlobeMeridian", 0.54, 0.025, (0, 0.0, 1.48), p["gold"], rotation=(math.pi * 0.5, 0.35, 0), major_seg=32, minor_seg=8)
    for sx in (-3.2, 3.2):
        add_desk_cluster(p, f"ScoutPod_{sx}", (sx, 1.6, 0), rot_z=0.35 if sx > 0 else -0.35, width=2.0)
    lib.add_dynamic_screen("screen_scouting_radar", 4.6, 2.1, (0, 4.18, 2.15), (math.pi * 0.5, 0, 0), frame_material=p["emerald"])
    lib.add_hotspot("hotspot_scout_watchlist", (0, 0, 1.4), "scout_watchlist", "Recruitment Radar")
    lib.add_socket("socket_character_lead", (-2.0, 0.9, 0), role="scout")
    lib.add_socket("socket_character_analyst", (2.2, 0.9, 0), role="scout")
    return lib.save_and_export_asset("room_scouting_recruitment", "interiors", OUT_DIR / "room_scouting_recruitment.glb", used_in=["ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 7. MEDICAL & RECOVERY CENTRE (Hydro Pool + Cryo Chamber + Treatment Beds)
# ---------------------------------------------------------------------------

def build_medical_centre() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["marble_ivory"], wall_mat=p["medical_white"], accent_mat=p["medical_teal"], slatted_back=False)

    # Heated hydrotherapy recovery pool (West bay)
    lib.add_beveled_box("HydroDeck", (3.8, 4.6, 0.16), (-3.1, 0.4, 0.08), p["slate"], bevel=0.02)
    lib.add_beveled_box("HydroWater", (3.2, 3.9, 0.14), (-3.1, 0.4, 0.18), p["water"], bevel=0.01)
    lib.add_beveled_box("PoolGlassRail", (0.05, 4.2, 0.95), (-1.2, 0.4, 0.60), p["glass"], bevel=0.008)

    # Cryotherapy vertical chamber pod
    lib.add_cylinder("CryoOuter", 0.72, 0.72, 2.25, (4.0, 2.3, 1.12), p["medical_white"], segments=28, bevel=0.03)
    lib.add_cylinder("CryoGlass", 0.66, 0.66, 1.75, (3.88, 2.15, 1.12), p["water"], segments=20)
    lib.add_cylinder("CryoCap", 0.76, 0.76, 0.16, (4.0, 2.3, 2.32), p["medical_teal"], segments=28)

    # Two sculpted treatment plinth beds
    for bi, bx in enumerate((1.1, 2.9)):
        lib.add_beveled_box(f"BedBase_{bi}", (0.88, 1.85, 0.52), (bx, 0.2, 0.26), p["slate"], bevel=0.025)
        lib.add_beveled_box(f"BedPad_{bi}", (0.94, 2.0, 0.14), (bx, 0.2, 0.59), p["medical_teal"], bevel=0.04, smooth=True)
        lib.add_beveled_box(f"BedHead_{bi}", (0.92, 0.52, 0.12), (bx, 1.05, 0.72), p["medical_teal"], rotation=(-0.4, 0, 0), bevel=0.035, smooth=True)

    lib.add_dynamic_screen("screen_medical_banner", 3.6, 0.88, (0, 4.18, 3.62), (math.pi * 0.5, 0, 0), frame_material=p["medical_teal"])
    lib.add_dynamic_screen("screen_medical_vitals", 3.6, 1.75, (1.2, 4.18, 2.02), (math.pi * 0.5, 0, 0), frame_material=p["medical_teal"])
    lib.add_hotspot("hotspot_medical_case", (1.8, 0.2, 1.1), "run_conditioning", "Recovery Protocol")
    lib.add_hotspot("hotspot_medical_workload", (-2.4, 0.4, 1.1), "inspect_workloads", "Workload Watchlist")
    lib.add_socket("socket_character_lead", (0.2, 1.2, 0), role="medical")
    lib.add_socket("socket_patient_player", (1.1, 0.2, 0.0), role="player")
    return lib.save_and_export_asset("room_medical_centre", "interiors", OUT_DIR / "room_medical_centre.glb", used_in=["ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 8. GYM & PERFORMANCE LABORATORY
# ---------------------------------------------------------------------------

def build_gym_performance() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["rubber"], wall_mat=p["plaster_wall"], accent_mat=p["emerald"])
    # Sprint turf sled lane along front
    lib.add_beveled_box("TurfLane", (9.2, 2.2, 0.03), (0, -2.2, 0.015), p["turf"], bevel=0.006)
    # 2 Power Squat Racks with barbells & plates
    for rx in (-3.0, 0.4):
        for px in (-0.65, 0.65):
            for py in (-0.6, 0.6):
                lib.add_beveled_box(f"RackPost_{rx}_{px}_{py}", (0.09, 0.09, 2.35), (rx + px, 1.6 + py, 1.18), p["titanium"], bevel=0.01)
        lib.add_cylinder(f"Barbell_{rx}", 0.025, 0.025, 2.1, (rx, 1.2, 1.38), p["steel"], segments=12, rotation=(0, math.pi * 0.5, 0))
        for wx in (-0.86, 0.86):
            lib.add_cylinder(f"Plate_{rx}_{wx}", 0.23, 0.23, 0.08, (rx + wx, 1.2, 1.38), p["emerald"], segments=20, rotation=(0, math.pi * 0.5, 0))
    # Dumbbell rack
    lib.add_beveled_box("DumbbellRack", (2.6, 0.55, 0.82), (3.6, 1.6, 0.41), p["slate"], bevel=0.02)
    lib.add_dynamic_screen("screen_performance_lab", 4.0, 1.9, (0, 4.18, 2.15), (math.pi * 0.5, 0, 0), frame_material=p["emerald"])
    lib.add_socket("socket_athlete_1", (-3.0, 0.8, 0), role="player")
    lib.add_socket("socket_athlete_2", (0.4, 0.8, 0), role="player")
    lib.add_socket("socket_coach", (2.4, -0.5, 0), role="manager")
    return lib.save_and_export_asset("room_gym_performance", "interiors", OUT_DIR / "room_gym_performance.glb", used_in=["ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 9. FIRST-TEAM DRESSING ROOM (Curved Oak Lockers + Tactics Plinth)
# ---------------------------------------------------------------------------

def build_dressing_room() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["slate"], wall_mat=p["walnut"], accent_mat=p["emerald"])
    # Left & right banks of sculpted squad lockers
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        for i in range(6):
            ly = -2.2 + i * 1.12
            lib.add_beveled_box(f"Locker_{side}_{i}", (0.68, 0.96, 2.35), (sgn * 4.85, ly, 1.18), p["walnut"], bevel=0.02)
            lib.add_beveled_box(f"LockerBench_{side}_{i}", (0.58, 0.96, 0.08), (sgn * 4.28, ly, 0.46), p["leather_dark"], bevel=0.02)
            lib.add_beveled_box(f"LockerStrip_{side}_{i}", (0.04, 0.86, 0.06), (sgn * 4.50, ly, 2.25), p["emerald"], bevel=0.005)
    # Central tactics plinth
    lib.add_beveled_box("CenterPlinth", (2.6, 1.4, 0.46), (0, -0.2, 0.23), p["marble_dark"], bevel=0.03)
    lib.add_beveled_box("CenterCrestTrim", (2.68, 1.48, 0.04), (0, -0.2, 0.45), p["gold"], bevel=0.008)
    lib.add_dynamic_screen("screen_dressing_tactics", 4.4, 2.0, (0, 4.18, 2.05), (math.pi * 0.5, 0, 0), frame_material=p["gold"])
    lib.add_socket("socket_dressing_captain", (-2.6, 0.2, 0), role="player")
    lib.add_socket("socket_dressing_manager", (0, 1.8, 0), role="manager")
    lib.add_hotspot("hotspot_team_talk", (0, 0.2, 1.0), "team_talk", "Dressing Room Address")
    return lib.save_and_export_asset("room_dressing_room", "interiors", OUT_DIR / "room_dressing_room.glb", used_in=["ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 10. PRESS & MEDIA CONFERENCE ROOM
# ---------------------------------------------------------------------------

def build_press_conference() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["carpet_navy"], wall_mat=p["slate"], accent_mat=p["gold"], slatted_back=False)
    # Elevated press dais + curved broadcast table + microphones
    lib.add_beveled_box("PressDais", (7.6, 2.6, 0.32), (0, 2.5, 0.16), p["slate"], bevel=0.02)
    lib.add_beveled_box("PressDesk", (4.6, 0.95, 0.88), (0, 1.95, 0.76), p["walnut"], bevel=0.03)
    lib.add_beveled_box("PressDeskGold", (4.66, 0.06, 0.08), (0, 1.48, 0.95), p["gold"], bevel=0.01)
    for mx in (-1.2, 0.0, 1.2):
        lib.add_cylinder(f"Mic_{mx}", 0.025, 0.015, 0.32, (mx, 1.85, 1.32), p["titanium"], segments=10, rotation=(0.35, 0, 0))
    # Tiered journalist seating rows
    for row, ry in enumerate((-0.8, -2.4)):
        for sx in (-2.6, -1.3, 0.0, 1.3, 2.6):
            lib.add_beveled_box(f"PressChair_{row}_{sx}", (0.62, 0.54, 0.44), (sx, ry, 0.32), p["fabric_charcoal"], bevel=0.04)
            lib.add_beveled_box(f"PressBack_{row}_{sx}", (0.62, 0.12, 0.58), (sx, ry - 0.24, 0.68), p["fabric_charcoal"], bevel=0.03)
    lib.add_dynamic_screen("screen_press_backdrop", 6.8, 2.65, (0, 4.18, 2.15), (math.pi * 0.5, 0, 0), frame_material=p["gold"])
    lib.add_socket("socket_press_manager", (0, 2.85, 0.32), role="manager")
    lib.add_socket("socket_press_player", (1.2, 2.85, 0.32), role="player")
    return lib.save_and_export_asset("room_press_conference", "interiors", OUT_DIR / "room_press_conference.glb", used_in=["ManagerArrivalScene", "ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 11. PLAYER LOUNGE & STAFF COMMONS
# ---------------------------------------------------------------------------

def build_player_lounge() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["oak"], wall_mat=p["plaster_light"], accent_mat=p["emerald"])
    # Modular lounge sofa ring + coffee bar + relaxation table
    lib.add_beveled_box("SofaMain", (4.2, 1.1, 0.42), (-1.4, 1.2, 0.26), p["fabric_charcoal"], bevel=0.06, smooth=True)
    lib.add_beveled_box("SofaMainBack", (4.2, 0.28, 0.52), (-1.4, 1.68, 0.66), p["fabric_charcoal"], bevel=0.05, smooth=True)
    lib.add_beveled_box("CoffeeTable", (2.1, 1.0, 0.34), (-1.4, -0.2, 0.17), p["marble_ivory"], bevel=0.03)
    # Espresso & nutrition bar on East side
    lib.add_beveled_box("NutritionBar", (1.2, 3.6, 1.02), (4.2, 0.8, 0.51), p["walnut"], bevel=0.025)
    lib.add_beveled_box("BarMarbleTop", (1.32, 3.72, 0.08), (4.2, 0.8, 1.06), p["marble_ivory"], bevel=0.02)
    lib.add_dynamic_screen("screen_lounge_media", 4.2, 1.95, (-1.2, 4.18, 2.15), (math.pi * 0.5, 0, 0), frame_material=p["walnut"])
    lib.add_potted_plant("LoungePlant", (-4.4, 3.1, 0), p["marble_ivory"], p["foliage"], p["bark"], 1.25)
    lib.add_socket("socket_player_lounge_1", (-2.2, 0.6, 0), role="player")
    lib.add_socket("socket_player_lounge_2", (-0.4, -1.2, 0), role="player")
    return lib.save_and_export_asset("room_player_lounge", "interiors", OUT_DIR / "room_player_lounge.glb", used_in=["ClubOperationsCentre3D"])


# ---------------------------------------------------------------------------
# 12. ACADEMY HUB & LEARNING CLASSROOM
# ---------------------------------------------------------------------------

def build_academy_hub() -> dict[str, Any]:
    lib.clear_all_objects()
    p = lib.make_palette()
    build_room_shell(p, floor_mat=p["oak"], wall_mat=p["plaster_light"], accent_mat=p["emerald"])
    # Classroom learning desks (2 rows of 3)
    for row, ry in enumerate((0.4, -1.3)):
        for sx in (-3.2, -1.0, 1.2):
            lib.add_beveled_box(f"StudyDesk_{row}_{sx}", (1.35, 0.65, 0.06), (sx, ry, 0.74), p["oak"], bevel=0.015)
            lib.add_beveled_box(f"StudyLeg_{row}_{sx}", (1.22, 0.08, 0.72), (sx, ry + 0.16, 0.36), p["steel"], bevel=0.01)
    # Mini indoor skill-drill turf corner (East side)
    lib.add_beveled_box("MiniTurfPad", (2.8, 5.2, 0.04), (3.8, 0.2, 0.02), p["turf"], bevel=0.01)
    for ci, cy in enumerate((-1.4, -0.4, 0.6, 1.6)):
        lib.add_cylinder(f"DrillCone_{ci}", 0.11, 0.02, 0.26, (3.8, cy, 0.16), p["led_amber"], segments=12)

    lib.add_dynamic_screen("screen_academy_banner", 3.6, 0.72, (-0.8, 4.18, 3.66), (math.pi * 0.5, 0, 0), frame_material=p["emerald"])
    lib.add_dynamic_screen("screen_academy_curriculum", 4.2, 1.92, (-0.8, 4.18, 1.98), (math.pi * 0.5, 0, 0), frame_material=p["emerald"])
    lib.add_hotspot("hotspot_commission_intake", (-0.8, 0.6, 1.1), "commission_intake", "Academy Intake")
    lib.add_hotspot("hotspot_manage_regens", (3.8, 0.2, 1.1), "manage_regens", "Youth Prospects")
    lib.add_socket("socket_character_lead", (-2.6, 2.4, 0), role="scout")
    lib.add_socket("socket_academy_player_1", (3.8, 0.9, 0), role="academy")
    lib.add_socket("socket_academy_player_2", (-1.0, -0.3, 0), role="academy")
    return lib.save_and_export_asset("room_academy_hub", "interiors", OUT_DIR / "room_academy_hub.glb", used_in=["ClubOperationsCentre3D", "AcademyGroundScene"])


def main() -> None:
    entries = [
        build_hq_atrium(),
        build_executive_office(),
        build_boardroom(),
        build_managers_office(),
        build_gm_office(),
        build_finance_commercial(),
        build_scouting_recruitment(),
        build_medical_centre(),
        build_gym_performance(),
        build_dressing_room(),
        build_press_conference(),
        build_player_lounge(),
        build_academy_hub(),
    ]
    lib.write_manifest_entries(MANIFEST_PATH, entries)


if __name__ == "__main__":
    main()
