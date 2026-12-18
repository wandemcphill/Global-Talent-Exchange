import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildHomeMatchSetup, buildChallengeOpponentSetup, createInitialGtexState } from '../../domain/gtexWorldState';
import { FootballMatchEngine } from './footballMatchEngine';
import { simulateMatchHighlights } from './matchHighlightDirector';
import { buildXgTimelineChartModel, computeNiceXgCeiling } from './xgTimelineSelector';
import { MatchXgKeyMoment, MatchXgMinutePoint } from './matchTypes';

describe('GTEX xG Timeline & Momentum Shift Selector', () => {
  it('detects momentum crossovers, peak surges, and exact playhead totals cleanly', () => {
    const points: MatchXgMinutePoint[] = [
      { minute: 0, homeCumulativeXg: 0, awayCumulativeXg: 0, momentumShift: 0, homeGoals: 0, awayGoals: 0 },
      { minute: 10, homeCumulativeXg: 0.42, awayCumulativeXg: 0.08, momentumShift: 62, homeGoals: 1, awayGoals: 0 },
      { minute: 11, homeCumulativeXg: 0.42, awayCumulativeXg: 0.08, momentumShift: 54, homeGoals: 1, awayGoals: 0 },
      { minute: 28, homeCumulativeXg: 0.48, awayCumulativeXg: 0.74, momentumShift: -68, homeGoals: 1, awayGoals: 1 },
      { minute: 29, homeCumulativeXg: 0.48, awayCumulativeXg: 0.74, momentumShift: -52, homeGoals: 1, awayGoals: 1 },
      { minute: 64, homeCumulativeXg: 1.56, awayCumulativeXg: 0.89, momentumShift: 76, homeGoals: 2, awayGoals: 1 },
    ];
    const moments: MatchXgKeyMoment[] = [
      { id: 'm1', minute: 10, second: 15, team: 'home', type: 'goal', playerName: 'Osimhen', xg: 0.42, homeCumulativeXg: 0.42, awayCumulativeXg: 0.08 },
      { id: 'm2', minute: 28, second: 44, team: 'away', type: 'goal', playerName: 'Striker', xg: 0.49, homeCumulativeXg: 0.48, awayCumulativeXg: 0.74 },
      { id: 'm3', minute: 64, second: 12, team: 'home', type: 'goal', playerName: 'Mbappé', xg: 0.37, homeCumulativeXg: 1.56, awayCumulativeXg: 0.89 },
    ];

    const model = buildXgTimelineChartModel({
      points,
      keyMoments: moments,
      currentMinute: 64,
      revealFullMatch: true,
    });

    assert.equal(model.series.length, 91);
    assert.equal(model.activeHomeXg, 1.56);
    assert.equal(model.activeAwayXg, 0.89);
    assert.equal(model.activeHomeGoals, 2);
    assert.equal(model.activeAwayGoals, 1);
    assert.equal(model.shiftCount, 2, 'Expected Home->Away->Home momentum crossover switches');
    assert.equal(model.currentMomentumTeam, 'home');
    assert.ok(model.peakHomeSurge.value > 30);
    assert.ok(model.peakAwaySurge.value < -30);
    assert.equal(model.yMaxXg, 2.0);
  });

  it('scales Y axis ceiling smoothly across low and high xG totals', () => {
    assert.equal(computeNiceXgCeiling(0.25), 1.0);
    assert.equal(computeNiceXgCeiling(1.68), 2.0);
    assert.equal(computeNiceXgCeiling(10.82), 12.0);
    assert.equal(computeNiceXgCeiling(33.27), 40.0);
  });

  it('tracks full 90-minute cumulative xG parity and momentum swings inside FootballMatchEngine without 80-event truncation', () => {
    const world = createInitialGtexState();
    const home = buildHomeMatchSetup(world);
    const away = buildChallengeOpponentSetup(world.challengeClubs[0]);
    const sim = simulateMatchHighlights({
      seed: 20261217,
      matchId: 'xg-parity-check',
      home,
      away,
      isChallengeMatch: true,
      maxClips: 14,
    });

    const timeline = sim.finalSnapshot.xgTimeline ?? [];
    const moments = sim.finalSnapshot.xgKeyMoments ?? [];
    assert.equal(timeline.length, 91, 'Must cover every minute from 0 to 90 inclusive');
    const lastPoint = timeline[timeline.length - 1];
    assert.equal(lastPoint.minute, 90);
    assert.equal(lastPoint.homeCumulativeXg, sim.finalSnapshot.stats.home.xg);
    assert.equal(lastPoint.awayCumulativeXg, sim.finalSnapshot.stats.away.xg);
    assert.equal(lastPoint.homeGoals, sim.finalSnapshot.stats.home.goals);
    assert.equal(lastPoint.awayGoals, sim.finalSnapshot.stats.away.goals);

    const hasPositiveMomentum = timeline.some((p) => p.momentumShift > 10);
    const hasNegativeMomentum = timeline.some((p) => p.momentumShift < -10);
    assert.ok(hasPositiveMomentum && hasNegativeMomentum, 'Expected momentum swings across 90 simulated minutes');
    assert.ok(moments.length > 0, 'Expected uncapped key xG moments across the match');

    // Also verify progressive step-by-step live simulation populates minute points sequentially
    const liveEng = new FootballMatchEngine(home, away, { seed: 99123, startPhase: 'first_half' });
    let snap = liveEng.getSnapshot();
    for (let i = 0; i < 400; i++) {
      snap = liveEng.step(0.05, 10);
    }
    assert.ok((snap.xgTimeline?.length ?? 0) >= 3, 'Live sim must emit sequential minute points');
  });
});
