"""
GTEX Blender 5.3 Production Library (`gtex_blender_lib.py`)
Shared helper primitives for repeatable authoring of native `.blend` source files
and runtime-ready glTF 2.0 (`.glb`) exports with PBR textures, smooth/beveled
architectural & industrial geometry, rigged character helpers, LOD generation,
and named runtime binding nodes (`screen_*`, `hotspot_*`, `door_*`, `socket_*`, `camera_*`).

Coordinate convention:
- Blender authoring: Right-handed Z-up (`+Z` up, `-Y` front toward camera).
- glTF 2.0 export (`export_yup=True`): Right-handed Y-up (`+Y` up, `+Z` front).
  Blender `(x, y, z)` -> Three.js `(x, z, -y)`.
- Interiors, characters, props, vehicles, luxury assets: `1 unit = 1 meter`.
- Campus grid buildings: `1 unit = 1 campus grid tile (12m x 12m)` centered bottom at `(0,0,0)`.
"""

from __future__ import annotations

import json
import math
import os
import random
from pathlib import Path
from typing import Any, Iterable, Sequence

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
BLEND_ROOT = REPO_ROOT / "assets" / "blender"
WORLD_PUBLIC_DIR = REPO_ROOT / "frontend" / "react-shell" / "public" / "models" / "gtex_world"
SHOWROOM_PUBLIC_DIR = REPO_ROOT / "frontend" / "react-shell" / "public" / "assets" / "showroom"
CAMPUS_PUBLIC_DIR = REPO_ROOT / "frontend" / "react-shell" / "public" / "models" / "campus"


# ---------------------------------------------------------------------------
# Scene Lifecycle & Collection Management
# ---------------------------------------------------------------------------

def reset_scene(unit_scale: float = 1.0) -> bpy.types.Scene:
    """Clear the default scene cleanly without reloading factory settings."""
    bpy.ops.wm.read_empty() if hasattr(bpy.ops.wm, "read_empty") else bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = unit_scale
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items} else "BLENDER_EEVEE"
    return scene


def clear_all_objects() -> bpy.types.Scene:
    """Safe clear suitable even inside persistent Blender sessions."""
    scene = bpy.context.scene
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)
    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img)
    for arm in list(bpy.data.armatures):
        if arm.users == 0:
            bpy.data.armatures.remove(arm)
    for act in list(bpy.data.actions):
        if act.users == 0:
            bpy.data.actions.remove(act)
    for cam in list(bpy.data.cameras):
        if cam.users == 0:
            bpy.data.cameras.remove(cam)
    for col in list(bpy.data.collections):
        if col.users == 0:
            bpy.data.collections.remove(col)
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


def ensure_collection(name: str, parent: bpy.types.Collection | None = None) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        target = parent or bpy.context.scene.collection
        target.children.link(col)
    return col


def link_object(obj: bpy.types.Object, collection: bpy.types.Collection | None = None) -> bpy.types.Object:
    target = collection or bpy.context.scene.collection
    if obj.name not in target.objects:
        target.objects.link(obj)
    for col in list(obj.users_collection):
        if col != target:
            col.objects.unlink(obj)
    return obj


# ---------------------------------------------------------------------------
# Procedural Texture Baking (Compact Embedded PNG-ready Images)
# ---------------------------------------------------------------------------

def _clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def _hash2(ix: int, iy: int, seed: int) -> float:
    n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFFFF) / float(0xFFFFFF)


def _smooth_noise(x: float, y: float, seed: int) -> float:
    ix, iy = int(math.floor(x)), int(math.floor(y))
    fx, fy = x - ix, y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    a = _hash2(ix, iy, seed)
    b = _hash2(ix + 1, iy, seed)
    c = _hash2(ix, iy + 1, seed)
    d = _hash2(ix + 1, iy + 1, seed)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy


