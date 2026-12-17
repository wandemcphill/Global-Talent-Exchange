import * as THREE from 'three';
import { AraStaffMember } from '../../../domain/gtexWorldState';
import { createGtexWebGLHost, disposeObject3D } from '../GtexWebGLHost';
import {
  AraStaffCharacterHandle,
  createAraStaffRig,
  StaffExpressionPose,
} from '../characters/AraStaffRig';
import { loadStaticGlbInstance } from '../assets/gtexGlbLoader';

export interface StaffShowcase3DController {
  setStaff: (member: AraStaffMember, pose?: StaffExpressionPose) => void;
  setPose: (pose: StaffExpressionPose) => void;
  dispose: () => void;
}

/**
 * Phase 6 — Interactive 3D Ara 3D Gen Staff Portrait Studio for Staff Market & Negotiations.
 * Renders all 4 genuine Ara 3D Gen rigged & animated characters (Executive Male, Executive Female,
 * Medical Director, Coach/Scout) framed in a warm architectural studio with Poly Haven CC0 1.0 props.
 */
export function mountStaffShowcase3DScene(
  container: HTMLElement,
  initialStaff: AraStaffMember,
): StaffShowcase3DController {
  const host = createGtexWebGLHost(container);
  const { scene, renderer, budget } = host;

  scene.background = new THREE.Color('#091426');
  const camera = new THREE.PerspectiveCamera(
    34,
    Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
    0.1,
    80,
  );
  camera.position.set(0, 1.38, 3.65);

  // 3-point portrait studio lighting for realistic skin, hair, and clothing PBR shading
  scene.add(new THREE.HemisphereLight('#b6d6ff', '#1b2940', 1.15));
  const key = new THREE.DirectionalLight('#fff2db', 2.25);
  key.position.set(3.2, 4.8, 5.2);
  scene.add(key);

  const fill = new THREE.DirectionalLight('#8ab8f0', 0.72);
  fill.position.set(-4.2, 2.8, 2.8);
  scene.add(fill);

  const rim = new THREE.DirectionalLight('#E8C766', 0.85);
  rim.position.set(-1.5, 3.6, -4.4);
  scene.add(rim);

  // Architectural turntable stage + subtle studio backdrop floor
  const studioFloor = new THREE.Mesh(
    new THREE.CircleGeometry(9, 40),
    new THREE.MeshStandardMaterial({ color: '#0c192d', roughness: 0.78, metalness: 0.14 }),
  );
  studioFloor.rotation.x = -Math.PI / 2;
  studioFloor.position.y = -0.16;
  scene.add(studioFloor);

  const stage = new THREE.Mesh(
    new THREE.CylinderGeometry(1.18, 1.34, 0.16, 36),
    new THREE.MeshStandardMaterial({ color: '#11223a', roughness: 0.36, metalness: 0.45 }),
  );
  stage.position.y = -0.08;
  const goldTrim = new THREE.Mesh(
    new THREE.TorusGeometry(1.19, 0.025, 8, 40),
    new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.2, metalness: 0.9 }),
  );
  goldTrim.rotation.x = Math.PI / 2;
  goldTrim.position.y = 0.01;
  scene.add(stage, goldTrim);

  let disposed = false;
  let studioChair: THREE.Group | null = null;
  let currentPose: StaffExpressionPose = 'confident';

  // Real Poly Haven CC0 1.0 studio dressing (armchair + architectural plant)
  loadStaticGlbInstance('/models/furniture/modern_arm_chair_01.glb', {
    targetHeight: 0.95,
    centerXZ: true,
    groundY: true,
    isSoftwareGl: budget.isSoftwareGl,
  })
    .then((chair) => {
      if (disposed) {
        disposeObject3D(chair);
        return;
      }
      studioChair = chair;
      positionChairForPose(currentPose);
      scene.add(chair);
    })
    .catch(() => {});

  loadStaticGlbInstance('/models/furniture/potted_plant_04.glb', {
    targetHeight: 1.35,
    centerXZ: true,
    groundY: true,
    isSoftwareGl: budget.isSoftwareGl,
  })
    .then((plant) => {
      if (disposed) {
        disposeObject3D(plant);
        return;
      }
      plant.position.set(-1.75, -0.16, -1.25);
      scene.add(plant);
    })
    .catch(() => {});

  function positionChairForPose(pose: StaffExpressionPose) {
    if (!studioChair) return;
    if (pose === 'seated') {
      studioChair.position.set(0, 0, -0.18);
      studioChair.rotation.y = 0;
    } else {
      studioChair.position.set(1.65, -0.16, -1.05);
      studioChair.rotation.y = -0.55;
    }
  }

  const holder = new THREE.Group();
  scene.add(holder);

  let currentHandle: AraStaffCharacterHandle | null = null;
  let currentMember: AraStaffMember = initialStaff;

  function syncTelemetry() {
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__GTEX_STAFF_3D__ = {
        staffName: currentMember.name,
        staffRole: currentMember.role,
        archetype: currentHandle?.getArchetype() ?? null,
        isGlbLoaded: currentHandle?.isGlbLoaded() ?? false,
        activeClip: currentHandle?.getActiveClipName() ?? '',
        pose: currentPose,
        hasFailed: currentHandle?.hasFailed() ?? false,
      };
    }
  }

  function loadStaff(member: AraStaffMember, pose: StaffExpressionPose = 'confident') {
    currentMember = member;
    currentPose = pose;
    disposeObject3D(holder);
    holder.clear();
    currentHandle = createAraStaffRig(member, pose);
    holder.add(currentHandle.root);
    positionChairForPose(pose);
    syncTelemetry();
  }

  loadStaff(initialStaff, 'confident');

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      host.resize(entry.contentRect.width, entry.contentRect.height, camera);
    }
  });
  resizeObserver.observe(container);

  let tickCount = 0;

  host.startLoop((dt, elapsed) => {
    currentHandle?.update(dt, elapsed);
    // Gentle turntable sway while standing; stay centered on chair when seated
    const targetRotY = currentPose === 'seated' ? 0 : Math.sin(elapsed * 0.45) * 0.34;
    holder.rotation.y += (targetRotY - holder.rotation.y) * (1 - Math.exp(-5 * dt));
    camera.lookAt(0, 1.04, 0);
    renderer.render(scene, camera);

    tickCount += 1;
    if (tickCount % 8 === 1) {
      syncTelemetry();
    }
  });

  return {
    setStaff(member, pose = 'confident') {
      loadStaff(member, pose);
    },
    setPose(pose) {
      currentPose = pose;
      currentHandle?.setPose(pose);
      positionChairForPose(pose);
      syncTelemetry();
    },
    dispose() {
      disposed = true;
      resizeObserver.disconnect();
      host.dispose();
    },
  };
}
