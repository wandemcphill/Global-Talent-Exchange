import { SpatialInterpolator } from "../lib/3d/broadcast/SpatialInterpolator";
import { SpectatorSafeFrameView } from "../lib/3d/broadcast/spectatorContract";
import { LiveRenderBuffer, LiveSample } from "./matchStateAdapter";

function makeFrame(
  frameId: string,
  timeSeconds: number,
  x: number,
  tags: string[] = []
): SpectatorSafeFrameView {
  return {
    frame_id: frameId,
    time_seconds: timeSeconds,
    clock_minute: Math.floor(timeSeconds / 5),
    phase: "open_play",
    home_score: 1,
    away_score: 0,
    home_attacks_right: true,
    possession_side: "home",
    active_event_id: null,
    event_banner: null,
    stage: "event",
    camera_preset: "broadcast",
    celebration_team_id: null,
    possession_phase: "transition",
    transition_state: "stable",
    compactness_home: 0.5,
    compactness_away: 0.5,
    frame_tags: tags,
    players: [
      {
        player_id: "p1",
        team_id: "h",
        side: "home",
        shirt_number: 9,
        label: "Nine",
        player_name: "Player Nine",
        role: "forward",
        line: "attack",
        state: "attacking",
        active: true,
        highlighted: true,
        position: { x, y: 50 },
        anchor_position: { x, y: 50 },
        animation_state: "run",
        speed_ratio: 0.6,
        blend_factor: 0.6,
        stamina_pct: 80,
        has_possession: true,
        facing: { x: 1, y: 0 },
        velocity: { x: 2, y: 0 },
      },
    ],
    ball: {
      position: { x, y: 50 },
      height: 0.11,
      owner_player_id: "p1",
      state: "controlled",
      spin: { x: 0, y: 0, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
    },
  } as unknown as SpectatorSafeFrameView;
}

describe("Stage 4.1 engine transition presentation safety", () => {
  it("SpatialInterpolator hard-cuts players and ball across engine_transition instead of interpolating", () => {
    const fA = makeFrame("f-cont", 10.0, 20, ["continuous-v1"]);
    const fB = makeFrame("f-legacy", 12.0, 80, ["engine_transition", "legacy-event-v1"]);
    const interp = new SpatialInterpolator([fA, fB]);

    // At alpha = 0.25 (before midpoint): must stay exactly at fA, never mid-slide toward x=80
    const early = interp.interpolate(10.5);
    const earlyA = interp.interpolate(10.0);
    expect(early.players[0].position3D[0]).toBeCloseTo(earlyA.players[0].position3D[0], 4);
    expect(early.ball.position3D[0]).toBeCloseTo(earlyA.ball.position3D[0], 4);

    // At alpha = 0.75 (after midpoint): must snap cleanly to fB
    const late = interp.interpolate(11.5);
    const exactB = interp.interpolate(12.0);
    expect(late.players[0].position3D[0]).toBeCloseTo(exactB.players[0].position3D[0], 4);
    expect(late.ball.position3D[0]).toBeCloseTo(exactB.ball.position3D[0], 4);

    // Explicit reset() clears frame buffer completely
    interp.reset();
    expect(interp.getFrameCount()).toBe(0);
  });

  it("LiveRenderBuffer resets both ends via replace() when an engine_transition frame arrives", () => {
    const buffer = new LiveRenderBuffer();
    const s1 = {
      frameId: "f1",
      timeSeconds: 10,
      sequence: 1,
      players: [{ playerId: "p1", side: "home", x: 0.2, y: 0.5, shirtNumber: 9, name: "Nine" }],
      ball: { x: 0.2, y: 0.5, height: 0.1 },
    } as LiveSample;
    const s2 = {
      frameId: "f2",
      timeSeconds: 12,
      sequence: 2,
      frame_tags: ["engine_transition", "legacy-event-v1"],
      players: [{ playerId: "p1", side: "home", x: 0.8, y: 0.5, shirtNumber: 9, name: "Nine" }],
      ball: { x: 0.8, y: 0.5, height: 0.1 },
    } as LiveSample & { frame_tags: string[] };

    expect(buffer.push(s1, 1000)).toBe(true);
    expect(buffer.push(s2, 2000)).toBe(true);
    expect(buffer.engineTransitionHardCuts).toBe(1);
    // Duplicate transition frame with same frameId must not trigger a second transition
    expect(buffer.push(s2, 2100)).toBe(false);
    expect(buffer.engineTransitionHardCuts).toBe(1);
    // Both previous and next must be anchored at s2 (zero cross-engine interpolation!)
    expect(buffer.previous?.frameId).toBe("f2");
    expect(buffer.next?.frameId).toBe("f2");
    expect(buffer.sampleAt(11).frame?.players[0].x).toBeCloseTo(0.8, 4);
  });
});
