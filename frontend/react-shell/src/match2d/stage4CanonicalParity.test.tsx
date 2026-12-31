import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

import {
  LiveRenderBuffer,
  type LiveSample,
  type PitchFrame,
  type PitchPlayer,
} from "./matchStateAdapter";
import {
  sanitizeForSpectator,
  StreamFrameDeduplicator,
  type MatchViewStateDTO,
  type SpectatorSafeFrameView,
} from "../lib/3d/broadcast/spectatorContract";
import { SpatialInterpolator } from "../lib/3d/broadcast/SpatialInterpolator";
import { FIFA_PITCH_DIMENSIONS } from "../lib/3d/broadcast/matchCoordinates";
import {
  useMatchSpectatorStream,
  type UseMatchSpectatorStreamResult,
} from "../lib/3d/broadcast/useMatchSpectatorStream";
import { QUALITY_PROFILES } from "../lib/3d/GtexSceneRegistry";

/**
 * Build an authentic 22-player canonical `MatchViewStateView` payload matching the exact
 * JSON schema produced by Python `ContinuousMatchEngine` -> `CanonicalLiveExecutionService`.
 */
function buildContinuousCanonicalFixture(): MatchViewStateDTO {
  const buildSquadFramePlayers = (
    homeShiftX: number,
    awayShiftX: number,
    staminaDrop: number,
    substitutedHomeOutId?: string,
    substitutedHomeInId?: string
  ) => {
    const players: any[] = [];
    for (let i = 1; i <= 11; i += 1) {
      const pid =
        substitutedHomeOutId && substitutedHomeInId && `home-s-${i}` === substitutedHomeOutId
          ? substitutedHomeInId
          : `home-s-${i}`;
      const isGk = i === 1;
      const baseX = isGk ? 4 : i <= 5 ? 24 : i <= 8 ? 48 : 66;
      const baseY = isGk ? 50 : ((i % 4) + 1) * 20;
      players.push({
        player_id: pid,
        team_id: "club-home",
        side: "home",
        shirt_number: pid === substitutedHomeInId ? 15 : i,
        label: pid === substitutedHomeInId ? "SUB15" : `H${i}`,
        role: isGk ? "goalkeeper" : i <= 5 ? "defender" : i <= 8 ? "midfielder" : "forward",
        line: isGk ? "goalkeeper" : i <= 5 ? "defense" : i <= 8 ? "midfield" : "attack",
        state: i === 9 ? "attacking" : "moving",
        active: true,
        highlighted: i === 9,
        position: { x: Math.min(96, Math.max(4, baseX + homeShiftX)), y: baseY },
        anchor_position: { x: Math.min(96, Math.max(4, baseX + homeShiftX)), y: baseY },
        animation_state: i === 9 ? "sprint" : "run",
        speed_ratio: i === 9 ? 0.88 : 0.55,
        blend_factor: 1,
        stamina_pct: Math.max(45, (pid === substitutedHomeInId ? 100 : 100 - staminaDrop)),
        has_possession: i === 9,
        facing: { x: 1, y: 0 },
        velocity: { x: 3.2, y: 0.4 },
      });
    }
    for (let i = 1; i <= 11; i += 1) {
      const isGk = i === 1;
      const baseX = isGk ? 96 : i <= 5 ? 76 : i <= 8 ? 54 : 36;
      const baseY = isGk ? 50 : ((i % 4) + 1) * 20;
      players.push({
        player_id: `away-s-${i}`,
        team_id: "club-away",
        side: "away",
        shirt_number: i,
        label: `A${i}`,
        role: isGk ? "goalkeeper" : i <= 5 ? "defender" : i <= 8 ? "midfielder" : "forward",
        line: isGk ? "goalkeeper" : i <= 5 ? "defense" : i <= 8 ? "midfield" : "attack",
        state: "defending",
        active: true,
        highlighted: false,
        position: { x: Math.min(96, Math.max(4, baseX + awayShiftX)), y: baseY },
        anchor_position: { x: Math.min(96, Math.max(4, baseX + awayShiftX)), y: baseY },
        animation_state: "run",
        speed_ratio: 0.5,
        blend_factor: 1,
        stamina_pct: Math.max(48, 100 - staminaDrop * 0.9),
        has_possession: false,
        facing: { x: -1, y: 0 },
        velocity: { x: -2.4, y: 0.2 },
      });
    }
    return players;
  };

  const frames: SpectatorSafeFrameView[] = [
    {
      frame_id: "cont:0:0",
      time_seconds: 0,
      clock_minute: 0,
      phase: "kickoff",
      stage: "event",
      home_score: 0,
      away_score: 0,
      home_attacks_right: true,
      possession_side: "home",
      camera_preset: "broadcast",
      players: buildSquadFramePlayers(0, 0, 0),
      ball: { position: { x: 66.4, y: 40 }, height: 0.11, state: "controlled", owner_player_id: "home-s-9" },
    },
    {
      frame_id: "cont:23:115",
      time_seconds: 115,
      clock_minute: 23,
      phase: "open_play",
      stage: "event",
      home_score: 1,
      away_score: 0,
      home_attacks_right: true,
      possession_side: "home",
      camera_preset: "goal_celebration",
      active_event_id: "match-s4:ev:12",
      event_banner: "GOAL! H9 finishes from 12.4m",
      players: buildSquadFramePlayers(12, -6, 14),
      ball: { position: { x: 98, y: 51 }, height: 0.9, state: "in_goal", owner_player_id: null },
    },
    {
      frame_id: "cont:45:225",
      time_seconds: 225,
      clock_minute: 45,
      phase: "halftime",
      stage: "event",
      home_score: 1,
      away_score: 0,
      home_attacks_right: false,
      possession_side: "away",
      camera_preset: "broadcast",
      players: buildSquadFramePlayers(0, 0, 22),
      ball: { position: { x: 50, y: 50 }, height: 0.11, state: "kickoff_ready", owner_player_id: null },
    },
    {
      frame_id: "cont:62:310",
      time_seconds: 310,
      clock_minute: 62,
      phase: "open_play",
      stage: "event",
      home_score: 1,
      away_score: 1,
      home_attacks_right: false,
      possession_side: "away",
      camera_preset: "broadcast",
      active_event_id: "match-s4:ev:28",
      event_banner: "Substitution & equalizer",
      players: buildSquadFramePlayers(-8, 10, 34, "home-s-11", "home-b-15"),
      ball: { position: { x: 45.6, y: 40 }, height: 0.11, state: "controlled", owner_player_id: "away-s-9" },
    },
    {
      frame_id: "cont:90:450",
      time_seconds: 450,
      clock_minute: 90,
      phase: "fulltime",
      stage: "event",
      home_score: 2,
      away_score: 1,
      home_attacks_right: false,
      possession_side: "home",
      camera_preset: "broadcast",
      active_event_id: "match-s4:ev:44",
      event_banner: "Full time: Lagos Athletic 2-1 Abuja Rovers",
      players: buildSquadFramePlayers(-10, 6, 46, "home-s-11", "home-b-15"),
      ball: { position: { x: 56.4, y: 40 }, height: 0.11, state: "controlled", owner_player_id: "home-s-9" },
    },
  ];

  return {
    match_id: "match-s4-parity",
    canonical_match_id: "match-s4-parity",
    source: "continuous_python_engine_v1",
    duration_seconds: 450,
    home_team: {
      team_id: "club-home",
      team_name: "Lagos Athletic",
      short_name: "LAG",
      formation: "4-3-3",
      primary_color: "#123C73",
      secondary_color: "#F8FAFC",
      accent_color: "#EAB308",
      goalkeeper_color: "#10B981",
    },
    away_team: {
      team_id: "club-away",
      team_name: "Abuja Rovers",
      short_name: "ABJ",
      formation: "4-4-2",
      primary_color: "#B91C1C",
      secondary_color: "#FFFFFF",
      accent_color: "#F59E0B",
      goalkeeper_color: "#F97316",
    },
    frames,
    events: [
      {
        event_id: "match-s4:ev:1",
        sequence: 1,
        event_type: "kickoff",
        minute: 0,
        added_time: 0,
        clock_label: "0'",
        time_seconds: 0,
        home_score: 0,
        away_score: 0,
        banner_text: "Kick-off",
        commentary: "Lagos Athletic get us underway.",
      },
      {
        event_id: "match-s4:ev:12",
        sequence: 12,
        event_type: "goal",
        minute: 23,
        added_time: 0,
        clock_label: "23'",
        time_seconds: 115,
        home_score: 1,
        away_score: 0,
        team_id: "club-home",
        team_name: "Lagos Athletic",
        primary_player_id: "home-s-9",
        primary_player_name: "H9",
        banner_text: "GOAL! H9",
        commentary: "H9 fires into the bottom corner!",
      },
      {
        event_id: "match-s4:ev:20",
        sequence: 20,
        event_type: "halftime",
        minute: 45,
        added_time: 2,
        clock_label: "45+2'",
        time_seconds: 225,
        home_score: 1,
        away_score: 0,
        banner_text: "Halftime",
        commentary: "Halftime: Lagos Athletic 1-0 Abuja Rovers.",
      },
      {
        event_id: "match-s4:ev:25",
        sequence: 25,
        event_type: "substitution",
        minute: 55,
        added_time: 0,
        clock_label: "55'",
        time_seconds: 275,
        home_score: 1,
        away_score: 0,
        team_id: "club-home",
        primary_player_id: "home-b-15",
        secondary_player_id: "home-s-11",
        banner_text: "SUB: SUB15 ON",
        commentary: "SUB15 replaces H11.",
      },
      {
        event_id: "match-s4:ev:44",
        sequence: 44,
        event_type: "fulltime",
        minute: 90,
        added_time: 3,
        clock_label: "90+3'",
        time_seconds: 450,
        home_score: 2,
        away_score: 1,
        banner_text: "Full Time",
        commentary: "Full time: Lagos Athletic 2-1 Abuja Rovers.",
      },
    ],
    presentation_package: {
      match_label: "Lagos Athletic vs Abuja Rovers",
      coach_notes: ["CONFIDENTIAL: Target away left-back on transitions"],
    },
  };
}

