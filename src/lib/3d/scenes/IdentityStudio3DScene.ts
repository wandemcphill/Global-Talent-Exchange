import * as THREE from 'three';
import { Crest3DDefinition, Kit3DDefinition } from '../../../domain/gtexWorldState';
import { createGtexWebGLHost, disposeObject3D } from '../GtexWebGLHost';
import { ArticulatedFootballerRig, createFootballerRig } from '../characters/FootballerRig';
import { loadStaticGlbInstance } from '../assets/gtexGlbLoader';
import { PitchPlayerState } from '../../../engine/match/matchTypes';

export type IdentityStudioMode = 'crest_3d' | 'jersey_home' | 'jersey_away' | 'jersey_third';

export interface IdentityStudio3DController {
  updateDesign: (mode: IdentityStudioMode, crest: Crest3DDefinition, kits: Kit3DDefinition) => void;
  dispose: () => void;
}

/**
 * Phase 7 — Interactive 3D Club Crest & 3D Mixamo Jersey Studio (Zero SVG).
 * Builds beveled ExtrudeGeometry 3D metallic crests and animates the real 65-bone Mixamo footballer
 * (`gtex_home_kit_mixamo.glb` + `Breathing_Idle`) wearing customizable Home, Away, and Third kits
 * alongside the real bundled PBR match football (`football_pbr.glb`).
 */
