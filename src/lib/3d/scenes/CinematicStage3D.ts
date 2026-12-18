import * as THREE from 'three';
import { GtexCinematicEventPayload } from '../cinematics/GtexCinematicDirector';
import { createGtexWebGLHost, disposeObject3D } from '../GtexWebGLHost';
import { createFootballerRig } from '../characters/FootballerRig';
import { createAraStaffRig, StaffExpressionPose } from '../characters/AraStaffRig';
import { loadStaticGlbInstance } from '../assets/gtexGlbLoader';
import { AraStaffMember } from '../../../domain/gtexWorldState';
import { PitchPlayerState } from '../../../engine/match/matchTypes';

export interface CinematicStage3DController {
  dispose: () => void;
}

const FOOTBALLER_EVENT_CATEGORIES = new Set<GtexCinematicEventPayload['eventCategory']>([
  'new_player_introduction',
  'academy_graduation',
  'major_transfer',
  'national_team_presentation',
]);

const STAFF_EVENT_CATEGORIES = new Set<GtexCinematicEventPayload['eventCategory']>([
  'manager_hiring_arrival',
  'manager_dismissal_departure',
  'staff_recruitment',
]);

/**
 * Real 3D Ceremony Stage for GtexCinematicDirectorOverlay.
 * Renders the genuine Mixamo footballer (player unveilings/transfers/academy/national team),
 * genuine Ara 3D Gen staff character (manager/staff hiring & dismissal), or genuine
 * Championship Trophy + Awards Ceremony Stage GLBs depending on the event category.
 */
