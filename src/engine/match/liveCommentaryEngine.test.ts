import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceCommentaryMemory,
  buildTacticalTelemetryContext,
  composeGroundedEventCommentary,
  composeGroundedTacticalAnalysis,
  countCommentaryByFilter,
  createInitialCommentaryMemory,
  describePitchZone,
  filterCommentaryEntries,
  fnv1aHash,
  LiveCommentaryEntry,
  sanitizeCommentaryStreamRequest,
  tokenizeForBroadcastStream,
  verifyCommentaryGrounding,
} from './liveCommentaryEngine';
import { FootballMatchEngine } from './footballMatchEngine';
import {
  buildChallengeOpponentSetup,
  buildHomeMatchSetup,
  createInitialGtexState,
} from '../../domain/gtexWorldState';
import { MatchEventRecord } from './matchTypes';

test('fnv1aHash and composeGroundedEventCommentary are strictly deterministic on replay', () => {
  const world = createInitialGtexState();
  const home = buildHomeMatchSetup(world);
  const away = buildChallengeOpponentSetup(world.challengeClubs[1]);
  const engine = new FootballMatchEngine(home, away, { seed: 20261217, isChallengeMatch: true });
  const snap = engine.getSnapshot();
  const ctx = buildTacticalTelemetryContext(snap);

  const shotEvent: MatchEventRecord = {
    id: 'evt-shot-42',
    minute: 42,
    second: 18,
    team: 'home',
    type: 'shot',
    playerName: 'Victor Osimhen',
    commentary: 'Victor Osimhen fires toward the bottom corner.',
    xg: 0.28,
    ballX: 91,
    ballZ: 24,
  };

  assert.equal(fnv1aHash('evt-shot-42'), fnv1aHash('evt-shot-42'));

  const payload = {
    matchId: snap.matchId,
    mode: 'match_event' as const,
    event: shotEvent,
    tacticalContext: ctx,
    memorySummary: { homeSaves: 0, awaySaves: 1, playerGoalsSoFar: 0, playerShotsSoFar: 2 },
  };

  const draftA = composeGroundedEventCommentary(payload);
  const draftB = composeGroundedEventCommentary(payload);
  assert.deepEqual(draftA, draftB);
  assert.match(draftA.text, /Victor Osimhen/);
  assert.match(draftA.text, /0\.28 xG/);
  assert.equal(verifyCommentaryGrounding(draftA.text, 'shot'), true);
});

test('verifyCommentaryGrounding blocks hallucinated goals on non-goal events', () => {
  assert.equal(verifyCommentaryGrounding('GOAL! He fires it into the back of the net!', 'shot'), false);
  assert.equal(verifyCommentaryGrounding('GOAL! He fires it into the back of the net!', 'goal'), true);
  assert.equal(verifyCommentaryGrounding('Strong save by the goalkeeper in the final third.', 'save'), true);
});

test('pitch zone descriptor maps attacking direction and spatial channels accurately', () => {
  const homeFinalRight = describePitchZone(92, 60, 'home');
  assert.equal(homeFinalRight.third, 'final_third');
  assert.equal(homeFinalRight.lane, 'right_wing');

  const awayFinalCenter = describePitchZone(14, 34, 'away');
  assert.equal(awayFinalCenter.third, 'final_third');
  assert.equal(awayFinalCenter.lane, 'central_corridor');
});

test('memory tracker accumulates repeat saves, goals, and late-game clauses', () => {
  const world = createInitialGtexState();
  const engine = new FootballMatchEngine(
    buildHomeMatchSetup(world),
    buildChallengeOpponentSetup(world.challengeClubs[0]),
    { seed: 777, isChallengeMatch: true },
  );
  const snap = engine.getSnapshot();
  const ctx = buildTacticalTelemetryContext(snap);
  ctx.minute = 82;
  ctx.homeGoals = 2;
  ctx.awayGoals = 1;

  let mem = createInitialCommentaryMemory();
  const saveEvent: MatchEventRecord = {
    id: 'evt-save-1',
    minute: 61,
    second: 12,
    team: 'home',
    type: 'save',
    playerName: 'Thibaut Courtois',
    commentary: 'Save by Thibaut Courtois.',
    ballX: 8,
    ballZ: 34,
  };
  mem = advanceCommentaryMemory(mem, saveEvent);
  mem = advanceCommentaryMemory(mem, { ...saveEvent, id: 'evt-save-2', minute: 82 });
  assert.equal(mem.savesByTeam.home, 2);

  const draft = composeGroundedEventCommentary({
    matchId: snap.matchId,
    mode: 'match_event',
    event: { ...saveEvent, id: 'evt-save-2', minute: 82 },
    tacticalContext: ctx,
    memorySummary: { homeSaves: mem.savesByTeam.home, awaySaves: 0, playerGoalsSoFar: 0, playerShotsSoFar: 0 },
  });

  assert.match(draft.text, /intervention number 2/i);
  assert.match(draft.text, /protect their advantage/i);
});

