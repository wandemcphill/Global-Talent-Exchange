import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import * as THREE from "three";
import { QUALITY_PROFILES } from "../GtexSceneRegistry";
import {
  TunnelWalkoutScene,
  createTunnelWalkoutController,
} from "./TunnelWalkoutScene";

jest.mock("../sceneKit", () => {
  const actual = jest.requireActual("../sceneKit");
  return {
    ...actual,
    loadFramedModel: jest.fn(),
    loadPresentationFigure: jest.fn(),
  };
});

import { loadFramedModel, loadPresentationFigure } from "../sceneKit";

describe("TunnelWalkoutScene", () => {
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

  test("renders jsdom presentation marker with club name and walkout scene kind", async () => {
    await act(async () => {
      root.render(
        <TunnelWalkoutScene
          sceneId="signing_walkout"
          qualityTier="high"
          activeQuality={QUALITY_PROFILES.high}
          clubName="Lagos Atlantic FC"
          subjectLabel="VICTOR OSIMHEN #9"
          primaryColor="#0f766e"
          secondaryColor="#d4a24c"
        />
      );
    });

    const node = container.querySelector('[data-testid="tunnel-walkout-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-scene-kind")).toBe("walkout");
    expect(node?.getAttribute("data-club-name")).toBe("Lagos Atlantic FC");
    expect(node?.getAttribute("data-subject-label")).toBe("VICTOR OSIMHEN #9");
  });

  test("falls back to default club name when props omit clubName and subjectName", async () => {
    await act(async () => {
      root.render(
        <TunnelWalkoutScene
          sceneId="signing_walkout"
          qualityTier="medium"
          activeQuality={QUALITY_PROFILES.medium}
        />
      );
    });

    const node = container.querySelector('[data-testid="tunnel-walkout-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-club-name")).toBe("GTEX");
    expect(node?.getAttribute("data-scene-kind")).toBe("walkout");
  });

  test("createTunnelWalkoutController mounts, updates mixers & camera, and disposes safely", async () => {
    const stadiumGroup = new THREE.Group();
    const playerObj = new THREE.Group();
    const mockMixer = {
      update: jest.fn(),
      stopAllAction: jest.fn(),
    } as unknown as THREE.AnimationMixer;

    (loadFramedModel as jest.Mock).mockResolvedValue(stadiumGroup);
    (loadPresentationFigure as jest.Mock).mockResolvedValue({
      object: playerObj,
      mixer: mockMixer,
    });

    const controller = createTunnelWalkoutController({
      clubName: "Abuja United",
      subjectLabel: "MARQUEE SIGNING",
      primaryColor: "#10b981",
      secondaryColor: "#f59e0b",
    });

    expect(typeof controller.mount).toBe("function");
    expect(typeof controller.update).toBe("function");
    expect(typeof controller.dispose).toBe("function");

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

    expect(loadFramedModel).toHaveBeenCalledTimes(1);
    expect(loadPresentationFigure).toHaveBeenCalledTimes(1);
    expect(scene.children).toContain(stadiumGroup);
    expect(scene.children).toContain(playerObj);

    const initialPos = camera.position.clone();
    controller.update?.(0.016, 12.5);
    expect(mockMixer.update).toHaveBeenCalledWith(0.016);
    expect(camera.position.distanceTo(initialPos)).toBeGreaterThan(0.1);

    expect(() => controller.dispose?.()).not.toThrow();
    expect(mockMixer.stopAllAction).toHaveBeenCalledTimes(1);
    // Repeated dispose must remain idempotent and safe
    expect(() => controller.dispose?.()).not.toThrow();
  });

  test("controller can be disposed safely even before mount is called", () => {
    const controller = createTunnelWalkoutController({
      clubName: "Kano Pillars",
    });
    expect(() => controller.update?.(0.016, 1.0)).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });
});
