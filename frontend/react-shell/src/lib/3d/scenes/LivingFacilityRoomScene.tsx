/**
 * GTEX Phases C, D & E — Blender-Backed Living Club Facility & Room Viewer.
 *
 * Loads any Blender-exported club interior (`gtex_hq_atrium_hallway`,
 * `room_dressing_room`, `room_press_conference`, `room_scouting_recruitment`,
 * `room_gym_performance`, `room_player_lounge`, `room_academy_hub`, `room_boardroom`,
 * etc.), binds live CanvasTexture dashboards onto `screen_*` quads, connects
 * `door_*` portals for room navigation, supports Orbit + WASD/Arrow free-roam
 * camera walking, and spawns identity-accurate Blender characters on `socket_*`
 * anchors reacting to real club state.
 */

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { AssetStreamingCache } from "../broadcast/AssetStreamingCache";
import { StadiumEnvironmentLighting } from "../broadcast/StadiumEnvironmentLighting";
import { disposeScene } from "../disposeScene";
import { QUALITY_PROFILES } from "../GtexSceneRegistry";
import type { GtexSceneRendererProps } from "../GtexSceneTypes";
import { isJsdomEnvironment } from "../GtexWebGLHost";
import { resolveWorldAssetUrl } from "../world/GtexWorldManifest";
import { bindLiveScreenTexture, collectGtexNamedNodes, readNodeActionMeta } from "../world/GtexNamedNodes";
import {
  spawnGtexCharacter,
  type GtexCharacterArchetype,
  type GtexCharacterInstance,
} from "../characters/GtexCharacterSystem";

const ROOM_ASSET_BY_SCENE_ID: Record<string, { assetId: string; title: string; subtitle: string; accent: string }> = {
  hq_living_world: {
    assetId: "gtex_hq_atrium_hallway",
    title: "Club HQ Atrium",
    subtitle: "Central headquarters lobby connecting all club departments",
    accent: "#d4af37",
  },
  dressing_room: {
    assetId: "room_dressing_room",
    title: "First-Team Dressing Room",
    subtitle: "Matchday locker suite, tactical address, and squad morale hub",
    accent: "#10b981",
  },
  press_conference: {
    assetId: "room_press_conference",
    title: "Press & Media Suite",
    subtitle: "Broadcast unveiling stage, sponsor wall, and media briefings",
    accent: "#d4af37",
  },
  scouting_office: {
    assetId: "room_scouting_recruitment",
    title: "Scouting & Recruitment Hub",
    subtitle: "Global talent radar, analyst pods, and watchlist room",
    accent: "#38bdf8",
  },
  gym_performance: {
    assetId: "room_gym_performance",
    title: "Gym & Performance Lab",
    subtitle: "Strength racks, sprint lane, and sports-science conditioning",
    accent: "#10b981",
  },
  player_lounge: {
    assetId: "room_player_lounge",
    title: "Player & Staff Lounge",
    subtitle: "Recovery commons, nutrition bar, and team bonding space",
    accent: "#34d399",
  },
  academy_hub: {
    assetId: "room_academy_hub",
    title: "Academy Classroom & Skills Hub",
    subtitle: "Youth development curriculum, mentoring, and indoor drills",
    accent: "#22c55e",
  },
  boardroom_living: {
    assetId: "room_boardroom",
    title: "Main Executive Boardroom",
    subtitle: "Chairman summit suite, strategic voting, and finance briefings",
    accent: "#d4af37",
  },
};

