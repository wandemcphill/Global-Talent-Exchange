import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { PlayerAnimState } from '../../../engine/match/matchTypes';
import { StaffExpressionPose } from '../characters/AraStaffRig';

THREE.Cache.enabled = true;

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

/**
 * 4 Unity-retargeted clips strictly excluded from browser WebGL
 * per GTEX Phase 1 Readiness Gate Rev 1.2 governance.
 * Also physically stripped from public/models/footballer/gtex_mixamo_clips.glb.
 */
export const EXCLUDED_UNITY_RETARGETED_CLIPS = new Set([
  'Gtex_Dribble_Run',
  'Gtex_Strike',
  'Gtex_Standing_Tackle',
  'Gtex_Slump',
]);

export type AraStaffArchetype =
  | 'executive_male'
  | 'executive_female'
  | 'medical_director'
  | 'coach_scout';

export const ARA_STAFF_MODEL_URLS: Record<AraStaffArchetype, string> = {
  executive_male: '/models/staff/The_Corporate_High-Flier.glb',
  executive_female: '/models/staff/The_Female_Executive.glb',
  medical_director: '/models/staff/The_Doctor.glb',
  coach_scout: '/models/staff/The_Gym_Instructor.glb',
};

export const MIXAMO_RIG_URL = '/models/footballer/gtex_home_kit_mixamo.glb';
export const MIXAMO_CLIPS_URL = '/models/footballer/gtex_mixamo_clips.glb';

export interface LoadedMixamoFootballerAssets {
  templateScene: THREE.Group;
  /** 65 genuine Mixamo clips remapped to mixamorig:Bone names with XZ root drift stripped */
  clipsByName: Map<string, THREE.AnimationClip>;
  /** Exact scale & Y offset normalizing the Mixamo mesh to 1.80m standing on Y=0 */
  normalizedScale: number;
  groundOffsetY: number;
  boneCount: number;
}

export interface LoadedAraStaffAsset {
  archetype: AraStaffArchetype;
  url: string;
  templateScene: THREE.Group;
  clipsByName: Map<string, THREE.AnimationClip>;
  normalizedScale: number;
  groundOffsetY: number;
  boneCount: number;
}

export interface AssetReadinessTelemetry {
  mixamoRigLoaded: boolean;
  mixamoClipsCount: number;
  unityClipsDetected: number;
  araStaffLoaded: Record<AraStaffArchetype, boolean>;
  araStaffClipCounts: Record<AraStaffArchetype, number>;
  staticGlbsLoaded: Record<string, boolean>;
  failedAssets: Array<{ url: string; error: string }>;
  isMixamoReady: boolean;
  isAraStaffReady: boolean;
}

const readinessState: AssetReadinessTelemetry = {
  mixamoRigLoaded: false,
  mixamoClipsCount: 0,
  unityClipsDetected: 0,
  araStaffLoaded: {
    executive_male: false,
    executive_female: false,
    medical_director: false,
    coach_scout: false,
  },
  araStaffClipCounts: {
    executive_male: 0,
    executive_female: 0,
    medical_director: 0,
    coach_scout: 0,
  },
  staticGlbsLoaded: {},
  failedAssets: [],
  isMixamoReady: false,
  isAraStaffReady: false,
};

function syncWindowTelemetry(): void {
  readinessState.isMixamoReady =
    readinessState.mixamoRigLoaded &&
    readinessState.mixamoClipsCount === 65 &&
    readinessState.unityClipsDetected === 0;
  readinessState.isAraStaffReady = Object.values(readinessState.araStaffLoaded).some(Boolean);
  if (typeof window !== 'undefined') {
    (window as unknown as Record<string, unknown>).__GTEX_ASSET_READINESS__ = {
      ...readinessState,
      araStaffLoaded: { ...readinessState.araStaffLoaded },
      araStaffClipCounts: { ...readinessState.araStaffClipCounts },
      staticGlbsLoaded: { ...readinessState.staticGlbsLoaded },
      failedAssets: [...readinessState.failedAssets],
    };
  }
}

