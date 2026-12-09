import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import * as THREE from "three";
import { QUALITY_PROFILES } from "../GtexSceneRegistry";
import { CeremonyScene, createCeremonyController } from "./CeremonyScene";

jest.mock("../sceneKit", () => {
  const actual = jest.requireActual("../sceneKit");
  return {
    ...actual,
    loadFramedModel: jest.fn(),
  };
});

import { STADIUM_GLB, TROPHY_GLB, loadFramedModel } from "../sceneKit";

describe("CeremonyScene", () => {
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

  test("renders jsdom marker with gala scene kind for world_gala", async () => {
    await act(async () => {
      root.render(
        <CeremonyScene
          sceneId="world_gala"
          qualityTier="high"
          activeQuality={QUALITY_PROFILES.high}
          clubName="Lagos Atlantic FC"
          subjectLabel="BALLON D'OR GALA"
          primaryColor="#0f766e"
          secondaryColor="#d4a24c"
        />
      );
    });

    const node = container.querySelector('[data-testid="ceremony-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-scene-kind")).toBe("gala");
    expect(node?.getAttribute("data-club-name")).toBe("Lagos Atlantic FC");
  });

  test("renders jsdom marker with ceremony scene kind for competition_final and trophy_podium", async () => {
    await act(async () => {
      root.render(
        <CeremonyScene
          sceneId="competition_final"
          qualityTier="medium"
          activeQuality={QUALITY_PROFILES.medium}
          clubName="Abuja United"
        />
      );
    });

    let node = container.querySelector('[data-testid="ceremony-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-scene-kind")).toBe("ceremony");
    expect(node?.getAttribute("data-club-name")).toBe("Abuja United");

    await act(async () => {
      root.render(
        <CeremonyScene
          sceneId="trophy_podium"
          qualityTier="low"
          activeQuality={QUALITY_PROFILES.low}
        />
      );
    });

    node = container.querySelector('[data-testid="ceremony-scene"]');
    expect(node?.getAttribute("data-scene-kind")).toBe("ceremony");
    expect(node?.getAttribute("data-club-name")).toBe("GTEX");
  });

  test("createCeremonyController streams trophy & stadium, calibrates exposure & responsive FOV, updates, and disposes", async () => {
    const trophyGroup = new THREE.Group();
    const stadiumGroup = new THREE.Group();

    (loadFramedModel as jest.Mock).mockImplementation((url: string) => {
      if (url === TROPHY_GLB) return Promise.resolve(trophyGroup);
      if (url === STADIUM_GLB) return Promise.resolve(stadiumGroup);
      return Promise.reject(new Error(`Unexpected url ${url}`));
    });

    const controller = createCeremonyController({
      kind: "gala",
      sceneId: "world_gala",
      clubName: "Enugu Rangers",
      subjectLabel: "WORLD GALA",
      primaryColor: "#b91c1c",
      secondaryColor: "#d4a24c",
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

    expect(loadFramedModel).toHaveBeenCalledWith(TROPHY_GLB, mockRenderer, expect.any(Number));
    expect(loadFramedModel).toHaveBeenCalledWith(STADIUM_GLB, mockRenderer, 200);
    expect(scene.children).toContain(trophyGroup);
    expect(scene.children).toContain(stadiumGroup);
    expect(mockRenderer.toneMappingExposure).toBeGreaterThanOrEqual(0.82);
    expect(mockRenderer.toneMappingExposure).toBeLessThanOrEqual(0.95);
    expect(camera.fov).toBe(38);

    // Responsive portrait & square FOV
    controller.resize?.(390, 844);
    expect(camera.fov).toBe(56);
    controller.resize?.(800, 800);
    expect(camera.fov).toBe(46);
    controller.resize?.(1280, 720);
    expect(camera.fov).toBe(38);

    const initialPos = camera.position.clone();
    const initialRotY = trophyGroup.rotation.y;
    controller.update?.(0.05, 8.0);
    expect(camera.position.distanceTo(initialPos)).toBeGreaterThan(0.1);
    expect(trophyGroup.rotation.y).toBeGreaterThan(initialRotY);

    expect(() => controller.dispose?.()).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });

  test("differentiates gala vs podium ceremony camera framing and tolerates partial GLB failure", async () => {
    (loadFramedModel as jest.Mock).mockImplementation((url: string) => {
      if (url === TROPHY_GLB) return Promise.resolve(new THREE.Group());
      return Promise.reject(new Error("stadium unavailable"));
    });

    const mockRenderer = {
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
    } as unknown as THREE.WebGLRenderer;

    const galaCamera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 900);
    const galaController = createCeremonyController({
      kind: "gala",
      sceneId: "world_gala",
      clubName: "GTEX FC",
    });
    await galaController.mount({
      scene: new THREE.Scene(),
      camera: galaCamera,
      renderer: mockRenderer,
      quality: QUALITY_PROFILES.low,
      width: 1280,
      height: 720,
      aborted: () => false,
    });

    const podiumCamera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 900);
    const podiumController = createCeremonyController({
      kind: "ceremony",
      sceneId: "trophy_podium",
      clubName: "GTEX FC",
    });
    await podiumController.mount({
      scene: new THREE.Scene(),
      camera: podiumCamera,
      renderer: mockRenderer,
      quality: QUALITY_PROFILES.low,
      width: 1280,
      height: 720,
      aborted: () => false,
    });

    expect(galaCamera.position.distanceTo(podiumCamera.position)).toBeGreaterThan(2);

    galaController.dispose?.();
    podiumController.dispose?.();
  });

  test("controller can update and dispose safely before mount is called", () => {
    const controller = createCeremonyController({
      kind: "ceremony",
      clubName: "Kano Pillars",
    });
    expect(() => controller.resize?.(400, 800)).not.toThrow();
    expect(() => controller.update?.(0.016, 1.0)).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });
});
