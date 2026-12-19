/**
 * Shared stadium, campus, and ceremony assembly for GTEX presentation scenes.
 * Each scene kind supplies its own models, camera, and lighting. Callers do not share one shot.
 */

import * as THREE from "three";
import { AssetStreamingCache } from "./broadcast/AssetStreamingCache";
import { fitAndGround, retargetMixamoClip } from "./broadcast/MixamoKitFootballer";
import { StadiumEnvironmentLighting } from "./broadcast/StadiumEnvironmentLighting";
import type { GtexSceneController, GtexWebGLContext } from "./GtexWebGLHost";

/** CC0 Innerscene bowl, real-world metres. The live match keeps its own broadcast stadium. */
export const STADIUM_GLB = "/models/presentation/cc0_football_stadium.glb";
/** CC0 3DAssets club ground: marked pitch, stands, and training pieces at human scale. */
export const CLUB_GROUND_GLB = "/models/presentation/cc0_club_ground.glb";
/** Football Simulator training ground. The FBX is in centimeters. */
export const TRAINING_FIELD_FBX = "/models/presentation/training-field/ExtrudedField.fbx";
const TRAINING_FIELD_COLOR = "/models/presentation/training-field/ExtrudedField_Color.png";
const TRAINING_FIELD_NORMAL = "/models/presentation/training-field/ExtrudedField_Normal.png";
const TRAINING_FIELD_GRASS = "/models/presentation/training-field/pitch_grass.jpg";
export const TRAINING_CORNER_GLB = "/models/presentation/cc0_training_corner.glb";
export const CLUB_HQ_GLB = "/models/campus/club_hq.glb";
export const ACADEMY_GLB = "/models/campus/elite_academy_complex.glb";
export const YOUTH_PITCH_GLB = "/models/campus/academy_youth_pitch.glb";
export const TRAINING_PITCH_GLB = "/models/campus/training_pitch.glb";
export const TROPHY_GLB = "/models/presentation/cc0_championship_trophy.glb";
export const CEREMONY_STAGE_GLB = "/models/presentation/cc0_ceremony_stage.glb";
export const KIT_GLB = "/models/footballer/gtex_gt_mixamo_kit.glb";
export const KIT_CLIPS_GLB = "/models/footballer/gtex_mixamo_clips.glb";
export const FOOTBALL_PBR_GLB = "/models/match/football_pbr.glb";

/** Full stadium unveiling keepy-uppy + victory salute sequence using all 11 freestyle Mixamo clips. */
export const SIGNING_FREESTYLE_CLIPS: readonly string[] = [
  "Kicking_Up_A_Soccer_Ball",
  "Juggling_Right_Kick_Of_A_Soccer_Ball",
  "Juggling_Left_Kick_Of_A_Soccer_Ball",
  "Juggling_Right_Knee_Of_A_Soccer_Ball",
  "Juggling_Left_Knee_Of_A_Soccer_Ball",
  "Juggling_Right_Foot_Stall_Of_A_Soccer_Ball",
  "Juggling_Left_Foot_Stall_Of_A_Soccer_Ball",
  "Juggling_Right_Knee_Stall_Of_A_Soccer_Ball",
  "Juggling_Left_Knee_Stall_Of_A_Soccer_Ball",
  "Juggling_Header_Of_A_Soccer_Ball",
  "Juggling_Header_Of_A_Soccer_Ball_2",
  "Mixamo_Victory_Celebration",
] as const;

export type PresentationKind =
  | "takeover"
  | "campus"
  | "walkout"
  | "academy"
  | "ceremony"
  | "gala"
  | "sponsorship";

export interface PresentationIdentity {
  clubName: string;
  primaryColor?: string;
  secondaryColor?: string;
  crestUrl?: string;
  subjectLabel?: string;
  sponsorName?: string;
  shot?: string;
}

interface CameraKey {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
}

