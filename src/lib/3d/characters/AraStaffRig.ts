import * as THREE from 'three';
import { AraStaffMember } from '../../../domain/gtexWorldState';
import { createContactShadowTexture } from '../proceduralTextures';
import {
  AraStaffArchetype,
  cloneSkinnedGlb,
  loadAraStaffAsset,
  pickAraClipName,
} from '../assets/gtexGlbLoader';

export type StaffExpressionPose =
  | 'confident'
  | 'handshake'
  | 'presenting'
  | 'tense'
  | 'dismissed'
  | 'seated';

export interface AraStaffCharacterHandle {
  root: THREE.Group;
  setPose: (pose: StaffExpressionPose) => void;
  update: (dt: number, elapsed: number) => void;
  isGlbLoaded: () => boolean;
  getArchetype: () => AraStaffArchetype;
  getActiveClipName: () => string;
  hasFailed: () => boolean;
}

const FEMALE_FIRST_NAMES = new Set([
  'elena',
  'chioma',
  'sofia',
  'amara',
  'ngozi',
  'claire',
  'amina',
  'maria',
  'yuki',
  'priya',
  'chidinma',
  'nadia',
  'laura',
  'sarah',
  'hannah',
  'ada',
  'zainab',
  'isabella',
]);

export function resolveAraStaffArchetype(staff: AraStaffMember): AraStaffArchetype {
  if (staff.araProfile.attire === 'medical_coat' || staff.role === 'Medical Director') {
    return 'medical_director';
  }
  if (
    staff.araProfile.attire === 'coaching_tracksuit' ||
    staff.araProfile.attire === 'scout_jacket' ||
    staff.role === 'Head of Youth Dev' ||
    staff.role === 'Chief Scout'
  ) {
    return 'coach_scout';
  }
  const firstName = staff.name.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (FEMALE_FIRST_NAMES.has(firstName)) {
    return 'executive_female';
  }
  return 'executive_male';
}

/**
 * Real Ara 3D Gen non-playing staff character rig (Phase 6 — Stage A Bundled Runtime GLBs).
 * Strictly loads the genuine rigged & animated Ara 3D Gen GLB generated via `ara3d@0.30.0`
 * (MakeHuman CC0 base mesh + MIT Ara Core + 12 CMU Mocap clips).
 * Zero procedural silhouette stand-ins: renders only a minimal subtle loading ring while the GLB
 * downloads over HTTP, then mounts the actual Ara 3D Gen character automatically.
 */