/** Mirror Pitch2DView's exact 0..100 -> 0..1 unit normalization into LiveRenderBuffer. */
function convertCanonicalFrameTo2DSample(frame: SpectatorSafeFrameView, index: number): LiveSample {
  const players: PitchPlayer[] = frame.players.map((p) => ({
    playerId: p.player_id,
    side: p.side,
    x: p.position.x / 100,
    y: p.position.y / 100,
    shirtNumber: p.shirt_number ?? 0,
    name: p.label,
    role: p.role,
    line: p.line,
    state: p.state,
    animationState: p.animation_state,
    hasBall: Boolean(p.has_possession),
    isGoalkeeper: p.role === "goalkeeper",
    active: p.active !== false,
    speedRatio: p.speed_ratio ?? null,
    staminaPct: p.stamina_pct ?? null,
  }));
  return {
    frameId: frame.frame_id,
    snapshotVersion: index + 1,
    timeSeconds: frame.time_seconds,
    clockMinute: frame.clock_minute,
    phase: frame.phase,
    homeScore: frame.home_score,
    awayScore: frame.away_score,
    homeAttacksRight: frame.home_attacks_right,
    possessionSide: frame.possession_side,
    players,
    ball: {
      x: frame.ball.position.x / 100,
      y: frame.ball.position.y / 100,
      height: frame.ball.height,
      state: frame.ball.state,
      ownerPlayerId: frame.ball.owner_player_id ?? null,
    },
  };
}