export function paintIdentityBoard(options: {
  clubName: string;
  headline?: string;
  primary?: string;
  secondary?: string;
  width?: number;
  height?: number;
}): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const width = options.width || 1024;
  const height = options.height || 256;
  canvas.width = width;
  canvas.height = height;
  canvas.setAttribute("data-club-name", options.clubName || "GTEX");
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "")) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;
  g.fillStyle = "#0c3f36";
  g.fillRect(0, 0, width, height);
  g.fillStyle = options.primary || "#0f766e";
  g.fillRect(0, 0, 18, height);
  g.fillStyle = options.secondary || "#d4a24c";
  g.fillRect(18, 0, 8, height);
  g.fillRect(0, height - 10, width, 10);
  g.fillStyle = "#f8fafc";
  g.font = "700 68px sans-serif";
  const title = (options.clubName || "GTEX").slice(0, 28);
  g.fillText(title, 48, 118);
  g.font = "500 28px sans-serif";
  g.fillStyle = options.secondary || "#d4a24c";
  g.fillText(options.headline || "THE CLUB IS YOURS", 48, 176);
  return canvas;
}

export function drawCrestOnBoard(
  canvas: HTMLCanvasElement,
  crestUrl: string | undefined,
  texture?: THREE.CanvasTexture
): void {
  if (!crestUrl || typeof Image === "undefined") return;
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.onload = () => {
    const g = canvas.getContext("2d");
    if (!g) return;
    g.drawImage(image, canvas.width - 188, 48, 140, 160);
    if (texture) texture.needsUpdate = true;
  };
  image.src = crestUrl;
}

export function frameObject(object: THREE.Object3D, targetSize: number): void {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  object.scale.multiplyScalar(targetSize / maxDim);
  object.updateMatrixWorld(true);
  const fitted = new THREE.Box3().setFromObject(object);
  const center = fitted.getCenter(new THREE.Vector3());
  object.position.x -= center.x;
  object.position.z -= center.z;
  object.position.y -= fitted.min.y;
}

export async function loadTrainingField(maxSpan?: number): Promise<THREE.Group> {
  const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
  const object = await new FBXLoader().loadAsync(TRAINING_FIELD_FBX);
  const group = new THREE.Group();
  group.add(object);
  object.scale.setScalar(0.01);
  const color = new THREE.TextureLoader().load(TRAINING_FIELD_COLOR);
  const normal = new THREE.TextureLoader().load(TRAINING_FIELD_NORMAL);
  color.colorSpace = THREE.SRGBColorSpace;
  color.flipY = false;
  normal.flipY = false;
  color.anisotropy = 8;
  normal.anisotropy = 8;
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    if (geometry.getAttribute("uv") && geometry.index) {
      try {
        geometry.computeTangents();
      } catch {
        // A missing tangent set still shows the color map.
      }
    }
    mesh.material = new THREE.MeshStandardMaterial({
      map: color,
      normalMap: normal,
      roughness: 0.88,
      metalness: 0.02,
    });
  });
  group.updateMatrixWorld(true);
  const surfaceY = densestSurfaceY(group);
  const fitted = new THREE.Box3().setFromObject(group);
  const center = fitted.getCenter(new THREE.Vector3());
  group.position.x -= center.x;
  group.position.z -= center.z;
  group.position.y -= surfaceY;
  addTrainingPitch(group);
  if (maxSpan) frameObject(group, maxSpan);
  return group;
}

function addTrainingPitch(group: THREE.Group): void {
  const length = 100;
  const width = 64;
  const grass = new THREE.TextureLoader().load(TRAINING_FIELD_GRASS);
  grass.colorSpace = THREE.SRGBColorSpace;
  grass.wrapS = THREE.RepeatWrapping;
  grass.wrapT = THREE.RepeatWrapping;
  grass.repeat.set(width / 6, length / 6);
  grass.anisotropy = 8;
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(width, length),
    new THREE.MeshStandardMaterial({ map: grass, roughness: 0.94, metalness: 0, side: THREE.DoubleSide })
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0.05;
  pitch.receiveShadow = true;
  group.add(pitch);

  const paint = new THREE.MeshBasicMaterial({ color: 0xf4f7f2 });
  const mark = (spanX: number, spanZ: number, x: number, z: number) => {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(spanX, spanZ), paint);
    line.rotation.x = -Math.PI / 2;
    line.position.set(x, 0.04, z);
    group.add(line);
  };
  const halfW = width / 2 - 3.5;
  const halfL = length / 2 - 3.5;
  mark(halfW * 2, 0.14, 0, -halfL);
  mark(halfW * 2, 0.14, 0, halfL);
  mark(0.14, halfL * 2, -halfW, 0);
  mark(0.14, halfL * 2, halfW, 0);
  mark(0.14, halfL * 2, 0, 0);
  const circle = new THREE.Mesh(new THREE.RingGeometry(9.15, 9.32, 64), paint);
  circle.rotation.x = -Math.PI / 2;
  circle.position.y = 0.04;
  group.add(circle);
  const boxW = 40.3;
  const boxD = 16.5;
  for (const end of [-1, 1]) {
    const goal = end * halfL;
    mark(boxW, 0.14, 0, goal - end * boxD);
    mark(0.14, boxD, -boxW / 2, goal - end * boxD / 2);
    mark(0.14, boxD, boxW / 2, goal - end * boxD / 2);
  }
}

