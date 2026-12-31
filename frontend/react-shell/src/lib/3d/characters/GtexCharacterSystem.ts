/**
 * GTEX Character & Living-World Animation System.
 *
 * NON-NEGOTIABLE ASSET PRESERVATION:
 *   - Footballers (`player`, `academy`) use the existing **Mixamo 3D assets**:
 *       `/models/footballer/gtex_gt_mixamo_kit.glb` + `/models/footballer/gtex_mixamo_clips.glb`
 *       (retargeted via `retargetMixamoClip` from `MixamoKitFootballer.ts`).
 *   - Staff team (`executive`, `manager`, `medical`, `scout`, gym/coach, receptionist)
 *     use the existing **Ara 3D staff assets** under `/models/staff/`:
 *       - `The_Corporate_High-Flier.glb`
 *       - `The_Female_Executive.glb`
 *       - `The_Doctor.glb`
 *       - `The_Gym_Instructor.glb`
 *
 * Preserves original rigs, embedded textures, photorealistic materials, and
 * animation clips across every room, meeting, and club scene without replacing
 * them with stylized Blender characters.
 */

import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { AssetStreamingCache } from "../broadcast/AssetStreamingCache";
import { isHoldLicenseClip, resolveApprovedMixamoClipName } from "../broadcast/mixamoClipGovernance";
import { GTEX_SHARED_ASSET_FLAG, markSharedAssetTree } from "../disposeScene";
import { publicAssetPath } from "@/lib/publicPath";

/** Canonical Mixamo footballer runtime asset paths (shared with `MixamoKitFootballer.ts`). */
export const MIXAMO_KIT_URL = "/models/footballer/gtex_gt_mixamo_kit.glb";
export const MIXAMO_CLIP_URL = "/models/footballer/gtex_mixamo_clips.glb";

