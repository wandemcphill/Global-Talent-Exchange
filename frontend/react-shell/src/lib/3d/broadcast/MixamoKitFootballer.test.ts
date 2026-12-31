jest.mock("three/examples/jsm/utils/SkeletonUtils.js", () => ({
  clone: (source: unknown) => source,
}));

import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import {
  clipTimeScale,
  computeSprintPitchRad,
  computeTurnBankingRad,
  everyFootballStateHasMixamoClip,
  gaitForGroundSpeed,
  HOLD_CLIP_APPROVED_MIXAMO_FALLBACKS,
  HOLD_LICENSE_CLIPS,
  isHoldLicenseClip,
  MIXAMO_CLIP_BY_STATE,
  PENALTY_CLIP,
  resolveApprovedMixamoClipName,
  resolveDirectionalJogState,
  retargetMixamoClip,
} from "./MixamoKitFootballer";
import { ALL_FOOTBALL_ANIMATION_STATES } from "./FootballAnimationStateMachine";
import { disposeScene, GTEX_SHARED_ASSET_FLAG, markSharedAssetTree } from "../disposeScene";

describe("MixamoKitFootballer clip map", () => {
  test("maps all 87 football states onto 100% (72/72) of approved Mixamo clips in gtex_mixamo_clips.glb while holding 4 Gtex_* clips", () => {
    expect(ALL_FOOTBALL_ANIMATION_STATES).toHaveLength(87);
    expect(everyFootballStateHasMixamoClip()).toBe(true);
    expect(new Set(Object.keys(MIXAMO_CLIP_BY_STATE)).size).toBe(87);
    expect(MIXAMO_CLIP_BY_STATE.gk_dive_low_left).toBe("Goalkeeper_Left_Diving_Save");
    expect(MIXAMO_CLIP_BY_STATE.gk_dive_low_right).toBe("Goalkeeper_Right_Diving_Save");
    expect(MIXAMO_CLIP_BY_STATE.gk_dive_low_left).not.toBe(MIXAMO_CLIP_BY_STATE.gk_dive_low_right);
    expect(MIXAMO_CLIP_BY_STATE.gk_dive_high_left).toBe("Mixamo_GK_High_Dive_Catch_Left");
    expect(MIXAMO_CLIP_BY_STATE.gk_dive_high_right).toBe("Mixamo_GK_High_Dive_Catch_Right");
    expect(MIXAMO_CLIP_BY_STATE.gk_dive_high_left).not.toBe(MIXAMO_CLIP_BY_STATE.gk_dive_high_right);
    expect(MIXAMO_CLIP_BY_STATE.gk_dive_miss).toBe("Goalkeeper_Jump_And_Miss");
    expect(MIXAMO_CLIP_BY_STATE.gk_roll_out).toBe("Goalkeeper_Rolling_Pass");
    expect(MIXAMO_CLIP_BY_STATE.gk_throw_out).toBe("Goalie_Overhand_Throw");
    expect(MIXAMO_CLIP_BY_STATE.gk_catch_low).toBe("Goalkeeper_Catching_Ball_Low_Height");
    expect(MIXAMO_CLIP_BY_STATE.gk_claim_cross).toBe("Goalkeeper_Jump_Catching_Ball_High_Height");
    expect(MIXAMO_CLIP_BY_STATE.gk_claim_cross_run).toBe("Goalkeeper_Running_Jump_Catch_Ball_High_Height");
    expect(MIXAMO_CLIP_BY_STATE.gk_smother).toBe("Goalkeeper_Scooping_The_Ball_From_A_Roll");
    expect(MIXAMO_CLIP_BY_STATE.gk_parry_left).not.toBe(MIXAMO_CLIP_BY_STATE.gk_parry_right);
    expect(MIXAMO_CLIP_BY_STATE.gk_body_block_left_alt).toBe("Goalkeeper_Left_Body_Block_2");
    expect(MIXAMO_CLIP_BY_STATE.gk_direct_defense).toBe("Goalkeeper_Directing_The_Defensive_Players");
    expect(MIXAMO_CLIP_BY_STATE.gk_direct_offense).toBe("Goalkeeper_Directing_The_Offensive_Players_Holding_Ball");
    expect(MIXAMO_CLIP_BY_STATE.gk_place_ball_short).toBe("Goalkeeper_Placing_Ball_To_Short_Pass");
    expect(MIXAMO_CLIP_BY_STATE.gk_place_ball_long).toBe("Goalkeeper_Placing_Ball_To_Long_Pass");
    expect(MIXAMO_CLIP_BY_STATE.gk_sidestep_left).not.toBe(MIXAMO_CLIP_BY_STATE.gk_sidestep_right);
    expect(MIXAMO_CLIP_BY_STATE.gk_recover).toBe("Standing_Up_From_A_Soccer_Fall");
    expect(MIXAMO_CLIP_BY_STATE.gk_idle_holding).toBe("Goalkeeper_Idle_Holding_Ball");
    expect(MIXAMO_CLIP_BY_STATE.goal_celebration).toBe("Mixamo_Victory_Celebration");
    expect(MIXAMO_CLIP_BY_STATE.team_celebration).toBe("Mixamo_Cartwheel_Celebration");
    expect(MIXAMO_CLIP_BY_STATE.disappointment).toBe("Mixamo_Defeat_Reaction");
    expect(MIXAMO_CLIP_BY_STATE.exhausted_slump).toBe("Mixamo_Defeat_Reaction");
    expect(MIXAMO_CLIP_BY_STATE.tumble_roll).toBe("Mixamo_Stand_To_Roll");
    expect(MIXAMO_CLIP_BY_STATE.stance_transition).toBe("Mixamo_Stance_Transition");
    expect(MIXAMO_CLIP_BY_STATE.throw_in).toBe("Soccer_Sideline_Throw_In");
    expect(MIXAMO_CLIP_BY_STATE.header_shot).toBe("Soccer_Header_In_Place");
    expect(MIXAMO_CLIP_BY_STATE.foul_standing_fall).toBe("Standing_Fall_Over_A_Soccer_Slide_Tackle");
    expect(MIXAMO_CLIP_BY_STATE.foul_running_fall).toBe("Running_Fall_Over_A_Soccer_Slide_Tackle");
    expect(MIXAMO_CLIP_BY_STATE.offensive_idle).toBe("Offensive_Soccer_Idle");
    expect(MIXAMO_CLIP_BY_STATE.jog_diag_fwd_left).toBe("Soccer_Jog_Diagonal_Forward_Left");
    expect(MIXAMO_CLIP_BY_STATE.jog_diag_fwd_right).toBe("Soccer_Jog_Diagonal_Forward_Right");
    expect(MIXAMO_CLIP_BY_STATE.jog_diag_back_left).toBe("Soccer_Jog_Diagonal_Backward_Left");
    expect(MIXAMO_CLIP_BY_STATE.jog_diag_back_right).toBe("Soccer_Jog_Diagonal_Backward_Right");
    // All 11 freestyle keepy-uppy clips bound
    expect(MIXAMO_CLIP_BY_STATE.freestyle_kick_up).toBe("Kicking_Up_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_left_kick).toBe("Juggling_Left_Kick_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_right_kick).toBe("Juggling_Right_Kick_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_left_knee).toBe("Juggling_Left_Knee_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_right_knee).toBe("Juggling_Right_Knee_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_left_foot_stall).toBe("Juggling_Left_Foot_Stall_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_right_foot_stall).toBe("Juggling_Right_Foot_Stall_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_left_knee_stall).toBe("Juggling_Left_Knee_Stall_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_right_knee_stall).toBe("Juggling_Right_Knee_Stall_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_header).toBe("Juggling_Header_Of_A_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.juggle_header_2).toBe("Juggling_Header_Of_A_Soccer_Ball_2");

    // Verify 100% bijective coverage of all 72 approved Mixamo clips AND zero runtime bindings to HOLD clips
    const glbPath = path.resolve(__dirname, "../../../../public/models/footballer/gtex_mixamo_clips.glb");
    const glb = fs.readFileSync(glbPath);
    const jsonLen = glb.readUInt32LE(12);
    const gltf = JSON.parse(glb.slice(20, 20 + jsonLen).toString("utf8"));
    expect(gltf.extensionsUsed).toContain("EXT_meshopt_compression");
    const bundledNames = new Set<string>((gltf.animations || []).map((a: { name: string }) => a.name));
    expect(bundledNames.size).toBe(76);
    expect(HOLD_LICENSE_CLIPS.size).toBe(4);
    for (const holdClip of HOLD_LICENSE_CLIPS) {
      expect(bundledNames.has(holdClip)).toBe(true);
      const fallback = resolveApprovedMixamoClipName(holdClip);
      expect(isHoldLicenseClip(fallback)).toBe(false);
      expect(bundledNames.has(fallback)).toBe(true);
      expect(HOLD_CLIP_APPROVED_MIXAMO_FALLBACKS[holdClip]).toBe(fallback);
    }

    const approvedBundledNames = new Set<string>(
      [...bundledNames].filter((name) => !isHoldLicenseClip(name)),
    );
    expect(approvedBundledNames.size).toBe(72);

    const boundNames = new Set<string>([...Object.values(MIXAMO_CLIP_BY_STATE), PENALTY_CLIP]);
    for (const clipName of boundNames) {
      expect(isHoldLicenseClip(clipName)).toBe(false);
      expect(approvedBundledNames.has(clipName)).toBe(true);
    }
    const unboundApproved = [...approvedBundledNames].filter((name) => !boundNames.has(name));
    expect(unboundApproved).toEqual([]);
  });

  test("resolves all four diagonal jog clips from travel direction relative to facing", () => {
    expect(resolveDirectionalJogState(1, 1, 0)).toBe("jog_diag_fwd_right");
    expect(resolveDirectionalJogState(1, -1, 0)).toBe("jog_diag_fwd_left");
    expect(resolveDirectionalJogState(-1, 1, 0)).toBe("jog_diag_back_right");
    expect(resolveDirectionalJogState(-1, -1, 0)).toBe("jog_diag_back_left");
    expect(resolveDirectionalJogState(1, 0, 0)).toBe("jog");
    expect(resolveDirectionalJogState(-1, 0, 0)).toBe("decelerate");
  });

  test("picks a gait from how fast the body is actually travelling", () => {
    expect(gaitForGroundSpeed(0.1, false)).toBe("idle");
    expect(gaitForGroundSpeed(1.1, false)).toBe("walk");
    expect(gaitForGroundSpeed(2.4, false)).toBe("jog");
    expect(gaitForGroundSpeed(2.4, true)).toBe("dribble");
    expect(gaitForGroundSpeed(4.4, true)).toBe("dribble_run");
    expect(gaitForGroundSpeed(4.4, false)).toBe("run");
    expect(gaitForGroundSpeed(7, true)).toBe("dribble_run");
    expect(gaitForGroundSpeed(7, false)).toBe("sprint");
  });

  test("plays one clip cycle per stride of travel", () => {
    expect(clipTimeScale(1.35, 1.35, 1)).toBeCloseTo(1);
    expect(clipTimeScale(0, 1.35, 1)).toBeCloseTo(0.4);
    expect(clipTimeScale(12, 1.35, 1)).toBeCloseTo(1.85);
  });

  test("keeps HOLD Gtex_* clips quarantined and keeps moving strike, standing tackle, and celebrations distinct from set-piece clips", () => {
    expect(MIXAMO_CLIP_BY_STATE.dribble_run).toBe("Forward_Jog_Dribbling_Soccer_Ball");
    expect(MIXAMO_CLIP_BY_STATE.shoot).toBe("Jogging_And_Kicking_A_Soccerball_Forward");
    expect(MIXAMO_CLIP_BY_STATE.shoot).not.toBe("Male_Soccer_Penalty_Kick");
    expect(MIXAMO_CLIP_BY_STATE.standing_tackle).toBe("Goalkeeper_Left_Body_Block");
    expect(MIXAMO_CLIP_BY_STATE.standing_tackle).not.toBe(MIXAMO_CLIP_BY_STATE.sliding_tackle);
    expect(MIXAMO_CLIP_BY_STATE.goal_celebration).not.toBe("Soccer_360_Spin");
    expect(MIXAMO_CLIP_BY_STATE.disappointment).not.toBe("Goalkeeper_Jump_And_Miss");
    for (const clipName of Object.values(MIXAMO_CLIP_BY_STATE)) {
      expect(HOLD_LICENSE_CLIPS.has(clipName)).toBe(false);
    }
  });

  test("retargets Mixamo tracks onto the kit bone names and drops hip root motion", () => {
    const times = [0, 1];
    const quat = [0, 0, 0, 1, 0, 0, 0, 1];
    const clip = new THREE.AnimationClip("run", 1, [
      new THREE.QuaternionKeyframeTrack("mixamorigHips.quaternion", times, quat),
      new THREE.VectorKeyframeTrack("mixamorigHips.position", times, [0, 1, 0, 0, 1, 0]),
      new THREE.QuaternionKeyframeTrack("mixamorigSpine.quaternion", times, quat),
      new THREE.QuaternionKeyframeTrack("mixamorig:LeftArm.quaternion", times, quat),
    ]);
    const next = retargetMixamoClip(clip, ["mixamorig:Hips", "mixamorig:Spine", "mixamorigLeftArm"]);
    expect(next.tracks.map((track) => track.name)).toEqual([
      "mixamorig:Spine.quaternion",
      "mixamorigLeftArm.quaternion",
    ]);
  });

  test("scales athletic turn banking and forward sprint pitch with ground speed and clamps bounds", () => {
    const slowBank = Math.abs(computeTurnBankingRad(0.5, 1.0, 1.0));
    const fastBank = Math.abs(computeTurnBankingRad(0.5, 1.0, 6.0));
    expect(fastBank).toBeGreaterThan(slowBank);
    expect(Math.abs(computeTurnBankingRad(3.0, 5.0, 9.0))).toBeLessThanOrEqual(0.22);

    expect(computeSprintPitchRad(1.5)).toBe(0);
    expect(computeSprintPitchRad(6.5)).toBeGreaterThan(0.05);
    expect(computeSprintPitchRad(12.0)).toBeLessThanOrEqual(0.09);
  });

  test("protects shared cached template geometry/textures while disposing cloned per-instance materials", () => {
    const templateGroup = new THREE.Group();
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
    const sharedTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const sharedMat = new THREE.MeshStandardMaterial({ map: sharedTex });
    templateGroup.add(new THREE.Mesh(sharedGeo, sharedMat));
    markSharedAssetTree(templateGroup);

    const instanceGroup = new THREE.Group();
    const clonedMat = sharedMat.clone();
    clonedMat.userData = { ...(clonedMat.userData || {}), [GTEX_SHARED_ASSET_FLAG]: false };
    const ownGeo = new THREE.PlaneGeometry(0.4, 0.4);
    const ownMat = new THREE.MeshBasicMaterial();
    instanceGroup.add(new THREE.Mesh(sharedGeo, clonedMat));
    instanceGroup.add(new THREE.Mesh(ownGeo, ownMat));

    const sharedGeoSpy = jest.spyOn(sharedGeo, "dispose");
    const sharedTexSpy = jest.spyOn(sharedTex, "dispose");
    const clonedMatSpy = jest.spyOn(clonedMat, "dispose");
    const ownGeoSpy = jest.spyOn(ownGeo, "dispose");
    const ownMatSpy = jest.spyOn(ownMat, "dispose");

    disposeScene(instanceGroup);

    expect(sharedGeoSpy).not.toHaveBeenCalled();
    expect(sharedTexSpy).not.toHaveBeenCalled();
    expect(clonedMatSpy).toHaveBeenCalledTimes(1);
    expect(ownGeoSpy).toHaveBeenCalledTimes(1);
    expect(ownMatSpy).toHaveBeenCalledTimes(1);
  });
});
