/**
 * Dedicated GTEX Stadium Campus 3D Scene
 * Serves `facility_upgrade` with a master-planned football campus:
 * immediate architectural concourse/plaza, landscaped avenues, club-colored perimeter
 * lighting bollards, grounded entrance monument sign with club crest, concurrent GLB
 * streaming for Stadium, Club HQ, Elite Academy Complex & Training Pitch, golden-hour
 * twilight lighting (0.86 exposure), PolyHaven HDRI on non-low tiers, elevated campus
 * flyover camera choreography, and responsive portrait FOV.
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
  CLUB_HQ_GLB,
  STADIUM_GLB,
  TRAINING_PITCH_GLB,
  drawCrestOnBoard,
  loadFramedModel,
  paintIdentityBoard,
} from "../sceneKit";

export interface StadiumCampusIdentity {
  clubName: string;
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

const CAMPUS_FLYOVER_KEYS: CameraKeyframe[] = [
  // Shot 1: Elevated architectural arrival framing entrance monument, concourse, stadium & campus wings
  { t: 0, position: [96, 56, 162], target: [0, 10, 6] },
  // Shot 2: Smooth glide along the central landscaped avenue toward the monument & Club HQ
  { t: 7.0, position: [44, 28, 132], target: [22, 8, 12] },
  // Shot 3: West-wing architectural flyover showcasing Elite Academy Complex & Training Pitch
  { t: 14.0, position: [-98, 44, 136], target: [-24, 8, 14] },
  // Shot 4: High master-plan panoramic vista of the complete football campus
  { t: 21.0, position: [14, 86, 188], target: [0, 8, 10] },
  // Seamless loop back to elevated arrival
  { t: 27.0, position: [96, 56, 162], target: [0, 10, 6] },
];

function sampleCampusCamera(elapsed: number, camera: THREE.PerspectiveCamera): void {
  const duration = CAMPUS_FLYOVER_KEYS[CAMPUS_FLYOVER_KEYS.length - 1].t;
  const time = ((elapsed % duration) + duration) % duration;
  let index = 0;
  while (index < CAMPUS_FLYOVER_KEYS.length - 1 && CAMPUS_FLYOVER_KEYS[index + 1].t < time) {
    index += 1;
  }
  const from = CAMPUS_FLYOVER_KEYS[index];
  const to = CAMPUS_FLYOVER_KEYS[Math.min(index + 1, CAMPUS_FLYOVER_KEYS.length - 1)];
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

function applyCampusFov(camera: THREE.PerspectiveCamera, width: number, height: number): void {
  const aspect = width / Math.max(height, 1);
  camera.fov = aspect < 0.85 ? 58 : aspect < 1.15 ? 48 : 40;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}

function fitGoldenHourShadow(light: THREE.DirectionalLight): void {
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.bias = -0.0005;
  light.shadow.normalBias = 0.04;
  const cam = light.shadow.camera as THREE.OrthographicCamera;
  cam.left = -160;
  cam.right = 160;
  cam.top = 160;
  cam.bottom = -160;
  cam.near = 10;
  cam.far = 360;
  cam.updateProjectionMatrix();
}

export function createStadiumCampusController(
  identity: StadiumCampusIdentity
): GtexSceneController {
  let camera: THREE.PerspectiveCamera | null = null;
  let lighting: StadiumEnvironmentLighting | null = null;
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  return {
    async mount(ctx: GtexWebGLContext) {
      camera = ctx.camera;
      const clubName = identity.clubName || "GTEX";
      const subjectLabel = identity.subjectLabel || "CLUB CAMPUS";
      const primaryHex = identity.primaryColor || "#0f766e";
      const secondaryHex = identity.secondaryColor || "#d4a24c";
      const primary = new THREE.Color(primaryHex);
      const secondary = new THREE.Color(secondaryHex);

      // Golden-hour / twilight architectural atmosphere with calibrated exposure (0.86)
      ctx.scene.background = new THREE.Color(0x131d2e);
      ctx.scene.fog = new THREE.FogExp2(0x162234, 0.00115);
      ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      ctx.renderer.toneMappingExposure = 0.86;

      // Golden-hour sun key + twilight sky hemisphere + subtle dusk fill
      ctx.scene.add(new THREE.HemisphereLight(0x89a8d4, 0x1c2822, 0.48));

      const goldenKey = new THREE.DirectionalLight(0xffcfa0, 1.35);
      goldenKey.position.set(95, 58, 68);
      if (ctx.quality.shadowsEnabled) {
        fitGoldenHourShadow(goldenKey);
      }
      ctx.scene.add(goldenKey);

      const twilightFill = new THREE.DirectionalLight(0x7ea6dc, 0.28);
      twilightFill.position.set(-80, 44, -60);
      ctx.scene.add(twilightFill);

      // Subtle architectural uplights on the entrance plaza
      const plazaPrimaryLight = new THREE.PointLight(primary.getHex(), 2.4, 110, 1.8);
      plazaPrimaryLight.position.set(-28, 12, 88);
      ctx.scene.add(plazaPrimaryLight);

      const plazaSecondaryLight = new THREE.PointLight(secondary.getHex(), 2.2, 110, 1.8);
      plazaSecondaryLight.position.set(28, 12, 88);
      ctx.scene.add(plazaSecondaryLight);

      // PolyHaven HDRI on non-low tiers for architectural glass & concrete reflections
      if (ctx.quality.tier !== "low") {
        lighting = new StadiumEnvironmentLighting(ctx.renderer, ctx.scene, ctx.quality.tier);
        void lighting.loadPolyHaven("/textures/env/stadium_01_1k.hdr", {
          background: false,
        });
        lighting.setIntensity(0.62);
      }

      // 1. Immediate First-Frame Architecture: Master-Plan Concourse, Landscaped Avenues,
      //    Club-Colored Perimeter Lighting Bollards & Grounded Entrance Monument Sign
      const terrainGeo = track(new THREE.CircleGeometry(280, 72));
      const terrainMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x172920,
          roughness: 0.92,
          metalness: 0.04,
        })
      );
      const terrain = new THREE.Mesh(terrainGeo, terrainMat);
      terrain.rotation.x = -Math.PI / 2;
      terrain.position.y = -0.08;
      terrain.receiveShadow = true;
      ctx.scene.add(terrain);

      // Architectural paved master-plan concourse / central plaza
      const concourseGeo = track(new THREE.CircleGeometry(148, 64));
      const concourseMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x202934,
          roughness: 0.78,
          metalness: 0.12,
        })
      );
      const concourse = new THREE.Mesh(concourseGeo, concourseMat);
      concourse.rotation.x = -Math.PI / 2;
      concourse.position.set(0, -0.02, 12);
      concourse.receiveShadow = true;
      ctx.scene.add(concourse);

      // Ceremonial entrance plaza inlay & club-colored architectural trim ring
      const arrivalPlazaGeo = track(new THREE.CircleGeometry(28, 48));
      const arrivalPlazaMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x2a3442,
          roughness: 0.72,
          metalness: 0.16,
        })
      );
      const arrivalPlaza = new THREE.Mesh(arrivalPlazaGeo, arrivalPlazaMat);
      arrivalPlaza.rotation.x = -Math.PI / 2;
      arrivalPlaza.position.set(0, 0.02, 92);
      arrivalPlaza.receiveShadow = true;
      ctx.scene.add(arrivalPlaza);

      const plazaRingGeo = track(new THREE.RingGeometry(27.2, 28.4, 64));
      const plazaRingMat = track(
        new THREE.MeshStandardMaterial({
          color: secondary,
          emissive: secondary,
          emissiveIntensity: 0.25,
          roughness: 0.45,
          metalness: 0.4,
        })
      );
      const plazaRing = new THREE.Mesh(plazaRingGeo, plazaRingMat);
      plazaRing.rotation.x = -Math.PI / 2;
      plazaRing.position.set(0, 0.04, 92);
      ctx.scene.add(plazaRing);

      // Landscaped avenues connecting Stadium, Club HQ, Elite Academy & Training Pitch
      const avenueMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x2c3643,
          roughness: 0.75,
          metalness: 0.1,
        })
      );
      const medianTurfMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x214a2f,
          roughness: 0.88,
          metalness: 0.02,
        })
      );

      const addAvenue = (
        length: number,
        width: number,
        x: number,
        z: number,
        rotY: number
      ) => {
        const roadGeo = track(new THREE.PlaneGeometry(width, length));
        const road = new THREE.Mesh(roadGeo, avenueMat);
        road.rotation.x = -Math.PI / 2;
        road.rotation.z = rotY;
        road.position.set(x, 0.01, z);
        road.receiveShadow = true;
        ctx.scene.add(road);

        // Flanking landscaped grass medians
        const medianGeo = track(new THREE.BoxGeometry(3.2, 0.26, length * 0.86));
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        for (const side of [-1, 1]) {
          const offset = side * (width * 0.5 + 2.4);
          const median = new THREE.Mesh(medianGeo, medianTurfMat);
          median.position.set(x + offset * cos, 0.13, z - offset * sin);
          median.rotation.y = rotY;
          median.receiveShadow = true;
          ctx.scene.add(median);
        }
      };

      // Main South-North Ceremonial Boulevard
      addAvenue(112, 16, 0, 108, 0);
      // East Avenue to Club HQ
      addAvenue(118, 12, 62, 68, -Math.PI * 0.36);
      // West Avenue to Elite Academy Complex
      addAvenue(122, 12, -62, 64, Math.PI * 0.35);
      // Southwest Connector to Training Pitch
      addAvenue(98, 11, -52, 102, Math.PI * 0.44);

      // Subtle club-colored perimeter lighting bollards lining the avenues & arrival plaza
      const bollardPostGeo = track(new THREE.CylinderGeometry(0.28, 0.34, 1.9, 10));
      const bollardPostMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x161f2b,
          roughness: 0.5,
          metalness: 0.65,
        })
      );
      const bollardCapGeo = track(new THREE.CylinderGeometry(0.3, 0.3, 0.36, 10));
      const primaryLampMat = track(
        new THREE.MeshStandardMaterial({
          color: primary,
          emissive: primary,
          emissiveIntensity: 1.1,
          roughness: 0.25,
          metalness: 0.1,
        })
      );
      const secondaryLampMat = track(
        new THREE.MeshStandardMaterial({
          color: secondary,
          emissive: secondary,
          emissiveIntensity: 1.0,
          roughness: 0.25,
          metalness: 0.1,
        })
      );

      const bollardPositions: Array<[number, number]> = [
        // Main boulevard
        [-10.5, 134],
        [10.5, 134],
        [-10.5, 118],
        [10.5, 118],
        [-10.5, 102],
        [10.5, 102],
        [-10.5, 76],
        [10.5, 76],
        // Arrival plaza perimeter arc
        [-24, 96],
        [24, 96],
        [-22, 82],
        [22, 82],
        // East & west campus avenues
        [44, 78],
        [68, 66],
        [-44, 76],
        [-68, 62],
      ];

      bollardPositions.forEach(([bx, bz], idx) => {
        const post = new THREE.Mesh(bollardPostGeo, bollardPostMat);
        post.position.set(bx, 0.95, bz);
        ctx.scene.add(post);

        const cap = new THREE.Mesh(
          bollardCapGeo,
          idx % 2 === 0 ? primaryLampMat : secondaryLampMat
        );
        cap.position.set(bx, 2.02, bz);
        ctx.scene.add(cap);
      });

      // Grounded Entrance Monument Sign displaying clubName + subjectLabel + crest
      const monumentCanvas = paintIdentityBoard({
        clubName,
        headline: subjectLabel.toUpperCase(),
        primary: primaryHex,
        secondary: secondaryHex,
        width: 1024,
        height: 256,
      });
      const monumentTex = track(new THREE.CanvasTexture(monumentCanvas));
      monumentTex.colorSpace = THREE.SRGBColorSpace;
      monumentTex.anisotropy = 4;

      const monumentGroup = new THREE.Group();
      const stoneMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x1d2633,
          roughness: 0.62,
          metalness: 0.28,
        })
      );
      const accentMetalMat = track(
        new THREE.MeshStandardMaterial({
          color: secondary,
          roughness: 0.35,
          metalness: 0.65,
        })
      );

      // Grounded tiered stone plinth
      const plinthBaseGeo = track(new THREE.BoxGeometry(28, 1.4, 5.2));
      const plinthBase = new THREE.Mesh(plinthBaseGeo, stoneMat);
      plinthBase.position.set(0, 0.7, 0);
      plinthBase.castShadow = true;
      plinthBase.receiveShadow = true;
      monumentGroup.add(plinthBase);

      const plinthStepGeo = track(new THREE.BoxGeometry(25.6, 0.7, 3.8));
      const plinthStep = new THREE.Mesh(plinthStepGeo, stoneMat);
      plinthStep.position.set(0, 1.75, 0);
      plinthStep.castShadow = true;
      monumentGroup.add(plinthStep);

      // Structural piers supporting the monument sign
      const pierGeo = track(new THREE.BoxGeometry(1.4, 7.6, 2.0));
      for (const px of [-11.8, 11.8]) {
        const pier = new THREE.Mesh(pierGeo, stoneMat);
        pier.position.set(px, 5.4, 0);
        pier.castShadow = true;
        monumentGroup.add(pier);
      }

      // Sign housing & metallic crown trim
      const signHousingGeo = track(new THREE.BoxGeometry(23.6, 6.2, 1.4));
      const signHousing = new THREE.Mesh(signHousingGeo, stoneMat);
      signHousing.position.set(0, 5.8, 0);
      signHousing.castShadow = true;
      monumentGroup.add(signHousing);

      const signCrownGeo = track(new THREE.BoxGeometry(25.2, 0.32, 1.7));
      const signCrown = new THREE.Mesh(signCrownGeo, accentMetalMat);
      signCrown.position.set(0, 9.05, 0);
      monumentGroup.add(signCrown);

      // Front and rear illuminated monument sign faces
      const signFaceGeo = track(new THREE.PlaneGeometry(22.4, 5.5));
      const signFaceMat = track(
        new THREE.MeshStandardMaterial({
          map: monumentTex,
          emissive: new THREE.Color("#ffffff"),
          emissiveMap: monumentTex,
          emissiveIntensity: 0.65,
          roughness: 0.38,
          metalness: 0.1,
        })
      );
      const frontFace = new THREE.Mesh(signFaceGeo, signFaceMat);
      frontFace.position.set(0, 5.8, 0.74);
      monumentGroup.add(frontFace);

      const backFace = new THREE.Mesh(signFaceGeo, signFaceMat);
      backFace.position.set(0, 5.8, -0.74);
      backFace.rotation.y = Math.PI;
      monumentGroup.add(backFace);

      monumentGroup.position.set(0, 0, 96);
      ctx.scene.add(monumentGroup);
      drawCrestOnBoard(monumentCanvas, identity.crestUrl, monumentTex);

      applyCampusFov(ctx.camera, ctx.width, ctx.height);
      sampleCampusCamera(0, ctx.camera);

      // 2. Concurrent GLB Streaming: Master-Planned Football Campus
      const [stadiumRes, hqRes, academyRes, trainingPitchRes] = await Promise.allSettled([
        loadFramedModel(STADIUM_GLB, ctx.renderer, 188),
        loadFramedModel(CLUB_HQ_GLB, ctx.renderer, 42),
        loadFramedModel(ACADEMY_GLB, ctx.renderer, 48),
        loadFramedModel(TRAINING_PITCH_GLB, ctx.renderer, 74),
      ]);
      if (ctx.aborted()) return;

      if (stadiumRes.status === "fulfilled") {
        const stadium = stadiumRes.value;
        stadium.position.set(0, 0, -14);
        ctx.scene.add(stadium);
      }

      if (hqRes.status === "fulfilled") {
        const clubHq = hqRes.value;
        clubHq.position.set(116, 0, 44);
        clubHq.rotation.y = -Math.PI * 0.34;
        ctx.scene.add(clubHq);
      }

      if (academyRes.status === "fulfilled") {
        const academy = academyRes.value;
        academy.position.set(-116, 0, 38);
        academy.rotation.y = Math.PI * 0.32;
        ctx.scene.add(academy);
      }

      if (trainingPitchRes.status === "fulfilled") {
        const trainingPitch = trainingPitchRes.value;
        trainingPitch.position.set(-96, 0, 108);
        trainingPitch.rotation.y = Math.PI * 0.12;
        ctx.scene.add(trainingPitch);
      }

      if (
        stadiumRes.status === "rejected" &&
        hqRes.status === "rejected" &&
        academyRes.status === "rejected" &&
        trainingPitchRes.status === "rejected"
      ) {
        throw stadiumRes.reason;
      }
    },

    resize(width, height) {
      if (!camera) return;
      applyCampusFov(camera, width, height);
    },

    update(_dt, elapsed) {
      if (camera) {
        camera.up.set(0, 1, 0);
        sampleCampusCamera(elapsed, camera);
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
    },
  };
}

export function StadiumCampusScene(props: GtexSceneRendererProps) {
  const [failed, setFailed] = useState(false);
  const clubName = props.clubName || props.subjectName || "GTEX";
  const subjectLabel = props.subjectLabel || "CLUB CAMPUS";
  const quality = props.activeQuality || QUALITY_PROFILES.high;

  const { mountRef } = useGtexWebGLHost({
    quality,
    enabled: !failed,
    revision: `stadium_campus|${clubName}|${subjectLabel}|${props.crestUrl || ""}|${props.primaryColor || ""}|${props.secondaryColor || ""}`,
    onUnavailable: (reason) => {
      if (reason === "context") return;
      setFailed(true);
      props.onPresentationFailure?.(reason);
    },
    onContextRestored: () => props.onPresentationRestored?.(),
    createController: () =>
      createStadiumCampusController({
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
        data-testid="stadium-campus-scene"
        data-scene-kind="campus"
        data-club-name={clubName}
        data-subject-label={subjectLabel}
      />
    );
  }
  if (failed) return null;
  return (
    <div
      ref={mountRef}
      data-testid="stadium-campus-scene"
      data-scene-kind="campus"
      data-club-name={clubName}
      className="h-full min-h-[320px] w-full"
    />
  );
}