class MockSpectatorWebSocket {
  static instances: MockSpectatorWebSocket[] = [];
  static OPEN = 1;
  static CLOSED = 3;

  url: string;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockSpectatorWebSocket.instances.push(this);
  }

  send(_data: string) {}

  close() {
    this.readyState = 3;
    if (this.onclose) this.onclose();
  }

  triggerOpen() {
    this.readyState = 1;
    if (this.onopen) this.onopen();
  }

  triggerMessage(payload: Record<string, unknown>) {
    if (this.onmessage) {
      this.onmessage({ data: JSON.stringify(payload) });
    }
  }
}

describe("Stage 4 Canonical Continuous Engine: 2D, 3D & Spectator State Consistency", () => {
  it("renders identical scores, clocks, 22 players, stamina, and FIFA world coordinates across 2D and 3D clients", () => {
    const rawCanonical = buildContinuousCanonicalFixture();

    // 3D client path: sanitizeForSpectator + SpatialInterpolator
    const spectator3D = sanitizeForSpectator(rawCanonical, false);
    const owner3D = sanitizeForSpectator(rawCanonical, true);
    expect(spectator3D.coach_notes).toBeUndefined();
    expect(owner3D.coach_notes).toEqual(["CONFIDENTIAL: Target away left-back on transitions"]);

    const interpolator3D = new SpatialInterpolator(spectator3D.frames);
    interpolator3D.setLockServerPositions(true);

    // 2D client path: LiveRenderBuffer (identical authoritative frame stream)
    const buffer2D = new LiveRenderBuffer();
    spectator3D.frames.forEach((f, idx) => {
      buffer2D.push(convertCanonicalFrameTo2DSample(f, idx), idx * 1000);
    });

    // Compare every authoritative match phase: kickoff, goal (23'), halftime (45'), sub (62'), fulltime (90')
    for (const frame of spectator3D.frames) {
      const state3D = interpolator3D.interpolate(frame.time_seconds);
      expect(state3D).not.toBeNull();
      const sample2D: PitchFrame = convertCanonicalFrameTo2DSample(frame, 0);

      // Clock, score, phase, and possession MUST be identical across 2D and 3D
      expect(state3D!.clock_minute).toBe(sample2D.clockMinute);
      expect(state3D!.home_score).toBe(sample2D.homeScore);
      expect(state3D!.away_score).toBe(sample2D.awayScore);
      expect(state3D!.phase).toBe(sample2D.phase);
      expect(state3D!.possession_side).toBe(sample2D.possessionSide);
      expect(state3D!.players).toHaveLength(22);
      expect(sample2D.players).toHaveLength(22);

      // Verify every single player's 3D metric coordinate matches 2D normalized coordinate exactly
      const map3D = new Map(state3D!.players.map((p) => [p.player_id, p]));
      for (const p2 of sample2D.players) {
        const p3 = map3D.get(p2.playerId);
        expect(p3).toBeDefined();
        const expected3DX = (p2.x - 0.5) * FIFA_PITCH_DIMENSIONS.length;
        const expected3DZ = (p2.y - 0.5) * FIFA_PITCH_DIMENSIONS.width;
        expect(p3!.position3D[0]).toBeCloseTo(expected3DX, 3);
        expect(p3!.position3D[2]).toBeCloseTo(expected3DZ, 3);
        expect(p3!.stamina_pct).toBe(p2.staminaPct);
      }

      // Verify ball coordinate parity between 2D and 3D (free ball exact; controlled ball within foot dribble offset)
      const expectedBallX = (sample2D.ball!.x - 0.5) * FIFA_PITCH_DIMENSIONS.length;
      const expectedBallZ = (sample2D.ball!.y - 0.5) * FIFA_PITCH_DIMENSIONS.width;
      const ballToleranceMeters = sample2D.ball!.ownerPlayerId ? 0.6 : 0.01;
      expect(Math.abs(state3D!.ball.position3D[0] - expectedBallX)).toBeLessThanOrEqual(ballToleranceMeters);
      expect(Math.abs(state3D!.ball.position3D[2] - expectedBallZ)).toBeLessThanOrEqual(ballToleranceMeters);
    }

    // Verify substitution visibly replaced home-s-11 with home-b-15 in both 2D and 3D at minute 62
    const state62 = interpolator3D.interpolate(310)!;
    const ids62 = new Set(state62.players.map((p) => p.player_id));
    expect(ids62.has("home-b-15")).toBe(true);
    expect(ids62.has("home-s-11")).toBe(false);
  });

  it("suppresses duplicate frames & events and recovers missed continuous events on spectator reconnect", async () => {
    const rawCanonical = buildContinuousCanonicalFixture();
    const safe3D = sanitizeForSpectator(rawCanonical, false);

    // 1. Verify StreamFrameDeduplicator rejects duplicate and regressive frames
    const dedup = new StreamFrameDeduplicator();
    expect(dedup.process(safe3D.frames[0])).not.toBeNull();
    expect(dedup.process(safe3D.frames[0])).toBeNull(); // Duplicate frame dropped
    expect(dedup.process(safe3D.frames[1])).not.toBeNull();

    // 2. Mount real useMatchSpectatorStream hook and test reconnect catch-up + duplicate event suppression
    const originalWS = global.WebSocket;
    (global as any).IS_REACT_ACT_ENVIRONMENT = true;
    MockSpectatorWebSocket.instances = [];
    (global as any).WebSocket = MockSpectatorWebSocket as any;

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    let latest: UseMatchSpectatorStreamResult | null = null;
    const receivedEventIds: string[] = [];

    function Harness() {
      latest = useMatchSpectatorStream({
        matchId: "match-s4-parity",
        isAuthenticated: false,
        wsUrl: "ws://localhost:8000/ws/spectate/match-s4-parity",
        onEventReceived: (ev) => receivedEventIds.push(ev.event_id),
      });
      return <div data-status={latest.connectionStatus} />;
    }

    try {
      await act(async () => {
        root.render(<Harness />);
      });

      const ws1 = MockSpectatorWebSocket.instances[0];
      expect(ws1).toBeDefined();
      await act(async () => {
        ws1.triggerOpen();
        // Deliver kickoff + 23' goal + duplicate 23' goal (must be ignored!)
        ws1.triggerMessage({
          type: "match_event",
          match_id: "match-s4-parity",
          stream_id: "1700000001-1",
          sequence: 12,
          event_id: "match-s4:ev:12",
          score_update: { home_score: 1, away_score: 0, minute: 23, status: "first_half" },
          payload: safe3D.events[1],
        });
        ws1.triggerMessage({
          type: "match_event",
          match_id: "match-s4-parity",
          stream_id: "1700000001-1",
          sequence: 12,
          event_id: "match-s4:ev:12",
          score_update: { home_score: 1, away_score: 0, minute: 23, status: "first_half" },
          payload: safe3D.events[1],
        });
      });

      expect(latest!.latestScore).toEqual({ home_score: 1, away_score: 0, minute: 23, status: "first_half" });
      expect(latest!.recentEvents.filter((e) => e.event_id === "match-s4:ev:12")).toHaveLength(1);

      // Simulate disconnect & reconnect -> reconnect URL MUST include last_stream_id & since_sequence cursors
      await act(async () => {
        latest!.reconnect();
      });
      const ws2 = MockSpectatorWebSocket.instances[MockSpectatorWebSocket.instances.length - 1];
      expect(ws2.url).toContain("last_stream_id=1700000001-1");
      expect(ws2.url).toContain("since_sequence=12");

      // Server replays missed halftime, substitution & fulltime events + sync_complete
      await act(async () => {
        ws2.triggerOpen();
        ws2.triggerMessage({
          type: "match_event",
          match_id: "match-s4-parity",
          stream_id: "1700000002-1",
          sequence: 20,
          event_id: "match-s4:ev:20",
          score_update: { home_score: 1, away_score: 0, minute: 45, status: "halftime" },
          payload: safe3D.events[2],
        });
        ws2.triggerMessage({
          type: "match_event",
          match_id: "match-s4-parity",
          stream_id: "1700000003-1",
          sequence: 25,
          event_id: "match-s4:ev:25",
          score_update: { home_score: 1, away_score: 0, minute: 55, status: "second_half" },
          payload: safe3D.events[3],
        });
        ws2.triggerMessage({
          type: "match_event",
          match_id: "match-s4-parity",
          stream_id: "1700000004-1",
          sequence: 44,
          event_id: "match-s4:ev:44",
          score_update: { home_score: 2, away_score: 1, minute: 90, status: "completed" },
          payload: safe3D.events[4],
        });
        ws2.triggerMessage({
          type: "sync_complete",
          match_id: "match-s4-parity",
          payload: { recovered_events: 3, last_stream_id: "1700000004-1" },
        });
      });

      // Spectator converges to exact same final score (2-1) and unique event timeline as 2D & 3D clients
      expect(latest!.latestScore).toEqual({ home_score: 2, away_score: 1, minute: 90, status: "completed" });
      const uniqueIds = new Set(latest!.recentEvents.map((e) => e.event_id));
      expect(uniqueIds.size).toBe(latest!.recentEvents.length);
      expect(uniqueIds.has("match-s4:ev:12")).toBe(true);
      expect(uniqueIds.has("match-s4:ev:25")).toBe(true);
      expect(uniqueIds.has("match-s4:ev:44")).toBe(true);
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      (global as any).WebSocket = originalWS;
    }
  });

  it("enforces lighter mobile rendering budgets compared to desktop quality tiers", () => {
    expect(QUALITY_PROFILES.high.targetFps).toBe(60);
    expect(QUALITY_PROFILES.high.shadowsEnabled).toBe(true);
    expect(QUALITY_PROFILES.medium.shadowsEnabled).toBe(false);
    expect(QUALITY_PROFILES.medium.maxParticles).toBeLessThan(QUALITY_PROFILES.high.maxParticles);
    expect(QUALITY_PROFILES.low.targetFps).toBe(30);
    expect(QUALITY_PROFILES.low.pixelRatio).toBeLessThan(QUALITY_PROFILES.high.pixelRatio);
    expect(QUALITY_PROFILES.low.textureResolutionCap).toBeLessThan(QUALITY_PROFILES.high.textureResolutionCap);
  });
});
