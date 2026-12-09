/**
 * Dedicated GTEX Sponsorship Bowl 3D Scene
 * Serves `stadium_sponsor`, `new_ad_deal`, and `stadium_ad_display` with a commercial
 * broadcast bowl setup: immediate pitch-level broadcast floor plane, dual scrolling
 * pitch-side LED sponsor ribbons, integrated upper-tier commercial gantry screen
 * anchored on structural struts displaying sponsor partnership + club crest, concurrent
 * Stadium GLB streaming, calibrated night broadcast lighting (0.80 exposure), PolyHaven
 * night HDRI on non-low tiers, bowl-level commercial showcase camera choreography,
 * and responsive portrait FOV.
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
  paintIdentityBoard,
} from "../sceneKit";

export interface SponsorshipBowlIdentity {
  clubName: string;
  sponsorName?: string;
  subjectLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  crestUrl?: string;
}

interface CameraKeyframe {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
}

const SPONSORSHIP_CAMERA_KEYS: CameraKeyframe[] = [
  // Shot 1: Bowl-level broadcast three-quarter hero angle framing LED sponsor ribbons & gantry
  { t: 0, position: [34, 15, 44], target: [0, 9, -28] },
  // Shot 2: Low touchline tracking sweep gliding smoothly across the scrolling sponsor LED boards
  { t: 6.5, position: [-26, 9.5, 34], target: [4, 7.5, -32] },
  // Shot 3: Centered executive-tier commercial showcase framing the upper-tier gantry screen
  { t: 13.0, position: [0, 17, 50], target: [0, 13, -38] },
  // Shot 4: Wide broadcast bowl sweep uniting pitch, dual LED ribbons & commercial gantry
  { t: 19.0, position: [44, 20, 36], target: [-4, 8, -24] },
  // Seamless loop back to hero broadcast angle
  { t: 24.0, position: [34, 15, 44], target: [0, 9, -28] },
];

function sampleSponsorshipCamera(elapsed: number, camera: THREE.PerspectiveCamera): void {
  const duration = SPONSORSHIP_CAMERA_KEYS[SPONSORSHIP_CAMERA_KEYS.length - 1].t;
  const time = ((elapsed % duration) + duration) % duration;
  let index = 0;
  while (
    index < SPONSORSHIP_CAMERA_KEYS.length - 1 &&
    SPONSORSHIP_CAMERA_KEYS[index + 1].t < time
  ) {
    index += 1;
  }
  const from = SPONSORSHIP_CAMERA_KEYS[index];
  const to = SPONSORSHIP_CAMERA_KEYS[Math.min(index + 1, SPONSORSHIP_CAMERA_KEYS.length - 1)];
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

function applySponsorshipFov(camera: THREE.PerspectiveCamera, width: number, height: number): void {
  const aspect = width / Math.max(height, 1);
  camera.fov = aspect < 0.85 ? 58 : aspect < 1.15 ? 48 : 40;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}

function paintSponsorLedRibbonCanvas(
  sponsorLabel: string,
  clubName: string,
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

  const sponsorText = (sponsorLabel || "OFFICIAL PARTNER").toUpperCase().slice(0, 22);
  const clubText = (clubName || "GTEX").toUpperCase().slice(0, 18);
  g.font = "800 42px sans-serif";
  g.fillStyle = "#f8fafc";
  g.fillText(`${sponsorText}   ·   `, 24, 78);
  g.fillStyle = secondary;
  g.fillText(`${clubText}   ·   `, 548, 78);
  return canvas;
}

function paintBroadcastPitchCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  if (isJsdomEnvironment()) return canvas;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  const stripes = 8;
  const stripeH = canvas.height / stripes;
  for (let i = 0; i < stripes; i += 1) {
    g.fillStyle = i % 2 === 0 ? "#123b24" : "#17462b";
    g.fillRect(0, i * stripeH, canvas.width, stripeH);
  }
  return canvas;
}

export function createSponsorshipBowlController(
  identity: SponsorshipBowlIdentity
): GtexSceneController {
  let camera: THREE.PerspectiveCamera | null = null;
  let lighting: StadiumEnvironmentLighting | null = null;
  const disposables: Array<{ dispose: () => void }> = [];
  const ledRibbons: Array<{ texture: THREE.CanvasTexture; speed: number }> = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  return {
    async mount(ctx: GtexWebGLContext) {
      camera = ctx.camera;
      const clubName = identity.clubName || "GTEX";
      const sponsorLabel = identity.sponsorName || identity.subjectLabel || "OFFICIAL PARTNER";
      const primaryHex = identity.primaryColor || "#0f766e";
      const secondaryHex = identity.secondaryColor || "#d4a24c";
      const primary = new THREE.Color(primaryHex);
      const secondary = new THREE.Color(secondaryHex);

      // Calibrated night broadcast lighting (0.80 exposure, no blown-out walls)
      ctx.scene.background = new THREE.Color(0x050a12);
      ctx.scene.fog = new THREE.FogExp2(0x050a12, 0.0014);
      ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      ctx.renderer.toneMappingExposure = 0.8;

      ctx.scene.add(new THREE.HemisphereLight(0x7ea2c9, 0x0b1713, 0.36));

      const broadcastKey = new THREE.DirectionalLight(0xfff3e2, 0.92);
      broadcastKey.position.set(44, 88, 38);
      broadcastKey.castShadow = ctx.quality.shadowsEnabled;
      if (ctx.quality.shadowsEnabled) {
        broadcastKey.shadow.mapSize.set(1024, 1024);
        broadcastKey.shadow.bias = -0.0005;
      }
      ctx.scene.add(broadcastKey);

      // Controlled club-colored architectural accents (kept below clip threshold)
      const primaryWash = new THREE.PointLight(primary.getHex(), 2.6, 130, 1.8);
      primaryWash.position.set(-44, 22, 34);
      ctx.scene.add(primaryWash);

      const secondaryWash = new THREE.PointLight(secondary.getHex(), 2.2, 130, 1.8);
      secondaryWash.position.set(46, 20, 32);
      ctx.scene.add(secondaryWash);

      // PolyHaven night HDRI on non-low tiers for crisp broadcast reflections
      if (ctx.quality.tier !== "low") {
        lighting = new StadiumEnvironmentLighting(ctx.renderer, ctx.scene, ctx.quality.tier);
        void lighting.loadPolyHaven("/textures/env/modern_buildings_night_2k.hdr", {
          background: false,
        });
        lighting.setIntensity(0.52);
      }

      // 1. Immediate First-Frame Architecture:
      //    Pitch-Level Broadcast Floor Plane, Dual Scrolling LED Sponsor Ribbons &
      //    Integrated Upper-Tier Commercial Gantry Screen on Structural Struts
      const apronGeo = track(new THREE.CircleGeometry(210, 64));
      const apronMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x0a131c,
          roughness: 0.85,
          metalness: 0.1,
        })
      );
      const apron = new THREE.Mesh(apronGeo, apronMat);
      apron.rotation.x = -Math.PI / 2;
      apron.position.y = -0.05;
      apron.receiveShadow = true;
      ctx.scene.add(apron);

      const pitchCanvas = paintBroadcastPitchCanvas();
      const pitchTex = track(new THREE.CanvasTexture(pitchCanvas));
      pitchTex.colorSpace = THREE.SRGBColorSpace;
      pitchTex.wrapS = THREE.RepeatWrapping;
      pitchTex.wrapT = THREE.RepeatWrapping;
      pitchTex.repeat.set(8, 5);
      pitchTex.anisotropy = 4;

      const pitchGeo = track(new THREE.PlaneGeometry(106, 68));
      const pitchMat = track(
        new THREE.MeshStandardMaterial({
          map: pitchTex,
          roughness: 0.88,
          metalness: 0.02,
        })
      );
      const pitch = new THREE.Mesh(pitchGeo, pitchMat);
      pitch.rotation.x = -Math.PI / 2;
      pitch.position.y = 0.02;
      pitch.receiveShadow = true;
      ctx.scene.add(pitch);

      // Subtle pitch touchlines & center circle for broadcast grounding
      const lineMat = track(
        new THREE.MeshBasicMaterial({ color: 0xdde6e0, transparent: true, opacity: 0.72 })
      );
      const addPitchLine = (spanX: number, spanZ: number, x: number, z: number) => {
        const geo = track(new THREE.PlaneGeometry(spanX, spanZ));
        const mesh = new THREE.Mesh(geo, lineMat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 0.035, z);
        ctx.scene.add(mesh);
      };
      addPitchLine(96, 0.16, 0, -31);
      addPitchLine(96, 0.16, 0, 31);
      addPitchLine(0.16, 62, -48, 0);
      addPitchLine(0.16, 62, 48, 0);
      addPitchLine(0.16, 62, 0, 0);

      const centerRingGeo = track(new THREE.RingGeometry(8.9, 9.1, 48));
      const centerRing = new THREE.Mesh(centerRingGeo, lineMat);
      centerRing.rotation.x = -Math.PI / 2;
      centerRing.position.set(0, 0.036, 0);
      ctx.scene.add(centerRing);

      // Dual Scrolling Pitch-Side LED Sponsor Ribbons (North & South Touchlines)
      const ledCanvas = paintSponsorLedRibbonCanvas(
        sponsorLabel,
        clubName,
        primaryHex,
        secondaryHex
      );

      const northLedTex = track(new THREE.CanvasTexture(ledCanvas));
      northLedTex.colorSpace = THREE.SRGBColorSpace;
      northLedTex.wrapS = THREE.RepeatWrapping;
      northLedTex.repeat.set(3, 1);
      ledRibbons.push({ texture: northLedTex, speed: 0.055 });

      const southLedTex = track(new THREE.CanvasTexture(ledCanvas));
      southLedTex.colorSpace = THREE.SRGBColorSpace;
      southLedTex.wrapS = THREE.RepeatWrapping;
      southLedTex.repeat.set(3, 1);
      ledRibbons.push({ texture: southLedTex, speed: -0.055 });

      const ribbonBackingGeo = track(new THREE.BoxGeometry(96.4, 2.0, 0.4));
      const structureMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x0b111a,
          roughness: 0.52,
          metalness: 0.72,
        })
      );
      const ribbonFaceGeo = track(new THREE.PlaneGeometry(96, 1.8));

      const northLedMat = track(
        new THREE.MeshStandardMaterial({
          map: northLedTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: northLedTex,
          emissiveIntensity: 0.82,
          roughness: 0.3,
          metalness: 0.1,
          side: THREE.DoubleSide,
        })
      );
      const northBacking = new THREE.Mesh(ribbonBackingGeo, structureMat);
      northBacking.position.set(0, 1.0, -33.2);
      ctx.scene.add(northBacking);

      const northRibbon = new THREE.Mesh(ribbonFaceGeo, northLedMat);
      northRibbon.position.set(0, 1.05, -32.96);
      ctx.scene.add(northRibbon);

      const southLedMat = track(
        new THREE.MeshStandardMaterial({
          map: southLedTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: southLedTex,
          emissiveIntensity: 0.82,
          roughness: 0.3,
          metalness: 0.1,
          side: THREE.DoubleSide,
        })
      );
      const southBacking = new THREE.Mesh(ribbonBackingGeo, structureMat);
      southBacking.position.set(0, 1.0, 33.2);
      ctx.scene.add(southBacking);

      const southRibbon = new THREE.Mesh(ribbonFaceGeo, southLedMat);
      southRibbon.position.set(0, 1.05, 32.96);
      southRibbon.rotation.y = Math.PI;
      ctx.scene.add(southRibbon);

      // Integrated Upper-Tier Commercial Gantry Screen Anchored on Structural Struts
      const gantryCanvas = paintIdentityBoard({
        clubName,
        headline: sponsorLabel.toUpperCase(),
        primary: primaryHex,
        secondary: secondaryHex,
        width: 1024,
        height: 240,
      });
      const gantryTex = track(new THREE.CanvasTexture(gantryCanvas));
      gantryTex.colorSpace = THREE.SRGBColorSpace;
      gantryTex.anisotropy = 4;

      const gantryGroup = new THREE.Group();
      const gantryHousingGeo = track(new THREE.BoxGeometry(54, 12.2, 1.6));
      const gantryHousing = new THREE.Mesh(gantryHousingGeo, structureMat);
      gantryGroup.add(gantryHousing);

      const gantryTrimGeo = track(new THREE.BoxGeometry(54.8, 0.45, 1.85));
      const gantryTrimMat = track(
        new THREE.MeshStandardMaterial({
          color: secondary,
          roughness: 0.38,
          metalness: 0.65,
        })
      );
      const topTrim = new THREE.Mesh(gantryTrimGeo, gantryTrimMat);
      topTrim.position.set(0, 6.25, 0);
      gantryGroup.add(topTrim);

      const bottomTrim = new THREE.Mesh(gantryTrimGeo, gantryTrimMat);
      bottomTrim.position.set(0, -6.25, 0);
      gantryGroup.add(bottomTrim);

      const gantryFaceGeo = track(new THREE.PlaneGeometry(52, 11.2));
      const gantryFaceMat = track(
        new THREE.MeshStandardMaterial({
          map: gantryTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: gantryTex,
          emissiveIntensity: 0.78,
          roughness: 0.32,
          metalness: 0.1,
        })
      );
      const gantryFace = new THREE.Mesh(gantryFaceGeo, gantryFaceMat);
      gantryFace.position.z = 0.84;
      gantryGroup.add(gantryFace);

      // Vertical & angled structural support struts anchoring gantry to the north stand
      const strutGeo = track(new THREE.BoxGeometry(1.15, 10.5, 1.15));
      for (const sx of [-21, 0, 21]) {
        const strut = new THREE.Mesh(strutGeo, structureMat);
        strut.position.set(sx, -10.8, -0.4);
        gantryGroup.add(strut);
      }

      const crossBraceGeo = track(new THREE.BoxGeometry(44, 0.7, 0.7));
      const crossBrace = new THREE.Mesh(crossBraceGeo, structureMat);
      crossBrace.position.set(0, -9.2, -0.4);
      gantryGroup.add(crossBrace);

      gantryGroup.position.set(0, 18.5, -43);
      ctx.scene.add(gantryGroup);
      drawCrestOnBoard(gantryCanvas, identity.crestUrl, gantryTex);

      applySponsorshipFov(ctx.camera, ctx.width, ctx.height);
      sampleSponsorshipCamera(0, ctx.camera);

      // 2. Concurrent GLB Streaming: Stadium Bowl
      const [stadiumRes] = await Promise.allSettled([
        loadFramedModel(STADIUM_GLB, ctx.renderer, 200),
      ]);
      if (ctx.aborted()) return;

      if (stadiumRes.status === "fulfilled") {
        ctx.scene.add(stadiumRes.value);
      } else {
        throw stadiumRes.reason;
      }
    },

    resize(width, height) {
      if (!camera) return;
      applySponsorshipFov(camera, width, height);
    },

    update(dt, elapsed) {
      if (camera) {
        camera.up.set(0, 1, 0);
        sampleSponsorshipCamera(elapsed, camera);
      }
      for (const ribbon of ledRibbons) {
        ribbon.texture.offset.x = (ribbon.texture.offset.x + dt * ribbon.speed + 1) % 1;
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
      ledRibbons.length = 0;
    },
  };
}

export function SponsorshipBowlScene(props: GtexSceneRendererProps) {
  const [failed, setFailed] = useState(false);
  const clubName = props.clubName || props.subjectName || "GTEX";
  const sponsorName = props.sponsorName || props.subjectLabel || "OFFICIAL PARTNER";
  const quality = props.activeQuality || QUALITY_PROFILES.high;

  const { mountRef } = useGtexWebGLHost({
    quality,
    enabled: !failed,
    revision: `sponsorship_bowl|${props.sceneId}|${clubName}|${sponsorName}|${props.crestUrl || ""}|${props.primaryColor || ""}|${props.secondaryColor || ""}`,
    onUnavailable: (reason) => {
      if (reason === "context") return;
      setFailed(true);
      props.onPresentationFailure?.(reason);
    },
    onContextRestored: () => props.onPresentationRestored?.(),
    createController: () =>
      createSponsorshipBowlController({
        clubName,
        sponsorName,
        subjectLabel: props.subjectLabel,
        primaryColor: props.primaryColor,
        secondaryColor: props.secondaryColor,
        crestUrl: props.crestUrl,
      }),
  });

  if (isJsdomEnvironment()) {
    return (
      <div
        data-testid="sponsorship-bowl-scene"
        data-scene-kind="sponsorship"
        data-club-name={clubName}
        data-sponsor-name={sponsorName}
      />
    );
  }
  if (failed) return null;
  return (
    <div
      ref={mountRef}
      data-testid="sponsorship-bowl-scene"
      data-scene-kind="sponsorship"
      data-club-name={clubName}
      className="h-full min-h-[320px] w-full"
    />
  );
}
