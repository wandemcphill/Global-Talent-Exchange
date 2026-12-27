"""
GTEX Phase C — Blender 5.3.1 Rigged & Animated Character Archetypes (`build_characters.py`)

Creates 6 original GTEX character archetypes with clean humanoid armature rigs,
sculpted anatomical proportions, role-specific garments, dynamic kit/skin/hair
material names for runtime identity customization in Three.js, and 10 embedded
animation actions:
  idle, walk, run, sit, work_type, talk, meeting_listen, celebrate, concerned, injured_rest

Run via:
  blender --background --python tools/blender/build_characters.py --python-exit-code 1
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gtex_blender_lib as lib  # noqa: E402

OUT_DIR = lib.WORLD_PUBLIC_DIR / "characters"
MANIFEST_PATH = lib.WORLD_PUBLIC_DIR / "manifest.json"


# ---------------------------------------------------------------------------
# Armature Construction (18 clean bones matching runtime state machine needs)
# ---------------------------------------------------------------------------

BONE_DEFS: list[tuple[str, str | None, tuple[float, float, float], tuple[float, float, float]]] = [
    ("Hips", None, (0.0, 0.0, 0.94), (0.0, 0.0, 1.06)),
    ("Spine", "Hips", (0.0, 0.0, 1.06), (0.0, 0.0, 1.24)),
    ("Chest", "Spine", (0.0, 0.0, 1.24), (0.0, 0.0, 1.46)),
    ("Neck", "Chest", (0.0, 0.0, 1.46), (0.0, 0.0, 1.54)),
    ("Head", "Neck", (0.0, 0.0, 1.54), (0.0, 0.0, 1.76)),
    ("LeftUpperArm", "Chest", (0.19, 0.0, 1.42), (0.26, 0.0, 1.15)),
    ("LeftForeArm", "LeftUpperArm", (0.26, 0.0, 1.15), (0.28, -0.02, 0.90)),
    ("LeftHand", "LeftForeArm", (0.28, -0.02, 0.90), (0.29, -0.03, 0.78)),
    ("RightUpperArm", "Chest", (-0.19, 0.0, 1.42), (-0.26, 0.0, 1.15)),
    ("RightForeArm", "RightUpperArm", (-0.26, 0.0, 1.15), (-0.28, -0.02, 0.90)),
    ("RightHand", "RightForeArm", (-0.28, -0.02, 0.90), (-0.29, -0.03, 0.78)),
    ("LeftThigh", "Hips", (0.095, 0.0, 0.92), (0.10, 0.0, 0.50)),
    ("LeftShin", "LeftThigh", (0.10, 0.0, 0.50), (0.10, 0.015, 0.10)),
    ("LeftFoot", "LeftShin", (0.10, 0.015, 0.10), (0.10, -0.14, 0.03)),
    ("RightThigh", "Hips", (-0.095, 0.0, 0.92), (-0.10, 0.0, 0.50)),
    ("RightShin", "RightThigh", (-0.10, 0.0, 0.50), (-0.10, 0.015, 0.10)),
    ("RightFoot", "RightShin", (-0.10, 0.015, 0.10), (-0.10, -0.14, 0.03)),
]


def create_armature(name: str, scale: float = 1.0) -> bpy.types.Object:
    arm_data = bpy.data.armatures.new(name)
    arm_obj = bpy.data.objects.new(name, arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    edit_bones = arm_data.edit_bones
    created: dict[str, bpy.types.EditBone] = {}
    for bname, parent_name, head, tail in BONE_DEFS:
        eb = edit_bones.new(bname)
        eb.head = Vector(head) * scale
        eb.tail = Vector(tail) * scale
        if parent_name is not None:
            eb.parent = created[parent_name]
        created[bname] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def attach_rigid_bone_part(obj: bpy.types.Object, arm_obj: bpy.types.Object, bone_name: str) -> None:
    """Bind a sculpted anatomical/garment mesh cleanly to a single bone vertex group."""
    vg = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
    all_verts = [v.index for v in obj.data.vertices]
    if all_verts:
        vg.add(all_verts, 1.0, "REPLACE")
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    obj.parent = arm_obj


def _make_capsule_mesh(
    name: str,
    radius_bottom: float,
    radius_top: float,
    length: float,
    loc: tuple[float, float, float],
    mat: bpy.types.Material,
    scale_xy: tuple[float, float] = (1.0, 1.0),
    rot: tuple[float, float, float] = (0.0, 0.0, 0.0),
    segments: int = 16,
) -> bpy.types.Object:
    """Smooth tapered anatomical segment."""
    profile = []
    steps = 6
    half = length * 0.5
    for i in range(steps + 1):
        t = i / float(steps)
        z = -half + t * length
        r = radius_bottom + (radius_top - radius_bottom) * t
        bulge = 1.0 + 0.08 * math.sin(t * math.pi)
        profile.append((r * bulge, z))
    obj = lib.add_lathe(name, profile, loc, mat, segments=segments, rotation=rot, smooth=True)
    obj.scale = Vector((scale_xy[0], scale_xy[1], 1.0))
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return obj


def build_character_meshes(arm_obj: bpy.types.Object, archetype: str, scale: float) -> None:
    """Build cohesive, recognizable sculpted character anatomy & garments for each GTEX role."""
    skin = lib.get_or_create_material("GTEX_Skin", (0.58, 0.39, 0.28, 1.0), 0.0, 0.58)
    hair = lib.get_or_create_material("GTEX_Hair", (0.10, 0.08, 0.07, 1.0), 0.0, 0.78)
    shoe_mat = lib.get_or_create_material("GTEX_Boots", (0.08, 0.09, 0.11, 1.0), 0.12, 0.36, coat_weight=0.3)

    if archetype == "executive":
        torso_mat = lib.get_or_create_material("GTEX_SuitJacket", (0.07, 0.10, 0.16, 1.0), 0.05, 0.62, texture_pattern="fabric", texture_color_b=(0.04, 0.06, 0.10))
        shirt_mat = lib.get_or_create_material("GTEX_Shirt", (0.92, 0.93, 0.95, 1.0), 0.0, 0.72)
        tie_mat = lib.get_or_create_material("GTEX_AccentTie", (0.78, 0.58, 0.20, 1.0), 0.18, 0.36)
        pants_mat = lib.get_or_create_material("GTEX_Trousers", (0.06, 0.09, 0.14, 1.0), 0.04, 0.66)
        is_kit = False
    elif archetype == "manager":
        torso_mat = lib.get_or_create_material("GTEX_SuitJacket", (0.10, 0.20, 0.28, 1.0), 0.04, 0.58, texture_pattern="fabric", texture_color_b=(0.06, 0.13, 0.19))
        shirt_mat = lib.get_or_create_material("GTEX_Shirt", (0.14, 0.16, 0.20, 1.0), 0.0, 0.78)
        tie_mat = lib.get_or_create_material("GTEX_AccentTie", (0.06, 0.72, 0.50, 1.0), 0.20, 0.38)
        pants_mat = lib.get_or_create_material("GTEX_Trousers", (0.09, 0.11, 0.15, 1.0), 0.02, 0.70)
        is_kit = False
    elif archetype == "medical":
        torso_mat = lib.get_or_create_material("GTEX_SuitJacket", (0.86, 0.91, 0.93, 1.0), 0.02, 0.48)
        shirt_mat = lib.get_or_create_material("GTEX_Shirt", (0.06, 0.50, 0.54, 1.0), 0.02, 0.68)
        tie_mat = lib.get_or_create_material("GTEX_AccentTie", (0.90, 0.32, 0.48, 1.0), 0.1, 0.42)
        pants_mat = lib.get_or_create_material("GTEX_Trousers", (0.08, 0.42, 0.46, 1.0), 0.02, 0.72)
        is_kit = False
    elif archetype == "scout":
        torso_mat = lib.get_or_create_material("GTEX_SuitJacket", (0.28, 0.23, 0.19, 1.0), 0.03, 0.68, texture_pattern="fabric", texture_color_b=(0.18, 0.14, 0.11))
        shirt_mat = lib.get_or_create_material("GTEX_Shirt", (0.84, 0.87, 0.90, 1.0), 0.0, 0.74)
        tie_mat = lib.get_or_create_material("GTEX_AccentTie", (0.22, 0.52, 0.82, 1.0), 0.1, 0.48)
        pants_mat = lib.get_or_create_material("GTEX_Trousers", (0.17, 0.19, 0.23, 1.0), 0.02, 0.74)
        is_kit = False
    elif archetype == "academy":
        torso_mat = lib.get_or_create_material("GTEX_KitShirt", (0.06, 0.58, 0.42, 1.0), 0.02, 0.72, texture_pattern="fabric", texture_color_b=(0.04, 0.42, 0.30))
        shirt_mat = lib.get_or_create_material("GTEX_KitAccent", (0.95, 0.76, 0.24, 1.0), 0.05, 0.62)
        tie_mat = shirt_mat
        pants_mat = lib.get_or_create_material("GTEX_KitShorts", (0.08, 0.12, 0.18, 1.0), 0.02, 0.76)
        shoe_mat = lib.get_or_create_material("GTEX_Boots", (0.92, 0.46, 0.10, 1.0), 0.18, 0.32, coat_weight=0.4)
        is_kit = True
    else:  # player
        torso_mat = lib.get_or_create_material("GTEX_KitShirt", (0.05, 0.44, 0.34, 1.0), 0.02, 0.70, texture_pattern="fabric", texture_color_b=(0.03, 0.30, 0.23))
        shirt_mat = lib.get_or_create_material("GTEX_KitAccent", (0.95, 0.96, 0.98, 1.0), 0.05, 0.62)
        tie_mat = shirt_mat
        pants_mat = lib.get_or_create_material("GTEX_KitShorts", (0.92, 0.93, 0.95, 1.0), 0.02, 0.74)
        shoe_mat = lib.get_or_create_material("GTEX_Boots", (0.88, 0.16, 0.18, 1.0), 0.20, 0.30, coat_weight=0.45)
        is_kit = True

    sock_mat = lib.get_or_create_material("GTEX_KitSocks", (0.05, 0.44, 0.34, 1.0), 0.02, 0.80) if is_kit else pants_mat
    s = scale
    shoulder_w = 1.04 if archetype == "player" else (0.94 if archetype == "academy" else 1.0)

    # Pelvis / Hips
    hips = _make_capsule_mesh("Pelvis", 0.145 * s, 0.135 * s, 0.18 * s, (0, 0, 0.93 * s), pants_mat, (1.28, 0.86))
    attach_rigid_bone_part(hips, arm_obj, "Hips")

    # Spine & Chest
    spine = _make_capsule_mesh("TorsoLower", 0.132 * s, 0.155 * s, 0.22 * s, (0, 0, 1.13 * s), torso_mat, (1.24, 0.82))
    attach_rigid_bone_part(spine, arm_obj, "Spine")

    chest = _make_capsule_mesh("TorsoChest", 0.156 * s, 0.185 * s * shoulder_w, 0.24 * s, (0, 0, 1.34 * s), torso_mat, (1.18, 0.74))
    attach_rigid_bone_part(chest, arm_obj, "Chest")
    # Rounded shoulder yoke & deltoid caps eliminate any flat box-shoulder shelf!
    yoke = lib.add_uv_sphere("ShoulderYoke", 0.16 * s * shoulder_w, (0, 0, 1.43 * s), torso_mat, scale=(1.32, 0.78, 0.44), segments=20, rings=10)
    attach_rigid_bone_part(yoke, arm_obj, "Chest")
    for sgn in (-1.0, 1.0):
        delt = lib.add_uv_sphere(f"Deltoid_{'L' if sgn > 0 else 'R'}", 0.072 * s, (sgn * 0.195 * s * shoulder_w, 0, 1.41 * s), torso_mat, scale=(0.95, 0.9, 1.0), segments=14, rings=10)
        attach_rigid_bone_part(delt, arm_obj, "Chest")

    if not is_kit:
        # Lapels / shirt front / tie / chest badge
        shirt_v = lib.add_beveled_box("ShirtFront", (0.11 * s, 0.05 * s, 0.28 * s), (0, -0.115 * s, 1.32 * s), shirt_mat, bevel=0.008 * s)
        attach_rigid_bone_part(shirt_v, arm_obj, "Chest")
        tie = lib.add_beveled_box("Tie", (0.042 * s, 0.028 * s, 0.24 * s), (0, -0.135 * s, 1.30 * s), tie_mat, bevel=0.006 * s)
        attach_rigid_bone_part(tie, arm_obj, "Chest")
        for sx in (-1, 1):
            lapel = lib.add_beveled_box(f"Lapel_{sx}", (0.065 * s, 0.04 * s, 0.24 * s), (sx * 0.072 * s, -0.125 * s, 1.34 * s), torso_mat, rotation=(0, sx * 0.22, 0), bevel=0.007 * s)
            attach_rigid_bone_part(lapel, arm_obj, "Chest")
        badge = lib.add_beveled_box("LapelPin", (0.032 * s, 0.015 * s, 0.032 * s), (0.10 * s, -0.138 * s, 1.39 * s), tie_mat, bevel=0.005 * s)
        attach_rigid_bone_part(badge, arm_obj, "Chest")
    else:
        collar = lib.add_torus("KitCollar", 0.078 * s, 0.016 * s, (0, 0, 1.46 * s), shirt_mat, major_seg=20, minor_seg=8)
        attach_rigid_bone_part(collar, arm_obj, "Chest")
        crest = lib.add_beveled_box("ClubCrestPatch", (0.042 * s, 0.014 * s, 0.048 * s), (0.095 * s, -0.13 * s, 1.37 * s), shirt_mat, bevel=0.006 * s)
        attach_rigid_bone_part(crest, arm_obj, "Chest")

    # Neck & Sculpted Head
    neck = lib.add_cylinder("Neck", 0.056 * s, 0.052 * s, 0.12 * s, (0, -0.005 * s, 1.50 * s), skin, segments=14)
    attach_rigid_bone_part(neck, arm_obj, "Neck")

    head = lib.add_uv_sphere("Head", 0.112 * s, (0, -0.012 * s, 1.645 * s), skin, scale=(0.88, 0.96, 1.08), segments=20, rings=14)
    attach_rigid_bone_part(head, arm_obj, "Head")

    nose = lib.add_beveled_box("Nose", (0.022 * s, 0.030 * s, 0.042 * s), (0, -0.118 * s, 1.635 * s), skin, rotation=(0.22, 0, 0), bevel=0.008 * s, smooth=True)
    attach_rigid_bone_part(nose, arm_obj, "Head")
    for sx in (-1, 1):
        ear = lib.add_uv_sphere(f"Ear_{sx}", 0.022 * s, (sx * 0.098 * s, 0.0, 1.64 * s), skin, scale=(0.55, 0.9, 1.2), segments=10, rings=8)
        attach_rigid_bone_part(ear, arm_obj, "Head")
        eye = lib.add_uv_sphere(f"Eye_{sx}", 0.014 * s, (sx * 0.038 * s, -0.102 * s, 1.662 * s), lib.get_or_create_material("GTEX_EyeDark", (0.05, 0.05, 0.06, 1.0), 0.1, 0.15), segments=10, rings=8)
        attach_rigid_bone_part(eye, arm_obj, "Head")

    hair_cap = lib.add_uv_sphere("HairCap", 0.116 * s, (0, 0.005 * s, 1.692 * s), hair, scale=(0.94, 1.02, 0.72), segments=20, rings=12)
    attach_rigid_bone_part(hair_cap, arm_obj, "Head")

    # Arms & Hands
    for side, sgn in (("Left", 1.0), ("Right", -1.0)):
        ua_mat = torso_mat if not is_kit else torso_mat
        fa_mat = torso_mat if not is_kit else skin
        ua = _make_capsule_mesh(f"{side}UpperArm", 0.050 * s, 0.062 * s, 0.28 * s, (sgn * 0.228 * s, 0, 1.285 * s), ua_mat, rot=(0, -sgn * 0.24, 0), segments=14)
        attach_rigid_bone_part(ua, arm_obj, f"{side}UpperArm")
        fa = _make_capsule_mesh(f"{side}ForeArm", 0.042 * s, 0.049 * s, 0.26 * s, (sgn * 0.272 * s, -0.01 * s, 1.025 * s), fa_mat, rot=(0.08, -sgn * 0.08, 0), segments=14)
        attach_rigid_bone_part(fa, arm_obj, f"{side}ForeArm")
        hand = lib.add_uv_sphere(f"{side}Hand", 0.040 * s, (sgn * 0.288 * s, -0.025 * s, 0.855 * s), skin, scale=(0.68, 0.96, 1.35), segments=12, rings=8)
        attach_rigid_bone_part(hand, arm_obj, f"{side}Hand")

    # Legs, Socks & Sculpted Shoes/Boots
    for side, sgn in (("Left", 1.0), ("Right", -1.0)):
        if is_kit:
            shorts_leg = _make_capsule_mesh(f"{side}Shorts", 0.088 * s, 0.095 * s, 0.24 * s, (sgn * 0.098 * s, 0, 0.78 * s), pants_mat, segments=14)
            attach_rigid_bone_part(shorts_leg, arm_obj, f"{side}Thigh")
            thigh = _make_capsule_mesh(f"{side}ThighSkin", 0.064 * s, 0.078 * s, 0.24 * s, (sgn * 0.098 * s, 0, 0.59 * s), skin, segments=14)
            attach_rigid_bone_part(thigh, arm_obj, f"{side}Thigh")
        else:
            thigh = _make_capsule_mesh(f"{side}Thigh", 0.068 * s, 0.088 * s, 0.44 * s, (sgn * 0.098 * s, 0, 0.71 * s), pants_mat, segments=14)
            attach_rigid_bone_part(thigh, arm_obj, f"{side}Thigh")

        shin = _make_capsule_mesh(f"{side}Shin", 0.044 * s, 0.064 * s, 0.41 * s, (sgn * 0.10 * s, 0.008 * s, 0.295 * s), sock_mat, segments=14)
        attach_rigid_bone_part(shin, arm_obj, f"{side}Shin")

        boot = lib.add_beveled_box(f"{side}Shoe", (0.095 * s, 0.24 * s, 0.075 * s), (sgn * 0.10 * s, -0.055 * s, 0.040 * s), shoe_mat, bevel=0.025 * s, segments=3, smooth=True)
        attach_rigid_bone_part(boot, arm_obj, f"{side}Foot")

    # Role prop socket on right hand
    prop_sock = lib.add_socket(f"socket_hand_prop_{archetype}", (-0.29 * s, -0.04 * s, 0.84 * s), role="hand_prop")
    prop_sock.parent = arm_obj
    head_sock = lib.add_socket("socket_head_label", (0, 0, 1.92 * s), role="nameplate")
    head_sock.parent = arm_obj


# ---------------------------------------------------------------------------
# Keyframed Animation Library (10 Reusable Living-Club Actions)
# ---------------------------------------------------------------------------

def _pose_rot(arm_obj: bpy.types.Object, bone: str, rx: float, ry: float, rz: float, frame: int) -> None:
    pb = arm_obj.pose.bones.get(bone)
    if pb is None:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler((rx, ry, rz), "XYZ")
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def _pose_loc(arm_obj: bpy.types.Object, bone: str, x: float, y: float, z: float, frame: int) -> None:
    pb = arm_obj.pose.bones.get(bone)
    if pb is None:
        return
    pb.location = Vector((x, y, z))
    pb.keyframe_insert(data_path="location", frame=frame)


def _reset_pose(arm_obj: bpy.types.Object) -> None:
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        pb.location = Vector((0.0, 0.0, 0.0))


def _record_action(arm_obj: bpy.types.Object, name: str, keyframes: dict[int, dict[str, tuple[float, float, float]]], hip_locs: dict[int, tuple[float, float, float]] | None = None) -> None:
    act = bpy.data.actions.new(name=name)
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = act
    for frame in sorted(keyframes.keys()):
        _reset_pose(arm_obj)
        for bone, rot in keyframes[frame].items():
            _pose_rot(arm_obj, bone, rot[0], rot[1], rot[2], frame)
        if hip_locs and frame in hip_locs:
            loc = hip_locs[frame]
            _pose_loc(arm_obj, "Hips", loc[0], loc[1], loc[2], frame)
    # Push onto NLA strip so glTF exporter reliably emits all 10 named actions
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name=name, start=1, action=act)
    strip.name = name
    arm_obj.animation_data.action = None


def build_animations(arm_obj: bpy.types.Object) -> None:
    # 1. Idle breathing & subtle head scan
    _record_action(arm_obj, "idle", {
        1:  {"Chest": (0.0, 0.0, 0.0), "Head": (0.0, 0.0, 0.04), "LeftUpperArm": (0.04, 0.0, 0.08), "RightUpperArm": (0.04, 0.0, -0.08)},
        24: {"Chest": (-0.03, 0.0, 0.0), "Head": (-0.02, 0.0, -0.06), "LeftUpperArm": (0.06, 0.0, 0.11), "RightUpperArm": (0.06, 0.0, -0.11)},
        48: {"Chest": (0.0, 0.0, 0.0), "Head": (0.0, 0.0, 0.04), "LeftUpperArm": (0.04, 0.0, 0.08), "RightUpperArm": (0.04, 0.0, -0.08)},
    }, {1: (0, 0, 0), 24: (0, 0, 0.008), 48: (0, 0, 0)})

    # 2. Walk stride cycle
    _record_action(arm_obj, "walk", {
        1:  {"LeftThigh": (0.48, 0, 0), "LeftShin": (-0.18, 0, 0), "RightThigh": (-0.42, 0, 0), "RightShin": (-0.36, 0, 0), "LeftUpperArm": (-0.38, 0, 0.06), "RightUpperArm": (0.38, 0, -0.06), "Chest": (0.04, 0, 0.08)},
        16: {"LeftThigh": (-0.42, 0, 0), "LeftShin": (-0.36, 0, 0), "RightThigh": (0.48, 0, 0), "RightShin": (-0.18, 0, 0), "LeftUpperArm": (0.38, 0, 0.06), "RightUpperArm": (-0.38, 0, -0.06), "Chest": (0.04, 0, -0.08)},
        31: {"LeftThigh": (0.48, 0, 0), "LeftShin": (-0.18, 0, 0), "RightThigh": (-0.42, 0, 0), "RightShin": (-0.36, 0, 0), "LeftUpperArm": (-0.38, 0, 0.06), "RightUpperArm": (0.38, 0, -0.06), "Chest": (0.04, 0, 0.08)},
    }, {1: (0, 0, 0.02), 8: (0, 0, -0.015), 16: (0, 0, 0.02), 24: (0, 0, -0.015), 31: (0, 0, 0.02)})

    # 3. Athletic Run
    _record_action(arm_obj, "run", {
        1:  {"Spine": (0.14, 0, 0), "LeftThigh": (0.85, 0, 0), "LeftShin": (-0.65, 0, 0), "RightThigh": (-0.62, 0, 0), "RightShin": (-0.95, 0, 0), "LeftUpperArm": (-0.75, 0, 0.12), "LeftForeArm": (-0.95, 0, 0), "RightUpperArm": (0.72, 0, -0.12), "RightForeArm": (-0.95, 0, 0)},
        11: {"Spine": (0.14, 0, 0), "LeftThigh": (-0.62, 0, 0), "LeftShin": (-0.95, 0, 0), "RightThigh": (0.85, 0, 0), "RightShin": (-0.65, 0, 0), "LeftUpperArm": (0.72, 0, 0.12), "LeftForeArm": (-0.95, 0, 0), "RightUpperArm": (-0.75, 0, -0.12), "RightForeArm": (-0.95, 0, 0)},
        21: {"Spine": (0.14, 0, 0), "LeftThigh": (0.85, 0, 0), "LeftShin": (-0.65, 0, 0), "RightThigh": (-0.62, 0, 0), "RightShin": (-0.95, 0, 0), "LeftUpperArm": (-0.75, 0, 0.12), "LeftForeArm": (-0.95, 0, 0), "RightUpperArm": (0.72, 0, -0.12), "RightForeArm": (-0.95, 0, 0)},
    }, {1: (0, 0, 0.05), 6: (0, 0, -0.02), 11: (0, 0, 0.05), 16: (0, 0, -0.02), 21: (0, 0, 0.05)})

    # 4. Sit (desk/boardroom)
    _record_action(arm_obj, "sit", {
        1:  {"LeftThigh": (1.42, 0, 0), "LeftShin": (-1.42, 0, 0), "RightThigh": (1.42, 0, 0), "RightShin": (-1.42, 0, 0), "LeftUpperArm": (0.38, 0, 0.08), "LeftForeArm": (-0.85, 0, 0), "RightUpperArm": (0.38, 0, -0.08), "RightForeArm": (-0.85, 0, 0), "Head": (0.04, 0, 0.05)},
        24: {"LeftThigh": (1.42, 0, 0), "LeftShin": (-1.42, 0, 0), "RightThigh": (1.42, 0, 0), "RightShin": (-1.42, 0, 0), "LeftUpperArm": (0.38, 0, 0.08), "LeftForeArm": (-0.85, 0, 0), "RightUpperArm": (0.38, 0, -0.08), "RightForeArm": (-0.85, 0, 0), "Head": (0.0, 0, -0.05)},
        48: {"LeftThigh": (1.42, 0, 0), "LeftShin": (-1.42, 0, 0), "RightThigh": (1.42, 0, 0), "RightShin": (-1.42, 0, 0), "LeftUpperArm": (0.38, 0, 0.08), "LeftForeArm": (-0.85, 0, 0), "RightUpperArm": (0.38, 0, -0.08), "RightForeArm": (-0.85, 0, 0), "Head": (0.04, 0, 0.05)},
    }, {1: (0, 0, -0.36), 48: (0, 0, -0.36)})

    # 5. Work / Typing
    _record_action(arm_obj, "work_type", {
        1:  {"Spine": (0.14, 0, 0), "Head": (0.20, 0, 0), "LeftUpperArm": (0.62, 0, 0.14), "LeftForeArm": (-1.05, 0, 0), "RightUpperArm": (0.62, 0, -0.14), "RightForeArm": (-1.18, 0, 0)},
        10: {"Spine": (0.14, 0, 0), "Head": (0.22, 0, 0.03), "LeftUpperArm": (0.62, 0, 0.14), "LeftForeArm": (-1.18, 0, 0), "RightUpperArm": (0.62, 0, -0.14), "RightForeArm": (-1.02, 0, 0)},
        20: {"Spine": (0.14, 0, 0), "Head": (0.20, 0, 0), "LeftUpperArm": (0.62, 0, 0.14), "LeftForeArm": (-1.05, 0, 0), "RightUpperArm": (0.62, 0, -0.14), "RightForeArm": (-1.18, 0, 0)},
    })

    # 6. Talk (gesturing conversation)
    _record_action(arm_obj, "talk", {
        1:  {"Head": (0.02, 0, 0.06), "LeftUpperArm": (0.45, 0, 0.16), "LeftForeArm": (-0.92, 0, 0), "RightUpperArm": (0.18, 0, -0.10), "RightForeArm": (-0.42, 0, 0)},
        18: {"Head": (-0.06, 0, -0.06), "LeftUpperArm": (0.18, 0, 0.10), "LeftForeArm": (-0.42, 0, 0), "RightUpperArm": (0.62, 0, -0.18), "RightForeArm": (-1.08, 0, 0)},
        36: {"Head": (0.02, 0, 0.06), "LeftUpperArm": (0.45, 0, 0.16), "LeftForeArm": (-0.92, 0, 0), "RightUpperArm": (0.18, 0, -0.10), "RightForeArm": (-0.42, 0, 0)},
    })

    # 7. Meeting Listen
    _record_action(arm_obj, "meeting_listen", {
        1:  {"Spine": (0.06, 0, 0), "Head": (0.0, 0, 0.0), "LeftUpperArm": (0.08, 0, 0.12), "RightUpperArm": (0.08, 0, -0.12)},
        20: {"Spine": (0.08, 0, 0), "Head": (0.16, 0, 0.0), "LeftUpperArm": (0.08, 0, 0.12), "RightUpperArm": (0.08, 0, -0.12)},
        40: {"Spine": (0.06, 0, 0), "Head": (0.0, 0, 0.0), "LeftUpperArm": (0.08, 0, 0.12), "RightUpperArm": (0.08, 0, -0.12)},
    })

    # 8. Celebrate
    _record_action(arm_obj, "celebrate", {
        1:  {"Chest": (-0.14, 0, 0), "Head": (-0.18, 0, 0), "LeftUpperArm": (2.55, 0, 0.35), "RightUpperArm": (2.55, 0, -0.35), "LeftForeArm": (-0.35, 0, 0), "RightForeArm": (-0.35, 0, 0)},
        14: {"Chest": (-0.18, 0, 0), "Head": (-0.22, 0, 0.08), "LeftUpperArm": (2.75, 0, 0.42), "RightUpperArm": (2.75, 0, -0.42), "LeftForeArm": (-0.55, 0, 0), "RightForeArm": (-0.55, 0, 0)},
        28: {"Chest": (-0.14, 0, 0), "Head": (-0.18, 0, 0), "LeftUpperArm": (2.55, 0, 0.35), "RightUpperArm": (2.55, 0, -0.35), "LeftForeArm": (-0.35, 0, 0), "RightForeArm": (-0.35, 0, 0)},
    }, {1: (0, 0, 0.0), 14: (0, 0, 0.08), 28: (0, 0, 0.0)})

    # 9. Concerned (tension / poor result / board pressure)
    _record_action(arm_obj, "concerned", {
        1:  {"Spine": (0.14, 0, 0), "Chest": (0.08, 0, 0), "Head": (0.24, 0, -0.12), "LeftUpperArm": (0.12, 0, 0.06), "RightUpperArm": (0.95, 0, -0.16), "RightForeArm": (-1.45, 0, 0)},
        24: {"Spine": (0.16, 0, 0), "Chest": (0.10, 0, 0), "Head": (0.28, 0, 0.12), "LeftUpperArm": (0.12, 0, 0.06), "RightUpperArm": (0.95, 0, -0.16), "RightForeArm": (-1.45, 0, 0)},
        48: {"Spine": (0.14, 0, 0), "Chest": (0.08, 0, 0), "Head": (0.24, 0, -0.12), "LeftUpperArm": (0.12, 0, 0.06), "RightUpperArm": (0.95, 0, -0.16), "RightForeArm": (-1.45, 0, 0)},
    })

    # 10. Injured / Rest
    _record_action(arm_obj, "injured_rest", {
        1:  {"Spine": (0.18, 0, 0.06), "Head": (0.26, 0, 0), "RightThigh": (0.24, 0, -0.06), "RightShin": (-0.38, 0, 0), "RightUpperArm": (0.36, 0, -0.14), "RightForeArm": (-0.95, 0, 0)},
        24: {"Spine": (0.20, 0, 0.08), "Head": (0.30, 0, 0.04), "RightThigh": (0.26, 0, -0.06), "RightShin": (-0.42, 0, 0), "RightUpperArm": (0.36, 0, -0.14), "RightForeArm": (-0.95, 0, 0)},
        48: {"Spine": (0.18, 0, 0.06), "Head": (0.26, 0, 0), "RightThigh": (0.24, 0, -0.06), "RightShin": (-0.38, 0, 0), "RightUpperArm": (0.36, 0, -0.14), "RightForeArm": (-0.95, 0, 0)},
    }, {1: (0, 0, -0.05), 48: (0, 0, -0.05)})


ARCHETYPES: list[tuple[str, str, float]] = [
    ("gtex_char_executive", "executive", 1.01),
    ("gtex_char_manager", "manager", 1.02),
    ("gtex_char_medical", "medical", 0.99),
    ("gtex_char_scout", "scout", 1.00),
    ("gtex_char_player", "player", 1.03),
    ("gtex_char_academy", "academy", 0.95),
]


def main() -> None:
    entries: list[dict[str, Any]] = []
    for asset_id, archetype, scale in ARCHETYPES:
        lib.clear_all_objects()
        arm = create_armature(f"{asset_id}_rig", scale=scale)
        build_character_meshes(arm, archetype, scale=scale)
        build_animations(arm)

        # Ensure glTF exporter samples NLA tracks cleanly by baking actions with export_nla_strips=True via direct override
        blend_path = lib.BLEND_ROOT / "characters" / f"{asset_id}.blend"
        glb_path = OUT_DIR / f"{asset_id}.glb"
        blend_path.parent.mkdir(parents=True, exist_ok=True)
        glb_path.parent.mkdir(parents=True, exist_ok=True)

        bpy.context.view_layer.update()
        stats = lib.scene_stats()
        bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
        bpy.ops.export_scene.gltf(
            filepath=str(glb_path),
            export_format="GLB",
            export_yup=True,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_skins=True,
            export_animations=True,
            export_animation_mode="NLA_TRACKS",
            export_force_sampling=True,
            export_extras=True,
        )
        size_bytes = glb_path.stat().st_size
        entry = {
            "asset_id": asset_id,
            "category": "characters",
            "archetype": archetype,
            "blend_source": blend_path.resolve().relative_to(lib.REPO_ROOT.resolve()).as_posix(),
            "runtime_glb": "/" + glb_path.resolve().relative_to((lib.REPO_ROOT / "frontend" / "react-shell" / "public").resolve()).as_posix(),
            "size_bytes": size_bytes,
            "coordinate_system": "Right-handed Y-up (glTF 2.0), feet at Y=0",
            "unit_scale": f"1 unit = 1m (height scale {scale})",
            "provenance": "original_gtex_blender (GTEX proprietary, authored in Blender 5.3.1)",
            "status": "exported",
            "used_in": ["ClubOperationsCentre3D", "AcademyGroundScene", "GtexCharacterSystem"],
            **stats,
        }
        print(f"[GTEX-BLENDER] Character {asset_id}: {size_bytes:,} B | {stats['triangles']:,} tris | {stats['materials']} mats | anims={len(stats['animations'])}")
        entries.append(entry)

    lib.write_manifest_entries(MANIFEST_PATH, entries)


if __name__ == "__main__":
    main()
