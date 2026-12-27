import type { GtexCustomSceneRenderer } from "./GtexSceneTypes";

type SceneLoader = () => Promise<GtexCustomSceneRenderer>;

async function component<T>(loader: () => Promise<T>, pick: (mod: T) => GtexCustomSceneRenderer): Promise<GtexCustomSceneRenderer> {
  const mod = await loader();
  return pick(mod);
}

/**
 * The only product-scene import map. A renderer file that is not listed here
 * is not treated as an implemented product renderer.
 * The live match scene stays on its own Match Center import.
 */
export const PRODUCT_SCENE_LOADERS: Record<string, SceneLoader> = {
  club_takeover: () => component(() => import("./scenes/ClubTakeoverScene"), (m) => m.ClubTakeoverScene),
  facility_upgrade: () => component(() => import("./scenes/StadiumCampusScene"), (m) => m.StadiumCampusScene),
  stadium_sponsor: () => component(() => import("./scenes/SponsorshipBowlScene"), (m) => m.SponsorshipBowlScene),
  signing_walkout: () => component(() => import("./scenes/TunnelWalkoutScene"), (m) => m.TunnelWalkoutScene),
  pre_match_warmup: () => component(() => import("./scenes/PreMatchWarmupScene"), (m) => m.PreMatchWarmupScene),
  academy_upgrade: () => component(() => import("./scenes/AcademyGroundScene"), (m) => m.AcademyGroundScene),
  academy_training_pitch: () => component(() => import("./scenes/AcademyGroundScene"), (m) => m.AcademyGroundScene),
  wonderkid_emergence: () => component(() => import("./scenes/AcademyGroundScene"), (m) => m.AcademyGroundScene),
  build_a_son: () => component(() => import("./scenes/AcademyGroundScene"), (m) => m.AcademyGroundScene),
  world_gala: () => component(() => import("./scenes/CeremonyScene"), (m) => m.CeremonyScene),
  competition_final: () => component(() => import("./scenes/CeremonyScene"), (m) => m.CeremonyScene),
  trophy_podium: () => component(() => import("./scenes/CeremonyScene"), (m) => m.CeremonyScene),
  new_ad_deal: () => component(() => import("./scenes/SponsorshipBowlScene"), (m) => m.SponsorshipBowlScene),
  stadium_ad_display: () => component(() => import("./scenes/SponsorshipBowlScene"), (m) => m.SponsorshipBowlScene),
  manager_arrival: () => component(() => import("./scenes/ManagerArrivalScene"), (m) => m.ManagerArrivalScene),
  negotiation_table: () => component(() => import("./scenes/BoardroomScene"), (m) => m.BoardroomScene),
  boardroom_meeting: () => component(() => import("./scenes/BoardroomScene"), (m) => m.BoardroomScene),
  boardroom_clash: () => component(() => import("./scenes/BoardroomScene"), (m) => m.BoardroomScene),
  luxury_turntable: () => component(() => import("./scenes/LuxuryTurntableScene"), (m) => m.LuxuryTurntableScene),
  luxury_inspection_turntable: () => component(() => import("./scenes/PrestigeShowroomScene"), (m) => m.PrestigeShowroomScene),
  private_jet_flex: () => component(() => import("./scenes/LuxuryTurntableScene"), (m) => m.LuxuryTurntableScene),
  luxury_helicopter: () => component(() => import("./scenes/PrestigeShowroomScene"), (m) => m.PrestigeShowroomScene),
  hq_living_world: () => component(() => import("./scenes/LivingFacilityRoomScene"), (m) => m.LivingFacilityRoomScene),
  dressing_room: () => component(() => import("./scenes/LivingFacilityRoomScene"), (m) => m.LivingFacilityRoomScene),
  press_conference: () => component(() => import("./scenes/LivingFacilityRoomScene"), (m) => m.LivingFacilityRoomScene),
  scouting_office: () => component(() => import("./scenes/LivingFacilityRoomScene"), (m) => m.LivingFacilityRoomScene),
  gym_performance: () => component(() => import("./scenes/LivingFacilityRoomScene"), (m) => m.LivingFacilityRoomScene),
  player_lounge: () => component(() => import("./scenes/LivingFacilityRoomScene"), (m) => m.LivingFacilityRoomScene),
  academy_hub: () => component(() => import("./scenes/LivingFacilityRoomScene"), (m) => m.LivingFacilityRoomScene),
  club_announcement: () => component(() => import("./scenes/EditorialAnnouncement"), (m) => m.EditorialAnnouncement),
};

export function hasProductSceneLoader(sceneId: string): boolean {
  return Object.prototype.hasOwnProperty.call(PRODUCT_SCENE_LOADERS, sceneId);
}
