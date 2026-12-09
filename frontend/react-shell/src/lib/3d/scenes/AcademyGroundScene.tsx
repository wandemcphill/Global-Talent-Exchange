/**
 * Dedicated GTEX Academy Training Ground 3D Scene
 * Serves `academy_upgrade`, `academy_training_pitch`, `wonderkid_emergence`, and `build_a_son`
 * with crisp daytime turf, tactical pitch markings, club-colored perimeter touchline boards,
 * grounded architectural academy fascia board, daylight sun + hemisphere + puresky HDRI,
 * concurrent academy complex + training corner + animated youth prospect streaming,
 * and shot-specific smoothstep camera choreography.
 */

import React, { useState } from "react";
import * as THREE from "three";
import { QUALITY_PROFILES } from "../GtexSceneRegistry";
import type { GtexSceneRendererProps } from "../GtexSceneTypes";
import {
  isJsdomEnvironment,
  useGtexWebGLHost,
  type GtexSceneController,
  type GtexWebGLContext,
} from "../GtexWebGLHost";
import { StadiumEnvironmentLighting } from "../broadcast/StadiumEnvironmentLighting";
import {
  ACADEMY_GLB,
  TRAINING_CORNER_GLB,
  drawCrestOnBoard,
  loadFramedModel,
  loadPresentationFigure,
  paintIdentityBoard,
} from "../sceneKit";

export interface AcademyGroundIdentity {
  clubName: string;
  subjectLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  crestUrl?: string;
  shot?: string;
  sceneId?: string;
}

interface CameraKeyframe {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
}

const EMERGENCE_CAMERA_KEYS: CameraKeyframe[] = [
  // Shot 1: Hero low-angle reveal of the emerging wonderkid on the training turf
  { t: 0, position: [1.4, 1.45, 6.4], target: [0, 1.25, 2.2] },
  // Shot 2: Intimate 3/4 orbit showcasing player, tactical turf & academy fascia
  { t: 6.5, position: [-2.6, 1.75, 5.9], target: [0, 1.22, 2.1] },
  // Shot 3: Mid-range establishing frame connecting prospect to the academy complex
  { t: 13.0, position: [5.4, 3.1, 8.8], target: [-0.8, 1.4, -0.5] },
  // Seamless loop back to hero reveal
  { t: 19.0, position: [1.4, 1.45, 6.4], target: [0, 1.25, 2.2] },
];

const BLOODLINE_CAMERA_KEYS: CameraKeyframe[] = [
  // Shot 1: Proud diagonal framing across the training pitch toward prospect & club crest fascia
  { t: 0, position: [9.8, 4.6, 12.6], target: [0, 1.35, 0.8] },
  // Shot 2: Sweeping heritage arc across the touchline boards and academy pavilion
  { t: 7.0, position: [-5.8, 3.2, 10.4], target: [0, 1.4, 0.6] },
  // Shot 3: Elevated bloodline campus vista uniting prospect and elite academy complex
  { t: 14.0, position: [11.5, 6.2, 15.2], target: [-2.0, 1.8, -3.5] },
  // Seamless loop back to diagonal framing
  { t: 20.0, position: [9.8, 4.6, 12.6], target: [0, 1.35, 0.8] },
];

const OVERVIEW_CAMERA_KEYS: CameraKeyframe[] = [
  // Shot 1: Architectural campus overview framing pitch markings, prospect & academy complex
  { t: 0, position: [14.5, 7.2, 18.0], target: [-1.5, 1.6, -2.5] },
  // Shot 2: Touchline tactical glide across the training grid and corner drill zone
  { t: 7.5, position: [-11.5, 5.4, 14.8], target: [0.5, 1.3, -1.0] },
  // Shot 3: Wide elevated showcase of the complete daytime training ground
  { t: 15.0, position: [2.5, 9.6, 22.5], target: [0, 1.5, -3.0] },
  // Seamless loop back to architectural overview
  { t: 22.0, position: [14.5, 7.2, 18.0], target: [-1.5, 1.6, -2.5] },
];

function resolveShot(sceneId?: string, explicitShot?: string): string {
  if (sceneId === "wonderkid_emergence") return "emergence";
  if (sceneId === "build_a_son") return "bloodline";
  return explicitShot || "academy";
}

function keysForShot(shot: string): CameraKeyframe[] {
  if (shot === "emergence") return EMERGENCE_CAMERA_KEYS;
  if (shot === "bloodline") return BLOODLINE_CAMERA_KEYS;
  return OVERVIEW_CAMERA_KEYS;
}

