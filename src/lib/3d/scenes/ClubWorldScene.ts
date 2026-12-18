import * as THREE from 'three';
import { AraStaffMember, OwnedClubRecord } from '../../../domain/gtexWorldState';
import { createGtexWebGLHost, disposeObject3D } from '../GtexWebGLHost';
import {
  createArchitecturalSurfaceTexture,
  createPitchTurfTexture,
} from '../proceduralTextures';
import { AraStaffCharacterHandle, createAraStaffRig } from '../characters/AraStaffRig';
import { ArticulatedFootballerRig, createFootballerRig } from '../characters/FootballerRig';
import { loadStaticGlbInstance } from '../assets/gtexGlbLoader';

export type ClubWorldLocationId =
  | 'stadium_campus'
  | 'executive_office'
  | 'vip_box'
  | 'boardroom'
  | 'trophy_room'
  | 'dressing_room'
  | 'academy_ground'
  | 'private_jet';

export interface ClubWorldSceneController {
  setLocation: (location: ClubWorldLocationId) => void;
  setTimeOfDay: (mode: 'night' | 'day') => void;
  updateClubData: (club: OwnedClubRecord, staff: AraStaffMember[]) => void;
  dispose: () => void;
}

/**
 * Interactive 3D Living Club World & Facilities Scene (Phases 5, 8 & 9 — Stage A Real GLB Edition).
 * Populates all 8 institutional GTEX 3D locations with real bundled GLBs:
 * - GTEX Campus architectural pack (17 buildings/props)
 * - Innerscene CC0 1.0 Football Stadium bowl for VIP Box overlook
 * - Poly Haven CC0 1.0 photorealistic interior furniture (armchairs, lounge chairs, sofa, coffee table, credenza, plants, ceiling lamps)
 * - Real Sovereign 900X executive jet, executive SUV, Veloce GT9 hypercar, Championship Trophy, Ceremony Stage, Goal Frame, PBR Match Ball
 * - Real Ara 3D Gen non-playing staff & real 65-bone Mixamo footballers
 */
