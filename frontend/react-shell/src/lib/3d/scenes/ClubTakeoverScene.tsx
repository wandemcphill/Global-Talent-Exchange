/**
 * Dedicated GTEX Club Takeover 3D Scene
 * Architectural stadium bowl + Club HQ + corner floodlight towers with integrated
 * stand fascia signage, pitch-side LED perimeter boards, center-circle crest projection,
 * night-match atmospheric lighting, and multi-shot cinematic camera choreography.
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
  CLUB_HQ_GLB,
  STADIUM_GLB,
  drawCrestOnBoard,
  loadFramedModel,
  paintIdentityBoard,
} from "../sceneKit";

export const FLOODLIGHT_TOWER_GLB = "/models/campus/floodlight_tower.glb";

interface CameraKeyframe {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
}

const TAKEOVER_CAMERA_KEYS: CameraKeyframe[] = [
  // Shot 1: Hero architectural approach past floodlights & Club HQ
  { t: 0, position: [122, 34, 118], target: [8, 12, 0] },
  // Shot 2: Glide over south stand into the illuminated bowl & center-circle crest
  { t: 6.5, position: [44, 46, 84], target: [0, 8, -10] },
  // Shot 3: Executive box panorama framing north-stand fascia & LED boards
  { t: 13, position: [-38, 32, 62], target: [0, 14, -28] },
  // Shot 4: Elevated three-quarter establishing vista of stadium + Club HQ
  { t: 19, position: [74, 62, 134], target: [12, 10, 4] },
  // Seamless loop back to hero approach
  { t: 24, position: [122, 34, 118], target: [8, 12, 0] },
];

function sampleCamera(elapsed: number, camera: THREE.PerspectiveCamera): void {
  const duration = TAKEOVER_CAMERA_KEYS[TAKEOVER_CAMERA_KEYS.length - 1].t;
  const time = elapsed % duration;
  let index = 0;
  while (index < TAKEOVER_CAMERA_KEYS.length - 1 && TAKEOVER_CAMERA_KEYS[index + 1].t < time) {
    index += 1;
  }
  const from = TAKEOVER_CAMERA_KEYS[index];
  const to = TAKEOVER_CAMERA_KEYS[Math.min(index + 1, TAKEOVER_CAMERA_KEYS.length - 1)];
  const span = Math.max(0.001, to.t - from.t);
  const linear = THREE.MathUtils.clamp((time - from.t) / span, 0, 1);
  // Smoothstep easing for broadcast-grade camera motion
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

function paintPerimeterLedCanvas(
  clubName: string,
  primary: string,
  secondary: string
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 128;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "")) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  g.fillStyle = "#08121e";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = primary;
  g.fillRect(0, 0, canvas.width, 10);
  g.fillStyle = secondary;
  g.fillRect(0, canvas.height - 8, canvas.width, 8);

  const label = `${(clubName || "GTEX").toUpperCase().slice(0, 20)}   ·   FOUNDING OWNERSHIP   ·   `;
  g.font = "700 42px sans-serif";
  g.fillStyle = "#f8fafc";
  g.fillText(label, 24, 78);
  g.fillStyle = secondary;
  g.fillText(label, 540, 78);
  return canvas;
}

function paintCenterCrestCanvas(
  clubName: string,
  primary: string,
  secondary: string
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "")) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  g.clearRect(0, 0, 512, 512);
  // Subtle illuminated outer pitch ring
  g.beginPath();
  g.arc(256, 256, 232, 0, Math.PI * 2);
  g.fillStyle = "rgba(8, 18, 30, 0.55)";
  g.fill();
  g.lineWidth = 10;
  g.strokeStyle = secondary;
  g.stroke();

  g.beginPath();
  g.arc(256, 256, 206, 0, Math.PI * 2);
  g.lineWidth = 4;
  g.strokeStyle = primary;
  g.stroke();

  // Monogram fallback until crest image loads
  const initials = (clubName || "GTEX")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
  g.fillStyle = "#f8fafc";
  g.font = "800 112px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(initials || "FC", 256, 260);
  return canvas;
}

export function createClubTakeoverController(identity: {
  clubName: string;
  primaryColor?: string;
  secondaryColor?: string;
  crestUrl?: string;
}): GtexSceneController {
  let camera: THREE.PerspectiveCamera | null = null;
  let lighting: StadiumEnvironmentLighting | null = null;
  const disposables: Array<{ dispose: () => void }> = [];
  const ledTextures: THREE.CanvasTexture[] = [];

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

      // Night-match atmosphere with architectural depth
      ctx.scene.background = new THREE.Color(0x060d17);
      ctx.scene.fog = new THREE.FogExp2(0x060d17, 0.0014);
      ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      ctx.renderer.toneMappingExposure = 1.18;

      // Base architectural lighting rig
      ctx.scene.add(new THREE.HemisphereLight(0xb8cde0, 0x0b1a14, 0.55));
      const keyLight = new THREE.DirectionalLight(0xfff4e4, 1.45);
      keyLight.position.set(48, 88, 36);
      keyLight.castShadow = ctx.quality.shadowsEnabled;
      if (ctx.quality.shadowsEnabled) {
        keyLight.shadow.mapSize.set(1024, 1024);
        keyLight.shadow.bias = -0.0005;
      }
      ctx.scene.add(keyLight);

      // Club-colored exterior architectural uplights
      const primaryWash = new THREE.PointLight(primary.getHex(), 10, 120);
      primaryWash.position.set(-42, 18, 48);
      ctx.scene.add(primaryWash);

      const secondaryWash = new THREE.PointLight(secondary.getHex(), 9, 120);
      secondaryWash.position.set(54, 18, 42);
      ctx.scene.add(secondaryWash);

      // PolyHaven night HDRI for realistic specular reflections on stadium roof & HQ glass
      if (ctx.quality.tier !== "low") {
        lighting = new StadiumEnvironmentLighting(ctx.renderer, ctx.scene, ctx.quality.tier);
        void lighting.loadPolyHaven("/textures/env/modern_buildings_night_2k.hdr", {
          background: false,
        });
        lighting.setIntensity(1.1);
      }

      // 1. Immediate First-Frame Architecture: Stadium Plaza, Integrated Fascia, LED Boards, Center Crest & Floodlight Beams
      const plazaGeo = track(new THREE.CircleGeometry(210, 64));
      const plazaMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x0d161f,
          roughness: 0.82,
          metalness: 0.12,
        })
      );
      const plaza = new THREE.Mesh(plazaGeo, plazaMat);
      plaza.rotation.x = -Math.PI / 2;
      plaza.position.y = -0.04;
      plaza.receiveShadow = true;
      ctx.scene.add(plaza);

      // Integrated North-Stand Roof Gantry Fascia (mounted on architecture, not floating in sky)
      const fasciaCanvas = paintIdentityBoard({
        clubName: identity.clubName,
        headline: "OFFICIAL FOUNDING OWNERSHIP CHARTER",
        primary: primaryHex,
        secondary: secondaryHex,
        width: 1024,
        height: 220,
      });
      const fasciaTex = track(new THREE.CanvasTexture(fasciaCanvas));
      fasciaTex.colorSpace = THREE.SRGBColorSpace;
      fasciaTex.anisotropy = 4;

      const gantryGroup = new THREE.Group();
      const housingGeo = track(new THREE.BoxGeometry(58, 12.6, 1.4));
      const housingMat = track(
        new THREE.MeshStandardMaterial({ color: 0x0b111a, roughness: 0.55, metalness: 0.7 })
      );
      const housing = new THREE.Mesh(housingGeo, housingMat);
      gantryGroup.add(housing);

      const fasciaFaceGeo = track(new THREE.PlaneGeometry(56, 11.4));
      const fasciaFaceMat = track(
        new THREE.MeshStandardMaterial({
          map: fasciaTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: fasciaTex,
          emissiveIntensity: 0.85,
          roughness: 0.35,
          metalness: 0.1,
        })
      );
      const fasciaFace = new THREE.Mesh(fasciaFaceGeo, fasciaFaceMat);
      fasciaFace.position.z = 0.75;
      gantryGroup.add(fasciaFace);

      // Structural support struts anchoring the gantry to the north stand roof
      const strutGeo = track(new THREE.BoxGeometry(1.1, 8, 1.1));
      for (const sx of [-22, 0, 22]) {
        const strut = new THREE.Mesh(strutGeo, housingMat);
        strut.position.set(sx, -8.5, -0.3);
        gantryGroup.add(strut);
      }

      gantryGroup.position.set(0, 31, -48);
      ctx.scene.add(gantryGroup);
      drawCrestOnBoard(fasciaCanvas, identity.crestUrl, fasciaTex);

      // Pitch-Side LED Perimeter Boards
      const ledCanvas = paintPerimeterLedCanvas(identity.clubName, primaryHex, secondaryHex);
      const ledTex = track(new THREE.CanvasTexture(ledCanvas));
      ledTex.colorSpace = THREE.SRGBColorSpace;
      ledTex.wrapS = THREE.RepeatWrapping;
      ledTex.repeat.set(3, 1);
      ledTextures.push(ledTex);

      const ledGeo = track(new THREE.PlaneGeometry(92, 1.8));
      const ledMat = track(
        new THREE.MeshStandardMaterial({
          map: ledTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: ledTex,
          emissiveIntensity: 0.9,
          roughness: 0.3,
          metalness: 0.1,
          side: THREE.DoubleSide,
        })
      );
      const northLed = new THREE.Mesh(ledGeo, ledMat);
      northLed.position.set(0, 1.1, -34);
      ctx.scene.add(northLed);

      const southLed = new THREE.Mesh(ledGeo, ledMat);
      southLed.position.set(0, 1.1, 34);
      southLed.rotation.y = Math.PI;
      ctx.scene.add(southLed);

      // Center-Circle Illuminated Club Crest Projection on Pitch
      const crestCanvas = paintCenterCrestCanvas(identity.clubName, primaryHex, secondaryHex);
      const crestTex = track(new THREE.CanvasTexture(crestCanvas));
      crestTex.colorSpace = THREE.SRGBColorSpace;
      if (identity.crestUrl && typeof Image !== "undefined") {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          const g = crestCanvas.getContext("2d");
          if (!g) return;
          g.clearRect(96, 96, 320, 320);
          g.drawImage(img, 116, 116, 280, 280);
          crestTex.needsUpdate = true;
        };
        img.src = identity.crestUrl;
      }
      const centerDiscGeo = track(new THREE.CircleGeometry(9.2, 48));
      const centerDiscMat = track(
        new THREE.MeshBasicMaterial({
          map: crestTex,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        })
      );
      const centerDisc = new THREE.Mesh(centerDiscGeo, centerDiscMat);
      centerDisc.rotation.x = -Math.PI / 2;
      centerDisc.position.y = 0.14;
      ctx.scene.add(centerDisc);

      // Four Corner Floodlights + Atmospheric Light Cones
      const towerPositions: Array<[number, number, number]> = [
        [-78, 0, -54],
        [78, 0, -54],
        [-78, 0, 54],
        [78, 0, 54],
      ];
      const coneGeo = track(new THREE.ConeGeometry(14, 72, 20, 1, true));
      const coneMat = track(
        new THREE.MeshBasicMaterial({
          color: 0xe6f0ff,
          transparent: true,
          opacity: 0.045,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );

      for (const [tx, , tz] of towerPositions) {
        const floodPoint = new THREE.PointLight(0xf3f7ff, 14, 150, 1.5);
        floodPoint.position.set(tx * 0.85, 42, tz * 0.85);
        ctx.scene.add(floodPoint);

        const beam = new THREE.Mesh(coneGeo, coneMat);
        beam.position.set(tx * 0.45, 22, tz * 0.45);
        beam.lookAt(0, 0, 0);
        beam.rotateX(Math.PI / 2);
        ctx.scene.add(beam);
      }

      sampleCamera(0, ctx.camera);

      // 2. Concurrent GLB Streaming: Stadium Bowl + Club HQ + Corner Floodlight Towers
      const [stadiumRes, hqRes, ...towerResults] = await Promise.allSettled([
        loadFramedModel(STADIUM_GLB, ctx.renderer, 200),
        loadFramedModel(CLUB_HQ_GLB, ctx.renderer, 38),
        ...towerPositions.map(() => loadFramedModel(FLOODLIGHT_TOWER_GLB, ctx.renderer, 46)),
      ]);
      if (ctx.aborted()) return;

      if (stadiumRes.status === "fulfilled") {
        ctx.scene.add(stadiumRes.value);
      } else {
        throw stadiumRes.reason;
      }

      if (hqRes.status === "fulfilled") {
        const clubHq = hqRes.value;
        clubHq.position.set(118, 0, 48);
        clubHq.rotation.y = -Math.PI * 0.35;
        ctx.scene.add(clubHq);
      }

      towerResults.forEach((res, idx) => {
        if (res.status !== "fulfilled") return;
        const [tx, ty, tz] = towerPositions[idx];
        const tower = res.value;
        tower.position.set(tx, ty, tz);
        tower.lookAt(0, 0, 0);
        ctx.scene.add(tower);
      });
    },

    update(dt, elapsed) {
      if (camera) {
        camera.up.set(0, 1, 0);
        sampleCamera(elapsed, camera);
      }
      // Subtle stadium LED ribbon scroll
      for (const tex of ledTextures) {
        tex.offset.x = (tex.offset.x + dt * 0.04) % 1;
      }
    },

    dispose() {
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
    },
  };
}

export function ClubTakeoverScene(props: GtexSceneRendererProps) {
  const [failed, setFailed] = useState(false);
  const clubName = props.clubName || props.subjectName || "GTEX";
  const quality = props.activeQuality || QUALITY_PROFILES.high;

  const { mountRef } = useGtexWebGLHost({
    quality,
    enabled: !failed,
    revision: `club_takeover|${clubName}|${props.crestUrl || ""}|${props.primaryColor || ""}|${props.secondaryColor || ""}`,
    onUnavailable: (reason) => {
      if (reason === "context") return;
      setFailed(true);
      props.onPresentationFailure?.(reason);
    },
    onContextRestored: () => props.onPresentationRestored?.(),
    createController: () =>
      createClubTakeoverController({
        clubName,
        primaryColor: props.primaryColor,
        secondaryColor: props.secondaryColor,
        crestUrl: props.crestUrl,
      }),
  });

  if (isJsdomEnvironment()) {
    return (
      <div
        data-testid="club-takeover-scene"
        data-scene-kind="takeover"
        data-club-name={clubName}
        data-shot={props.shot || "takeover"}
      />
    );
  }
  if (failed) return null;
  return (
    <div
      ref={mountRef}
      data-testid="club-takeover-scene"
      data-scene-kind="takeover"
      className="h-full min-h-[320px] w-full"
    />
  );
}
