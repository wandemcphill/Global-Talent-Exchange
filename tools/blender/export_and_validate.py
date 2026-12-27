#!/usr/bin/env python3
"""
Batch orchestrator for GTEX Blender 5.3.1 asset generation, export, and validation.

Usage:
  python tools/blender/export_and_validate.py --suite all
  python tools/blender/export_and_validate.py --suite characters
  python tools/blender/export_and_validate.py --suite interiors
  python tools/blender/export_and_validate.py --suite luxury
  python tools/blender/export_and_validate.py --suite stadiums
  python tools/blender/export_and_validate.py --suite campus
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BLENDER_DIR = REPO_ROOT / "tools" / "blender"
DEFAULT_BLENDER_EXE = Path(r"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe")

SUITE_SCRIPTS: dict[str, str] = {
    "characters": "build_characters.py",
    "interiors": "build_club_interiors.py",
    "luxury": "build_luxury_collection.py",
    "stadiums": "build_stadiums.py",
    "campus": "build_campus_world.py",
}


def find_blender() -> str:
    env_bin = os.environ.get("BLENDER_EXE")
    if env_bin and Path(env_bin).exists():
        return env_bin
    if DEFAULT_BLENDER_EXE.exists():
        return str(DEFAULT_BLENDER_EXE)
    return "blender"


def run_suite(blender_exe: str, suite: str) -> None:
    script = BLENDER_DIR / SUITE_SCRIPTS[suite]
    if not script.exists():
        raise FileNotFoundError(f"Generator script missing: {script}")
    cmd = [blender_exe, "--background", "--python-exit-code", "1", "--python", str(script)]
    print(f"\n=== Running Blender suite '{suite}': {script.name} ===")
    proc = subprocess.run(cmd, cwd=str(REPO_ROOT), check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Blender suite '{suite}' failed with exit code {proc.returncode}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", choices=["all", *SUITE_SCRIPTS.keys()], default="all")
    parser.add_argument("--skip-validate", action="store_true")
    args = parser.parse_args()

    blender_exe = find_blender()
    suites = list(SUITE_SCRIPTS.keys()) if args.suite == "all" else [args.suite]
    for suite in suites:
        run_suite(blender_exe, suite)

    if not args.skip_validate:
        print("\n=== Validating GTEX World Manifest & GLB Exports ===")
        val = subprocess.run(
            [sys.executable, str(BLENDER_DIR / "validate_world_assets.py"), "--strict"],
            cwd=str(REPO_ROOT),
            check=False,
        )
        if val.returncode != 0:
            return val.returncode
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