export function getAssetReadinessTelemetry(): AssetReadinessTelemetry {
  syncWindowTelemetry();
  return readinessState;
}

function recordAssetFailure(url: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  if (!readinessState.failedAssets.some((f) => f.url === url)) {
    readinessState.failedAssets.push({ url, error: message });
  }
  syncWindowTelemetry();
}

const rawGlbCache = new Map<string, Promise<GLTF>>();
let mixamoAssetsPromise: Promise<LoadedMixamoFootballerAssets> | null = null;
const araStaffPromises = new Map<AraStaffArchetype, Promise<LoadedAraStaffAsset>>();

/**
 * Loads a GLB directly via HTTP so every required Stage A asset produces a real
 * browser network request (HTTP 200) and fails loudly if missing.
 */
function loadRawGlb(url: string): Promise<GLTF> {
  const existing = rawGlbCache.get(url);
  if (existing) return existing;
  const promise = MeshoptDecoder.ready.then(
    () =>
      new Promise<GLTF>((resolve, reject) => {
        gltfLoader.load(
          url,
          (gltf) => {
            resolve(gltf);
          },
          undefined,
          (err) => {
            recordAssetFailure(url, err);
            reject(err instanceof Error ? err : new Error(`Failed to load GLB: ${url}`));
          },
        );
      }),
    (err) => {
      recordAssetFailure(url, err);
      throw err instanceof Error ? err : new Error(`Failed to initialize MeshoptDecoder: ${url}`);
    },
  );
  rawGlbCache.set(url, promise);
  return promise;
}

function findMixamoHipsNode(root: THREE.Object3D): THREE.Object3D | null {
  return root.getObjectByName('mixamorigHips') ?? root.getObjectByName('mixamorig:Hips') ?? null;
}

function getParentRelativeQuatAndScale(
  hipsNode: THREE.Object3D | null,
  sceneRoot: THREE.Object3D,
): { quat: THREE.Quaternion; scale: THREE.Vector3 } {
  sceneRoot.updateMatrixWorld(true);
  if (!hipsNode || !hipsNode.parent || hipsNode.parent === sceneRoot) {
    return { quat: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1) };
  }
  const parentPos = new THREE.Vector3();
  const parentQuat = new THREE.Quaternion();
  const parentScale = new THREE.Vector3(1, 1, 1);
  const rootPos = new THREE.Vector3();
  const rootQuat = new THREE.Quaternion();
  const rootScale = new THREE.Vector3(1, 1, 1);
  hipsNode.parent.matrixWorld.decompose(parentPos, parentQuat, parentScale);
  sceneRoot.matrixWorld.decompose(rootPos, rootQuat, rootScale);
  const relQuat = rootQuat.clone().invert().multiply(parentQuat);
  const relScale = new THREE.Vector3(
    Math.abs(rootScale.x) > 1e-5 ? parentScale.x / rootScale.x : 1,
    Math.abs(rootScale.y) > 1e-5 ? parentScale.y / rootScale.y : 1,
    Math.abs(rootScale.z) > 1e-5 ? parentScale.z / rootScale.z : 1,
  );
  return { quat: relQuat, scale: relScale };
}

/**
 * Remaps Mixamo clip tracks (`mixamorigHips.quaternion` -> `mixamorig:Hips.quaternion`)
 * so `gtex_mixamo_clips.glb` binds cleanly onto `gtex_home_kit_mixamo.glb` (65-bone skeleton),
 * aligns Hips tracks when the rig Armature carries a rest-pose axis rotation (e.g. +90° X),
 * and strips horizontal XZ root-motion drift on Hips.position so the match engine controls pitch position.
 */
