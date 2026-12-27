/**
 * GTEX Phase H — Reusable Cinematic Event & Presentation Template Library.
 * Aligns 1:1 with authoritative backend `SUPPORTED_CINEMA_EVENT_TYPES` in
 * `backend/app/owner_console/living_cinema_showroom.py`.
 *
 * CRITICAL RULE: Cinematics NEVER alter game results, invent transactions, or
 * play purchase celebrations before backend confirmation (`confirmed: true`).
 */

export interface GtexCinematicTemplate {
  eventType: string;
  sceneId: string;
  title: string;
  badgeText: string;
  durationMs: number;
  allowSkip: boolean;
  requiresBackendConfirmation: boolean;
  recommendedCameraPreset: string;
  primaryAssetIds: string[];
}

export const GTEX_CINEMATIC_TEMPLATES: Readonly<Record<string, GtexCinematicTemplate>> = {
  club_takeover: {
    eventType: "club_takeover",
    sceneId: "club_takeover",
    title: "Ownership & Consortium Takeover",
    badgeText: "NEW OWNERSHIP",
    durationMs: 7500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "aerial_reveal",
    primaryAssetIds: ["gtex_stadium_sovereign", "campus_club_hq"],
  },
  manager_arrival: {
    eventType: "manager_arrival",
    sceneId: "manager_arrival",
    title: "Manager Appointment & Press Unveiling",
    badgeText: "MANAGER UNVEILING",
    durationMs: 7000,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "press_flashbulbs",
    primaryAssetIds: ["room_press_conference", "gtex_char_manager"],
  },
  manager_appointment: {
    eventType: "manager_appointment",
    sceneId: "manager_arrival",
    title: "Official Manager Appointment",
    badgeText: "OFFICIAL APPOINTMENT",
    durationMs: 6500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "contract_handover",
    primaryAssetIds: ["room_press_conference", "gtex_char_manager"],
  },
  player_signing: {
    eventType: "player_signing",
    sceneId: "signing_walkout",
    title: "First-Team Signing Walkout",
    badgeText: "NEW SIGNING",
    durationMs: 6800,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "tunnel_hero",
    primaryAssetIds: ["gtex_stadium_sovereign", "gtex_char_player"],
  },
  player_presentation: {
    eventType: "player_presentation",
    sceneId: "signing_walkout",
    title: "Marquee Squad Unveiling",
    badgeText: "SQUAD PRESENTATION",
    durationMs: 6500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "tunnel_hero",
    primaryAssetIds: ["room_press_conference", "gtex_char_player"],
  },
  academy_wonderkid: {
    eventType: "academy_wonderkid",
    sceneId: "wonderkid_emergence",
    title: "Academy Wonderkid Emergence",
    badgeText: "ACADEMY PRODIGY",
    durationMs: 6500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "emergence_reveal",
    primaryAssetIds: ["room_academy_hub", "campus_elite_academy", "gtex_char_academy"],
  },
  trophy_presentation: {
    eventType: "trophy_presentation",
    sceneId: "trophy_podium",
    title: "Championship Trophy Presentation",
    badgeText: "SILVERWARE CEREMONY",
    durationMs: 8000,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "podium_sweep",
    primaryAssetIds: ["trophy_plinth", "golden_stadium"],
  },
  competition_victory: {
    eventType: "competition_victory",
    sceneId: "competition_final",
    title: "Competition Victory Celebration",
    badgeText: "CHAMPIONS",
    durationMs: 8500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "stadium_orbit",
    primaryAssetIds: ["trophy_plinth", "gtex_stadium_sovereign"],
  },
  award_presentation: {
    eventType: "award_presentation",
    sceneId: "world_gala",
    title: "World Football Gala Award",
    badgeText: "WORLD GALA",
    durationMs: 7500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "gala_push",
    primaryAssetIds: ["trophy_plinth", "gtex_golden_boot", "gtex_sovereign_crown"],
  },
  boardroom_clash: {
    eventType: "boardroom_clash",
    sceneId: "boardroom_clash",
    title: "Boardroom Strategic Summit",
    badgeText: "BOARDROOM SUMMIT",
    durationMs: 6000,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "board_table",
    primaryAssetIds: ["room_boardroom", "gtex_char_executive", "gtex_char_manager"],
  },
  executive_negotiation: {
    eventType: "executive_negotiation",
    sceneId: "negotiation_table",
    title: "Executive Transfer Negotiation",
    badgeText: "EXECUTIVE TABLE",
    durationMs: 6000,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "board_table",
    primaryAssetIds: ["room_boardroom", "gtex_char_executive"],
  },
  facility_opening: {
    eventType: "facility_opening",
    sceneId: "facility_upgrade",
    title: "Campus Facility Ribbon-Cutting",
    badgeText: "INFRASTRUCTURE OPENING",
    durationMs: 7200,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "campus_flyover",
    primaryAssetIds: ["campus_club_hq", "campus_recovery_hydro", "campus_elite_academy"],
  },
  sponsor_announcement: {
    eventType: "sponsor_announcement",
    sceneId: "new_ad_deal",
    title: "Commercial Partner Unveiling",
    badgeText: "COMMERCIAL PARTNER",
    durationMs: 6000,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "bowl_pan",
    primaryAssetIds: ["gtex_stadium_regional", "room_finance_commercial"],
  },
  prestige_asset_presentation: {
    eventType: "prestige_asset_presentation",
    sceneId: "luxury_inspection_turntable",
    title: "Prestige Asset Reveal",
    badgeText: "PRESTIGE SHOWROOM",
    durationMs: 6500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "exterior_front",
    primaryAssetIds: ["royal_penthouse_box", "chronos_tourbillon_watch", "gtex_hypercar_showcase"],
  },
  luxury_car_showcase: {
    eventType: "luxury_car_showcase",
    sceneId: "luxury_inspection_turntable",
    title: "Bespoke Hypercar Reveal",
    badgeText: "AUTOMOTIVE ATELIER",
    durationMs: 6500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "exterior_front",
    primaryAssetIds: ["gtex_hypercar_showcase"],
  },
  private_jet_showcase: {
    eventType: "private_jet_showcase",
    sceneId: "private_jet_flex",
    title: "Executive Aviation Arrival",
    badgeText: "CLUB AVIATION",
    durationMs: 7000,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "tarmac_sweep",
    primaryAssetIds: ["gtex_executive_jet", "campus_fleet_terminal"],
  },
  club_celebration: {
    eventType: "club_celebration",
    sceneId: "trophy_podium",
    title: "Club Milestone Celebration",
    badgeText: "MILESTONE",
    durationMs: 6500,
    allowSkip: true,
    requiresBackendConfirmation: true,
    recommendedCameraPreset: "podium_sweep",
    primaryAssetIds: ["room_dressing_room", "trophy_plinth"],
  },
};

export function resolveCinematicTemplate(eventType: string): GtexCinematicTemplate | null {
  const key = String(eventType || "").trim().toLowerCase();
  return GTEX_CINEMATIC_TEMPLATES[key] || null;
}

/**
 * Authoritative guard: prevents gifting or purchase cinematics from firing on
 * unconfirmed, pending, or failed transactions.
 */
export function isTransactionConfirmedForCinematic(event: {
  backend_confirmed?: boolean;
  transaction_status?: string;
  id?: string;
  is_preview?: boolean;
}): boolean {
  if (event.is_preview === true) return true;
  if (event.backend_confirmed === false) return false;
  const status = String(event.transaction_status || "").toLowerCase();
  if (status && ["pending", "failed", "rejected", "cancelled", "unconfirmed"].includes(status)) {
    return false;
  }
  return true;
}
