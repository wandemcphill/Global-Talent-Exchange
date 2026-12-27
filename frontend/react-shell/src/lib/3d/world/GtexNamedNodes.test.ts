import * as THREE from "three";
import { bindLiveScreenTexture, collectGtexNamedNodes, readNodeActionMeta } from "./GtexNamedNodes";
import { GTEX_WORLD_ASSET_URLS, resolveWorldAssetUrl } from "./GtexWorldManifest";

describe("GtexWorldManifest & GtexNamedNodes", () => {
  test("maps all critical Blender world asset IDs to public GLB URLs", () => {
    expect(GTEX_WORLD_ASSET_URLS.gtex_hq_atrium_hallway).toBe("/models/gtex_world/interiors/gtex_hq_atrium_hallway.glb");
    expect(GTEX_WORLD_ASSET_URLS.royal_penthouse_box).toBe("/assets/showroom/royal_penthouse_box.glb");
    expect(GTEX_WORLD_ASSET_URLS.chronos_tourbillon_watch).toBe("/assets/showroom/chronos_tourbillon_watch.glb");
    expect(GTEX_WORLD_ASSET_URLS.golden_stadium).toBe("/assets/showroom/golden_stadium.glb");
    expect(GTEX_WORLD_ASSET_URLS.gtex_golden_boot).toBe("/models/gtex_world/luxury/gtex_golden_boot.glb");
    expect(GTEX_WORLD_ASSET_URLS.gtex_keeper_gloves).toBe("/models/gtex_world/luxury/gtex_keeper_gloves.glb");
    expect(GTEX_WORLD_ASSET_URLS.gtex_sovereign_crown).toBe("/models/gtex_world/luxury/gtex_sovereign_crown.glb");
    expect(resolveWorldAssetUrl("gtex_char_manager")).toContain("/models/gtex_world/characters/gtex_char_manager.glb");
  });

  test("discovers screen, hotspot, door, socket, and camera named nodes and binds live screen texture", () => {
    const root = new THREE.Group();
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial());
    screen.name = "screen_boardroom_main";
    const hotspot = new THREE.Object3D();
    hotspot.name = "hotspot_exec_briefing";
    hotspot.userData = { gtex_node_kind: "hotspot", gtex_action: "inspect_briefing", gtex_label: "Executive Briefing" };
    const door = new THREE.Object3D();
    door.name = "door_boardroom";
    door.userData = { gtex_node_kind: "door", gtex_target_room: "boardroom" };
    const socket = new THREE.Object3D();
    socket.name = "socket_character_lead";
    const cam = new THREE.PerspectiveCamera();
    cam.name = "camera_exec_hero";
    root.add(screen, hotspot, door, socket, cam);

    const bound = collectGtexNamedNodes(root);
    expect(bound.screens.has("screen_boardroom_main")).toBe(true);
    expect(bound.hotspots.has("hotspot_exec_briefing")).toBe(true);
    expect(bound.doors.has("door_boardroom")).toBe(true);
    expect(bound.sockets.has("socket_character_lead")).toBe(true);
    expect(bound.cameras.has("camera_exec_hero")).toBe(true);

    expect(readNodeActionMeta(hotspot)).toEqual({
      kind: "hotspot",
      action: "inspect_briefing",
      label: "Executive Briefing",
      targetRoom: "",
    });
    expect(readNodeActionMeta(door).targetRoom).toBe("boardroom");

    const canvas = document.createElement("canvas");
    const tex = new THREE.CanvasTexture(canvas);
    const mat = bindLiveScreenTexture(screen, tex, { destinationKey: "executive_office" });
    expect(mat.map).toBe(tex);
    expect(screen.userData.destinationKey).toBe("executive_office");
    tex.dispose();
    mat.dispose();
  });
});