function mixamoBoneKey(name: string): string {
  return name.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

/**
 * Pure bone-name matcher mirroring `MixamoKitFootballer.retargetMixamoClip` without
 * importing `HumanoidFootballerRig` at module scope (safe under partial `three` test mocks).
 */
function retargetMixamoClipTracks(
  clip: THREE.AnimationClip,
  boneNames: string[],
): THREE.AnimationClip {
  const resolved = new Map<string, string>();
  for (const name of boneNames) resolved.set(mixamoBoneKey(name), name);
  const tracks: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf(".");
    if (dot <= 0) continue;
    const key = mixamoBoneKey(track.name.slice(0, dot));
    if (key.endsWith("hips")) continue;
    const bone = resolved.get(key);
    if (!bone) continue;
    const prop = track.name.slice(dot + 1);
    if (prop === "position" || prop === "scale") continue;
    const next = track.clone();
    next.name = `${bone}.${prop}`;
    tracks.push(next);
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

export type GtexCharacterArchetype =
  | "executive"
  | "manager"
  | "medical"
  | "scout"
  | "player"
  | "academy";

export type GtexCharacterSource = "ara_staff" | "mixamo_footballer";

export type GtexCharacterAnimState =
  | "idle"
  | "walk"
  | "run"
  | "sit"
  | "work_type"
  | "talk"
  | "meeting_listen"
  | "celebrate"
  | "concerned"
  | "injured_rest";

export interface GtexCharacterIdentity {
  personId: string;
  displayName: string;
  roleLabel: string;
  archetype: GtexCharacterArchetype;
  primaryColor?: string;
  secondaryColor?: string;
  isInjured?: boolean;
  tensionScore?: number;
  hasCriticalEvent?: boolean;
  hasMeeting?: boolean;
  isCelebrating?: boolean;
  preferredState?: GtexCharacterAnimState;
}

export interface GtexCharacterAssetSpec {
  source: GtexCharacterSource;
  modelUrl: string;
  clipsUrl?: string;
  hideGymProps?: boolean;
}

export const ARA_STAFF_MODELS = {
  corporate: "/models/staff/The_Corporate_High-Flier.glb",
  femaleExecutive: "/models/staff/The_Female_Executive.glb",
  doctor: "/models/staff/The_Doctor.glb",
  gymInstructor: "/models/staff/The_Gym_Instructor.glb",
} as const;

/** Exact embedded clip names verified inside all 4 Ara staff GLBs. */
export const ARA_CLIP_BY_STATE: Readonly<Record<GtexCharacterAnimState, string>> = {
  idle: "Idle",
  walk: "Walk",
  run: "Walk",
  sit: "Sit idle (chair)",
  // Use upright clip by default so executives/receptionists never clip below desks without chair seat-height offsets.
  work_type: "Look around",
  talk: "Talk with gestures",
  meeting_listen: "Talk",
  celebrate: "Clap",
  concerned: "Look around",
  injured_rest: "Idle",
};

/** Exact approved baked Mixamo clip names verified inside `gtex_mixamo_clips.glb` (72 approved clips; 4 Gtex_* clips held). */
export const MIXAMO_LIVING_CLIP_BY_STATE: Readonly<Record<GtexCharacterAnimState, string>> = {
  idle: "Breathing_Idle",
  walk: "Walking_Forwards",
  run: "Running_Forwards",
  sit: "Breathing_Idle",
  work_type: "Playing_With_Ball_Idle",
  talk: "Breathing_Idle",
  meeting_listen: "Breathing_Idle",
  celebrate: "Kicking_Up_A_Soccer_Ball",
  // HOLD (`Gtex_Slump`) remapped to approved Mixamo defeat/slump reaction clip.
  concerned: resolveApprovedMixamoClipName("Gtex_Slump"),
  injured_rest: "Hurt_Ground_Idle_From_A_Soccer_Fall",
};

const SKIN_PALETTE = [0xd4a383, 0xb8815f, 0x936044, 0x734832, 0x573423, 0xe0b79b];
const HAIR_PALETTE = [0x121010, 0x251a14, 0x3b2a1d, 0x1e2026, 0x593d26, 0x787470];

function hashIdentity(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Deterministic asset resolver preserving GTEX's established character sources:
 *   - Footballers (`player`, `academy`) -> Mixamo kit + baked Mixamo clips.
 *   - Staff team -> Ara 3D staff GLBs matched deterministically by role & ID.
 */
export function resolveCharacterAssetSpec(identity: GtexCharacterIdentity): GtexCharacterAssetSpec {
  if (identity.archetype === "player" || identity.archetype === "academy") {
    return {
      source: "mixamo_footballer",
      modelUrl: MIXAMO_KIT_URL,
      clipsUrl: MIXAMO_CLIP_URL,
    };
  }
  const roleHay = `${identity.roleLabel || ""} ${identity.displayName || ""} ${identity.personId || ""}`.toLowerCase();
  if (identity.archetype === "medical" || roleHay.includes("doctor") || roleHay.includes("physio") || roleHay.includes("medic")) {
    return { source: "ara_staff", modelUrl: ARA_STAFF_MODELS.doctor };
  }
  if (roleHay.includes("gym") || roleHay.includes("fitness") || roleHay.includes("strength") || roleHay.includes("conditioning")) {
    return { source: "ara_staff", modelUrl: ARA_STAFF_MODELS.gymInstructor, hideGymProps: false };
  }
  if (
    roleHay.includes("reception") ||
    roleHay.includes("finance") ||
    roleHay.includes("commercial") ||
    roleHay.includes("female") ||
    roleHay.includes("hr") ||
    roleHay.includes("admin")
  ) {
    return { source: "ara_staff", modelUrl: ARA_STAFF_MODELS.femaleExecutive };
  }
  if (identity.archetype === "manager" || roleHay.includes("manager") || roleHay.includes("coach")) {
    return { source: "ara_staff", modelUrl: ARA_STAFF_MODELS.corporate };
  }
  // Deterministically keep the same person on the same Ara character across GTEX.
  const h = hashIdentity(identity.personId || identity.displayName || "staff");
  return {
    source: "ara_staff",
    modelUrl: h % 2 === 0 ? ARA_STAFF_MODELS.corporate : ARA_STAFF_MODELS.femaleExecutive,
  };
}

export function deriveIdentityAppearance(personId: string): {
  skinHex: number;
  hairHex: number;
  heightScale: number;
} {
  const h = hashIdentity(personId || "gtex_default_person");
  return {
    skinHex: SKIN_PALETTE[h % SKIN_PALETTE.length],
    hairHex: HAIR_PALETTE[(h >> 4) % HAIR_PALETTE.length],
    heightScale: 0.96 + ((h >> 8) % 9) * 0.01,
  };
}

/**
 * Pure deterministic selector driven strictly by real backend state signals.
 */
export function resolveCharacterBehaviorState(identity: GtexCharacterIdentity): GtexCharacterAnimState {
  if (identity.preferredState) return identity.preferredState;
  if (identity.isInjured) return "injured_rest";
  if (identity.isCelebrating) return "celebrate";
  if (identity.hasCriticalEvent || (identity.tensionScore ?? 0) >= 65) return "concerned";
  if (identity.hasMeeting) return "meeting_listen";
  if (identity.archetype === "executive" || identity.archetype === "scout") return "work_type";
  if (identity.archetype === "manager") return "talk";
  if (identity.archetype === "medical") return "idle";
  return "idle";
}

export interface GtexCharacterInstance {
  identity: GtexCharacterIdentity;
  source: GtexCharacterSource;
  modelUrl: string;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  currentState: GtexCharacterAnimState;
  setState: (state: GtexCharacterAnimState, fadeSec?: number) => void;
  setWaypoints: (points: Array<[number, number, number]>, speedMps?: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

interface CachedTemplate {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

const templateCache = new Map<string, Promise<CachedTemplate>>();

function loadAssetTemplate(spec: GtexCharacterAssetSpec): Promise<CachedTemplate> {
  const key = `${spec.source}:${spec.modelUrl}:${spec.clipsUrl || ""}`;
  let pending = templateCache.get(key);
  if (!pending) {
    const cache = AssetStreamingCache.getInstance();
    const resolvedModel = publicAssetPath(spec.modelUrl);
    if (spec.clipsUrl) {
      const resolvedClips = publicAssetPath(spec.clipsUrl);
      pending = Promise.all([cache.loadGltf(resolvedModel), cache.loadGltf(resolvedClips)])
        .then(([kit, anim]) => {
          markSharedAssetTree(kit.scene as THREE.Object3D);
          const rawClips = (anim?.animations || []) as THREE.AnimationClip[];
          const approvedClips =
            spec.source === "mixamo_footballer"
              ? rawClips.filter((clip) => !isHoldLicenseClip(clip.name))
              : rawClips;
          return {
            scene: kit.scene as THREE.Object3D,
            clips: approvedClips,
          };
        })
        .catch((err) => {
          templateCache.delete(key);
          throw err;
        });
    } else {
      pending = cache
        .loadGltf(resolvedModel)
        .then((gltf) => {
          markSharedAssetTree(gltf.scene as THREE.Object3D);
          return {
            scene: gltf.scene as THREE.Object3D,
            clips: (gltf.animations || []) as THREE.AnimationClip[],
          };
        })
        .catch((err) => {
          templateCache.delete(key);
          throw err;
        });
    }
    templateCache.set(key, pending);
  }
  return pending;
}

function collectBoneNames(root: THREE.Object3D): string[] {
  const names: string[] = [];
  root.traverse((obj) => {
    if (obj.name) names.push(obj.name);
  });
  return names;
}

function preserveAndPolishMaterials(
  root: THREE.Object3D,
  identity: GtexCharacterIdentity,
  spec: GtexCharacterAssetSpec,
): void {
  const primary = identity.primaryColor ? new THREE.Color(identity.primaryColor) : null;
  const secondary = identity.secondaryColor ? new THREE.Color(identity.secondaryColor) : null;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // Optional prop suppression if gym instructor appears outside gym context.
    if (spec.hideGymProps && /dumbbell|kettlebell|barbell/i.test(mesh.name)) {
      mesh.visible = false;
      return;
    }

    // Only clone/tint Mixamo kit jersey/shorts materials; preserve Ara staff textures intact.
    if (spec.source === "mixamo_footballer" && (primary || secondary)) {
      const orig = mesh.material;
      const list = Array.isArray(orig) ? orig : [orig];
      const cloned = list.map((m) => {
        const mat = m.clone() as THREE.MeshStandardMaterial;
        mat.userData = { ...(mat.userData || {}), [GTEX_SHARED_ASSET_FLAG]: false };
        const n = (mat.name || "").toUpperCase();
        if (primary && n === "TSHIRT") {
          mat.color.copy(primary);
        } else if (secondary && n === "SHORT") {
          mat.color.copy(secondary);
        }
        return mat;
      });
      mesh.material = cloned.length === 1 ? cloned[0] : cloned;
    }
  });
}

function normalizeCharacterToFloor(visual: THREE.Object3D, targetHeight: number): void {
  visual.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(visual);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (Number.isFinite(size.y) && size.y > 0.05) {
    const scaleFactor = targetHeight / size.y;
    visual.scale.multiplyScalar(scaleFactor);
    visual.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(visual);
    if (Number.isFinite(scaledBox.min.y)) {
      visual.position.y -= scaledBox.min.y;
    }
  }
}

export async function spawnGtexCharacter(
  identity: GtexCharacterIdentity,
  position: [number, number, number] = [0, 0, 0],
  rotationY = 0,
): Promise<GtexCharacterInstance> {
  const spec = resolveCharacterAssetSpec(identity);
  const tpl = await loadAssetTemplate(spec);
  const visual = cloneSkinned(tpl.scene);
  preserveAndPolishMaterials(visual, identity, spec);

  const appearance = deriveIdentityAppearance(identity.personId);
  const targetHeight = (identity.archetype === "academy" ? 1.70 : 1.78) * appearance.heightScale;
  normalizeCharacterToFloor(visual, targetHeight);

  const root = new THREE.Group();
  root.name = `gtex_actor_${identity.personId}`;
  root.position.set(position[0], position[1], position[2]);
  root.rotation.y = rotationY;
  root.userData = {
    personId: identity.personId,
    displayName: identity.displayName,
    roleLabel: identity.roleLabel,
    archetype: identity.archetype,
    assetSource: spec.source,
    modelUrl: spec.modelUrl,
  };
  root.add(visual);

  const mixer = new THREE.AnimationMixer(visual);
  const clipByRawName = new Map<string, THREE.AnimationClip>();
  const boneNames = spec.source === "mixamo_footballer" ? collectBoneNames(visual) : [];

  for (const clip of tpl.clips) {
    if (spec.source === "mixamo_footballer") {
      // Reuse exact Mixamo retargeting rule; strip hip/position/scale tracks to avoid skating/folding.
      clipByRawName.set(clip.name, retargetMixamoClipTracks(clip, boneNames));
    } else {
      clipByRawName.set(clip.name, clip);
    }
  }

  const actions = new Map<string, THREE.AnimationAction>();
  const stateMap =
    spec.source === "mixamo_footballer" ? MIXAMO_LIVING_CLIP_BY_STATE : ARA_CLIP_BY_STATE;

  (Object.keys(stateMap) as GtexCharacterAnimState[]).forEach((state) => {
    let targetClipName = stateMap[state];
    // Preserve authentic coaching animation on manager/instructor celebrate state.
    if (
      spec.source === "ara_staff" &&
      state === "celebrate" &&
      (identity.archetype === "manager" || spec.modelUrl === ARA_STAFF_MODELS.gymInstructor)
    ) {
      targetClipName = "Coach: clap and point";
    }
    const clip =
      clipByRawName.get(targetClipName) ||
      clipByRawName.get("Idle") ||
      clipByRawName.get("Breathing_Idle") ||
      tpl.clips[0];
    if (!clip) return;
    const action = mixer.clipAction(clip);
    action.loop = THREE.LoopRepeat;
    if (spec.source === "ara_staff" && state === "run") {
      action.timeScale = 1.45;
    }
    actions.set(state, action);
  });

  let currentState: GtexCharacterAnimState = resolveCharacterBehaviorState(identity);
  let waypoints: THREE.Vector3[] = [];
  let waypointIdx = 0;
  let walkSpeed = 1.25;
  const scratchDir = new THREE.Vector3();

  const setState = (state: GtexCharacterAnimState, fadeSec = 0.25) => {
    const nextAction = actions.get(state) || actions.get("idle");
    if (!nextAction) {
      currentState = state;
      return;
    }
    const prevAction = actions.get(currentState);
    if (nextAction === prevAction && nextAction.isRunning()) return;
    nextAction.enabled = true;
    nextAction.reset().setEffectiveWeight(1).play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fadeSec, true);
    }
    currentState = state;
  };

  const initialAction = actions.get(currentState) || actions.get("idle");
  if (initialAction) {
    initialAction.enabled = true;
    initialAction.reset().play();
  }

  return {
    identity,
    source: spec.source,
    modelUrl: spec.modelUrl,
    root,
    mixer,
    actions,
    get currentState() {
      return currentState;
    },
    setState,
    setWaypoints: (points, speedMps = 1.25) => {
      waypoints = points.map((pt) => new THREE.Vector3(pt[0], pt[1], pt[2]));
      waypointIdx = 0;
      walkSpeed = speedMps;
    },
    update: (dt: number) => {
      if (waypoints.length >= 2) {
        const target = waypoints[waypointIdx];
        scratchDir.subVectors(target, root.position);
        scratchDir.y = 0;
        const dist = scratchDir.length();
        if (dist > 0.12) {
          scratchDir.normalize();
          root.position.addScaledVector(scratchDir, Math.min(dist, walkSpeed * dt));
          root.rotation.y = Math.atan2(scratchDir.x, scratchDir.z);
          if (currentState !== "walk" && currentState !== "run") {
            setState(walkSpeed > 2.2 ? "run" : "walk", 0.2);
          }
        } else {
          waypointIdx = (waypointIdx + 1) % waypoints.length;
        }
      }
      mixer.update(Math.min(dt, 0.05));
    },
    dispose: () => {
      mixer.stopAllAction();
      if (spec.source === "mixamo_footballer" && (identity.primaryColor || identity.secondaryColor)) {
        root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => m?.dispose());
        });
      }
    },
  };
}

export function clearCharacterTemplateCache(): void {
  templateCache.clear();
}
