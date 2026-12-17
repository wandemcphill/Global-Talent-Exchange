import * as THREE from 'three';
import { AraStaffMember } from '../../../domain/gtexWorldState';
import { createContactShadowTexture } from '../proceduralTextures';
import {
  AraStaffArchetype,
  cloneSkinnedGlb,
  loadAraStaffAsset,
  pickAraClipName,
} from '../assets/gtexGlbLoader';

export type StaffExpressionPose = 'confident' | 'handshake' | 'presenting' | 'tense' | 'dismissed' | 'seated';

export interface AraStaffCharacterHandle {
  root: THREE.Group;
  setPose: (pose: StaffExpressionPose) => void;
  update: (dt: number, elapsed: number) => void;
  isGlbLoaded: () => boolean;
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
  if (staff.araProfile.attire === 'medical_coat') {
    return 'medical_director';
  }
  if (
    staff.araProfile.attire === 'coaching_tracksuit' ||
    staff.araProfile.attire === 'scout_jacket'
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
 * Builds a sleek sculpted standby silhouette (shown only for ~150ms while the real Ara 3D Gen
 * MakeHuman CC0 GLB streams in, then removed automatically).
 */
function buildStandbySilhouette(staff: AraStaffMember): THREE.Group {
  const g = new THREE.Group();
  const profile = staff.araProfile;
  const suitMat = new THREE.MeshStandardMaterial({
    color: profile.suitColor,
    roughness: 0.65,
    metalness: 0.08,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: profile.skinTone,
    roughness: 0.62,
    metalness: 0.02,
  });

  // Sculpted tapered torso via LatheGeometry (never a flat box)
  const torsoPts = [
    new THREE.Vector2(0.01, 0.78),
    new THREE.Vector2(0.17, 0.8),
    new THREE.Vector2(0.16, 1.05),
    new THREE.Vector2(0.21, 1.32),
    new THREE.Vector2(0.18, 1.44),
    new THREE.Vector2(0.06, 1.48),
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 16), suitMat);
  torso.scale.set(1.08, 1, 0.68);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 14), skinMat);
  head.scale.set(0.92, 1.12, 0.98);
  head.position.y = 1.62;
  const legGeo = new THREE.CapsuleGeometry(0.068, 0.62, 6, 10);
  const lLeg = new THREE.Mesh(legGeo, suitMat);
  lLeg.position.set(-0.1, 0.41, 0);
  const rLeg = new THREE.Mesh(legGeo, suitMat);
  rLeg.position.set(0.1, 0.41, 0);
  g.add(torso, head, lLeg, rLeg);
  return g;
}

/**
 * Real Ara 3D Gen non-playing staff character rig (Phase 6).
 * Loads the genuine rigged & animated Ara 3D Gen GLB (MakeHuman CC0 base mesh + MIT Ara Core
 * + CMU Mocap clips: Idle, Handshake, Talk with gestures, Sit idle (chair), Look around, Cry)
 * and tailors suit/attire tints to each GTEX staff member's profile.
 */
export function createAraStaffRig(
  staff: AraStaffMember,
  initialPose: StaffExpressionPose = 'confident',
): AraStaffCharacterHandle {
  const root = new THREE.Group();
  const profile = staff.araProfile;
  const scaleH = THREE.MathUtils.clamp(profile.heightMeters / 1.78, 0.93, 1.08);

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

  const standby = buildStandbySilhouette(staff);
  standby.scale.setScalar(scaleH);
  actorContainer.add(standby);

  let currentPose: StaffExpressionPose = initialPose;
  let glbLoaded = false;
  let mixer: THREE.AnimationMixer | null = null;
  let activeAction: THREE.AnimationAction | null = null;
  const actionsByPose = new Map<StaffExpressionPose, THREE.AnimationAction>();
  let glbPivot: THREE.Group | null = null;
  let disposed = false;

  const archetype = resolveAraStaffArchetype(staff);

  function applyPoseAction(pose: StaffExpressionPose, immediate = false) {
    if (!mixer) return;
    const nextAction = actionsByPose.get(pose) || actionsByPose.get('confident');
    if (!nextAction) return;
    if (nextAction === activeAction) return;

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
  }

  loadAraStaffAsset(archetype)
    .then((asset) => {
      if (disposed || !asset) return;

      const model = cloneSkinnedGlb(asset.templateScene);
      const suitTint = new THREE.Color(profile.suitColor);
      const accentTint = new THREE.Color(profile.tieOrAccentColor);

      // Apply subtle bespoke tailoring tints while preserving realistic MakeHuman PBR textures
      model.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!(m instanceof THREE.MeshStandardMaterial)) continue;
          const name = (m.name || '').toLowerCase();
          if (name.includes('suit jacket') || name.includes('blazer') || name.includes('jacket')) {
            m.color.lerp(suitTint, 0.42);
            m.roughness = Math.max(m.roughness, 0.68);
          } else if (name.includes('suit trousers') || name.includes('trousers') || name.includes('pants')) {
            m.color.lerp(suitTint, 0.35);
          } else if (name.includes('tie') && !name.includes('shirt')) {
            m.color.lerp(accentTint, 0.45);
          }
          m.needsUpdate = true;
        }
      });

      const pivot = new THREE.Group();
      model.scale.setScalar(asset.normalizedScale * scaleH);
      model.position.y = asset.groundOffsetY * scaleH;
      pivot.add(model);

      // Remove standby silhouette and mount real Ara 3D Gen GLB
      actorContainer.remove(standby);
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
        const clipName = pickAraClipName(pose);
        const clip = asset.clipsByName.get(clipName) || asset.clipsByName.get('Idle');
        if (clip) {
          const action = mixer.clipAction(clip);
          action.loop = THREE.LoopRepeat;
          actionsByPose.set(pose, action);
        }
      }

      applyPoseAction(currentPose, true);
    })
    .catch((err) => {
      console.warn(`Ara 3D Gen staff GLB fallback active for ${staff.name}:`, err);
    });

  // Mark disposed if parent removes root from scene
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
      // Slight gentle seated adjustment so Ara's seated hips rest cleanly on standard 0.46m chair cushions
      if (glbPivot) {
        const targetY = currentPose === 'seated' ? 0.04 : 0;
        glbPivot.position.y += (targetY - glbPivot.position.y) * (1 - Math.exp(-8 * safeDt));
      }
    } else {
      // Gentle breathing while standby silhouette is briefly visible
      standby.position.y = Math.sin(elapsed * 2.2) * 0.01;
    }
  }

  return {
    root,
    setPose,
    update,
    isGlbLoaded: () => glbLoaded,
  };
}
