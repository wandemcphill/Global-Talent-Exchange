import * as THREE from 'three';
import { MatchSnapshot, PitchPlayerState } from '../../../engine/match/matchTypes';
import { createGtexWebGLHost, GtexWebGLHostHandle } from '../GtexWebGLHost';
import {
  createContactShadowTexture,
  createGtexLedPerimeterTexture,
  createPitchTurfTexture,
  createStadiumFasciaTexture,
} from '../proceduralTextures';
import { ArticulatedFootballerRig, createFootballerRig } from '../characters/FootballerRig';
import {
  ActiveOverheadNameplate,
  OverheadNameplateRole,
  selectActiveOverheadNameplates,
} from '../playerNameplateSelector';

export type BroadcastCameraMode =
  | 'auto_tv'
  | 'broadcast_main'
  | 'tactical_high'
  | 'sideline'
  | 'goal_cam'
  | 'closeup_ball';

export type StadiumLightingMode = 'night_floodlit' | 'golden_hour' | 'daylight';

export interface MatchPitch3DController {
  setCameraMode: (mode: BroadcastCameraMode) => void;
  setLightingMode: (mode: StadiumLightingMode) => void;
  setNameplatesVisible: (visible: boolean) => void;
  updateSnapshot: (snapshot: MatchSnapshot) => void;
  dispose: () => void;
}

const _desiredCamPos = new THREE.Vector3();
const _desiredLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3(0, 0.5, -2);
const _projVec = new THREE.Vector3();

const ROLE_STYLES: Record<OverheadNameplateRole, { border: string; accent: string }> = {
  ON_BALL: { border: 'rgba(212, 175, 55, 0.94)', accent: '#E8C766' },
  RECEIVING: { border: 'rgba(34, 197, 139, 0.92)', accent: '#22C58B' },
  PASSED: { border: 'rgba(78, 141, 245, 0.86)', accent: '#94B8F8' },
  TACKLE: { border: 'rgba(239, 168, 59, 0.92)', accent: '#EFA83B' },
  PRESSING: { border: 'rgba(240, 82, 58, 0.90)', accent: '#F87171' },
  MARKING: { border: 'rgba(148, 163, 184, 0.78)', accent: '#CBD5E1' },
  TRAILING: { border: 'rgba(240, 82, 58, 0.95)', accent: '#FCA5A5' },
};

/**
 * Full FM23 & GTEX Premier League 3D Championship Stadium Scene:
 * - Lush mowed FIFA turf + 4 animated corner flags + sloped 3D goal stanchions & taut nets
 * - 360° wrap-around scrolling GTEX LED perimeter boards (with dynamic GOAL! flash)
 * - Concrete stadium apron, stepped concrete aisles, upper fascia ribbon, 1,150+ instanced fans
 * - Pitchside broadcast camera jib crane tracking live play
 * - 22 articulated footballers + referee + 3D match ball + overhead active player nameplates
 * - 6 exponentially damped TV broadcast cameras framed to GTEX Premier League reference angles
 */