def make_procedural_image(
    name: str,
    width: int,
    height: int,
    pattern: str,
    color_a: tuple[float, float, float],
    color_b: tuple[float, float, float],
    seed: int = 42,
) -> bpy.types.Image:
    """Create a compact tileable PBR albedo texture directly in Blender memory."""
    existing = bpy.data.images.get(name)
    if existing is not None:
        return existing
    img = bpy.data.images.new(name=name, width=width, height=height, alpha=False, float_buffer=False)
    pixels = [0.0] * (width * height * 4)
    for py in range(height):
        v = py / float(height)
        for px in range(width):
            u = px / float(width)
            if pattern == "wood":
                grain = math.sin((v * 26.0 + _smooth_noise(u * 4.0, v * 12.0, seed) * 2.8) * math.pi)
                plank = 0.08 * math.sin(v * 6.0 * math.pi)
                t = _clamp01(0.5 + 0.38 * grain + plank)
            elif pattern == "marble":
                n = _smooth_noise(u * 5.0, v * 5.0, seed) + 0.5 * _smooth_noise(u * 10.0, v * 10.0, seed + 7)
                vein = abs(math.sin((u * 3.0 + v * 2.0 + n * 1.4) * math.pi))
                t = _clamp01(vein ** 0.45)
            elif pattern == "carbon":
                cx = (px // 4) % 2
                cy = (py // 4) % 2
                t = 0.85 if ((cx + cy) % 2 == 0) else 0.15
                t += 0.08 * math.sin((px + py) * 0.8)
                t = _clamp01(t)
            elif pattern == "turf":
                stripe = 0.35 if ((int(u * 10) % 2) == 0) else 0.65
                n = _smooth_noise(u * 32.0, v * 32.0, seed)
                t = _clamp01(stripe + (n - 0.5) * 0.25)
            elif pattern == "concrete":
                n = _smooth_noise(u * 8.0, v * 8.0, seed) * 0.65 + _smooth_noise(u * 24.0, v * 24.0, seed + 13) * 0.35
                seam = 0.06 if (px % 64 == 0 or py % 64 == 0) else 0.0
                t = _clamp01(n - seam)
            elif pattern == "fabric":
                weave = 0.5 + 0.25 * math.sin(u * 120.0 * math.pi) * math.sin(v * 120.0 * math.pi)
                n = _smooth_noise(u * 12.0, v * 12.0, seed)
                t = _clamp01(weave * 0.7 + n * 0.3)
            elif pattern == "brushed":
                streak = _smooth_noise(u * 3.0, v * 48.0, seed)
                t = _clamp01(0.35 + streak * 0.5)
            elif pattern == "leather":
                n = _smooth_noise(u * 28.0, v * 28.0, seed)
                pore = _smooth_noise(u * 64.0, v * 64.0, seed + 3)
                t = _clamp01(n * 0.65 + pore * 0.35)
            else:
                t = _clamp01(_smooth_noise(u * 10.0, v * 10.0, seed))
            r = color_a[0] + (color_b[0] - color_a[0]) * t
            g = color_a[1] + (color_b[1] - color_a[1]) * t
            b = color_a[2] + (color_b[2] - color_a[2]) * t
            idx = (py * width + px) * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    img.pack()
    return img


# ---------------------------------------------------------------------------
# PBR Material Palette (Shared, Consolidated for Low Draw Calls)
# ---------------------------------------------------------------------------

def get_or_create_material(
    name: str,
    base_color: tuple[float, float, float, float] = (0.75, 0.75, 0.75, 1.0),
    metallic: float = 0.0,
    roughness: float = 0.55,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.08,
    texture_pattern: str | None = None,
    texture_color_b: tuple[float, float, float] | None = None,
    texture_size: int = 128,
) -> bpy.types.Material:
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if alpha < 0.999:
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "OPAQUE"
    if coat_weight > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    if emission is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    if texture_pattern is not None:
        c_b = texture_color_b or (
            _clamp01(base_color[0] * 0.72),
            _clamp01(base_color[1] * 0.72),
            _clamp01(base_color[2] * 0.72),
        )
        img = make_procedural_image(
            f"tex_{name}",
            texture_size,
            texture_size,
            texture_pattern,
            base_color[:3],
            c_b,
            seed=abs(hash(name)) % 9973,
        )
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        tex.location = (-360, 220)
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    return mat


def make_palette() -> dict[str, bpy.types.Material]:
    """GTEX Matchday Luxury curated PBR material library."""
    return {
        "walnut": get_or_create_material(
            "GTEX_Walnut", (0.24, 0.13, 0.07, 1.0), 0.05, 0.34, coat_weight=0.35,
            texture_pattern="wood", texture_color_b=(0.12, 0.06, 0.03),
        ),
        "oak": get_or_create_material(
            "GTEX_Oak", (0.48, 0.33, 0.19, 1.0), 0.02, 0.45,
            texture_pattern="wood", texture_color_b=(0.30, 0.19, 0.10),
        ),
        "marble_dark": get_or_create_material(
            "GTEX_MarbleDark", (0.07, 0.09, 0.12, 1.0), 0.08, 0.18, coat_weight=0.65,
            texture_pattern="marble", texture_color_b=(0.24, 0.27, 0.31),
        ),
        "marble_ivory": get_or_create_material(
            "GTEX_MarbleIvory", (0.86, 0.84, 0.79, 1.0), 0.04, 0.22, coat_weight=0.5,
            texture_pattern="marble", texture_color_b=(0.62, 0.59, 0.55),
        ),
        "concrete": get_or_create_material(
            "GTEX_Concrete", (0.70, 0.72, 0.74, 1.0), 0.06, 0.72,
            texture_pattern="concrete", texture_color_b=(0.54, 0.56, 0.59),
        ),
        "slate": get_or_create_material(
            "GTEX_Slate", (0.11, 0.14, 0.19, 1.0), 0.12, 0.62,
            texture_pattern="concrete", texture_color_b=(0.07, 0.09, 0.13),
        ),
        "plaster_wall": get_or_create_material(
            "GTEX_PlasterWall", (0.14, 0.17, 0.22, 1.0), 0.02, 0.78,
            texture_pattern="concrete", texture_color_b=(0.10, 0.13, 0.18),
        ),
        "plaster_light": get_or_create_material(
            "GTEX_PlasterLight", (0.84, 0.85, 0.87, 1.0), 0.0, 0.82,
            texture_pattern="concrete", texture_color_b=(0.74, 0.76, 0.79),
        ),
        "steel": get_or_create_material(
            "GTEX_BrushedSteel", (0.64, 0.69, 0.74, 1.0), 0.90, 0.28,
            texture_pattern="brushed", texture_color_b=(0.45, 0.49, 0.55),
        ),
        "titanium": get_or_create_material(
            "GTEX_Titanium", (0.36, 0.39, 0.43, 1.0), 0.94, 0.24,
            texture_pattern="brushed", texture_color_b=(0.22, 0.24, 0.28),
        ),
        "gold": get_or_create_material(
            "GTEX_ChampGold", (0.90, 0.70, 0.26, 1.0), 0.96, 0.18, coat_weight=0.25,
            texture_pattern="brushed", texture_color_b=(0.68, 0.48, 0.14),
        ),
        "rose_gold": get_or_create_material(
            "GTEX_RoseGold", (0.86, 0.57, 0.46, 1.0), 0.95, 0.20,
        ),
        "emerald": get_or_create_material(
            "GTEX_EmeraldAccent", (0.04, 0.68, 0.46, 1.0), 0.35, 0.28,
            emission=(0.04, 0.68, 0.46), emission_strength=0.45,
        ),
        "glass": get_or_create_material(
            "GTEX_Glass", (0.14, 0.34, 0.46, 1.0), 0.15, 0.06, alpha=0.34, coat_weight=0.8,
        ),
        "glass_dark": get_or_create_material(
            "GTEX_GlassDark", (0.05, 0.10, 0.16, 1.0), 0.20, 0.05, alpha=0.68, coat_weight=0.9,
        ),
        "water": get_or_create_material(
            "GTEX_HydroWater", (0.05, 0.60, 0.80, 1.0), 0.12, 0.04, alpha=0.72, coat_weight=0.9,
            emission=(0.02, 0.32, 0.45), emission_strength=0.35,
        ),
        "leather_dark": get_or_create_material(
            "GTEX_LeatherDark", (0.09, 0.08, 0.08, 1.0), 0.05, 0.42,
            texture_pattern="leather", texture_color_b=(0.04, 0.04, 0.04),
        ),
        "leather_cognac": get_or_create_material(
            "GTEX_LeatherCognac", (0.42, 0.21, 0.10, 1.0), 0.04, 0.44,
            texture_pattern="leather", texture_color_b=(0.25, 0.11, 0.05),
        ),
        "fabric_charcoal": get_or_create_material(
            "GTEX_FabricCharcoal", (0.14, 0.16, 0.20, 1.0), 0.0, 0.86,
            texture_pattern="fabric", texture_color_b=(0.09, 0.11, 0.14),
        ),
        "fabric_cream": get_or_create_material(
            "GTEX_FabricCream", (0.82, 0.79, 0.73, 1.0), 0.0, 0.88,
            texture_pattern="fabric", texture_color_b=(0.68, 0.64, 0.58),
        ),
        "carpet_navy": get_or_create_material(
            "GTEX_CarpetNavy", (0.07, 0.11, 0.18, 1.0), 0.0, 0.94,
            texture_pattern="fabric", texture_color_b=(0.04, 0.07, 0.12),
        ),
        "carbon": get_or_create_material(
            "GTEX_CarbonFiber", (0.08, 0.09, 0.11, 1.0), 0.45, 0.26, coat_weight=0.75,
            texture_pattern="carbon", texture_color_b=(0.02, 0.02, 0.03),
        ),
        "car_paint_emerald": get_or_create_material(
            "GTEX_CarPaintEmerald", (0.02, 0.24, 0.17, 1.0), 0.82, 0.16, coat_weight=1.0, coat_roughness=0.04,
        ),
        "car_paint_pearl": get_or_create_material(
            "GTEX_CarPaintPearl", (0.90, 0.91, 0.93, 1.0), 0.42, 0.16, coat_weight=1.0, coat_roughness=0.04,
        ),
        "car_paint_obsidian": get_or_create_material(
            "GTEX_CarPaintObsidian", (0.04, 0.05, 0.07, 1.0), 0.88, 0.18, coat_weight=1.0, coat_roughness=0.05,
        ),
        "rubber": get_or_create_material(
            "GTEX_Rubber", (0.04, 0.04, 0.05, 1.0), 0.02, 0.88,
        ),
        "turf": get_or_create_material(
            "GTEX_Turf", (0.09, 0.44, 0.19, 1.0), 0.0, 0.90,
            texture_pattern="turf", texture_color_b=(0.14, 0.54, 0.24),
        ),
        "white_line": get_or_create_material(
            "GTEX_WhiteLine", (0.95, 0.97, 0.98, 1.0), 0.02, 0.50,
        ),
        "foliage": get_or_create_material(
            "GTEX_Foliage", (0.09, 0.34, 0.14, 1.0), 0.0, 0.86,
            texture_pattern="noise", texture_color_b=(0.18, 0.48, 0.20),
        ),
        "bark": get_or_create_material(
            "GTEX_Bark", (0.20, 0.13, 0.08, 1.0), 0.0, 0.92,
        ),
        "medical_white": get_or_create_material(
            "GTEX_MedicalWhite", (0.88, 0.91, 0.93, 1.0), 0.06, 0.28, coat_weight=0.35,
        ),
        "medical_teal": get_or_create_material(
            "GTEX_MedicalTeal", (0.08, 0.55, 0.58, 1.0), 0.10, 0.36,
        ),
        "solar": get_or_create_material(
            "GTEX_SolarPanel", (0.04, 0.12, 0.30, 1.0), 0.72, 0.18, coat_weight=0.65,
        ),
        "led_warm": get_or_create_material(
            "GTEX_LEDWarm", (1.0, 0.91, 0.74, 1.0), 0.0, 0.2,
            emission=(1.0, 0.90, 0.70), emission_strength=3.2,
        ),
        "led_cool": get_or_create_material(
            "GTEX_LEDCool", (0.76, 0.90, 1.0, 1.0), 0.0, 0.2,
            emission=(0.76, 0.90, 1.0), emission_strength=3.2,
        ),
        "led_amber": get_or_create_material(
            "GTEX_LEDAmber", (0.98, 0.62, 0.12, 1.0), 0.1, 0.25,
            emission=(0.98, 0.62, 0.12), emission_strength=2.6,
        ),
        "earth": get_or_create_material(
            "GTEX_Earth", (0.38, 0.27, 0.16, 1.0), 0.0, 0.95,
            texture_pattern="noise", texture_color_b=(0.24, 0.16, 0.09),
        ),
        "terracotta": get_or_create_material(
            "GTEX_Terracotta", (0.68, 0.31, 0.18, 1.0), 0.04, 0.74,
            texture_pattern="wood", texture_color_b=(0.48, 0.21, 0.11),
        ),
        "screen_placeholder": get_or_create_material(
            "GTEX_DynamicScreen", (0.03, 0.06, 0.11, 1.0), 0.15, 0.14,
            emission=(0.06, 0.16, 0.26), emission_strength=0.65,
        ),
    }


# ---------------------------------------------------------------------------
# Box UV Projection & Mesh Finishing Helpers
# ---------------------------------------------------------------------------

def apply_box_uv(bm: bmesh.types.BMesh, scale: float = 0.5) -> None:
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * scale, co.y * scale)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * scale, co.z * scale)
            else:
                loop[uv_layer].uv = (co.x * scale, co.z * scale)