function remapMixamoClipForRig(
  clip: THREE.AnimationClip,
  rigBoneNames: Set<string>,
  hipsDeltaQuat: THREE.Quaternion,
  hipsDeltaScale: THREE.Vector3,
): THREE.AnimationClip {
  const cloned = clip.clone();
  const remappedTracks: THREE.KeyframeTrack[] = [];
  const needsHipsAlignment = hipsDeltaQuat.angleTo(new THREE.Quaternion()) > 1e-3;
  const tmpVec = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();

  for (const track of cloned.tracks) {
    const dotIdx = track.name.indexOf('.');
    if (dotIdx === -1) continue;
    const rawBone = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx + 1);

    let targetBone = rawBone;
    if (!rigBoneNames.has(targetBone)) {
      if (rawBone.startsWith('mixamorig') && !rawBone.startsWith('mixamorig:')) {
        const candidate = `mixamorig:${rawBone.slice('mixamorig'.length)}`;
        if (rigBoneNames.has(candidate)) {
          targetBone = candidate;
        }
      } else if (rawBone.startsWith('mixamorig:')) {
        const candidate = `mixamorig${rawBone.slice('mixamorig:'.length)}`;
        if (rigBoneNames.has(candidate)) {
          targetBone = candidate;
        }
      }
    }

    if (!rigBoneNames.has(targetBone)) continue;

    const isHips = targetBone.toLowerCase().includes('hips');

    // Strip horizontal XZ root-motion drift on Hips.position in clip Y-up space, then align into rig Armature space
    if (prop === 'position' && isHips) {
      const vals = track.values;
      if (vals.length >= 3) {
        const baseX = vals[0];
        const baseZ = vals[2];
        for (let i = 0; i < vals.length; i += 3) {
          tmpVec.set(baseX, vals[i + 1], baseZ);
          if (needsHipsAlignment) {
            tmpVec.applyQuaternion(hipsDeltaQuat).multiply(hipsDeltaScale);
          }
          vals[i] = tmpVec.x;
          vals[i + 1] = tmpVec.y;
          vals[i + 2] = tmpVec.z;
        }
      }
    } else if (prop === 'quaternion' && isHips && needsHipsAlignment) {
      const vals = track.values;
      for (let i = 0; i < vals.length; i += 4) {
        tmpQuat.set(vals[i], vals[i + 1], vals[i + 2], vals[i + 3]).premultiply(hipsDeltaQuat);
        vals[i] = tmpQuat.x;
        vals[i + 1] = tmpQuat.y;
        vals[i + 2] = tmpQuat.z;
        vals[i + 3] = tmpQuat.w;
      }
    }

    track.name = `${targetBone}.${prop}`;
    remappedTracks.push(track);
  }

  cloned.tracks = remappedTracks;
  return cloned;
}

/**
 * Loads the physically bundled 65-bone Mixamo footballer rig (`gtex_home_kit_mixamo.glb`)
 * and all 65 genuine Adobe Mixamo animation clips (`gtex_mixamo_clips.glb`).
 * Fails readiness explicitly if either GLB is missing or contains Unity-retargeted clips.
 */
