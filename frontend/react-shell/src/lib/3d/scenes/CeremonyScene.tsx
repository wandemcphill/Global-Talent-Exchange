/**
 * Dedicated GTEX Ceremony & World Gala 3D Scene
 * Serves `world_gala`, `competition_final`, and `trophy_podium` with distinct
 * lighting, carpet/runway architecture, stepped obsidian-and-gold honours stage,
 * grounded stage backdrop with club crest, soft additive overhead spotlight cones,
 * concurrent trophy & stadium GLB streaming, and multi-shot smoothstep camera choreography.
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
  TROPHY_GLB,
  drawCrestOnBoard,
  loadFramedModel,
  paintIdentityBoard,
} from "../sceneKit";

export type CeremonySceneKind = "gala" | "ceremony";

export interface CeremonyIdentity {
  kind: CeremonySceneKind;
  clubName: string;
  subjectLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  crestUrl?: string;
  sceneId?: string;
}

interface CameraKeyframe {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
}

const GALA_CAMERA_KEYS: CameraKeyframe[] = [
  // Shot 1: Red-carpet approach looking toward the stepped obsidian-and-gold honours stage
  { t: 0, position: [0.6, 2.5, 16.5], target: [0, 2.3, -0.5] },
  // Shot 2: Intimate golden hero arc across the trophy plinth & honours backdrop
  { t: 6.5, position: [5.8, 3.1, 8.8], target: [0, 2.4, -0.6] },
  // Shot 3: Low-angle prestigious reveal framing silverware against the club crest wall
  { t: 13.0, position: [-5.2, 2.4, 8.4], target: [0, 2.5, -1.2] },
  // Shot 4: Elevated gala ballroom establishing vista with stadium bowl framing the night
  { t: 19.5, position: [12.5, 7.6, 19.5], target: [0, 2.2, -1.5] },
  // Seamless loop back to red-carpet approach
  { t: 25.0, position: [0.6, 2.5, 16.5], target: [0, 2.3, -0.5] },
];

const CEREMONY_CAMERA_KEYS: CameraKeyframe[] = [
  // Shot 1: Wide stadium podium establishing frame down the champion runway
  { t: 0, position: [15.5, 8.2, 22.0], target: [0, 2.4, -0.5] },
  // Shot 2: Champion runway glide approaching the stepped trophy plinth
  { t: 6.5, position: [2.2, 3.0, 11.8], target: [0, 2.4, -0.6] },
  // Shot 3: Hero three-quarter trophy & club honours wall showcase
  { t: 13.0, position: [-7.2, 3.6, 10.4], target: [0, 2.5, -1.0] },
  // Shot 4: Triumphant elevated bowl sweep framing the championship ceremony
  { t: 19.5, position: [-14.0, 9.4, 21.5], target: [0, 2.2, -1.5] },
  // Seamless loop back to stadium podium establishing frame
  { t: 25.0, position: [15.5, 8.2, 22.0], target: [0, 2.4, -0.5] },
];

function sampleCeremonyCamera(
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

function applyCeremonyFov(camera: THREE.PerspectiveCamera, width: number, height: number): void {
  const aspect = width / Math.max(height, 1);
  camera.fov = aspect < 0.85 ? 56 : aspect < 1.15 ? 46 : 38;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}

function fitCeremonyShadow(light: THREE.DirectionalLight): void {
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.0005;
  light.shadow.normalBias = 0.03;
  const cam = light.shadow.camera as THREE.OrthographicCamera;
  cam.left = -18;
  cam.right = 18;
  cam.top = 18;
  cam.bottom = -18;
  cam.near = 1;
  cam.far = 90;
  cam.updateProjectionMatrix();
}

/**
 * Procedural gold championship cup. The GLB supplied for the honours plinth is a
 * bare plinth with no trophy geometry, so the cup is built here, lathed from a
 * single profile with a physical gold material and a club-coloured band.
 */
