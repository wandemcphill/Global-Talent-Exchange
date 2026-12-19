/**
 * Dedicated GTEX Player Signing Walkout 3D Scene
 * Broadcast-grade stadium tunnel exit with club-colored LED strip architecture,
 * pitch turf runway, pitch-side club fascia board, volumetric floodlight beams,
 * concurrent stadium + animated player kit streaming, and 3-shot Director Cut camera.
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
  STADIUM_GLB,
  drawCrestOnBoard,
  loadFramedModel,
  loadInflatedFootball,
  loadPresentationFigure,
  paintIdentityBoard,
} from "../sceneKit";

export interface TunnelWalkoutIdentity {
  clubName: string;
  subjectLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  crestUrl?: string;
  shot?: string;
}

interface CameraKeyframe {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
}

/**
 * 3-shot Director Cut camera choreography:
 * 1. Low-angle tunnel reveal looking up at the emerging signing
 * 2. Hero 3/4 player orbit framing player, club fascia & tunnel LEDs
 * 3. Stadium wide establishing frame showcasing player on pitch runway inside the bowl
 */
const WALKOUT_CAMERA_KEYS: CameraKeyframe[] = [
  // Shot 1: Low-angle tunnel reveal
  { t: 0, position: [0.35, 1.15, 7.8], target: [0, 1.45, 1.6] },
  { t: 5.5, position: [-1.4, 1.55, 6.8], target: [0, 1.38, 2.2] },
  // Shot 2: Hero 3/4 player orbit
  { t: 11.5, position: [4.6, 2.25, 6.4], target: [0, 1.35, 2.4] },
  { t: 16.5, position: [5.4, 2.65, 3.6], target: [0, 1.35, 1.8] },
  // Shot 3: Stadium wide framing
  { t: 22.5, position: [-11.5, 6.8, 21.0], target: [0, 2.1, -1.5] },
  // Seamless loop back to low-angle tunnel reveal
  { t: 28.0, position: [0.35, 1.15, 7.8], target: [0, 1.45, 1.6] },
];

function sampleWalkoutCamera(elapsed: number, camera: THREE.PerspectiveCamera): void {
  const duration = WALKOUT_CAMERA_KEYS[WALKOUT_CAMERA_KEYS.length - 1].t;
  const time = ((elapsed % duration) + duration) % duration;
  let index = 0;
  while (index < WALKOUT_CAMERA_KEYS.length - 1 && WALKOUT_CAMERA_KEYS[index + 1].t < time) {
    index += 1;
  }
  const from = WALKOUT_CAMERA_KEYS[index];
  const to = WALKOUT_CAMERA_KEYS[Math.min(index + 1, WALKOUT_CAMERA_KEYS.length - 1)];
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

/** Procedural board-formed concrete: grey noise with vertical panel joints. */
function paintConcreteCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  if (isJsdomEnvironment()) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  g.fillStyle = "#6a727d";
  g.fillRect(0, 0, 256, 256);
  const pixels = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 30;
    pixels.data[i] += n;
    pixels.data[i + 1] += n;
    pixels.data[i + 2] += n;
  }
  g.putImageData(pixels, 0, 0);

  g.strokeStyle = "rgba(20, 24, 30, 0.85)";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, 256);
  g.moveTo(128, 0);
  g.lineTo(128, 256);
  g.stroke();
  return canvas;
}

function paintTurfStripeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  if (isJsdomEnvironment()) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  const stripes = 8;
  const stripeH = canvas.height / stripes;
  for (let i = 0; i < stripes; i += 1) {
    g.fillStyle = i % 2 === 0 ? "#184b2c" : "#1d5834";
    g.fillRect(0, i * stripeH, canvas.width, stripeH);
  }
  // Subtle organic turf grain
  g.fillStyle = "rgba(255, 255, 255, 0.025)";
  for (let i = 0; i < 64; i += 1) {
    g.fillRect((i * 53) % canvas.width, (i * 97) % canvas.height, 6, 2);
  }
  return canvas;
}

