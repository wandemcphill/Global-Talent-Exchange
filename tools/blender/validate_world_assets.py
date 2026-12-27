#!/usr/bin/env python3
"""
Extension-aware glTF 2.0 (.glb) & GTEX World Manifest Validator.

Unlike `tools/audit_gtex_campus_glb.py` (which remains untouched for backward
test compatibility), this validator properly understands glTF extensions used in
GTEX (`EXT_meshopt_compression`, `KHR_mesh_quantization`, `EXT_texture_webp`,
`KHR_materials_clearcoat`, `KHR_materials_emissive_strength`), verifies named
binding nodes (`screen_*`, `hotspot_*`, `door_*`, `socket_*`, `camera_*`),
checks duplicate binary hashes, reports material draw-call budgets, and validates
that every `manifest.json` asset has an existing `.blend` source and `.glb` output.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import struct
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_ROOT = REPO_ROOT / "frontend" / "react-shell" / "public"
DEFAULT_MANIFEST = PUBLIC_ROOT / "models" / "gtex_world" / "manifest.json"
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942
NODE_PREFIXES = ("screen_", "hotspot_", "door_", "socket_", "camera_")


def parse_glb(path: Path) -> tuple[dict[str, Any], bytes]:
    raw = path.read_bytes()
    if len(raw) < 20:
        raise ValueError("file too short for GLB 2.0")
    magic, version, total_len = struct.unpack_from("<4sII", raw)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"bad header magic={magic!r} version={version}")
    if total_len != len(raw):
        raise ValueError(f"declared length {total_len} != actual {len(raw)}")
    doc: dict[str, Any] | None = None
    binary = b""
    offset = 12
    while offset + 8 <= len(raw):
        length, kind = struct.unpack_from("<II", raw, offset)
        offset += 8
        end = offset + length
        if end > len(raw):
            raise ValueError("chunk overflows file")
        chunk = raw[offset:end]
        offset = end
        if kind == JSON_CHUNK:
            doc = json.loads(chunk.decode("utf-8").rstrip("\x00 \t\r\n"))
        elif kind == BIN_CHUNK:
            binary = chunk
    if doc is None or offset != len(raw):
        raise ValueError("missing JSON chunk or misaligned container")
    return doc, binary


def inspect_glb(path: Path) -> dict[str, Any]:
    raw = path.read_bytes()
    result: dict[str, Any] = {
        "file": path.name,
        "path": path.as_posix(),
        "size_bytes": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "valid": False,
        "errors": [],
        "warnings": [],
        "extensions_used": [],
        "meshes": 0,
        "triangles": 0,
        "materials": 0,
        "textures": 0,
        "skins": 0,
        "animations": [],
        "named_nodes": {p.rstrip("_"): [] for p in NODE_PREFIXES},
    }
    try:
        doc, binary = parse_glb(path)
        result["valid"] = True
        exts = doc.get("extensionsUsed", [])
        result["extensions_used"] = exts
        accessors = doc.get("accessors", [])
        views = doc.get("bufferViews", [])
        meshes = doc.get("meshes", [])
        mats = doc.get("materials", [])
        result["meshes"] = len(meshes)
        result["materials"] = len(mats)
        result["textures"] = len(doc.get("textures", []))
        result["skins"] = len(doc.get("skins", []))
        result["animations"] = [a.get("name", f"anim_{i}") for i, a in enumerate(doc.get("animations", []))]

        if len(mats) > 24:
            result["warnings"].append(f"High material count ({len(mats)} draw calls potential)")
        if len(raw) > 5_000_000:
            result["warnings"].append(f"Large GLB ({len(raw) / 1_048_576:.2f} MB)")

        tris = 0
        for mi, mesh in enumerate(meshes):
            for pi, prim in enumerate(mesh.get("primitives", [])):
                idx = prim.get("indices")
                if isinstance(idx, int) and 0 <= idx < len(accessors):
                    cnt = int(accessors[idx].get("count", 0))
                    mode = prim.get("mode", 4)
                    tris += cnt // 3 if mode == 4 else max(0, cnt - 2)
                else:
                    pos = (prim.get("attributes") or {}).get("POSITION")
                    if isinstance(pos, int) and 0 <= pos < len(accessors):
                        tris += int(accessors[pos].get("count", 0)) // 3
                mat_idx = prim.get("material")
                if mat_idx is not None and not (isinstance(mat_idx, int) and 0 <= mat_idx < len(mats)):
                    result["errors"].append(f"mesh {mi} prim {pi} invalid material {mat_idx}")
        result["triangles"] = tris

        # Validate bufferView bounds unless meshopt/compressed
        for vi, view in enumerate(views):
            if "EXT_meshopt_compression" in (view.get("extensions") or {}):
                continue
            off = int(view.get("byteOffset", 0))
            length = int(view.get("byteLength", 0))
            if off < 0 or length < 0 or off + length > len(binary):
                result["errors"].append(f"bufferView {vi} out of BIN bounds")

        for node in doc.get("nodes", []):
            name = str(node.get("name", ""))
            for prefix in NODE_PREFIXES:
                if name.startswith(prefix):
                    result["named_nodes"][prefix.rstrip("_")].append(name)

        for key in result["named_nodes"]:
            result["named_nodes"][key].sort()

        if result["errors"]:
            result["valid"] = False
    except Exception as exc:
        result["errors"].append(str(exc))
        result["valid"] = False
    return result


def validate_manifest(manifest_path: Path) -> dict[str, Any]:
    if not manifest_path.exists():
        return {"ok": False, "errors": [f"Manifest not found: {manifest_path}"], "assets": []}
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    errors: list[str] = []
    warnings: list[str] = []
    inspected: list[dict[str, Any]] = []
    hashes: dict[str, list[str]] = defaultdict(list)

    for entry in manifest.get("assets", []):
        aid = entry.get("asset_id", "unknown")
        rel_glb = str(entry.get("runtime_glb", "")).lstrip("/")
        glb_path = PUBLIC_ROOT / rel_glb
        blend_rel = str(entry.get("blend_source", ""))
        blend_path = REPO_ROOT / blend_rel

        if not blend_rel or not blend_path.exists():
            errors.append(f"[{aid}] missing .blend source: {blend_rel}")
        if not rel_glb or not glb_path.exists():
            errors.append(f"[{aid}] missing runtime .glb: {rel_glb}")
            continue
        info = inspect_glb(glb_path)
        info["asset_id"] = aid
        info["category"] = entry.get("category", "")
        inspected.append(info)
        hashes[info["sha256"]].append(aid)
        if not info["valid"]:
            errors.extend([f"[{aid}] {e}" for e in info["errors"]])
        warnings.extend([f"[{aid}] {w}" for w in info["warnings"]])

        # Verify promised named nodes survived glTF export
        for kind in ("screen", "hotspot", "door", "socket"):
            expected = set((entry.get("named_nodes") or {}).get(kind, []))
            actual = set(info["named_nodes"].get(kind, []))
            missing = expected - actual
            if missing:
                errors.append(f"[{aid}] missing exported {kind} nodes: {sorted(missing)}")

    dups = [sorted(v) for v in hashes.values() if len(v) > 1]
    if dups:
        warnings.append(f"Duplicate GLB hashes detected: {dups}")

    return {
        "ok": len(errors) == 0,
        "manifest_path": manifest_path.as_posix(),
        "asset_count": len(manifest.get("assets", [])),
        "valid_count": sum(1 for a in inspected if a["valid"]),
        "total_triangles": sum(a["triangles"] for a in inspected),
        "total_bytes": sum(a["size_bytes"] for a in inspected),
        "duplicate_groups": dups,
        "errors": errors,
        "warnings": warnings,
        "assets": inspected,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--dir", type=Path, help="Inspect all GLBs in a directory instead of manifest")
    parser.add_argument("--json", type=Path, dest="json_out")
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args()

    if args.dir:
        results = [inspect_glb(p) for p in sorted(args.dir.rglob("*.glb"))]
        hashes: dict[str, list[str]] = defaultdict(list)
        for r in results:
            hashes[r["sha256"]].append(r["file"])
        dups = [sorted(v) for v in hashes.values() if len(v) > 1]
        report = {
            "ok": all(r["valid"] for r in results) and len(dups) == 0,
            "count": len(results),
            "valid": sum(1 for r in results if r["valid"]),
            "duplicate_groups": dups,
            "assets": results,
        }
    else:
        report = validate_manifest(args.manifest)

    encoded = json.dumps(report, indent=2)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(encoded + "\n", encoding="utf-8")

    print(f"Validation OK={report['ok']}")
    if "asset_count" in report:
        print(
            f"Assets: {report['valid_count']}/{report['asset_count']} valid | "
            f"{report['total_triangles']:,} tris | {report['total_bytes'] / 1_048_576:.2f} MB"
        )
    if report.get("duplicate_groups"):
        print(f"Duplicates: {report['duplicate_groups']}")
    for err in report.get("errors", []):
        print(f"ERROR: {err}", file=sys.stderr)
    for warn in report.get("warnings", []):
        print(f"WARN: {warn}")

    return 0 if (report["ok"] or not args.strict) else 1


if __name__ == "__main__":
    raise SystemExit(main())