function buildGoldTrophyCup(
  bandHex: number,
  track: <T extends { dispose: () => void }>(item: T) => T
): THREE.Group {
  const group = new THREE.Group();
  const goldMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xd9a441,
      metalness: 1,
      roughness: 0.24,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
    })
  );
  const bandMat = track(
    new THREE.MeshStandardMaterial({
      color: bandHex,
      emissive: bandHex,
      emissiveIntensity: 0.5,
      roughness: 0.35,
      metalness: 0.3,
    })
  );

  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.34, 0.0),
    new THREE.Vector2(0.36, 0.05),
    new THREE.Vector2(0.3, 0.1),
    new THREE.Vector2(0.1, 0.16),
    new THREE.Vector2(0.08, 0.22),
    new THREE.Vector2(0.08, 0.52),
    new THREE.Vector2(0.16, 0.58),
    new THREE.Vector2(0.3, 0.7),
    new THREE.Vector2(0.46, 0.98),
    new THREE.Vector2(0.5, 1.2),
    new THREE.Vector2(0.5, 1.32),
    new THREE.Vector2(0.44, 1.4),
    new THREE.Vector2(0.0, 1.4),
  ];
  const bodyGeo = track(new THREE.LatheGeometry(profile, 64));
  group.add(new THREE.Mesh(bodyGeo, goldMat));

  const bandGeo = track(new THREE.TorusGeometry(0.49, 0.025, 12, 72));
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 1.0;
  group.add(band);

  const handleGeo = track(new THREE.TorusGeometry(0.2, 0.034, 14, 36));
  for (const side of [-1, 1]) {
    const handle = new THREE.Mesh(handleGeo, goldMat);
    handle.position.set(side * 0.5, 0.98, 0);
    handle.rotation.y = Math.PI / 2;
    group.add(handle);
  }

  return group;
}

