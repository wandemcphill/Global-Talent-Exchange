/**
 * Dedicated GTEX Pre-Match On-Pitch Warmups & Goalkeeper Dead-Ball Routine 3D Scene
 * Showcases squad players executing all 11 freestyle keepy-uppy drills (Kicking_Up_A_Soccer_Ball
 * + 10 Juggling_* clips) around training cones alongside the starting goalkeeper rehearsing
 * defensive-wall gestures (Goalkeeper_Directing_The_Defensive_Players), offensive counter
 * directing (Goalkeeper_Directing_The_Offensive_Players_Holding_Ball), dead-ball goal-kick
 * placement (Goalkeeper_Placing_Ball_To_Short/Long_Pass), and close-range body blocks.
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
import {
  FREESTYLE_JUGGLING_STATES,
  type FootballAnimationState,
} from "../broadcast/FootballAnimationStateMachine";
import { MixamoKitFootballer } from "../broadcast/MixamoKitFootballer";
import { STADIUM_GLB, loadFramedModel, loadInflatedFootball } from "../sceneKit";

export interface PreMatchWarmupIdentity {
  clubName: string;
  subjectLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  goalkeeperColor?: string;
}

export const WARMUP_GK_ROUTINE_STATES: readonly FootballAnimationState[] = [
  "gk_direct_defense",
  "gk_place_ball_short",
  "gk_body_block_left_alt",
  "gk_direct_offense",
  "gk_place_ball_long",
  "gk_claim_cross",
  "gk_claim_cross_run",
] as const;

interface WarmupCameraKey {
  t: number;
  position: [number, number, number];
  target: [number, number, number];
}

const WARMUP_CAMERA_KEYS: WarmupCameraKey[] = [
  // Shot 1: Wide pitchside warmup establishing view (outfield freestyle rondo + GK in box)
  { t: 0, position: [0.5, 4.2, 13.5], target: [0.0, 1.15, -1.5] },
  { t: 6.5, position: [-5.8, 2.7, 9.6], target: [-1.8, 1.15, 0.2] },
  // Shot 2: Close-up on GK defensive-wall gestures & dead-ball goal-kick placement
  { t: 13.0, position: [6.4, 2.4, 4.2], target: [4.8, 1.15, -5.2] },
  { t: 19.0, position: [2.2, 2.1, 2.6], target: [4.8, 1.05, -5.2] },
  // Shot 3: Sweeping return across squad juggling circle
  { t: 25.0, position: [0.5, 4.2, 13.5], target: [0.0, 1.15, -1.5] },
];

function sampleWarmupCamera(elapsed: number, camera: THREE.PerspectiveCamera): void {
  const duration = WARMUP_CAMERA_KEYS[WARMUP_CAMERA_KEYS.length - 1].t;
  const time = ((elapsed % duration) + duration) % duration;
  let idx = 0;
  while (idx < WARMUP_CAMERA_KEYS.length - 1 && WARMUP_CAMERA_KEYS[idx + 1].t < time) {
    idx += 1;
  }
  const from = WARMUP_CAMERA_KEYS[idx];
  const to = WARMUP_CAMERA_KEYS[Math.min(idx + 1, WARMUP_CAMERA_KEYS.length - 1)];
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

interface WarmupActor {
  rig: MixamoKitFootballer;
  position: [number, number, number];
  facingRad: number;
  isGoalkeeper: boolean;
  slotOffset: number;
  ball: THREE.Object3D;
}

export function createPreMatchWarmupController(
  identity: PreMatchWarmupIdentity
): GtexSceneController {
  let camera: THREE.PerspectiveCamera | null = null;
  const actors: WarmupActor[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  return {
    async mount(ctx: GtexWebGLContext) {
      camera = ctx.camera;
      const primary = identity.primaryColor || "#0f766e";
      const secondary = identity.secondaryColor || "#f8fafc";
      const gkColor = identity.goalkeeperColor || "#f43f5e";

      ctx.scene.background = new THREE.Color(0x06101c);
      ctx.scene.fog = new THREE.FogExp2(0x06101c, 0.0045);
      ctx.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      ctx.renderer.toneMappingExposure = 1.24;

      ctx.scene.add(new THREE.HemisphereLight(0xdce8f8, 0x102819, 0.72));
      const flood = new THREE.DirectionalLight(0xfff6e8, 1.85);
      flood.position.set(16, 30, 18);
      ctx.scene.add(flood);
      const fill = new THREE.PointLight(0x38bdf8, 8, 60, 1.4);
      fill.position.set(-14, 10, 12);
      ctx.scene.add(fill);

      // Grounded pitch turf plane with striped pattern & warmup rondo circle
      const turfGeo = track(new THREE.PlaneGeometry(76, 56));
      const turfMat = track(
        new THREE.MeshStandardMaterial({ color: 0x1b5c34, roughness: 0.9, metalness: 0.02 })
      );
      const turf = new THREE.Mesh(turfGeo, turfMat);
      turf.rotation.x = -Math.PI / 2;
      turf.receiveShadow = true;
      ctx.scene.add(turf);

      const rondoGeo = track(new THREE.RingGeometry(4.2, 4.38, 48));
      const rondoMat = track(
        new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
      );
      const rondo = new THREE.Mesh(rondoGeo, rondoMat);
      rondo.rotation.x = -Math.PI / 2;
      rondo.position.set(-1.5, 0.03, 0.6);
      ctx.scene.add(rondo);

      // Orange training cones around the warmup freestyle rondo
      const coneGeo = track(new THREE.ConeGeometry(0.16, 0.32, 10));
      const coneMat = track(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 }));
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.set(-1.5 + Math.cos(angle) * 4.3, 0.16, 0.6 + Math.sin(angle) * 4.3);
        ctx.scene.add(cone);
      }

      // Training goal frame behind the goalkeeper for dead-ball goal-kick & defensive-wall staging
      const postMat = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }));
      const postGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 2.44, 12));
      const barGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 7.32, 12));
      const leftPost = new THREE.Mesh(postGeo, postMat);
      leftPost.position.set(1.2, 1.22, -7.8);
      const rightPost = new THREE.Mesh(postGeo, postMat);
      rightPost.position.set(8.52, 1.22, -7.8);
      const crossbar = new THREE.Mesh(barGeo, postMat);
      crossbar.rotation.z = Math.PI / 2;
      crossbar.position.set(4.86, 2.44, -7.8);
      ctx.scene.add(leftPost, rightPost, crossbar);

      // Six-yard placement spot ring in front of the goalkeeper
      const spotGeo = track(new THREE.RingGeometry(0.28, 0.38, 24));
      const spotMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
      const spotRing = new THREE.Mesh(spotGeo, spotMat);
      spotRing.rotation.x = -Math.PI / 2;
      spotRing.position.set(4.86, 0.032, -4.4);
      ctx.scene.add(spotRing);

      // Stream stadium bowl & single inflated PBR football template concurrently
      const [stadiumRes, ballRes] = await Promise.allSettled([
        loadFramedModel(STADIUM_GLB, ctx.renderer, 200),
        loadInflatedFootball(ctx.renderer, 0.23),
      ]);
      if (ctx.aborted()) return;

      if (stadiumRes.status === "fulfilled") {
        const stadium = stadiumRes.value;
        stadium.position.y -= 0.06;
        ctx.scene.add(stadium);
      }

      const fallbackBallGeo = track(new THREE.SphereGeometry(0.11, 14, 10));
      const fallbackBallMat = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }));
      const makeBall = (): THREE.Object3D =>
        ballRes.status === "fulfilled"
          ? ballRes.value.clone(true)
          : new THREE.Mesh(fallbackBallGeo, fallbackBallMat);

      const specs: Array<{
        id: string;
        shirt: number;
        label: string;
        role: string;
        isGK: boolean;
        pos: [number, number, number];
        facing: number;
        slotOffset: number;
      }> = [
        { id: "warmup-fw-9", shirt: 9, label: "Striker", role: "FW", isGK: false, pos: [-3.4, 0, 1.6], facing: 0.4, slotOffset: 0 },
        { id: "warmup-mf-10", shirt: 10, label: "Playmaker", role: "MID", isGK: false, pos: [-1.4, 0, 2.8], facing: 1.5, slotOffset: 3 },
        { id: "warmup-wg-7", shirt: 7, label: "Winger", role: "FW", isGK: false, pos: [0.7, 0, 1.2], facing: 2.3, slotOffset: 6 },
        { id: "warmup-mf-8", shirt: 8, label: "Midfielder", role: "MID", isGK: false, pos: [-1.6, 0, -1.6], facing: -1.4, slotOffset: 9 },
        { id: "warmup-gk-1", shirt: 1, label: "Goalkeeper", role: "GK", isGK: true, pos: [4.86, 0, -5.2], facing: Math.PI / 2, slotOffset: 0 },
      ];

      for (const spec of specs) {
        const rig = new MixamoKitFootballer({
          playerId: spec.id,
          side: "home",
          shirtNumber: spec.shirt,
          label: spec.label,
          role: spec.role,
          isGoalkeeper: spec.isGK,
          primaryColor: primary,
          secondaryColor: secondary,
          accentColor: "#facc15",
          goalkeeperColor: gkColor,
          shortsColor: secondary,
          socksColor: primary,
        });
        ctx.scene.add(rig.rootGroup);
        const ball = makeBall();
        ball.position.set(spec.pos[0], 0.12, spec.pos[2] + 0.55);
        ctx.scene.add(ball);
        actors.push({
          rig,
          position: spec.pos,
          facingRad: spec.facing,
          isGoalkeeper: spec.isGK,
          slotOffset: spec.slotOffset,
          ball,
        });
      }

      sampleWarmupCamera(0, ctx.camera);
    },

    update(dt, elapsed) {
      if (camera) {
        camera.up.set(0, 1, 0);
        sampleWarmupCamera(elapsed, camera);
      }
      const camPos: [number, number, number] = camera
        ? [camera.position.x, camera.position.y, camera.position.z]
        : [0, 4, 13];

      for (const actor of actors) {
        let targetState: FootballAnimationState;
        if (actor.isGoalkeeper) {
          const gkIdx = Math.floor(Math.max(0, elapsed) / 3.2) % WARMUP_GK_ROUTINE_STATES.length;
          targetState = WARMUP_GK_ROUTINE_STATES[gkIdx];
          if (targetState === "gk_direct_offense") {
            actor.ball.position.set(actor.position[0] + 0.2, 1.15, actor.position[2] + 0.25);
          } else if (targetState === "gk_claim_cross" || targetState === "gk_claim_cross_run") {
            actor.ball.position.set(actor.position[0], 2.05, actor.position[2] + 0.35);
          } else {
            actor.ball.position.set(actor.position[0], 0.12, actor.position[2] + 0.8);
          }
        } else {
          const jugIdx =
            (Math.floor(Math.max(0, elapsed) / 2.6) + actor.slotOffset) % FREESTYLE_JUGGLING_STATES.length;
          targetState = FREESTYLE_JUGGLING_STATES[jugIdx];
          const bounce = Math.abs(Math.sin(elapsed * 4.2 + actor.slotOffset));
          const isHeader = targetState === "juggle_header" || targetState === "juggle_header_2";
          const isKnee = targetState.includes("knee");
          const isStall = targetState.includes("stall");
          const baseY = isHeader ? 1.85 : isKnee ? 0.72 : 0.26;
          const amp = isStall ? 0.04 : 0.42;
          actor.ball.position.set(
            actor.position[0] + Math.cos(actor.facingRad) * 0.32,
            baseY + bounce * amp,
            actor.position[2] + Math.sin(actor.facingRad) * 0.32
          );
          actor.ball.rotation.x += dt * 3.0;
        }

        actor.rig.update({
          deltaSec: dt,
          targetState,
          position3D: actor.position,
          facingAngleRad: actor.facingRad,
          speedRatio: 0,
          hasPossession: actor.isGoalkeeper && targetState === "gk_direct_offense",
          ballPosition3D: [actor.ball.position.x, actor.ball.position.y, actor.ball.position.z],
          cameraPosition3D: camPos,
          qualityTier: "medium",
        });
      }
    },

    dispose() {
      for (const actor of actors) {
        try {
          actor.rig.dispose();
        } catch {
          // Ignore already disposed rig
        }
      }
      actors.length = 0;
      for (const item of disposables) {
        try {
          item.dispose();
        } catch {
          // Ignore already disposed resource
        }
      }
      disposables.length = 0;
    },
  };
}

export function PreMatchWarmupScene(props: GtexSceneRendererProps) {
  const [failed, setFailed] = useState(false);
  const clubName = props.clubName || props.subjectName || "GTEX";
  const subjectLabel = props.subjectLabel || props.subjectName || "PRE-MATCH WARMUPS";
  const quality = props.activeQuality || QUALITY_PROFILES.high;

  const { mountRef } = useGtexWebGLHost({
    quality,
    enabled: !failed,
    revision: `pre_match_warmup|${clubName}|${subjectLabel}|${props.primaryColor || ""}|${props.secondaryColor || ""}`,
    onUnavailable: (reason) => {
      if (reason === "context") return;
      setFailed(true);
      props.onPresentationFailure?.(reason);
    },
    onContextRestored: () => props.onPresentationRestored?.(),
    createController: () =>
      createPreMatchWarmupController({
        clubName,
        subjectLabel,
        primaryColor: props.primaryColor,
        secondaryColor: props.secondaryColor,
      }),
  });

  if (isJsdomEnvironment()) {
    return (
      <div
        data-testid="pre-match-warmup-scene"
        data-scene-kind="pre_match_warmup"
        data-club-name={clubName}
        data-subject-label={subjectLabel}
      />
    );
  }
  if (failed) return null;
  return (
    <div
      ref={mountRef}
      data-testid="pre-match-warmup-scene"
      data-scene-kind="pre_match_warmup"
      data-club-name={clubName}
      className="h-full min-h-[320px] w-full"
    />
  );
}
