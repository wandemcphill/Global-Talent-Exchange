import * as THREE from 'three';
import { AraStaffMember, OwnedClubRecord } from '../../../domain/gtexWorldState';
import { createGtexWebGLHost, disposeObject3D } from '../GtexWebGLHost';
import {
  createArchitecturalSurfaceTexture,
  createPitchTurfTexture,
} from '../proceduralTextures';
import { AraStaffCharacterHandle, createAraStaffRig } from '../characters/AraStaffRig';
import { createFootballerRig } from '../characters/FootballerRig';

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
 * Interactive 3D Living Club World & Facilities Scene (Phases 5, 8 & 9).
 * Renders all 8 institutional GTEX 3D locations with procedural PBR surfaces,
 * Ara 3D staff characters, pivot-centered Championship Trophy, Academy drills,
 * and the in-house PBR Private Jet Cabin & Cockpit (zero paid assets).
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
    360,
  );

  const hemi = new THREE.HemisphereLight('#9ec5f2', '#172233', 0.95);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#ffefd0', 1.9);
  keyLight.position.set(16, 26, 18);
  keyLight.castShadow = budget.shadowsEnabled;
  scene.add(keyLight);

  const goldAccentLight = new THREE.PointLight('#E8C766', 18, 28, 1.6);
  goldAccentLight.position.set(0, 5.2, 2);
  scene.add(goldAccentLight);

  let currentLocation: ClubWorldLocationId = initialLocation;
  let currentClub = initialClub;
  let currentStaff = initialStaff;
  let timeOfDay: 'night' | 'day' = 'night';

  const stageGroup = new THREE.Group();
  scene.add(stageGroup);

  const activeStaffHandles: AraStaffCharacterHandle[] = [];
  const animatedActors: Array<(dt: number, elapsed: number) => void> = [];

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

  function buildLocation() {
    disposeObject3D(stageGroup);
    stageGroup.clear();
    activeStaffHandles.length = 0;
    animatedActors.length = 0;
    userYawOffset = 0;

    const marbleMat = new THREE.MeshStandardMaterial({
      map: createArchitecturalSurfaceTexture('marble-navy'),
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.25,
    });
    const walnutMat = new THREE.MeshStandardMaterial({
      map: createArchitecturalSurfaceTexture('walnut-wood'),
      color: 0xffffff,
      roughness: 0.45,
      metalness: 0.08,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#D4AF37',
      roughness: 0.22,
      metalness: 0.88,
    });
    const navyWallMat = new THREE.MeshStandardMaterial({
      color: '#0d1a2e',
      roughness: 0.72,
      metalness: 0.14,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: '#1b283c',
      roughness: 0.54,
      metalness: 0.06,
    });
    const creamLeatherMat = new THREE.MeshStandardMaterial({
      color: '#e8dec8',
      roughness: 0.48,
      metalness: 0.05,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#9bc4ec',
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    if (currentLocation === 'stadium_campus') {
      targetCamRadius = 48;
      targetCamHeight = 24;
      targetLookY = 3.5;

      // Ground terrain
      const ground = new THREE.Mesh(
        new THREE.CircleGeometry(95, 48),
        new THREE.MeshStandardMaterial({ color: '#14261c', roughness: 0.92 }),
      );
      ground.rotation.x = -Math.PI / 2;
      stageGroup.add(ground);

      // Central Championship Stadium Bowl (scales with club.facilities.stadiumStage 1..4)
      const bowlScale = 0.78 + currentClub.facilities.stadiumStage * 0.11;
      const stadiumGroup = new THREE.Group();
      stadiumGroup.scale.set(bowlScale, bowlScale, bowlScale);
      const outerBowl = new THREE.Mesh(
        new THREE.CylinderGeometry(18, 15.5, 7.2, 32, 1, true),
        new THREE.MeshStandardMaterial({ color: '#162742', roughness: 0.55, metalness: 0.4, side: THREE.DoubleSide }),
      );
      outerBowl.position.y = 3.6;
      const roofRing = new THREE.Mesh(new THREE.TorusGeometry(16.8, 1.35, 10, 36), navyWallMat);
      roofRing.rotation.x = Math.PI / 2;
      roofRing.position.y = 7.2;
      const goldHalo = new THREE.Mesh(new THREE.TorusGeometry(17.5, 0.25, 8, 36), goldMat);
      goldHalo.rotation.x = Math.PI / 2;
      goldHalo.position.y = 7.4;
      const innerTurf = new THREE.Mesh(
        new THREE.PlaneGeometry(20, 13.5),
        new THREE.MeshStandardMaterial({ map: createPitchTurfTexture(2), color: 0xffffff, roughness: 0.85 }),
      );
      innerTurf.rotation.x = -Math.PI / 2;
      innerTurf.position.y = 0.12;
      stadiumGroup.add(outerBowl, roofRing, goldHalo, innerTurf);
      stageGroup.add(stadiumGroup);

      // Club HQ Executive Tower
      const hq = new THREE.Group();
      hq.position.set(-24, 0, -10);
      const hqBody = new THREE.Mesh(new THREE.BoxGeometry(10, 12, 8), navyWallMat);
      hqBody.position.y = 6;
      const hqGlass = new THREE.Mesh(new THREE.BoxGeometry(10.2, 8.5, 6.2), glassMat);
      hqGlass.position.y = 6.5;
      const hqCrown = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.5, 8.4), goldMat);
      hqCrown.position.y = 12.1;
      hq.add(hqBody, hqGlass, hqCrown);
      stageGroup.add(hq);

      // Academy Complex & Training Pitch
      const acadPitch = new THREE.Mesh(
        new THREE.PlaneGeometry(18, 12),
        new THREE.MeshStandardMaterial({ map: createPitchTurfTexture(2), color: 0xffffff, roughness: 0.88 }),
      );
      acadPitch.rotation.x = -Math.PI / 2;
      acadPitch.position.set(24, 0.08, 10);
      stageGroup.add(acadPitch);

      const medLab = new THREE.Mesh(new THREE.BoxGeometry(9, 4.5, 7), marbleMat);
      medLab.position.set(22, 2.25, -12);
      stageGroup.add(medLab);

      // Active Construction Crane if Stadium Expansion is underway
      if (currentClub.facilities.underConstruction || currentClub.facilities.stadiumStage < 4) {
        const crane = new THREE.Group();
        crane.position.set(14, 0, -16);
        const mast = new THREE.Mesh(new THREE.BoxGeometry(0.9, 18, 0.9), goldMat);
        mast.position.y = 9;
        const jib = new THREE.Mesh(new THREE.BoxGeometry(13, 0.7, 0.7), goldMat);
        jib.position.set(-4, 17.5, 0);
        crane.add(mast, jib);
        stageGroup.add(crane);
        animatedActors.push((_dt, t) => {
          crane.rotation.y = Math.sin(t * 0.4) * 0.35;
        });
      }
    } else if (currentLocation === 'executive_office') {
      targetCamRadius = 9.5;
      targetCamHeight = 3.8;
      targetLookY = 1.4;

      const floor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.2, 11), marbleMat);
      floor.position.y = -0.1;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(14, 5.2, 0.3), navyWallMat);
      backWall.position.set(0, 2.6, -5.4);
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.2, 11), navyWallMat);
      sideWall.position.set(-6.9, 2.6, 0);

      // Panoramic stadium window overlooking green pitch glow
      const windowFrame = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.2, 0.25), goldMat);
      windowFrame.position.set(0, 2.5, -5.22);
      const stadiumBackdrop = new THREE.Mesh(
        new THREE.PlaneGeometry(9.2, 2.8),
        new THREE.MeshBasicMaterial({ map: createPitchTurfTexture(2) }),
      );
      stadiumBackdrop.position.set(0, 2.5, -5.06);

      // Mahogany Executive Desk + Brass Trim + Monitor
      const desk = new THREE.Group();
      const deskTop = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.14, 1.5), walnutMat);
      deskTop.position.set(0, 0.82, 0);
      const deskBase = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.76, 1.25), navyWallMat);
      deskBase.position.set(0, 0.38, 0);
      const deskTrim = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.05, 1.56), goldMat);
      deskTrim.position.set(0, 0.76, 0);
      const monitor = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.56, 0.05),
        new THREE.MeshStandardMaterial({ color: '#1b3860', emissive: '#14335c', emissiveIntensity: 0.9 }),
      );
      monitor.position.set(-0.75, 1.22, -0.35);
      desk.add(deskTop, deskBase, deskTrim, monitor);

      // Leather Executive Chair + Guest Armchairs
      const chair = new THREE.Group();
      chair.position.set(0, 0, -1.25);
      const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.18, 0.8), leatherMat);
      chairSeat.position.set(0, 0.52, 0);
      const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.05, 0.18), leatherMat);
      chairBack.position.set(0, 1.08, -0.34);
      chair.add(chairSeat, chairBack);

      // Standing Sporting Director presenting brief
      const sd = currentStaff.find((s) => s.role === 'Sporting Director') || currentStaff[0];
      if (sd) {
        const handle = createAraStaffRig(sd, 'presenting');
        handle.root.position.set(2.4, 0, 1.2);
        handle.root.rotation.y = -0.6;
        stageGroup.add(handle.root);
        activeStaffHandles.push(handle);
      }

      stageGroup.add(floor, backWall, sideWall, windowFrame, stadiumBackdrop, desk, chair);
    } else if (currentLocation === 'vip_box') {
      // Authentic in-house PBR VIP Executive Hospitality Box (replaces defective dugout duplicate royal_penthouse_box.glb)
      targetCamRadius = 1.6;
      targetCamHeight = 2.75;
      targetLookY = 0.5;

      const suiteFloor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.25, 8.5), marbleMat);
      suiteFloor.position.y = -0.12;
      const rearWall = new THREE.Mesh(new THREE.BoxGeometry(14, 4.4, 0.3), navyWallMat);
      rearWall.position.set(0, 2.2, 4.1);
      const canopyRoof = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.3, 9.2), navyWallMat);
      canopyRoof.position.set(0, 4.45, 0);
      const goldFascia = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.18, 0.2), goldMat);
      goldFascia.position.set(0, 4.3, -4.5);

      // Elevated glass balcony overlooking stadium pitch below
      const glassRail = new THREE.Mesh(new THREE.BoxGeometry(13.8, 1.15, 0.08), glassMat);
      glassRail.position.set(0, 0.6, -4.15);
      const brassRail = new THREE.Mesh(new THREE.BoxGeometry(13.9, 0.08, 0.12), goldMat);
      brassRail.position.set(0, 1.2, -4.15);

      const stadiumPitchBelow = new THREE.Mesh(
        new THREE.PlaneGeometry(42, 28),
        new THREE.MeshStandardMaterial({ map: createPitchTurfTexture(2), color: 0xffffff, roughness: 0.85 }),
      );
      stadiumPitchBelow.rotation.x = -Math.PI / 2;
      stadiumPitchBelow.position.set(0, -4.8, -19);

      // 6 Tiered VIP Leather Executive Seats
      for (let i = -2.5; i <= 2.5; i += 1.0) {
        const seat = new THREE.Group();
        seat.position.set(i * 1.75, 0, -2.5);
        const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 0.85), creamLeatherMat);
        cushion.position.y = 0.5;
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.2), creamLeatherMat);
        back.position.set(0, 0.98, 0.35);
        const goldArm = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.08, 0.72), goldMat);
        goldArm.position.y = 0.72;
        seat.add(cushion, back, goldArm);
        stageGroup.add(seat);
      }

      // Hospitality Lounge Bar Counter tucked along rear wall behind camera
      const bar = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.1, 1.0), walnutMat);
      bar.position.set(0, 0.55, 3.35);
      const barTop = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.08, 1.15), goldMat);
      barTop.position.set(0, 1.12, 3.35);

      stageGroup.add(suiteFloor, rearWall, canopyRoof, goldFascia, glassRail, brassRail, stadiumPitchBelow, bar, barTop);
    } else if (currentLocation === 'boardroom') {
      targetCamRadius = 11;
      targetCamHeight = 4.6;
      targetLookY = 1.4;

      const floor = new THREE.Mesh(new THREE.BoxGeometry(15, 0.2, 12), marbleMat);
      floor.position.y = -0.1;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(15, 5, 0.3), navyWallMat);
      wall.position.set(0, 2.5, -5.8);
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(6.2, 2.6, 0.12),
        new THREE.MeshStandardMaterial({ color: '#112a4d', emissive: '#1e3c6b', emissiveIntensity: 0.8 }),
      );
      screen.position.set(0, 2.7, -5.6);
      const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(6.45, 2.85, 0.08), goldMat);
      screenFrame.position.set(0, 2.7, -5.66);

      // Oval Mahogany Conference Table
      const table = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.14, 32), walnutMat);
      table.scale.set(1.35, 1, 0.72);
      table.position.y = 0.84;
      const tableBase = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 0.8, 20), navyWallMat);
      tableBase.position.y = 0.4;
      stageGroup.add(floor, wall, screen, screenFrame, table, tableBase);

      // Seat 3 Employed Ara Staff Characters around the table
      const seatedStaff = currentStaff.slice(0, 3);
      const seats: Array<[number, number, number]> = [
        [-2.8, 2.6, Math.PI],
        [0, 2.9, Math.PI],
        [2.8, 2.6, Math.PI],
      ];
      seatedStaff.forEach((member, idx) => {
        const [sx, sz, rot] = seats[idx];
        const handle = createAraStaffRig(member, idx === 1 ? 'presenting' : 'seated');
        handle.root.position.set(sx, 0, sz);
        handle.root.rotation.y = rot;
        stageGroup.add(handle.root);
        activeStaffHandles.push(handle);
      });
    } else if (currentLocation === 'trophy_room') {
      targetCamRadius = 9.5;
      targetCamHeight = 3.4;
      targetLookY = 1.6;

      const floor = new THREE.Mesh(new THREE.BoxGeometry(13, 0.2, 10), marbleMat);
      floor.position.y = -0.1;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(13, 5, 0.3), navyWallMat);
      backWall.position.set(0, 2.5, -4.8);
      stageGroup.add(floor, backWall);

      const trophies = currentClub.facilities.trophiesWon.length > 0
        ? currentClub.facilities.trophiesWon
        : [{ id: 'placeholder-1', title: 'Club Founder Cup', season: '2026', competition: 'GTEX' }];

      // Render pivot-centered Championship Trophies on marble & glass pedestals
      trophies.forEach((_trophy, idx) => {
        const x = (idx - (trophies.length - 1) / 2) * 3.2;
        const pedestal = new THREE.Group();
        pedestal.position.set(x, 0, -1.2);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.25, 1.15), marbleMat);
        plinth.position.y = 0.625;
        const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.04), goldMat);
        plaque.position.set(0, 0.9, 0.59);
        const glassCase = new THREE.Mesh(new THREE.BoxGeometry(1.08, 1.45, 1.08), glassMat);
        glassCase.position.y = 1.98;

        // Pivot-centered Championship Cup (LatheGeometry modeling cc0_championship_trophy proportions)
        const cupPoints = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.24, 0.0),
          new THREE.Vector2(0.2, 0.1),
          new THREE.Vector2(0.08, 0.26),
          new THREE.Vector2(0.11, 0.45),
          new THREE.Vector2(0.34, 0.72),
          new THREE.Vector2(0.38, 0.96),
          new THREE.Vector2(0.32, 0.96),
          new THREE.Vector2(0.26, 0.68),
          new THREE.Vector2(0.0, 0.52),
        ];
        const cup = new THREE.Mesh(new THREE.LatheGeometry(cupPoints, 28), goldMat);
        cup.position.y = 1.26;
        // Handles
        const handleGeo = new THREE.TorusGeometry(0.18, 0.025, 8, 18);
        const lHandle = new THREE.Mesh(handleGeo, goldMat);
        lHandle.position.set(-0.34, 1.95, 0);
        const rHandle = new THREE.Mesh(handleGeo, goldMat);
        rHandle.position.set(0.34, 1.95, 0);

        const cupGroup = new THREE.Group();
        cupGroup.add(cup, lHandle, rHandle);
        pedestal.add(plinth, plaque, cupGroup, glassCase);
        stageGroup.add(pedestal);
        animatedActors.push((dt) => {
          cupGroup.rotation.y += dt * 0.55;
        });
      });
    } else if (currentLocation === 'dressing_room') {
      targetCamRadius = 10.5;
      targetCamHeight = 3.6;
      targetLookY = 1.4;

      const floor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.2, 10), marbleMat);
      floor.position.y = -0.1;
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(14, 4.6, 0.3), navyWallMat);
      backWall.position.set(0, 2.3, -4.8);
      stageGroup.add(floor, backWall);

      // Lockers with Home Club Jerseys + Timber Benches
      const kitMat = new THREE.MeshStandardMaterial({ color: currentClub.kits.home.primary, roughness: 0.7 });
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

      // Tunnel Exit Portal Glow
      const tunnelArch = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.18, 10, 24, Math.PI), goldMat);
      tunnelArch.position.set(5.5, 1.5, 0);
      tunnelArch.rotation.y = -Math.PI / 2;
      stageGroup.add(tunnelArch);
    } else if (currentLocation === 'academy_ground') {
      targetCamRadius = 24;
      targetCamHeight = 10;
      targetLookY = 1.3;

      const turf = new THREE.Mesh(
        new THREE.PlaneGeometry(52, 36),
        new THREE.MeshStandardMaterial({ map: createPitchTurfTexture(2), color: 0xffffff, roughness: 0.88 }),
      );
      turf.rotation.x = -Math.PI / 2;
      stageGroup.add(turf);

      // Training cones + mini goal
      const coneMat = new THREE.MeshStandardMaterial({ color: '#EFA83B', roughness: 0.45 });
      for (let i = -3; i <= 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.48, 12), coneMat);
        cone.position.set(i * 2.4, 0.24, 0);
        stageGroup.add(cone);
      }

      // 4 Youth Academy Mixamo-style footballers actively running drills
      const youthSkins = ['#6f452d', '#e0b390', '#ecc4a5', '#5a3622'];
      for (let i = 0; i < 4; i++) {
        const rig = createFootballerRig({
          kit: currentClub.kits.third,
          shirtNumber: 21 + i,
          isGoalkeeper: i === 3,
          skinTone: youthSkins[i],
          hairColor: '#1a1715',
          heightMeters: 1.76,
        });
        stageGroup.add(rig.root);
        const angleBase = (i / 4) * Math.PI * 2;
        animatedActors.push((dt, t) => {
          const a = angleBase + t * 0.7;
          const x = 52.5 + Math.cos(a) * 9;
          const z = 34 + Math.sin(a) * 6.5;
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
              vx: -Math.sin(a) * 5.2,
              vz: Math.cos(a) * 4.2,
              facingRad: Math.atan2(Math.cos(a), -Math.sin(a)),
              staminaPct: 86,
              distanceCoveredM: 0,
              sprintsCount: 0,
              hasBall: i === 0,
              yellowCards: 0,
              injured: false,
              isSubstitute: false,
              animState: 'run',
              animTimer: 0,
              skinTone: youthSkins[i],
              hairColor: '#1a1715',
              heightMeters: 1.76,
              tacticalIntent: 'carry',
            },
            dt,
            t,
          );
        });
      }

      // Ara Head of Youth Development observing from touchline
      const hyd = currentStaff.find((s) => s.role === 'Head of Youth Dev') || currentStaff[0];
      if (hyd) {
        const coachHandle = createAraStaffRig(hyd, 'presenting');
        coachHandle.root.position.set(0, 0, 9.5);
        coachHandle.root.rotation.y = Math.PI;
        stageGroup.add(coachHandle.root);
        activeStaffHandles.push(coachHandle);
      }
    } else if (currentLocation === 'private_jet') {
      // In-house PBR Executive Jet Exterior + Walkable Cutaway Cabin & Cockpit (Paid Phase 9 jet strictly excluded!)
      targetCamRadius = 18;
      targetCamHeight = 6.2;
      targetLookY = 2.0;

      const tarmac = new THREE.Mesh(
        new THREE.CircleGeometry(65, 36),
        new THREE.MeshStandardMaterial({ color: '#141c28', roughness: 0.88, metalness: 0.08 }),
      );
      tarmac.rotation.x = -Math.PI / 2;
      stageGroup.add(tarmac);

      // Runway gold centerline markings
      for (let i = -3; i <= 3; i++) {
        const stripe = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.24), goldMat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.position.set(i * 5.5, 0.02, 7.5);
        stageGroup.add(stripe);
      }

      const fuselageMat = new THREE.MeshStandardMaterial({
        color: '#eef2f7',
        roughness: 0.24,
        metalness: 0.45,
        side: THREE.DoubleSide,
      });
      const navyStripeMat = new THREE.MeshStandardMaterial({ color: '#0d1e38', roughness: 0.35, metalness: 0.5 });

      const jet = new THREE.Group();
      jet.position.y = 1.95;

      // Lower fuselage trough (DoubleSide cutaway open on top/front so Executive Cabin & Cockpit shine inside)
      const lowerHull = new THREE.Mesh(
        new THREE.CylinderGeometry(1.45, 1.45, 13.5, 24, 1, true, 0, Math.PI),
        fuselageMat,
      );
      lowerHull.rotation.z = Math.PI / 2;
      lowerHull.rotation.x = -Math.PI * 0.5;
      const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.14, 2.5), walnutMat);
      cabinFloor.position.y = -0.35;

      // Swept wings + winglets + twin turbofans + T-tail
      const wingMat = new THREE.MeshStandardMaterial({ color: '#dce4ef', roughness: 0.3, metalness: 0.55 });
      const leftWing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 7.4), wingMat);
      leftWing.position.set(-0.5, -0.5, 4.4);
      leftWing.rotation.y = -0.35;
      const rightWing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 7.4), wingMat);
      rightWing.position.set(-0.5, -0.5, -4.4);
      rightWing.rotation.y = 0.35;
      const tailFin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3.6, 0.22), navyStripeMat);
      tailFin.position.set(-6.4, 1.8, 0);
      const tailGold = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.35, 0.26), goldMat);
      tailGold.position.set(-6.4, 2.8, 0);

      // Nose cone + Cockpit instrument console & dual pilot seats
      const nose = new THREE.Mesh(new THREE.ConeGeometry(1.42, 3.2, 20), fuselageMat);
      nose.rotation.z = -Math.PI / 2;
      nose.position.set(8.3, 0, 0);
      const cockpitDash = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.7, 2.0),
        new THREE.MeshStandardMaterial({ color: '#0b172a', emissive: '#1e5094', emissiveIntensity: 0.8 }),
      );
      cockpitDash.position.set(5.6, 0.15, 0);

      // Executive Cabin: 4 cream leather club seats + walnut conference table + gold trim
      for (const sx of [-2.2, 1.4]) {
        for (const sz of [-0.72, 0.72]) {
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.95, 0.72), creamLeatherMat);
          seat.position.set(sx, 0.15, sz);
          jet.add(seat);
        }
      }
      const cabinTable = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.9), walnutMat);
      cabinTable.position.set(-0.4, 0.35, 0);
      const cabinTrim = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.1, 0.1), goldMat);
      cabinTrim.position.set(0, -0.24, 1.38);

      // Boarding stairs + Red/Gold VIP carpet leading to jet door
      const stairs = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.6, 2.4), navyStripeMat);
      stairs.position.set(3.4, -1.15, 2.6);
      const carpet = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 6.2), goldMat);
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.set(3.4, -1.93, 6.4);

      jet.add(lowerHull, cabinFloor, leftWing, rightWing, tailFin, tailGold, nose, cockpitDash, cabinTable, cabinTrim, stairs, carpet);
      stageGroup.add(jet);
    }
  }

  function applyAtmosphere() {
    if (timeOfDay === 'day') {
      scene.background = new THREE.Color('#3b6a9c');
      scene.fog = new THREE.FogExp2('#3b6a9c', 0.0045);
      keyLight.intensity = 2.3;
      hemi.intensity = 1.15;
    } else {
      scene.background = new THREE.Color('#071120');
      scene.fog = new THREE.FogExp2('#071120', 0.006);
      keyLight.intensity = 1.85;
      hemi.intensity = 0.9;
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

  host.startLoop((dt, elapsed) => {
    for (const h of activeStaffHandles) h.update(dt, elapsed);
    for (const fn of animatedActors) fn(dt, elapsed);

    const isInteriorSuite =
      currentLocation === 'executive_office' || currentLocation === 'vip_box' || currentLocation === 'dressing_room';
    const orbitAngle = isInteriorSuite
      ? Math.sin(elapsed * 0.28) * 0.36 + userYawOffset
      : elapsed * 0.14 + userYawOffset;
    const desiredX = Math.sin(orbitAngle) * targetCamRadius;
    const desiredZ = Math.cos(orbitAngle) * targetCamRadius;
    const k = 1 - Math.exp(-4.2 * dt);
    camera.position.x += (desiredX - camera.position.x) * k;
    camera.position.y += (targetCamHeight - camera.position.y) * k;
    camera.position.z += (desiredZ - camera.position.z) * k;
    const lookZ = currentLocation === 'vip_box' ? -4.5 : 0;
    camera.lookAt(0, targetLookY, lookZ);

    renderer.render(scene, camera);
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
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      resizeObserver.disconnect();
      host.dispose();
    },
  };
}