export function loadMixamoFootballerAssets(): Promise<LoadedMixamoFootballerAssets> {
  if (mixamoAssetsPromise) return mixamoAssetsPromise;

  mixamoAssetsPromise = Promise.all([
    loadRawGlb(MIXAMO_RIG_URL),
    loadRawGlb(MIXAMO_CLIPS_URL),
  ]).then(([rigGltf, clipsGltf]) => {
    const templateScene = rigGltf.scene;
    const rigBoneNames = new Set<string>();
    let boneCount = 0;
    templateScene.traverse((obj) => {
      if (obj.name) rigBoneNames.add(obj.name);
      if ((obj as THREE.Bone).isBone) boneCount += 1;
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
      }
    });

    templateScene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(templateScene);
    const size = new THREE.Vector3();
    box.getSize(size);
    const rawHeight = Math.max(size.y, 0.5);
    const normalizedScale = 1.8 / rawHeight;
    const groundOffsetY = -box.min.y * normalizedScale;

    const rigHipsParent = getParentRelativeQuatAndScale(findMixamoHipsNode(templateScene), templateScene);
    const clipHipsParent = getParentRelativeQuatAndScale(findMixamoHipsNode(clipsGltf.scene), clipsGltf.scene);
    const hipsDeltaQuat = rigHipsParent.quat.clone().invert().multiply(clipHipsParent.quat);
    const hipsDeltaScale = new THREE.Vector3(
      Math.abs(rigHipsParent.scale.x) > 1e-5 ? clipHipsParent.scale.x / rigHipsParent.scale.x : 1,
      Math.abs(rigHipsParent.scale.y) > 1e-5 ? clipHipsParent.scale.y / rigHipsParent.scale.y : 1,
      Math.abs(rigHipsParent.scale.z) > 1e-5 ? clipHipsParent.scale.z / rigHipsParent.scale.z : 1,
    );

    const clipsByName = new Map<string, THREE.AnimationClip>();
    let unityDetected = 0;
    for (const clip of clipsGltf.animations) {
      if (EXCLUDED_UNITY_RETARGETED_CLIPS.has(clip.name)) {
        unityDetected += 1;
        continue;
      }
      const remapped = remapMixamoClipForRig(clip, rigBoneNames, hipsDeltaQuat, hipsDeltaScale);
      if (remapped.tracks.length > 0) {
        clipsByName.set(clip.name, remapped);
      }
    }

    readinessState.mixamoRigLoaded = true;
    readinessState.mixamoClipsCount = clipsByName.size;
    readinessState.unityClipsDetected = unityDetected;
    syncWindowTelemetry();

    return {
      templateScene,
      clipsByName,
      normalizedScale,
      groundOffsetY,
      boneCount,
    };
  });

  return mixamoAssetsPromise;
}

/**
 * Maps GTEX match engine animation states to genuine Adobe Mixamo clip names inside gtex_mixamo_clips.glb.
 */
export function pickMixamoClipName(
  anim: PlayerAnimState,
  isGoalkeeper: boolean,
  speed = 0,
): string {
  if (isGoalkeeper) {
    if (anim === 'gk_dive_left') return 'Goalkeeper_Left_Diving_Save';
    if (anim === 'gk_dive_right') return 'Goalkeeper_Right_Diving_Save';
    if (anim === 'gk_miss') return 'Goalkeeper_Jump_And_Miss';
    if (anim === 'gk_catch') return 'Goalkeeper_Catching_Ball_Medium_Height';
    if (anim === 'pass' || anim === 'shoot' || anim === 'chip_shot') return 'Goalkeeper_Drop_Kicking_Ball';
    if (anim === 'run' || anim === 'sprint') return 'Soccer_Jog_Forward';
    if (anim === 'jog_back') return 'Soccer_Jog_Backward';
    if (anim === 'walk' || anim === 'jog') return 'Goalkeeper_Left_Sidestep';
    if (anim === 'disappointed' || anim === 'exhausted') return 'Offensive_Soccer_Idle';
    return 'Goalkeeper_Idle_Without_Ball';
  }

  switch (anim) {
    case 'sprint':
      return 'Running_Forwards';
    case 'dribble':
      return 'Forward_Jog_Dribbling_Soccer_Ball';
    case 'receive':
      return 'Receiving_A_Soccerball_And_Playing_With_It';
    case 'jog_back':
      return 'Soccer_Jog_Backward';
    case 'run':
    case 'jog':
      return 'Soccer_Jog_Forward';
    case 'walk':
      return 'Walking_Forwards';
    case 'pass':
      return 'Jogging_And_Kicking_A_Soccerball_Forward';
    case 'shoot':
      return speed > 4.0 ? 'Jogging_And_Kicking_A_Soccerball_Forward' : 'Male_Soccer_Penalty_Kick';
    case 'chip_shot':
      return 'Soccer_Chip_Shot_While_Jogging';
    case 'tackle':
      return 'Soccer_Slide_Tackle';
    case 'fall':
      return 'Running_Fall_Over_A_Soccer_Slide_Tackle';
    case 'hurt':
    case 'injured':
      return 'Hurt_Ground_Idle_From_A_Soccer_Fall';
    case 'throw_in':
      return 'Soccer_Sideline_Throw_In';
    case 'header':
      return 'Soccer_Header_In_Place';
    case 'celebrate':
      return 'Kicking_Up_A_Soccer_Ball';
    case 'exhausted':
    case 'disappointed':
      return 'Offensive_Soccer_Idle';
    case 'gk_dive_left':
      return 'Goalkeeper_Left_Diving_Save';
    case 'gk_dive_right':
      return 'Goalkeeper_Right_Diving_Save';
    case 'gk_miss':
      return 'Goalkeeper_Jump_And_Miss';
    case 'gk_catch':
      return 'Goalkeeper_Catching_Ball_Medium_Height';
    case 'gk_ready':
      return 'Goalkeeper_Idle_Without_Ball';
    case 'idle':
    default:
      return 'Breathing_Idle';
  }
}

