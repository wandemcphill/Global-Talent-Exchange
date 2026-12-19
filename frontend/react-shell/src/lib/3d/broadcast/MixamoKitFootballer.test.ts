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
  MIXAMO_CLIP_BY_STATE,
  resolveDirectionalJogState,
  retargetMixamoClip,
} from "./MixamoKitFootballer";
import { ALL_FOOTBALL_ANIMATION_STATES } from "./FootballAnimationStateMachine";

describe("MixamoKitFootballer clip map", () => {
  test("maps all 67 football states onto baked Mixamo clips that physically exist in gtex_mixamo_clips.glb", () => {
    expect(ALL_FOOTBALL_ANIMATION_STATES).toHaveLength(67);
    expect(everyFootballStateHasMixamoClip()).toBe(true);
    expect(new Set(Object.keys(MIXAMO_CLIP_BY_STATE)).size).toBe(67);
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
    expect(MIXAMO_CLIP_BY_STATE.gk_smother).toBe("Goalkeeper_Scooping_The_Ball_From_A_Roll");
    expect(MIXAMO_CLIP_BY_STATE.gk_parry_left).not.toBe(MIXAMO_CLIP_BY_STATE.gk_parry_right);
    expect(MIXAMO_CLIP_BY_STATE.gk_sidestep_left).not.toBe(MIXAMO_CLIP_BY_STATE.gk_sidestep_right);
    expect(MIXAMO_CLIP_BY_STATE.gk_recover).toBe("Standing_Up_From_A_Soccer_Fall");
    expect(MIXAMO_CLIP_BY_STATE.gk_idle_holding).toBe("Goalkeeper_Idle_Holding_Ball");
    expect(MIXAMO_CLIP_BY_STATE.goal_celebration).toBe("Mixamo_Victory_Celebration");
    expect(MIXAMO_CLIP_BY_STATE.team_celebration).toBe("Mixamo_Cartwheel_Celebration");
    expect(MIXAMO_CLIP_BY_STATE.disappointment).toBe("Mixamo_Defeat_Reaction");
    expect(MIXAMO_CLIP_BY_STATE.tumble_roll).toBe("Mixamo_Stand_To_Roll");
    expect(MIXAMO_CLIP_BY_STATE.stance_transition).toBe("Mixamo_Stance_Transition");
    expect(MIXAMO_CLIP_BY_STATE.throw_in).toBe("Soccer_Sideline_Throw_In");
    expect(MIXAMO_CLIP_BY_STATE.header_shot).toBe("Soccer_Header_In_Place");
    expect(MIXAMO_CLIP_BY_STATE.foul_running_fall).toBe("Running_Fall_Over_A_Soccer_Slide_Tackle");
    expect(MIXAMO_CLIP_BY_STATE.offensive_idle).toBe("Offensive_Soccer_Idle");
    expect(MIXAMO_CLIP_BY_STATE.jog_diag_fwd_left).toBe("Soccer_Jog_Diagonal_Forward_Left");
    expect(MIXAMO_CLIP_BY_STATE.jog_diag_fwd_right).toBe("Soccer_Jog_Diagonal_Forward_Right");
    expect(MIXAMO_CLIP_BY_STATE.jog_diag_back_left).toBe("Soccer_Jog_Diagonal_Backward_Left");
    expect(MIXAMO_CLIP_BY_STATE.jog_diag_back_right).toBe("Soccer_Jog_Diagonal_Backward_Right");

    // Verify every mapped clip name physically exists in the meshopt-compressed GLB on disk
    const glbPath = path.resolve(__dirname, "../../../../public/models/footballer/gtex_mixamo_clips.glb");
    const glb = fs.readFileSync(glbPath);
    const jsonLen = glb.readUInt32LE(12);
    const gltf = JSON.parse(glb.slice(20, 20 + jsonLen).toString("utf8"));
    expect(gltf.extensionsUsed).toContain("EXT_meshopt_compression");
    const bundledNames = new Set((gltf.animations || []).map((a: { name: string }) => a.name));
    expect(bundledNames.size).toBe(76);
    for (const clipName of Object.values(MIXAMO_CLIP_BY_STATE)) {
      expect(bundledNames.has(clipName)).toBe(true);
    }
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

  test("keeps the moving strike, standing tackle, and celebration distinct from the set-piece clips", () => {
    expect(MIXAMO_CLIP_BY_STATE.dribble).not.toBe(MIXAMO_CLIP_BY_STATE.dribble_run);
    expect(MIXAMO_CLIP_BY_STATE.shoot).toBe("Gtex_Strike");
    expect(MIXAMO_CLIP_BY_STATE.shoot).not.toBe("Male_Soccer_Penalty_Kick");
    expect(MIXAMO_CLIP_BY_STATE.standing_tackle).toBe("Gtex_Standing_Tackle");
    expect(MIXAMO_CLIP_BY_STATE.standing_tackle).not.toBe(MIXAMO_CLIP_BY_STATE.sliding_tackle);
    expect(MIXAMO_CLIP_BY_STATE.goal_celebration).not.toBe("Soccer_360_Spin");
    expect(MIXAMO_CLIP_BY_STATE.disappointment).not.toBe("Goalkeeper_Jump_And_Miss");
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
});