function densestSurfaceY(root: THREE.Object3D): number {
  const buckets = new Map<number, number>();
  const point = new THREE.Vector3();
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.getAttribute("position");
    if (!positions) return;
    for (let index = 0; index < positions.count; index += 1) {
      point.fromBufferAttribute(positions, index).applyMatrix4(mesh.matrixWorld);
      const band = Math.round(point.y * 20) / 20;
      buckets.set(band, (buckets.get(band) || 0) + 1);
    }
  });
  let surface = 0;
  let count = 0;
  buckets.forEach((bandCount, band) => {
    if (bandCount > count) {
      count = bandCount;
      surface = band;
    }
  });
  return surface;
}

export async function loadFramedModel(
  url: string,
  renderer: THREE.WebGLRenderer,
  targetSize: number
): Promise<THREE.Group> {
  const gltf = await AssetStreamingCache.getInstance().loadGltf(url, renderer);
  const source = gltf?.scene;
  if (!source) throw new Error(`Empty glTF at ${url}`);
  const group = new THREE.Group();
  group.add(source);
  frameObject(group, targetSize);
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = false;
      mesh.receiveShadow = true;
    }
  });
  return group;
}

/**
 * Loads only the inflated match ball from `football_pbr.glb` (filtering out the
 * companion `football_deflated` variant) centered at origin with FIFA 0.22m diameter.
 */
export async function loadInflatedFootball(
  renderer: THREE.WebGLRenderer,
  diameter = 0.22
): Promise<THREE.Group> {
  const gltf = await AssetStreamingCache.getInstance().loadGltf(FOOTBALL_PBR_GLB, renderer);
  if (!gltf?.scene) throw new Error("Empty football glTF");
  const cloned = gltf.scene.clone(true) as THREE.Object3D;
  const inflated = cloned.getObjectByName("football_inflated") || cloned.getObjectByName("Football_01_inflated");
  const target = inflated ? inflated.clone(true) : cloned;
  if (!inflated) {
    target.traverse((o) => {
      if (o.name && /deflated/i.test(o.name)) o.visible = false;
    });
  }
  target.position.set(0, 0, 0);
  const group = new THREE.Group();
  group.add(target);
  frameObject(group, diameter);
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  return group;
}

export interface PresentationFigureResult {
  object: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  activeClipName?: () => string;
  updateChoreography?: (elapsedSec: number, ballObj?: THREE.Object3D | null) => void;
}