function paintRoomLiveScreen(title: string, subtitle: string, accent: string, clubName: string, lines: string[]): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.fillStyle = "#06101e";
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = "#0c1b2e";
  ctx.fillRect(22, 22, 980, 468);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 16, 512);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 22px sans-serif";
  ctx.fillText(`GTEX LIVE  ·  ${(clubName || "CLUB").toUpperCase()}`, 48, 72);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 44px sans-serif";
  ctx.fillText(title.slice(0, 32), 48, 134);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "500 22px sans-serif";
  ctx.fillText(subtitle.slice(0, 60), 48, 174);
  ctx.fillStyle = "#1e3a5f";
  ctx.fillRect(48, 198, 928, 3);
  lines.slice(0, 4).forEach((line, idx) => {
    const y = 252 + idx * 54;
    ctx.fillStyle = "#0f243d";
    ctx.fillRect(48, y - 34, 928, 42);
    ctx.fillStyle = idx === 0 ? accent : "#e2e8f0";
    ctx.font = "700 22px monospace";
    ctx.fillText(line.slice(0, 64), 66, y - 6);
  });
  return canvas;
}

function archetypeFromSocketRole(role: string, name: string): GtexCharacterArchetype {
  const hay = `${role} ${name}`.toLowerCase();
  if (hay.includes("medical") || hay.includes("doctor")) return "medical";
  if (hay.includes("manager") || hay.includes("coach")) return "manager";
  if (hay.includes("scout")) return "scout";
  if (hay.includes("academy")) return "academy";
  if (hay.includes("player") || hay.includes("athlete") || hay.includes("captain")) return "player";
  return "executive";
}

export interface LivingFacilityRoomSceneProps extends Partial<GtexSceneRendererProps> {
  assetId?: string;
  facilityLevel?: number;
  onNavigateRoom?: (roomKey: string) => void;
}

