import * as THREE from 'three';
import { PitchPlayerState, PlayerAnimState, TeamKitColors } from '../../../engine/match/matchTypes';
import { createContactShadowTexture } from '../proceduralTextures';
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
  getActiveClipName: () => string;
  hasFailed: () => boolean;
  updateFromState: (state: PitchPlayerState, dt: number, elapsed: number) => void;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
function getShadowTexture(): THREE.CanvasTexture {
  if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
  return sharedShadowTex;
}

/**
 * Generates a subtle woven athletic fabric pattern canvas texture for the Mixamo TSHIRT material,
 * giving each team distinct dynamic kit colours (stripes, hoops, sash, or solid) with realistic
 * athletic fabric depth while respecting the Mixamo footballer UV layout.
 */
function createMixamoKitFabricTexture(kit: TeamKitColors, isGoalkeeper: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const primary = isGoalkeeper ? kit.gkPrimary : kit.primary;
  const secondary = isGoalkeeper ? '#0E1D33' : kit.secondary;
  const accent = kit.accent;

  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 256, 256);

  if (!isGoalkeeper && kit.pattern === 'stripes') {
    ctx.fillStyle = secondary;
    for (let x = 0; x < 256; x += 32) {
      ctx.fillRect(x, 0, 14, 256);
    }
  } else if (!isGoalkeeper && kit.pattern === 'hoops') {
    ctx.fillStyle = secondary;
    for (let y = 0; y < 256; y += 32) {
      ctx.fillRect(0, y, 256, 14);
    }
  } else if (!isGoalkeeper && kit.pattern === 'sash') {
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = secondary;
    ctx.fillRect(-190, -24, 380, 48);
    ctx.fillStyle = accent;
    ctx.fillRect(-190, -28, 380, 4);
    ctx.fillRect(-190, 24, 380, 4);
    ctx.restore();
  } else {
    // Subtle athletic collar/seam accent weave
    ctx.fillStyle = secondary;
    ctx.globalAlpha = 0.2;
    for (let y = 0; y < 256; y += 8) {
      ctx.fillRect(0, y, 256, 2);
    }
    ctx.globalAlpha = 1;
  }

  // Fine breathable sports-mesh micro-grain
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < 256; y += 4) {
    for (let x = (y % 8 === 0 ? 0 : 2); x < 256; x += 4) {
      ctx.fillRect(x, y, 1, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Real 65-Bone Mixamo Footballer Rig (Stage A Bundled Runtime GLB).
 * Strictly loads `public/models/footballer/gtex_home_kit_mixamo.glb` + all 65 genuine Adobe Mixamo
 * clips from `public/models/footballer/gtex_mixamo_clips.glb` (4 Unity-retargeted clips excluded).
 * Zero procedural humanoid stand-ins: displays only a minimal subtle ground loading ring while the
 * GLB streams in, then mounts the real skinned Mixamo footballer automatically.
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
  // Subtle natural athletic build variation (GK & defenders slightly broader, wingers leaner)
  const buildSeed = ((options.shirtNumber * 17 + 7) % 11) / 10; // 0..1
  const scaleW = options.isGoalkeeper
    ? 1.04
    : THREE.MathUtils.clamp(0.95 + buildSeed * 0.11, 0.94, 1.07);

  const shortsColor = options.isGoalkeeper ? '#111827' : options.kit.shorts;
  const jerseyTex = createMixamoKitFabricTexture(options.kit, options.isGoalkeeper);

  const mixamoJerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    color: 0xffffff,
    roughness: 0.68,
    metalness: 0.04,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: shortsColor,
    roughness: 0.76,
    metalness: 0.03,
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

  // Minimal non-humanoid loading indicator ring (removed immediately when Mixamo GLB mounts)
  const loadingRingMat = new THREE.MeshBasicMaterial({
    color: options.isGoalkeeper ? options.kit.gkPrimary : options.kit.primary,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const loadingRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.34, 20), loadingRingMat);
  loadingRing.rotation.x = -Math.PI / 2;
  loadingRing.position.y = 0.04;
  actorHost.add(loadingRing);

  let mixamoLoaded = false;
  let loadFailed = false;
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
            return mixamoJerseyMat;
          }
          if (name === 'SHORT') {
            return shortsMat;
          }
          if (m instanceof THREE.MeshStandardMaterial) {
            if (name === 'HEAD') {
              // Fix raw GLB emissiveFactor [1,1,1] so 2048px face texture shades naturally without white blowout
              m.emissive.setHex(0x000000);
              m.emissiveIntensity = 0;
              m.roughness = 0.66;
              m.metalness = 0.02;
              m.color.set('#ffffff').lerp(skinTintColor, 0.48);
            } else if (name === 'HAND') {
              if (options.isGoalkeeper) {
                return gloveMat;
              }
              m.emissive.setHex(0x000000);
              m.emissiveIntensity = 0;
              m.roughness = 0.64;
              m.color.set('#ffffff').lerp(skinTintColor, 0.52);
            } else if (name === 'LEG') {
              m.emissive.setHex(0x000000);
              m.emissiveIntensity = 0;
              m.roughness = 0.72;
              m.color.set('#ffffff').lerp(sockTintColor, 0.34);
            }
            m.needsUpdate = true;
          }
          return m;
        });
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
      });

      const mixamoPivot = new THREE.Group();
      model.scale.set(
        assets.normalizedScale * scaleH * scaleW,
        assets.normalizedScale * scaleH,
        assets.normalizedScale * scaleH * scaleW,
      );
      model.position.y = assets.groundOffsetY * scaleH;
      mixamoPivot.add(model);

      // Remove loading indicator and mount genuine Mixamo SkinnedMesh
      actorHost.remove(loadingRing);
      loadingRing.geometry.dispose();
      loadingRingMat.dispose();
      actorHost.add(mixamoPivot);

      clipsMap = assets.clipsByName;
      mixer = new THREE.AnimationMixer(model);
      mixamoLoaded = true;

      // Start immediately in idle or GK stance with deterministic phase offset so teammates never move in lockstep
      const startClip = options.isGoalkeeper ? 'Goalkeeper_Idle_Without_Ball' : 'Breathing_Idle';
      switchMixamoClip(startClip, 1.0, true);
      if (activeAction) {
        activeAction.time =
          (options.shirtNumber * 0.37) % Math.max(activeAction.getClip().duration, 0.5);
        mixer.update(0.016);
      }
    })
    .catch((err) => {
      loadFailed = true;
      loadingRingMat.color.set('#F0523A');
      console.error('CRITICAL: Required Mixamo footballer GLB failed to load:', err);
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

  const stridePhase = (options.shirtNumber * 0.91) % (Math.PI * 2);

  function updateFromState(state: PitchPlayerState, dt: number, elapsed: number) {
    const safeDt = Math.min(dt, 0.08);

    // Convert engine pitch coords (x: 0..105, z: 0..68) into centered Three.js world coords
    const worldX = state.x - 52.5;
    const worldZ = state.z - 34;
    root.position.set(worldX, 0, worldZ);

    // Three.js +Z is forward on the Mixamo rig; align with engine facingRad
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

    if (mixamoLoaded && mixer) {
      const speed = Math.hypot(state.vx, state.vz);
      let desiredAnim: PlayerAnimState = state.animState;
      if (desiredAnim === 'idle' && speed > 0.65) {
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

    // Minimal loading indicator pulse while Mixamo GLB streams over HTTP
    if (!loadFailed && loadingRing.parent === actorHost) {
      const s = 0.85 + Math.sin(elapsed * 5.2 + stridePhase) * 0.15;
      loadingRing.scale.set(s, s, 1);
    }
  }

  return {
    root,
    bodyPivot: actorHost,
    staminaRing,
    staminaMat,
    ballIndicator,
    stridePhase,
    isMixamoLoaded: () => mixamoLoaded,
    getActiveClipName: () => activeClipName,
    hasFailed: () => loadFailed,
    updateFromState,
  };
}