export async function loadPresentationFigure(
  renderer: THREE.WebGLRenderer,
  options?: { mode?: "idle" | "signing_freestyle" }
): Promise<PresentationFigureResult> {
  const cache = AssetStreamingCache.getInstance();
  const kit = await cache.loadGltf(KIT_GLB, renderer);
  let clips: { animations?: THREE.AnimationClip[] } = { animations: kit.animations };
  try {
    const clipFile = await cache.loadGltf(KIT_CLIPS_GLB, renderer);
    if (clipFile.animations?.length) clips = clipFile;
  } catch {
    // The kit file's own clips are enough for an idle presentation.
  }
  const { clone } = await import("three/examples/jsm/utils/SkeletonUtils.js");
  const rigged = clone(kit.scene) as THREE.Object3D;
  const boneNames: string[] = [];
  const boneLookup = new Map<string, THREE.Object3D>();
  rigged.traverse((child) => {
    if (child.name) {
      boneNames.push(child.name);
      boneLookup.set(child.name.replace(/[^a-z0-9]/gi, "").toLowerCase(), child);
    }
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
    const skinned = child as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) {
      skinned.frustumCulled = false;
    }
  });
  fitAndGround(rigged, 1.86);
  const object = new THREE.Group();
  object.name = "PresentationFigureRoot";
  object.add(rigged);
  const mixer = new THREE.AnimationMixer(rigged);
  const allAnims = clips.animations || [];

  if (options?.mode === "signing_freestyle" && allAnims.length > 0) {
    const byName = new Map(allAnims.map((c) => [c.name, c]));
    const sequence = SIGNING_FREESTYLE_CLIPS.map((name) => byName.get(name)).filter(
      (c): c is THREE.AnimationClip => Boolean(c)
    );
    if (sequence.length > 0) {
      const actions = sequence.map((clip) => {
        const retargeted = retargetMixamoClip(clip, boneNames);
        const tracks = retargeted.tracks.filter(
          (t) => !t.name.endsWith(".scale") && !t.name.endsWith(".position")
        );
        const action = mixer.clipAction(
          new THREE.AnimationClip(retargeted.name, retargeted.duration, tracks)
        );
        action.loop = THREE.LoopRepeat;
        return { name: clip.name, action, duration: Math.max(1.2, Math.min(3.0, clip.duration || 2.0)) };
      });

      const findRigBone = (suffix: string) => {
        const needle = suffix.toLowerCase();
        for (const [k, b] of boneLookup.entries()) {
          if (k.endsWith(needle)) return b;
        }
        return null;
      };
      const leftFoot = findRigBone("leftfoot");
      const rightFoot = findRigBone("rightfoot");
      const leftKnee = findRigBone("leftleg");
      const rightKnee = findRigBone("rightleg");
      const headBone = findRigBone("head");
      const scratch = new THREE.Vector3();

      let currentIdx = 0;
      actions[0].action.reset().play();
      const segmentSpanSec = 2.4;

      return {
        object,
        mixer,
        activeClipName: () => actions[currentIdx]?.name || "Breathing_Idle",
        updateChoreography: (elapsedSec: number, ballObj?: THREE.Object3D | null) => {
          const nextIdx = Math.floor(Math.max(0, elapsedSec) / segmentSpanSec) % actions.length;
          if (nextIdx !== currentIdx) {
            const prev = actions[currentIdx].action;
            const next = actions[nextIdx].action;
            next.reset().fadeIn(0.24).play();
            prev.fadeOut(0.24);
            currentIdx = nextIdx;
          }
          if (!ballObj) return;
          const activeName = actions[currentIdx].name;
          const localPhase = ((elapsedSec % segmentSpanSec) / segmentSpanSec);
          const bounceArc = Math.abs(Math.sin(localPhase * Math.PI * 3));
          object.updateMatrixWorld(true);

          if (activeName === "Mixamo_Victory_Celebration") {
            ballObj.position.set(object.position.x + 0.55, 0.11, object.position.z + 0.42);
            return;
          }
          let anchor: THREE.Object3D | null = rightFoot || leftFoot;
          let liftBase = 0.14;
          let bounceAmp = 0.36;
          if (activeName.includes("Header")) {
            anchor = headBone;
            liftBase = 0.24;
            bounceAmp = 0.42;
          } else if (activeName.includes("Left_Knee")) {
            anchor = leftKnee;
            liftBase = 0.18;
            bounceAmp = activeName.includes("Stall") ? 0.04 : 0.28;
          } else if (activeName.includes("Right_Knee")) {
            anchor = rightKnee;
            liftBase = 0.18;
            bounceAmp = activeName.includes("Stall") ? 0.04 : 0.28;
          } else if (activeName.includes("Left_Foot") || activeName.includes("Left_Kick")) {
            anchor = leftFoot;
            liftBase = 0.14;
            bounceAmp = activeName.includes("Stall") ? 0.03 : 0.38;
          } else if (activeName.includes("Right_Foot") || activeName.includes("Right_Kick")) {
            anchor = rightFoot;
            liftBase = 0.14;
            bounceAmp = activeName.includes("Stall") ? 0.03 : 0.38;
          }
          if (anchor) {
            anchor.getWorldPosition(scratch);
            ballObj.position.set(
              scratch.x,
              Math.max(0.11, scratch.y + liftBase + bounceArc * bounceAmp),
              scratch.z + 0.16
            );
            ballObj.rotation.x += 0.06;
            ballObj.rotation.z += 0.04;
          }
        },
      };
    }
  }

  const clip = allAnims[0];
  if (clip) {
    const retargeted = retargetMixamoClip(clip, boneNames);
    const tracks = retargeted.tracks.filter(
      (t) => !t.name.endsWith(".scale") && !t.name.endsWith(".position")
    );
    mixer.clipAction(tracks.length > 0 ? new THREE.AnimationClip(retargeted.name, retargeted.duration, tracks) : clip).play();
  }
  return { object, mixer, activeClipName: () => clip?.name || "Breathing_Idle" };
}

