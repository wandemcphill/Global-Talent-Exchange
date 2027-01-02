import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MatchCentreHub } from "./MatchCentreHub";
import {
  buildHighlightWindows,
  buildMatchAnalysisNarrative,
  deriveLiveLineupRows,
  deriveLiveMatchCentreStats,
  resolvePresentationStage,
  type AuthoritativeMatchEventInput,
} from "./matchHighlightPresentation";

const SAMPLE_EVENTS: AuthoritativeMatchEventInput[] = [
  {
    event_id: "e1",
    event_type: "pass",
    minute: 5,
    time_seconds: 15,
    team_id: "home",
    side: "home",
    primary_player_id: "h8",
    primary_player_name: "K. Midfielder",
    commentary: "Routine sideways pass.",
  },
  {
    event_id: "e2",
    event_type: "goalkeeper_save",
    minute: 16,
    time_seconds: 52,
    team_id: "away",
    side: "away",
    primary_player_id: "a1",
    primary_player_name: "M. Keeper",
    secondary_player_id: "h9",
    secondary_player_name: "V. Striker",
    xg: 0.32,
    emphasis_level: 3,
    commentary: "Low diving save to the left from M. Keeper!",
  },
  {
    event_id: "e3",
    event_type: "yellow_card",
    minute: 24,
    time_seconds: 78,
    team_id: "away",
    side: "away",
    primary_player_id: "a4",
    primary_player_name: "D. Stopper",
    emphasis_level: 2,
    commentary: "Yellow card for D. Stopper after a late challenge.",
  },
  {
    event_id: "e4",
    event_type: "goal",
    minute: 34,
    time_seconds: 112,
    team_id: "home",
    side: "home",
    primary_player_id: "h9",
    primary_player_name: "V. Striker",
    secondary_player_id: "h8",
    secondary_player_name: "K. Midfielder",
    xg: 0.44,
    emphasis_level: 3,
    commentary: "GOAL! V. Striker places it cleanly into the bottom corner.",
  },
  {
    event_id: "e5",
    event_type: "halftime",
    minute: 45,
    time_seconds: 150,
    commentary: "Half-time whistle.",
  },
];

const HOME_PLAYERS = [
  { player_id: "h1", player_name: "A. Shotstopper", shirt_number: 1, role: "GK", side: "home" },
  { player_id: "h4", player_name: "B. Centreback", shirt_number: 4, role: "DF", side: "home" },
  { player_id: "h8", player_name: "K. Midfielder", shirt_number: 8, role: "MF", side: "home" },
  { player_id: "h9", player_name: "V. Striker", shirt_number: 9, role: "FW", side: "home" },
];

const AWAY_PLAYERS = [
  { player_id: "a1", player_name: "M. Keeper", shirt_number: 1, role: "GK", side: "away" },
  { player_id: "a4", player_name: "D. Stopper", shirt_number: 4, role: "DF", side: "away" },
  { player_id: "a10", player_name: "R. Creator", shirt_number: 10, role: "MF", side: "away" },
  { player_id: "a9", player_name: "T. Forward", shirt_number: 9, role: "FW", side: "away" },
];