function paintTouchlineLedCanvas(
  clubName: string,
  subjectLabel: string,
  primary: string,
  secondary: string
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 128;
  if (isJsdomEnvironment()) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  g.fillStyle = "#07101c";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = primary;
  g.fillRect(0, 0, canvas.width, 10);
  g.fillStyle = secondary;
  g.fillRect(0, canvas.height - 8, canvas.width, 8);

  const label = `${(clubName || "GTEX").toUpperCase().slice(0, 18)}  ·  ${(subjectLabel || "NEW SIGNING").toUpperCase().slice(0, 22)}  ·  `;
  g.font = "700 38px sans-serif";
  g.fillStyle = "#f8fafc";
  g.fillText(label, 24, 76);
  g.fillStyle = secondary;
  g.fillText(label, 540, 76);
  return canvas;
}

function fitWalkoutShadow(light: THREE.DirectionalLight): void {
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.0005;
  light.shadow.normalBias = 0.03;
  const cam = light.shadow.camera as THREE.OrthographicCamera;
  cam.left = -16;
  cam.right = 16;
  cam.top = 16;
  cam.bottom = -16;
  cam.near = 1;
  cam.far = 90;
  cam.updateProjectionMatrix();
}

export function createTunnelWalkoutController(
  identity: TunnelWalkoutIdentity
): GtexSceneController {
  let camera: THREE.PerspectiveCamera | null = null;
  let lighting: StadiumEnvironmentLighting | null = null;
  let signingBall: THREE.Object3D | null = null;
  let updateSigningChoreography: ((elapsedSec: number, ballObj?: THREE.Object3D | null) => void) | null = null;
  const mixers: THREE.AnimationMixer[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const ledTextures: THREE.CanvasTexture[] = [];
  const beamMaterials: THREE.MeshBasicMaterial[] = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  return {
    async mount(ctx: GtexWebGLContext) {
      camera = ctx.camera;
      const primaryHex = identity.primaryColor || "#0f766e";
      const secondaryHex = identity.secondaryColor || "#d4a24c";
      const primary = new THREE.Color(primaryHex);
      const secondary = new THREE.Color(secondaryHex);
      const clubName = identity.clubName || "GTEX";
      const subjectLabel = identity.subjectLabel || "NEW SIGNING";

      // Night-match atmosphere with broadcast-grade filmic tone mapping
      ctx.scene.background = new THREE.Color(0x050b14);
      ctx.scene.fog = new THREE.FogExp2(0x050b14, 0.0042);
      ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      ctx.renderer.toneMappingExposure = 1.22;

      // Night-match floodlight rig
      ctx.scene.add(new THREE.HemisphereLight(0xb6cce4, 0x0b1c14, 0.52));

      const stadiumKey = new THREE.DirectionalLight(0xfff4e4, 1.65);
      stadiumKey.position.set(14, 32, 18);
      if (ctx.quality.shadowsEnabled) {
        fitWalkoutShadow(stadiumKey);
      }
      ctx.scene.add(stadiumKey);

      // Overhead walkout hero spotlight illuminating the player runway
      const heroSpot = new THREE.SpotLight(0xf5f9ff, 26, 48, Math.PI / 5, 0.45, 1.2);
      heroSpot.position.set(0, 15, 7.5);
      heroSpot.target.position.set(0, 1.1, 2.4);
      ctx.scene.add(heroSpot);
      ctx.scene.add(heroSpot.target);

      // High stadium bowl floodlight fill points
      const floodLeft = new THREE.PointLight(0xeef5ff, 12, 110, 1.4);
      floodLeft.position.set(-28, 30, 18);
      ctx.scene.add(floodLeft);

      const floodRight = new THREE.PointLight(0xeef5ff, 12, 110, 1.4);
      floodRight.position.set(28, 30, 18);
      ctx.scene.add(floodRight);

      // Club-colored rim lighting sculpting the player silhouette from the tunnel mouth
      const primaryRim = new THREE.PointLight(primary.getHex(), 11, 22, 1.4);
      primaryRim.position.set(-3.4, 3.2, -0.8);
      ctx.scene.add(primaryRim);

      const secondaryRim = new THREE.PointLight(secondary.getHex(), 10, 22, 1.4);
      secondaryRim.position.set(3.4, 3.2, -0.8);
      ctx.scene.add(secondaryRim);

      // Warm interior tunnel backlight for dramatic emergence silhouette
      const tunnelCoreLight = new THREE.PointLight(0xfff1d6, 9, 18, 1.5);
      tunnelCoreLight.position.set(0, 3.4, -5.2);
      ctx.scene.add(tunnelCoreLight);

      // PolyHaven night HDRI reflections on non-low tiers
      if (ctx.quality.tier !== "low") {
        lighting = new StadiumEnvironmentLighting(ctx.renderer, ctx.scene, ctx.quality.tier);
        void lighting.loadPolyHaven("/textures/env/modern_buildings_night_2k.hdr", {
          background: false,
        });
        lighting.setIntensity(1.1);
      }

      // 1. Immediate First-Frame Architecture
      // 1a. Pitch Turf Runway & Touchline Markings
      const turfCanvas = paintTurfStripeCanvas();
      const turfTex = track(new THREE.CanvasTexture(turfCanvas));
      turfTex.colorSpace = THREE.SRGBColorSpace;
      turfTex.wrapS = THREE.RepeatWrapping;
      turfTex.wrapT = THREE.RepeatWrapping;
      turfTex.repeat.set(10, 10);
      turfTex.anisotropy = 4;

      const turfGeo = track(new THREE.CircleGeometry(96, 64));
      const turfMat = track(
        new THREE.MeshStandardMaterial({
          map: turfTex,
          roughness: 0.9,
          metalness: 0.02,
        })
      );
      const turf = new THREE.Mesh(turfGeo, turfMat);
      turf.rotation.x = -Math.PI / 2;
      turf.position.y = -0.02;
      turf.receiveShadow = true;
      ctx.scene.add(turf);

      // Walkout carpet runway emerging from tunnel onto pitch
      const runwayGeo = track(new THREE.PlaneGeometry(4.4, 18.5));
      const runwayMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x0d1520,
          roughness: 0.72,
          metalness: 0.14,
        })
      );
      const runway = new THREE.Mesh(runwayGeo, runwayMat);
      runway.rotation.x = -Math.PI / 2;
      runway.position.set(0, 0.012, -1.6);
      runway.receiveShadow = true;
      ctx.scene.add(runway);

      // Club primary & secondary LED floor guide rails flanking the walkout runway
      const floorRailGeo = track(new THREE.BoxGeometry(0.1, 0.05, 16.5));
      const primaryLedMat = track(
        new THREE.MeshStandardMaterial({
          color: primary,
          emissive: primary,
          emissiveIntensity: 1.75,
          roughness: 0.25,
          metalness: 0.15,
        })
      );
      const secondaryLedMat = track(
        new THREE.MeshStandardMaterial({
          color: secondary,
          emissive: secondary,
          emissiveIntensity: 1.55,
          roughness: 0.25,
          metalness: 0.15,
        })
      );

      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(floorRailGeo, side < 0 ? primaryLedMat : secondaryLedMat);
        rail.position.set(side * 2.15, 0.03, -2.0);
        ctx.scene.add(rail);
      }

      // Crisp white stadium touchline marking across the tunnel apron
      const lineMat = track(new THREE.MeshBasicMaterial({ color: 0xf1f5f9 }));
      const touchlineGeo = track(new THREE.PlaneGeometry(64, 0.16));
      const touchline = new THREE.Mesh(touchlineGeo, lineMat);
      touchline.rotation.x = -Math.PI / 2;
      touchline.position.set(0, 0.02, 5.2);
      ctx.scene.add(touchline);

      // 1b. Illuminated Tunnel Exit Arch with Club Primary/Secondary LED Strip Lighting
      const tunnelGroup = new THREE.Group();
      const archHousingMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x0b121d,
          roughness: 0.52,
          metalness: 0.68,
        })
      );
      // Board-formed concrete walls so the tunnel reads as architecture rather than neon boxes
      const concreteTex = track(new THREE.CanvasTexture(paintConcreteCanvas()));
      concreteTex.colorSpace = THREE.SRGBColorSpace;
      concreteTex.wrapS = THREE.RepeatWrapping;
      concreteTex.wrapT = THREE.RepeatWrapping;
      concreteTex.repeat.set(3, 2);
      concreteTex.anisotropy = 4;
      const tunnelInteriorMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: concreteTex,
          roughness: 0.92,
          metalness: 0.04,
          side: THREE.DoubleSide,
        })
      );
      // Warm white ceiling light fittings; club colours stay on the side ribs
      const ceilingLightMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xfff6e0,
          emissive: 0xfff1d6,
          emissiveIntensity: 1.7,
          roughness: 0.3,
        })
      );

      // Outer portal pillars & structural lintel
      const pillarGeo = track(new THREE.BoxGeometry(1.15, 4.6, 1.45));
      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, archHousingMat);
        pillar.position.set(side * 3.15, 2.3, -1.8);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        tunnelGroup.add(pillar);
      }

      const lintelGeo = track(new THREE.BoxGeometry(7.6, 1.05, 1.65));
      const lintel = new THREE.Mesh(lintelGeo, archHousingMat);
      lintel.position.set(0, 4.85, -1.8);
      lintel.castShadow = true;
      lintel.receiveShadow = true;
      tunnelGroup.add(lintel);

      // Receding tunnel corridor shell & structural ribs (-Z depth)
      const sideWallGeo = track(new THREE.PlaneGeometry(9.6, 4.5));
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(sideWallGeo, tunnelInteriorMat);
        wall.position.set(side * 2.65, 2.25, -6.5);
        wall.rotation.y = side * (Math.PI / 2);
        tunnelGroup.add(wall);
      }

      const roofGeo = track(new THREE.PlaneGeometry(5.5, 9.6));
      const roof = new THREE.Mesh(roofGeo, tunnelInteriorMat);
      roof.position.set(0, 4.45, -6.5);
      roof.rotation.x = Math.PI / 2;
      tunnelGroup.add(roof);

      const backWallGeo = track(new THREE.PlaneGeometry(5.5, 4.5));
      const backWall = new THREE.Mesh(backWallGeo, tunnelInteriorMat);
      backWall.position.set(0, 2.25, -11.2);
      tunnelGroup.add(backWall);

      // Illuminated inner rib arches stepping back into the tunnel
      const ribTopGeo = track(new THREE.BoxGeometry(5.3, 0.14, 0.18));
      const ribSideGeo = track(new THREE.BoxGeometry(0.14, 4.3, 0.18));
      const ribDepths = [-2.2, -4.4, -6.6, -8.8];
      ribDepths.forEach((zPos, idx) => {
        const stripMat = idx % 2 === 0 ? primaryLedMat : secondaryLedMat;
        const topRib = new THREE.Mesh(ribTopGeo, ceilingLightMat);
        topRib.position.set(0, 4.32, zPos);
        tunnelGroup.add(topRib);

        for (const side of [-1, 1]) {
          const sideRib = new THREE.Mesh(ribSideGeo, stripMat);
          sideRib.position.set(side * 2.58, 2.15, zPos);
          tunnelGroup.add(sideRib);
        }
      });

      // Outer portal primary & secondary LED framing strips
      const outerVertStripGeo = track(new THREE.BoxGeometry(0.14, 4.4, 0.14));
      const outerHorizStripGeo = track(new THREE.BoxGeometry(7.3, 0.14, 0.14));
      for (const side of [-1, 1]) {
        const innerAccent = new THREE.Mesh(outerVertStripGeo, primaryLedMat);
        innerAccent.position.set(side * 2.58, 2.25, -1.04);
        tunnelGroup.add(innerAccent);

        const outerAccent = new THREE.Mesh(outerVertStripGeo, secondaryLedMat);
        outerAccent.position.set(side * 3.74, 2.25, -1.04);
        tunnelGroup.add(outerAccent);
      }
      const topPrimaryStrip = new THREE.Mesh(outerHorizStripGeo, primaryLedMat);
      topPrimaryStrip.position.set(0, 4.35, -0.95);
      tunnelGroup.add(topPrimaryStrip);

      const topSecondaryStrip = new THREE.Mesh(outerHorizStripGeo, secondaryLedMat);
      topSecondaryStrip.position.set(0, 5.36, -0.95);
      tunnelGroup.add(topSecondaryStrip);

      ctx.scene.add(tunnelGroup);

      // 1c. Pitch-Side Club Fascia Board (anchored on architectural tunnel gantry + pitch-side LED boards)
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

      const fasciaHousingGeo = track(new THREE.BoxGeometry(7.8, 1.95, 0.36));
      const fasciaHousing = new THREE.Mesh(fasciaHousingGeo, archHousingMat);
      fasciaHousing.position.set(0, 6.35, -1.75);
      ctx.scene.add(fasciaHousing);

      const fasciaFaceGeo = track(new THREE.PlaneGeometry(7.4, 1.72));
      const fasciaFaceMat = track(
        new THREE.MeshStandardMaterial({
          map: fasciaTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: fasciaTex,
          emissiveIntensity: 0.9,
          roughness: 0.32,
          metalness: 0.1,
        })
      );
      const fasciaFace = new THREE.Mesh(fasciaFaceGeo, fasciaFaceMat);
      fasciaFace.position.set(0, 6.35, -1.55);
      ctx.scene.add(fasciaFace);
      drawCrestOnBoard(fasciaCanvas, identity.crestUrl, fasciaTex);

      // Grounded pitch-side LED perimeter boards flanking the tunnel mouth
      const ledCanvas = paintTouchlineLedCanvas(clubName, subjectLabel, primaryHex, secondaryHex);
      const ledTex = track(new THREE.CanvasTexture(ledCanvas));
      ledTex.colorSpace = THREE.SRGBColorSpace;
      ledTex.wrapS = THREE.RepeatWrapping;
      ledTex.repeat.set(2, 1);
      ledTextures.push(ledTex);

      const sideBoardGeo = track(new THREE.PlaneGeometry(14, 1.25));
      const sideBoardMat = track(
        new THREE.MeshStandardMaterial({
          map: ledTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: ledTex,
          emissiveIntensity: 0.85,
          roughness: 0.3,
          metalness: 0.12,
          side: THREE.DoubleSide,
        })
      );
      const sideBoardFrameGeo = track(new THREE.BoxGeometry(14.2, 1.35, 0.24));
      for (const side of [-1, 1]) {
        const frame = new THREE.Mesh(sideBoardFrameGeo, archHousingMat);
        frame.position.set(side * 11.1, 0.68, -1.9);
        ctx.scene.add(frame);

        const face = new THREE.Mesh(sideBoardGeo, sideBoardMat);
        face.position.set(side * 11.1, 0.68, -1.76);
        ctx.scene.add(face);
      }

      // 1d. Atmospheric Volumetric Spotlight Beams (grounded floodlight & tunnel shafts)
      const heroBeamGeo = track(new THREE.ConeGeometry(3.4, 16, 24, 1, true));
      const heroBeamMat = track(
        new THREE.MeshBasicMaterial({
          color: 0xe6f0ff,
          transparent: true,
          opacity: 0.055,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      beamMaterials.push(heroBeamMat);
      const heroBeam = new THREE.Mesh(heroBeamGeo, heroBeamMat);
      heroBeam.position.set(0, 7.8, 4.9);
      heroBeam.lookAt(0, 0.4, 2.4);
      heroBeam.rotateX(Math.PI / 2);
      ctx.scene.add(heroBeam);

      const accentBeamGeo = track(new THREE.ConeGeometry(2.6, 15, 20, 1, true));
      const primaryBeamMat = track(
        new THREE.MeshBasicMaterial({
          color: primary,
          transparent: true,
          opacity: 0.048,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      const secondaryBeamMat = track(
        new THREE.MeshBasicMaterial({
          color: secondary,
          transparent: true,
          opacity: 0.045,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      beamMaterials.push(primaryBeamMat, secondaryBeamMat);

      const leftBeam = new THREE.Mesh(accentBeamGeo, primaryBeamMat);
      leftBeam.position.set(-5.2, 7.2, 0.8);
      leftBeam.lookAt(0, 0.5, 2.5);
      leftBeam.rotateX(Math.PI / 2);
      ctx.scene.add(leftBeam);

      const rightBeam = new THREE.Mesh(accentBeamGeo, secondaryBeamMat);
      rightBeam.position.set(5.2, 7.2, 0.8);
      rightBeam.lookAt(0, 0.5, 2.5);
      rightBeam.rotateX(Math.PI / 2);
      ctx.scene.add(rightBeam);

      sampleWalkoutCamera(0, ctx.camera);

      // 2. Concurrent GLB Streaming: Stadium Bowl + Freestyle Unveiling Signing + Inflated PBR Match Ball
      const [stadiumRes, figureRes, ballRes] = await Promise.allSettled([
        loadFramedModel(STADIUM_GLB, ctx.renderer, 200),
        loadPresentationFigure(ctx.renderer, { mode: "signing_freestyle" }),
        loadInflatedFootball(ctx.renderer, 0.23),
      ]);
      if (ctx.aborted()) return;

      if (stadiumRes.status === "fulfilled") {
        const stadium = stadiumRes.value;
        stadium.position.y -= 0.08;
        ctx.scene.add(stadium);
      }

      if (ballRes.status === "fulfilled") {
        signingBall = ballRes.value;
        signingBall.position.set(0.35, 0.12, 2.75);
        ctx.scene.add(signingBall);
      } else {
        const fallbackBallGeo = track(new THREE.SphereGeometry(0.11, 16, 12));
        const fallbackBallMat = track(
          new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.05 })
        );
        signingBall = new THREE.Mesh(fallbackBallGeo, fallbackBallMat);
        signingBall.position.set(0.35, 0.12, 2.75);
        ctx.scene.add(signingBall);
      }

      if (figureRes.status === "fulfilled") {
        const { object, mixer, updateChoreography } = figureRes.value;
        object.position.set(0, 0.02, 2.4);
        ctx.scene.add(object);
        if (mixer) mixers.push(mixer);
        updateSigningChoreography = updateChoreography || null;
      }

      if (stadiumRes.status === "rejected" && figureRes.status === "rejected") {
        throw stadiumRes.reason;
      }
    },

    update(dt, elapsed) {
      mixers.forEach((m) => m.update(dt));
      updateSigningChoreography?.(elapsed, signingBall);
      if (camera) {
        camera.up.set(0, 1, 0);
        sampleWalkoutCamera(elapsed, camera);
      }
      for (const tex of ledTextures) {
        tex.offset.x = (tex.offset.x + dt * 0.055) % 1;
      }
      // Subtle atmospheric shimmer on volumetric spotlight cones
      beamMaterials.forEach((mat, idx) => {
        const base = idx === 0 ? 0.055 : 0.046;
        mat.opacity = base + Math.sin(elapsed * 1.4 + idx * 1.7) * 0.008;
      });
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
      ledTextures.length = 0;
      beamMaterials.length = 0;
    },
  };
}

export function TunnelWalkoutScene(props: GtexSceneRendererProps) {
  const [failed, setFailed] = useState(false);
  const clubName = props.clubName || props.subjectName || "GTEX";
  const subjectLabel = props.subjectLabel || props.subjectName || "NEW SIGNING";
  const shot = props.shot || props.sceneProps?.shot;
  const quality = props.activeQuality || QUALITY_PROFILES.high;

  const { mountRef } = useGtexWebGLHost({
    quality,
    enabled: !failed,
    revision: `tunnel_walkout|${clubName}|${subjectLabel}|${shot || ""}|${props.crestUrl || ""}|${props.primaryColor || ""}|${props.secondaryColor || ""}`,
    onUnavailable: (reason) => {
      if (reason === "context") return;
      setFailed(true);
      props.onPresentationFailure?.(reason);
    },
    onContextRestored: () => props.onPresentationRestored?.(),
    createController: () =>
      createTunnelWalkoutController({
        clubName,
        subjectLabel,
        primaryColor: props.primaryColor,
        secondaryColor: props.secondaryColor,
        crestUrl: props.crestUrl,
        shot,
      }),
  });

  if (isJsdomEnvironment()) {
    return (
      <div
        data-testid="tunnel-walkout-scene"
        data-scene-kind="walkout"
        data-club-name={clubName}
        data-subject-label={subjectLabel}
        data-shot={shot || "walkout"}
      />
    );
  }
  if (failed) return null;
  return (
    <div
      ref={mountRef}
      data-testid="tunnel-walkout-scene"
      data-scene-kind="walkout"
      data-club-name={clubName}
      className="h-full min-h-[320px] w-full"
    />
  );
}