function sampleCamera(keys: CameraKey[], elapsed: number, camera: THREE.PerspectiveCamera): void {
  const duration = keys[keys.length - 1].t;
  const time = elapsed % duration;
  let index = 0;
  while (index < keys.length - 1 && keys[index + 1].t < time) index += 1;
  const from = keys[index];
  const to = keys[Math.min(index + 1, keys.length - 1)];
  const span = Math.max(0.001, to.t - from.t);
  const linear = THREE.MathUtils.clamp((time - from.t) / span, 0, 1);
  const eased = linear * linear * (3 - 2 * linear);
  camera.position.set(
    THREE.MathUtils.lerp(from.position[0], to.position[0], eased),
    THREE.MathUtils.lerp(from.position[1], to.position[1], eased),
    THREE.MathUtils.lerp(from.position[2], to.position[2], eased)
  );
  camera.lookAt(
    THREE.MathUtils.lerp(from.target[0], to.target[0], eased),
    THREE.MathUtils.lerp(from.target[1], to.target[1], eased),
    THREE.MathUtils.lerp(from.target[2], to.target[2], eased)
  );
}

function fitSunShadow(light: THREE.DirectionalLight, span: number): void {
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.0006;
  light.shadow.normalBias = 0.035;
  const cam = light.shadow.camera as THREE.OrthographicCamera;
  cam.left = -span;
  cam.right = span;
  cam.top = span;
  cam.bottom = -span;
  cam.near = 0.5;
  cam.far = span * 4;
  cam.updateProjectionMatrix();
}

function addDayRig(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight(0xd7e8ff, 0x3c6a42, 0.42));
  const sun = new THREE.DirectionalLight(0xfff3df, 2.6);
  sun.position.set(16, 26, 10);
  fitSunShadow(sun, 22);
  scene.add(sun);
}

function addNightRig(scene: THREE.Scene, qualityShadows: boolean, emerald: number, gold: number): void {
  scene.add(new THREE.HemisphereLight(0xb7c7d6, 0x10241c, 0.55));
  const key = new THREE.DirectionalLight(0xfff4e5, 1.35);
  key.position.set(40, 70, 24);
  key.castShadow = qualityShadows;
  if (qualityShadows) key.shadow.mapSize.set(1024, 1024);
  scene.add(key);
  const wash = new THREE.PointLight(emerald, 8, 80);
  wash.position.set(-18, 14, 16);
  scene.add(wash);
  const warm = new THREE.PointLight(gold, 6, 70);
  warm.position.set(22, 12, 10);
  scene.add(warm);
}

function boardMesh(canvas: HTMLCanvasElement, width: number, height: number): THREE.Mesh {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({
      map: texture,
      emissive: new THREE.Color("#ffffff"),
      emissiveMap: texture,
      emissiveIntensity: 1,
      roughness: 0.4,
      metalness: 0.15,
    })
  );
  return mesh;
}

function humanScaleFog(kind: PresentationKind): number {
  if (kind === "academy" || kind === "walkout") return 0.003;
  if (kind === "gala" || kind === "ceremony" || kind === "sponsorship") return 0.012;
  return 0.0016;
}

