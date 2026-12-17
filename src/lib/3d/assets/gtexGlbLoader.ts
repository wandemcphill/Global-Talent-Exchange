import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { PlayerAnimState } from '../../../engine/match/matchTypes';
import { StaffExpressionPose } from '../characters/AraStaffRig';

THREE.Cache.enabled = true;

const gltfLoader = new GLTFLoader();

/**
 * 4 Unity-retargeted clips inside gtex_mixamo_clips.glb excluded from browser WebGL
 * per GTEX Phase 1 Readiness Gate Rev 1.2 governance.
 */
const EXCLUDED_UNITY_RETARGETED_CLIPS = new Set([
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

const ARA_STAFF_MODEL_URLS: Record<AraStaffArchetype, string> = {
  executive_male: '/models/staff/The_Corporate_High-Flier.glb',
  executive_female: '/models/staff/The_Female_Executive.glb',
  medical_director: '/models/staff/The_Doctor.glb',
  coach_scout: '/models/staff/The_Gym_Instructor.glb',
};

export interface LoadedMixamoFootballerAssets {
  templateScene: THREE.Group;
  /** Clips remapped to match mixamorig:Bone names with XZ root drift stripped */
  clipsByName: Map<string, THREE.AnimationClip>;
  /** Exact scale & Y offset that normalizes the Mixamo mesh to 1.80m standing on Y=0 */
  normalizedScale: number;
  groundOffsetY: number;
}

export interface LoadedAraStaffAsset {
  templateScene: THREE.Group;
  clipsByName: Map<string, THREE.AnimationClip>;
  normalizedScale: number;
  groundOffsetY: number;
}

const rawGlbCache = new Map<string, Promise<GLTF>>();
let mixamoAssetsPromise: Promise<LoadedMixamoFootballerAssets | null> | null = null;
const araStaffPromises = new Map<AraStaffArchetype, Promise<LoadedAraStaffAsset | null>>();
let glbAvailabilityPromise: Promise<Record<string, boolean>> | null = null;

function getGlbAvailability(): Promise<Record<string, boolean>> {
  if (glbAvailabilityPromise) return glbAvailabilityPromise;
  glbAvailabilityPromise = fetch('/api/assets/glb-availability', {
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return {};
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) return {};
      const data = (await res.json()) as { available?: Record<string, boolean> };
      return data.available ?? {};
    })
    .catch(() => ({}));
  return glbAvailabilityPromise;
}

function loadRawGlb(url: string): Promise<GLTF> {
  const existing = rawGlbCache.get(url);
  if (existing) return existing;
  const promise = new Promise<GLTF>((resolve, reject) => {
    gltfLoader.load(url, resolve, undefined, reject);
  });
  rawGlbCache.set(url, promise);
  return promise;
}

/**
 * Remaps Mixamo clip tracks (`mixamorigHips.quaternion` -> `mixamorig:Hips.quaternion`)
 * so `gtex_mixamo_clips.glb` binds cleanly onto `gtex_home_kit_mixamo.glb` (65-bone skeleton),
 * and strips horizontal XZ root-motion drift on Hips.position so the match engine controls pitch position.
 */
function remapMixamoClipForRig(
  clip: THREE.AnimationClip,
  rigBoneNames: Set<string>,
): THREE.AnimationClip {
  const cloned = clip.clone();
  const remappedTracks: THREE.KeyframeTrack[] = [];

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

    // Strip horizontal XZ root-motion drift on Hips.position (preserve natural vertical Y bounce)
    if (prop === 'position' && targetBone.toLowerCase().includes('hips')) {
      const vals = track.values;
      if (vals.length >= 3) {
        const baseX = vals[0];
        const baseZ = vals[2];
        // Note: Mixamo Armature is rotated 90deg on X, so local Z on Hips is vertical in world!
        // Keep vertical component intact; pin horizontal root drift to frame 0.
        for (let i = 0; i < vals.length; i += 3) {
          vals[i] = baseX;
          vals[i + 2] = baseZ;
        }
      }
    }

    track.name = `${targetBone}.${prop}`;
    remappedTracks.push(track);
  }

  cloned.tracks = remappedTracks;
  return cloned;
}

/**
 * Loads the owner-approved 65-bone Mixamo footballer rig (`gtex_home_kit_mixamo.glb`)
 * and all 65 genuine Adobe Mixamo animation clips (`gtex_mixamo_clips.glb`), excluding
 * the 4 Unity-retargeted clips per Rev 1.2 governance.
 */
export function loadMixamoFootballerAssets(): Promise<LoadedMixamoFootballerAssets | null> {
  if (mixamoAssetsPromise) return mixamoAssetsPromise;

  const rigUrl = '/models/footballer/gtex_home_kit_mixamo.glb';
  const clipsUrl = '/models/footballer/gtex_mixamo_clips.glb';

  mixamoAssetsPromise = getGlbAvailability().then((available) => {
    if (!available[rigUrl] || !available[clipsUrl]) {
      return null;
    }
    return Promise.all([loadRawGlb(rigUrl), loadRawGlb(clipsUrl)]).then(([rigGltf, clipsGltf]) => {
    const templateScene = rigGltf.scene;
    const rigBoneNames = new Set<string>();
    templateScene.traverse((obj) => {
      if (obj.name) rigBoneNames.add(obj.name);
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
      }
    });

    // Compute exact natural height & bottom-center grounding in bind pose
    templateScene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(templateScene);
    const size = new THREE.Vector3();
    box.getSize(size);
    const rawHeight = Math.max(size.y, 0.5);
    const normalizedScale = 1.8 / rawHeight;
    const groundOffsetY = -box.min.y * normalizedScale;

    const clipsByName = new Map<string, THREE.AnimationClip>();
    for (const clip of clipsGltf.animations) {
      if (EXCLUDED_UNITY_RETARGETED_CLIPS.has(clip.name)) continue;
      const remapped = remapMixamoClipForRig(clip, rigBoneNames);
      if (remapped.tracks.length > 0) {
        clipsByName.set(clip.name, remapped);
      }
    }

      return {
        templateScene,
        clipsByName,
        normalizedScale,
        groundOffsetY,
      };
    });
  });

  return mixamoAssetsPromise;
}

