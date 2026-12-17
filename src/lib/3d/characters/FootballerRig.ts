import * as THREE from 'three';
import { PitchPlayerState, PlayerAnimState, TeamKitColors } from '../../../engine/match/matchTypes';
import { createContactShadowTexture, createKitJerseyTexture } from '../proceduralTextures';
import {
  cloneSkinnedGlb,
  loadMixamoFootballerAssets,
  pickMixamoClipName,
} from '../assets/gtexGlbLoader';

export interface ArticulatedFootballerRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  staminaRing: THREE.Mesh;
  staminaMat: THREE.MeshBasicMaterial;
  ballIndicator: THREE.Mesh;
  stridePhase: number;
  isMixamoLoaded: () => boolean;
  updateFromState: (state: PitchPlayerState, dt: number, elapsed: number) => void;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
function getShadowTexture(): THREE.CanvasTexture {
  if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
  return sharedShadowTex;
}

/**
 * Builds a clean, sculpted athletic standby figure (LatheGeometry + CapsuleGeometry — never boxes)
 * rendered only for the brief ~200ms window while `gtex_home_kit_mixamo.glb` loads.
 */
function buildSculptedStandbyFootballer(options: {
  jerseyMat: THREE.MeshStandardMaterial;
  shortsMat: THREE.MeshStandardMaterial;
  sockMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  hairMat: THREE.MeshStandardMaterial;
  bootMat: THREE.MeshStandardMaterial;
  gloveMat: THREE.MeshStandardMaterial;
  isGoalkeeper: boolean;
}) {
  const bodyPivot = new THREE.Group();

  // Tapered athletic torso via LatheGeometry
  const torsoPts = [
    new THREE.Vector2(0.01, 0.86),
    new THREE.Vector2(0.16, 0.88),
    new THREE.Vector2(0.15, 1.06),
    new THREE.Vector2(0.21, 1.32),
    new THREE.Vector2(0.18, 1.43),
    new THREE.Vector2(0.06, 1.47),
  ];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 14), options.jerseyMat);
  torso.scale.set(1.06, 1, 0.68);
  torso.castShadow = true;
  bodyPivot.add(torso);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.165, 0.2, 12), options.shortsMat);
  pelvis.scale.set(1.05, 1, 0.72);
  pelvis.position.y = 0.82;
  bodyPivot.add(pelvis);

  const headGroup = new THREE.Group();
  headGroup.position.y = 1.49;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.09, 10), options.skinMat);
  neck.position.y = 0.03;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 12), options.skinMat);
  head.scale.set(0.92, 1.12, 0.98);
  head.position.y = 0.16;
  head.castShadow = true;
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.123, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    options.hairMat,
  );
  hair.scale.set(0.94, 1.1, 1.0);
  hair.position.y = 0.175;
  headGroup.add(neck, head, hair);
  bodyPivot.add(headGroup);

  const buildArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.245, 1.36, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.16, 4, 8), options.jerseyMat);
    sleeve.position.y = -0.1;
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.28, 4, 8), options.skinMat);
    forearm.position.y = -0.34;
    const hand = new THREE.Mesh(
      new THREE.SphereGeometry(options.isGoalkeeper ? 0.062 : 0.044, 8, 8),
      options.isGoalkeeper ? options.gloveMat : options.skinMat,
    );
    hand.position.y = -0.52;
    arm.add(sleeve, forearm, hand);
    return arm;
  };
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  bodyPivot.add(leftArm, rightArm);

  const buildLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.11, 0.74, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.2, 4, 8), options.shortsMat);
    thigh.position.y = -0.14;
    const knee = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.1, 4, 8), options.skinMat);
    knee.position.y = -0.32;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.22, 4, 8), options.sockMat);
    shin.position.y = -0.51;
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.14, 4, 8), options.bootMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.68, 0.045);
    leg.add(thigh, knee, shin, boot);
    return leg;
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  bodyPivot.add(leftLeg, rightLeg);

  return { bodyPivot, leftArm, rightArm, leftLeg, rightLeg };
}

/**
 * Real 65-Bone Mixamo Footballer Rig (Phase 2 & Rev 1.2 Owner-Confirmed Asset).
 * Loads `gtex_home_kit_mixamo.glb` + all 65 genuine Adobe Mixamo animation clips from
 * `gtex_mixamo_clips.glb` (excluding the 4 Unity-retargeted clips), clones the SkinnedMesh
 * via `SkeletonUtils.clone`, applies bespoke GTEX team kit/GK/referee materials & player skin tones,
 * and drives real skeletal AnimationMixer crossfades from authoritative match engine states.
 */
