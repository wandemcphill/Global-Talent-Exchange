import * as THREE from "three";
import {
  FREESTYLE_JUGGLING_STATES,
  FootballAnimationStateMachine,
} from "./FootballAnimationStateMachine";
import { CameraDirector } from "./CameraDirector";
import { GoalNetPhysicsAndSetPieces } from "./GoalNetPhysicsAndSetPieces";
import { StadiumCeremonySystem } from "./StadiumCeremonySystem";
import { MIXAMO_CLIP_BY_STATE } from "./MixamoKitFootballer";
import { SpatialInterpolator } from "./SpatialInterpolator";
import type {
  SpectatorSafeEventView,
  SpectatorSafeFrameView,
  SpectatorSafeMatchView,
} from "./spectatorContract";
import { animationFor, seekTime } from "@/match2d/matchStateAdapter";
import { buildHighlightWindows, resolvePresentationStage } from "@/pages/match-center/matchHighlightPresentation";

function buildDeterministicMatchFixture(): SpectatorSafeMatchView {
  const frames: SpectatorSafeFrameView[] = [
    {
      frame_id: "f-0",
      time_seconds: 0,
      clock_minute: 1,
      phase: "kickoff",
      stage: "reset",
      home_score: 0,
      away_score: 0,
      home_attacks_right: true,
      possession_side: "home",
      camera_preset: "broadcast",
      ball: { position: { x: 50, y: 50 }, height: 0.05, owner_player_id: "h9", state: "kickoff_ready" },
      players: [
        {
          player_id: "h1",
          team_id: "home",
          side: "home",
          shirt_number: 1,
          label: "Home GK",
          role: "GK",
          line: "goalkeeper",
          state: "idle",
          animation_state: "idle",
          active: true,
          highlighted: false,
          has_possession: false,
          position: { x: 7, y: 50 },
          anchor_position: { x: 7, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 100,
          facing: { x: 1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
        {
          player_id: "h9",
          team_id: "home",
          side: "home",
          shirt_number: 9,
          label: "Home Striker",
          role: "FW",
          line: "attack",
          state: "idle",
          animation_state: "idle",
          active: true,
          highlighted: true,
          has_possession: true,
          position: { x: 49.6, y: 50 },
          anchor_position: { x: 49.6, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 100,
          facing: { x: 1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
        {
          player_id: "a1",
          team_id: "away",
          side: "away",
          shirt_number: 1,
          label: "Away GK",
          role: "GK",
          line: "goalkeeper",
          state: "idle",
          animation_state: "idle",
          active: true,
          highlighted: false,
          has_possession: false,
          position: { x: 96, y: 50 },
          anchor_position: { x: 96, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 100,
          facing: { x: -1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
      ],
    },
    {
      frame_id: "f-save",
      time_seconds: 40,
      clock_minute: 18,
      phase: "open_play",
      stage: "event",
      active_event_id: "ev-save-low-left",
      home_score: 0,
      away_score: 0,
      home_attacks_right: true,
      possession_side: "home",
      camera_preset: "box_zoom",
      ball: { position: { x: 96.2, y: 54.4 }, height: 0.28, owner_player_id: null, state: "in_flight" },
      players: [
        {
          player_id: "h1",
          team_id: "home",
          side: "home",
          shirt_number: 1,
          label: "Home GK",
          role: "GK",
          line: "goalkeeper",
          state: "idle",
          animation_state: "idle",
          active: true,
          highlighted: false,
          has_possession: false,
          position: { x: 7, y: 50 },
          anchor_position: { x: 7, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 96,
          facing: { x: 1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
        {
          player_id: "h9",
          team_id: "home",
          side: "home",
          shirt_number: 9,
          label: "Home Striker",
          role: "FW",
          line: "attack",
          state: "attacking",
          animation_state: "shoot",
          active: true,
          highlighted: true,
          has_possession: false,
          position: { x: 83, y: 50 },
          anchor_position: { x: 83, y: 50 },
          speed_ratio: 0.65,
          blend_factor: 0.5,
          stamina_pct: 92,
          facing: { x: 1, y: 0 },
          velocity: { x: 2, y: 0 },
        },
        {
          player_id: "a1",
          team_id: "away",
          side: "away",
          shirt_number: 1,
          label: "Away GK",
          role: "GK",
          line: "goalkeeper",
          state: "defending",
          animation_state: "save",
          active: true,
          highlighted: true,
          has_possession: false,
          position: { x: 96.2, y: 53.0 },
          anchor_position: { x: 96.2, y: 50 },
          speed_ratio: 0.85,
          blend_factor: 0.8,
          stamina_pct: 95,
          facing: { x: -1, y: 0 },
          velocity: { x: 0, y: 4 },
        },
      ],
    },
    {
      frame_id: "f-goal-celeb",
      time_seconds: 110,
      clock_minute: 38,
      phase: "open_play",
      stage: "decision",
      active_event_id: "ev-goal-1",
      celebration_team_id: "home",
      home_score: 1,
      away_score: 0,
      home_attacks_right: true,
      possession_side: "home",
      camera_preset: "goal_celebration",
      ball: { position: { x: 99.4, y: 54.0 }, height: 0.14, owner_player_id: null, state: "in_net" },
      players: [
        {
          player_id: "h1",
          team_id: "home",
          side: "home",
          shirt_number: 1,
          label: "Home GK",
          role: "GK",
          line: "goalkeeper",
          state: "idle",
          animation_state: "idle",
          active: true,
          highlighted: false,
          has_possession: false,
          position: { x: 7, y: 50 },
          anchor_position: { x: 7, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 92,
          facing: { x: 1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
        {
          player_id: "h9",
          team_id: "home",
          side: "home",
          shirt_number: 9,
          label: "Home Striker",
          role: "FW",
          line: "attack",
          state: "attacking",
          animation_state: "celebrate",
          active: true,
          highlighted: true,
          has_possession: false,
          position: { x: 93, y: 16 },
          anchor_position: { x: 82, y: 50 },
          speed_ratio: 0.8,
          blend_factor: 0.7,
          stamina_pct: 84,
          facing: { x: 1, y: -0.5 },
          velocity: { x: 3, y: -3 },
        },
        {
          player_id: "a1",
          team_id: "away",
          side: "away",
          shirt_number: 1,
          label: "Away GK",
          role: "GK",
          line: "goalkeeper",
          state: "defending",
          animation_state: "idle",
          active: true,
          highlighted: false,
          has_possession: false,
          position: { x: 96, y: 50 },
          anchor_position: { x: 96, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 91,
          facing: { x: -1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
      ],
    },
    {
      frame_id: "f-goal-reset",
      time_seconds: 113,
      clock_minute: 38.2,
      phase: "kickoff",
      stage: "reset",
      active_event_id: "ev-goal-1",
      home_score: 1,
      away_score: 0,
      home_attacks_right: true,
      possession_side: "away",
      camera_preset: "broadcast",
      ball: { position: { x: 50, y: 50 }, height: 0.05, owner_player_id: "a9", state: "kickoff_ready" },
      players: [
        {
          player_id: "h1",
          team_id: "home",
          side: "home",
          shirt_number: 1,
          label: "Home GK",
          role: "GK",
          line: "goalkeeper",
          state: "idle",
          animation_state: "idle",
          active: true,
          highlighted: false,
          has_possession: false,
          position: { x: 7, y: 50 },
          anchor_position: { x: 7, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 92,
          facing: { x: 1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
        {
          player_id: "h9",
          team_id: "home",
          side: "home",
          shirt_number: 9,
          label: "Home Striker",
          role: "FW",
          line: "attack",
          state: "idle",
          animation_state: "idle",
          active: true,
          highlighted: false,
          has_possession: false,
          position: { x: 40, y: 50 },
          anchor_position: { x: 40, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 84,
          facing: { x: 1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
        {
          player_id: "a1",
          team_id: "away",
          side: "away",
          shirt_number: 1,
          label: "Away GK",
          role: "GK",
          line: "goalkeeper",
          state: "idle",
          animation_state: "idle",
          active: true,
          highlighted: false,
          has_possession: false,
          position: { x: 93, y: 50 },
          anchor_position: { x: 93, y: 50 },
          speed_ratio: 0,
          blend_factor: 0,
          stamina_pct: 91,
          facing: { x: -1, y: 0 },
          velocity: { x: 0, y: 0 },
        },
      ],
    },
  ];

  const events: SpectatorSafeEventView[] = [
    {
      event_id: "ev-save-low-left",
      sequence: 1,
      event_type: "save",
      minute: 18,
      clock_label: "18'",
      time_seconds: 40,
      team_id: "away",
      team_name: "Away XI",
      primary_player_id: "a1",
      primary_player_name: "Away GK",
      secondary_player_id: "h9",
      secondary_player_name: "Home Striker",
      home_score: 0,
      away_score: 0,
      banner_text: "Low diving save to the left!",
      commentary: "Away GK plunges low to his left to turn away the low-driven strike.",
      emphasis_level: 3,
      highlighted_player_ids: ["a1", "h9"],
      flags: ["gk_action:gk_dive_low_left", "gk_dive_side:left", "gk_dive_height:low", "gk_ball_state:parried_wide"],
    },
    {
      event_id: "ev-goal-1",
      sequence: 2,
      event_type: "goal",
      minute: 38,
      clock_label: "38'",
      time_seconds: 110,
      team_id: "home",
      team_name: "Home XI",
      primary_player_id: "h9",
      primary_player_name: "Home Striker",
      home_score: 1,
      away_score: 0,
      banner_text: "GOAL! Home Striker finishes into the bottom corner!",
      commentary: "Clinical finish into the bottom corner.",
      emphasis_level: 3,
      highlighted_player_ids: ["h9"],
      flags: ["finish_type:placed_corner", "kickoff_restart:away"],
    },
  ];

  return {
    match_id: "parity-fixture-1",
    canonical_match_id: "parity-fixture-1",
    source: "canonical",
    match_label: "Home XI vs Away XI",
    home_team: {
      team_id: "home",
      team_name: "Home XI",
      short_name: "HOM",
      formation: "4-3-3",
      primary_color: "#C8102E",
      secondary_color: "#FFFFFF",
      accent_color: "#D4A84A",
      goalkeeper_color: "#FACC15",
    },
    away_team: {
      team_id: "away",
      team_name: "Away XI",
      short_name: "AWY",
      formation: "4-2-3-1",
      primary_color: "#1E3A8A",
      secondary_color: "#E2E8F0",
      accent_color: "#38BDF8",
      goalkeeper_color: "#22C55E",
    },
    frames,
    events,
    duration_seconds: 300,
    is_owner_or_manager: false,
  };
}

describe("Scenarios D, E, G, K — Directional GK Clips, Goal Restart & 2D/3D Parity", () => {
  test("Scenario D: authoritative low-left and low-right saves resolve to distinct directional low dive Mixamo clips", () => {
    const match = buildDeterministicMatchFixture();
    const interpolator = new SpatialInterpolator(match.frames);
    const fsm = new FootballAnimationStateMachine(match.events);

    const state = interpolator.interpolate(40)!;
    const keeper = state.players.find((p) => p.player_id === "a1")!;

    const lowLeft = fsm.resolvePlayerState({
      player: keeper,
      allPlayers: state.players,
      ball: state.ball,
      matchState: state,
      activeEvent: match.events[0],
    });
    expect(lowLeft).toBe("gk_dive_low_left");
    expect(MIXAMO_CLIP_BY_STATE[lowLeft]).toBe("Goalkeeper_Left_Diving_Save");

    const lowRightEvent: SpectatorSafeEventView = {
      ...match.events[0],
      flags: ["gk_action:gk_dive_low_right", "gk_dive_side:right", "gk_dive_height:low"],
    };
    const lowRight = fsm.resolvePlayerState({
      player: keeper,
      allPlayers: state.players,
      ball: state.ball,
      matchState: state,
      activeEvent: lowRightEvent,
    });
    expect(lowRight).toBe("gk_dive_low_right");
    expect(MIXAMO_CLIP_BY_STATE[lowRight]).toBe("Goalkeeper_Right_Diving_Save");

    const smotherEvent: SpectatorSafeEventView = {
      ...match.events[0],
      flags: ["gk_action:gk_smother", "gk_dive_side:center", "gk_dive_height:low", "gk_ball_state:gk_caught_secured"],
    };
    const smother = fsm.resolvePlayerState({
      player: keeper,
      allPlayers: state.players,
      ball: state.ball,
      matchState: state,
      activeEvent: smotherEvent,
    });
    expect(smother).toBe("gk_smother");
    expect(MIXAMO_CLIP_BY_STATE[smother]).toBe("Goalkeeper_Scooping_The_Ball_From_A_Roll");

    // High diving saves map to distinct left/right top-corner Mixamo catch clips
    const highLeft = fsm.resolvePlayerState({
      player: keeper,
      allPlayers: state.players,
      ball: { ...state.ball, height: 1.9 },
      matchState: state,
      activeEvent: { ...match.events[0], flags: ["gk_action:gk_dive_high_left", "gk_dive_side:left", "gk_dive_height:high"] },
    });
    const highRight = fsm.resolvePlayerState({
      player: keeper,
      allPlayers: state.players,
      ball: { ...state.ball, height: 1.9 },
      matchState: state,
      activeEvent: { ...match.events[0], flags: ["gk_action:gk_dive_high_right", "gk_dive_side:right", "gk_dive_height:high"] },
    });
    expect(highLeft).toBe("gk_dive_high_left");
    expect(highRight).toBe("gk_dive_high_right");
    expect(MIXAMO_CLIP_BY_STATE[highLeft]).toBe("Mixamo_GK_High_Dive_Catch_Left");
    expect(MIXAMO_CLIP_BY_STATE[highRight]).toBe("Mixamo_GK_High_Dive_Catch_Right");

    // GK dive-and-miss on high goal shot + short roll-out & overhand throw distribution
    const diveMiss = fsm.resolvePlayerState({
      player: { ...keeper, animation_state: "idle" },
      allPlayers: state.players,
      ball: { ...state.ball, height: 1.65 },
      matchState: { ...state, stage: "event" },
      activeEvent: { ...match.events[1], event_type: "goal", flags: [] },
    });
    expect(diveMiss).toBe("gk_dive_miss");
    expect(MIXAMO_CLIP_BY_STATE[diveMiss]).toBe("Goalkeeper_Jump_And_Miss");

    const rollOut = fsm.resolvePlayerState({
      player: { ...keeper, animation_state: "pass", has_possession: true },
      allPlayers: state.players,
      ball: { ...state.ball, height: 0.2 },
      matchState: state,
      activeEvent: { ...match.events[0], event_type: "pass", primary_player_id: "a1", flags: ["gk_action:gk_distribute_short"] },
    });
    expect(rollOut).toBe("gk_roll_out");
    expect(MIXAMO_CLIP_BY_STATE[rollOut]).toBe("Goalkeeper_Rolling_Pass");

    const throwOut = fsm.resolvePlayerState({
      player: { ...keeper, animation_state: "pass", has_possession: true },
      allPlayers: state.players,
      ball: { ...state.ball, height: 0.9 },
      matchState: state,
      activeEvent: { ...match.events[0], event_type: "pass", primary_player_id: "a1", flags: ["gk_action:gk_distribute_throw"] },
    });
    expect(throwOut).toBe("gk_throw_out");
    expect(MIXAMO_CLIP_BY_STATE[throwOut]).toBe("Goalie_Overhand_Throw");

    // Outfield newly wired clips: sideline throw-in, header shot, running foul fall, tumble roll, offensive idle, stance transition
    const striker = state.players.find((p) => p.player_id === "h9")!;
    expect(
      fsm.resolvePlayerState({
        player: { ...striker, animation_state: "set_piece", position3D: [15, 0, 32] },
        allPlayers: state.players,
        ball: state.ball,
        matchState: state,
        activeEvent: { ...match.events[0], event_type: "set_piece", primary_player_id: "h9", flags: ["throw_in"] },
      })
    ).toBe("throw_in");
    expect(
      fsm.resolvePlayerState({
        player: { ...striker, animation_state: "shoot" },
        allPlayers: state.players,
        ball: { ...state.ball, height: 1.0 },
        matchState: state,
        activeEvent: { ...match.events[0], event_type: "shot", primary_player_id: "h9", flags: ["finish_type:header"] },
      })
    ).toBe("header_shot");
    expect(
      fsm.resolvePlayerState({
        player: { ...striker, animation_state: "run", speed_ratio: 0.6 },
        allPlayers: state.players,
        ball: state.ball,
        matchState: state,
        activeEvent: { ...match.events[0], event_type: "foul", primary_player_id: "a1", secondary_player_id: "h9", flags: [] },
      })
    ).toBe("foul_running_fall");
    expect(
      fsm.resolvePlayerState({
        player: { ...striker, animation_state: "sprint", speed_ratio: 0.85 },
        allPlayers: state.players,
        ball: state.ball,
        matchState: state,
        activeEvent: { ...match.events[0], event_type: "foul", primary_player_id: "a1", secondary_player_id: "h9", flags: [] },
      })
    ).toBe("tumble_roll");
    expect(
      fsm.resolvePlayerState({
        player: { ...striker, animation_state: "idle", speed_ratio: 0.01, has_possession: false, position3D: [25, 0, 0] },
        allPlayers: state.players,
        ball: { ...state.ball, position3D: [-20, 0.1, 0] },
        matchState: { ...state, possession_side: "home", home_attacks_right: true },
        activeEvent: null,
      })
    ).toBe("offensive_idle");
    expect(
      fsm.resolvePlayerState({
        player: { ...striker, animation_state: "idle", speed_ratio: 0.04, angular_velocity_rad: 1.7, has_possession: false },
        allPlayers: state.players,
        ball: { ...state.ball, position3D: [-20, 0.1, 0] },
        matchState: state,
        activeEvent: null,
      })
    ).toBe("stance_transition");

    // Dead-ball goal-kick placement cinematics (short & long) + CameraDirector + Set-Piece staging
    expect(
      fsm.resolvePlayerState({
        player: { ...keeper, animation_state: "set_piece" },
        allPlayers: state.players,
        ball: state.ball,
        matchState: { ...state, stage: "pre", possession_side: "away" },
        activeEvent: { ...match.events[0], event_type: "goal_kick", primary_player_id: "a1", flags: ["short_goal_kick"] },
      })
    ).toBe("gk_place_ball_short");
    expect(
      fsm.resolvePlayerState({
        player: { ...keeper, animation_state: "set_piece" },
        allPlayers: state.players,
        ball: state.ball,
        matchState: { ...state, stage: "pre", possession_side: "away" },
        activeEvent: { ...match.events[0], event_type: "goal_kick", primary_player_id: "a1", flags: [] },
      })
    ).toBe("gk_place_ball_long");

    // Goalkeeper defensive-wall gestures, offensive counter directing, close-range left body block, cross claims
    expect(
      fsm.resolvePlayerState({
        player: { ...keeper, animation_state: "idle" },
        allPlayers: state.players,
        ball: state.ball,
        matchState: { ...state, stage: "pre", possession_side: "home" },
        activeEvent: { ...match.events[0], event_type: "free_kick", primary_player_id: "h9", flags: ["wall_setup"] },
      })
    ).toBe("gk_direct_defense");
    expect(
      fsm.resolvePlayerState({
        player: { ...keeper, animation_state: "idle", has_possession: true },
        allPlayers: state.players,
        ball: { ...state.ball, owner_player_id: "a1", state: "controlled" },
        matchState: { ...state, transition_state: "away_counter" },
        activeEvent: null,
      })
    ).toBe("gk_direct_offense");
    expect(
      fsm.resolvePlayerState({
        player: { ...keeper, animation_state: "save" },
        allPlayers: state.players,
        ball: state.ball,
        matchState: state,
        activeEvent: { ...match.events[0], flags: ["gk_action:gk_parry_left", "gk_dive_side:left", "close_range"] },
      })
    ).toBe("gk_body_block_left_alt");
    expect(
      fsm.resolvePlayerState({
        player: { ...keeper, animation_state: "save", speed_ratio: 0.1 },
        allPlayers: state.players,
        ball: { ...state.ball, height: 2.0 },
        matchState: state,
        activeEvent: { ...match.events[0], flags: ["gk_action:gk_claim_cross"] },
      })
    ).toBe("gk_claim_cross");
    expect(
      fsm.resolvePlayerState({
        player: { ...keeper, animation_state: "save", speed_ratio: 0.5 },
        allPlayers: state.players,
        ball: { ...state.ball, height: 2.0 },
        matchState: state,
        activeEvent: { ...match.events[0], flags: ["gk_action:gk_claim_cross"] },
      })
    ).toBe("gk_claim_cross_run");

    // Standing fall over slide tackle + exhausted slump + pre-match warmup freestyle juggling
    expect(
      fsm.resolvePlayerState({
        player: { ...striker, animation_state: "idle", speed_ratio: 0.08 },
        allPlayers: state.players,
        ball: state.ball,
        matchState: state,
        activeEvent: { ...match.events[0], event_type: "foul", primary_player_id: "a1", secondary_player_id: "h9", flags: ["slide_tackle"] },
      })
    ).toBe("foul_standing_fall");
    expect(
      fsm.resolvePlayerState({
        player: { ...striker, animation_state: "idle", stamina_pct: 18 },
        allPlayers: state.players,
        ball: state.ball,
        matchState: { ...state, stage: "post" },
        activeEvent: { ...match.events[0], event_type: "penalty_missed", primary_player_id: "h9", flags: [] },
      })
    ).toBe("exhausted_slump");
    const warmupObserved = new Set<string>();
    for (let t = 0; t < 40; t += 2.8) {
      warmupObserved.add(
        fsm.resolvePlayerState({
          player: striker,
          allPlayers: state.players,
          ball: state.ball,
          matchState: { ...state, phase: "warmup", time_seconds: t },
          activeEvent: null,
        })
      );
    }
    for (const st of FREESTYLE_JUGGLING_STATES) {
      expect(warmupObserved.has(st)).toBe(true);
    }

    // CameraDirector & SetPiece/Ceremony integration for goal-kick placement, defensive wall & pre-match warmup
    const director = new CameraDirector();
    const gkCut = director.evaluateShotGrammar("broadcast", [47, 0.1, 4], [0, 0, 0], {
      eventType: "goal_kick",
      goalkeeperAction: "gk_place_ball_long",
    });
    expect(gkCut.preset).toBe("goal_kick_placement");
    const wallCut = director.evaluateShotGrammar("broadcast", [32, 0.1, 8], [0, 0, 0], {
      eventType: "free_kick",
      goalkeeperAction: "gk_direct_defense",
    });
    expect(wallCut.preset).toBe("defensive_wall");

    const scene = new THREE.Scene();
    const setPieces = new GoalNetPhysicsAndSetPieces(scene);
    setPieces.triggerMatchEvent("goal_kick", "away", [47, 0.1, 4]);
    expect(setPieces.getSummary().activeSetPiece).toBe("goal_kick");
    setPieces.dispose();

    const ceremony = new StadiumCeremonySystem(scene);
    ceremony.triggerMatchEvent("pre_match_warmup");
    expect(ceremony.getSummary().warmupActive).toBe(true);
    ceremony.dispose();
  });

  test("Scenario G & K: 3D and 2D agree identically on goal celebration, centre-circle kick-off reset, and highlight stage", () => {
    const match = buildDeterministicMatchFixture();
    const interpolator = new SpatialInterpolator(match.frames);
    const fsm = new FootballAnimationStateMachine(match.events);

    // 1. At goal celebration (t = 110s): BOTH 3D and 2D report 1-0, minute 38, celebration animation
    const state3dCeleb = interpolator.interpolate(110)!;
    const striker3d = state3dCeleb.players.find((p) => p.player_id === "h9")!;
    const anim3dCeleb = fsm.resolvePlayerState({
      player: striker3d,
      allPlayers: state3dCeleb.players,
      ball: state3dCeleb.ball,
      matchState: state3dCeleb,
      activeEvent: match.events[1],
    });
    expect(state3dCeleb.home_score).toBe(1);
    expect(state3dCeleb.away_score).toBe(0);
    expect(anim3dCeleb).toBe("goal_celebration");

    const anim2dCeleb = animationFor(
      { playerId: "h9", side: "home", x: 0.93, y: 0.16, animationState: "celebrate", highlighted: true },
      "goal",
      { stage: "decision", possessionSide: "home", primaryPlayerId: "h9", ball: { x: 0.994, y: 0.54 } },
    );
    expect(anim2dCeleb).toBe("celebrate");

    // 2. At centre-circle kick-off reset (t = 113s): BOTH 3D and 2D snap to stationary kick-off, conceding team (away) owns kick-off
    const state3dReset = interpolator.interpolate(113)!;
    const striker3dReset = state3dReset.players.find((p) => p.player_id === "h9")!;
    const anim3dReset = fsm.resolvePlayerState({
      player: striker3dReset,
      allPlayers: state3dReset.players,
      ball: state3dReset.ball,
      matchState: state3dReset,
      activeEvent: match.events[1],
      previousState: "goal_celebration",
      timeInCurrentStateSec: 0.2, // Even mid-hold, reset must cleanly override celebration!
    });
    expect(state3dReset.possession_side).toBe("away");
    expect(state3dReset.ball.position3D[0]).toBeCloseTo(0, 1); // Centre spot x=50 -> 0m
    expect(state3dReset.ball.position3D[2]).toBeCloseTo(0, 1); // Centre spot y=50 -> 0m
    expect(anim3dReset).toBe("idle");

    const anim2dReset = animationFor(
      { playerId: "h9", side: "home", x: 0.4, y: 0.5, animationState: "idle" },
      "goal",
      { stage: "reset", possessionSide: "away", primaryPlayerId: "h9", ball: { x: 0.5, y: 0.5 } },
    );
    expect(anim2dReset).toBe("idle");

    // 3. Verify 2D seekTime & 3D SpatialInterpolator produce identical scores & clock across shared timeline
    const frames2d = match.frames.map((f) => ({
      timeSeconds: f.time_seconds,
      clockMinute: f.clock_minute,
      homeScore: f.home_score,
      awayScore: f.away_score,
      possessionSide: f.possession_side,
      players: [],
      ball: { x: f.ball.position.x / 100, y: f.ball.position.y / 100 },
    }));
    const sample2d = seekTime(frames2d, 113);
    expect(sample2d.left?.homeScore).toBe(state3dReset.home_score);
    expect(sample2d.left?.awayScore).toBe(state3dReset.away_score);
    expect(sample2d.left?.possessionSide).toBe(state3dReset.possession_side);

    // 4. Shared Highlight Director produces identical showPitch & activeHighlight regardless of 2D/3D mode
    const windows = buildHighlightWindows(match.events as any[], 300, "key", "home", "away");
    expect(windows).toHaveLength(2);
    const atHighlight = resolvePresentationStage({
      highlightLevel: "key",
      currentTimeSec: 40,
      durationSeconds: 300,
      currentMinute: 18,
      windows,
      isFullTime: false,
      isHalftimePause: false,
    });
    expect(atHighlight.stage).toBe("highlight_playing");
    expect(atHighlight.showPitch).toBe(true);

    const betweenHighlights = resolvePresentationStage({
      highlightLevel: "key",
      currentTimeSec: 75,
      durationSeconds: 300,
      currentMinute: 27,
      windows,
      isFullTime: false,
      isHalftimePause: false,
    });
    expect(betweenHighlights.stage).toBe("match_centre");
    expect(betweenHighlights.showPitch).toBe(false);
    expect(betweenHighlights.recommendedClockMultiplier).toBeGreaterThan(1);
  });
});
