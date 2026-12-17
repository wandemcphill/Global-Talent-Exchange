import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatShortSurname,
  selectActiveOverheadNameplates,
} from './playerNameplateSelector';
import { FootballMatchEngine } from '../../engine/match/footballMatchEngine';
import {
  buildChallengeOpponentSetup,
  buildHomeMatchSetup,
  createInitialGtexState,
} from '../../domain/gtexWorldState';

test('formatShortSurname preserves compound particles and compacts full names cleanly', () => {
  assert.equal(formatShortSurname('Victor Osimhen'), 'Osimhen');
  assert.equal(formatShortSurname('Kevin De Bruyne'), 'De Bruyne');
  assert.equal(formatShortSurname('Virgil van Dijk'), 'van Dijk');
  assert.equal(formatShortSurname('Pelé'), 'Pelé');
});

test('selectActiveOverheadNameplates tags ball carrier, pressing/marking defenders, and caps clutter', () => {
  const world = createInitialGtexState();
  const engine = new FootballMatchEngine(
    buildHomeMatchSetup(world),
    buildChallengeOpponentSetup(world.challengeClubs[1]),
    { seed: 20261217, isChallengeMatch: true },
  );

  // Advance simulation until a player controls the ball in open play
  let snap = engine.getSnapshot();
  for (let i = 0; i < 120; i++) {
    snap = engine.step(0.05, 10);
    if (snap.players.some((p) => p.hasBall)) break;
  }
  const carrier = snap.players.find((p) => p.hasBall);
  assert.ok(carrier, 'expected an active ball carrier during open play');

  const plates = selectActiveOverheadNameplates(snap, 5);
  assert.ok(plates.length >= 2, 'expected at least carrier + defender nameplates');
  assert.ok(plates.length <= 5, 'must cap overhead nameplates at maxLabels to prevent clutter');

  const onBallPlate = plates.find((p) => p.role === 'ON_BALL');
  assert.ok(onBallPlate);
  assert.equal(onBallPlate.playerId, carrier.id);
  assert.equal(onBallPlate.roleLabel, 'ON BALL');

  const defenderPlate = plates.find((p) => p.team !== carrier.team);
  assert.ok(defenderPlate, 'expected opposing marker/presser nameplate to appear');
  assert.ok(
    ['PRESSING', 'MARKING', 'TACKLE', 'TRAILING'].includes(defenderPlate.role),
    `unexpected defender role: ${defenderPlate.role}`,
  );
});

test('selectActiveOverheadNameplates identifies passer and pass receiver while ball is in flight', () => {
  const world = createInitialGtexState();
  const engine = new FootballMatchEngine(
    buildHomeMatchSetup(world),
    buildChallengeOpponentSetup(world.challengeClubs[0]),
    { seed: 901, isChallengeMatch: true },
  );
  const snap = engine.getSnapshot();
  const homePlayers = snap.players.filter((p) => p.team === 'home');
  const passer = homePlayers[5];
  const receiver = homePlayers[9];
  const defender = snap.players.find((p) => p.team === 'away' && p.role === 'CB')!;

  // Construct an in-flight pass snapshot
  for (const p of snap.players) {
    p.hasBall = false;
    p.tacticalIntent = 'hold_line';
  }
  passer.x = 50;
  passer.z = 34;
  passer.animState = 'pass';
  passer.animTimer = 0.35;

  receiver.x = 68;
  receiver.z = 36;

  // Defender trailing behind receiver (loose mark)
  defender.x = 62;
  defender.z = 37;
  defender.staminaPct = 42;

  snap.ball.ownerId = null;
  snap.ball.lastTouchTeam = 'home';
  snap.ball.lastTouchPlayerId = passer.id;
  snap.ball.x = 58;
  snap.ball.z = 35;
  snap.ball.vx = 18;
  snap.ball.vz = 2;

  const plates = selectActiveOverheadNameplates(snap, 5);
  assert.ok(plates.some((p) => p.playerId === passer.id && p.role === 'PASSED'));
  assert.ok(plates.some((p) => p.playerId === receiver.id && p.role === 'RECEIVING'));
  assert.ok(
    plates.some((p) => p.playerId === defender.id && p.role === 'TRAILING'),
    'expected fatigued/beaten defender to be flagged as TRAILING (LOOSE MARK)',
  );
});
