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
  setShirtNumber: (shirtNumber: number) => void;
  updateFromState: (state: PitchPlayerState, dt: number, elapsed: number) => void;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
function getShadowTexture(): THREE.CanvasTexture {
  if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
  return sharedShadowTex;
}

function isLightHex(hex: string): boolean {
  const c = new THREE.Color(hex);
  const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  return lum > 0.6;
}

function createBackNumberTexture(
  shirtNumber: number,
  kit: TeamKitColors,
  isGoalkeeper: boolean,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  if (shirtNumber > 0) {
    const jerseyColor = isGoalkeeper ? kit.gkPrimary : kit.primary;
    const fillHex = isLightHex(jerseyColor) ? '#0B1628' : '#F8FAFC';
    const strokeHex = isLightHex(jerseyColor) ? 'rgba(248,250,252,0.85)' : 'rgba(8,17,30,0.85)';

    const numText = String(shirtNumber);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = numText.length >= 2 ? '800 176px "Barlow Condensed", "Arial Narrow", sans-serif' : '800 198px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 14;
    ctx.strokeStyle = strokeHex;
    ctx.strokeText(numText, 128, 134);
    ctx.fillStyle = fillHex;
    ctx.fillText(numText, 128, 134);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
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
 * Renders crisp shirt numbers directly on the back of the jersey via the `mixamorig:Spine2` bone.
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

  // Back-of-shirt number badge material (attached to mixamorig:Spine2 when GLB loads)
  let currentShirtNumber = options.shirtNumber;
  let backNumberTex = createBackNumberTexture(currentShirtNumber, options.kit, options.isGoalkeeper);
  const backNumberMat = new THREE.MeshBasicMaterial({
    map: backNumberTex,
    transparent: true,
    alphaTest: 0.15,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.FrontSide,
  });
  const backNumberGeo = new THREE.PlaneGeometry(0.24, 0.24);
  const backNumberMesh = new THREE.Mesh(backNumberGeo, backNumberMat);
  backNumberMesh.visible = currentShirtNumber > 0;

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
    opacity: 0.42,
    depthWrite: false,
  });
  const staminaRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.56, 24), staminaMat);
  staminaRing.rotation.x = -Math.PI / 2;
  staminaRing.position.y = 0.024;
  root.add(staminaRing);

  // Active ball-carrier gold ring on pitch
  const ballIndicator = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.76, 24),
    new THREE.MeshBasicMaterial({
      color: '#D4AF37',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    }),
  );
  ballIndicator.rotation.x = -Math.PI / 2;
  ballIndicator.position.y = 0.028;
  ballIndicator.visible = false;
  root.add(ballIndicator);

  const actorHost = new THREE.Group();
  root.add(actorHost);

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
  let hasInitializedRotation = false;

  const skinTintColor = new THREE.Color(options.skinTone);
  const sockTintColor = new THREE.Color(options.kit.socks);

  function setShirtNumber(num: number): void {
    if (num === currentShirtNumber) return;
    currentShirtNumber = num;
    const oldTex = backNumberTex;
    backNumberTex = createBackNumberTexture(currentShirtNumber, options.kit, options.isGoalkeeper);
    backNumberMat.map = backNumberTex;
    backNumberMat.needsUpdate = true;
    backNumberMesh.visible = currentShirtNumber > 0;
    oldTex.dispose();
  }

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
      const totalScaleY = assets.normalizedScale * scaleH;
      const totalScaleXZ = totalScaleY * scaleW;
      model.scale.set(totalScaleXZ, totalScaleY, totalScaleXZ);
      model.position.y = assets.groundOffsetY * scaleH;
      mixamoPivot.add(model);

      // Attach shirt number flush onto the BACK of the jersey via mixamorig:Spine2 bone
      const spine2 =
        model.getObjectByName('mixamorig:Spine2') ||
        model.getObjectByName('mixamorigSpine2') ||
        model.getObjectByName('mixamorig:Spine1') ||
        model.getObjectByName('mixamorigSpine1');
      if (spine2) {
        const invScale = 1 / Math.max(totalScaleY, 0.01);
        backNumberMesh.scale.setScalar(invScale);
        // Spine2 local +Z is chest front, -Z is upper back; face outward (-Z) upright (+Y)
        backNumberMesh.position.set(0, 0.04 * invScale, -0.145 * invScale);
        backNumberMesh.rotation.set(0, Math.PI, 0);
        spine2.add(backNumberMesh);
      }

      actorHost.remove(loadingRing);
      loadingRing.geometry.dispose();
      loadingRingMat.dispose();
      actorHost.add(mixamoPivot);

      clipsMap = assets.clipsByName;
      mixer = new THREE.AnimationMixer(model);
      mixamoLoaded = true;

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

  let activeAnimState: PlayerAnimState = options.isGoalkeeper ? 'gk_ready' : 'idle';
  let hasInitializedPos = false;

  const ONE_SHOT_CLIPS = new Set<string>([
    'Male_Soccer_Penalty_Kick',
    'Soccer_Chip_Shot_While_Jogging',
    'Jogging_And_Kicking_A_Soccerball_Forward',
    'Goalkeeper_Drop_Kicking_Ball',
    'Soccer_Slide_Tackle',
    'Running_Fall_Over_A_Soccer_Slide_Tackle',
    'Soccer_Sideline_Throw_In',
    'Soccer_Header_In_Place',
    'Goalkeeper_Left_Diving_Save',
    'Goalkeeper_Right_Diving_Save',
    'Goalkeeper_Jump_And_Miss',
    'Goalkeeper_Catching_Ball_Medium_Height',
    'Receiving_A_Soccerball_And_Playing_With_It',
  ]);

  const LOCKED_FACING_ANIMS = new Set<PlayerAnimState>([
    'shoot',
    'chip_shot',
    'pass',
    'tackle',
    'fall',
    'hurt',
    'injured',
    'gk_dive_left',
    'gk_dive_right',
    'gk_miss',
    'gk_catch',
  ]);

  function switchMixamoClip(
    clipName: string,
    timeScale: number,
    immediate = false,
    forceReplay = false,
  ) {
    if (!mixer || !clipsMap) return;
    if (clipName === activeClipName && activeAction && !forceReplay) {
      activeAction.setEffectiveTimeScale(timeScale);
      return;
    }

    let nextAction = actionsCache.get(clipName);
    if (!nextAction) {
      const clip = clipsMap.get(clipName) || clipsMap.get('Breathing_Idle');
      if (!clip) return;
      nextAction = mixer.clipAction(clip);
      const isOneShot = ONE_SHOT_CLIPS.has(clipName);
      nextAction.loop = isOneShot ? THREE.LoopOnce : THREE.LoopRepeat;
      nextAction.clampWhenFinished = isOneShot;
      actionsCache.set(clipName, nextAction);
    }

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveWeight(1);
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.play();

    if (activeAction && activeAction !== nextAction && !immediate) {
      const fadeDur = ONE_SHOT_CLIPS.has(clipName) ? 0.1 : 0.16;
      activeAction.crossFadeTo(nextAction, fadeDur, false);
    } else if (activeAction && activeAction !== nextAction) {
      activeAction.stop();
    }

    activeAction = nextAction;
    activeClipName = clipName;
  }

  const stridePhase = (options.shirtNumber * 0.91) % (Math.PI * 2);

  function updateFromState(state: PitchPlayerState, dt: number, elapsed: number) {
    const safeDt = Math.min(dt, 0.08);

    // Hide players who have exited the pitch after a red card
    if (state.sentOff && (state.z < 0.2 || state.z > 67.8)) {
      root.visible = false;
      return;
    }
    root.visible = true;

    if (state.shirtNumber !== currentShirtNumber) {
      setShirtNumber(state.shirtNumber);
    }

    // Smooth positional interpolation for open-play movement (snap on kickoff reset / substitution > 3.5m)
    const worldX = state.x - 52.5;
    const worldZ = state.z - 34;
    if (!hasInitializedPos) {
      root.position.set(worldX, 0, worldZ);
      hasInitializedPos = true;
    } else {
      const jumpDist = Math.hypot(worldX - root.position.x, worldZ - root.position.z);
      if (jumpDist > 3.5) {
        root.position.set(worldX, 0, worldZ);
      } else {
        const posAlpha = 1 - Math.exp(-16 * safeDt);
        root.position.x += (worldX - root.position.x) * posAlpha;
        root.position.z += (worldZ - root.position.z) * posAlpha;
        root.position.y = 0;
      }
    }

    // Smooth angular damping; lock/heavily damp facing during dives, shots, tackles, and falls
    const targetRotY = Math.atan2(Math.cos(state.facingRad), Math.sin(state.facingRad));
    if (!hasInitializedRotation) {
      root.rotation.y = targetRotY;
      hasInitializedRotation = true;
    } else {
      const turnRate = LOCKED_FACING_ANIMS.has(state.animState) ? 2.2 : 9.5;
      const rotAlpha = 1 - Math.exp(-turnRate * safeDt);
      root.rotation.y = lerpAngle(root.rotation.y, targetRotY, rotAlpha);
    }

    ballIndicator.visible = state.hasBall && !state.sentOff;
    if (ballIndicator.visible) {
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
      const clipName = pickMixamoClipName(desiredAnim, options.isGoalkeeper, speed);
      const isOneShot = ONE_SHOT_CLIPS.has(clipName);
      const animJustEntered = desiredAnim !== activeAnimState;
      activeAnimState = desiredAnim;

      const speedScale =
        desiredAnim === 'sprint'
          ? THREE.MathUtils.clamp(speed / 6.8, 0.92, 1.48)
          : desiredAnim === 'run' || desiredAnim === 'dribble' || desiredAnim === 'jog' || desiredAnim === 'jog_back'
            ? THREE.MathUtils.clamp(speed / 4.2, 0.72, 1.38)
            : desiredAnim === 'walk'
              ? THREE.MathUtils.clamp(speed / 1.55, 0.7, 1.25)
              : 1.0;

      switchMixamoClip(clipName, speedScale, false, isOneShot && animJustEntered);
      mixer.update(safeDt);
      return;
    }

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
    setShirtNumber,
    updateFromState,
  };
}