export function mountIdentityStudio3DScene(
  container: HTMLElement,
  initialMode: IdentityStudioMode,
  initialCrest: Crest3DDefinition,
  initialKits: Kit3DDefinition,
): IdentityStudio3DController {
  const host = createGtexWebGLHost(container);
  const { scene, renderer, budget } = host;

  scene.background = new THREE.Color('#081222');
  const camera = new THREE.PerspectiveCamera(
    36,
    Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
    0.1,
    100,
  );
  camera.position.set(0, 1.5, 4.6);

  const hemi = new THREE.HemisphereLight('#b2d4ff', '#131d2d', 1.12);
  const key = new THREE.DirectionalLight('#fff3d9', 2.3);
  key.position.set(4, 6, 6);
  const rim = new THREE.DirectionalLight('#4E8DF5', 0.95);
  rim.position.set(-5, 3, -5);
  const goldAccent = new THREE.DirectionalLight('#E8C766', 0.6);
  goldAccent.position.set(3, 2, -4);
  scene.add(hemi, key, rim, goldAccent);

  // Studio turntable pedestal
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(1.35, 1.5, 0.22, 36),
    new THREE.MeshStandardMaterial({ color: '#0f1d33', roughness: 0.35, metalness: 0.5 }),
  );
  pedestal.position.y = -0.11;
  const pedestalRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.36, 0.03, 8, 40),
    new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.22, metalness: 0.9 }),
  );
  pedestalRing.rotation.x = Math.PI / 2;
  pedestalRing.position.y = 0.01;
  scene.add(pedestal, pedestalRing);

  const subjectGroup = new THREE.Group();
  scene.add(subjectGroup);

  let mode = initialMode;
  let crest = initialCrest;
  let kits = initialKits;
  let activeRig: ArticulatedFootballerRig | null = null;
  let buildToken = 0;
  let disposed = false;

  function syncTelemetry() {
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__GTEX_IDENTITY_3D__ = {
        mode,
        isMixamoLoaded: activeRig?.isMixamoLoaded() ?? false,
        activeClip: activeRig?.getActiveClipName() ?? '',
      };
    }
  }

  function buildCrestShape(shapeType: Crest3DDefinition['shape']): THREE.Shape {
    const s = new THREE.Shape();
    if (shapeType === 'roundel') {
      s.absarc(0, 0, 1.05, 0, Math.PI * 2, false);
    } else if (shapeType === 'diamond') {
      s.moveTo(0, 1.25);
      s.lineTo(0.95, 0);
      s.lineTo(0, -1.25);
      s.lineTo(-0.95, 0);
      s.closePath();
    } else if (shapeType === 'pennant') {
      s.moveTo(-0.95, 1.15);
      s.lineTo(0.95, 1.15);
      s.lineTo(0.85, -0.35);
      s.lineTo(0, -1.28);
      s.lineTo(-0.85, -0.35);
      s.closePath();
    } else {
      s.moveTo(-0.92, 1.1);
      s.quadraticCurveTo(0, 1.28, 0.92, 1.1);
      s.lineTo(0.92, 0.05);
      s.quadraticCurveTo(0.88, -0.82, 0, -1.25);
      s.quadraticCurveTo(-0.88, -0.82, -0.92, 0.05);
      s.closePath();
    }
    return s;
  }

  function rebuildSubject() {
    buildToken += 1;
    const token = buildToken;
    disposeObject3D(subjectGroup);
    subjectGroup.clear();
    activeRig = null;

    if (mode === 'crest_3d') {
      camera.position.set(0, 1.58, 6.25);
      const metalHex =
        crest.metallicFinish === 'silver'
          ? '#d6dee8'
          : crest.metallicFinish === 'obsidian'
            ? '#334155'
            : '#E8C766';
      const metalMat = new THREE.MeshStandardMaterial({
        color: metalHex,
        emissive: crest.metallicFinish === 'gold' ? '#3d2c07' : '#101826',
        emissiveIntensity: 0.35,
        metalness: 0.78,
        roughness: 0.24,
        side: THREE.DoubleSide,
      });
      const enamelMat = new THREE.MeshStandardMaterial({
        color: crest.primaryColor,
        emissive: crest.primaryColor,
        emissiveIntensity: 0.25,
        metalness: 0.25,
        roughness: 0.36,
        side: THREE.DoubleSide,
      });

      const crestHolder = new THREE.Group();
      crestHolder.position.y = 1.18;

      const outerGeo = new THREE.ExtrudeGeometry(buildCrestShape(crest.shape), {
        depth: crest.reliefDepth,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.05,
        bevelSegments: 3,
      });
      outerGeo.center();
      const outerMesh = new THREE.Mesh(outerGeo, metalMat);

      const innerGeo = new THREE.ExtrudeGeometry(buildCrestShape(crest.shape), {
        depth: crest.reliefDepth + 0.07,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2,
      });
      innerGeo.center();
      const innerMesh = new THREE.Mesh(innerGeo, enamelMat);
      innerMesh.scale.set(0.84, 0.84, 1);

      const emblemGroup = new THREE.Group();
      emblemGroup.position.z = crest.reliefDepth * 0.68;
      if (crest.emblem === 'crown') {
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.1), metalMat);
        band.position.y = -0.05;
        emblemGroup.add(band);
        for (const px of [-0.26, 0, 0.26]) {
          const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 6), metalMat);
          spike.position.set(px, 0.18, 0);
          emblemGroup.add(spike);
        }
      } else if (crest.emblem === 'pillars') {
        for (const px of [-0.24, 0, 0.24]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.72, 12), metalMat);
          col.position.set(px, 0, 0);
          emblemGroup.add(col);
        }
      } else {
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), metalMat);
        star.scale.set(1, 1, 0.35);
        emblemGroup.add(star);
      }

      for (let i = 0; i < crest.starsCount; i++) {
        const sx = (i - (crest.starsCount - 1) / 2) * 0.34;
        const starMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), metalMat);
        starMesh.position.set(sx, 1.48, 0);
        crestHolder.add(starMesh);
      }

      crestHolder.add(outerMesh, innerMesh, emblemGroup);
      subjectGroup.add(crestHolder);
    } else {
      camera.position.set(0, 1.32, 3.35);
      const activeKit =
        mode === 'jersey_away' ? kits.away : mode === 'jersey_third' ? kits.third : kits.home;
      const rig = createFootballerRig({
        kit: activeKit,
        shirtNumber: 10,
        isGoalkeeper: false,
        skinTone: '#c9936d',
        hairColor: '#211915',
        heightMeters: 1.84,
      });
      rig.staminaRing.visible = false;
      activeRig = rig;
      subjectGroup.add(rig.root);

      // Mount real PBR Match Football beside the player's right boot
      loadStaticGlbInstance('/models/match/football_pbr.glb', {
        onlyNodeName: 'football_inflated',
        targetHeight: 0.26,
        centerXZ: true,
        groundY: true,
        isSoftwareGl: budget.isSoftwareGl,
      })
        .then((ball) => {
          if (disposed || token !== buildToken) {
            disposeObject3D(ball);
            return;
          }
          ball.position.set(0.46, 0, 0.24);
          subjectGroup.add(ball);
        })
        .catch(() => {});
    }

    camera.lookAt(0, mode === 'crest_3d' ? 1.02 : 1.05, 0);
    renderer.render(scene, camera);
    syncTelemetry();
  }

  rebuildSubject();

  const studioPlayerState: PitchPlayerState = {
    id: 'studio-kit-model',
    name: 'Kit Showcase',
    team: 'home',
    shirtNumber: 10,
    role: 'CAM',
    gsi: 90,
    x: 52.5,
    z: 34,
    vx: 0,
    vz: 0,
    facingRad: Math.PI / 2,
    staminaPct: 100,
    distanceCoveredM: 0,
    sprintsCount: 0,
    hasBall: false,
    yellowCards: 0,
    injured: false,
    isSubstitute: false,
    animState: 'idle',
    animTimer: 0,
    skinTone: '#c9936d',
    hairColor: '#211915',
    heightMeters: 1.84,
    tacticalIntent: 'hold_line',
  };

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      host.resize(entry.contentRect.width, entry.contentRect.height, camera);
    }
  });
  resizeObserver.observe(container);

  let tickCount = 0;
  let lastReportedMixamoLoaded = false;

  host.startLoop((dt, elapsed) => {
    if (activeRig) {
      activeRig.updateFromState(studioPlayerState, dt, elapsed);
    }
    subjectGroup.rotation.y =
      mode === 'crest_3d' ? elapsed * 0.55 : Math.sin(elapsed * 0.45) * 0.52;
    camera.lookAt(0, mode === 'crest_3d' ? 1.45 : 1.02, 0);
    renderer.render(scene, camera);

    const currentMixamoLoaded = activeRig?.isMixamoLoaded() ?? false;
    tickCount += 1;
    if (tickCount % 8 === 1 || currentMixamoLoaded !== lastReportedMixamoLoaded) {
      lastReportedMixamoLoaded = currentMixamoLoaded;
      syncTelemetry();
    }
  });

  return {
    updateDesign(nextMode, nextCrest, nextKits) {
      mode = nextMode;
      crest = nextCrest;
      kits = nextKits;
      rebuildSubject();
    },
    dispose() {
      disposed = true;
      buildToken += 1;
      resizeObserver.disconnect();
      host.dispose();
    },
  };
}