export const LivingFacilityRoomScene: React.FC<LivingFacilityRoomSceneProps> = ({
  sceneId = "hq_living_world",
  assetId: explicitAssetId,
  clubName = "GTEX FC",
  primaryColor = "#10b981",
  secondaryColor = "#d4af37",
  facilityLevel = 3,
  activeQuality,
  onNavigateRoom,
  onPresentationFailure,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [activeHint, setActiveHint] = useState<string>("Orbit or use WASD / Arrow keys to explore");
  const [assetReady, setAssetReady] = useState(false);

  const meta = ROOM_ASSET_BY_SCENE_ID[sceneId] || ROOM_ASSET_BY_SCENE_ID.hq_living_world;
  const targetAssetId = explicitAssetId || meta.assetId;
  const tierLabel = facilityLevel >= 4 ? "ELITE TIER" : facilityLevel >= 2 ? "ESTABLISHED TIER" : "DEVELOPING TIER";

  useEffect(() => {
    if (isJsdomEnvironment()) return;
    const container = mountRef.current;
    if (!container) return;
    const quality = activeQuality || QUALITY_PROFILES.high;
    let disposed = false;

    const width = Math.max(320, container.clientWidth || 960);
    const height = Math.max(280, container.clientHeight || 480);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: quality.antialias, preserveDrawingBuffer: true });
    } catch {
      onPresentationFailure?.("webgl");
      return;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = facilityLevel >= 4 ? 1.18 : 1.05;
    renderer.shadowMap.enabled = quality.shadowsEnabled;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(facilityLevel >= 4 ? 0x0b1524 : 0x0f1722);
    scene.fog = new THREE.FogExp2(0x0b1524, 0.015);

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 120);
    if (sceneId === "hq_living_world") {
      camera.position.set(0, 4.2, 10.2);
    } else {
      camera.position.set(0, 3.6, 8.6);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.45, -0.5);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 2.0;
    controls.maxDistance = 22.0;
    controls.update();

    scene.add(new THREE.HemisphereLight(0xeef6ff, 0x1e293b, facilityLevel >= 4 ? 1.15 : 0.85));
    const key = new THREE.DirectionalLight(0xfff4df, facilityLevel >= 4 ? 2.1 : 1.65);
    key.position.set(6, 11, 8);
    key.castShadow = quality.shadowsEnabled;
    scene.add(key);

    const env = quality.tier !== "low" ? new StadiumEnvironmentLighting(renderer, scene, quality.tier) : null;
    env?.loadPolyHaven("/textures/env/modern_buildings_night_2k.hdr", { background: false });

    const actors: GtexCharacterInstance[] = [];
    const pickables: THREE.Object3D[] = [];
    const textures: THREE.CanvasTexture[] = [];
    const pressedKeys = new Set<string>();

    AssetStreamingCache.getInstance()
      .loadGltf(resolveWorldAssetUrl(targetAssetId))
      .then(async (gltf) => {
        if (disposed || !gltf?.scene) return;
        const root = gltf.scene as THREE.Object3D;
        root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.castShadow = true;
            mesh.receiveShadow = true;
          }
        });
        scene.add(root);

        const nodes = collectGtexNamedNodes(root);
        // Bind live dynamic screen surfaces (never static baked data!)
        nodes.screens.forEach((screenMesh, sName) => {
          const canvas = paintRoomLiveScreen(
            meta.title,
            meta.subtitle,
            meta.accent,
            clubName,
            [
              `FACILITY STANDARD: ${tierLabel} (LEVEL ${facilityLevel})`,
              `ROOM NODE: ${sName}`,
              `DOORS CONNECTED: ${nodes.doors.size}  ·  SOCKETS: ${nodes.sockets.size}`,
              "AUTHORITATIVE BACKEND SYNC READY",
            ],
          );
          const tex = new THREE.CanvasTexture(canvas);
          textures.push(tex);
          bindLiveScreenTexture(screenMesh, tex, { screenName: sName });
        });

        // Register clickable door portals & interactive hotspots
        nodes.doors.forEach((doorObj) => {
          doorObj.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              child.userData = { ...child.userData, ...readNodeActionMeta(doorObj), isDoorPortal: true };
              pickables.push(child);
            }
          });
        });
        nodes.hotspots.forEach((hotObj) => {
          const marker = new THREE.Mesh(
            new THREE.SphereGeometry(0.18, 12, 10),
            new THREE.MeshBasicMaterial({ color: meta.accent, transparent: true, opacity: 0.48 }),
          );
          const hp = new THREE.Vector3();
          hotObj.getWorldPosition(hp);
          marker.position.copy(hp);
          marker.userData = { ...readNodeActionMeta(hotObj), isHotspot: true };
          scene.add(marker);
          pickables.push(marker);
        });

        // Spawn identity-accurate Blender characters at room sockets (with autonomous patrol waypoints for active roles)
        let idx = 0;
        for (const [sockName, sockObj] of nodes.sockets.entries()) {
          if (idx >= 4 || sockName === "socket_owner_spawn") continue;
          const worldPos = new THREE.Vector3();
          sockObj.getWorldPosition(worldPos);
          const arch = archetypeFromSocketRole(String(sockObj.userData?.gtex_role || ""), sockName);
          const sockLabel = sockName.replace(/^socket_/, "").replace(/_/g, " ");
          const roleHint =
            targetAssetId === "room_gym_performance" && arch === "manager"
              ? "Strength & Conditioning Gym Coach"
              : sockName.includes("reception")
                ? "Receptionist"
                : arch;
          try {
            // Keep seated-socket staff upright behind reception desk unless explicitly on a chair socket.
            const preferredState =
              sockName.includes("reception")
                ? "talk"
                : targetAssetId === "room_academy_hub" && arch === "scout"
                  ? "talk"
                  : targetAssetId === "room_gym_performance" && arch === "manager"
                    ? "celebrate"
                    : undefined;
            const actor = await spawnGtexCharacter(
              {
                personId: `${targetAssetId}:${sockName}`,
                displayName: sockLabel,
                roleLabel: roleHint,
                archetype: arch,
                primaryColor,
                secondaryColor,
                hasMeeting: targetAssetId === "room_boardroom",
                preferredState,
              },
              [worldPos.x, Math.max(0, worldPos.y), worldPos.z],
              sockObj.rotation.y,
            );
            if (disposed) {
              actor.dispose();
              return;
            }
            // Active mobile roles move along safe room-interior waypoint loops instead of standing frozen
            if (arch === "player" || arch === "academy" || (arch === "scout" && targetAssetId === "room_scouting_recruitment")) {
              const offsetX = targetAssetId === "room_academy_hub" ? 0.0 : idx % 2 === 0 ? 1.4 : -1.4;
              const offsetZ = targetAssetId === "room_academy_hub" ? 1.8 : 1.3;
              actor.setWaypoints(
                [
                  [worldPos.x, Math.max(0, worldPos.y), worldPos.z],
                  [Math.max(-4.2, Math.min(4.2, worldPos.x + offsetX)), Math.max(0, worldPos.y), Math.max(-2.6, Math.min(2.6, worldPos.z + offsetZ))],
                ],
                arch === "academy" ? 1.05 : 0.92,
              );
            }
            scene.add(actor.root);
            actors.push(actor);
          } catch {
            // Missing character GLB does not crash the room environment.
          }
          idx += 1;
        }
        setAssetReady(true);
      })
      .catch(() => {
        if (!disposed) onPresentationFailure?.("asset");
      });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, true);
      if (hits.length > 0) {
        const hitMeta = hits[0].object.userData || {};
        if (hitMeta.targetRoom) {
          setActiveHint(`Door → ${hitMeta.targetRoom.replace(/_/g, " ")}`);
          onNavigateRoom?.(String(hitMeta.targetRoom));
        } else if (hitMeta.isHotspot && (hitMeta.label || hitMeta.action)) {
          setActiveHint(`Station: ${String(hitMeta.label || hitMeta.action).replace(/_/g, " ")}`);
        }
      }
    };
    const onKeyDown = (e: KeyboardEvent) => pressedKeys.add(e.key.toLowerCase());
    const onKeyUp = (e: KeyboardEvent) => pressedKeys.delete(e.key.toLowerCase());
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }) : null;
    resizeObserver?.observe(container);

    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      // WASD / Arrow camera free-roam navigation inside room/atrium
      const moveSpeed = 4.2 * dt;
      if (pressedKeys.size > 0) {
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        fwd.normalize();
        right.crossVectors(fwd, camera.up).normalize();
        const delta = new THREE.Vector3();
        if (pressedKeys.has("w") || pressedKeys.has("arrowup")) delta.addScaledVector(fwd, moveSpeed);
        if (pressedKeys.has("s") || pressedKeys.has("arrowdown")) delta.addScaledVector(fwd, -moveSpeed);
        if (pressedKeys.has("d") || pressedKeys.has("arrowright")) delta.addScaledVector(right, moveSpeed);
        if (pressedKeys.has("a") || pressedKeys.has("arrowleft")) delta.addScaledVector(right, -moveSpeed);
        camera.position.add(delta);
        controls.target.add(delta);
      }

      actors.forEach((a) => a.update(dt));
      controls.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      actors.forEach((a) => a.dispose());
      textures.forEach((t) => t.dispose());
      env?.dispose();
      controls.dispose();
      disposeScene(scene, renderer);
    };
  }, [targetAssetId, clubName, primaryColor, secondaryColor, facilityLevel, activeQuality, meta.title, meta.subtitle, meta.accent, tierLabel, onNavigateRoom, onPresentationFailure]);

  if (isJsdomEnvironment()) {
    return (
      <div
        data-testid="living-facility-room-scene"
        data-asset-id={targetAssetId}
        data-facility-tier={tierLabel}
        data-club-name={clubName}
      />
    );
  }

  return (
    <div
      data-testid="living-facility-room-scene"
      data-asset-id={targetAssetId}
      data-asset-ready={assetReady ? "true" : "false"}
      className="relative h-full min-h-[320px] w-full overflow-hidden rounded-xl border border-white/10 bg-[#07111c]"
    >
      <div ref={mountRef} className="h-full w-full" />
      <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-lg border border-white/15 bg-slate-950/75 px-3 py-1.5 text-[11px] text-white backdrop-blur">
        <span className="h-2 w-2 rounded-full" style={{ background: meta.accent }} />
        <span className="font-bold uppercase tracking-wider">{meta.title}</span>
        <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
          {tierLabel}
        </span>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-slate-950/70 px-2.5 py-1 text-[10px] text-slate-300">
        {activeHint}
      </div>
    </div>
  );
};
