import * as THREE from 'three';
import { MatchSnapshot, PitchPlayerState } from '../../../engine/match/matchTypes';
import { createGtexWebGLHost, GtexWebGLHostHandle } from '../GtexWebGLHost';
import {
  createContactShadowTexture,
  createGtexLedPerimeterTexture,
  createPitchTurfRoughnessTexture,
  createPitchTurfTexture,
} from '../proceduralTextures';
import { ArticulatedFootballerRig, createFootballerRig } from '../characters/FootballerRig';
import {
  ActiveOverheadNameplate,
  OverheadNameplateRole,
  selectActiveOverheadNameplates,
} from '../playerNameplateSelector';
import { getAssetReadinessTelemetry, loadStaticGlbInstance } from '../assets/gtexGlbLoader';

export type BroadcastCameraMode =
  | 'auto_tv'
  | 'broadcast_main'
  | 'tactical_high'
  | 'sideline'
  | 'goal_cam'
  | 'closeup_ball';

export type StadiumLightingMode = 'night_floodlit' | 'golden_hour' | 'daylight';

export interface MatchPitch3DReadiness {
  totalPlayers: number;
  mixamoLoadedCount: number;
  all22MixamoLoaded: boolean;
  refereeMixamoLoaded: boolean;
  stadiumLoaded: boolean;
  ballLoaded: boolean;
  dugoutsLoaded: boolean;
  scoreboardLoaded: boolean;
  activeClipsSample: string[];
  failedAssets: Array<{ url: string; error: string }>;
}

export interface MatchPitch3DController {
  setCameraMode: (mode: BroadcastCameraMode) => void;
  setLightingMode: (mode: StadiumLightingMode) => void;
  setNameplatesVisible: (visible: boolean) => void;
  updateSnapshot: (snapshot: MatchSnapshot) => void;
  getReadiness: () => MatchPitch3DReadiness;
  dispose: () => void;
}

