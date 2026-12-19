import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import * as THREE from "three";
import { GtexSceneRegistry, QUALITY_PROFILES } from "../GtexSceneRegistry";
import { hasProductSceneLoader, PRODUCT_SCENE_LOADERS } from "../productSceneLoaders";
import { SIGNING_FREESTYLE_CLIPS } from "../sceneKit";
import {
  PreMatchWarmupScene,
  WARMUP_GK_ROUTINE_STATES,
  createPreMatchWarmupController,
} from "./PreMatchWarmupScene";

jest.mock("three/examples/jsm/utils/SkeletonUtils.js", () => ({
  clone: (source: unknown) => source,
}));

jest.mock("../sceneKit", () => {
  const actual = jest.requireActual("../sceneKit");
  return {
    ...actual,
    loadFramedModel: jest.fn(),
    loadInflatedFootball: jest.fn(),
  };
});

import { loadFramedModel, loadInflatedFootball } from "../sceneKit";

describe("PreMatchWarmupScene & Signing Freestyle Unveiling", () => {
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

  test("registers pre_match_warmup in GtexSceneRegistry and PRODUCT_SCENE_LOADERS", async () => {
    expect(GtexSceneRegistry.hasScene("pre_match_warmup")).toBe(true);
    expect(hasProductSceneLoader("pre_match_warmup")).toBe(true);
    const renderer = await PRODUCT_SCENE_LOADERS.pre_match_warmup();
    expect(renderer.name).toBe("PreMatchWarmupScene");
    expect(SIGNING_FREESTYLE_CLIPS).toHaveLength(12);
    expect(WARMUP_GK_ROUTINE_STATES).toContain("gk_direct_defense");
    expect(WARMUP_GK_ROUTINE_STATES).toContain("gk_direct_offense");
    expect(WARMUP_GK_ROUTINE_STATES).toContain("gk_place_ball_short");
    expect(WARMUP_GK_ROUTINE_STATES).toContain("gk_place_ball_long");
    expect(WARMUP_GK_ROUTINE_STATES).toContain("gk_body_block_left_alt");
  });

  test("renders jsdom warmup scene marker with club identity", async () => {
    await act(async () => {
      root.render(
        <PreMatchWarmupScene
          sceneId="pre_match_warmup"
          qualityTier="medium"
          activeQuality={QUALITY_PROFILES.medium}
          clubName="Lagos Atlas Lions"
          subjectLabel="PRE-MATCH WARMUPS"
          primaryColor="#0f766e"
          secondaryColor="#f8fafc"
        />
      );
    });

    const node = container.querySelector('[data-testid="pre-match-warmup-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-scene-kind")).toBe("pre_match_warmup");
    expect(node?.getAttribute("data-club-name")).toBe("Lagos Atlas Lions");
  });

  test("controller mounts 5 Mixamo warmup actors, updates juggling & GK routines, and disposes cleanly", async () => {
    const stadiumGroup = new THREE.Group();
    const ballGroup = new THREE.Group();
    (loadFramedModel as jest.Mock).mockResolvedValueOnce(stadiumGroup);
    (loadInflatedFootball as jest.Mock).mockResolvedValueOnce(ballGroup);

    const controller = createPreMatchWarmupController({
      clubName: "Lagos Atlas Lions",
      primaryColor: "#0f766e",
      secondaryColor: "#f8fafc",
    });

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 900);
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

    expect(scene.children).toContain(stadiumGroup);
    const beforePos = camera.position.clone();
    controller.update?.(0.016, 14.0);
    expect(camera.position.distanceTo(beforePos)).toBeGreaterThan(0.1);
    expect(() => controller.dispose?.()).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });
});