export function createAraStaffRig(
  staff: AraStaffMember,
  initialPose: StaffExpressionPose = 'confident',
): AraStaffCharacterHandle {
  const root = new THREE.Group();
  const profile = staff.araProfile;
  const scaleH = THREE.MathUtils.clamp(profile.heightMeters / 1.78, 0.94, 1.08);

  // Soft grounded contact shadow
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.52, 24),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  root.add(shadow);

  const actorContainer = new THREE.Group();
  root.add(actorContainer);

  // Minimal non-humanoid loading indicator ring (removed immediately when Ara 3D Gen GLB mounts)
  const loadingRingMat = new THREE.MeshBasicMaterial({
    color: '#D4AF37',
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const loadingRing = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.38, 28), loadingRingMat);
  loadingRing.rotation.x = -Math.PI / 2;
  loadingRing.position.y = 0.03;
  actorContainer.add(loadingRing);

  let currentPose: StaffExpressionPose = initialPose;
  let glbLoaded = false;
  let loadFailed = false;
  let mixer: THREE.AnimationMixer | null = null;
  let activeAction: THREE.AnimationAction | null = null;
  let activeClipName = '';
  const actionsByPose = new Map<StaffExpressionPose, { action: THREE.AnimationAction; clipName: string }>();
  let glbPivot: THREE.Group | null = null;
  let disposed = false;

  const archetype = resolveAraStaffArchetype(staff);

  function applyPoseAction(pose: StaffExpressionPose, immediate = false) {
    if (!mixer) return;
    const entry = actionsByPose.get(pose) || actionsByPose.get('confident');
    if (!entry) return;
    if (entry.action === activeAction) return;

    const { action: nextAction, clipName } = entry;
    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveWeight(1);
    nextAction.setEffectiveTimeScale(pose === 'presenting' ? 0.95 : 1.0);
    nextAction.play();

    if (activeAction && !immediate) {
      activeAction.crossFadeTo(nextAction, 0.28, false);
    } else if (activeAction) {
      activeAction.stop();
    }
    activeAction = nextAction;
    activeClipName = clipName;
  }

  loadAraStaffAsset(archetype)
    .then((asset) => {
      if (disposed || !asset) return;

      const model = cloneSkinnedGlb(asset.templateScene);
      const suitTint = new THREE.Color(profile.suitColor);
      const accentTint = new THREE.Color(profile.tieOrAccentColor);

      // Preserve authentic Ara 3D Gen / MakeHuman PBR skin, hair, face, and attire textures
      // while applying subtle tailoring accents only to suit fabric slots
      model.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue;
          const name = (m.name || '').toLowerCase();
          if (
            archetype !== 'medical_director' &&
            (name.includes('suit jacket') || name.includes('blazer') || name.includes('jacket'))
          ) {
            m.color.lerp(suitTint, 0.25);
            m.roughness = Math.max(m.roughness, 0.68);
          } else if (
            archetype !== 'medical_director' &&
            (name.includes('suit trousers') || name.includes('trousers') || name.includes('pants'))
          ) {
            m.color.lerp(suitTint, 0.22);
          } else if (name.includes('tie') && !name.includes('shirt')) {
            m.color.lerp(accentTint, 0.35);
          }
          m.needsUpdate = true;
        }
      });

      const pivot = new THREE.Group();
      model.scale.setScalar(asset.normalizedScale * scaleH);
      model.position.y = asset.groundOffsetY * scaleH;
      pivot.add(model);

      // Remove loading indicator and mount genuine Ara 3D Gen character GLB
      actorContainer.remove(loadingRing);
      loadingRing.geometry.dispose();
      loadingRingMat.dispose();
      actorContainer.add(pivot);
      glbPivot = pivot;
      glbLoaded = true;

      mixer = new THREE.AnimationMixer(model);
      const allPoses: StaffExpressionPose[] = [
        'confident',
        'handshake',
        'presenting',
        'tense',
        'dismissed',
        'seated',
      ];
      for (const pose of allPoses) {
        const clipName = pickAraClipName(pose, archetype);
        const clip = asset.clipsByName.get(clipName) || asset.clipsByName.get('Idle');
        if (clip) {
          const action = mixer.clipAction(clip);
          action.loop = THREE.LoopRepeat;
          actionsByPose.set(pose, { action, clipName: clip.name });
        }
      }

      applyPoseAction(currentPose, true);
      mixer.update(0.016);
    })
    .catch((err) => {
      loadFailed = true;
      loadingRingMat.color.set('#F0523A');
      console.error(`CRITICAL: Required Ara 3D Gen GLB (${archetype}) failed to load for ${staff.name}:`, err);
    });

  root.addEventListener('removed', () => {
    disposed = true;
  });

  function setPose(pose: StaffExpressionPose) {
    currentPose = pose;
    applyPoseAction(pose, false);
  }

  function update(dt: number, elapsed: number) {
    const safeDt = Math.min(dt, 0.08);
    if (mixer) {
      mixer.update(safeDt);
      if (glbPivot) {
        const targetY = currentPose === 'seated' ? 0.04 : 0;
        glbPivot.position.y += (targetY - glbPivot.position.y) * (1 - Math.exp(-8 * safeDt));
      }
    } else if (!loadFailed && loadingRing.parent === actorContainer) {
      const pulse = 0.88 + Math.sin(elapsed * 4.5) * 0.12;
      loadingRing.scale.set(pulse, pulse, 1);
    }
  }

  return {
    root,
    setPose,
    update,
    isGlbLoaded: () => glbLoaded,
    getArchetype: () => archetype,
    getActiveClipName: () => activeClipName,
    hasFailed: () => loadFailed,
  };
}