const _desiredCamPos = new THREE.Vector3();
const _desiredLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3(0, 0.5, -2);
const _projVec = new THREE.Vector3();
const _ballRollAxis = new THREE.Vector3();
const _ballRollQuat = new THREE.Quaternion();
const _ballSpinQuat = new THREE.Quaternion();
const _worldUp = new THREE.Vector3(0, 1, 0);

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
 * Full GTEX Premier League 3D Championship Stadium Scene (Stage A Bundled GLBs):
 * - Real Innerscene CC0 1.0 architectural stadium (`public/models/match/football-stadium.glb`)
 * - Real PBR match football (`public/models/match/football_pbr.glb`), touchline dugouts (`dugout_shelter.glb`),
 *   and dual jumbotron scoreboards (`cc0_scoreboard.glb`)
 * - Lush mowed FIFA turf markings, 4 animated corner flags, 360° scrolling GTEX LED boards, 1,120 instanced fans
 * - 22 real 65-bone Mixamo footballers + Mixamo referee playing 65 genuine Adobe Mixamo clips
 * - 6 exponentially damped TV broadcast cameras + projected overhead active player nameplates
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
    520,
  );
  camera.position.set(0, 19.5, 37.5);
  camera.lookAt(0, 0.5, -2.5);

  let cameraMode: BroadcastCameraMode = 'auto_tv';
  let latestSnapshot: MatchSnapshot = initialSnapshot;
  let disposed = false;

  // Lighting rig (balanced warm key + cool sky/turf fill + rim — <= 1 shadow caster)
  const hemiLight = new THREE.HemisphereLight('#c8e0ff', '#18321b', 0.72);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff2d6', 1.62);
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

  const rimLight = new THREE.DirectionalLight('#7db6ff', 0.54);
  rimLight.position.set(-55, 42, -52);
  scene.add(rimLight);

  scene.background = new THREE.Color('#213852');
  scene.fog = new THREE.FogExp2('#213852', 0.0017);

  // Extended horizon ground beneath stadium bowl
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(460, 420),
    new THREE.MeshStandardMaterial({ color: '#27323f', roughness: 0.92, metalness: 0.05 }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.18;
  scene.add(outerGround);

  // Crisp FIFA Mowed Championship Pitch Turf Overlay (exact 115:76 apron + directional mow sheen)
  const turfTex = createPitchTurfTexture(budget.maxAnisotropy);
  const turfRoughTex = createPitchTurfRoughnessTexture(budget.maxAnisotropy);
  const pitchMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(115, 76),
    new THREE.MeshStandardMaterial({
      map: turfTex,
      roughnessMap: turfRoughTex,
      color: 0xffffff,
      roughness: 1.0,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0.02;
  pitchMesh.receiveShadow = true;
  scene.add(pitchMesh);

  // Subtle VAR Offside Review Line spanning the pitch width when active
  const offsideLineMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 68.4),
    new THREE.MeshBasicMaterial({
      color: '#F0523A',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  offsideLineMesh.rotation.x = -Math.PI / 2;
  offsideLineMesh.position.y = 0.048;
  offsideLineMesh.visible = false;
  scene.add(offsideLineMesh);

  // Subtle outer pitchside dark track border framing the turf apron cleanly
  const trackBorder = new THREE.Mesh(
    new THREE.PlaneGeometry(117.6, 78.6),
    new THREE.MeshStandardMaterial({ color: '#1b2836', roughness: 0.88, metalness: 0.06 }),
  );
  trackBorder.rotation.x = -Math.PI / 2;
  trackBorder.position.y = 0.008;
  trackBorder.receiveShadow = true;
  scene.add(trackBorder);

  // Real Bundled 3D Architectural Stadium (Innerscene CC0 1.0 — 32,644 tris, 19 architectural nodes)
  let stadiumLoaded = false;
  let ballLoaded = false;
  let dugoutsLoaded = false;
  let scoreboardLoaded = false;
  const floodlightMeshes: THREE.MeshStandardMaterial[] = [];

  loadStaticGlbInstance('/models/match/football-stadium.glb', {
    hideNodeNames: ['Perimeter boards'],
    isSoftwareGl: budget.isSoftwareGl,
    castShadow: false,
    receiveShadow: true,
  })
    .then((stadium) => {
      if (disposed) return;
      // Align stadium's Pitch top (Y=0.12) cleanly below our exact FIFA turf markings
      stadium.position.set(0, -0.14, 0);
      stadium.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          if (obj.name.toLowerCase().includes('floodlight')) {
            mats.forEach((m) => {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.emissive.set('#ffe9b8');
                m.emissiveIntensity = 1.6;
                floodlightMeshes.push(m);
              }
            });
          }
        }
      });
      scene.add(stadium);
      stadiumLoaded = true;
    })
    .catch((err) => {
      console.error('CRITICAL: Required football-stadium.glb failed to load:', err);
    });

  // Real Bundled Touchline Dugout Shelters (Home & Away)
  Promise.all([
    loadStaticGlbInstance('/models/match/dugout_shelter.glb', {
      targetHeight: 2.25,
      centerXZ: true,
      groundY: true,
      isSoftwareGl: budget.isSoftwareGl,
    }),
    loadStaticGlbInstance('/models/match/dugout_shelter.glb', {
      targetHeight: 2.25,
      centerXZ: true,
      groundY: true,
      isSoftwareGl: budget.isSoftwareGl,
    }),
  ])
    .then(([homeDugout, awayDugout]) => {
      if (disposed) return;
      homeDugout.position.set(-16, 0, -40.2);
      awayDugout.position.set(16, 0, -40.2);
      scene.add(homeDugout, awayDugout);
      dugoutsLoaded = true;
    })
    .catch((err) => {
      console.error('CRITICAL: dugout_shelter.glb failed to load:', err);
    });

  // Real Bundled Jumbotron Scoreboards suspended inside East & West roof fascia
  Promise.all([
    loadStaticGlbInstance('/models/presentation/cc0_scoreboard.glb', {
      targetMaxDim: 16,
      centerXZ: true,
      groundY: true,
      isSoftwareGl: budget.isSoftwareGl,
    }),
    loadStaticGlbInstance('/models/presentation/cc0_scoreboard.glb', {
      targetMaxDim: 16,
      centerXZ: true,
      groundY: true,
      isSoftwareGl: budget.isSoftwareGl,
    }),
  ])
    .then(([westBoard, eastBoard]) => {
      if (disposed) return;
      westBoard.position.set(-68, 22.8, 0);
      westBoard.rotation.y = Math.PI / 2;
      eastBoard.position.set(68, 22.8, 0);
      eastBoard.rotation.y = -Math.PI / 2;
      scene.add(westBoard, eastBoard);
      scoreboardLoaded = true;
    })
    .catch((err) => {
      console.error('CRITICAL: cc0_scoreboard.glb failed to load:', err);
    });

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
  const ledBackMat = new THREE.MeshStandardMaterial({
    color: '#111824',
    roughness: 0.72,
    metalness: 0.35,
  });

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

  // Taut FIFA Goal Nets aligned precisely with football-stadium.glb Goals at ±52.5m (with spring-damped goal ripple!)
  const netMat = new THREE.MeshStandardMaterial({
    color: '#eef4fa',
    roughness: 0.85,
    transparent: true,
    opacity: 0.34,
    wireframe: true,
  });
  interface GoalNetRippleState {
    side: -1 | 1;
    geo: THREE.PlaneGeometry;
    basePositions: Float32Array;
    impactLocalX: number;
    impactLocalY: number;
    energy: number;
    phase: number;
    dirty: boolean;
  }
  const goalNetRipples: GoalNetRippleState[] = [];
  for (const side of [-1, 1] as const) {
    const x = side * 52.5;
    const netGroup = new THREE.Group();
    const backNetGeo = new THREE.PlaneGeometry(7.32, 2.52, 18, 7);
    const backNet = new THREE.Mesh(backNetGeo, netMat);
    backNet.position.set(x + side * 1.92, 1.24, 0);
    backNet.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    backNet.rotation.order = 'YXZ';
    backNet.rotation.x = -0.28;

    goalNetRipples.push({
      side,
      geo: backNetGeo,
      basePositions: new Float32Array(backNetGeo.attributes.position.array),
      impactLocalX: 0,
      impactLocalY: 0,
      energy: 0,
      phase: 0,
      dirty: false,
    });

    const topNet = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 7.32, 5, 18), netMat);
    topNet.rotation.x = Math.PI / 2;
    topNet.position.set(x + side * 0.82, 2.45, 0);

    const sideNetL = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 2.44, 6, 7), netMat);
    sideNetL.position.set(x + side * 1.02, 1.22, -3.66);
    const sideNetR = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 2.44, 6, 7), netMat);
    sideNetR.position.set(x + side * 1.02, 1.22, 3.66);

    netGroup.add(backNet, topNet, sideNetL, sideNetR);
    scene.add(netGroup);
  }

  // Subtle Volumetric Floodlight Cones for night_floodlit & golden_hour atmosphere (hidden in daylight)
  const floodlightBeamMat = new THREE.MeshBasicMaterial({
    color: '#fff4d4',
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const floodlightBeams: THREE.Mesh[] = [];
  const beamGeo = new THREE.ConeGeometry(16, 62, 16, 1, true);
  for (const [fx, fz, tx, tz] of [
    [-64, -48, -24, -12],
    [64, -48, 24, -12],
    [-64, 48, -24, 12],
    [64, 48, 24, 12],
  ]) {
    const beam = new THREE.Mesh(beamGeo, floodlightBeamMat);
    const start = new THREE.Vector3(fx, 38, fz);
    const target = new THREE.Vector3(tx, 0, tz);
    beam.position.copy(start).lerp(target, 0.5);
    const dir = new THREE.Vector3().subVectors(target, start).normalize();
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    beam.visible = false;
    scene.add(beam);
    floodlightBeams.push(beam);
  }

  // Pitchside Broadcast Camera Jib Crane tracking live play
  const craneMat = new THREE.MeshStandardMaterial({
    color: '#142338',
    roughness: 0.35,
    metalness: 0.65,
  });
  const camBodyMat = new THREE.MeshStandardMaterial({
    color: '#F8FAFC',
    roughness: 0.25,
    metalness: 0.45,
  });
  const craneGroup = new THREE.Group();
  craneGroup.position.set(-46, 0, -40.8);
  const craneBase = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 2.2), craneMat);
  craneBase.position.y = 0.18;
  const cranePost = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 3.2, 8), craneMat);
  cranePost.position.y = 1.8;
  const craneArmPivot = new THREE.Group();
  craneArmPivot.position.set(0, 3.35, 0);
  const craneArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 6.4), craneMat);
  craneArm.position.z = 1.8;
  const cameraHead = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.72), camBodyMat);
  cameraHead.position.set(0, -0.15, 5.0);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.32, 10), ledBackMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, -0.15, 5.45);
  craneArmPivot.add(craneArm, cameraHead, lens);
  craneGroup.add(craneBase, cranePost, craneArmPivot);
  scene.add(craneGroup);

  // 2-Layer Instanced Seated Stadium Crowd (1,200 sculpted torso + head silhouettes seated cleanly along lower tiers)
  const crowdCount = 1200;
  const crowdTorsoGeo = new THREE.CylinderGeometry(0.19, 0.26, 0.68, 6);
  const crowdHeadGeo = new THREE.SphereGeometry(0.135, 7, 6);
  const crowdMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
  const crowdHeadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
  const crowdMesh = new THREE.InstancedMesh(crowdTorsoGeo, crowdMat, crowdCount);
  const crowdHeadMesh = new THREE.InstancedMesh(crowdHeadGeo, crowdHeadMat, crowdCount);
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
  const skinPalette = ['#f2ccb0', '#d9a480', '#b87f5a', '#8d5535', '#683b24'];

  const crowdBasePositions: Array<{ x: number; y: number; z: number; scaleY: number }> = [];
  for (let i = 0; i < crowdCount; i++) {
    const tier = i % 7;
    let px = 0;
    let py = 0;
    let pz = 0;
    if (i < 760) {
      // North Lower Tier (directly visible in Broadcast Main camera)
      const colRatio = (i % 109) / 108;
      let colX = (colRatio - 0.5) * 114;
      for (const aisleX of [-48, -24, 0, 24, 48]) {
        if (Math.abs(colX - aisleX) < 1.3) {
          colX += colX >= aisleX ? 1.4 : -1.4;
        }
      }
      px = colX;
      py = 1.9 + tier * 1.25;
      pz = -44.2 - tier * 1.95 + ((i * 7) % 3) * 0.18;
    } else {
      // West & East End Lower Tiers
      const endSide = i % 2 === 0 ? -1 : 1;
      const localIdx = i - 760;
      const colRatio = (localIdx % 63) / 62;
      const colZ = (colRatio - 0.5) * 72;
      px = endSide * (63.5 + tier * 1.95);
      py = 1.9 + tier * 1.25;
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

    dummy.position.set(px, py + 0.44 * scaleY, pz);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    crowdHeadMesh.setMatrixAt(i, dummy.matrix);
    cColor.set(skinPalette[(i * 5 + tier) % skinPalette.length]);
    crowdHeadMesh.setColorAt(i, cColor);
  }
  crowdMesh.instanceMatrix.needsUpdate = true;
  crowdHeadMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  if (crowdHeadMesh.instanceColor) crowdHeadMesh.instanceColor.needsUpdate = true;
  crowdMesh.frustumCulled = false;
  crowdHeadMesh.frustumCulled = false;
  scene.add(crowdMesh, crowdHeadMesh);

  // Real Bundled 3D PBR Match Ball (`football_pbr.glb`, node `football_inflated`) — true FIFA Size 5 (~0.24m diameter)
  const ballGroup = new THREE.Group();
  const ballSpinPivot = new THREE.Group();
  ballGroup.add(ballSpinPivot);
  scene.add(ballGroup);

  loadStaticGlbInstance('/models/match/football_pbr.glb', {
    onlyNodeName: 'football_inflated',
    targetHeight: 0.24,
    centerXZ: true,
    groundY: true,
    isSoftwareGl: budget.isSoftwareGl,
  })
    .then((ballModel) => {
      if (disposed) return;
      ballModel.position.y = -0.12; // Center spin pivot around real 0.12m ball radius
      ballSpinPivot.add(ballModel);
      ballLoaded = true;
    })
    .catch((err) => {
      console.error('CRITICAL: Required football_pbr.glb failed to load:', err);
    });

  const ballShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.19, 16),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    }),
  );
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.position.y = 0.028;
  scene.add(ballShadow);

  // Real Mixamo Referee Rig (distinct black & gold kit)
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
  // Raised card / offside flag indicator attached above referee for red_card, card, and offside gestures
  const refCardMat = new THREE.MeshBasicMaterial({ color: '#EF4444', side: THREE.DoubleSide });
  const refCardMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.34), refCardMat);
  refCardMesh.position.set(0.32, 2.28, 0.14);
  refCardMesh.visible = false;
  refereeRig.root.add(refCardMesh);
  scene.add(refereeRig.root);

  // 22 Real 65-Bone Mixamo Footballer Rigs keyed by team slot index (0..21)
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

  function getReadiness(): MatchPitch3DReadiness {
    const mixamoLoadedCount = playerRigs.filter((r) => r.isMixamoLoaded()).length;
    const activeClipsSample = Array.from(
      new Set(playerRigs.map((r) => r.getActiveClipName()).filter(Boolean)),
    ).slice(0, 8);
    return {
      totalPlayers: playerRigs.length,
      mixamoLoadedCount,
      all22MixamoLoaded: playerRigs.length === 22 && mixamoLoadedCount === 22,
      refereeMixamoLoaded: refereeRig.isMixamoLoaded(),
      stadiumLoaded,
      ballLoaded,
      dugoutsLoaded,
      scoreboardLoaded,
      activeClipsSample,
      failedAssets: [...getAssetReadinessTelemetry().failedAssets],
    };
  }

  function syncMatchTelemetry(): void {
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__GTEX_MATCH_3D__ = getReadiness();
    }
  }

  function setLightingMode(mode: StadiumLightingMode) {
    if (mode === 'daylight') {
      scene.background = new THREE.Color('#1d334d');
      scene.fog = new THREE.FogExp2('#1d334d', 0.0017);
      keyLight.color.set('#fff2d6');
      keyLight.intensity = 1.62;
      hemiLight.color.set('#c8e0ff');
      hemiLight.groundColor.set('#18321b');
      hemiLight.intensity = 0.72;
      floodlightMeshes.forEach((m) => {
        m.emissiveIntensity = 1.0;
      });
      floodlightBeamMat.opacity = 0;
      floodlightBeams.forEach((b) => {
        b.visible = false;
      });
    } else if (mode === 'golden_hour') {
      scene.background = new THREE.Color('#22243b');
      scene.fog = new THREE.FogExp2('#2d2538', 0.0024);
      keyLight.color.set('#ffb86c');
      keyLight.intensity = 2.25;
      hemiLight.color.set('#9ab4e6');
      hemiLight.groundColor.set('#223225');
      hemiLight.intensity = 0.96;
      floodlightMeshes.forEach((m) => {
        m.emissiveIntensity = 1.9;
      });
      floodlightBeamMat.color.set('#ffd49e');
      floodlightBeamMat.opacity = 0.038;
      floodlightBeams.forEach((b) => {
        b.visible = true;
      });
    } else {
      scene.background = new THREE.Color('#091529');
      scene.fog = new THREE.FogExp2('#091529', 0.0026);
      keyLight.color.set('#fff3d9');
      keyLight.intensity = 2.1;
      hemiLight.color.set('#8cb8e8');
      hemiLight.groundColor.set('#162c20');
      hemiLight.intensity = 0.92;
      floodlightMeshes.forEach((m) => {
        m.emissiveIntensity = 2.5;
      });
      floodlightBeamMat.color.set('#e8f2ff');
      floodlightBeamMat.opacity = 0.055;
      floodlightBeams.forEach((b) => {
        b.visible = true;
      });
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
    staminaTrack: HTMLDivElement;
    staminaFill: HTMLDivElement;
    pointer: HTMLSpanElement;
    lastKey: string;
    lastStaminaKey: string;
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
    card.style.flexDirection = 'column';
    card.style.alignItems = 'stretch';
    card.style.gap = '2px';
    card.style.padding = '2px 7px 3px 6px';
    card.style.borderRadius = '5px';
    card.style.backgroundColor = 'rgba(8, 17, 30, 0.88)';
    card.style.border = '1px solid rgba(46, 74, 115, 0.78)';
    card.style.boxShadow = '0 4px 12px rgba(2, 6, 13, 0.55)';
    card.style.whiteSpace = 'nowrap';
    card.style.fontFamily = "'Plus Jakarta Sans', system-ui, sans-serif";
    card.style.fontSize = '10.5px';
    card.style.lineHeight = '1.2';

    const nameRow = document.createElement('div');
    nameRow.style.display = 'flex';
    nameRow.style.alignItems = 'center';
    nameRow.style.gap = '5px';

    const swatch = document.createElement('span');
    swatch.style.display = 'inline-block';
    swatch.style.width = '3px';
    swatch.style.height = '10px';
    swatch.style.borderRadius = '2px';
    swatch.style.flexShrink = '0';

    const nameText = document.createElement('span');
    nameText.style.color = '#F2F5FA';
    nameText.style.fontWeight = '600';
    nameText.style.letterSpacing = '0.01em';

    nameRow.appendChild(swatch);
    nameRow.appendChild(nameText);

    // Compact live stamina gauge bar directly beneath player name
    const staminaTrack = document.createElement('div');
    staminaTrack.setAttribute('data-stamina-gauge', 'true');
    staminaTrack.style.width = '100%';
    staminaTrack.style.minWidth = '54px';
    staminaTrack.style.height = '3px';
    staminaTrack.style.borderRadius = '2px';
    staminaTrack.style.backgroundColor = 'rgba(30, 50, 80, 0.85)';
    staminaTrack.style.overflow = 'hidden';

    const staminaFill = document.createElement('div');
    staminaFill.style.height = '100%';
    staminaFill.style.width = '100%';
    staminaFill.style.backgroundColor = '#22C58B';
    staminaFill.style.borderRadius = '2px';
    staminaTrack.appendChild(staminaFill);

    card.appendChild(nameRow);
    card.appendChild(staminaTrack);

    const pointer = document.createElement('span');
    pointer.style.display = 'block';
    pointer.style.width = '0';
    pointer.style.height = '0';
    pointer.style.margin = '0 auto';
    pointer.style.borderLeft = '4px solid transparent';
    pointer.style.borderRight = '4px solid transparent';
    pointer.style.borderTop = '4px solid rgba(212, 175, 55, 0.85)';

    slotRoot.appendChild(card);
    slotRoot.appendChild(pointer);
    nameplateLayer.appendChild(slotRoot);

    nameplatePool.push({
      root: slotRoot,
      card,
      swatch,
      nameText,
      staminaTrack,
      staminaFill,
      pointer,
      lastKey: '',
      lastStaminaKey: '',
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
        // Player NAME ONLY above head (shirt number is now rendered on the back of the jersey)
        slot.nameText.textContent = plate.shortName;
        slot.card.style.borderColor = styleCfg.border;
        slot.pointer.style.borderTopColor = styleCfg.border;
        slot.root.setAttribute('data-player-name', plate.fullName);
        slot.root.setAttribute('data-player-role', plate.role);
      }

      const matchedPlayer = snap.players.find((p) => p.id === plate.playerId);
      const stamPct = Math.max(0, Math.min(100, Math.round(matchedPlayer?.staminaPct ?? 100)));
      const stamColor = stamPct > 65 ? '#22C58B' : stamPct >= 38 ? '#EFA83B' : '#F0523A';
      const stamKey = `${stamPct}:${stamColor}`;
      if (slot.lastStaminaKey !== stamKey) {
        slot.lastStaminaKey = stamKey;
        slot.staminaFill.style.width = `${stamPct}%`;
        slot.staminaFill.style.backgroundColor = stamColor;
      }

      slot.root.style.display = 'block';
      slot.root.style.transform = `translate3d(${screenX.toFixed(1)}px, ${screenY.toFixed(
        1,
      )}px, 0) translate(-50%, -100%)`;
    }
  }

  let wasGoalLed = false;
  let telemetryFrameCounter = 0;

  host.startLoop((dt, elapsed) => {
    const snap = latestSnapshot;
    const ballX = snap.ball.x - 52.5;
    const ballZ = snap.ball.z - 34;
    const ballY = Math.max(0.12, snap.ball.y);

    // Animate 360° scrolling LED perimeter boards & swap to GOAL! flash during goal replay
    const prevGoalLed = wasGoalLed;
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
    craneArmPivot.rotation.y = Math.atan2(
      ballX - craneGroup.position.x,
      ballZ - craneGroup.position.z,
    );

    // Crowd celebration bounce during goals (zero allocation) & crisp settle-back afterward
    if (isGoalLed) {
      for (let i = 0; i < crowdCount; i += 2) {
        const base = crowdBasePositions[i];
        const hop = Math.abs(Math.sin(elapsed * 9.5 + i * 0.35)) * 0.38;
        dummy.position.set(base.x, base.y + hop, base.z);
        dummy.scale.set(1, base.scaleY, 1);
        dummy.updateMatrix();
        crowdMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(base.x, base.y + hop + 0.44 * base.scaleY, base.z);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        crowdHeadMesh.setMatrixAt(i, dummy.matrix);
      }
      crowdMesh.instanceMatrix.needsUpdate = true;
      crowdHeadMesh.instanceMatrix.needsUpdate = true;
    } else if (prevGoalLed) {
      // Reset spectators cleanly back into their seats after goal celebration ends
      for (let i = 0; i < crowdCount; i += 2) {
        const base = crowdBasePositions[i];
        dummy.position.set(base.x, base.y, base.z);
        dummy.scale.set(1, base.scaleY, 1);
        dummy.updateMatrix();
        crowdMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(base.x, base.y + 0.44 * base.scaleY, base.z);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        crowdHeadMesh.setMatrixAt(i, dummy.matrix);
      }
      crowdMesh.instanceMatrix.needsUpdate = true;
      crowdHeadMesh.instanceMatrix.needsUpdate = true;
    }

    // Update 3D PBR match ball & tight contact ground shadow (smooth lerp during play, snap on resets)
    const ballJump = Math.hypot(
      ballX - ballGroup.position.x,
      ballZ - ballGroup.position.z,
    );
    if (ballJump > 5.0 || telemetryFrameCounter === 0) {
      ballGroup.position.set(ballX, ballY, ballZ);
    } else {
      const bAlpha = 1 - Math.exp(-22 * Math.min(dt, 0.08));
      ballGroup.position.x += (ballX - ballGroup.position.x) * bAlpha;
      ballGroup.position.y += (ballY - ballGroup.position.y) * bAlpha;
      ballGroup.position.z += (ballZ - ballGroup.position.z) * bAlpha;
    }

    // True velocity-aligned rolling quaternion + Magnus curl spin around vertical Y
    const ballSpeed = Math.hypot(snap.ball.vx, snap.ball.vz);
    if (ballSpeed > 0.15) {
      _ballRollAxis.set(snap.ball.vz / ballSpeed, 0, -snap.ball.vx / ballSpeed).normalize();
      const rollAngle = (ballSpeed * Math.min(dt, 0.08)) / 0.12;
      _ballRollQuat.setFromAxisAngle(_ballRollAxis, rollAngle);
      ballSpinPivot.quaternion.premultiply(_ballRollQuat);
    }
    if (Math.abs(snap.ball.spin) > 0.05) {
      _ballSpinQuat.setFromAxisAngle(_worldUp, snap.ball.spin * Math.min(dt, 0.08) * 1.5);
      ballSpinPivot.quaternion.premultiply(_ballSpinQuat);
    }
    ballSpinPivot.quaternion.normalize();

    ballShadow.position.set(ballGroup.position.x, 0.028, ballGroup.position.z);
    const shadowScale = THREE.MathUtils.clamp(1 - ballGroup.position.y * 0.08, 0.4, 1.0);
    ballShadow.scale.set(shadowScale, shadowScale, 1);

    // Trigger & update spring-damped Goal Net Ripple when ball hits either goal mouth
    for (const net of goalNetRipples) {
      const inThisGoal =
        (net.side > 0 ? ballGroup.position.x > 52.0 : ballGroup.position.x < -52.0) &&
        Math.abs(ballGroup.position.z) < 3.9 &&
        ballGroup.position.y < 2.6;
      if (inThisGoal && net.energy < 0.85) {
        net.energy = 1.0;
        net.phase = 0;
        net.impactLocalX = net.side > 0 ? -ballGroup.position.z : ballGroup.position.z;
        net.impactLocalY = ballGroup.position.y - 1.24;
      }
      if (net.energy > 0.008) {
        net.phase += dt * 16;
        net.energy *= Math.exp(-2.6 * dt);
        const posAttr = net.geo.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const base = net.basePositions;
        for (let vi = 0; vi < arr.length; vi += 3) {
          const bx = base[vi];
          const by = base[vi + 1];
          const bz = base[vi + 2];
          // Pin outer edges flush to frame; billow interior mesh cleanly away from impact
          const edgePin =
            Math.max(0, 1 - Math.pow(bx / 3.66, 2)) * Math.max(0, 1 - Math.pow(by / 1.26, 2));
          const distFromHit = Math.hypot(bx - net.impactLocalX, by - net.impactLocalY);
          const wave = Math.sin(net.phase - distFromHit * 1.9) * Math.exp(-distFromHit * 0.38);
          arr[vi + 2] = bz - (0.38 * net.energy + 0.22 * wave * net.energy) * edgePin;
        }
        posAttr.needsUpdate = true;
        net.dirty = true;
      } else if (net.dirty) {
        const posAttr = net.geo.attributes.position as THREE.BufferAttribute;
        (posAttr.array as Float32Array).set(net.basePositions);
        posAttr.needsUpdate = true;
        net.energy = 0;
        net.dirty = false;
      }
    }

    // VAR offside review line
    if (snap.offsideLineX != null) {
      offsideLineMesh.visible = true;
      offsideLineMesh.position.x = snap.offsideLineX - 52.5;
    } else {
      offsideLineMesh.visible = false;
    }

    // Update all 22 real Mixamo footballers
    for (let i = 0; i < Math.min(playerRigs.length, snap.players.length); i++) {
      playerRigs[i].updateFromState(snap.players[i], dt, elapsed);
    }

    // Update real Mixamo referee + red/yellow card / offside flag indicator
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
      animState:
        snap.referee.gesture === 'goal' || snap.referee.gesture === 'red_card'
          ? 'celebrate'
          : 'jog',
      animTimer: 0,
      skinTone: '#d9ac89',
      hairColor: '#2a2420',
      heightMeters: 1.81,
      tacticalIntent: 'hold_line',
    };
    refereeRig.updateFromState(refState, dt, elapsed);

    if (
      snap.referee.gesture === 'red_card' ||
      snap.referee.gesture === 'card' ||
      snap.referee.gesture === 'offside'
    ) {
      refCardMesh.visible = true;
      refCardMat.color.set(
        snap.referee.gesture === 'red_card'
          ? '#EF4444'
          : snap.referee.gesture === 'offside'
            ? '#F97316'
            : '#FACC15',
      );
      refCardMesh.lookAt(camera.position);
    } else {
      refCardMesh.visible = false;
    }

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
      const endSign = ballX >= 0 ? 1 : -1;
      _desiredCamPos.set(endSign * 31, 15.5, 31.5 + ballZ * 0.14);
      _desiredLookAt.set(endSign * 44.5, 1.2, ballZ * 0.35 - 2);
    } else if (effectiveMode === 'closeup_ball') {
      _desiredCamPos.set(ballX - 7.5, 4.4, ballZ + 9.2);
      _desiredLookAt.set(ballX, 1.15, ballZ);
    } else {
      const leadX = THREE.MathUtils.clamp(snap.ball.vx * 0.24, -4.5, 4.5);
      _desiredCamPos.set((ballX + leadX * 0.5) * 0.62, 19.2, 36.8 + ballZ * 0.16);
      _desiredLookAt.set((ballX + leadX) * 0.78, 0.7, ballZ * 0.42 - 3.2);
    }

    const dampK = 1 - Math.exp(-3.6 * dt);
    camera.position.lerp(_desiredCamPos, dampK);
    _currentLookAt.lerp(_desiredLookAt, dampK);
    camera.lookAt(_currentLookAt);

    renderer.render(scene, camera);
    updateOverheadNameplates(snap);

    telemetryFrameCounter += 1;
    if (telemetryFrameCounter % 10 === 1) {
      syncMatchTelemetry();
    }
  });

  syncMatchTelemetry();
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
    getReadiness,
    dispose() {
      disposed = true;
      resizeObserver.disconnect();
      nameplateLayer.remove();
      host.dispose();
    },
  };
}
