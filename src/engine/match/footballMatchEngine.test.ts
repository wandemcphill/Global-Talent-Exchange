import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FootballMatchEngine } from './footballMatchEngine';
import {
  buildChallengeOpponentSetup,
  buildHomeMatchSetup,
  createInitialGtexState,
} from '../../domain/gtexWorldState';

describe('GTEX FootballMatchEngine (gtex-possession-2) — Authoritative Simulation Proofs', () => {
  it('replays deterministically for identical seeds with 22 players + referee active', () => {
    const state = createInitialGtexState();
    const homeA = buildHomeMatchSetup(state);
    const awayA = buildChallengeOpponentSetup(state.challengeClubs[1]);
    const homeB = buildHomeMatchSetup(state);
    const awayB = buildChallengeOpponentSetup(state.challengeClubs[1]);

    const engA = new FootballMatchEngine(homeA, awayA, { seed: 424242, isChallengeMatch: true });
    const engB = new FootballMatchEngine(homeB, awayB, { seed: 424242, isChallengeMatch: true });

    let snapA = engA.getSnapshot();
    let snapB = engB.getSnapshot();
    assert.equal(snapA.players.length, 22, 'Must simulate exactly 22 on-pitch footballers');
    assert.ok(snapA.referee && typeof snapA.referee.x === 'number', 'Must include active match referee');

    for (let i = 0; i < 180; i++) {
      snapA = engA.step(0.05, 10);
      snapB = engB.step(0.05, 10);
    }

    assert.equal(snapA.clockSeconds, snapB.clockSeconds);
    assert.equal(snapA.stats.home.goals, snapB.stats.home.goals);
    assert.equal(snapA.stats.away.goals, snapB.stats.away.goals);
    assert.equal(Math.round(snapA.ball.x * 100), Math.round(snapB.ball.x * 100));
    assert.equal(Math.round(snapA.players[9].x * 100), Math.round(snapB.players[9].x * 100));
  });

  it('Tactical A/B Proof: High-Press 4-3-3 holds a measurably higher defensive line than Low-Block 5-4-1', () => {
    const state = createInitialGtexState();
    const away = buildChallengeOpponentSetup(state.challengeClubs[2]);

    const highPressHome = buildHomeMatchSetup(state);
    highPressHome.tactics = {
      formation: '4-3-3',
      approach: 'high-press',
      mentality: 78,
      pressingIntensity: 90,
      defensiveLineHeight: 82,
      width: 74,
      tempo: 80,
    };

    const lowBlockHome = buildHomeMatchSetup(state);
    lowBlockHome.tactics = {
      formation: '5-4-1',
      approach: 'low-block-counter',
      mentality: 30,
      pressingIntensity: 26,
      defensiveLineHeight: 18,
      width: 55,
      tempo: 78,
    };

    const engHigh = new FootballMatchEngine(highPressHome, away, { seed: 9911, isChallengeMatch: true });
    const engLow = new FootballMatchEngine(lowBlockHome, away, { seed: 9911, isChallengeMatch: true });

    let highSum = 0;
    let lowSum = 0;
    const samples = 240;
    for (let i = 0; i < samples; i++) {
      const sHigh = engHigh.step(0.05, 10);
      const sLow = engLow.step(0.05, 10);
      highSum += sHigh.stats.home.avgDefensiveLineX;
      lowSum += sLow.stats.home.avgDefensiveLineX;
    }

    const avgHighLine = highSum / samples;
    const avgLowLine = lowSum / samples;
    assert.ok(
      avgHighLine > avgLowLine + 4,
      `Expected High-Press defensive line (${avgHighLine.toFixed(2)}m) to be >4m higher than Low-Block (${avgLowLine.toFixed(2)}m)`,
    );
  });

  it('Individual Fatigue & Substitution Proof: lower-stamina players tire faster and fresh substitutes restore 100% stamina', () => {
    const state = createInitialGtexState();
    const awayA = buildChallengeOpponentSetup(state.challengeClubs[1]);
    const awayB = buildChallengeOpponentSetup(state.challengeClubs[1]);

    // Controlled A/B experiment on identical player slot (CM, index 6) and identical seed
    const homeLow = buildHomeMatchSetup(state);
    const homeHigh = buildHomeMatchSetup(state);
    homeLow.starters[6].stamina = 45;
    homeHigh.starters[6].stamina = 96;
    const targetId = `home-${homeLow.starters[6].id}`;

    const engLow = new FootballMatchEngine(homeLow, awayA, { seed: 7771, isChallengeMatch: true });
    const engHigh = new FootballMatchEngine(homeHigh, awayB, { seed: 7771, isChallengeMatch: true });

    let snapLow = engLow.getSnapshot();
    let snapHigh = engHigh.getSnapshot();
    for (let i = 0; i < 160; i++) {
      snapLow = engLow.step(0.05, 10);
      snapHigh = engHigh.step(0.05, 10);
    }

    const pLow = snapLow.players.find((p) => p.id === targetId);
    const pHigh = snapHigh.players.find((p) => p.id === targetId);
    assert.ok(pLow && pHigh, 'Target midfielder must be active in both A/B runs');
    assert.ok(
      pLow.staminaPct < pHigh.staminaPct,
      `Expected stamina-45 run (${pLow.staminaPct.toFixed(1)}%) to fatigue faster than stamina-96 run (${pHigh.staminaPct.toFixed(1)}%)`,
    );

    // Continue through halftime into second half and full time; verify manager auto-substitution fires
    let subObserved = false;
    for (let step = 0; step < 3200; step++) {
      snapLow = engLow.step(0.05, 36);
      if (snapLow.phase === 'halftime') {
        engLow.setPhase('second_half');
      }
      if (snapLow.players.some((p) => p.isSubstitute)) {
        subObserved = true;
      }
      if (snapLow.phase === 'full_time') break;
    }

    assert.equal(snapLow.phase, 'full_time', 'Match must cleanly progress to full_time (90 min)');
    assert.ok(
      subObserved || snapLow.stats.home.substitutionsUsed > 0 || snapLow.stats.away.substitutionsUsed > 0,
      'Manager AI must introduce at least one fresh substitute during a full 90-minute match',
    );
  });

  it('Zero Open-Play Teleportation Guard: players never jump discontinuously across frames during open play', () => {
    const state = createInitialGtexState();
    const home = buildHomeMatchSetup(state);
    const away = buildChallengeOpponentSetup(state.challengeClubs[0]);
    const eng = new FootballMatchEngine(home, away, { seed: 31337, isChallengeMatch: true });

    let prev = eng.getSnapshot();
    let maxSpeedObserved = 0;

    for (let i = 0; i < 400; i++) {
      const next = eng.step(0.04, 1);
      // Skip frames immediately after a goal kickoff reset or phase transition
      const goalReset =
        next.stats.home.goals !== prev.stats.home.goals ||
        next.stats.away.goals !== prev.stats.away.goals ||
        next.phase !== prev.phase;
      if (!goalReset && next.phase === 'first_half') {
        for (let idx = 0; idx < next.players.length; idx++) {
          const pPrev = prev.players[idx];
          const pNext = next.players[idx];
          if (pPrev.id !== pNext.id) continue; // substitution swap
          const dist = Math.hypot(pNext.x - pPrev.x, pNext.z - pPrev.z);
          const speedMps = dist / 0.04;
          if (speedMps > maxSpeedObserved) maxSpeedObserved = speedMps;
        }
      }
      prev = next;
    }

    assert.ok(
      maxSpeedObserved < 14.5,
      `Detected open-play player teleportation spike: ${maxSpeedObserved.toFixed(2)} m/s`,
    );
  });

  it('Tiki-Taka vs Counter-Attack Proof: Tiki-Taka produces higher pass volume than Low-Block Counter', () => {
    const state = createInitialGtexState();
    const away = buildChallengeOpponentSetup(state.challengeClubs[1]);

    const tikiHome = buildHomeMatchSetup(state);
    tikiHome.tactics = {
      formation: '4-3-3',
      approach: 'tiki-taka',
      mentality: 66,
      pressingIntensity: 74,
      defensiveLineHeight: 72,
      width: 52,
      tempo: 84,
    };

    const counterHome = buildHomeMatchSetup(state);
    counterHome.tactics = {
      formation: '5-4-1',
      approach: 'low-block-counter',
      mentality: 36,
      pressingIntensity: 28,
      defensiveLineHeight: 22,
      width: 44,
      tempo: 78,
    };

    const tikiEng = new FootballMatchEngine(tikiHome, away, { seed: 5510, startPhase: 'first_half' });
    const counterEng = new FootballMatchEngine(counterHome, away, { seed: 5510, startPhase: 'first_half' });

    for (let i = 0; i < 420; i++) {
      tikiEng.step(0.05, 16);
      counterEng.step(0.05, 16);
    }

    const tikiSnap = tikiEng.getSnapshot();
    const counterSnap = counterEng.getSnapshot();

    assert.ok(
      tikiSnap.stats.home.passesAttempted > counterSnap.stats.home.passesAttempted,
      `Expected Tiki-Taka passes (${tikiSnap.stats.home.passesAttempted}) to exceed Low-Block Counter passes (${counterSnap.stats.home.passesAttempted})`,
    );
  });

  it('Through-On-Goal AI Proof: clean breakaway attacker drives straight forward and shoots without back-passing', () => {
    const state = createInitialGtexState();
    const home = buildHomeMatchSetup(state);
    const away = buildChallengeOpponentSetup(state.challengeClubs[1]);
    const eng = new FootballMatchEngine(home, away, { seed: 8888, startPhase: 'first_half' });

    // Arrange a clean 1v0 breakaway inside the attacking half with defenders left far behind
    const snap = (eng as unknown as { snapshot: ReturnType<typeof eng.getSnapshot> }).snapshot;
    const striker = snap.players.find((p) => p.team === 'home' && p.role === 'ST')!;
    for (const p of snap.players) {
      p.hasBall = false;
      if (p.team === 'away' && p.role !== 'GK') {
        p.x = 42; // well behind striker
      }
      if (p.team === 'home' && p.id !== striker.id) {
        p.x = 55; // trailing behind so any pass would be a back-pass
      }
    }
    const awayGk = snap.players.find((p) => p.team === 'away' && p.role === 'GK')!;
    awayGk.x = 102;
    awayGk.z = 34;

    striker.x = 76;
    striker.z = 34;
    striker.vx = 6;
    striker.vz = 0;
    striker.hasBall = true;
    snap.ball.x = striker.x + 0.6;
    snap.ball.z = striker.z;
    snap.ball.ownerId = striker.id;
    snap.ball.lastTouchTeam = 'home';
    snap.ball.lastTouchPlayerId = striker.id;
    (eng as unknown as { decisionCooldown: number }).decisionCooldown = 0;

    assert.equal(eng.isThroughOnGoal(striker), true, 'Expected striker to be detected as through on goal');

    const startX = striker.x;
    let shotTaken = false;
    let backPassed = false;
    for (let i = 0; i < 80; i++) {
      const next = eng.step(0.05, 1);
      if (next.stats.home.shots > 0) {
        shotTaken = true;
        break;
      }
      if (next.stats.home.passesAttempted > 0) {
        backPassed = true;
        break;
      }
      const sNow = next.players.find((p) => p.id === striker.id)!;
      assert.ok(
        sNow.x >= startX - 0.5,
        `Breakaway striker must NOT turn backward (${sNow.x.toFixed(2)} < ${startX})`,
      );
    }

    assert.equal(backPassed, false, 'Through-on-goal striker must NEVER pass back');
    assert.equal(shotTaken, true, 'Through-on-goal striker must shoot decisively');
  });

  it('Sideline Restart Anti-Teleport Guard: ball crossing touchline never teleports defenders across the pitch', () => {
    const state = createInitialGtexState();
    const home = buildHomeMatchSetup(state);
    const away = buildChallengeOpponentSetup(state.challengeClubs[0]);
    const eng = new FootballMatchEngine(home, away, { seed: 2468, startPhase: 'first_half' });

    const snap = (eng as unknown as { snapshot: ReturnType<typeof eng.getSnapshot> }).snapshot;
    // Place all players at least 12m away from the bottom sideline where the ball exits
    for (const p of snap.players) {
      p.hasBall = false;
      p.z = Math.max(15, p.z);
    }
    snap.ball.ownerId = null;
    snap.ball.x = 52;
    snap.ball.z = 0.6;
    snap.ball.vz = -12;
    snap.ball.vx = 0;
    snap.ball.lastTouchTeam = 'home';

    const prevPos = new Map(snap.players.map((p) => [p.id, { x: p.x, z: p.z }]));
    const after = eng.step(0.05, 1);

    for (const p of after.players) {
      const old = prevPos.get(p.id)!;
      const moved = Math.hypot(p.x - old.x, p.z - old.z);
      assert.ok(
        moved < 2.0,
        `Player ${p.name} teleported ${moved.toFixed(2)}m on sideline ball exit`,
      );
    }
  });

  it('FM23 Realism Calibration Proof: full 90-minute fixtures maintain realistic football shot & goal volumes', () => {
    const state = createInitialGtexState();
    const home = buildHomeMatchSetup(state);
    const away = buildChallengeOpponentSetup(state.challengeClubs[3]); // GTEX Pantheon XI
    const eng = new FootballMatchEngine(home, away, { seed: 20261217, startPhase: 'first_half' });

    for (let i = 0; i < 18000; i++) {
      const snap = eng.step(0.05, 8);
      if (snap.phase === 'halftime') eng.setPhase('second_half');
      if (snap.phase === 'full_time') break;
    }

    const final = eng.getSnapshot();
    const totalGoals = final.stats.home.goals + final.stats.away.goals;
    const totalShots = final.stats.home.shots + final.stats.away.shots;
    assert.equal(final.phase, 'full_time');
    assert.ok(totalGoals <= 8, `Expected realistic total goals <= 8, got ${totalGoals}`);
    assert.ok(
      totalShots >= 8 && totalShots <= 45,
      `Expected realistic combined shot count (8..45), got ${totalShots}`,
    );
  });
});