def finalize_bmesh(
    bm: bmesh.types.BMesh,
    name: str,
    material: bpy.types.Material | None = None,
    location: Sequence[float] = (0.0, 0.0, 0.0),
    rotation: Sequence[float] = (0.0, 0.0, 0.0),
    collection: bpy.types.Collection | None = None,
    bevel_width: float = 0.0,
    bevel_segments: int = 2,
    smooth: bool = False,
    uv_scale: float = 0.5,
) -> bpy.types.Object:
    if bevel_width > 0.0 and len(bm.edges) > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_width,
            segments=bevel_segments,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    apply_box_uv(bm, scale=uv_scale)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(location)
    obj.rotation_euler = Euler(rotation, "XYZ")
    if material is not None:
        obj.data.materials.append(material)
    link_object(obj, collection)
    return obj


# ---------------------------------------------------------------------------
# Architectural & Industrial Geometry Factories
# ---------------------------------------------------------------------------

def add_beveled_box(
    name: str,
    size: Sequence[float],
    location: Sequence[float],
    material: bpy.types.Material,
    rotation: Sequence[float] = (0.0, 0.0, 0.0),
    bevel: float = 0.015,
    segments: int = 2,
    smooth: bool = False,
    collection: bpy.types.Collection | None = None,
    uv_scale: float = 0.6,
) -> bpy.types.Object:
    bm = bmesh.new()
    sx, sy, sz = size
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((sx, sy, sz, 1.0)))
    actual_bevel = min(bevel, min(sx, sy, sz) * 0.22)
    return finalize_bmesh(
        bm, name, material, location, rotation, collection,
        bevel_width=actual_bevel, bevel_segments=segments, smooth=smooth, uv_scale=uv_scale,
    )


