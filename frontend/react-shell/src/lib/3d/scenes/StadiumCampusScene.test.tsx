import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import * as THREE from "three";
import { QUALITY_PROFILES } from "../GtexSceneRegistry";
import {
  StadiumCampusScene,
  createStadiumCampusController,
} from "./StadiumCampusScene";

jest.mock("../sceneKit", () => {
  const actual = jest.requireActual("../sceneKit");
  return {
    ...actual,
    loadFramedModel: jest.fn(),
  };
});

import {
  ACADEMY_GLB,
  CLUB_HQ_GLB,
  STADIUM_GLB,
  TRAINING_PITCH_GLB,
  loadFramedModel,
} from "../sceneKit";

describe("StadiumCampusScene", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  test("renders jsdom marker with campus scene kind and club metadata for facility_upgrade", async () => {
    await act(async () => {
      root.render(
        <StadiumCampusScene
          sceneId="facility_upgrade"
          qualityTier="high"
          activeQuality={QUALITY_PROFILES.high}
          clubName="Lagos Atlantic FC"
          subjectLabel="STADIUM EXPANSION"
          primaryColor="#0f766e"
          secondaryColor="#d4a24c"
        />
      );
    });

    const node = container.querySelector('[data-testid="stadium-campus-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-scene-kind")).toBe("campus");
    expect(node?.getAttribute("data-club-name")).toBe("Lagos Atlantic FC");
    expect(node?.getAttribute("data-subject-label")).toBe("STADIUM EXPANSION");
  });

  test("defaults clubName to GTEX and subjectLabel to CLUB CAMPUS when omitted", async () => {
    await act(async () => {
      root.render(
        <StadiumCampusScene
          sceneId="facility_upgrade"
          qualityTier="low"
          activeQuality={QUALITY_PROFILES.low}
        />
      );
    });

    const node = container.querySelector('[data-testid="stadium-campus-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-scene-kind")).toBe("campus");
    expect(node?.getAttribute("data-club-name")).toBe("GTEX");
    expect(node?.getAttribute("data-subject-label")).toBe("CLUB CAMPUS");
  });

  test("createStadiumCampusController streams all 4 campus GLBs, sets 0.86 exposure, responsive FOV, updates, and disposes", async () => {
    const stadiumGroup = new THREE.Group();
    const hqGroup = new THREE.Group();
    const academyGroup = new THREE.Group();
    const trainingPitchGroup = new THREE.Group();

    (loadFramedModel as jest.Mock).mockImplementation((url: string) => {
      if (url === STADIUM_GLB) return Promise.resolve(stadiumGroup);
      if (url === CLUB_HQ_GLB) return Promise.resolve(hqGroup);
      if (url === ACADEMY_GLB) return Promise.resolve(academyGroup);
      if (url === TRAINING_PITCH_GLB) return Promise.resolve(trainingPitchGroup);
      return Promise.reject(new Error(`Unexpected url ${url}`));
    });

    const controller = createStadiumCampusController({
      clubName: "Enyimba FC",
      subjectLabel: "MASTER CAMPUS",
      primaryColor: "#1d4ed8",
      secondaryColor: "#facc15",
    });

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1200);
    const mockRenderer = {
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
    } as unknown as THREE.WebGLRenderer;

    await controller.mount({
      scene,
      camera,
      renderer: mockRenderer,
      quality: QUALITY_PROFILES.low,
      width: 1280,
      height: 720,
      aborted: () => false,
    });

    expect(loadFramedModel).toHaveBeenCalledWith(STADIUM_GLB, mockRenderer, 188);
    expect(loadFramedModel).toHaveBeenCalledWith(CLUB_HQ_GLB, mockRenderer, 42);
    expect(loadFramedModel).toHaveBeenCalledWith(ACADEMY_GLB, mockRenderer, 48);
    expect(loadFramedModel).toHaveBeenCalledWith(TRAINING_PITCH_GLB, mockRenderer, 74);

    expect(scene.children).toContain(stadiumGroup);
    expect(scene.children).toContain(hqGroup);
    expect(scene.children).toContain(academyGroup);
    expect(scene.children).toContain(trainingPitchGroup);

    expect(mockRenderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
    expect(mockRenderer.toneMappingExposure).toBeCloseTo(0.86, 2);

    // Responsive portrait, square, and landscape FOV
    controller.resize?.(375, 812);
    expect(camera.fov).toBe(58);
    controller.resize?.(800, 800);
    expect(camera.fov).toBe(48);
    controller.resize?.(1280, 720);
    expect(camera.fov).toBe(40);

    const initialPos = camera.position.clone();
    controller.update?.(0.016, 7.0);
    expect(camera.position.distanceTo(initialPos)).toBeGreaterThan(1);

    expect(() => controller.dispose?.()).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });

  test("tolerates partial campus GLB failure and throws when all campus GLBs reject", async () => {
    const stadiumGroup = new THREE.Group();
    (loadFramedModel as jest.Mock).mockImplementation((url: string) => {
      if (url === STADIUM_GLB) return Promise.resolve(stadiumGroup);
      return Promise.reject(new Error("optional wing unavailable"));
    });

    const mockRenderer = {
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
    } as unknown as THREE.WebGLRenderer;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1200);
    const controller = createStadiumCampusController({ clubName: "Abuja United" });

    await expect(
      controller.mount({
        scene,
        camera,
        renderer: mockRenderer,
        quality: QUALITY_PROFILES.low,
        width: 1280,
        height: 720,
        aborted: () => false,
      })
    ).resolves.toBeUndefined();
    expect(scene.children).toContain(stadiumGroup);
    controller.dispose?.();

    (loadFramedModel as jest.Mock).mockRejectedValue(new Error("network offline"));
    const failingController = createStadiumCampusController({ clubName: "Abuja United" });
    await expect(
      failingController.mount({
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1200),
        renderer: mockRenderer,
        quality: QUALITY_PROFILES.low,
        width: 1280,
        height: 720,
        aborted: () => false,
      })
    ).rejects.toThrow("network offline");
    failingController.dispose?.();
  });

  test("controller can resize, update, and dispose safely before mount is called", () => {
    const controller = createStadiumCampusController({ clubName: "Kano Pillars" });
    expect(() => controller.resize?.(390, 844)).not.toThrow();
    expect(() => controller.update?.(0.016, 1.0)).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });
});