export function createFootballerRig(options: {
  kit: TeamKitColors;
  shirtNumber: number;
  isGoalkeeper: boolean;
  skinTone: string;
  hairColor: string;
  heightMeters: number;
}): ArticulatedFootballerRig {
  const root = new THREE.Group();
  const scaleH = THREE.MathUtils.clamp(options.heightMeters / 1.8, 0.92, 1.1);

  const skinMat = new THREE.MeshStandardMaterial({
    color: options.skinTone,
    roughness: 0.65,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: options.hairColor,
    roughness: 0.85,
    metalness: 0.04,
  });

  const jerseyColor = options.isGoalkeeper ? options.kit.gkPrimary : options.kit.primary;
  const shortsColor = options.isGoalkeeper ? '#111827' : options.kit.shorts;

  const jerseyTex = createKitJerseyTexture({
    primaryColor: jerseyColor,
    secondaryColor: options.isGoalkeeper ? '#0E1D33' : options.kit.secondary,
    accentColor: options.kit.accent,
    pattern: options.isGoalkeeper ? 'solid' : options.kit.pattern,
    number: options.shirtNumber,
    clubTag: options.kit.clubTag,
  });

  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.04,
  });
  const mixamoJerseyMat = new THREE.MeshStandardMaterial({
    color: jerseyColor,
    roughness: 0.68,
    metalness: 0.05,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: shortsColor,
    roughness: 0.76,
    metalness: 0.03,
  });
  const sockMat = new THREE.MeshStandardMaterial({
    color: options.kit.socks,
    roughness: 0.78,
    metalness: 0.02,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: options.isGoalkeeper ? '#F2F5FA' : '#121824',
    roughness: 0.34,
    metalness: 0.2,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: '#F2F5FA',
    roughness: 0.45,
    metalness: 0.08,
  });

  // Ground contact shadow
  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.58, 20),
    new THREE.MeshBasicMaterial({
      map: getShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.74,
    }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.018;
  root.add(shadowMesh);

  // Subtle stamina ring flush on grass
  const staminaMat = new THREE.MeshBasicMaterial({
    color: '#22C58B',
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const staminaRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.56, 24), staminaMat);
  staminaRing.rotation.x = -Math.PI / 2;
  staminaRing.position.y = 0.024;
  root.add(staminaRing);

  // Active ball-carrier gold chevron halo on pitch
  const ballIndicator = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.76, 24),
    new THREE.MeshBasicMaterial({
      color: '#D4AF37',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  ballIndicator.rotation.x = -Math.PI / 2;
  ballIndicator.position.y = 0.028;
  ballIndicator.visible = false;
  root.add(ballIndicator);

  const actorHost = new THREE.Group();
  root.add(actorHost);

  const standby = buildSculptedStandbyFootballer({
    jerseyMat,
    shortsMat,
    sockMat,
    skinMat,
    hairMat,
    bootMat,
    gloveMat,
    isGoalkeeper: options.isGoalkeeper,
  });
  standby.bodyPivot.scale.setScalar(scaleH);
  actorHost.add(standby.bodyPivot);

  let mixamoLoaded = false;
  let mixer: THREE.AnimationMixer | null = null;
  let activeClipName = '';
  let activeAction: THREE.AnimationAction | null = null;
  const actionsCache = new Map<string, THREE.AnimationAction>();
  let clipsMap: Map<string, THREE.AnimationClip> | null = null;
  let disposed = false;

  const skinTintColor = new THREE.Color(options.skinTone);
  const sockTintColor = new THREE.Color(options.kit.socks);

  loadMixamoFootballerAssets()
    .then((assets) => {
      if (disposed || !assets) return;

      const model = cloneSkinnedGlb(assets.templateScene);
      model.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const nextMats = mats.map((m) => {
          const name = (m.name || '').toUpperCase();
          if (name === 'TSHIRT') {
            // Vivid team kit jersey material with clean cloth PBR shading
            return mixamoJerseyMat;
          }
          if (name === 'SHORT') {
            return shortsMat;
          }
          if (m instanceof THREE.MeshStandardMaterial) {
            if (name === 'HEAD') {
              // Fix raw GLB emissiveFactor [1,1,1] so face renders with realistic lighting, not blown-out white
              m.emissiveIntensity = 0.05;
              m.roughness = 0.68;
              m.color.set('#ffffff').lerp(skinTintColor, 0.36);
            } else if (name === 'HAND') {
              if (options.isGoalkeeper) {
                return gloveMat;
              }
              m.roughness = 0.66;
              m.color.set('#ffffff').lerp(skinTintColor, 0.42);
            } else if (name === 'LEG') {
              m.roughness = 0.72;
              m.color.set('#ffffff').lerp(sockTintColor, 0.25);
            }
            m.needsUpdate = true;
          }
          return m;
        });
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
      });

      const mixamoPivot = new THREE.Group();
      model.scale.setScalar(assets.normalizedScale * scaleH);
      model.position.y = assets.groundOffsetY * scaleH;
      mixamoPivot.add(model);

      actorHost.remove(standby.bodyPivot);
      actorHost.add(mixamoPivot);

      clipsMap = assets.clipsByName;
      mixer = new THREE.AnimationMixer(model);
      mixamoLoaded = true;

      // Start immediately in idle or GK ready stance with random phase so teammates never move in lockstep
      const startClip = options.isGoalkeeper ? 'Goalkeeper_Idle_Without_Ball' : 'Breathing_Idle';
      switchMixamoClip(startClip, 1.0, true);
      if (activeAction) {
        activeAction.time = (options.shirtNumber * 0.37) % Math.max(activeAction.getClip().duration, 0.5);
      }
    })
    .catch((err) => {
      console.warn('Mixamo footballer GLB fallback active:', err);
    });

  root.addEventListener('removed', () => {
    disposed = true;
  });

  function switchMixamoClip(clipName: string, timeScale: number, immediate = false) {
    if (!mixer || !clipsMap) return;
    if (clipName === activeClipName && activeAction) {
      activeAction.setEffectiveTimeScale(timeScale);
      return;
    }

    let nextAction = actionsCache.get(clipName);
    if (!nextAction) {
      const clip = clipsMap.get(clipName) || clipsMap.get('Breathing_Idle');
      if (!clip) return;
      nextAction = mixer.clipAction(clip);
      nextAction.loop = THREE.LoopRepeat;
      actionsCache.set(clipName, nextAction);
    }

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveWeight(1);
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.play();

    if (activeAction && activeAction !== nextAction && !immediate) {
      activeAction.crossFadeTo(nextAction, 0.16, false);
    } else if (activeAction && activeAction !== nextAction) {
      activeAction.stop();
    }

    activeAction = nextAction;
    activeClipName = clipName;
  }

  let stridePhase = Math.random() * Math.PI * 2;
  const lerpRate = (dt: number) => 1 - Math.exp(-12 * dt);

  function updateFromState(state: PitchPlayerState, dt: number, elapsed: number) {
    const safeDt = Math.min(dt, 0.08);

    // Convert engine pitch coords (x: 0..105, z: 0..68) into centered Three.js world coords
    const worldX = state.x - 52.5;
    const worldZ = state.z - 34;
    root.position.set(worldX, 0, worldZ);

    // Three.js +Z is forward on both Mixamo rig and sculpted standby; align with engine facingRad
    const targetRotY = Math.atan2(Math.cos(state.facingRad), Math.sin(state.facingRad));
    root.rotation.y = targetRotY;

    ballIndicator.visible = state.hasBall;
    if (state.hasBall) {
      const pulse = 1 + Math.sin(elapsed * 6) * 0.05;
      ballIndicator.scale.set(pulse, pulse, 1);
    }

    if (state.staminaPct > 65) staminaMat.color.set('#22C58B');
    else if (state.staminaPct > 38) staminaMat.color.set('#EFA83B');
    else staminaMat.color.set('#F0523A');

    const speed = Math.hypot(state.vx, state.vz);
    const anim: PlayerAnimState = state.animState;

    if (mixamoLoaded && mixer) {
      let desiredAnim: PlayerAnimState = anim;
      if (
        desiredAnim === 'idle' &&
        speed > 0.65
      ) {
        desiredAnim = speed > 5.8 ? 'sprint' : speed > 2.4 ? 'run' : 'walk';
      }
      const clipName = pickMixamoClipName(desiredAnim, options.isGoalkeeper);
      const speedScale =
        desiredAnim === 'sprint'
          ? THREE.MathUtils.clamp(speed / 6.2, 0.95, 1.45)
          : desiredAnim === 'run' || desiredAnim === 'dribble' || desiredAnim === 'jog'
            ? THREE.MathUtils.clamp(speed / 4.4, 0.78, 1.32)
            : desiredAnim === 'walk'
              ? THREE.MathUtils.clamp(speed / 1.9, 0.75, 1.25)
              : 1.0;

      switchMixamoClip(clipName, speedScale, false);
      mixer.update(safeDt);
      return;
    }

    // Sculpted standby locomotion (only active for first ~200ms while Mixamo GLB streams in)
    stridePhase += safeDt * (speed * 2.15 + 0.6);
    const k = lerpRate(safeDt);
    const amp = anim === 'sprint' ? 0.92 : speed > 0.5 ? 0.64 : 0;
    const swing = Math.sin(stridePhase) * amp;
    standby.leftLeg.rotation.x += (swing - standby.leftLeg.rotation.x) * k;
    standby.rightLeg.rotation.x += (-swing - standby.rightLeg.rotation.x) * k;
    standby.leftArm.rotation.x += (-swing * 0.8 - standby.leftArm.rotation.x) * k;
    standby.rightArm.rotation.x += (swing * 0.8 - standby.rightArm.rotation.x) * k;
    standby.bodyPivot.position.y +=
      ((speed > 0.45 ? Math.abs(Math.cos(stridePhase)) * 0.05 : Math.sin(elapsed * 2.2) * 0.012) -
        standby.bodyPivot.position.y) *
      k;
  }

  return {
    root,
    bodyPivot: actorHost,
    staminaRing,
    staminaMat,
    ballIndicator,
    stridePhase,
    isMixamoLoaded: () => mixamoLoaded,
    updateFromState,
  };
}