export function createCeremonyController(identity: CeremonyIdentity): GtexSceneController {
  const isGala = identity.kind === "gala" || identity.sceneId === "world_gala";
  const keys = isGala ? GALA_CAMERA_KEYS : CEREMONY_CAMERA_KEYS;
  let camera: THREE.PerspectiveCamera | null = null;
  let lighting: StadiumEnvironmentLighting | null = null;
  let trophyGroup: THREE.Object3D | null = null;
  let trophyCup: THREE.Object3D | null = null;
  const disposables: Array<{ dispose: () => void }> = [];
  const beamMaterials: THREE.MeshBasicMaterial[] = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  return {
    async mount(ctx: GtexWebGLContext) {
      camera = ctx.camera;
      const clubName = identity.clubName || "GTEX";
      const subjectLabel =
        identity.subjectLabel || (isGala ? "WORLD GALA HONOURS" : "CHAMPIONSHIP PODIUM");
      const primaryHex = identity.primaryColor || "#0f766e";
      const secondaryHex = identity.secondaryColor || "#d4a24c";
      const primary = new THREE.Color(primaryHex);
      const secondary = new THREE.Color(secondaryHex);
      const goldHex = 0xd4a24c;

      // Calibrated nocturnal ceremony atmosphere (0.82–0.95 exposure, no blown-out whites)
      const bgHex = isGala ? 0x06050c : 0x050b14;
      ctx.scene.background = new THREE.Color(bgHex);
      ctx.scene.fog = new THREE.FogExp2(bgHex, isGala ? 0.0048 : 0.0036);
      ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      ctx.renderer.toneMappingExposure = isGala ? 0.86 : 0.9;

      // Balanced ceremonial lighting rig
      ctx.scene.add(
        new THREE.HemisphereLight(
          isGala ? 0xcbb89d : 0x9bb8d8,
          isGala ? 0x160c12 : 0x0c1a14,
          isGala ? 0.38 : 0.42
        )
      );

      const keyLight = new THREE.DirectionalLight(0xfff1dc, isGala ? 1.15 : 1.25);
      keyLight.position.set(14, 34, 22);
      if (ctx.quality.shadowsEnabled) {
        fitCeremonyShadow(keyLight);
      }
      ctx.scene.add(keyLight);

      // Warm overhead hero spotlight focused on the trophy plinth
      const trophySpot = new THREE.SpotLight(
        isGala ? 0xffe8b6 : 0xfff5e0,
        isGala ? 18 : 16,
        46,
        Math.PI / 5.5,
        0.55,
        1.4
      );
      trophySpot.position.set(0, 14.5, 6.2);
      trophySpot.target.position.set(0, 1.8, 0);
      ctx.scene.add(trophySpot);
      ctx.scene.add(trophySpot.target);

      // Flanking architectural uplights
      const leftWash = new THREE.PointLight(isGala ? goldHex : primary.getHex(), 5.5, 42, 1.6);
      leftWash.position.set(-7.5, 4.2, 4.5);
      ctx.scene.add(leftWash);

      const rightWash = new THREE.PointLight(
        isGala ? 0x8f1d32 : secondary.getHex(),
        5.0,
        42,
        1.6
      );
      rightWash.position.set(7.5, 4.2, 4.5);
      ctx.scene.add(rightWash);

      // PolyHaven night HDRI reflections on non-low tiers
      if (ctx.quality.tier !== "low") {
        lighting = new StadiumEnvironmentLighting(ctx.renderer, ctx.scene, ctx.quality.tier);
        void lighting.loadPolyHaven("/textures/env/modern_buildings_night_2k.hdr", {
          background: false,
        });
        lighting.setIntensity(isGala ? 0.65 : 0.72);
      }

      // 1. Immediate First-Frame Architecture
      // 1a. Grounded Ceremony Plaza Floor
      const plazaGeo = track(new THREE.CircleGeometry(140, 64));
      const plazaMat = track(
        new THREE.MeshStandardMaterial({
          color: isGala ? 0x0a0910 : 0x0c161d,
          roughness: 0.78,
          metalness: 0.16,
        })
      );
      const plaza = new THREE.Mesh(plazaGeo, plazaMat);
      plaza.rotation.x = -Math.PI / 2;
      plaza.position.y = -0.02;
      plaza.receiveShadow = true;
      ctx.scene.add(plaza);

      // 1b. Stepped Obsidian-and-Gold Honours Stage & Podium Plinth
      const obsidianMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x0b0e16,
          roughness: 0.34,
          metalness: 0.56,
        })
      );
      const goldTrimMat = track(
        new THREE.MeshStandardMaterial({
          color: goldHex,
          roughness: 0.26,
          metalness: 0.86,
        })
      );
      const accentTrimMat = track(
        new THREE.MeshStandardMaterial({
          color: isGala ? goldHex : primary,
          emissive: isGala ? new THREE.Color(goldHex) : primary,
          emissiveIntensity: 0.45,
          roughness: 0.32,
          metalness: 0.45,
        })
      );

      const stageGroup = new THREE.Group();

      // Lower step deck
      const baseDeckGeo = track(new THREE.BoxGeometry(16.4, 0.42, 11.4));
      const baseDeck = new THREE.Mesh(baseDeckGeo, obsidianMat);
      baseDeck.position.set(0, 0.21, -0.4);
      baseDeck.receiveShadow = true;
      stageGroup.add(baseDeck);

      const baseTrimGeo = track(new THREE.BoxGeometry(16.56, 0.08, 11.56));
      const baseTrim = new THREE.Mesh(baseTrimGeo, goldTrimMat);
      baseTrim.position.set(0, 0.42, -0.4);
      stageGroup.add(baseTrim);

      // Upper honours deck
      const upperDeckGeo = track(new THREE.BoxGeometry(11.8, 0.38, 7.8));
      const upperDeck = new THREE.Mesh(upperDeckGeo, obsidianMat);
      upperDeck.position.set(0, 0.61, -0.8);
      upperDeck.receiveShadow = true;
      stageGroup.add(upperDeck);

      const upperTrimGeo = track(new THREE.BoxGeometry(11.96, 0.08, 7.96));
      const upperTrim = new THREE.Mesh(upperTrimGeo, goldTrimMat);
      upperTrim.position.set(0, 0.8, -0.8);
      stageGroup.add(upperTrim);

      // Central trophy podium plinth
      const plinthGeo = track(new THREE.CylinderGeometry(1.55, 1.98, 0.92, 32));
      const plinth = new THREE.Mesh(plinthGeo, obsidianMat);
      plinth.position.set(0, 1.26, 0);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      stageGroup.add(plinth);

      const plinthCapGeo = track(new THREE.CylinderGeometry(1.64, 1.64, 0.08, 32));
      const plinthCap = new THREE.Mesh(plinthCapGeo, goldTrimMat);
      plinthCap.position.set(0, 1.72, 0);
      stageGroup.add(plinthCap);

      const plinthBandGeo = track(new THREE.CylinderGeometry(1.78, 1.84, 0.09, 32));
      const plinthBand = new THREE.Mesh(plinthBandGeo, accentTrimMat);
      plinthBand.position.set(0, 1.15, 0);
      stageGroup.add(plinthBand);

      // Flanking architectural honours pillars anchored to the stage deck
      const pillarGeo = track(new THREE.BoxGeometry(0.75, 5.4, 0.75));
      const pillarCapGeo = track(new THREE.BoxGeometry(0.92, 0.16, 0.92));
      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(pillarGeo, obsidianMat);
        pillar.position.set(side * 6.4, 3.12, -3.6);
        pillar.castShadow = true;
        stageGroup.add(pillar);

        const cap = new THREE.Mesh(pillarCapGeo, goldTrimMat);
        cap.position.set(side * 6.4, 5.88, -3.6);
        stageGroup.add(cap);
      }

      ctx.scene.add(stageGroup);

      // 1c. Red-Carpet Approach Aisle (world_gala) or Club-Colored Champion Runway (competition/podium)
      const aisleGeo = track(new THREE.PlaneGeometry(4.4, 21.0));
      const aisleMat = track(
        new THREE.MeshStandardMaterial({
          color: isGala ? 0x6e0e1e : primary,
          roughness: isGala ? 0.88 : 0.65,
          metalness: isGala ? 0.04 : 0.16,
        })
      );
      const aisle = new THREE.Mesh(aisleGeo, aisleMat);
      aisle.rotation.x = -Math.PI / 2;
      aisle.position.set(0, 0.015, 15.6);
      aisle.receiveShadow = true;
      ctx.scene.add(aisle);

      const runnerRailGeo = track(new THREE.BoxGeometry(0.14, 0.06, 21.0));
      const runnerRailMat = track(
        isGala
          ? new THREE.MeshStandardMaterial({
              color: goldHex,
              roughness: 0.28,
              metalness: 0.85,
            })
          : new THREE.MeshStandardMaterial({
              color: secondary,
              emissive: secondary,
              emissiveIntensity: 0.85,
              roughness: 0.3,
              metalness: 0.25,
            })
      );
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(runnerRailGeo, runnerRailMat);
        rail.position.set(side * 2.25, 0.035, 15.6);
        ctx.scene.add(rail);
      }

      // Stanchion bollards lining the approach aisle
      const bollardGeo = track(new THREE.CylinderGeometry(0.06, 0.09, 0.92, 12));
      const bollardTopGeo = track(new THREE.SphereGeometry(0.09, 12, 12));
      for (const side of [-1, 1]) {
        for (const zPos of [7.5, 11.5, 15.5, 19.5]) {
          const post = new THREE.Mesh(bollardGeo, obsidianMat);
          post.position.set(side * 2.55, 0.46, zPos);
          ctx.scene.add(post);

          const finial = new THREE.Mesh(bollardTopGeo, goldTrimMat);
          finial.position.set(side * 2.55, 0.95, zPos);
          ctx.scene.add(finial);
        }
      }

      // 1d. Grounded Architectural Stage Backdrop displaying clubName + subjectLabel + crest
      const boardCanvas = paintIdentityBoard({
        clubName,
        headline: subjectLabel.toUpperCase(),
        primary: isGala ? "#7c1528" : primaryHex,
        secondary: isGala ? "#d4a24c" : secondaryHex,
        width: 1024,
        height: 256,
      });
      const boardTex = track(new THREE.CanvasTexture(boardCanvas));
      boardTex.colorSpace = THREE.SRGBColorSpace;
      boardTex.anisotropy = 4;

      const backdropGroup = new THREE.Group();
      const backdropFrameGeo = track(new THREE.BoxGeometry(11.4, 3.6, 0.55));
      const backdropFrame = new THREE.Mesh(backdropFrameGeo, obsidianMat);
      backdropFrame.position.set(0, 3.55, -4.45);
      backdropGroup.add(backdropFrame);

      const backdropTrimGeo = track(new THREE.BoxGeometry(11.6, 0.12, 0.62));
      const topTrim = new THREE.Mesh(backdropTrimGeo, goldTrimMat);
      topTrim.position.set(0, 5.4, -4.45);
      backdropGroup.add(topTrim);

      // Grounded structural columns anchoring the backdrop firmly onto the upper stage deck
      const supportColGeo = track(new THREE.BoxGeometry(0.65, 1.9, 0.65));
      for (const sx of [-4.8, 0, 4.8]) {
        const col = new THREE.Mesh(supportColGeo, obsidianMat);
        col.position.set(sx, 1.45, -4.45);
        backdropGroup.add(col);
      }

      const backdropFaceGeo = track(new THREE.PlaneGeometry(10.8, 2.7));
      const backdropFaceMat = track(
        new THREE.MeshStandardMaterial({
          map: boardTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: boardTex,
          emissiveIntensity: 0.72,
          roughness: 0.36,
          metalness: 0.12,
        })
      );
      const backdropFace = new THREE.Mesh(backdropFaceGeo, backdropFaceMat);
      backdropFace.position.set(0, 3.55, -4.16);
      backdropGroup.add(backdropFace);

      ctx.scene.add(backdropGroup);
      drawCrestOnBoard(boardCanvas, identity.crestUrl, boardTex);

      // 1e. Soft Additive Overhead Ceremonial Spotlight Cones
      const centerConeGeo = track(new THREE.ConeGeometry(3.2, 15.5, 24, 1, true));
      const centerConeMat = track(
        new THREE.MeshBasicMaterial({
          color: isGala ? 0xffe4a8 : 0xe8f0ff,
          transparent: true,
          opacity: 0.044,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      beamMaterials.push(centerConeMat);
      const centerCone = new THREE.Mesh(centerConeGeo, centerConeMat);
      centerCone.position.set(0, 8.4, 1.2);
      centerCone.lookAt(0, 1.2, 0);
      centerCone.rotateX(Math.PI / 2);
      ctx.scene.add(centerCone);

      const flankConeGeo = track(new THREE.ConeGeometry(2.4, 15.0, 20, 1, true));
      const leftConeMat = track(
        new THREE.MeshBasicMaterial({
          color: isGala ? goldHex : primary,
          transparent: true,
          opacity: 0.036,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      const rightConeMat = track(
        new THREE.MeshBasicMaterial({
          color: isGala ? 0xc0394f : secondary,
          transparent: true,
          opacity: 0.034,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      beamMaterials.push(leftConeMat, rightConeMat);

      const leftCone = new THREE.Mesh(flankConeGeo, leftConeMat);
      leftCone.position.set(-5.8, 8.0, 1.4);
      leftCone.lookAt(0, 1.4, -0.4);
      leftCone.rotateX(Math.PI / 2);
      ctx.scene.add(leftCone);

      const rightCone = new THREE.Mesh(flankConeGeo, rightConeMat);
      rightCone.position.set(5.8, 8.0, 1.4);
      rightCone.lookAt(0, 1.4, -0.4);
      rightCone.rotateX(Math.PI / 2);
      ctx.scene.add(rightCone);

      applyCeremonyFov(ctx.camera, ctx.width, ctx.height);
      sampleCeremonyCamera(keys, 0, ctx.camera);

      // 2. Concurrent GLB Streaming: Trophy Plinth + Background Stadium Bowl
      const [trophyRes, stadiumRes] = await Promise.allSettled([
        loadFramedModel(TROPHY_GLB, ctx.renderer, isGala ? 3.1 : 3.6),
        loadFramedModel(STADIUM_GLB, ctx.renderer, 200),
      ]);
      if (ctx.aborted()) return;

      if (trophyRes.status === "fulfilled") {
        trophyGroup = trophyRes.value;
        trophyGroup.position.set(0, 1.76, 0);
        ctx.scene.add(trophyGroup);

        // Seat the gold cup on top of the loaded plinth, centred on its footprint.
        trophyGroup.updateMatrixWorld(true);
        const plinthBox = new THREE.Box3().setFromObject(trophyGroup);
        const cup = buildGoldTrophyCup(isGala ? 0xd4a24c : primary.getHex(), track);
        const centre = plinthBox.getCenter(new THREE.Vector3());
        cup.position.set(centre.x, plinthBox.max.y, centre.z);
        cup.scale.setScalar(1.45);
        ctx.scene.add(cup);
        trophyCup = cup;
      }

      if (stadiumRes.status === "fulfilled") {
        const stadium = stadiumRes.value;
        stadium.position.set(0, -0.1, -14);
        ctx.scene.add(stadium);
      }

      if (trophyRes.status === "rejected" && stadiumRes.status === "rejected") {
        throw trophyRes.reason;
      }
    },

    resize(width, height) {
      if (!camera) return;
      applyCeremonyFov(camera, width, height);
    },

    update(dt, elapsed) {
      if (camera) {
        camera.up.set(0, 1, 0);
        sampleCeremonyCamera(keys, elapsed, camera);
      }
      if (trophyGroup) {
        trophyGroup.rotation.y += dt * 0.28;
      }
      if (trophyCup) {
        trophyCup.rotation.y += dt * 0.28;
      }
      beamMaterials.forEach((mat, idx) => {
        const base = idx === 0 ? 0.044 : 0.035;
        mat.opacity = base + Math.sin(elapsed * 1.15 + idx * 1.8) * 0.006;
      });
    },

    dispose() {
      lighting?.dispose();
      lighting = null;
      trophyGroup = null;
      trophyCup = null;
      for (const item of disposables) {
        try {
          item.dispose();
        } catch {
          // Ignore already-disposed resources.
        }
      }
      disposables.length = 0;
      beamMaterials.length = 0;
    },
  };
}

export function CeremonyScene(props: GtexSceneRendererProps) {
  const [failed, setFailed] = useState(false);
  const kind: CeremonySceneKind = props.sceneId === "world_gala" ? "gala" : "ceremony";
  const clubName = props.clubName || props.subjectName || "GTEX";
  const subjectLabel =
    props.subjectLabel ||
    props.subjectName ||
    (kind === "gala" ? "WORLD GALA HONOURS" : "CHAMPIONSHIP PODIUM");
  const quality = props.activeQuality || QUALITY_PROFILES.high;

  const { mountRef } = useGtexWebGLHost({
    quality,
    enabled: !failed,
    revision: `ceremony|${kind}|${props.sceneId}|${clubName}|${subjectLabel}|${props.crestUrl || ""}|${props.primaryColor || ""}|${props.secondaryColor || ""}`,
    onUnavailable: (reason) => {
      if (reason === "context") return;
      setFailed(true);
      props.onPresentationFailure?.(reason);
    },
    onContextRestored: () => props.onPresentationRestored?.(),
    createController: () =>
      createCeremonyController({
        kind,
        sceneId: props.sceneId,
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
        data-testid="ceremony-scene"
        data-scene-kind={kind}
        data-club-name={clubName}
        data-subject-label={subjectLabel}
        data-shot={props.shot || kind}
      />
    );
  }
  if (failed) return null;
  return (
    <div
      ref={mountRef}
      data-testid="ceremony-scene"
      data-scene-kind={kind}
      data-club-name={clubName}
      className="h-full min-h-[320px] w-full"
    />
  );
}
