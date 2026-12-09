import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import * as THREE from "three";
import { QUALITY_PROFILES } from "../GtexSceneRegistry";
import {
  SponsorshipBowlScene,
  createSponsorshipBowlController,
} from "./SponsorshipBowlScene";

jest.mock("../sceneKit", () => {
  const actual = jest.requireActual("../sceneKit");
  return {
    ...actual,
    loadFramedModel: jest.fn(),
  };
});

import { STADIUM_GLB, loadFramedModel } from "../sceneKit";

describe("SponsorshipBowlScene", () => {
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

  test("renders jsdom marker for stadium_sponsor, new_ad_deal, and stadium_ad_display", async () => {
    await act(async () => {
      root.render(
        <SponsorshipBowlScene
          sceneId="stadium_sponsor"
          qualityTier="high"
          activeQuality={QUALITY_PROFILES.high}
          clubName="Lagos Atlantic FC"
          sponsorName="APEX AIRWAYS"
          primaryColor="#0f766e"
          secondaryColor="#d4a24c"
        />
      );
    });

    let node = container.querySelector('[data-testid="sponsorship-bowl-scene"]');
    expect(node).not.toBeNull();
    expect(node?.getAttribute("data-scene-kind")).toBe("sponsorship");
    expect(node?.getAttribute("data-club-name")).toBe("Lagos Atlantic FC");
    expect(node?.getAttribute("data-sponsor-name")).toBe("APEX AIRWAYS");

    await act(async () => {
      root.render(
        <SponsorshipBowlScene
          sceneId="new_ad_deal"
          qualityTier="medium"
          activeQuality={QUALITY_PROFILES.medium}
          clubName="Abuja United"
          subjectLabel="GLOBAL TELECOM"
        />
      );
    });

    node = container.querySelector('[data-testid="sponsorship-bowl-scene"]');
    expect(node?.getAttribute("data-scene-kind")).toBe("sponsorship");
    expect(node?.getAttribute("data-club-name")).toBe("Abuja United");
    expect(node?.getAttribute("data-sponsor-name")).toBe("GLOBAL TELECOM");

    await act(async () => {
      root.render(
        <SponsorshipBowlScene
          sceneId="stadium_ad_display"
          qualityTier="low"
          activeQuality={QUALITY_PROFILES.low}
        />
      );
    });

    node = container.querySelector('[data-testid="sponsorship-bowl-scene"]');
    expect(node?.getAttribute("data-scene-kind")).toBe("sponsorship");
    expect(node?.getAttribute("data-club-name")).toBe("GTEX");
    expect(node?.getAttribute("data-sponsor-name")).toBe("OFFICIAL PARTNER");
  });

  test("createSponsorshipBowlController streams stadium GLB, sets 0.80 exposure, responsive FOV, scrolls LED ribbons, and disposes", async () => {
    const stadiumGroup = new THREE.Group();
    (loadFramedModel as jest.Mock).mockResolvedValue(stadiumGroup);

    const controller = createSponsorshipBowlController({
      clubName: "Enugu Rangers",
      sponsorName: "GTEX BANK",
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

    expect(loadFramedModel).toHaveBeenCalledWith(STADIUM_GLB, mockRenderer, 200);
    expect(scene.children).toContain(stadiumGroup);
    expect(mockRenderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
    expect(mockRenderer.toneMappingExposure).toBeCloseTo(0.8, 2);

    // Responsive portrait, square, and landscape FOV
    controller.resize?.(390, 844);
    expect(camera.fov).toBe(58);
    controller.resize?.(768, 768);
    expect(camera.fov).toBe(48);
    controller.resize?.(1280, 720);
    expect(camera.fov).toBe(40);

    // Verify camera motion and scrolling LED ribbon texture offsets
    const ledTextures: THREE.Texture[] = [];
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat?.map && mat.map.wrapS === THREE.RepeatWrapping && mat.map.repeat.x === 3) {
        ledTextures.push(mat.map);
      }
    });
    expect(ledTextures.length).toBeGreaterThanOrEqual(2);

    const initialPos = camera.position.clone();
    const initialOffsets = ledTextures.map((tex) => tex.offset.x);
    controller.update?.(0.5, 6.5);

    expect(camera.position.distanceTo(initialPos)).toBeGreaterThan(1);
    ledTextures.forEach((tex, idx) => {
      expect(tex.offset.x).not.toBeCloseTo(initialOffsets[idx], 4);
    });

    expect(() => controller.dispose?.()).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });

  test("rejects when STADIUM_GLB fails and skips scene attachment if aborted", async () => {
    const mockRenderer = {
      toneMapping: THREE.NoToneMapping,
      toneMappingExposure: 1,
    } as unknown as THREE.WebGLRenderer;

    (loadFramedModel as jest.Mock).mockRejectedValueOnce(new Error("stadium load failed"));
    const failingCtrl = createSponsorshipBowlController({ clubName: "GTEX FC" });
    await expect(
      failingCtrl.mount({
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 900),
        renderer: mockRenderer,
        quality: QUALITY_PROFILES.low,
        width: 1280,
        height: 720,
        aborted: () => false,
      })
    ).rejects.toThrow("stadium load failed");
    failingCtrl.dispose?.();

    const abortedStadium = new THREE.Group();
    (loadFramedModel as jest.Mock).mockResolvedValueOnce(abortedStadium);
    const abortedScene = new THREE.Scene();
    const abortedCtrl = createSponsorshipBowlController({ clubName: "GTEX FC" });
    await abortedCtrl.mount({
      scene: abortedScene,
      camera: new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 900),
      renderer: mockRenderer,
      quality: QUALITY_PROFILES.low,
      width: 1280,
      height: 720,
      aborted: () => true,
    });
    expect(abortedScene.children).not.toContain(abortedStadium);
    abortedCtrl.dispose?.();
  });

  test("controller can resize, update, and dispose safely before mount is called", () => {
    const controller = createSponsorshipBowlController({ clubName: "Kano Pillars" });
    expect(() => controller.resize?.(375, 812)).not.toThrow();
    expect(() => controller.update?.(0.016, 1.0)).not.toThrow();
    expect(() => controller.dispose?.()).not.toThrow();
  });
});