function keysFor(kind: PresentationKind, shot?: string): CameraKey[] {
  if (kind === "campus") {
    return [
      { t: 0, position: [90, 42, 70], target: [0, 8, 0] },
      { t: 7, position: [20, 18, 78], target: [10, 6, 0] },
      { t: 14, position: [-36, 16, 48], target: [0, 8, 0] },
      { t: 20, position: [90, 42, 70], target: [0, 8, 0] },
    ];
  }
  if (kind === "walkout") {
    return [
      { t: 0, position: [0, 2.2, 16], target: [0, 1.6, 0] },
      { t: 6, position: [6, 3.4, 12], target: [0, 1.7, 2] },
      { t: 12, position: [0, 2.2, 16], target: [0, 1.6, 0] },
    ];
  }
  if (kind === "academy") {
    if (shot === "emergence") {
      return [
        { t: 0, position: [0.85, 1.38, 6.35], target: [0, 1.15, 2.45] },
        { t: 8, position: [-0.85, 1.42, 6.15], target: [0, 1.18, 2.45] },
        { t: 14, position: [0.85, 1.38, 6.35], target: [0, 1.15, 2.45] },
      ];
    }
    if (shot === "bloodline") {
      return [
        { t: 0, position: [12, 6, 14], target: [0, 1.2, 0] },
        { t: 8, position: [-6, 4, 12], target: [0, 1.2, 0] },
        { t: 14, position: [12, 6, 14], target: [0, 1.2, 0] },
      ];
    }
    return [
      { t: 0, position: [7.2, 4.4, 11.2], target: [0, 1.0, 2.3] },
      { t: 8, position: [-6.4, 3.8, 10.4], target: [0, 1.05, 2.3] },
      { t: 16, position: [7.2, 4.4, 11.2], target: [0, 1.0, 2.3] },
    ];
  }
  if (kind === "gala") {
    return [
      { t: 0, position: [16, 6, 22], target: [0, 2.2, 0] },
      { t: 8, position: [4, 3.2, 12], target: [0, 2.4, 0] },
      { t: 14, position: [16, 6, 22], target: [0, 2.2, 0] },
    ];
  }
  if (kind === "ceremony") {
    return [
      { t: 0, position: [28, 14, 36], target: [0, 3, 0] },
      { t: 7, position: [8, 5, 16], target: [0, 2.5, 0] },
      { t: 14, position: [28, 14, 36], target: [0, 3, 0] },
    ];
  }
  if (kind === "sponsorship") {
    return [
      { t: 0, position: [24, 8, 22], target: [0, 4, 8] },
      { t: 6, position: [0, 5, 18], target: [0, 4, 6] },
      { t: 12, position: [24, 8, 22], target: [0, 4, 8] },
    ];
  }
  return [
    { t: 0, position: [0, 128, 206], target: [0, 16, 0] },
    { t: 14, position: [0, 128, 206], target: [0, 16, 0] },
    { t: 22, position: [36, 108, 176], target: [0, 18, 0] },
    { t: 30, position: [0, 128, 206], target: [0, 16, 0] },
  ];
}

