import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import * as THREE from "three";
import { QUALITY_PROFILES } from "../GtexSceneRegistry";
import {
  AcademyGroundScene,
  createAcademyGroundController,
} from "./AcademyGroundScene";

jest.mock("../sceneKit", () => {
  const actual = jest.requireActual("../sceneKit");
  return {
    ...actual,
    loadFramedModel: jest.fn(),
    loadPresentationFigure: jest.fn(),
  };
});

import {
  ACADEMY_GLB,
  TRAINING_CORNER_GLB,
  loadFramedModel,
  loadPresentationFigure,
} from "../sceneKit";

describe("AcademyGroundScene", () => {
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

  test("renders jsdom marker with emergence shot for wonderkid_emergence", async () => {
    await act(async () => {
      root.render(
        <AcademyGroundScene
          sceneId="wonderkid_emergence"
          qualityTier="high"
          activeQuality={QUALITY_PROFILES.high}
          clubName="Lagos Atlantic FC"
          subjectLabel="U19 WONDERKID"
          primaryColor="#0f766e"
          secondaryColor="#d4a24c"
        />
      );
    });

    const node = container.querySelector('[data-testid="academy-ground-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-scene-kind")).toBe("academy");
    expect(node?.getAttribute("data-club-name")).toBe("Lagos Atlantic FC");
    expect(node?.getAttribute("data-shot")).toBe("emergence");
  });

  test("renders bloodline shot for build_a_son and default academy shot for academy_upgrade", async () => {
    await act(async () => {
      root.render(
        <AcademyGroundScene
          sceneId="build_a_son"
          qualityTier="medium"
          activeQuality={QUALITY_PROFILES.medium}
          clubName="Abuja United"
        />
      );
    });

    let node = container.querySelector('[data-testid="academy-ground-scene"]');
    expect(node?.getAttribute("data-scene-kind")).toBe("academy");
    expect(node?.getAttribute("data-club-name")).toBe("Abuja United");
    expect(node?.getAttribute("data-shot")).toBe("bloodline");

    await act(async () => {
      root.render(
        <AcademyGroundScene
          sceneId="academy_upgrade"
          qualityTier="low"
          activeQuality={QUALITY_PROFILES.low}
        />
      );
    });

    node = container.querySelector('[data-testid="academy-ground-scene"]');
    expect(node?.getAttribute("data-club-name")).toBe("GTEX");
    expect(node?.getAttribute("data-shot")).toBe("academy");
  });

  test("createAcademyGroundController streams academy complex, training corner & youth prospect, updates mixers, and disposes", async () => {
    const academyComplex = new THREE.Group();
    const trainingCorner = new THREE.Group();
    const prospectObj = new THREE.Group();
    const mockMixer = {
      update: jest.fn(),
      stopAllAction: jest.fn(),
    } as unknown as THREE.AnimationMixer;

    (loadFramedModel as jest.Mock).mockImplementation((url: string) => {
      if (url === ACADEMY_GLB) return Promise.resolve(academyComplex);
      if (url === TRAINING_CORNER_GLB) return Promise.resolve(trainingCorner);
      return Promise.reject(new Error(`Unexpected url ${url}`));
    });
    (loadPresentationFigure as jest.Mock).mockResolvedValue({
      object: prospectObj,
      mixer: mockMixer,
    });

    const controller = createAcademyGroundController({
      sceneId: "academy_training_pitch",
      clubName: "Enyimba FC",
      subjectLabel: "ACADEMY TRAINING",
      primaryColor: "#1d4ed8",
      secondaryColor: "#facc15",
    });

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 900);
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

    expect(loadFramedModel).toHaveBeenCalledWith(ACADEMY_GLB, mockRenderer, 46);
    expect(loadFramedModel).toHaveBeenCalledWith(TRAINING_CORNER_GLB, mockRenderer, 16);
    expect(loadPresentationFigure).toHaveBeenCalledWith(mockRenderer);
    expect(scene.children).toContain(academyComplex);
    expect(scene.children).toContain(trainingCorner);
    expect(scene.children).toContain(prospectObj);
    expect(mockRenderer.toneMappingExposure).toBeGreaterThanOrEqual(0.82);
    expect(mockRenderer.toneMappingExposure).toBeLessThanOrEqual(0.95);

    // Responsive portrait FOV checks
    controller.resize?.(375, 812);
    expect(camera.fov).toBe(56);
    controller.resize?.(768, 768);
    expect(camera.fov).toBe(46);
    controller.resize?.(1280, 720);
    expect(camera.fov).toBe(38);

    const initialPos = camera.position.clone();
    controller.update?.(0.016, 7.5);
    expect(mockMixer.update).toHaveBeenCalledWith(0.016);
    expect(camera.position.distanceTo(initialPos)).toBeGreaterThan(0.1);

    expect(() => controller.dispose?.()).not.toThrow();
    expect(mockMixer.stopAllAction).toHaveBeenCalledTimes(1);
    expect(() => controller.dispose?.()).not.toThrow();
  });

  test("uses distinct camera choreography for emergence, bloodline, and academy overview shots", async () => {
    (loadFramedModel as jest.Mock).mockResolvedValue(new THREE.Group());
    (loadPresentationFigure as jest.Mock).mockResolvedValue({
      object: new THREE.Group(),
      mixer: null,
    });

    const mockRenderer = {
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
    } as unknown as THREE.WebGLRenderer;

    const mountWithSceneId = async (sceneId: string) => {
      const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 900);
      const ctrl = createAcademyGroundController({
        sceneId,
        clubName: "GTEX Academy",
      });
      await ctrl.mount({
        scene: new THREE.Scene(),
        camera: cam,
        renderer: mockRenderer,
        quality: QUALITY_PROFILES.low,
        width: 1280,
        height: 720,
        aborted: () => false,
      });
      ctrl.dispose?.();
      return cam.position.clone();
    };

    const emergencePos = await mountWithSceneId("wonderkid_emergence");
    const bloodlinePos = await mountWithSceneId("build_a_son");
    const overviewPos = await mountWithSceneId("academy_upgrade");

    expect(emergencePos.distanceTo(bloodlinePos)).toBeGreaterThan(2);
    expect(bloodlinePos.distanceTo(overviewPos)).toBeGreaterThan(2);
    expect(emergencePos.distanceTo(overviewPos)).toBeGreaterThan(2);
  });

  test("controller can update and dispose safely before mount is called", () => {
    const controller = createAcademyGroundController({
      sceneId: "academy_upgrade",
      clubName: "Kano Pillars",
    });
    expect(() => controller.resize?.(390, 844)).not.toThrow();
    expect(() => controller.update?.(0.016, 1.0)).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });
});
