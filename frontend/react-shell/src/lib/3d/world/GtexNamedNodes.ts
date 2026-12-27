/**
 * Named-node binder for GTEX Blender-exported glTF 2.0 scenes.
 * Discovers `screen_*`, `hotspot_*`, `door_*`, `socket_*`, and `camera_*` nodes
 * and exposes clean helpers to bind live CanvasTextures to dynamic screen quads.
 */

import * as THREE from "three";

export interface GtexBoundNodes {
  screens: Map<string, THREE.Mesh>;
  hotspots: Map<string, THREE.Object3D>;
  doors: Map<string, THREE.Object3D>;
  sockets: Map<string, THREE.Object3D>;
  cameras: Map<string, THREE.Object3D>;
}

export function collectGtexNamedNodes(root: THREE.Object3D): GtexBoundNodes {
  const result: GtexBoundNodes = {
    screens: new Map(),
    hotspots: new Map(),
    doors: new Map(),
    sockets: new Map(),
    cameras: new Map(),
  };

  root.traverse((obj) => {
    const name = obj.name || "";
    if (name.startsWith("screen_") && (obj as THREE.Mesh).isMesh) {
      result.screens.set(name, obj as THREE.Mesh);
    } else if (name.startsWith("hotspot_")) {
      result.hotspots.set(name, obj);
    } else if (name.startsWith("door_")) {
      result.doors.set(name, obj);
    } else if (name.startsWith("socket_")) {
      result.sockets.set(name, obj);
    } else if (name.startsWith("camera_")) {
      result.cameras.set(name, obj);
    }
  });

  return result;
}

/**
 * Replaces a Blender `screen_*` mesh material with an unlit sRGB live texture
 * so dynamic application dashboards, match scores, and sponsor feeds stay razor crisp.
 */
export function bindLiveScreenTexture(
  screenMesh: THREE.Mesh,
  texture: THREE.CanvasTexture,
  meta?: Record<string, unknown>,
): THREE.MeshBasicMaterial {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.DoubleSide,
  });
  screenMesh.material = mat;
  if (meta) {
    screenMesh.userData = { ...screenMesh.userData, ...meta };
  }
  return mat;
}

/**
 * Reads exported glTF extras (`userData.gtex_action`, `userData.gtex_label`, `userData.gtex_target_room`)
 * safely regardless of Blender naming conventions.
 */
export function readNodeActionMeta(node: THREE.Object3D): {
  kind: string;
  action: string;
  label: string;
  targetRoom: string;
} {
  const data = (node.userData || {}) as Record<string, unknown>;
  return {
    kind: String(data.gtex_node_kind || ""),
    action: String(data.gtex_action || ""),
    label: String(data.gtex_label || node.name.replace(/^(hotspot|door)_/, "").replace(/_/g, " ")),
    targetRoom: String(data.gtex_target_room || ""),
  };
}