/**
 * Loads a physically bundled Ara 3D Gen non-playing staff GLB
 * (MakeHuman CC0 base mesh + MIT Ara Core + CMU Mocap clips).
 */
export function loadAraStaffAsset(archetype: AraStaffArchetype): Promise<LoadedAraStaffAsset> {
  const existing = araStaffPromises.get(archetype);
  if (existing) return existing;

  const url = ARA_STAFF_MODEL_URLS[archetype];
  const promise = loadRawGlb(url).then((gltf) => {
    const templateScene = gltf.scene;
    let boneCount = 0;
    templateScene.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) boneCount += 1;
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
      }
    });

    templateScene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(templateScene);
    const size = new THREE.Vector3();
    box.getSize(size);
    const rawHeight = Math.max(size.y, 0.5);
    const normalizedScale = 1.78 / rawHeight;
    const groundOffsetY = -box.min.y * normalizedScale;

    const clipsByName = new Map<string, THREE.AnimationClip>();
    for (const clip of gltf.animations) {
      clipsByName.set(clip.name, clip);
    }

    readinessState.araStaffLoaded[archetype] = true;
    readinessState.araStaffClipCounts[archetype] = clipsByName.size;
    syncWindowTelemetry();

    return {
      archetype,
      url,
      templateScene,
      clipsByName,
      normalizedScale,
      groundOffsetY,
      boneCount,
    };
  });

  araStaffPromises.set(archetype, promise);
  return promise;
}

/**
 * Maps GTEX StaffExpressionPose to built-in Ara 3D Gen CMU Mocap clip names.
 */
export function pickAraClipName(
  pose: StaffExpressionPose,
  archetype?: AraStaffArchetype,
): string {
  switch (pose) {
    case 'handshake':
      return 'Handshake';
    case 'presenting':
      return archetype === 'coach_scout' ? 'Coach: clap and point' : 'Talk with gestures';
    case 'seated':
      return 'Sit idle (chair)';
    case 'tense':
      return 'Look around';
    case 'dismissed':
      return 'Cry';
    case 'confident':
    default:
      return 'Idle';
  }
}

/**
 * Clones a skinned GLB scene safely via SkeletonUtils.clone so each instance
 * owns an independent skeleton & AnimationMixer.
 */
export function cloneSkinnedGlb(templateScene: THREE.Group): THREE.Group {
  const clone = SkeletonUtils.clone(templateScene) as THREE.Group;
  clone.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.frustumCulled = false;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) => m.clone());
      } else if (mesh.material) {
        mesh.material = mesh.material.clone();
      }
    }
  });
  return clone;
}

