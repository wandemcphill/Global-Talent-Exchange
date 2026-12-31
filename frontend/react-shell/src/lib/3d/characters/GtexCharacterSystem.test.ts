import {
  ARA_STAFF_MODELS,
  MIXAMO_CLIP_URL,
  MIXAMO_KIT_URL,
  MIXAMO_LIVING_CLIP_BY_STATE,
  deriveIdentityAppearance,
  resolveCharacterAssetSpec,
  resolveCharacterBehaviorState,
} from "./GtexCharacterSystem";
import { HOLD_LICENSE_CLIPS } from "../broadcast/mixamoClipGovernance";

describe("GtexCharacterSystem", () => {
  test("preserves Mixamo assets for footballers and Ara assets for staff", () => {
    const playerSpec = resolveCharacterAssetSpec({
      personId: "player_9",
      displayName: "Striker",
      roleLabel: "ST",
      archetype: "player",
    });
    expect(playerSpec.source).toBe("mixamo_footballer");
    expect(playerSpec.modelUrl).toBe(MIXAMO_KIT_URL);
    expect(playerSpec.clipsUrl).toBe(MIXAMO_CLIP_URL);

    const academySpec = resolveCharacterAssetSpec({
      personId: "acad_1",
      displayName: "Prospect",
      roleLabel: "U19",
      archetype: "academy",
    });
    expect(academySpec.source).toBe("mixamo_footballer");

    expect(
      resolveCharacterAssetSpec({
        personId: "doc_1",
        displayName: "Dr. Obi",
        roleLabel: "Head of Medical",
        archetype: "medical",
      }).modelUrl,
    ).toBe(ARA_STAFF_MODELS.doctor);

    expect(
      resolveCharacterAssetSpec({
        personId: "gym_1",
        displayName: "Fitness Coach",
        roleLabel: "Strength & Conditioning",
        archetype: "manager",
      }).modelUrl,
    ).toBe(ARA_STAFF_MODELS.gymInstructor);

    expect(
      resolveCharacterAssetSpec({
        personId: "mgr_1",
        displayName: "Tunde Bakare",
        roleLabel: "First-Team Manager",
        archetype: "manager",
      }).modelUrl,
    ).toBe(ARA_STAFF_MODELS.corporate);

    expect(
      resolveCharacterAssetSpec({
        personId: "rec_1",
        displayName: "Front Desk",
        roleLabel: "Receptionist",
        archetype: "executive",
      }).modelUrl,
    ).toBe(ARA_STAFF_MODELS.femaleExecutive);
  });

  test("derives deterministic identity appearance per person ID", () => {
    const a1 = deriveIdentityAppearance("player_001_osimhen");
    const a2 = deriveIdentityAppearance("player_001_osimhen");
    const b = deriveIdentityAppearance("manager_002_gardner");
    expect(a1).toEqual(a2);
    expect(a1.heightScale).toBeGreaterThanOrEqual(0.95);
    expect(a1.heightScale).toBeLessThanOrEqual(1.06);
    expect(typeof b.skinHex).toBe("number");
  });

  test("maps real backend events and medical states to character animations", () => {
    expect(
      resolveCharacterBehaviorState({
        personId: "p1",
        displayName: "Striker",
        roleLabel: "FW",
        archetype: "player",
        isInjured: true,
      }),
    ).toBe("injured_rest");

    expect(
      resolveCharacterBehaviorState({
        personId: "m1",
        displayName: "Manager",
        roleLabel: "First-Team Manager",
        archetype: "manager",
        tensionScore: 82,
      }),
    ).toBe("concerned");

    expect(
      resolveCharacterBehaviorState({
        personId: "e1",
        displayName: "Director",
        roleLabel: "Executive",
        archetype: "executive",
        hasMeeting: true,
      }),
    ).toBe("meeting_listen");

    expect(
      resolveCharacterBehaviorState({
        personId: "p2",
        displayName: "Captain",
        roleLabel: "MF",
        archetype: "player",
        isCelebrating: true,
      }),
    ).toBe("celebrate");
  });

  test("does not bind any HOLD-licensed Gtex_* clip in living-world Mixamo mappings", () => {
    expect(MIXAMO_LIVING_CLIP_BY_STATE.concerned).toBe("Mixamo_Defeat_Reaction");
    for (const clipName of Object.values(MIXAMO_LIVING_CLIP_BY_STATE)) {
      expect(HOLD_LICENSE_CLIPS.has(clipName)).toBe(false);
    }
  });
});
