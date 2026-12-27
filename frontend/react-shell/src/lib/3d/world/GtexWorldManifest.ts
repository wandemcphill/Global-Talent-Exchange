/**
 * GTEX Blender World Asset Manifest Loader & Resolver.
 * Uses stable asset IDs exported by `tools/blender/export_and_validate.py`
 * so React + Three.js scenes never hardcode unverified or duplicate paths.
 */

import { publicAssetPath } from "@/lib/publicPath";

export interface GtexWorldNamedNodes {
  screen: string[];
  hotspot: string[];
  door: string[];
  socket: string[];
  camera: string[];
}

export interface GtexWorldManifestEntry {
  asset_id: string;
  category: "characters" | "interiors" | "campus" | "stadiums" | "luxury" | string;
  blend_source: string;
  runtime_glb: string;
  size_bytes: number;
  meshes: number;
  vertices: number;
  triangles: number;
  materials: number;
  material_names?: string[];
  animations?: string[];
  named_nodes?: Partial<GtexWorldNamedNodes>;
  provenance: string;
  status: string;
  used_in?: string[];
  archetype?: string;
  stadium_tier?: number;
  capacity_archetype?: number;
  replaces_defect?: string;
}

export interface GtexWorldManifest {
  schema_version: string;
  pipeline: string;
  coordinate_convention: string;
  asset_count: number;
  assets: GtexWorldManifestEntry[];
}

export const WORLD_MANIFEST_URL = "/models/gtex_world/manifest.json";

/** Static fallback map keeping scenes working in unit tests or offline boot before manifest fetch resolves. */
export const GTEX_WORLD_ASSET_URLS: Readonly<Record<string, string>> = {
  // Characters
  gtex_char_executive: "/models/gtex_world/characters/gtex_char_executive.glb",
  gtex_char_manager: "/models/gtex_world/characters/gtex_char_manager.glb",
  gtex_char_medical: "/models/gtex_world/characters/gtex_char_medical.glb",
  gtex_char_scout: "/models/gtex_world/characters/gtex_char_scout.glb",
  gtex_char_player: "/models/gtex_world/characters/gtex_char_player.glb",
  gtex_char_academy: "/models/gtex_world/characters/gtex_char_academy.glb",
  // Interiors
  gtex_hq_atrium_hallway: "/models/gtex_world/interiors/gtex_hq_atrium_hallway.glb",
  room_executive_office: "/models/gtex_world/interiors/room_executive_office.glb",
  room_boardroom: "/models/gtex_world/interiors/room_boardroom.glb",
  room_managers_office: "/models/gtex_world/interiors/room_managers_office.glb",
  room_gm_office: "/models/gtex_world/interiors/room_gm_office.glb",
  room_finance_commercial: "/models/gtex_world/interiors/room_finance_commercial.glb",
  room_scouting_recruitment: "/models/gtex_world/interiors/room_scouting_recruitment.glb",
  room_medical_centre: "/models/gtex_world/interiors/room_medical_centre.glb",
  room_gym_performance: "/models/gtex_world/interiors/room_gym_performance.glb",
  room_dressing_room: "/models/gtex_world/interiors/room_dressing_room.glb",
  room_press_conference: "/models/gtex_world/interiors/room_press_conference.glb",
  room_player_lounge: "/models/gtex_world/interiors/room_player_lounge.glb",
  room_academy_hub: "/models/gtex_world/interiors/room_academy_hub.glb",
  // Campus
  campus_club_hq: "/models/gtex_world/campus/campus_club_hq.glb",
  campus_elite_academy: "/models/gtex_world/campus/campus_elite_academy.glb",
  campus_fleet_terminal: "/models/gtex_world/campus/campus_fleet_terminal.glb",
  campus_recovery_hydro: "/models/gtex_world/campus/campus_recovery_hydro.glb",
  // Stadiums
  gtex_stadium_community: "/models/gtex_world/stadiums/gtex_stadium_community.glb",
  gtex_stadium_regional: "/models/gtex_world/stadiums/gtex_stadium_regional.glb",
  gtex_stadium_sovereign: "/models/gtex_world/stadiums/gtex_stadium_sovereign.glb",
  golden_stadium: "/assets/showroom/golden_stadium.glb",
  // Luxury & Gifting (resolved showroom replacements + new hero assets)
  royal_penthouse_box: "/assets/showroom/royal_penthouse_box.glb",
  chronos_tourbillon_watch: "/assets/showroom/chronos_tourbillon_watch.glb",
  trophy_plinth: "/assets/showroom/trophy_plinth.glb",
  gtex_golden_boot: "/models/gtex_world/luxury/gtex_golden_boot.glb",
  gtex_keeper_gloves: "/models/gtex_world/luxury/gtex_keeper_gloves.glb",
  gtex_sovereign_crown: "/models/gtex_world/luxury/gtex_sovereign_crown.glb",
  gtex_tactics_board: "/models/gtex_world/luxury/gtex_tactics_board.glb",
  gtex_luxury_helicopter: "/models/gtex_world/luxury/gtex_luxury_helicopter.glb",
  gtex_hypercar_showcase: "/models/gtex_world/luxury/gtex_hypercar_showcase.glb",
  gtex_executive_jet: "/models/gtex_world/luxury/gtex_executive_jet.glb",
  gtex_superyacht_marina: "/models/gtex_world/luxury/gtex_superyacht_marina.glb",
  gtex_city_skyline: "/models/gtex_world/luxury/gtex_city_skyline.glb",
};

let cachedManifestPromise: Promise<GtexWorldManifest | null> | null = null;

export function resolveWorldAssetUrl(assetIdOrPath: string): string {
  const mapped = GTEX_WORLD_ASSET_URLS[assetIdOrPath] || assetIdOrPath;
  return publicAssetPath(mapped);
}

export async function loadGtexWorldManifest(): Promise<GtexWorldManifest | null> {
  if (typeof fetch !== "function") return null;
  if (!cachedManifestPromise) {
    cachedManifestPromise = fetch(publicAssetPath(WORLD_MANIFEST_URL), { cache: "no-cache" })
      .then((res) => (res.ok ? (res.json() as Promise<GtexWorldManifest>) : null))
      .catch(() => null);
  }
  return cachedManifestPromise;
}

export function resetWorldManifestCache(): void {
  cachedManifestPromise = null;
}