def add_cylinder(
    name: str,
    radius_bottom: float,
    radius_top: float,
    height: float,
    location: Sequence[float],
    material: bpy.types.Material,
    segments: int = 24,
    rotation: Sequence[float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    smooth: bool = True,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius_bottom,
        radius2=radius_top,
        depth=height,
    )
    return finalize_bmesh(
        bm, name, material, location, rotation, collection,
        bevel_width=bevel, bevel_segments=2 if bevel > 0 else 0, smooth=smooth,
    )


def add_lathe(
    name: str,
    profile_rz: Sequence[tuple[float, float]],
    location: Sequence[float],
    material: bpy.types.Material,
    segments: int = 32,
    rotation: Sequence[float] = (0.0, 0.0, 0.0),
    smooth: bool = True,
    cap_bottom: bool = True,
    cap_top: bool = True,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    """Revolve a 2D (radius, z) profile around local +Z to create sculpted trophies, columns, wheels, pods."""
    bm = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for r, z in profile_rz:
        ring = []
        rr = max(r, 0.0005)
        for i in range(segments):
            ang = 2.0 * math.pi * i / segments
            ring.append(bm.verts.new((math.cos(ang) * rr, math.sin(ang) * rr, z)))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    if cap_bottom and len(rings) > 0:
        bm.faces.new(list(reversed(rings[0])))
    if cap_top and len(rings) > 0:
        bm.faces.new(rings[-1])
    return finalize_bmesh(bm, name, material, location, rotation, collection, smooth=smooth)


def add_elliptic_ring(
    name: str,
    rx_inner: float,
    ry_inner: float,
    rx_outer: float,
    ry_outer: float,
    z_bottom: float,
    z_inner_top: float,
    z_outer_top: float,
    material: bpy.types.Material,
    segments: int = 48,
    location: Sequence[float] = (0.0, 0.0, 0.0),
    collection: bpy.types.Collection | None = None,
    smooth: bool = True,
) -> bpy.types.Object:
    bm = bmesh.new()
    bi, bo, ti, to = [], [], [], []
    for i in range(segments):
        a = 2.0 * math.pi * i / segments
        ca, sa = math.cos(a), math.sin(a)
        bi.append(bm.verts.new((ca * rx_inner, sa * ry_inner, z_bottom)))
        bo.append(bm.verts.new((ca * rx_outer, sa * ry_outer, z_bottom)))
        ti.append(bm.verts.new((ca * rx_inner, sa * ry_inner, z_inner_top)))
        to.append(bm.verts.new((ca * rx_outer, sa * ry_outer, z_outer_top)))
    for i in range(segments):
        ni = (i + 1) % segments
        bm.faces.new((bo[i], bo[ni], to[ni], to[i]))
        bm.faces.new((ti[i], ti[ni], bi[ni], bi[i]))
        bm.faces.new((ti[i], to[i], to[ni], ti[ni]))
        bm.faces.new((bi[i], bi[ni], bo[ni], bo[i]))
    return finalize_bmesh(bm, name, material, location, (0.0, 0.0, 0.0), collection, smooth=smooth, uv_scale=0.35)


def add_beam(
    name: str,
    p0: Sequence[float],
    p1: Sequence[float],
    radius: float,
    material: bpy.types.Material,
    segments: int = 8,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-4:
        length = 0.01
    mid = (v0 + v1) * 0.5
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    obj = add_cylinder(name, radius, radius, length, mid, material, segments=segments, collection=collection)
    obj.rotation_euler = quat.to_euler()
    return obj


def add_extruded_polygon(
    name: str,
    points_xy: Sequence[tuple[float, float]],
    height: float,
    location: Sequence[float],
    material: bpy.types.Material,
    rotation: Sequence[float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
    smooth: bool = False,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    bm = bmesh.new()
    bottom = [bm.verts.new((x, y, -height * 0.5)) for x, y in points_xy]
    top = [bm.verts.new((x, y, height * 0.5)) for x, y in points_xy]
    bm.faces.new(list(reversed(bottom)))
    bm.faces.new(top)
    n = len(points_xy)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((bottom[i], bottom[ni], top[ni], top[i]))
    return finalize_bmesh(
        bm, name, material, location, rotation, collection,
        bevel_width=bevel, bevel_segments=2 if bevel > 0 else 0, smooth=smooth,
    )


def add_uv_sphere(
    name: str,
    radius: float,
    location: Sequence[float],
    material: bpy.types.Material,
    scale: Sequence[float] = (1.0, 1.0, 1.0),
    segments: int = 20,
    rings: int = 12,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=radius)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=list(bm.verts))
    return finalize_bmesh(bm, name, material, location, (0.0, 0.0, 0.0), collection, smooth=True)


def add_torus(
    name: str,
    major_radius: float,
    minor_radius: float,
    location: Sequence[float],
    material: bpy.types.Material,
    rotation: Sequence[float] = (0.0, 0.0, 0.0),
    major_seg: int = 36,
    minor_seg: int = 12,
    arc: float = math.tau,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    bm = bmesh.new()
    closed = abs(arc - math.tau) < 1e-3
    count = major_seg if closed else major_seg + 1
    rings_v: list[list[bmesh.types.BMVert]] = []
    for i in range(count):
        theta = (arc * i) / major_seg
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(minor_seg):
            phi = math.tau * j / minor_seg
            cp, sp = math.cos(phi), math.sin(phi)
            r = major_radius + minor_radius * cp
            ring.append(bm.verts.new((r * ct, r * st, minor_radius * sp)))
        rings_v.append(ring)
    seg_end = major_seg if closed else major_seg
    for i in range(seg_end):
        ni = (i + 1) % len(rings_v)
        for j in range(minor_seg):
            nj = (j + 1) % minor_seg
            bm.faces.new((rings_v[i][j], rings_v[ni][j], rings_v[ni][nj], rings_v[i][nj]))
    if not closed:
        bm.faces.new(list(reversed(rings_v[0])))
        bm.faces.new(rings_v[-1])
    return finalize_bmesh(bm, name, material, location, rotation, collection, smooth=True)


# ---------------------------------------------------------------------------
# Named Runtime Binding Nodes (GTEX Contract)
# ---------------------------------------------------------------------------

def add_dynamic_screen(
    name: str,
    width: float,
    height: float,
    location: Sequence[float],
    rotation: Sequence[float],
    frame_material: bpy.types.Material | None = None,
    screen_material: bpy.types.Material | None = None,
    extras: dict[str, Any] | None = None,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    """
    Create a flat addressable display quad whose exact [0..1] UVs allow Three.js
    to bind a live CanvasTexture without distortion. Local +Z faces outward before rotation.
    """
    assert name.startswith("screen_"), f"Dynamic screen node must start with 'screen_': {name}"
    bm = bmesh.new()
    hw, hh = width * 0.5, height * 0.5
    v0 = bm.verts.new((-hw, -hh, 0.0))
    v1 = bm.verts.new((hw, -hh, 0.0))
    v2 = bm.verts.new((hw, hh, 0.0))
    v3 = bm.verts.new((-hw, hh, 0.0))
    face = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.verify()
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(location)
    obj.rotation_euler = Euler(rotation, "XYZ")
    mat = screen_material or get_or_create_material("GTEX_DynamicScreen")
    obj.data.materials.append(mat)
    obj["gtex_node_kind"] = "screen"
    obj["gtex_screen_aspect"] = round(width / max(height, 1e-4), 3)
    if extras:
        for k, v in extras.items():
            obj[k] = v
    link_object(obj, collection)

    if frame_material is not None:
        bezel = add_beveled_box(
            f"bezel_{name}",
            (width + 0.14, height + 0.14, 0.06),
            (0.0, 0.0, -0.036),
            frame_material,
            bevel=0.015,
            collection=collection,
        )
        bezel.parent = obj
    return obj


def add_empty_marker(
    name: str,
    location: Sequence[float],
    rotation: Sequence[float] = (0.0, 0.0, 0.0),
    extras: dict[str, Any] | None = None,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "ARROWS"
    empty.empty_display_size = 0.25
    empty.location = Vector(location)
    empty.rotation_euler = Euler(rotation, "XYZ")
    if extras:
        for k, v in extras.items():
            empty[k] = v
    link_object(empty, collection)
    return empty


def add_hotspot(name: str, location: Sequence[float], action: str, label: str, collection=None) -> bpy.types.Object:
    assert name.startswith("hotspot_"), f"Hotspot must start with 'hotspot_': {name}"
    return add_empty_marker(
        name, location,
        extras={"gtex_node_kind": "hotspot", "gtex_action": action, "gtex_label": label},
        collection=collection,
    )


def add_socket(name: str, location: Sequence[float], rotation=(0.0, 0.0, 0.0), role: str = "", collection=None) -> bpy.types.Object:
    assert name.startswith("socket_"), f"Socket must start with 'socket_': {name}"
    return add_empty_marker(
        name, location, rotation=rotation,
        extras={"gtex_node_kind": "socket", "gtex_role": role},
        collection=collection,
    )


def add_camera_marker(name: str, location: Sequence[float], target: Sequence[float], fov_deg: float = 42.0, collection=None) -> bpy.types.Object:
    assert name.startswith("camera_"), f"Camera node must start with 'camera_': {name}"
    cam_data = bpy.data.cameras.new(name)
    cam_data.angle = math.radians(fov_deg)
    cam_obj = bpy.data.objects.new(name, cam_data)
    cam_obj.location = Vector(location)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam_obj["gtex_node_kind"] = "camera"
    cam_obj["gtex_fov_deg"] = fov_deg
    link_object(cam_obj, collection)
    return cam_obj


def add_door_portal(
    name: str,
    width: float,
    height: float,
    location: Sequence[float],
    rotation: Sequence[float],
    frame_mat: bpy.types.Material,
    leaf_mat: bpy.types.Material,
    handle_mat: bpy.types.Material,
    target_room: str = "",
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    assert name.startswith("door_"), f"Door node must start with 'door_': {name}"
    pivot = add_empty_marker(
        name, location, rotation=rotation,
        extras={"gtex_node_kind": "door", "gtex_target_room": target_room},
        collection=collection,
    )
    frame_t = 0.08
    jamb_l = add_beveled_box(f"{name}_jamb_l", (frame_t, 0.16, height), (-width * 0.5, 0.0, height * 0.5), frame_mat, bevel=0.01, collection=collection)
    jamb_r = add_beveled_box(f"{name}_jamb_r", (frame_t, 0.16, height), (width * 0.5, 0.0, height * 0.5), frame_mat, bevel=0.01, collection=collection)
    header = add_beveled_box(f"{name}_header", (width + frame_t, 0.16, frame_t), (0.0, 0.0, height), frame_mat, bevel=0.01, collection=collection)
    leaf = add_beveled_box(f"{name}_leaf", (width - 0.08, 0.055, height - 0.06), (0.0, 0.0, (height - 0.06) * 0.5), leaf_mat, bevel=0.008, collection=collection)
    handle = add_cylinder(f"{name}_handle", 0.016, 0.016, 0.42, (width * 0.32, 0.065, height * 0.46), handle_mat, segments=12, collection=collection)
    for child in (jamb_l, jamb_r, header, leaf, handle):
        child.parent = pivot
    return pivot


# ---------------------------------------------------------------------------
# Reusable Architectural Furniture & Props
# ---------------------------------------------------------------------------

def add_executive_chair(name: str, loc: Sequence[float], rot_z: float, leather_mat, steel_mat, collection=None) -> bpy.types.Object:
    root = add_empty_marker(name, loc, (0.0, 0.0, rot_z), extras={"gtex_prop": "executive_chair"}, collection=collection)
    base_stem = add_cylinder(f"{name}_stem", 0.032, 0.028, 0.36, (0, 0, 0.24), steel_mat, segments=12, collection=collection)
    base_stem.parent = root
    for i in range(5):
        a = math.tau * i / 5.0
        leg = add_beam(f"{name}_leg_{i}", (0, 0, 0.09), (math.cos(a) * 0.30, math.sin(a) * 0.30, 0.045), 0.018, steel_mat, segments=8, collection=collection)
        wheel = add_cylinder(f"{name}_whl_{i}", 0.028, 0.028, 0.024, (math.cos(a) * 0.30, math.sin(a) * 0.30, 0.028), steel_mat, segments=10, rotation=(math.pi * 0.5, 0, a), collection=collection)
        leg.parent = root
        wheel.parent = root
    seat = add_beveled_box(f"{name}_seat", (0.56, 0.54, 0.10), (0, 0.02, 0.46), leather_mat, bevel=0.035, segments=3, smooth=True, collection=collection)
    back = add_beveled_box(f"{name}_back", (0.52, 0.11, 0.68), (0, -0.22, 0.82), leather_mat, rotation=(0.14, 0, 0), bevel=0.038, segments=3, smooth=True, collection=collection)
    headrest = add_beveled_box(f"{name}_head", (0.34, 0.10, 0.18), (0, -0.27, 1.21), leather_mat, rotation=(0.18, 0, 0), bevel=0.035, segments=2, smooth=True, collection=collection)
    for sx in (-0.28, 0.28):
        arm = add_beveled_box(f"{name}_arm_{'l' if sx < 0 else 'r'}", (0.06, 0.36, 0.04), (sx, -0.01, 0.66), leather_mat, bevel=0.014, collection=collection)
        post = add_beveled_box(f"{name}_post_{'l' if sx < 0 else 'r'}", (0.03, 0.05, 0.19), (sx, -0.04, 0.56), steel_mat, bevel=0.008, collection=collection)
        arm.parent = root
        post.parent = root
    for p in (seat, back, headrest):
        p.parent = root
    return root


def add_potted_plant(name: str, loc: Sequence[float], pot_mat, leaf_mat, bark_mat, scale: float = 1.0, collection=None) -> bpy.types.Object:
    root = add_empty_marker(name, loc, collection=collection)
    pot = add_lathe(f"{name}_pot", [(0.16 * scale, 0), (0.24 * scale, 0.42 * scale), (0.26 * scale, 0.48 * scale), (0.22 * scale, 0.48 * scale)], (0, 0, 0), pot_mat, segments=18, collection=collection)
    trunk = add_cylinder(f"{name}_trunk", 0.03 * scale, 0.02 * scale, 0.62 * scale, (0, 0, 0.72 * scale), bark_mat, segments=10, collection=collection)
    pot.parent = root
    trunk.parent = root
    rng = random.Random(hash(name) & 0xFFFF)
    for i in range(5):
        ang = math.tau * i / 5.0 + rng.uniform(-0.2, 0.2)
        rad = 0.20 * scale
        crown = add_uv_sphere(
            f"{name}_leaf_{i}", 0.22 * scale,
            (math.cos(ang) * rad, math.sin(ang) * rad, (1.06 + rng.uniform(-0.08, 0.22)) * scale),
            leaf_mat, scale=(1.1, 0.9, 0.78), segments=12, rings=8, collection=collection,
        )
        crown.parent = root
    top = add_uv_sphere(f"{name}_leaf_top", 0.24 * scale, (0, 0, 1.32 * scale), leaf_mat, scale=(1.0, 1.0, 0.85), segments=12, rings=8, collection=collection)
    top.parent = root
    return root


def add_mini_trophy(name: str, loc: Sequence[float], gold_mat, dark_mat, scale: float = 1.0, collection=None) -> bpy.types.Object:
    root = add_empty_marker(name, loc, collection=collection)
    base = add_cylinder(f"{name}_base", 0.08 * scale, 0.07 * scale, 0.08 * scale, (0, 0, 0.04 * scale), dark_mat, segments=16, collection=collection)
    cup = add_lathe(
        f"{name}_cup",
        [
            (0.055 * scale, 0.08 * scale),
            (0.022 * scale, 0.14 * scale),
            (0.030 * scale, 0.20 * scale),
            (0.095 * scale, 0.34 * scale),
            (0.105 * scale, 0.42 * scale),
            (0.088 * scale, 0.42 * scale),
            (0.070 * scale, 0.31 * scale),
        ],
        (0, 0, 0), gold_mat, segments=20, collection=collection,
    )
    base.parent = root
    cup.parent = root
    return root


# ---------------------------------------------------------------------------
# Optimization, Stats, Saving & glTF Export
# ---------------------------------------------------------------------------

def consolidate_materials_by_name() -> int:
    """Merge duplicate `.001` material slots sharing the same GTEX base name."""
    remapped = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH" or not obj.data.materials:
            continue
        for i, mat in enumerate(obj.data.materials):
            if mat is None:
                continue
            base = mat.name.split(".")[0]
            canonical = bpy.data.materials.get(base)
            if canonical is not None and canonical != mat:
                obj.data.materials[i] = canonical
                remapped += 1
    return remapped


def scene_stats() -> dict[str, Any]:
    verts = 0
    tris = 0
    meshes = 0
    mats = set()
    named_nodes: dict[str, list[str]] = {
        "screen": [], "hotspot": [], "door": [], "socket": [], "camera": [],
    }
    deps = bpy.context.evaluated_depsgraph_get()
    min_co = [float("inf"), float("inf"), float("inf")]
    max_co = [float("-inf"), float("-inf"), float("-inf")]

    for obj in bpy.data.objects:
        for prefix in named_nodes:
            if obj.name.startswith(f"{prefix}_"):
                named_nodes[prefix].append(obj.name)
        if obj.type == "MESH" and obj.data is not None:
            meshes += 1
            eval_obj = obj.evaluated_get(deps)
            eval_mesh = eval_obj.to_mesh()
            eval_mesh.calc_loop_triangles()
            verts += len(eval_mesh.vertices)
            tris += len(eval_mesh.loop_triangles)
            mw = obj.matrix_world
            for corner in obj.bound_box:
                wc = mw @ Vector(corner)
                min_co[0] = min(min_co[0], wc.x)
                min_co[1] = min(min_co[1], wc.y)
                min_co[2] = min(min_co[2], wc.z)
                max_co[0] = max(max_co[0], wc.x)
                max_co[1] = max(max_co[1], wc.y)
                max_co[2] = max(max_co[2], wc.z)
            for m in obj.data.materials:
                if m is not None:
                    mats.add(m.name)
            eval_obj.to_mesh_clear()

    span_blender = [round(max_co[i] - min_co[i], 4) if min_co[i] != float("inf") else 0.0 for i in range(3)]
    # glTF Y-up mapping: (bx, by, bz) -> (bx, bz, -by)
    span_gltf_yup = [span_blender[0], span_blender[2], span_blender[1]]
    return {
        "meshes": meshes,
        "vertices": verts,
        "triangles": tris,
        "materials": len(mats),
        "material_names": sorted(mats),
        "blender_span_xyz": span_blender,
        "gltf_span_yup_xyz": span_gltf_yup,
        "named_nodes": {k: sorted(v) for k, v in named_nodes.items()},
        "animations": [a.name for a in bpy.data.actions],
    }


def save_and_export_asset(
    asset_id: str,
    category: str,
    glb_output_path: Path,
    blend_output_path: Path | None = None,
    unit_scale_note: str = "1 unit = 1m, Y-up glTF",
    license_note: str = "original_gtex_blender (GTEX proprietary, authored in Blender 5.3.1)",
    export_animations: bool = False,
    export_skins: bool = False,
    export_cameras: bool = True,
    used_in: list[str] | None = None,
    extra_meta: dict[str, Any] | None = None,
    ground_to_z_zero: bool = False,
) -> dict[str, Any]:
    """Save native `.blend` source and export validated runtime `.glb` + manifest entry."""
    consolidate_materials_by_name()

    if ground_to_z_zero:
        bpy.context.view_layer.update()
        min_z = float("inf")
        for obj in bpy.data.objects:
            if obj.type == "MESH":
                for c in obj.bound_box:
                    min_z = min(min_z, (obj.matrix_world @ Vector(c)).z)
        if min_z != float("inf") and abs(min_z) > 1e-4:
            for obj in bpy.data.objects:
                if obj.parent is None:
                    obj.location.z -= min_z

    bpy.context.view_layer.update()
    stats = scene_stats()

    blend_path = blend_output_path or (BLEND_ROOT / category / f"{asset_id}.blend")
    blend_path.parent.mkdir(parents=True, exist_ok=True)
    glb_output_path.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

    bpy.ops.export_scene.gltf(
        filepath=str(glb_output_path),
        export_format="GLB",
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=export_cameras,
        export_lights=False,
        export_extras=True,
        export_skins=export_skins,
        export_animations=export_animations,
        export_nla_strips=False if export_animations else False,
        export_force_sampling=export_animations,
    )

    size_bytes = glb_output_path.stat().st_size
    rel_public = ""
    public_root = REPO_ROOT / "frontend" / "react-shell" / "public"
    try:
        rel_public = "/" + glb_output_path.resolve().relative_to(public_root.resolve()).as_posix()
    except ValueError:
        rel_public = str(glb_output_path)

    rel_blend = blend_path.resolve().relative_to(REPO_ROOT.resolve()).as_posix()
    entry: dict[str, Any] = {
        "asset_id": asset_id,
        "category": category,
        "blend_source": rel_blend,
        "runtime_glb": rel_public,
        "size_bytes": size_bytes,
        "coordinate_system": "Right-handed Y-up (glTF 2.0), center-bottom origin",
        "unit_scale": unit_scale_note,
        "provenance": license_note,
        "status": "exported",
        "used_in": used_in or [],
        **stats,
    }
    if extra_meta:
        entry.update(extra_meta)
    print(f"[GTEX-BLENDER] Exported {asset_id}: {size_bytes:,} B | {stats['triangles']:,} tris | {stats['materials']} mats | anims={len(stats['animations'])} -> {rel_public}")
    return entry


def write_manifest_entries(manifest_path: Path, entries: list[dict[str, Any]]) -> None:
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    existing_models: dict[str, dict[str, Any]] = {}
    if manifest_path.exists():
        try:
            old = json.loads(manifest_path.read_text(encoding="utf-8"))
            for item in old.get("assets", []):
                if "asset_id" in item:
                    existing_models[item["asset_id"]] = item
        except Exception:
            pass
    for item in entries:
        existing_models[item["asset_id"]] = item
    payload = {
        "schema_version": "1.0.0",
        "pipeline": "GTEX Blender 5.3.1 Headless Production Pipeline",
        "coordinate_convention": "Right-handed Y-up (glTF 2.0), center-bottom origin",
        "naming_contract": {
            "screen_*": "Independently addressable flat quad with [0..1] UVs for live CanvasTexture binding",
            "hotspot_*": "Interactive spatial anchor with extras.gtex_action & extras.gtex_label",
            "door_*": "Navigable portal pivot connecting rooms or campus spaces",
            "socket_*": "Mount point for characters, vehicles, trophies, props",
            "camera_*": "Cinematic/preset camera transform & FOV reference",
        },
        "asset_count": len(existing_models),
        "assets": [existing_models[k] for k in sorted(existing_models)],
    }
    manifest_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
