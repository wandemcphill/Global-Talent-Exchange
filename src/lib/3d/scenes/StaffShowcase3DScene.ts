import * as THREE from 'three';
import { AraStaffMember } from '../../../domain/gtexWorldState';
import { createGtexWebGLHost, disposeObject3D } from '../GtexWebGLHost';
import {
  AraStaffCharacterHandle,
  createAraStaffRig,
  StaffExpressionPose,
} from '../characters/AraStaffRig';

export interface StaffShowcase3DController {
  setStaff: (member: AraStaffMember, pose?: StaffExpressionPose) => void;
  setPose: (pose: StaffExpressionPose) => void;
  dispose: () => void;
}

/**
 * Phase 6 — Interactive 3D Ara Staff Character Viewport for Staff Market & Negotiations.
 */
export function mountStaffShowcase3DScene(
  container: HTMLElement,
  initialStaff: AraStaffMember,
): StaffShowcase3DController {
  const host = createGtexWebGLHost(container);
  const { scene, renderer } = host;

  scene.background = new THREE.Color('#091426');
  const camera = new THREE.PerspectiveCamera(
    36,
    Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
    0.1,
    80,
  );
  camera.position.set(0, 1.42, 3.55);

  scene.add(new THREE.HemisphereLight('#a9d0ff', '#162336', 1.05));
  const key = new THREE.DirectionalLight('#fff1d6', 2.0);
  key.position.set(3.5, 5, 5);
  scene.add(key);

  const stage = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15, 1.3, 0.16, 32),
    new THREE.MeshStandardMaterial({ color: '#11223a', roughness: 0.4, metalness: 0.45 }),
  );
  stage.position.y = -0.08;
  const goldTrim = new THREE.Mesh(
    new THREE.TorusGeometry(1.16, 0.025, 8, 36),
    new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.2, metalness: 0.9 }),
  );
  goldTrim.rotation.x = Math.PI / 2;
  goldTrim.position.y = 0.01;
  scene.add(stage, goldTrim);

  const holder = new THREE.Group();
  scene.add(holder);

  let currentHandle: AraStaffCharacterHandle | null = null;

  function loadStaff(member: AraStaffMember, pose: StaffExpressionPose = 'confident') {
    disposeObject3D(holder);
    holder.clear();
    currentHandle = createAraStaffRig(member, pose);
    holder.add(currentHandle.root);
  }

  loadStaff(initialStaff, 'confident');

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      host.resize(entry.contentRect.width, entry.contentRect.height, camera);
    }
  });
  resizeObserver.observe(container);

  host.startLoop((dt, elapsed) => {
    currentHandle?.update(dt, elapsed);
    holder.rotation.y = Math.sin(elapsed * 0.45) * 0.35;
    camera.lookAt(0, 1.08, 0);
    renderer.render(scene, camera);
  });

  return {
    setStaff(member, pose = 'confident') {
      loadStaff(member, pose);
    },
    setPose(pose) {
      currentHandle?.setPose(pose);
    },
    dispose() {
      resizeObserver.disconnect();
      host.dispose();
    },
  };
}