export function mountMatchPitch3DScene(
  container: HTMLElement,
  initialSnapshot: MatchSnapshot,
  onContextStatus?: (status: 'ready' | 'lost') => void,
): MatchPitch3DController {
  const host: GtexWebGLHostHandle = createGtexWebGLHost(
    container,
    () => onContextStatus?.('lost'),
    () => onContextStatus?.('ready'),
  );
  const { scene, renderer, budget } = host;

  const camera = new THREE.PerspectiveCamera(
    39,
    Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
    0.5,
    460,
  );
  camera.position.set(0, 19.5, 37.5);
  camera.lookAt(0, 0.5, -2.5);

  let cameraMode: BroadcastCameraMode = 'auto_tv';
  let latestSnapshot: MatchSnapshot = initialSnapshot;

  // Lighting rig (warm sunlit key + cool sky/turf hemisphere fill + subtle rim — <= 1 shadow caster)
  const hemiLight = new THREE.HemisphereLight('#d6ebff', '#254229', 1.12);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff8e8', 2.25);
  keyLight.position.set(44, 68, 46);
  keyLight.castShadow = budget.shadowsEnabled;
  if (budget.shadowsEnabled) {
    keyLight.shadow.mapSize.set(budget.shadowMapSize, budget.shadowMapSize);
    keyLight.shadow.camera.left = -65;
    keyLight.shadow.camera.right = 65;
    keyLight.shadow.camera.top = 45;
    keyLight.shadow.camera.bottom = -45;
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 175;
    keyLight.shadow.bias = -0.0005;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#7db6ff', 0.55);
  rimLight.position.set(-55, 42, -52);
  scene.add(rimLight);

  scene.background = new THREE.Color('#27405c');
  scene.fog = new THREE.FogExp2('#27405c', 0.0022);

  // Extended stadium apron concrete concourse (grounded architectural surround like FM23)
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(360, 300),
    new THREE.MeshStandardMaterial({ color: '#39434f', roughness: 0.92, metalness: 0.05 }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.09;
  scene.add(outerGround);

  // Inner concrete track / perimeter walkway around pitch
  const trackApron = new THREE.Mesh(
    new THREE.PlaneGeometry(132, 92),
    new THREE.MeshStandardMaterial({ color: '#5b6572', roughness: 0.88, metalness: 0.06 }),
  );
  trackApron.rotation.x = -Math.PI / 2;
  trackApron.position.y = -0.03;
  trackApron.receiveShadow = true;
  scene.add(trackApron);

  // FIFA Championship Pitch Turf (115m x 76m grass apron with 105x68 markings)
  const turfTex = createPitchTurfTexture(budget.maxAnisotropy);
  const pitchMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(115, 76),
    new THREE.MeshStandardMaterial({
      map: turfTex,
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.02,
    }),
  );
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = true;
  scene.add(pitchMesh);

  // 360° Wrap-Around Animated GTEX LED Perimeter Boards (North, South, West, East)
  const ledMainTex = createGtexLedPerimeterTexture(false);
  ledMainTex.repeat.set(3.2, 1);
  const ledGoalTex = createGtexLedPerimeterTexture(true);
  ledGoalTex.repeat.set(3.2, 1);

  const ledEndMainTex = createGtexLedPerimeterTexture(false);
  ledEndMainTex.repeat.set(2.1, 1);
  const ledEndGoalTex = createGtexLedPerimeterTexture(true);
  ledEndGoalTex.repeat.set(2.1, 1);

  const ledSideMat = new THREE.MeshStandardMaterial({
    map: ledMainTex,
    color: 0xffffff,
    emissive: '#142a1e',
    emissiveMap: ledMainTex,
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.1,
  });
  const ledEndMat = new THREE.MeshStandardMaterial({
    map: ledEndMainTex,
    color: 0xffffff,
    emissive: '#142a1e',
    emissiveMap: ledEndMainTex,
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.1,
  });
  const ledBackMat = new THREE.MeshStandardMaterial({ color: '#111824', roughness: 0.72, metalness: 0.35 });

  function buildLedWall(
    width: number,
    posX: number,
    posZ: number,
    rotY: number,
    mat: THREE.MeshStandardMaterial,
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.set(posX, 0.58, posZ);
    g.rotation.y = rotY;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(width, 1.16, 0.36), ledBackMat);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width, 1.08), mat);
    face.position.z = 0.19;
    g.add(housing, face);
    return g;
  }

  scene.add(
    buildLedWall(114.6, 0, -38.2, 0, ledSideMat),
    buildLedWall(114.6, 0, 38.2, Math.PI, ledSideMat),
    buildLedWall(76.4, -57.3, 0, Math.PI / 2, ledEndMat),
    buildLedWall(76.4, 57.3, 0, -Math.PI / 2, ledEndMat),
  );

  // 4 Authentic FIFA Corner Flags with animated cloth pennants
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.3 });
  const flagClothMat = new THREE.MeshStandardMaterial({
    color: '#D4AF37',
    roughness: 0.65,
    side: THREE.DoubleSide,
  });
  const cornerPennants: THREE.Mesh[] = [];
  for (const [cx, cz] of [
    [-52.5, -34],
    [52.5, -34],
    [-52.5, 34],
    [52.5, 34],
  ]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.55, 8), flagPoleMat);
    pole.position.set(cx, 0.775, cz);
    const pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.3), flagClothMat);
    pennant.position.set(cx + 0.23, 1.38, cz);
    cornerPennants.push(pennant);
    scene.add(pole, pennant);
  }

  // Authentic Sloped FIFA 3D Goal Frames (7.32m wide x 2.44m high) with back stanchions & taut nets
  const postMat = new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.24, metalness: 0.45 });
  const stanchionMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.35, metalness: 0.55 });
  const netMat = new THREE.MeshStandardMaterial({
    color: '#eef4fa',
    roughness: 0.85,
    transparent: true,
    opacity: 0.34,
    wireframe: true,
  });

  function buildGoal(side: -1 | 1): THREE.Group {
    const g = new THREE.Group();
    const x = side * 52.5;
    const depth = 2.35;
    const postGeo = new THREE.CylinderGeometry(0.072, 0.072, 2.48, 10);
    const leftPost = new THREE.Mesh(postGeo, postMat);
    leftPost.position.set(x, 1.24, -3.66);
    const rightPost = new THREE.Mesh(postGeo, postMat);
    rightPost.position.set(x, 1.24, 3.66);
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 7.46, 10), postMat);
    crossbar.rotation.x = Math.PI / 2;
    crossbar.position.set(x, 2.46, 0);

    // Back ground frame & diagonal stanchions
    const backBar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 7.42, 8), stanchionMat);
    backBar.rotation.x = Math.PI / 2;
    backBar.position.set(x + side * depth, 0.05, 0);

    for (const zSide of [-3.66, 3.66]) {
      const topSupport = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.45, 8), stanchionMat);
      topSupport.rotation.z = Math.PI / 2;
      topSupport.position.set(x + side * 0.72, 2.44, zSide);
      const backSlope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.65, 8), stanchionMat);
      backSlope.rotation.z = side * 0.34;
      backSlope.position.set(x + side * 1.9, 1.25, zSide);
      g.add(topSupport, backSlope);
    }

    // Net panels (back, top, left side, right side)
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(7.32, 2.55, 18, 7), netMat);
    backNet.position.set(x + side * 1.92, 1.24, 0);
    backNet.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    backNet.rotation.order = 'YXZ';
    backNet.rotation.x = -0.32;

    const topNet = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 7.32, 5, 18), netMat);
    topNet.rotation.x = Math.PI / 2;
    topNet.position.set(x + side * 0.78, 2.45, 0);

    const sideNetL = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.44, 6, 7), netMat);
    sideNetL.position.set(x + side * 1.05, 1.22, -3.66);
    const sideNetR = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.44, 6, 7), netMat);
    sideNetR.position.set(x + side * 1.05, 1.22, 3.66);

    g.add(leftPost, rightPost, crossbar, backBar, backNet, topNet, sideNetL, sideNetR);
    return g;
  }
  scene.add(buildGoal(-1), buildGoal(1));

  // Technical Area Dugouts (Home & Away on North touchline)
  const dugoutFrameMat = new THREE.MeshStandardMaterial({ color: '#142338', roughness: 0.35, metalness: 0.65 });
  const dugoutGlassMat = new THREE.MeshStandardMaterial({
    color: '#94b8e6',
    transparent: true,
    opacity: 0.32,
    roughness: 0.12,
    metalness: 0.3,
  });
  const seatBenchMat = new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.45, metalness: 0.28 });
  for (const offsetX of [-16, 16]) {
    const dugout = new THREE.Group();
    dugout.position.set(offsetX, 0, -40.2);
    const base = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.18, 2.2), dugoutFrameMat);
    base.position.y = 0.09;
    const back = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.05, 0.12), dugoutGlassMat);
    back.position.set(0, 1.1, -0.95);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.14, 2.35), dugoutFrameMat);
    roof.position.set(0, 2.18, 0.05);
    const seats = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.42, 0.55), seatBenchMat);
    seats.position.set(0, 0.45, -0.35);
    dugout.add(base, back, roof, seats);
    scene.add(dugout);
  }

  // Pitchside Broadcast Camera Jib Crane (visible behind NW apron like FM23 broadcast!)
  const craneGroup = new THREE.Group();
  craneGroup.position.set(-46, 0, -40.8);
  const craneBase = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 2.2), dugoutFrameMat);
  craneBase.position.y = 0.18;
  const cranePost = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 3.2, 8), dugoutFrameMat);
  cranePost.position.y = 1.8;
  const craneArmPivot = new THREE.Group();
  craneArmPivot.position.set(0, 3.35, 0);
  const craneArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 6.4), dugoutFrameMat);
  craneArm.position.z = 1.8;
  const cameraHead = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.72), postMat);
  cameraHead.position.set(0, -0.15, 5.0);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.32, 10), ledBackMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, -0.15, 5.45);
  craneArmPivot.add(craneArm, cameraHead, lens);
  craneGroup.add(craneBase, cranePost, craneArmPivot);
  scene.add(craneGroup);

  // Multi-Tier Architectural Championship Grandstands with Concrete Retaining Wall, Fascia Ribbon & Stepped Aisles
  const concreteMat = new THREE.MeshStandardMaterial({ color: '#273446', roughness: 0.85, metalness: 0.1 });
  const aisleMat = new THREE.MeshStandardMaterial({ color: '#9ca7b5', roughness: 0.82, metalness: 0.08 });
  const roofSteelMat = new THREE.MeshStandardMaterial({ color: '#111c2d', roughness: 0.42, metalness: 0.65 });
  const goldTrimMat = new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.25, metalness: 0.85 });
  const fasciaTex = createStadiumFasciaTexture();
  fasciaTex.repeat.set(5, 1);
  const fasciaMat = new THREE.MeshStandardMaterial({ map: fasciaTex, color: 0xffffff, roughness: 0.45 });

  function buildGrandstand(
    length: number,
    posX: number,
    posZ: number,
    rotY: number,
    includeRoof: boolean = true,
  ): THREE.Group {
    const stand = new THREE.Group();
    stand.position.set(posX, 0, posZ);
    stand.rotation.y = rotY;

    // Front concrete retaining wall + secondary sponsor fascia ribbon
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(length, 1.75, 0.6), concreteMat);
    frontWall.position.set(0, 0.88, 1.8);
    const fasciaStrip = new THREE.Mesh(new THREE.PlaneGeometry(length - 1, 0.9), fasciaMat);
    fasciaStrip.position.set(0, 1.15, 2.12);
    stand.add(frontWall, fasciaStrip);

    // 6 Lower tier stepped rows
    for (let t = 0; t < 6; t++) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(length, 1.55, 2.7), concreteMat);
      deck.position.set(0, 1.3 + t * 1.48, -t * 2.35);
      stand.add(deck);
    }

    // Concrete stepped staircase aisles dividing seating blocks (signature FM23 & GTEX stadium detail!)
    const aisleCount = Math.max(3, Math.floor(length / 24));
    for (let a = 0; a < aisleCount; a++) {
      const ax = -length * 0.42 + (a / Math.max(1, aisleCount - 1)) * length * 0.84;
      const stairRamp = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.4, 15.8), aisleMat);
      stairRamp.position.set(ax, 5.25, -6.1);
      stairRamp.rotation.x = 0.56;
      stand.add(stairRamp);
    }

    if (includeRoof) {
      // VIP Executive Skybox fascia between tiers
      const vipFascia = new THREE.Mesh(
        new THREE.BoxGeometry(length * 0.96, 2.5, 1.3),
        new THREE.MeshStandardMaterial({
          color: '#1b3152',
          emissive: '#3a2b0d',
          emissiveIntensity: 0.35,
          roughness: 0.25,
          metalness: 0.72,
        }),
      );
      vipFascia.position.set(0, 11.4, -14.8);
      stand.add(vipFascia);

      // Upper tier + Cantilever Roof + Gold Fascia Trim
      const upperTier = new THREE.Mesh(new THREE.BoxGeometry(length, 6.2, 9.2), concreteMat);
      upperTier.position.set(0, 15.6, -19.8);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(length + 4, 0.7, 22), roofSteelMat);
      roof.position.set(0, 22.0, -12.8);
      const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(length + 4, 0.35, 0.45), goldTrimMat);
      roofTrim.position.set(0, 21.85, -1.8);
      stand.add(upperTier, roof, roofTrim);
    }
    return stand;
  }

  scene.add(
    buildGrandstand(122, 0, -45.5, 0, true),
    buildGrandstand(122, 0, 49.0, Math.PI, false),
    buildGrandstand(84, -64.5, 0, Math.PI / 2, true),
    buildGrandstand(84, 64.5, 0, -Math.PI / 2, true),
  );

  // 4 Floodlight Pylons in Stadium Corners
  const floodBulbMat = new THREE.MeshStandardMaterial({
    color: '#fff9e6',
    emissive: '#ffe9b8',
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  for (const [fx, fz] of [
    [-65, -47],
    [65, -47],
    [-65, 47],
    [65, 47],
  ]) {
    const pylon = new THREE.Group();
    pylon.position.set(fx, 0, fz);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 1.12, 34, 8), roofSteelMat);
    tower.position.y = 17;
    const head = new THREE.Mesh(new THREE.BoxGeometry(6.5, 3.6, 1.2), floodBulbMat);
    head.position.y = 34.5;
    head.lookAt(0, 0, 0);
    pylon.add(tower, head);
    scene.add(pylon);
  }

  // Dense Instanced Stadium Crowd (1,120 spectators in home/away club colors with clear aisle gaps)
  const crowdCount = 1120;
  const crowdGeo = new THREE.BoxGeometry(0.54, 1.12, 0.44);
  const crowdMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdCount);
  const dummy = new THREE.Object3D();
  const cColor = new THREE.Color();
  const homeColor = initialSnapshot.home.kit.primary;
  const awayColor = initialSnapshot.away.kit.primary;
  const fanPalette = [
    homeColor,
    homeColor,
    '#16a34a',
    '#E8C766',
    '#f1f5f9',
    awayColor,
    '#1e3a6e',
    '#334155',
  ];

  const crowdBasePositions: Array<{ x: number; y: number; z: number; scaleY: number }> = [];
  for (let i = 0; i < crowdCount; i++) {
    const tier = i % 6;
    const isNorth = i < 720;
    let px = 0;
    let py = 0;
    let pz = 0;
    if (isNorth) {
      const idx = i;
      const colRatio = (idx % 120) / 119;
      let colX = (colRatio - 0.5) * 114;
      // Nudge slightly away from aisle bands so stairs stay cleanly visible
      for (const aisleX of [-51.2, -25.6, 0, 25.6, 51.2]) {
        if (Math.abs(colX - aisleX) < 1.35) {
          colX += colX >= aisleX ? 1.45 : -1.45;
        }
      }
      px = colX;
      py = 2.45 + tier * 1.48;
      pz = -45.5 - tier * 2.35 + ((i * 7) % 3) * 0.22;
    } else {
      const endSide = i % 2 === 0 ? -1 : 1;
      const localIdx = i - 720;
      const colRatio = (localIdx % 67) / 66;
      const colZ = (colRatio - 0.5) * 74;
      px = endSide * (64.5 + tier * 2.35);
      py = 2.45 + tier * 1.48;
      pz = colZ;
    }
    const scaleY = 0.88 + (i % 5) * 0.05;
    crowdBasePositions.push({ x: px, y: py, z: pz, scaleY });
    dummy.position.set(px, py, pz);
    dummy.scale.set(1, scaleY, 1);
    dummy.updateMatrix();
    crowdMesh.setMatrixAt(i, dummy.matrix);
    cColor.set(fanPalette[(i * 3 + tier) % fanPalette.length]);
    crowdMesh.setColorAt(i, cColor);
  }
  crowdMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  crowdMesh.frustumCulled = false;
  scene.add(crowdMesh);

  // 3D Match Ball + Ground Shadow
  const ballGroup = new THREE.Group();
  const ballMesh = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.24, 2),
    new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.28, metalness: 0.06 }),
  );
  ballMesh.castShadow = true;
  const ballBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.242, 0.022, 6, 18),
    new THREE.MeshStandardMaterial({ color: '#0F1C30', roughness: 0.45 }),
  );
  ballMesh.add(ballBand);
  ballGroup.add(ballMesh);
  scene.add(ballGroup);

  const ballShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.32, 16),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    }),
  );
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.position.y = 0.022;
  scene.add(ballShadow);

  // Referee rig (distinct black & gold kit)
  const refereeRig = createFootballerRig({
    kit: {
      primary: '#11161f',
      secondary: '#1d2633',
      accent: '#E8C766',
      shorts: '#0d1118',
      socks: '#11161f',
      gkPrimary: '#11161f',
      pattern: 'solid',
      clubTag: 'REF',
    },
    shirtNumber: 0,
    isGoalkeeper: false,
    skinTone: '#d9ac89',
    hairColor: '#2a2420',
    heightMeters: 1.81,
  });
  refereeRig.staminaRing.visible = false;
  scene.add(refereeRig.root);

  // 22 Articulated Footballer Rigs keyed by team slot index (0..21)
  const playerRigs: ArticulatedFootballerRig[] = initialSnapshot.players.map((p) => {
    const setup = p.team === 'home' ? initialSnapshot.home : initialSnapshot.away;
    const rig = createFootballerRig({
      kit: setup.kit,
      shirtNumber: p.shirtNumber,
      isGoalkeeper: p.role === 'GK',
      skinTone: p.skinTone,
      hairColor: p.hairColor,
      heightMeters: p.heightMeters,
    });
    scene.add(rig.root);
    return rig;
  });

  function setLightingMode(mode: StadiumLightingMode) {
    if (mode === 'daylight') {
      scene.background = new THREE.Color('#27405c');
      scene.fog = new THREE.FogExp2('#27405c', 0.0022);
      keyLight.color.set('#fff8e8');
      keyLight.intensity = 2.25;
      hemiLight.color.set('#d6ebff');
      hemiLight.groundColor.set('#254229');
      hemiLight.intensity = 1.12;
      floodBulbMat.emissiveIntensity = 1.1;
    } else if (mode === 'golden_hour') {
      scene.background = new THREE.Color('#22243b');
      scene.fog = new THREE.FogExp2('#2d2538', 0.0028);
      keyLight.color.set('#ffb86c');
      keyLight.intensity = 2.2;
      hemiLight.color.set('#9ab4e6');
      hemiLight.groundColor.set('#223225');
      hemiLight.intensity = 0.92;
      floodBulbMat.emissiveIntensity = 1.9;
    } else {
      scene.background = new THREE.Color('#091529');
      scene.fog = new THREE.FogExp2('#091529', 0.003);
      keyLight.color.set('#fff3d9');
      keyLight.intensity = 2.05;
      hemiLight.color.set('#8cb8e8');
      hemiLight.groundColor.set('#162c20');
      hemiLight.intensity = 0.88;
      floodBulbMat.emissiveIntensity = 2.4;
    }
  }

  // Pre-allocated 5-slot projected broadcast nameplate pool (zero GC, zero React re-renders per frame, zero SVG)
  let nameplatesVisible = true;
  const nameplateLayer = document.createElement('div');
  nameplateLayer.setAttribute('data-testid', 'gtex-3d-overhead-nameplates');
  nameplateLayer.style.position = 'absolute';
  nameplateLayer.style.inset = '0';
  nameplateLayer.style.pointerEvents = 'none';
  nameplateLayer.style.overflow = 'hidden';
  nameplateLayer.style.zIndex = '6';
  container.appendChild(nameplateLayer);

  interface NameplateSlot {
    root: HTMLDivElement;
    card: HTMLDivElement;
    swatch: HTMLSpanElement;
    nameText: HTMLSpanElement;
    roleText: HTMLSpanElement;
    pointer: HTMLSpanElement;
    lastKey: string;
  }

  const MAX_NAMEPLATES = 5;
  const nameplatePool: NameplateSlot[] = [];
  for (let i = 0; i < MAX_NAMEPLATES; i++) {
    const slotRoot = document.createElement('div');
    slotRoot.style.position = 'absolute';
    slotRoot.style.left = '0';
    slotRoot.style.top = '0';
    slotRoot.style.display = 'none';
    slotRoot.style.willChange = 'transform';

    const card = document.createElement('div');
    card.style.display = 'flex';
    card.style.alignItems = 'center';
    card.style.gap = '5px';
    card.style.padding = '2px 7px 2px 5px';
    card.style.borderRadius = '5px';
    card.style.backgroundColor = 'rgba(8, 17, 30, 0.90)';
    card.style.border = '1px solid rgba(46, 74, 115, 0.82)';
    card.style.boxShadow = '0 4px 12px rgba(2, 6, 13, 0.55)';
    card.style.whiteSpace = 'nowrap';
    card.style.fontFamily = "'Plus Jakarta Sans', system-ui, sans-serif";
    card.style.fontSize = '11px';
    card.style.lineHeight = '1.25';

    const swatch = document.createElement('span');
    swatch.style.display = 'inline-block';
    swatch.style.width = '3px';
    swatch.style.height = '12px';
    swatch.style.borderRadius = '2px';
    swatch.style.flexShrink = '0';

    const nameText = document.createElement('span');
    nameText.style.color = '#F2F5FA';
    nameText.style.fontWeight = '600';

    const sep = document.createElement('span');
    sep.textContent = '·';
    sep.style.color = '#6B7E9B';
    sep.setAttribute('aria-hidden', 'true');

    const roleText = document.createElement('span');
    roleText.style.fontSize = '9.5px';
    roleText.style.fontWeight = '700';
    roleText.style.letterSpacing = '0.04em';

    card.appendChild(swatch);
    card.appendChild(nameText);
    card.appendChild(sep);
    card.appendChild(roleText);

    const pointer = document.createElement('span');
    pointer.style.display = 'block';
    pointer.style.width = '0';
    pointer.style.height = '0';
    pointer.style.margin = '0 auto';
    pointer.style.borderLeft = '4px solid transparent';
    pointer.style.borderRight = '4px solid transparent';
    pointer.style.borderTop = '5px solid rgba(212, 175, 55, 0.9)';

    slotRoot.appendChild(card);
    slotRoot.appendChild(pointer);
    nameplateLayer.appendChild(slotRoot);

    nameplatePool.push({
      root: slotRoot,
      card,
      swatch,
      nameText,
      roleText,
      pointer,
      lastKey: '',
    });
  }

  let viewportWidth = Math.max(container.clientWidth, 1);
  let viewportHeight = Math.max(container.clientHeight, 1);

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const { width, height } = entry.contentRect;
      viewportWidth = Math.max(width, 1);
      viewportHeight = Math.max(height, 1);
      host.resize(width, height, camera);
    }
  });
  resizeObserver.observe(container);

  function updateOverheadNameplates(snap: MatchSnapshot): void {
    const showPlates =
      nameplatesVisible && snap.phase !== 'pre_match' && snap.phase !== 'lineups';

    if (!showPlates) {
      for (let i = 0; i < nameplatePool.length; i++) {
        nameplatePool[i].root.style.display = 'none';
      }
      return;
    }

    const activePlates: ActiveOverheadNameplate[] = selectActiveOverheadNameplates(
      snap,
      MAX_NAMEPLATES,
    );
    const placed: Array<{ x: number; y: number }> = [];

    camera.updateMatrixWorld();

    // Reserve right rail width on wide desktop so nameplates stay cleanly inside the pitch view
    const rightMargin = viewportWidth >= 1024 ? 265 : 28;

    for (let i = 0; i < MAX_NAMEPLATES; i++) {
      const slot = nameplatePool[i];
      const plate = activePlates[i];
      if (!plate) {
        slot.root.style.display = 'none';
        continue;
      }

      _projVec.set(plate.worldX, plate.worldY, plate.worldZ);
      _projVec.project(camera);

      if (_projVec.z < -1 || _projVec.z > 1) {
        slot.root.style.display = 'none';
        continue;
      }

      const rawX = (_projVec.x * 0.5 + 0.5) * viewportWidth;
      const rawY = (-_projVec.y * 0.5 + 0.5) * viewportHeight;

      if (
        rawX < 32 ||
        rawX > viewportWidth - rightMargin ||
        rawY < 74 ||
        rawY > viewportHeight - 130
      ) {
        slot.root.style.display = 'none';
        continue;
      }

      const screenX = rawX;
      let screenY = rawY - 8;

      for (let pIdx = 0; pIdx < placed.length; pIdx++) {
        const other = placed[pIdx];
        if (Math.abs(screenX - other.x) < 118 && Math.abs(screenY - other.y) < 26) {
          screenY = Math.max(74, other.y - 28);
        }
      }
      placed.push({ x: screenX, y: screenY });

      const key = `${plate.playerId}:${plate.role}:${plate.teamColor}`;
      if (slot.lastKey !== key) {
        slot.lastKey = key;
        const styleCfg = ROLE_STYLES[plate.role];
        slot.swatch.style.backgroundColor = plate.teamColor;
        slot.nameText.textContent = `#${plate.shirtNumber} ${plate.shortName}`;
        slot.roleText.textContent = plate.roleLabel;
        slot.roleText.style.color = styleCfg.accent;
        slot.card.style.borderColor = styleCfg.border;
        slot.pointer.style.borderTopColor = styleCfg.border;
        slot.root.setAttribute('data-player-name', plate.fullName);
        slot.root.setAttribute('data-player-role', plate.role);
      }

      slot.root.style.display = 'block';
      slot.root.style.transform = `translate3d(${screenX.toFixed(1)}px, ${screenY.toFixed(
        1,
      )}px, 0) translate(-50%, -100%)`;
    }
  }

  let wasGoalLed = false;

  host.startLoop((dt, elapsed) => {
    const snap = latestSnapshot;
    const ballX = snap.ball.x - 52.5;
    const ballZ = snap.ball.z - 34;
    const ballY = Math.max(0.24, snap.ball.y);

    // Animate 360° scrolling LED perimeter boards & swap to GOAL! flash during goal replay
    const isGoalLed = snap.slowMoTimer > 0;
    if (isGoalLed !== wasGoalLed) {
      wasGoalLed = isGoalLed;
      ledSideMat.map = isGoalLed ? ledGoalTex : ledMainTex;
      ledSideMat.emissiveMap = isGoalLed ? ledGoalTex : ledMainTex;
      ledSideMat.emissiveIntensity = isGoalLed ? 0.92 : 0.55;
      ledEndMat.map = isGoalLed ? ledEndGoalTex : ledEndMainTex;
      ledEndMat.emissiveMap = isGoalLed ? ledEndGoalTex : ledEndMainTex;
      ledEndMat.emissiveIntensity = isGoalLed ? 0.92 : 0.55;
      ledSideMat.needsUpdate = true;
      ledEndMat.needsUpdate = true;
    }
    const scrollRate = isGoalLed ? 0.14 : 0.048;
    ledMainTex.offset.x = (ledMainTex.offset.x + dt * scrollRate) % 1;
    ledEndMainTex.offset.x = (ledEndMainTex.offset.x + dt * scrollRate) % 1;
    ledGoalTex.offset.x = (ledGoalTex.offset.x + dt * scrollRate) % 1;
    ledEndGoalTex.offset.x = (ledEndGoalTex.offset.x + dt * scrollRate) % 1;

    // Subtle wind flutter on corner flags & live crane pan toward the ball
    for (let f = 0; f < cornerPennants.length; f++) {
      cornerPennants[f].rotation.y = Math.sin(elapsed * 4.2 + f * 1.4) * 0.28;
    }
    craneArmPivot.rotation.y = Math.atan2(ballX - craneGroup.position.x, ballZ - craneGroup.position.z);

    // Crowd celebration bounce during goals (zero allocation)
    if (isGoalLed) {
      for (let i = 0; i < crowdCount; i += 3) {
        const base = crowdBasePositions[i];
        const hop = Math.abs(Math.sin(elapsed * 9 + i)) * 0.35;
        dummy.position.set(base.x, base.y + hop, base.z);
        dummy.scale.set(1, base.scaleY, 1);
        dummy.updateMatrix();
        crowdMesh.setMatrixAt(i, dummy.matrix);
      }
      crowdMesh.instanceMatrix.needsUpdate = true;
    }

    // Update 3D ball & shadow
    ballGroup.position.set(ballX, ballY, ballZ);
    const ballSpeed = Math.hypot(snap.ball.vx, snap.ball.vz);
    ballMesh.rotation.x += dt * ballSpeed * 1.4;
    ballMesh.rotation.z -= dt * snap.ball.spin * 1.2;
    ballShadow.position.set(ballX, 0.022, ballZ);
    const shadowScale = THREE.MathUtils.clamp(1 - ballY * 0.06, 0.45, 1.0);
    ballShadow.scale.set(shadowScale, shadowScale, 1);

    // Update all 22 articulated footballers
    for (let i = 0; i < Math.min(playerRigs.length, snap.players.length); i++) {
      playerRigs[i].updateFromState(snap.players[i], dt, elapsed);
    }

    // Update referee
    const refState: PitchPlayerState = {
      id: 'referee',
      name: 'Referee',
      team: 'home',
      shirtNumber: 0,
      role: 'CM',
      gsi: 80,
      x: snap.referee.x,
      z: snap.referee.z,
      vx: 0,
      vz: 0,
      facingRad: snap.referee.facingRad,
      staminaPct: 100,
      distanceCoveredM: 0,
      sprintsCount: 0,
      hasBall: false,
      yellowCards: 0,
      injured: false,
      isSubstitute: false,
      animState: snap.referee.gesture === 'goal' ? 'celebrate' : 'jog',
      animTimer: 0,
      skinTone: '#d9ac89',
      hairColor: '#2a2420',
      heightMeters: 1.81,
      tacticalIntent: 'hold_line',
    };
    refereeRig.updateFromState(refState, dt, elapsed);

    // GTEX Premier League Broadcast Camera Director (smooth exponential damping)
    const isNearGoal = Math.abs(ballX) > 33;
    const effectiveMode: BroadcastCameraMode =
      cameraMode === 'auto_tv'
        ? snap.slowMoTimer > 0
          ? 'closeup_ball'
          : isNearGoal
            ? 'goal_cam'
            : 'broadcast_main'
        : cameraMode;

    if (snap.phase === 'pre_match' || snap.phase === 'lineups') {
      const orbitAngle = elapsed * 0.22;
      _desiredCamPos.set(Math.cos(orbitAngle) * 62, 30, Math.sin(orbitAngle) * 50);
      _desiredLookAt.set(0, 1.5, 0);
    } else if (effectiveMode === 'tactical_high') {
      _desiredCamPos.set(ballX * 0.45, 52, 36);
      _desiredLookAt.set(ballX * 0.55, 0, ballZ * 0.35);
    } else if (effectiveMode === 'sideline') {
      _desiredCamPos.set(ballX * 0.72, 9.2, 37.5);
      _desiredLookAt.set(ballX, 1.4, ballZ);
    } else if (effectiveMode === 'goal_cam') {
      // Dramatic 3/4 angled penalty-box TV angle showing full goal, net, corner flag & crowd
      const endSign = ballX >= 0 ? 1 : -1;
      _desiredCamPos.set(endSign * 31, 15.5, 31.5 + ballZ * 0.14);
      _desiredLookAt.set(endSign * 44.5, 1.2, ballZ * 0.35 - 2);
    } else if (effectiveMode === 'closeup_ball') {
      _desiredCamPos.set(ballX - 10.5, 6.8, ballZ + 13.5);
      _desiredLookAt.set(ballX, 1.2, ballZ);
    } else {
      // GTEX Premier League Main Broadcast Cam — crisp stadium bowl, large readable athletes, LED boards framed cleanly
      _desiredCamPos.set(ballX * 0.62, 19.2, 36.8 + ballZ * 0.16);
      _desiredLookAt.set(ballX * 0.78, 0.7, ballZ * 0.42 - 3.2);
    }

    const dampK = 1 - Math.exp(-3.6 * dt);
    camera.position.lerp(_desiredCamPos, dampK);
    _currentLookAt.lerp(_desiredLookAt, dampK);
    camera.lookAt(_currentLookAt);

    renderer.render(scene, camera);
    updateOverheadNameplates(snap);
  });

  onContextStatus?.('ready');

  return {
    setCameraMode(mode) {
      cameraMode = mode;
    },
    setLightingMode,
    setNameplatesVisible(visible) {
      nameplatesVisible = visible;
      updateOverheadNameplates(latestSnapshot);
    },
    updateSnapshot(snap) {
      latestSnapshot = snap;
    },
    dispose() {
      resizeObserver.disconnect();
      nameplateLayer.remove();
      host.dispose();
    },
  };
}