function sampleAcademyCamera(
  keys: CameraKeyframe[],
  elapsed: number,
  camera: THREE.PerspectiveCamera
): void {
  const duration = keys[keys.length - 1].t;
  const time = ((elapsed % duration) + duration) % duration;
  let index = 0;
  while (index < keys.length - 1 && keys[index + 1].t < time) {
    index += 1;
  }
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

function applyAcademyFov(camera: THREE.PerspectiveCamera, width: number, height: number): void {
  const aspect = width / Math.max(height, 1);
  camera.fov = aspect < 0.85 ? 56 : aspect < 1.15 ? 46 : 38;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}

function fitDaylightShadow(light: THREE.DirectionalLight): void {
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.0005;
  light.shadow.normalBias = 0.03;
  const cam = light.shadow.camera as THREE.OrthographicCamera;
  cam.left = -28;
  cam.right = 28;
  cam.top = 28;
  cam.bottom = -28;
  cam.near = 1;
  cam.far = 110;
  cam.updateProjectionMatrix();
}

function paintDaytimeTurfCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  if (isJsdomEnvironment()) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  const stripes = 8;
  const stripeH = canvas.height / stripes;
  for (let i = 0; i < stripes; i += 1) {
    g.fillStyle = i % 2 === 0 ? "#246b37" : "#2b783f";
    g.fillRect(0, i * stripeH, canvas.width, stripeH);
  }
  // Fine organic grass blade variation
  g.fillStyle = "rgba(255, 255, 255, 0.03)";
  for (let i = 0; i < 96; i += 1) {
    g.fillRect((i * 47) % canvas.width, (i * 89) % canvas.height, 5, 2);
  }
  return canvas;
}

function paintPerimeterBoardCanvas(
  clubName: string,
  bannerTag: string,
  primary: string,
  secondary: string
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 128;
  if (isJsdomEnvironment()) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  g.fillStyle = primary;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#0a1622";
  g.fillRect(0, 12, canvas.width, canvas.height - 24);
  g.fillStyle = secondary;
  g.fillRect(0, canvas.height - 10, canvas.width, 10);

  const label = `${(clubName || "GTEX").toUpperCase().slice(0, 18)}  ·  ${bannerTag}  ·  `;
  g.font = "700 38px sans-serif";
  g.fillStyle = "#f8fafc";
  g.fillText(label, 24, 78);
  g.fillStyle = secondary;
  g.fillText(label, 540, 78);
  return canvas;
}