export function mountCinematicStage3D(
  container: HTMLElement,
  event: GtexCinematicEventPayload,
): CinematicStage3DController {
  const host = createGtexWebGLHost(container);
  const { scene, renderer, budget } = host;

  scene.background = new THREE.Color('#071120');
  const camera = new THREE.PerspectiveCamera(
    36,
    Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
    0.1,
    100,
  );
  camera.position.set(0, 1.55, 4.1);

  scene.add(new THREE.HemisphereLight('#b5d6ff', '#162235', 1.15));
  const key = new THREE.DirectionalLight('#fff2d6', 2.25);
  key.position.set(3.5, 5.2, 5.0);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#E8C766', 0.9);
  rim.position.set(-4, 3.5, -4);
  scene.add(rim);

  const stageFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 2.5, 0.16, 36),
    new THREE.MeshStandardMaterial({ color: '#0f1e36', roughness: 0.35, metalness: 0.45 }),
  );
  stageFloor.position.y = -0.08;
  const goldTrim = new THREE.Mesh(
    new THREE.TorusGeometry(2.22, 0.03, 8, 42),
    new THREE.MeshStandardMaterial({ color: '#D4AF37', roughness: 0.2, metalness: 0.9 }),
  );
  goldTrim.rotation.x = Math.PI / 2;
  goldTrim.position.y = 0.01;
  scene.add(stageFloor, goldTrim);

  let disposed = false;
  const updaters: Array<(dt: number, elapsed: number) => void> = [];

  // Mount real awards ceremony stage backdrop on ceremony/player unveiling events
  loadStaticGlbInstance('/models/presentation/cc0_ceremony_stage.glb', {
    targetMaxDim: 7.5,
    centerXZ: true,
    groundY: true,
    isSoftwareGl: budget.isSoftwareGl,
  })
    .then((stageGlb) => {
      if (disposed) {
        disposeObject3D(stageGlb);
        return;
      }
      stageGlb.position.set(0, -0.08, -2.5);
      scene.add(stageGlb);
    })
    .catch(() => {});

  if (FOOTBALLER_EVENT_CATEGORIES.has(event.eventCategory)) {
    const isNational = event.eventCategory === 'national_team_presentation';
    const rig = createFootballerRig({
      kit: {
        primary: isNational ? '#15803d' : '#1E4C9A',
        secondary: '#0F2752',
        accent: '#D4AF37',
        shorts: '#F2F5FA',
        socks: isNational ? '#15803d' : '#1E4C9A',
        gkPrimary: '#F59E0B',
        pattern: 'sash',
        clubTag: isNational ? 'NT' : 'GTEX',
      },
      shirtNumber: 10,
      isGoalkeeper: false,
      skinTone: '#8f5938',
      hairColor: '#1a1715',
      heightMeters: 1.84,
    });
    rig.staminaRing.visible = false;
    scene.add(rig.root);

    const ceremonyPlayerState: PitchPlayerState = {
      id: 'cinematic-footballer',
      name: event.characterNames[0] || 'New Signing',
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
      animState: event.eventCategory === 'major_transfer' ? 'celebrate' : 'idle',
      animTimer: 0,
      skinTone: '#8f5938',
      hairColor: '#1a1715',
      heightMeters: 1.84,
      tacticalIntent: 'hold_line',
    };
    updaters.push((dt, elapsed) => {
      rig.updateFromState(ceremonyPlayerState, dt, elapsed);
    });
  } else if (STAFF_EVENT_CATEGORIES.has(event.eventCategory)) {
    const leadName = event.characterNames[0] || 'Executive Staff';
    const isDismissal = event.eventCategory === 'manager_dismissal_departure';
    const pose: StaffExpressionPose = isDismissal ? 'dismissed' : 'handshake';
    const syntheticStaff: AraStaffMember = {
      id: `cinematic-${event.eventId}`,
      name: leadName,
      role: 'Sporting Director',
      nationality: 'Global',
      age: 46,
      rating: 88,
      wageFanPerWeek: 0,
      severanceGtx: 0,
      tacticalStyle: event.subtitle || 'Institutional Executive',
      preferredFormation: '4-3-3',
      tactics: {
        formation: '4-3-3',
        approach: 'balanced',
        mentality: 55,
        pressingIntensity: 60,
        defensiveLineHeight: 55,
        width: 60,
        tempo: 60,
      },
      winRatePct: 65,
      trustScore: 85,
      employedByClubId: null,
      careerHistory: [],
      araProfile: {
        skinTone: '#c89b79',
        suitColor: '#122238',
        tieOrAccentColor: '#D4AF37',
        hairColor: '#25211e',
        heightMeters: 1.8,
        attire: 'executive_suit',
        hasGlasses: false,
      },
    };
    const staffHandle = createAraStaffRig(syntheticStaff, pose);
    scene.add(staffHandle.root);
    updaters.push((dt, elapsed) => {
      staffHandle.update(dt, elapsed);
    });
  } else {
    // Trophy ceremony / stadium opening / club milestone — real pivot-centered Championship Trophy on plinth
    loadStaticGlbInstance('/models/presentation/cc0_trophy_plinth.glb', {
      targetHeight: 1.05,
      centerXZ: true,
      groundY: true,
      isSoftwareGl: budget.isSoftwareGl,
    })
      .then((plinth) => {
        if (disposed) {
          disposeObject3D(plinth);
          return;
        }
        scene.add(plinth);
      })
      .catch(() => {});

    loadStaticGlbInstance('/models/presentation/cc0_championship_trophy.glb', {
      targetHeight: 1.15,
      centerXZ: true,
      groundY: true,
      isSoftwareGl: budget.isSoftwareGl,
    })
      .then((trophy) => {
        if (disposed) {
          disposeObject3D(trophy);
          return;
        }
        trophy.position.y = 1.05;
        scene.add(trophy);
        updaters.push((dt) => {
          trophy.rotation.y += dt * 0.7;
        });
      })
      .catch(() => {});
  }

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      host.resize(entry.contentRect.width, entry.contentRect.height, camera);
    }
  });
  resizeObserver.observe(container);

  host.startLoop((dt, elapsed) => {
    for (const fn of updaters) fn(dt, elapsed);
    const orbit = Math.sin(elapsed * 0.4) * 0.35;
    camera.position.x = Math.sin(orbit) * 3.9;
    camera.position.z = Math.cos(orbit) * 3.9;
    camera.lookAt(0, 1.08, 0);
    renderer.render(scene, camera);
  });

  return {
    dispose() {
      disposed = true;
      resizeObserver.disconnect();
      host.dispose();
    },
  };
}