/**
 * Maps GTEX match engine animation states to genuine Adobe Mixamo clip names inside gtex_mixamo_clips.glb.
 */
export function pickMixamoClipName(anim: PlayerAnimState, isGoalkeeper: boolean): string {
  if (isGoalkeeper) {
    if (anim === 'gk_dive_left') return 'Goalkeeper_Left_Diving_Save';
    if (anim === 'gk_dive_right') return 'Goalkeeper_Right_Diving_Save';
    if (anim === 'pass' || anim === 'shoot') return 'Goalkeeper_Drop_Kicking_Ball';
    if (anim === 'run' || anim === 'sprint') return 'Soccer_Jog_Forward';
    if (anim === 'walk' || anim === 'jog') return 'Goalkeeper_Left_Sidestep';
    return 'Goalkeeper_Idle_Without_Ball';
  }

  switch (anim) {
    case 'sprint':
      return 'Running_Forwards';
    case 'dribble':
      return 'Forward_Jog_Dribbling_Soccer_Ball';
    case 'run':
    case 'jog':
      return 'Soccer_Jog_Forward';
    case 'walk':
      return 'Walking_Forwards';
    case 'pass':
      return 'Soccer_Pass_From_Idle_Pose';
    case 'shoot':
      return 'Male_Soccer_Penalty_Kick';
    case 'tackle':
      return 'Soccer_Slide_Tackle';
    case 'header':
      return 'Soccer_Header_In_Place';
    case 'celebrate':
      return 'Kicking_Up_A_Soccer_Ball';
    case 'exhausted':
    case 'disappointed':
    case 'injured':
      return 'Offensive_Soccer_Idle';
    case 'gk_dive_left':
      return 'Goalkeeper_Left_Diving_Save';
    case 'gk_dive_right':
      return 'Goalkeeper_Right_Diving_Save';
    case 'gk_ready':
      return 'Goalkeeper_Idle_Without_Ball';
    case 'idle':
    default:
      return 'Breathing_Idle';
  }
}

/**
 * Loads an Ara 3D Gen non-playing staff GLB (MakeHuman CC0 base mesh + MIT Ara Core + CMU Mocap clips).
 */
export function loadAraStaffAsset(archetype: AraStaffArchetype): Promise<LoadedAraStaffAsset | null> {
  const existing = araStaffPromises.get(archetype);
  if (existing) return existing;

  const url = ARA_STAFF_MODEL_URLS[archetype];
  const promise = getGlbAvailability().then((available) => {
    if (!available[url]) {
      return null;
    }
    return loadRawGlb(url).then((gltf) => {
    const templateScene = gltf.scene;
    templateScene.traverse((obj) => {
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

      return {
        templateScene,
        clipsByName,
        normalizedScale,
        groundOffsetY,
      };
    });
  });

  araStaffPromises.set(archetype, promise);
  return promise;
}

/**
 * Maps GTEX StaffExpressionPose to built-in Ara 3D Gen CMU Mocap clip names.
 */
export function pickAraClipName(pose: StaffExpressionPose): string {
  switch (pose) {
    case 'handshake':
      return 'Handshake';
    case 'presenting':
      return 'Talk with gestures';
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
 * Loads and clones a static architectural or prop GLB (stadium, HQ, trophy, ball, goal, jet),
 * optionally normalizing its largest dimension or height and grounding bottom-center at Y=0.
 */
export async function loadStaticGlbInstance(
  url: string,
  options?: {
    targetHeight?: number;
    targetMaxDim?: number;
    centerXZ?: boolean;
    groundY?: boolean;
    onlyNodeName?: string;
  },
): Promise<THREE.Group> {
  const gltf = await loadRawGlb(url);
  const wrapper = new THREE.Group();
  const cloned = gltf.scene.clone(true);

  if (options?.onlyNodeName) {
    cloned.children.forEach((child) => {
      if (child.name && child.name !== options.onlyNodeName) {
        child.visible = false;
      }
    });
  }

  cloned.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });

  wrapper.add(cloned);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(cloned);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  let scale = 1;
  if (options?.targetHeight && size.y > 0.0001) {
    scale = options.targetHeight / size.y;
  } else if (options?.targetMaxDim) {
    const maxDim = Math.max(size.x, size.y, size.z, 0.0001);
    scale = options.targetMaxDim / maxDim;
  }

  cloned.scale.multiplyScalar(scale);
  wrapper.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(cloned);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);

  if (options?.centerXZ) {
    cloned.position.x -= scaledCenter.x;
    cloned.position.z -= scaledCenter.z;
  }
  if (options?.groundY) {
    cloned.position.y -= scaledBox.min.y;
  }

  return wrapper;
}