export function createAcademyGroundController(
  identity: AcademyGroundIdentity
): GtexSceneController {
  const shot = resolveShot(identity.sceneId, identity.shot);
  const keys = keysForShot(shot);
  let camera: THREE.PerspectiveCamera | null = null;
  let lighting: StadiumEnvironmentLighting | null = null;
  const mixers: THREE.AnimationMixer[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  return {
    async mount(ctx: GtexWebGLContext) {
      camera = ctx.camera;
      const clubName = identity.clubName || "GTEX";
      const defaultHeadline =
        shot === "emergence"
          ? "WONDERKID EMERGENCE"
          : shot === "bloodline"
            ? "ACADEMY BLOODLINE"
            : "ELITE ACADEMY CAMPUS";
      const subjectLabel = identity.subjectLabel || defaultHeadline;
      const primaryHex = identity.primaryColor || "#0f766e";
      const secondaryHex = identity.secondaryColor || "#d4a24c";
      const primary = new THREE.Color(primaryHex);
      const secondary = new THREE.Color(secondaryHex);

      // Crisp daytime atmosphere with calibrated exposure (0.82–0.95, no blown-out whites)
      ctx.scene.background = new THREE.Color(0x9ec0dc);
      ctx.scene.fog = new THREE.FogExp2(0xb8d1e4, 0.0024);
      ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      ctx.renderer.toneMappingExposure = 0.9;

      // Realistic daylight sun + hemisphere lighting rig
      ctx.scene.add(new THREE.HemisphereLight(0xd8ecff, 0x355e3b, 0.58));

      const sunLight = new THREE.DirectionalLight(0xfff4e0, 1.85);
      sunLight.position.set(26, 42, 18);
      if (ctx.quality.shadowsEnabled) {
        fitDaylightShadow(sunLight);
      }
      ctx.scene.add(sunLight);

      const skyFill = new THREE.DirectionalLight(0xcfe4ff, 0.35);
      skyFill.position.set(-24, 18, -16);
      ctx.scene.add(skyFill);

      // Pure sky daylight HDRI on non-low tiers
      if (ctx.quality.tier !== "low") {
        lighting = new StadiumEnvironmentLighting(ctx.renderer, ctx.scene, ctx.quality.tier);
        void lighting.loadPolyHaven("/textures/env/kloofendal_43d_clear_puresky_2k.hdr", {
          background: true,
        });
        lighting.setIntensity(0.75);
      }

      // 1. Immediate First-Frame Architecture
      // 1a. Outer Grass Apron & Mowed Daytime Training Turf
      const apronGeo = track(new THREE.CircleGeometry(115, 64));
      const apronMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x224f2c,
          roughness: 0.92,
          metalness: 0.0,
        })
      );
      const apron = new THREE.Mesh(apronGeo, apronMat);
      apron.rotation.x = -Math.PI / 2;
      apron.position.y = -0.04;
      apron.receiveShadow = true;
      ctx.scene.add(apron);

      const turfCanvas = paintDaytimeTurfCanvas();
      const turfTex = track(new THREE.CanvasTexture(turfCanvas));
      turfTex.colorSpace = THREE.SRGBColorSpace;
      turfTex.wrapS = THREE.RepeatWrapping;
      turfTex.wrapT = THREE.RepeatWrapping;
      turfTex.repeat.set(8, 6);
      turfTex.anisotropy = 4;

      const pitchGeo = track(new THREE.PlaneGeometry(68, 48));
      const pitchMat = track(
        new THREE.MeshStandardMaterial({
          map: turfTex,
          roughness: 0.88,
          metalness: 0.02,
        })
      );
      const pitch = new THREE.Mesh(pitchGeo, pitchMat);
      pitch.rotation.x = -Math.PI / 2;
      pitch.position.y = 0;
      pitch.receiveShadow = true;
      ctx.scene.add(pitch);

      // 1b. Tactical Pitch Markings (touchlines, halfway line, center circle, drill grid)
      const lineMat = track(new THREE.MeshBasicMaterial({ color: 0xf4f7f2 }));
      const addLine = (spanX: number, spanZ: number, x: number, z: number) => {
        const geo = track(new THREE.PlaneGeometry(spanX, spanZ));
        const mesh = new THREE.Mesh(geo, lineMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 0.015, z);
        ctx.scene.add(mesh);
      };

      const halfW = 30;
      const halfD = 20;
      // Outer boundary touchlines & goal lines
      addLine(halfW * 2, 0.14, 0, -halfD);
      addLine(halfW * 2, 0.14, 0, halfD);
      addLine(0.14, halfD * 2, -halfW, 0);
      addLine(0.14, halfD * 2, halfW, 0);
      // Halfway line
      addLine(0.14, halfD * 2, 0, 0);

      // Center circle & center spot
      const centerRingGeo = track(new THREE.RingGeometry(5.8, 5.95, 48));
      const centerRing = new THREE.Mesh(centerRingGeo, lineMat);
      centerRing.rotation.x = -Math.PI / 2;
      centerRing.position.set(0, 0.015, 0);
      ctx.scene.add(centerRing);

      const spotGeo = track(new THREE.CircleGeometry(0.22, 16));
      const spot = new THREE.Mesh(spotGeo, lineMat);
      spot.rotation.x = -Math.PI / 2;
      spot.position.set(0, 0.016, 0);
      ctx.scene.add(spot);

      // Tactical training drill box & agility cones around prospect zone
      addLine(12, 0.1, 0, -3.5);
      addLine(12, 0.1, 0, 7.5);
      addLine(0.1, 11, -6, 2.0);
      addLine(0.1, 11, 6, 2.0);

      const coneGeo = track(new THREE.ConeGeometry(0.18, 0.34, 12));
      const primaryConeMat = track(
        new THREE.MeshStandardMaterial({ color: primary, roughness: 0.45, metalness: 0.1 })
      );
      const secondaryConeMat = track(
        new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.45, metalness: 0.1 })
      );
      const coneCoords: Array<[number, number]> = [
        [-5.6, -3.1],
        [5.6, -3.1],
        [-5.6, 7.1],
        [5.6, 7.1],
        [-3.2, 2.2],
        [3.2, 2.2],
      ];
      coneCoords.forEach(([cx, cz], idx) => {
        const cone = new THREE.Mesh(coneGeo, idx % 2 === 0 ? primaryConeMat : secondaryConeMat);
        cone.position.set(cx, 0.17, cz);
        cone.castShadow = true;
        ctx.scene.add(cone);
      });

      // 1c. Club-Colored Perimeter Touchline Boards
      const frameMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x16202b,
          roughness: 0.55,
          metalness: 0.45,
        })
      );
      const boardBannerCanvas = paintPerimeterBoardCanvas(
        clubName,
        defaultHeadline,
        primaryHex,
        secondaryHex
      );
      const boardBannerTex = track(new THREE.CanvasTexture(boardBannerCanvas));
      boardBannerTex.colorSpace = THREE.SRGBColorSpace;
      boardBannerTex.wrapS = THREE.RepeatWrapping;
      boardBannerTex.repeat.set(3, 1);

      const northBoardFrameGeo = track(new THREE.BoxGeometry(58, 1.15, 0.28));
      const northBoardFrame = new THREE.Mesh(northBoardFrameGeo, frameMat);
      northBoardFrame.position.set(0, 0.58, -21.2);
      northBoardFrame.castShadow = true;
      ctx.scene.add(northBoardFrame);

      const northBoardFaceGeo = track(new THREE.PlaneGeometry(57.6, 1.04));
      const boardFaceMat = track(
        new THREE.MeshStandardMaterial({
          map: boardBannerTex,
          roughness: 0.42,
          metalness: 0.1,
        })
      );
      const northBoardFace = new THREE.Mesh(northBoardFaceGeo, boardFaceMat);
      northBoardFace.position.set(0, 0.58, -21.04);
      ctx.scene.add(northBoardFace);

      // Side touchline accent boards
      const sideBoardFrameGeo = track(new THREE.BoxGeometry(0.28, 1.05, 36));
      const sideAccentMat = track(
        new THREE.MeshStandardMaterial({
          color: primary,
          roughness: 0.48,
          metalness: 0.15,
        })
      );
      for (const side of [-1, 1]) {
        const sideFrame = new THREE.Mesh(sideBoardFrameGeo, sideAccentMat);
        sideFrame.position.set(side * 31.2, 0.52, -2);
        ctx.scene.add(sideFrame);
      }

      // 1d. Grounded Architectural Academy Fascia Board displaying clubName + subjectLabel + crest
      const fasciaCanvas = paintIdentityBoard({
        clubName,
        headline: subjectLabel.toUpperCase(),
        primary: primaryHex,
        secondary: secondaryHex,
        width: 1024,
        height: 240,
      });
      const fasciaTex = track(new THREE.CanvasTexture(fasciaCanvas));
      fasciaTex.colorSpace = THREE.SRGBColorSpace;
      fasciaTex.anisotropy = 4;

      const fasciaGroup = new THREE.Group();
      const fasciaHousingGeo = track(new THREE.BoxGeometry(10.6, 2.6, 0.48));
      const fasciaHousing = new THREE.Mesh(fasciaHousingGeo, frameMat);
      fasciaHousing.position.set(0, 3.0, -9.8);
      fasciaHousing.castShadow = true;
      fasciaGroup.add(fasciaHousing);

      const fasciaTrimGeo = track(new THREE.BoxGeometry(10.72, 0.12, 0.54));
      const fasciaTrimMat = track(
        new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.35, metalness: 0.6 })
      );
      const fasciaTopTrim = new THREE.Mesh(fasciaTrimGeo, fasciaTrimMat);
      fasciaTopTrim.position.set(0, 4.35, -9.8);
      fasciaGroup.add(fasciaTopTrim);

      // Grounded structural columns anchoring the academy fascia to the turf
      const postGeo = track(new THREE.BoxGeometry(0.45, 2.2, 0.45));
      for (const px of [-4.4, 4.4]) {
        const post = new THREE.Mesh(postGeo, frameMat);
        post.position.set(px, 1.1, -9.8);
        post.castShadow = true;
        fasciaGroup.add(post);
      }

      const fasciaFaceGeo = track(new THREE.PlaneGeometry(10.1, 2.35));
      const fasciaFaceMat = track(
        new THREE.MeshStandardMaterial({
          map: fasciaTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: fasciaTex,
          emissiveIntensity: 0.35,
          roughness: 0.45,
          metalness: 0.08,
        })
      );
      const fasciaFace = new THREE.Mesh(fasciaFaceGeo, fasciaFaceMat);
      fasciaFace.position.set(0, 3.0, -9.54);
      fasciaGroup.add(fasciaFace);

      ctx.scene.add(fasciaGroup);
      drawCrestOnBoard(fasciaCanvas, identity.crestUrl, fasciaTex);

      applyAcademyFov(ctx.camera, ctx.width, ctx.height);
      sampleAcademyCamera(keys, 0, ctx.camera);

      // 2. Concurrent GLB Streaming: Academy Complex + Training Corner + Animated Youth Prospect
      const [academyRes, cornerRes, figureRes] = await Promise.allSettled([
        loadFramedModel(ACADEMY_GLB, ctx.renderer, 46),
        loadFramedModel(TRAINING_CORNER_GLB, ctx.renderer, 16),
        loadPresentationFigure(ctx.renderer),
      ]);
      if (ctx.aborted()) return;

      if (academyRes.status === "fulfilled") {
        const complex = academyRes.value;
        complex.position.set(-18, 0, -26);
        complex.rotation.y = Math.PI * 0.14;
        ctx.scene.add(complex);
      }

      if (cornerRes.status === "fulfilled") {
        const corner = cornerRes.value;
        corner.position.set(11, 0, -4.5);
        ctx.scene.add(corner);
      }

      if (figureRes.status === "fulfilled") {
        const { object, mixer } = figureRes.value;
        object.position.set(0, 0.02, 2.2);
        ctx.scene.add(object);
        if (mixer) mixers.push(mixer);
      }

      if (
        academyRes.status === "rejected" &&
        cornerRes.status === "rejected" &&
        figureRes.status === "rejected"
      ) {
        throw academyRes.reason;
      }
    },

    resize(width, height) {
      if (!camera) return;
      applyAcademyFov(camera, width, height);
    },

    update(dt, elapsed) {
      mixers.forEach((m) => m.update(dt));
      if (camera) {
        camera.up.set(0, 1, 0);
        sampleAcademyCamera(keys, elapsed, camera);
      }
    },

    dispose() {
      mixers.forEach((m) => {
        try {
          m.stopAllAction();
        } catch {
          // Ignore already-stopped mixer.
        }
      });
      mixers.length = 0;
      lighting?.dispose();
      lighting = null;
      for (const item of disposables) {
        try {
          item.dispose();
        } catch {
          // Ignore already-disposed resources.
        }
      }
      disposables.length = 0;
    },
  };
}