export function mountClubWorldScene(
  container: HTMLElement,
  initialLocation: ClubWorldLocationId,
  initialClub: OwnedClubRecord,
  initialStaff: AraStaffMember[],
): ClubWorldSceneController {
  const host = createGtexWebGLHost(container);
  const { scene, renderer, budget } = host;

  const camera = new THREE.PerspectiveCamera(
    44,
    Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
    0.2,
    460,
  );

  const hemi = new THREE.HemisphereLight('#b2d4fa', '#1a2738', 1.15);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#ffefd0', 2.05);
  keyLight.position.set(18, 28, 20);
  keyLight.castShadow = budget.shadowsEnabled;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#7db6ff', 0.55);
  fillLight.position.set(-16, 14, -14);
  scene.add(fillLight);

  const goldAccentLight = new THREE.PointLight('#E8C766', 18, 30, 1.5);
  goldAccentLight.position.set(0, 4.6, 2);
  scene.add(goldAccentLight);

  let currentLocation: ClubWorldLocationId = initialLocation;
  let currentClub = initialClub;
  let currentStaff = initialStaff;
  let timeOfDay: 'night' | 'day' = 'night';
  let buildToken = 0;
  let disposed = false;

  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  const activeStaffHandles: AraStaffCharacterHandle[] = [];
  const activeFootballerRigs: ArticulatedFootballerRig[] = [];
  const animatedActors: Array<(dt: number, elapsed: number) => void> = [];
  const loadedGlbsInLocation: string[] = [];

  // Camera orbit parameters (user drag adjusts yaw smoothly)
  let userYawOffset = 0;
  let dragging = false;
  let lastPointerX = 0;

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    lastPointerX = e.clientX;
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastPointerX;
    lastPointerX = e.clientX;
    userYawOffset += dx * 0.008;
  };
  const onPointerUp = () => {
    dragging = false;
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);

  let targetCamRadius = 22;
  let targetCamHeight = 11;
  let targetLookY = 2.2;

  function syncTelemetry(): void {
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__GTEX_CLUB_WORLD_3D__ = {
        location: currentLocation,
        loadedGlbs: [...loadedGlbsInLocation],
        loadedGlbCount: loadedGlbsInLocation.length,
        staffCount: activeStaffHandles.length,
        staffLoadedCount: activeStaffHandles.filter((h) => h.isGlbLoaded()).length,
        footballersCount: activeFootballerRigs.length,
        footballersLoadedCount: activeFootballerRigs.filter((r) => r.isMixamoLoaded()).length,
      };
    }
  }

  /**
   * Loads a bundled GLB into `stageGroup` safely with token cancellation so rapid location
   * switches never attach stale models from a previous room.
   */
  function placeGlb(
    token: number,
    url: string,
    placement: {
      position?: [number, number, number];
      rotationY?: number;
      targetHeight?: number;
      targetMaxDim?: number;
      centerXZ?: boolean;
      groundY?: boolean;
      onlyNodeName?: string;
      hideNodeNames?: string[];
      scaleMultiplier?: number;
      onMounted?: (group: THREE.Group) => void;
    },
  ): void {
    loadStaticGlbInstance(url, {
      targetHeight: placement.targetHeight,
      targetMaxDim: placement.targetMaxDim,
      centerXZ: placement.centerXZ ?? true,
      groundY: placement.groundY ?? true,
      onlyNodeName: placement.onlyNodeName,
      hideNodeNames: placement.hideNodeNames,
      isSoftwareGl: budget.isSoftwareGl,
    })
      .then((group) => {
        if (disposed || token !== buildToken) {
          disposeObject3D(group);
          return;
        }
        if (placement.scaleMultiplier && placement.scaleMultiplier !== 1) {
          group.scale.multiplyScalar(placement.scaleMultiplier);
        }
        if (placement.position) {
          group.position.set(...placement.position);
        }
        if (placement.rotationY !== undefined) {
          group.rotation.y = placement.rotationY;
        }
        stageGroup.add(group);
        loadedGlbsInLocation.push(url);
        placement.onMounted?.(group);
        syncTelemetry();
      })
      .catch((err) => {
        console.error(`ClubWorldScene failed to mount ${url}:`, err);
      });
  }

  function buildLocation() {
    buildToken += 1;
    const token = buildToken;

    disposeObject3D(stageGroup);
    stageGroup.clear();
    activeStaffHandles.length = 0;
    activeFootballerRigs.length = 0;
    animatedActors.length = 0;
    loadedGlbsInLocation.length = 0;
    userYawOffset = 0;

    const marbleMat = new THREE.MeshStandardMaterial({
      map: createArchitecturalSurfaceTexture('marble-navy'),
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.24,
    });
    const walnutMat = new THREE.MeshStandardMaterial({
      map: createArchitecturalSurfaceTexture('walnut-wood'),
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.08,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#D4AF37',
      roughness: 0.22,
      metalness: 0.88,
    });
    const navyWallMat = new THREE.MeshStandardMaterial({
      color: '#0d1a2e',
      roughness: 0.7,
      metalness: 0.14,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#9bc4ec',
      roughness: 0.14,
      metalness: 0.1,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });

    if (currentLocation === 'stadium_campus') {
      targetCamRadius = 56;
      targetCamHeight = 26;
      targetLookY = 4.2;

      // Ground terrain & paved campus promenade
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(130, 48),
        new THREE.MeshStandardMaterial({ color: '#172b1e', roughness: 0.92 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.05;
      const plaza = new THREE.Mesh(
        new THREE.CircleGeometry(42, 48),
        new THREE.MeshStandardMaterial({ color: '#2b3646', roughness: 0.85, metalness: 0.08 }),
      );
      plaza.rotation.x = -Math.PI / 2;
      plaza.position.y = 0.01;
      stageGroup.add(ground, plaza);

      // Real GTEX Campus Architectural GLBs
      const stadiumScale = 0.84 + currentClub.facilities.stadiumStage * 0.09;
      placeGlb(token, '/models/campus/stadium_main.glb', {
        position: [0, 0, 0],
        targetMaxDim: 38 * stadiumScale,
      });
      placeGlb(token, '/models/campus/club_hq.glb', {
        position: [-28, 0, -10],
        rotationY: 0.35,
        targetHeight: 14,
      });
      placeGlb(token, '/models/campus/elite_academy_complex.glb', {
        position: [28, 0, 12],
        rotationY: -0.5,
        targetMaxDim: 18,
      });
      placeGlb(token, '/models/campus/training_pitch.glb', {
        position: [31, 0.04, -9],
        rotationY: Math.PI / 2,
        targetMaxDim: 22,
      });
      placeGlb(token, '/models/campus/high_performance_centre.glb', {
        position: [-24, 0, 18],
        rotationY: 0.85,
        targetMaxDim: 15,
      });
      placeGlb(token, '/models/campus/recovery_hydro_hub.glb', {
        position: [12, 0, 28],
        rotationY: -0.25,
        targetMaxDim: 13,
      });
      placeGlb(token, '/models/campus/vip_hospitality.glb', {
        position: [-8, 0, 28],
        rotationY: 0.15,
        targetMaxDim: 14,
      });
      placeGlb(token, '/models/campus/executive_fleet_terminal.glb', {
        position: [-30, 0, -28],
        rotationY: 0.6,
        targetMaxDim: 16,
      });

      // 4 Real Floodlight Towers around campus stadium
      for (const [fx, fz] of [
        [-22, -18],
        [22, -18],
        [-22, 18],
        [22, 18],
      ]) {
        placeGlb(token, '/models/campus/floodlight_tower.glb', {
          position: [fx, 0, fz],
          rotationY: Math.atan2(-fx, -fz),
          targetHeight: 20,
        });
      }

      // 6 Real Campus Tree Clusters framing avenues
      for (const [tx, tz, rot] of [
        [-16, -24, 0.4],
        [16, -26, 1.2],
        [-36, 4, 2.1],
        [38, 2, 0.7],
        [0, 36, 1.8],
        [-22, 30, 2.7],
      ]) {
        placeGlb(token, '/models/campus/campus_tree_cluster.glb', {
          position: [tx, 0, tz],
          rotationY: rot,
          targetHeight: 7.5,
        });
      }

      // Executive vehicles parked in front of Club HQ
      placeGlb(token, '/models/presentation/executive_suv.glb', {
        position: [-19, 0.02, -4],
        rotationY: 0.55,
        targetMaxDim: 4.8,
      });
      placeGlb(token, '/models/presentation/veloce_gt9_hypercar.glb', {
        position: [-16.5, 0.02, 1.5],
        rotationY: 0.9,
        targetMaxDim: 4.5,
      });

      // Active Construction Crane GLB if stadium expansion is underway
      if (currentClub.facilities.underConstruction || currentClub.facilities.stadiumStage < 4) {
        placeGlb(token, '/models/campus/construction_crane_site.glb', {
          position: [15, 0, -21],
          targetHeight: 22,
          onMounted: (crane) => {
            animatedActors.push((_dt, t) => {
              crane.rotation.y = Math.sin(t * 0.35) * 0.25;
            });
          },
        });
      }
    } else if (currentLocation === 'executive_office') {
      targetCamRadius = 8.4;
      targetCamHeight = 3.2;
      targetLookY = 1.35;

      const floor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.2, 11), marbleMat);
      floor.position.y = -0.1;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(14, 5.2, 0.3), navyWallMat);
      backWall.position.set(0, 2.6, -5.4);
      const sideWallL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.2, 11), navyWallMat);
      sideWallL.position.set(-6.9, 2.6, 0);
      const sideWallR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.2, 11), navyWallMat);
      sideWallR.position.set(6.9, 2.6, 0);

      // Warm walnut acoustic slats & brass coving framing the Owner's Suite
      for (const sideX of [-6.68, 6.68]) {
        for (let s = -4.2; s <= 3.6; s += 0.65) {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 4.4, 0.14), walnutMat);
          slat.position.set(sideX, 2.35, s);
          stageGroup.add(slat);
        }
      }
      const coveTrim = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.08, 0.12), goldMat);
      coveTrim.position.set(0, 4.95, -5.18);

      // Perspective panoramic glass window overlooking floodlit stadium horizon (not flat top-down turf)
      const windowFrame = new THREE.Mesh(new THREE.BoxGeometry(9.8, 3.25, 0.25), goldMat);
      windowFrame.position.set(0, 2.55, -5.22);
      const panoCanvas = document.createElement('canvas');
      panoCanvas.width = 1024;
      panoCanvas.height = 384;
      const pctx = panoCanvas.getContext('2d');
      if (pctx) {
        const sky = pctx.createLinearGradient(0, 0, 0, 230);
        sky.addColorStop(0, timeOfDay === 'day' ? '#1c3e68' : '#060e1f');
        sky.addColorStop(0.55, timeOfDay === 'day' ? '#3b6ea5' : '#0f2342');
        sky.addColorStop(1, timeOfDay === 'day' ? '#7fa8cf' : '#1b3556');
        pctx.fillStyle = sky;
        pctx.fillRect(0, 0, 1024, 384);

        // Stadium roof silhouette & glowing floodlight towers
        pctx.fillStyle = timeOfDay === 'day' ? '#1b2b42' : '#0c1626';
        pctx.beginPath();
        pctx.moveTo(0, 220);
        pctx.lineTo(140, 145);
        pctx.lineTo(884, 145);
        pctx.lineTo(1024, 220);
        pctx.lineTo(1024, 255);
        pctx.lineTo(0, 255);
        pctx.closePath();
        pctx.fill();

        // Warm glowing floodlight flares
        for (const lx of [165, 360, 664, 859]) {
          const glow = pctx.createRadialGradient(lx, 128, 3, lx, 128, 72);
          glow.addColorStop(0, 'rgba(255, 246, 214, 0.95)');
          glow.addColorStop(0.35, 'rgba(232, 199, 102, 0.35)');
          glow.addColorStop(1, 'rgba(232, 199, 102, 0)');
          pctx.fillStyle = glow;
          pctx.fillRect(lx - 75, 55, 150, 145);
        }

        // Illuminated tiered seating fascia + perspective mowed pitch below
        pctx.fillStyle = '#D4AF37';
        pctx.fillRect(110, 206, 804, 6);
        const pitchGrad = pctx.createLinearGradient(0, 235, 0, 384);
        pitchGrad.addColorStop(0, '#1e5c31');
        pitchGrad.addColorStop(1, '#2f8a48');
        pctx.fillStyle = pitchGrad;
        pctx.fillRect(0, 235, 1024, 149);

        // Perspective grass mow bands + subtle pitch touchline markings
        pctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        for (let band = 0; band < 10; band += 2) {
          const xTop = 140 + band * 76;
          const xBot = 20 + band * 100;
          pctx.beginPath();
          pctx.moveTo(xTop, 235);
          pctx.lineTo(xTop + 76, 235);
          pctx.lineTo(xBot + 100, 384);
          pctx.lineTo(xBot, 384);
          pctx.closePath();
          pctx.fill();
        }
        pctx.strokeStyle = 'rgba(248, 250, 252, 0.48)';
        pctx.lineWidth = 2;
        pctx.beginPath();
        pctx.moveTo(110, 260);
        pctx.lineTo(914, 260);
        pctx.moveTo(512, 260);
        pctx.lineTo(512, 384);
        pctx.stroke();

        // Architectural glass sheen
        const sheen = pctx.createLinearGradient(0, 0, 1024, 384);
        sheen.addColorStop(0, 'rgba(180, 215, 255, 0.12)');
        sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.02)');
        sheen.addColorStop(1, 'rgba(232, 199, 102, 0.08)');
        pctx.fillStyle = sheen;
        pctx.fillRect(0, 0, 1024, 384);
      }
      const panoTex = new THREE.CanvasTexture(panoCanvas);
      panoTex.colorSpace = THREE.SRGBColorSpace;
      const stadiumBackdrop = new THREE.Mesh(
        new THREE.PlaneGeometry(9.4, 2.95),
        new THREE.MeshBasicMaterial({ map: panoTex }),
      );
      stadiumBackdrop.position.set(0, 2.55, -5.06);

      // Vertical architectural window mullions
      for (const mx of [-3.1, 0, 3.1]) {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.0, 0.08), goldMat);
        mullion.position.set(mx, 2.55, -5.02);
        stageGroup.add(mullion);
      }

      // Mahogany Executive Desk + Brass Trim + Dual Telemetry Monitor
      const desk = new THREE.Group();
      const deskTop = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 1.5), walnutMat);
      deskTop.position.set(0, 0.82, 0);
      const deskBase = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.76, 1.25), navyWallMat);
      deskBase.position.set(0, 0.38, 0);
      const deskTrim = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.05, 1.56), goldMat);
      deskTrim.position.set(0, 0.76, 0);
      const monitorGroup = new THREE.Group();
      monitorGroup.position.set(-0.75, 0.89, -0.35);
      monitorGroup.rotation.y = 0.22;
      const bezelMat = new THREE.MeshStandardMaterial({
        color: '#0d1522',
        metalness: 0.65,
        roughness: 0.3,
      });
      const monitorBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.22), bezelMat);
      monitorBase.position.y = 0.0125;
      const monitorNeck = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.04), bezelMat);
      monitorNeck.position.set(0, 0.1, -0.04);
      const monitorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.6, 0.045), bezelMat);
      monitorFrame.position.y = 0.42;
      const screenCanvas = document.createElement('canvas');
      screenCanvas.width = 512;
      screenCanvas.height = 288;
      const sctx = screenCanvas.getContext('2d');
      if (sctx) {
        sctx.fillStyle = '#091426';
        sctx.fillRect(0, 0, 512, 288);
        sctx.fillStyle = '#0f213b';
        sctx.fillRect(16, 16, 480, 40);
        sctx.fillStyle = '#D4AF37';
        sctx.fillRect(16, 56, 480, 3);
        sctx.fillStyle = '#F2F5FA';
        sctx.font = 'bold 18px sans-serif';
        sctx.fillText('GTEX OWNER DESK · LIVE TELEMETRY', 28, 42);
        const bars = [0.68, 0.82, 0.56, 0.91, 0.74, 0.86];
        bars.forEach((v, idx) => {
          const bx = 32 + idx * 74;
          const bh = Math.round(v * 140);
          sctx.fillStyle = '#183257';
          sctx.fillRect(bx, 88, 52, 150);
          sctx.fillStyle = idx === 3 ? '#2ED68A' : '#4E8DF5';
          sctx.fillRect(bx, 238 - bh, 52, bh);
        });
        sctx.fillStyle = '#94A3B8';
        sctx.font = '14px monospace';
        sctx.fillText('CLUB GSI 86   |   SQUAD FIT 94%   |   GTX +4.2%', 28, 266);
      }
      const screenTex = new THREE.CanvasTexture(screenCanvas);
      screenTex.colorSpace = THREE.SRGBColorSpace;
      const screenFace = new THREE.Mesh(
        new THREE.PlaneGeometry(0.98, 0.52),
        new THREE.MeshBasicMaterial({ map: screenTex }),
      );
      screenFace.position.set(0, 0.42, 0.025);
      monitorGroup.add(monitorBase, monitorNeck, monitorFrame, screenFace);
      desk.add(deskTop, deskBase, deskTrim, monitorGroup);
      stageGroup.add(floor, backWall, sideWallL, sideWallR, coveTrim, windowFrame, stadiumBackdrop, desk);

      // Real Poly Haven CC0 1.0 Executive Suite Furniture GLBs
      placeGlb(token, '/models/furniture/modern_arm_chair_01.glb', {
        position: [0, 0, -1.35],
        rotationY: 0,
        targetHeight: 1.02,
      });
      placeGlb(token, '/models/furniture/modern_arm_chair_01.glb', {
        position: [-1.25, 0, 1.65],
        rotationY: Math.PI - 0.25,
        targetHeight: 0.96,
      });
      placeGlb(token, '/models/furniture/modern_wooden_cabinet.glb', {
        position: [-4.6, 0, -4.3],
        rotationY: 0,
        targetHeight: 0.92,
      });
      placeGlb(token, '/models/furniture/modern_coffee_table_01.glb', {
        position: [-3.8, 0, 2.2],
        rotationY: 0.2,
        targetHeight: 0.48,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [5.4, 0, -4.2],
        targetHeight: 1.45,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [-5.6, 0, 3.6],
        targetHeight: 1.35,
      });
      placeGlb(token, '/models/furniture/modern_ceiling_lamp_01.glb', {
        position: [0, 4.1, 0],
        targetHeight: 0.65,
      });
      // Real Pivot-Centered Championship Trophy on executive credenza
      placeGlb(token, '/models/presentation/cc0_championship_trophy.glb', {
        position: [-4.6, 0.92, -4.3],
        targetHeight: 0.72,
      });

      // Real Ara 3D Gen Sporting Director presenting brief
      const sd = currentStaff.find((s) => s.role === 'Sporting Director') || currentStaff[0];
      if (sd) {
        const handle = createAraStaffRig(sd, 'presenting');
        handle.root.position.set(2.35, 0, 1.15);
        handle.root.rotation.y = -0.58;
        stageGroup.add(handle.root);
        activeStaffHandles.push(handle);
      }
    } else if (currentLocation === 'vip_box') {
      // Luxury Architectural VIP Hospitality Box overlooking real football-stadium.glb bowl below
      targetCamRadius = 3.2;
      targetCamHeight = 2.65;
      targetLookY = 0.6;

      const suiteFloor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.25, 9), marbleMat);
      suiteFloor.position.y = -0.12;
      const rearWall = new THREE.Mesh(new THREE.BoxGeometry(14, 4.5, 0.3), navyWallMat);
      rearWall.position.set(0, 2.25, 4.35);
      const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.5, 9), navyWallMat);
      leftWall.position.set(-6.9, 2.25, 0);
      const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.5, 9), navyWallMat);
      rightWall.position.set(6.9, 2.25, 0);
      const canopyRoof = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.3, 9.4), navyWallMat);
      canopyRoof.position.set(0, 4.55, 0);
      const goldFascia = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.18, 0.2), goldMat);
      goldFascia.position.set(0, 4.4, -4.6);

      // Elevated glass balcony rail overlooking real stadium below
      const glassRail = new THREE.Mesh(new THREE.BoxGeometry(13.8, 1.12, 0.08), glassMat);
      glassRail.position.set(0, 0.58, -4.35);
      const brassRail = new THREE.Mesh(new THREE.BoxGeometry(13.9, 0.08, 0.12), goldMat);
      brassRail.position.set(0, 1.16, -4.35);

      const bar = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.08, 1.0), walnutMat);
      bar.position.set(0, 0.54, 3.4);
      const barTop = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.08, 1.15), goldMat);
      barTop.position.set(0, 1.1, 3.4);

      stageGroup.add(
        suiteFloor,
        rearWall,
        leftWall,
        rightWall,
        canopyRoof,
        goldFascia,
        glassRail,
        brassRail,
        bar,
        barTop,
      );

      // Mount real Innerscene CC0 Stadium below balcony so the VIP Box looks directly over the real arena!
      placeGlb(token, '/models/match/football-stadium.glb', {
        position: [0, -13.5, -52],
        centerXZ: true,
        groundY: false,
        scaleMultiplier: 0.75,
      });

      // Real Poly Haven CC0 1.0 VIP Hospitality Furniture
      for (const sx of [-3.6, -1.2, 1.2, 3.6]) {
        placeGlb(token, '/models/furniture/mid_century_lounge_chair.glb', {
          position: [sx, 0, -2.85],
          rotationY: Math.PI,
          targetHeight: 0.92,
        });
      }
      placeGlb(token, '/models/furniture/Sofa_01.glb', {
        position: [-3.8, 0, 0.6],
        rotationY: Math.PI * 0.62,
        targetHeight: 0.92,
      });
      placeGlb(token, '/models/furniture/modern_coffee_table_01.glb', {
        position: [-2.0, 0, 0.2],
        targetHeight: 0.46,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [-5.7, 0, -3.5],
        targetHeight: 1.45,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [5.7, 0, -3.5],
        targetHeight: 1.45,
      });
      placeGlb(token, '/models/furniture/modern_ceiling_lamp_01.glb', {
        position: [-2.8, 3.85, -0.5],
        targetHeight: 0.58,
      });
      placeGlb(token, '/models/furniture/modern_ceiling_lamp_01.glb', {
        position: [2.8, 3.85, -0.5],
        targetHeight: 0.58,
      });

      // Real Ara 3D Gen Executive welcoming guests in the VIP Box
      const hostExec = currentStaff[1] || currentStaff[0];
      if (hostExec) {
        const execHandle = createAraStaffRig(hostExec, 'confident');
        execHandle.root.position.set(3.4, 0, -0.2);
        execHandle.root.rotation.y = -0.65;
        stageGroup.add(execHandle.root);
        activeStaffHandles.push(execHandle);
      }
    } else if (currentLocation === 'boardroom') {
      targetCamRadius = 10.6;
      targetCamHeight = 4.3;
      targetLookY = 1.4;

      const floor = new THREE.Mesh(new THREE.BoxGeometry(15, 0.2, 12), marbleMat);
      floor.position.y = -0.1;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(15, 5.2, 0.3), navyWallMat);
      wall.position.set(0, 2.6, -5.8);
      const sideWallL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.2, 12), navyWallMat);
      sideWallL.position.set(-7.35, 2.6, 0);
      const sideWallR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.2, 12), navyWallMat);
      sideWallR.position.set(7.35, 2.6, 0);

      const boardCanvas = document.createElement('canvas');
      boardCanvas.width = 1024;
      boardCanvas.height = 440;
      const bctx = boardCanvas.getContext('2d');
      if (bctx) {
        bctx.fillStyle = '#071120';
        bctx.fillRect(0, 0, 1024, 440);
        bctx.fillStyle = '#0e2039';
        bctx.fillRect(24, 24, 976, 60);
        bctx.fillStyle = '#D4AF37';
        bctx.fillRect(24, 84, 976, 4);
        bctx.fillStyle = '#F2F5FA';
        bctx.font = 'bold 26px sans-serif';
        bctx.fillText(`${currentClub.name.toUpperCase()} · EXECUTIVE BOARDROOM BRIEF`, 44, 63);
        const metrics = [
          { label: 'CLUB VALUATION', val: `${currentClub.valuationGtx.toLocaleString()} GTX`, color: '#E8C766' },
          { label: 'STADIUM CAPACITY', val: `${currentClub.facilities.stadiumCapacity.toLocaleString()} SEATS`, color: '#22C58B' },
          { label: 'DIVISION PYRAMID', val: currentClub.division.toUpperCase(), color: '#60A5FA' },
        ];
        metrics.forEach((m, idx) => {
          const cx = 32 + idx * 326;
          bctx.fillStyle = '#0c1b31';
          bctx.fillRect(cx, 114, 304, 130);
          bctx.strokeStyle = '#1E3250';
          bctx.lineWidth = 2;
          bctx.strokeRect(cx, 114, 304, 130);
          bctx.fillStyle = '#9BAAC2';
          bctx.font = 'bold 16px monospace';
          bctx.fillText(m.label, cx + 22, 152);
          bctx.fillStyle = m.color;
          bctx.font = 'bold 30px sans-serif';
          bctx.fillText(m.val, cx + 22, 206);
        });
        // Subtle KPI sparkline trend bar along bottom
        bctx.strokeStyle = '#22C58B';
        bctx.lineWidth = 4;
        bctx.beginPath();
        const trend = [355, 342, 348, 326, 318, 302, 294, 282];
        trend.forEach((ty, idx) => {
          const tx = 48 + idx * 132;
          if (idx === 0) bctx.moveTo(tx, ty);
          else bctx.lineTo(tx, ty);
        });
        bctx.stroke();
        bctx.fillStyle = '#9BAAC2';
        bctx.font = '15px monospace';
        bctx.fillText('OWNER != MANAGER GOVERNANCE ACTIVE   ·   FREE ENTRY PYRAMID   ·   STAGE A/B LIVE TELEMETRY', 44, 404);
      }
      const boardTex = new THREE.CanvasTexture(boardCanvas);
      boardTex.colorSpace = THREE.SRGBColorSpace;
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(6.4, 2.7, 0.12),
        new THREE.MeshBasicMaterial({ map: boardTex }),
      );
      screen.position.set(0, 2.75, -5.6);
      const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(6.65, 2.95, 0.08), goldMat);
      screenFrame.position.set(0, 2.75, -5.66);

      // Oval Mahogany Conference Table
      const table = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.14, 32), walnutMat);
      table.scale.set(1.35, 1, 0.72);
      table.position.y = 0.84;
      const tableBase = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 0.8, 20), navyWallMat);
      tableBase.position.y = 0.4;
      stageGroup.add(floor, wall, sideWallL, sideWallR, screen, screenFrame, table, tableBase);

      // Real Poly Haven CC0 1.0 Boardroom Credenza, Plants, Ceiling Lamps & Executive Chairs
      placeGlb(token, '/models/furniture/modern_wooden_cabinet.glb', {
        position: [-4.8, 0, -4.8],
        targetHeight: 0.9,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [5.6, 0, -4.6],
        targetHeight: 1.5,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [-6.1, 0, 3.6],
        targetHeight: 1.4,
      });
      placeGlb(token, '/models/furniture/modern_ceiling_lamp_01.glb', {
        position: [-1.8, 4.3, 0],
        targetHeight: 0.62,
      });
      placeGlb(token, '/models/furniture/modern_ceiling_lamp_01.glb', {
        position: [1.8, 4.3, 0],
        targetHeight: 0.62,
      });

      // Seat 3 Real Ara 3D Gen Staff Characters around the boardroom table with Poly Haven armchairs
      const seatedStaff = currentStaff.slice(0, 3);
      const seats: Array<[number, number, number]> = [
        [-2.7, 2.65, Math.PI],
        [0, 2.95, Math.PI],
        [2.7, 2.65, Math.PI],
      ];
      seatedStaff.forEach((member, idx) => {
        const [sx, sz, rot] = seats[idx];
        const handle = createAraStaffRig(member, idx === 1 ? 'presenting' : 'seated');
        handle.root.position.set(sx, 0, sz);
        handle.root.rotation.y = rot;
        stageGroup.add(handle.root);
        activeStaffHandles.push(handle);

        placeGlb(token, '/models/furniture/modern_arm_chair_01.glb', {
          position: [sx, 0, sz + (idx === 1 ? 0.85 : 0.15)],
          rotationY: rot,
          targetHeight: 0.98,
        });
      });
    } else if (currentLocation === 'trophy_room') {
      targetCamRadius = 10.2;
      targetCamHeight = 3.5;
      targetLookY = 1.6;

      const floor = new THREE.Mesh(new THREE.BoxGeometry(15, 0.2, 12), marbleMat);
      floor.position.y = -0.1;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(15, 5.4, 0.3), navyWallMat);
      backWall.position.set(0, 2.7, -5.4);
      stageGroup.add(floor, backWall);

      // Real GTEX Awards Ceremony Stage backdrop (scaled gracefully to gallery interior)
      placeGlb(token, '/models/presentation/cc0_ceremony_stage.glb', {
        position: [0, 0, -3.2],
        targetMaxDim: 9.5,
      });
      placeGlb(token, '/models/furniture/modern_wooden_cabinet.glb', {
        position: [-5.2, 0, -4.2],
        rotationY: 0.35,
        targetHeight: 0.9,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [5.4, 0, -4.1],
        targetHeight: 1.5,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [-5.4, 0, 2.8],
        targetHeight: 1.4,
      });
      placeGlb(token, '/models/furniture/modern_ceiling_lamp_01.glb', {
        position: [0, 4.4, 0],
        targetHeight: 0.65,
      });

      const trophies =
        currentClub.facilities.trophiesWon.length > 0
          ? currentClub.facilities.trophiesWon
          : [{ id: 'placeholder-1', title: 'Club Founder Cup', season: '2026', competition: 'GTEX' }];

      // Real Bundled Trophy Plinths + Pivot-Centered Championship Trophy GLBs
      trophies.forEach((_trophy, idx) => {
        const x = (idx - (trophies.length - 1) / 2) * 2.8;
        placeGlb(token, '/models/presentation/cc0_trophy_plinth.glb', {
          position: [x, 0, -0.6],
          targetHeight: 1.18,
        });
        placeGlb(token, '/models/presentation/cc0_championship_trophy.glb', {
          position: [x, 1.18, -0.6],
          targetHeight: 0.96,
          onMounted: (cupGroup) => {
            animatedActors.push((dt) => {
              cupGroup.rotation.y += dt * 0.55;
            });
          },
        });
      });
    } else if (currentLocation === 'dressing_room') {
      targetCamRadius = 9.8;
      targetCamHeight = 3.2;
      targetLookY = 1.35;

      const floor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.2, 10), marbleMat);
      floor.position.y = -0.1;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(14, 4.6, 0.3), navyWallMat);
      backWall.position.set(0, 2.3, -4.8);
      stageGroup.add(floor, backWall);

      // Lockers with Home Club Jerseys + Timber Benches
      const kitMat = new THREE.MeshStandardMaterial({
        color: currentClub.kits.home.primary,
        roughness: 0.7,
      });
      for (let i = -2; i <= 2; i++) {
        const locker = new THREE.Group();
        locker.position.set(i * 2.2, 0, -4.1);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.6, 0.8), walnutMat);
        frame.position.y = 1.3;
        const jersey = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.82, 0.14), kitMat);
        jersey.position.set(0, 1.55, 0.44);
        const bench = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.12, 0.65), goldMat);
        bench.position.set(0, 0.48, 0.68);
        locker.add(frame, jersey, bench);
        stageGroup.add(locker);
      }

      const tunnelArch = new THREE.Mesh(
        new THREE.TorusGeometry(1.65, 0.18, 10, 24, Math.PI),
        goldMat,
      );
      tunnelArch.position.set(5.5, 1.5, 0);
      tunnelArch.rotation.y = -Math.PI / 2;
      stageGroup.add(tunnelArch);

      // Real Bundled Match Ball & Ceiling Fixtures
      placeGlb(token, '/models/match/football_pbr.glb', {
        onlyNodeName: 'football_inflated',
        position: [0, 0, 1.1],
        targetHeight: 0.34,
      });
      placeGlb(token, '/models/furniture/modern_ceiling_lamp_01.glb', {
        position: [-2.4, 4.0, -0.5],
        targetHeight: 0.56,
      });
      placeGlb(token, '/models/furniture/modern_ceiling_lamp_01.glb', {
        position: [2.4, 4.0, -0.5],
        targetHeight: 0.56,
      });

      // 2 Real 65-Bone Mixamo First-Team Footballers preparing in the dressing room
      const dressingPlayers = [
        { num: 9, skin: '#7c4d32', x: -1.65, z: -1.4, rot: 0.35, gk: false },
        { num: 1, skin: '#e6be9a', x: 1.75, z: -1.2, rot: -0.4, gk: true },
      ];
      dressingPlayers.forEach((dp, idx) => {
        const rig = createFootballerRig({
          kit: currentClub.kits.home,
          shirtNumber: dp.num,
          isGoalkeeper: dp.gk,
          skinTone: dp.skin,
          hairColor: '#1a1715',
          heightMeters: dp.gk ? 1.88 : 1.82,
        });
        rig.staminaRing.visible = false;
        stageGroup.add(rig.root);
        activeFootballerRigs.push(rig);
        animatedActors.push((dt, t) => {
          rig.updateFromState(
            {
              id: `dr-${idx}`,
              name: `Player #${dp.num}`,
              team: 'home',
              shirtNumber: dp.num,
              role: dp.gk ? 'GK' : 'ST',
              gsi: 85,
              x: 52.5 + dp.x,
              z: 34 + dp.z,
              vx: 0,
              vz: 0,
              facingRad: Math.PI / 2 - dp.rot,
              staminaPct: 100,
              distanceCoveredM: 0,
              sprintsCount: 0,
              hasBall: false,
              yellowCards: 0,
              injured: false,
              isSubstitute: false,
              animState: 'idle',
              animTimer: 0,
              skinTone: dp.skin,
              hairColor: '#1a1715',
              heightMeters: dp.gk ? 1.88 : 1.82,
              tacticalIntent: 'hold_line',
            },
            dt,
            t,
          );
        });
      });
    } else if (currentLocation === 'academy_ground') {
      targetCamRadius = 25;
      targetCamHeight = 10.5;
      targetLookY = 1.4;

      const turf = new THREE.Mesh(
        new THREE.PlaneGeometry(66, 44),
        new THREE.MeshStandardMaterial({
          map: createPitchTurfTexture(2),
          color: 0xffffff,
          roughness: 0.88,
        }),
      );
      turf.rotation.x = -Math.PI / 2;
      stageGroup.add(turf);

      // Real Academy Building, Training Corner, Goal Frame, and PBR Match Ball
      placeGlb(token, '/models/campus/academy_complex.glb', {
        position: [-22, 0, -16],
        rotationY: 0.35,
        targetMaxDim: 18,
      });
      placeGlb(token, '/models/presentation/cc0_training_corner.glb', {
        position: [15, 0, -10],
        rotationY: -0.4,
        targetMaxDim: 11,
      });
      placeGlb(token, '/models/match/goal_frame.glb', {
        position: [0, 0, -14.5],
        rotationY: 0,
        targetHeight: 2.55,
      });
      placeGlb(token, '/models/match/football_pbr.glb', {
        onlyNodeName: 'football_inflated',
        position: [0, 0, 0],
        targetHeight: 0.38,
      });
      placeGlb(token, '/models/campus/campus_tree_cluster.glb', {
        position: [23, 0, -15],
        targetHeight: 7,
      });

      // 4 Real 65-Bone Mixamo Youth Academy Footballers actively running drills
      const youthSkins = ['#6f452d', '#e0b390', '#ecc4a5', '#5a3622'];
      for (let i = 0; i < 4; i++) {
        const rig = createFootballerRig({
          kit: currentClub.kits.third,
          shirtNumber: 21 + i,
          isGoalkeeper: i === 3,
          skinTone: youthSkins[i],
          hairColor: '#1a1715',
          heightMeters: 1.76 + i * 0.03,
        });
        stageGroup.add(rig.root);
        activeFootballerRigs.push(rig);
        const angleBase = (i / 4) * Math.PI * 2;
        animatedActors.push((dt, t) => {
          const a = angleBase + t * 0.65;
          const x = 52.5 + Math.cos(a) * 8.5;
          const z = 34 + Math.sin(a) * 6.0;
          rig.updateFromState(
            {
              id: `acad-${i}`,
              name: `Prospect ${i + 1}`,
              team: 'home',
              shirtNumber: 21 + i,
              role: i === 3 ? 'GK' : 'CM',
              gsi: 74,
              x,
              z,
              vx: -Math.sin(a) * 4.8,
              vz: Math.cos(a) * 4.0,
              facingRad: Math.atan2(Math.cos(a), -Math.sin(a)),
              staminaPct: 86,
              distanceCoveredM: 0,
              sprintsCount: 0,
              hasBall: i === 0,
              yellowCards: 0,
              injured: false,
              isSubstitute: false,
              animState: i === 0 ? 'dribble' : 'run',
              animTimer: 0,
              skinTone: youthSkins[i],
              hairColor: '#1a1715',
              heightMeters: 1.76 + i * 0.03,
              tacticalIntent: 'carry',
            },
            dt,
            t,
          );
        });
      }

      // Real Ara 3D Gen Head of Youth Development (`The_Gym_Instructor.glb`) coaching from touchline
      const hyd = currentStaff.find((s) => s.role === 'Head of Youth Dev') || currentStaff[0];
      if (hyd) {
        const coachHandle = createAraStaffRig(hyd, 'presenting');
        coachHandle.root.position.set(0, 0, 9.2);
        coachHandle.root.rotation.y = Math.PI;
        stageGroup.add(coachHandle.root);
        activeStaffHandles.push(coachHandle);
      }
    } else if (currentLocation === 'private_jet') {
      // Real Bundled Sovereign 900X Executive Jet + Fleet Terminal + Executive Fleet + Poly Haven VIP Lounge
      targetCamRadius = 21;
      targetCamHeight = 7.2;
      targetLookY = 2.1;

      const tarmac = new THREE.Mesh(
        new THREE.CircleGeometry(75, 42),
        new THREE.MeshStandardMaterial({ color: '#141c28', roughness: 0.88, metalness: 0.08 }),
      );
      tarmac.rotation.x = -Math.PI / 2;
      stageGroup.add(tarmac);

      // Gold runway centerline markings + VIP red/gold boarding carpet
      for (let i = -3; i <= 3; i++) {
        const stripe = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.24), goldMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.position.set(i * 6.0, 0.02, 8.8);
        stageGroup.add(stripe);
      }
      const carpet = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 7.2), goldMat);
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.set(2.4, 0.025, 4.8);
      stageGroup.add(carpet);

      // Real Bundled Sovereign 900X Executive Jet GLB
      placeGlb(token, '/models/presentation/sovereign_900x_jet.glb', {
        position: [0, 0, -1.5],
        rotationY: 0.32,
        targetMaxDim: 18.5,
      });

      // Real GTEX Executive Fleet Terminal Hangar + Executive SUV + Hypercar
      placeGlb(token, '/models/campus/executive_fleet_terminal.glb', {
        position: [-16, 0, -14],
        rotationY: 0.55,
        targetMaxDim: 19,
      });
      placeGlb(token, '/models/presentation/executive_suv.glb', {
        position: [9.5, 0.02, 5.2],
        rotationY: -0.75,
        targetMaxDim: 5.0,
      });
      placeGlb(token, '/models/presentation/veloce_gt9_hypercar.glb', {
        position: [-8.8, 0.02, 6.2],
        rotationY: 0.85,
        targetMaxDim: 4.6,
      });

      // Poly Haven CC0 1.0 VIP Boarding Lounge Furniture on Tarmac Apron
      placeGlb(token, '/models/furniture/Sofa_01.glb', {
        position: [-4.2, 0.02, 8.2],
        rotationY: Math.PI,
        targetHeight: 0.9,
      });
      placeGlb(token, '/models/furniture/modern_coffee_table_01.glb', {
        position: [-4.2, 0.02, 6.5],
        targetHeight: 0.45,
      });
      placeGlb(token, '/models/furniture/mid_century_lounge_chair.glb', {
        position: [-1.8, 0.02, 7.4],
        rotationY: -Math.PI / 2,
        targetHeight: 0.88,
      });
      placeGlb(token, '/models/furniture/potted_plant_04.glb', {
        position: [0.8, 0.02, 7.6],
        targetHeight: 1.4,
      });

      // Real Ara 3D Gen Executive welcoming at the VIP carpet
      const exec = currentStaff[0];
      if (exec) {
        const handle = createAraStaffRig(exec, 'handshake');
        handle.root.position.set(2.4, 0, 5.8);
        handle.root.rotation.y = 0.15;
        stageGroup.add(handle.root);
        activeStaffHandles.push(handle);
      }
    }

    syncTelemetry();
  }

  function applyAtmosphere() {
    if (timeOfDay === 'day') {
      scene.background = new THREE.Color('#3b6a9c');
      scene.fog = new THREE.FogExp2('#3b6a9c', 0.0036);
      keyLight.intensity = 2.35;
      hemi.intensity = 1.25;
    } else {
      scene.background = new THREE.Color('#071120');
      scene.fog = new THREE.FogExp2('#071120', 0.0046);
      keyLight.intensity = 1.95;
      hemi.intensity = 1.02;
    }
  }

  applyAtmosphere();
  buildLocation();

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      host.resize(entry.contentRect.width, entry.contentRect.height, camera);
    }
  });
  resizeObserver.observe(container);

  let telemetryTick = 0;

  host.startLoop((dt, elapsed) => {
    for (const h of activeStaffHandles) h.update(dt, elapsed);
    for (const fn of animatedActors) fn(dt, elapsed);

    const isInteriorSuite =
      currentLocation === 'executive_office' ||
      currentLocation === 'vip_box' ||
      currentLocation === 'dressing_room' ||
      currentLocation === 'trophy_room';
    const orbitAngle = isInteriorSuite
      ? Math.sin(elapsed * 0.26) * 0.34 + userYawOffset
      : elapsed * 0.14 + userYawOffset;
    const desiredX = Math.sin(orbitAngle) * targetCamRadius;
    const desiredZ = Math.cos(orbitAngle) * targetCamRadius;
    const k = 1 - Math.exp(-4.2 * dt);
    camera.position.x += (desiredX - camera.position.x) * k;
    camera.position.y += (targetCamHeight - camera.position.y) * k;
    camera.position.z += (desiredZ - camera.position.z) * k;
    const lookZ = currentLocation === 'vip_box' ? -6.5 : 0;
    camera.lookAt(0, targetLookY, lookZ);

    renderer.render(scene, camera);

    telemetryTick += 1;
    if (telemetryTick % 12 === 1) {
      syncTelemetry();
    }
  });

  return {
    setLocation(loc) {
      if (loc === currentLocation) return;
      currentLocation = loc;
      buildLocation();
    },
    setTimeOfDay(mode) {
      timeOfDay = mode;
      applyAtmosphere();
    },
    updateClubData(club, staff) {
      currentClub = club;
      currentStaff = staff;
      buildLocation();
    },
    dispose() {
      disposed = true;
      buildToken += 1;
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      resizeObserver.disconnect();
      host.dispose();
    },
  };
}