describe("Scenarios H, I, J — FM Highlight Presentation, Live Match Centre, Clock/Stats/Cards, HT/FT", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  test("Scenario H: Key Highlights filters routine passes and transitions to Match Centre between highlights", () => {
    const keyWindows = buildHighlightWindows(SAMPLE_EVENTS, 300, "key", "home", "away");
    const extWindows = buildHighlightWindows(SAMPLE_EVENTS, 300, "extended", "home", "away");

    expect(keyWindows.map((w) => w.eventType)).toEqual(["goalkeeper_save", "goal"]);
    expect(extWindows.length).toBeGreaterThan(keyWindows.length);
    expect(extWindows.some((w) => w.eventType === "pass")).toBe(false);

    const between = resolvePresentationStage({
      highlightLevel: "key",
      currentTimeSec: 82,
      durationSeconds: 300,
      currentMinute: 25,
      windows: keyWindows,
      isFullTime: false,
      isHalftimePause: false,
    });
    expect(between.stage).toBe("match_centre");
    expect(between.showPitch).toBe(false);
    expect(between.nextHighlight?.eventId).toBe("e4");

    const duringGoal = resolvePresentationStage({
      highlightLevel: "key",
      currentTimeSec: 112,
      durationSeconds: 300,
      currentMinute: 34,
      windows: keyWindows,
      isFullTime: false,
      isHalftimePause: false,
    });
    expect(duringGoal.stage).toBe("highlight_playing");
    expect(duringGoal.showPitch).toBe(true);
    expect(duringGoal.activeHighlight?.eventType).toBe("goal");
  });

  test("Scenario I: Match Centre displays both lineups prominently with live ratings, declining energy, cards, stats, and Zero-SVG", () => {
    const shownAt36 = SAMPLE_EVENTS.filter((e) => Number(e.time_seconds) <= 120);
    const stats = deriveLiveMatchCentreStats({
      shownEvents: shownAt36,
      framesUpToNow: [{ possessionSide: "home" }, { possessionSide: "home" }, { possessionSide: "away" }],
      homeTeamId: "home",
      awayTeamId: "away",
    });

    const homeLineup36 = deriveLiveLineupRows({
      players: HOME_PLAYERS,
      side: "home",
      shownEvents: shownAt36,
      minute: 36,
      teamGoalsConceded: 0,
    });
    const awayLineup36 = deriveLiveLineupRows({
      players: AWAY_PLAYERS,
      side: "away",
      shownEvents: shownAt36,
      minute: 36,
      teamGoalsConceded: 1,
    });
    const homeLineup78 = deriveLiveLineupRows({
      players: HOME_PLAYERS,
      side: "home",
      shownEvents: shownAt36,
      minute: 78,
      teamGoalsConceded: 0,
    });

    const scorer = homeLineup36.find((p) => p.playerId === "h9")!;
    const booked = awayLineup36.find((p) => p.playerId === "a4")!;
    const strikerAt78 = homeLineup78.find((p) => p.playerId === "h9")!;
    expect(scorer.goals).toBe(1);
    expect(scorer.rating).toBeGreaterThanOrEqual(7.5);
    expect(booked.yellowCards).toBe(1);
    expect(booked.rating).toBeLessThan(6.5);
    expect(strikerAt78.energyPct).toBeLessThan(scorer.energyPct);

    const narrative = buildMatchAnalysisNarrative({
      homeName: "Harbour Athletic",
      awayName: "Northbridge FC",
      homeScore: 1,
      awayScore: 0,
      minute: 36,
      stage: "match_centre",
      stats,
      homeFormation: "4-3-3",
      awayFormation: "4-2-3-1",
      homeLineup: homeLineup36,
      awayLineup: awayLineup36,
    });

    act(() => {
      root.render(
        <MatchCentreHub
          stage="match_centre"
          minute={36}
          homeName="Harbour Athletic"
          awayName="Northbridge FC"
          homeScore={1}
          awayScore={0}
          homeFormation="4-3-3"
          awayFormation="4-2-3-1"
          homePrimaryColor="#C8102E"
          awayPrimaryColor="#1E3A8A"
          highlightLevel="key"
          onHighlightLevelChange={jest.fn()}
          viewMode="2d"
          onViewModeChange={jest.fn()}
          stats={stats}
          homeLineup={homeLineup36}
          awayLineup={awayLineup36}
          analysisNotes={narrative}
          recentEvents={shownAt36}
          nextHighlight={null}
          allEventsForChart={shownAt36}
          homeTeamId="home"
          awayTeamId="away"
        />,
      );
    });

    expect(host.querySelector("[data-testid='fm-home-lineup']")).not.toBeNull();
    expect(host.querySelector("[data-testid='fm-away-lineup']")).not.toBeNull();
    expect(host.querySelector("[data-testid='fm-live-stats-panel']")).not.toBeNull();
    expect(host.querySelector("[data-testid='fm-analysis-narrative']")).not.toBeNull();
    expect(host.querySelector("[data-testid='card-yellow-a4']")).not.toBeNull();
    expect(host.querySelector("[data-testid='fm-match-clock']")?.textContent).toContain("36'");
    expect(host.querySelector("[data-testid='fm-match-score']")?.textContent).toContain("1 – 0");
    expect(host.querySelectorAll("svg").length).toBe(0);
  });

  test("Scenario J: Half-Time hub triggers second-half kick-off and Full-Time renders final match report", () => {
    const startSecondHalf = jest.fn();
    const stats = deriveLiveMatchCentreStats({
      shownEvents: SAMPLE_EVENTS,
      framesUpToNow: [{ possessionSide: "home" }, { possessionSide: "away" }],
      homeTeamId: "home",
      awayTeamId: "away",
    });
    const homeLineup = deriveLiveLineupRows({
      players: HOME_PLAYERS,
      side: "home",
      shownEvents: SAMPLE_EVENTS,
      minute: 45,
      teamGoalsConceded: 0,
    });
    const awayLineup = deriveLiveLineupRows({
      players: AWAY_PLAYERS,
      side: "away",
      shownEvents: SAMPLE_EVENTS,
      minute: 45,
      teamGoalsConceded: 1,
    });

    act(() => {
      root.render(
        <MatchCentreHub
          stage="halftime_hub"
          minute={45}
          homeName="Harbour Athletic"
          awayName="Northbridge FC"
          homeScore={1}
          awayScore={0}
          homeFormation="4-3-3"
          awayFormation="4-2-3-1"
          homePrimaryColor="#C8102E"
          awayPrimaryColor="#1E3A8A"
          highlightLevel="key"
          onHighlightLevelChange={jest.fn()}
          viewMode="3d"
          onViewModeChange={jest.fn()}
          stats={stats}
          homeLineup={homeLineup}
          awayLineup={awayLineup}
          analysisNotes={["Half-Time (1–0): Harbour Athletic lead at the interval."]}
          recentEvents={SAMPLE_EVENTS}
          nextHighlight={null}
          allEventsForChart={SAMPLE_EVENTS}
          onStartSecondHalf={startSecondHalf}
        />,
      );
    });

    expect(host.textContent).toContain("HALF-TIME ANALYSIS");
    const secondHalfBtn = host.querySelector("[data-testid='fm-start-second-half']") as HTMLButtonElement;
    expect(secondHalfBtn).not.toBeNull();
    act(() => {
      secondHalfBtn.click();
    });
    expect(startSecondHalf).toHaveBeenCalledTimes(1);

    act(() => {
      root.render(
        <MatchCentreHub
          stage="fulltime_report"
          minute={90}
          homeName="Harbour Athletic"
          awayName="Northbridge FC"
          homeScore={1}
          awayScore={0}
          homeFormation="4-3-3"
          awayFormation="4-2-3-1"
          homePrimaryColor="#C8102E"
          awayPrimaryColor="#1E3A8A"
          highlightLevel="key"
          onHighlightLevelChange={jest.fn()}
          viewMode="3d"
          onViewModeChange={jest.fn()}
          stats={stats}
          homeLineup={homeLineup}
          awayLineup={awayLineup}
          analysisNotes={["Full-Time: Harbour Athletic claim a 1–0 victory."]}
          recentEvents={SAMPLE_EVENTS}
          nextHighlight={null}
          allEventsForChart={SAMPLE_EVENTS}
          onReplayMatch={jest.fn()}
        />,
      );
    });

    expect(host.textContent).toContain("FULL-TIME MATCH REPORT");
    expect(host.querySelector("[data-testid='fm-replay-match']")).not.toBeNull();
  });

  test("Scenario K (Stage 5.1.1): Tactical stats prioritize authoritative engine values and distinguish unavailable null from genuine zero", () => {
    // 1. Authoritative stats must win over single-frame 100%/0% bias; null pass_accuracy must NOT become 0%.
    const unavailablePass = deriveLiveMatchCentreStats({
      shownEvents: [],
      framesUpToNow: [{ possessionSide: "home" }],
      authoritativeStats: {
        home_possession: 56,
        away_possession: 44,
        home_pass_accuracy: null,
        away_pass_accuracy: null,
      },
      homeTeamId: "home",
      awayTeamId: "away",
    });
    expect(unavailablePass.homePossession).toBe(56);
    expect(unavailablePass.awayPossession).toBe(44);
    expect(unavailablePass.homePassAccuracy).toBeNull();
    expect(unavailablePass.awayPassAccuracy).toBeNull();

    const narrativeNoPass = buildMatchAnalysisNarrative({
      homeName: "Home FC",
      awayName: "Away FC",
      homeScore: 1,
      awayScore: 1,
      minute: 25,
      stage: "match_centre",
      stats: unavailablePass,
      homeLineup: [],
      awayLineup: [],
    });
    expect(narrativeNoPass.join(" ")).not.toContain("0% pass accuracy");
    expect(narrativeNoPass.join(" ")).not.toContain("null%");

    // 2. Genuine 0% pass accuracy (passes_attempted > 0, completed = 0) stays 0, and real stats pass through.
    const realStats = deriveLiveMatchCentreStats({
      shownEvents: [],
      framesUpToNow: [{ possessionSide: "home" }],
      authoritativeStats: {
        home: { possession_pct: 61.2, passes_attempted: 80, passes_completed: 68 },
        away: { possession_pct: 38.8, passes_attempted: 5, passes_completed: 0 },
      },
      homeTeamId: "home",
      awayTeamId: "away",
    });
    expect(realStats.homePossession).toBe(61);
    expect(realStats.awayPossession).toBe(39);
    expect(realStats.homePassAccuracy).toBe(85);
    expect(realStats.awayPassAccuracy).toBe(0);

    // 3. Single frame without authoritative stats must NOT fabricate 100% possession or fake pass accuracy.
    const singleFrameOnly = deriveLiveMatchCentreStats({
      shownEvents: [],
      framesUpToNow: [{ possessionSide: "away" }],
      authoritativeStats: null,
      homeTeamId: "home",
      awayTeamId: "away",
    });
    expect(singleFrameOnly.homePossession).toBeNull();
    expect(singleFrameOnly.awayPossession).toBeNull();
    expect(singleFrameOnly.homePassAccuracy).toBeNull();
    expect(singleFrameOnly.awayPassAccuracy).toBeNull();

    // 4. MatchCentreHub renders unavailable stats as em-dash rather than 0%.
    act(() => {
      root.render(
        <MatchCentreHub
          stage="match_centre"
          minute={25}
          homeName="Home FC"
          awayName="Away FC"
          homeScore={1}
          awayScore={1}
          homeFormation="4-3-3"
          awayFormation="4-3-3"
          homePrimaryColor="#00e87a"
          awayPrimaryColor="#ffb800"
          highlightLevel="key"
          onHighlightLevelChange={jest.fn()}
          viewMode="2d"
          onViewModeChange={jest.fn()}
          stats={unavailablePass}
          homeLineup={[]}
          awayLineup={[]}
          analysisNotes={narrativeNoPass}
          recentEvents={[]}
          nextHighlight={null}
          allEventsForChart={[]}
        />,
      );
    });
    const statsPanelText = host.querySelector("[data-testid='fm-live-stats-panel']")?.textContent || "";
    expect(statsPanelText).toContain("56%");
    expect(statsPanelText).toContain("44%");
    expect(statsPanelText).toContain("—");
    expect(statsPanelText).not.toContain("0%");
  });
});