export function AcademyGroundScene(props: GtexSceneRendererProps) {
  const [failed, setFailed] = useState(false);
  const clubName = props.clubName || props.subjectName || "GTEX";
  const shot = resolveShot(props.sceneId, props.shot || props.sceneProps?.shot);
  const defaultHeadline =
    shot === "emergence"
      ? "WONDERKID EMERGENCE"
      : shot === "bloodline"
        ? "ACADEMY BLOODLINE"
        : "ELITE ACADEMY CAMPUS";
  const subjectLabel = props.subjectLabel || props.subjectName || defaultHeadline;
  const quality = props.activeQuality || QUALITY_PROFILES.high;

  const { mountRef } = useGtexWebGLHost({
    quality,
    enabled: !failed,
    revision: `academy_ground|${props.sceneId}|${shot}|${clubName}|${subjectLabel}|${props.crestUrl || ""}|${props.primaryColor || ""}|${props.secondaryColor || ""}`,
    onUnavailable: (reason) => {
      if (reason === "context") return;
      setFailed(true);
      props.onPresentationFailure?.(reason);
    },
    onContextRestored: () => props.onPresentationRestored?.(),
    createController: () =>
      createAcademyGroundController({
        sceneId: props.sceneId,
        shot,
        clubName,
        subjectLabel,
        primaryColor: props.primaryColor,
        secondaryColor: props.secondaryColor,
        crestUrl: props.crestUrl,
      }),
  });

  if (isJsdomEnvironment()) {
    return (
      <div
        data-testid="academy-ground-scene"
        data-scene-kind="academy"
        data-club-name={clubName}
        data-shot={shot}
        data-subject-label={subjectLabel}
      />
    );
  }
  if (failed) return null;
  return (
    <div
      ref={mountRef}
      data-testid="academy-ground-scene"
      data-scene-kind="academy"
      data-club-name={clubName}
      data-shot={shot}
      className="h-full min-h-[320px] w-full"
    />
  );
}