export function createPresentationController(
  kind: PresentationKind,
  identity: PresentationIdentity
): GtexSceneController {
  const mixers: THREE.AnimationMixer[] = [];
  const keys = keysFor(kind, identity.shot);
  let camera: THREE.PerspectiveCamera | null = null;
  let nameBoard: THREE.Object3D | null = null;
  let lighting: StadiumEnvironmentLighting | null = null;

  return {
    async mount(ctx: GtexWebGLContext) {
      camera = ctx.camera;
      const primary = new THREE.Color(identity.primaryColor || "#0f766e");
      const secondary = new THREE.Color(identity.secondaryColor || "#d4a24c");
      const night = kind !== "academy";
      ctx.scene.background = new THREE.Color(kind === "gala" ? 0x07060d : night ? 0x07101a : 0x9eb4c4);
      if (kind !== "academy") {
        ctx.scene.fog = new THREE.FogExp2(
          kind === "gala" ? 0x07060d : 0x07101a,
          humanScaleFog(kind)
        );
      }
      ctx.renderer.toneMappingExposure = kind === "gala" ? 1.05 : kind === "academy" ? 1.05 : 1.28;
      if (kind === "academy") {
        ctx.renderer.shadowMap.enabled = true;
        ctx.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        addDayRig(ctx.scene);
      } else {
        addNightRig(ctx.scene, ctx.quality.shadowsEnabled, primary.getHex(), secondary.getHex());
      }
      if (ctx.quality.tier !== "low" || kind === "academy") {
        lighting = new StadiumEnvironmentLighting(ctx.renderer, ctx.scene, kind === "academy" ? "high" : ctx.quality.tier);
        void lighting.loadPolyHaven(
          night ? "/textures/env/modern_buildings_night_2k.hdr" : "/textures/env/kloofendal_43d_clear_puresky_2k.hdr",
          { background: kind === "academy" }
        );
      }
      if (kind === "gala") {
        ctx.renderer.toneMappingExposure = 1.05;
      }

      const humanScale = kind === "academy" || kind === "walkout";
      const hero = humanScale
        ? await loadTrainingField()
        : await loadFramedModel(STADIUM_GLB, ctx.renderer, 200);
      if (ctx.aborted()) return;
      ctx.scene.add(hero);
      if (humanScale) {
        hero.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) mesh.castShadow = true;
        });
      }

      const extras: Array<{ url: string; size: number; position: [number, number, number] }> = [];
      if (kind === "campus") {
        extras.push({ url: CLUB_HQ_GLB, size: 36, position: [150, 0, 30] });
      }
      if (kind === "academy" && identity.shot) {
        extras.push({ url: TRAINING_CORNER_GLB, size: 16, position: [9, 0, -1] });
      }
      if (kind === "ceremony" || kind === "gala") {
        extras.push({ url: TROPHY_GLB, size: kind === "gala" ? 3.2 : 4.2, position: [0, 0, 6] });
      }
      if (kind === "walkout" || kind === "academy") {
        try {
          const figure = await loadPresentationFigure(ctx.renderer);
          if (!ctx.aborted()) {
            figure.object.position.z += kind === "walkout" ? 3 : 1.5;
            ctx.scene.add(figure.object);
            if (figure.mixer) mixers.push(figure.mixer);
          }
        } catch {
          // A missing kit still leaves the ground.
        }
      }

      for (const extra of extras) {
        try {
          const model = await loadFramedModel(extra.url, ctx.renderer, extra.size);
          if (ctx.aborted()) return;
          model.position.x += extra.position[0];
          model.position.y += extra.position[1];
          model.position.z += extra.position[2];
          ctx.scene.add(model);
        } catch {
          // Optional campus and trophy models must not blank the required environment.
        }
      }

      const headline =
        kind === "sponsorship"
          ? identity.sponsorName || identity.subjectLabel || "MATCHDAY PARTNER"
          : kind === "ceremony" || kind === "gala"
            ? identity.subjectLabel || "HONOURS NIGHT"
            : kind === "walkout"
              ? identity.subjectLabel || "NEW SIGNING"
              : "THE CLUB IS YOURS";
      const canvas = paintIdentityBoard({
        clubName: identity.clubName,
        headline,
        primary: identity.primaryColor,
        secondary: identity.secondaryColor,
      });
      const board = boardMesh(
        canvas,
        kind === "takeover" ? 90 : humanScale ? 8 : kind === "sponsorship" ? 22 : 28,
        kind === "takeover" ? 24 : humanScale ? 2 : kind === "sponsorship" ? 6 : 7
      );
      (board.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      if (kind === "sponsorship") board.position.set(0, 8, 22);
      else if (kind === "academy") board.position.set(0, 3.1, -8);
      else if (kind === "walkout") board.position.set(0, 3.1, -6);
      else if (kind === "takeover") {
        board.position.set(0, 72, 0);
        nameBoard = board;
      }
      else board.position.set(0, 12, 18);
      ctx.scene.add(board);
      const texture = (board.material as THREE.MeshStandardMaterial).map as THREE.CanvasTexture;
      drawCrestOnBoard(canvas, identity.crestUrl, texture);

      if (!humanScale) {
        const flood = new THREE.DirectionalLight(0xfff6e8, 1.6);
        flood.position.set(-30, 120, 40);
        ctx.scene.add(flood);
      }

      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(humanScale ? 50 : 160, 48),
        new THREE.MeshStandardMaterial({ color: 0x102218, roughness: 0.9, metalness: 0 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.02;
      ground.receiveShadow = true;
      ctx.scene.add(ground);
      lighting?.setIntensity(kind === "gala" ? 0.85 : 1.15);
      sampleCamera(keys, 0, ctx.camera);
    },
    update(dt, elapsed) {
      mixers.forEach((mixer) => mixer.update(dt));
      if (camera) {
        camera.up.set(0, 1, 0);
        sampleCamera(keys, elapsed, camera);
        if (nameBoard) {
          const dx = camera.position.x - nameBoard.position.x;
          const dy = camera.position.y - nameBoard.position.y;
          const dz = camera.position.z - nameBoard.position.z;
          const horiz = Math.hypot(dx, dz) || 1;
          nameBoard.rotation.set(-Math.atan2(dy, horiz), Math.atan2(dx, dz), 0);
        }
      }
    },
    dispose() {
      lighting?.dispose();
      lighting = null;
    },
  };
}