/**
 * Loads and clones a static architectural or prop GLB (stadium, HQ, trophy, ball, goal, jet, Poly Haven furniture),
 * optionally normalizing its largest dimension or height, grounding bottom-center at Y=0,
 * and sanitizing expensive transmissive glass passes on software WebGL.
 */
export async function loadStaticGlbInstance(
  url: string,
  options?: {
    targetHeight?: number;
    targetMaxDim?: number;
    centerXZ?: boolean;
    groundY?: boolean;
    onlyNodeName?: string;
    hideNodeNames?: string[];
    isSoftwareGl?: boolean;
    castShadow?: boolean;
    receiveShadow?: boolean;
  },
): Promise<THREE.Group> {
  const gltf = await loadRawGlb(url);
  readinessState.staticGlbsLoaded[url] = true;
  syncWindowTelemetry();

  const wrapper = new THREE.Group();
  const cloned = gltf.scene.clone(true);

  if (options?.onlyNodeName) {
    cloned.children.forEach((child) => {
      if (child.name && child.name !== options.onlyNodeName) {
        child.visible = false;
      }
    });
  }

  const hiddenSet = options?.hideNodeNames ? new Set(options.hideNodeNames) : null;

  cloned.traverse((obj) => {
    if (hiddenSet && obj.name && hiddenSet.has(obj.name)) {
      obj.visible = false;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = options?.castShadow ?? true;
      mesh.receiveShadow = options?.receiveShadow ?? true;

      // Avoid expensive multi-pass transmission shader stalls on software WebGL while keeping glass appearance crisp
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((m) => {
        if (options?.isSoftwareGl && m instanceof THREE.MeshPhysicalMaterial && m.transmission > 0) {
          const clonedMat = m.clone();
          clonedMat.transmission = 0;
          clonedMat.transparent = true;
          clonedMat.opacity = Math.min(clonedMat.opacity, 0.36);
          clonedMat.roughness = Math.max(clonedMat.roughness, 0.14);
          clonedMat.depthWrite = false;
          return clonedMat;
        }
        return m;
      });
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    }
  });

  wrapper.add(cloned);
  wrapper.updateMatrixWorld(true);

  // Compute bounds only over visible nodes so hidden nodes (like football_deflated) never skew sizing/centering
  const box = new THREE.Box3();
  const tempBox = new THREE.Box3();
  cloned.traverse((obj) => {
    if (!obj.visible) return;
    let p: THREE.Object3D | null = obj.parent;
    while (p) {
      if (!p.visible) return;
      p = p.parent;
    }
    if ((obj as THREE.Mesh).isMesh) {
      tempBox.setFromObject(obj);
      if (!tempBox.isEmpty()) box.union(tempBox);
    }
  });

  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    box.getSize(size);

    let scale = 1;
    if (options?.targetHeight && size.y > 0.0001) {
      scale = options.targetHeight / size.y;
    } else if (options?.targetMaxDim) {
      const maxDim = Math.max(size.x, size.y, size.z, 0.0001);
      scale = options.targetMaxDim / maxDim;
    }

    if (scale !== 1) {
      cloned.scale.multiplyScalar(scale);
      wrapper.updateMatrixWorld(true);
    }

    const scaledBox = new THREE.Box3();
    cloned.traverse((obj) => {
      if (!obj.visible) return;
      let p: THREE.Object3D | null = obj.parent;
      while (p) {
        if (!p.visible) return;
        p = p.parent;
      }
      if ((obj as THREE.Mesh).isMesh) {
        tempBox.setFromObject(obj);
        if (!tempBox.isEmpty()) scaledBox.union(tempBox);
      }
    });

    if (!scaledBox.isEmpty()) {
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);
      if (options?.centerXZ) {
        cloned.position.x -= scaledCenter.x;
        cloned.position.z -= scaledCenter.z;
      }
      if (options?.groundY) {
        cloned.position.y -= scaledBox.min.y;
      }
    }
  }

  return wrapper;
}