test('tactical analysis reflects defensive line height, xG differential, and fatigued players', () => {
  const world = createInitialGtexState();
  const engine = new FootballMatchEngine(
    buildHomeMatchSetup(world),
    buildChallengeOpponentSetup(world.challengeClubs[2]),
    { seed: 404, isChallengeMatch: true },
  );
  const snap = engine.getSnapshot();
  const ctx = buildTacticalTelemetryContext(snap);
  ctx.minute = 67;
  ctx.homeDefLineM = 43;
  ctx.homeXg = 1.64;
  ctx.awayXg = 0.52;
  ctx.mostFatiguedHomePlayer = { name: 'Jude Bellingham', role: 'CM', staminaPct: 54 };

  const tactical = composeGroundedTacticalAnalysis(ctx, 'tactical-67');
  assert.equal(tactical.tone, 'tactical');
  assert.equal(tactical.tacticalTag, 'xG Advantage');
  assert.match(tactical.text, /43m high line/);
  assert.match(tactical.text, /Jude Bellingham/);
  assert.match(tactical.text, /54% stamina/);

  const tokens = tokenizeForBroadcastStream(tactical.text);
  assert.ok(tokens.length >= 6);
  assert.equal(tokens.join(''), tactical.text);
});

test('sanitizeCommentaryStreamRequest rejects malformed inputs and clamps bounds safely', () => {
  assert.equal(sanitizeCommentaryStreamRequest(null), null);
  assert.equal(sanitizeCommentaryStreamRequest({ mode: 'invalid' }), null);
  assert.equal(
    sanitizeCommentaryStreamRequest({
      mode: 'match_event',
      matchId: 'm-1',
      tacticalContext: {},
    }),
    null,
  );

  const sanitized = sanitizeCommentaryStreamRequest({
    mode: 'tactical_analysis',
    matchId: 'match-safe-1',
    tacticalContext: {
      minute: 999,
      homeClubName: 'Lagos\nCrown\tFC',
      homeGoals: -5,
      homePossessionPct: 140,
      homeDefLineM: 38,
    },
  });

  assert.ok(sanitized);
  assert.equal(sanitized.tacticalContext.minute, 130);
  assert.equal(sanitized.tacticalContext.homeClubName, 'Lagos Crown FC');
  assert.equal(sanitized.tacticalContext.homeGoals, 0);
  assert.equal(sanitized.tacticalContext.homePossessionPct, 100);
});

test('filterCommentaryEntries and countCommentaryByFilter support goals, cards, misses, saves, offside, tactical, and search', () => {
  const mk = (
    id: string,
    minute: number,
    eventType: LiveCommentaryEntry['eventType'],
    headline: string,
    text: string,
    category: LiveCommentaryEntry['category'] = 'match_event',
  ): LiveCommentaryEntry => ({
    id,
    matchId: 'm-filter',
    eventId: `e-${id}`,
    minute,
    second: 0,
    category,
    tone: category === 'tactical_analysis' ? 'tactical' : 'alert',
    eventType,
    team: 'home',
    headline,
    text,
    tacticalTag: eventType,
    zoneLabel: 'Final Third · Central Channel',
    provider: 'gtex_grounded_sse',
    isStreaming: false,
    createdAtMs: 0,
  });

  const sample: LiveCommentaryEntry[] = [
    mk('1', 12, 'goal', 'GOAL · Lagos', 'Victor Osimhen buries it top corner.'),
    mk('2', 24, 'yellow_card', 'Yellow Card · Rodri', 'Late sliding foul near midfield.'),
    mk('3', 38, 'red_card', 'RED CARD · Pepe', 'Reckless tackle sends him off.'),
    mk('4', 51, 'missed_chance', 'Missed Chance · Osimhen', 'Strikes narrowly wide of the post.'),
    mk('5', 63, 'save', 'Key Save · Courtois', 'Superb fingertip diving stop.'),
    mk('6', 74, 'offside_goal', 'DISALLOWED · Offside', 'Goal ruled out by VAR flag.'),
    mk('7', 79, 'tactical_pulse', 'Tactical Desk', 'High line pushing forward.', 'tactical_analysis'),
  ];

  const counts = countCommentaryByFilter(sample);
  assert.equal(counts.all, 7);
  assert.equal(counts.goal, 1);
  assert.equal(counts.card, 2);
  assert.equal(counts.missed_chance, 1);
  assert.equal(counts.save, 1);
  assert.equal(counts.offside_goal, 1);
  assert.equal(counts.tactical_analysis, 1);

  assert.equal(filterCommentaryEntries(sample, 'card').length, 2);
  assert.equal(filterCommentaryEntries(sample, 'missed_chance')[0]?.id, '4');
  assert.equal(filterCommentaryEntries(sample, 'all', 'courtois')[0]?.id, '5');
  assert.equal(filterCommentaryEntries(sample, 'all', "74'")[0]?.id, '6');
  assert.equal(filterCommentaryEntries(sample, 'goal', 'osimhen').length, 1);
  assert.equal(filterCommentaryEntries(sample, 'save', 'osimhen').length, 0);
});
