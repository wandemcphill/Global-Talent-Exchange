import {
  BallState,
  FormationCode,
  ManagerTactics,
  MatchEventRecord,
  MatchPhase,
  MatchReplayFrame,
  MatchSnapshot,
  PitchPlayerConfig,
  PitchPlayerState,
  RefereeState,
  TeamMatchSetup,
  TeamMatchStats,
} from './matchTypes';

export const PITCH_LENGTH = 105;
export const PITCH_WIDTH = 68;
export const GOAL_HALF_WIDTH = 3.66;
export const BALL_RADIUS = 0.11;

/**
 * Deterministic Mulberry32 PRNG so seeded matches replay identically across 2D, 3D, Spectator, and Stats.
 */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface AnchorSlot {
  xRatio: number; // 0..1 from own goal line to opponent goal line
  zRatio: number; // 0..1 across pitch width
}

const FORMATION_ANCHORS: Record<FormationCode, AnchorSlot[]> = {
  '4-3-3': [
    { xRatio: 0.05, zRatio: 0.5 }, // GK
    { xRatio: 0.24, zRatio: 0.14 }, // LB
    { xRatio: 0.21, zRatio: 0.38 }, // LCB
    { xRatio: 0.21, zRatio: 0.62 }, // RCB
    { xRatio: 0.24, zRatio: 0.86 }, // RB
    { xRatio: 0.42, zRatio: 0.5 }, // CDM
    { xRatio: 0.51, zRatio: 0.3 }, // LCM
    { xRatio: 0.51, zRatio: 0.7 }, // RCM
    { xRatio: 0.72, zRatio: 0.16 }, // LW
    { xRatio: 0.76, zRatio: 0.5 }, // ST
    { xRatio: 0.72, zRatio: 0.84 }, // RW
  ],
  '4-2-3-1': [
    { xRatio: 0.05, zRatio: 0.5 },
    { xRatio: 0.24, zRatio: 0.15 },
    { xRatio: 0.21, zRatio: 0.39 },
    { xRatio: 0.21, zRatio: 0.61 },
    { xRatio: 0.24, zRatio: 0.85 },
    { xRatio: 0.39, zRatio: 0.38 },
    { xRatio: 0.39, zRatio: 0.62 },
    { xRatio: 0.6, zRatio: 0.2 },
    { xRatio: 0.62, zRatio: 0.5 },
    { xRatio: 0.6, zRatio: 0.8 },
    { xRatio: 0.78, zRatio: 0.5 },
  ],
  '3-5-2': [
    { xRatio: 0.05, zRatio: 0.5 },
    { xRatio: 0.22, zRatio: 0.26 },
    { xRatio: 0.2, zRatio: 0.5 },
    { xRatio: 0.22, zRatio: 0.74 },
    { xRatio: 0.46, zRatio: 0.1 },
    { xRatio: 0.42, zRatio: 0.38 },
    { xRatio: 0.42, zRatio: 0.62 },
    { xRatio: 0.56, zRatio: 0.5 },
    { xRatio: 0.46, zRatio: 0.9 },
    { xRatio: 0.75, zRatio: 0.38 },
    { xRatio: 0.75, zRatio: 0.62 },
  ],
  '5-4-1': [
    { xRatio: 0.05, zRatio: 0.5 },
    { xRatio: 0.22, zRatio: 0.12 },
    { xRatio: 0.19, zRatio: 0.32 },
    { xRatio: 0.18, zRatio: 0.5 },
    { xRatio: 0.19, zRatio: 0.68 },
    { xRatio: 0.22, zRatio: 0.88 },
    { xRatio: 0.41, zRatio: 0.18 },
    { xRatio: 0.38, zRatio: 0.42 },
    { xRatio: 0.38, zRatio: 0.58 },
    { xRatio: 0.41, zRatio: 0.82 },
    { xRatio: 0.66, zRatio: 0.5 },
  ],
  '4-4-2': [
    { xRatio: 0.05, zRatio: 0.5 },
    { xRatio: 0.24, zRatio: 0.15 },
    { xRatio: 0.21, zRatio: 0.38 },
    { xRatio: 0.21, zRatio: 0.62 },
    { xRatio: 0.24, zRatio: 0.85 },
    { xRatio: 0.48, zRatio: 0.14 },
    { xRatio: 0.46, zRatio: 0.4 },
    { xRatio: 0.46, zRatio: 0.6 },
    { xRatio: 0.48, zRatio: 0.86 },
    { xRatio: 0.75, zRatio: 0.38 },
    { xRatio: 0.75, zRatio: 0.62 },
  ],
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function emptyStats(): TeamMatchStats {
  return {
    goals: 0,
    shots: 0,
    shotsOnTarget: 0,
    xg: 0,
    possessionTicks: 0,
    passesCompleted: 0,
    passesAttempted: 0,
    tacklesWon: 0,
    interceptions: 0,
    saves: 0,
    corners: 0,
    yellowCards: 0,
    substitutionsUsed: 0,
    avgDefensiveLineX: 25,
    finalThirdRegains: 0,
    avgStaminaPct: 100,
  };
}

function createInitialPlayers(
  setup: TeamMatchSetup,
  team: 'home' | 'away',
): PitchPlayerState[] {
  const anchors = FORMATION_ANCHORS[setup.tactics.formation];
  return setup.starters.slice(0, 11).map((cfg, idx) => {
    const slot = anchors[idx] || { xRatio: 0.5, zRatio: 0.5 };
    // Pull everyone into own half for kickoff
    const halfX = Math.min(slot.xRatio * 0.68, 0.48) * PITCH_LENGTH;
    const x = team === 'home' ? halfX : PITCH_LENGTH - halfX;
    const z = slot.zRatio * PITCH_WIDTH;
    return {
      id: `${team}-${cfg.id}`,
      name: cfg.name,
      team,
      shirtNumber: cfg.shirtNumber,
      role: cfg.role,
      gsi: cfg.gsi,
      x,
      z,
      vx: 0,
      vz: 0,
      facingRad: team === 'home' ? 0 : Math.PI,
      staminaPct: 100,
      distanceCoveredM: 0,
      sprintsCount: 0,
      hasBall: false,
      yellowCards: 0,
      injured: false,
      isSubstitute: false,
      animState: cfg.role === 'GK' ? 'gk_ready' : 'idle',
      animTimer: 0,
      skinTone: cfg.skinTone,
      hairColor: cfg.hairColor,
      heightMeters: cfg.heightMeters,
      tacticalIntent: cfg.role === 'GK' ? 'gk_cone' : 'hold_line',
    };
  });
}

/**
 * Authoritative 22-player football match simulation engine (gtex-possession-2).
 * - Decoupled from DOM/WebGL for fast deterministic unit testing & 2D/3D parity.
 * - Individual player stamina & exhaustion directly govern speed, passing, decisions, and auto-subs.
 * - Manager tactics visibly transform defensive line height, width, pressing traps, and tempo.
 */
export class FootballMatchEngine {
  private rng: () => number;
  private snapshot: MatchSnapshot;
  private configMap: Map<string, PitchPlayerConfig> = new Map();
  private decisionCooldown = 0;
  private kickoffResetTimer = 0;
  private celebratingTimer = 0;
  private varTimer = 0;
  private replaySampleAccum = 0;
  private eventSeq = 1;
  private defLineSamples = { home: [] as number[], away: [] as number[] };
  private usedBenchIds = { home: new Set<string>(), away: new Set<string>() };

  constructor(
    home: TeamMatchSetup,
    away: TeamMatchSetup,
    options?: { seed?: number; matchId?: string; isChallengeMatch?: boolean; startPhase?: MatchPhase },
  ) {
    const seed = options?.seed ?? 20261217;
    this.rng = createRng(seed);

    for (const p of [...home.starters, ...home.bench]) {
      this.configMap.set(`home-${p.id}`, p);
    }
    for (const p of [...away.starters, ...away.bench]) {
      this.configMap.set(`away-${p.id}`, p);
    }

    const players = [
      ...createInitialPlayers(home, 'home'),
      ...createInitialPlayers(away, 'away'),
    ];

    const striker = players.find((p) => p.team === 'home' && p.role === 'ST') || players[9];
    striker.x = PITCH_LENGTH * 0.5 - 0.6;
    striker.z = PITCH_WIDTH * 0.5;
    striker.hasBall = true;

    const ball: BallState = {
      x: PITCH_LENGTH * 0.5,
      y: BALL_RADIUS,
      z: PITCH_WIDTH * 0.5,
      vx: 0,
      vy: 0,
      vz: 0,
      spin: 0,
      ownerId: striker.id,
      lastTouchTeam: 'home',
      lastTouchPlayerId: striker.id,
      isShot: false,
    };

    const referee: RefereeState = {
      x: PITCH_LENGTH * 0.5 - 6,
      z: PITCH_WIDTH * 0.5 - 9,
      facingRad: 0.4,
      gesture: 'none',
      gestureTimer: 0,
    };

    this.snapshot = {
      simulationVersion: 'gtex-possession-2',
      seed,
      matchId: options?.matchId ?? `gtex-match-${seed}`,
      phase: options?.startPhase ?? 'first_half',
      clockSeconds: 0,
      minute: 0,
      home: structuredClone(home),
      away: structuredClone(away),
      players,
      ball,
      referee,
      stats: {
        home: emptyStats(),
        away: emptyStats(),
      },
      events: [],
      latestBanner: null,
      replayBuffer: [],
      slowMoTimer: 0,
      spectatorCount: 1420 + Math.floor(this.rng() * 6800),
      isChallengeMatch: Boolean(options?.isChallengeMatch),
    };

    if (this.snapshot.phase === 'first_half') {
      this.recordEvent(
        'neutral',
        'kickoff',
        `Kickoff at the GTEX Arena! ${home.clubName} (${home.tactics.formation}) face ${away.clubName} (${away.tactics.formation}).`,
      );
      this.snapshot.referee.gesture = 'whistle';
      this.snapshot.referee.gestureTimer = 1.6;
    }
  }

  public getSnapshot(): MatchSnapshot {
    return this.snapshot;
  }

  public setPhase(phase: MatchPhase): void {
    const prev = this.snapshot.phase;
    this.snapshot.phase = phase;
    if (phase === 'first_half' && (prev === 'pre_match' || prev === 'lineups')) {
      this.recordEvent(
        'neutral',
        'kickoff',
        `The referee blows the whistle — ${this.snapshot.home.clubName} get us underway!`,
      );
      this.snapshot.referee.gesture = 'whistle';
      this.snapshot.referee.gestureTimer = 1.6;
    } else if (phase === 'second_half' && prev === 'halftime') {
      this.resetForKickoff('away');
      this.recordEvent(
        'neutral',
        'kickoff',
        `Second half underway! ${this.snapshot.away.clubName} restart play.`,
      );
    }
  }

  /**
   * Manager tactical update (called via manager delegation/halftime instruction — Owner != Manager preserved at UI/API layer).
   */
  public applyManagerTactics(team: 'home' | 'away', tactics: Partial<ManagerTactics>): void {
    const target = team === 'home' ? this.snapshot.home.tactics : this.snapshot.away.tactics;
    Object.assign(target, tactics);
  }

  /**
   * Advance the simulation by `realDt` seconds.
   * Default match speed scales 90 simulated minutes into ~6–15 real minutes (timeScale ~6x–12x).
   */
  public step(realDt: number, matchClockMultiplier = 8): MatchSnapshot {
    const dt = clamp(realDt, 0.001, 0.05);
    const snap = this.snapshot;

    if (snap.phase !== 'first_half' && snap.phase !== 'second_half') {
      return snap;
    }

    // Slow-motion goal replay pacing
    const effectiveDt = snap.slowMoTimer > 0 ? dt * 0.35 : dt;
    if (snap.slowMoTimer > 0) {
      snap.slowMoTimer = Math.max(0, snap.slowMoTimer - dt);
    }

    // Advance match clock
    snap.clockSeconds += effectiveDt * matchClockMultiplier;
    snap.minute = Math.min(90, Math.floor(snap.clockSeconds / 60));

    if (snap.latestBanner && snap.clockSeconds >= snap.latestBanner.expiresAtSimSec) {
      snap.latestBanner = null;
    }

    if (snap.referee.gestureTimer > 0) {
      snap.referee.gestureTimer = Math.max(0, snap.referee.gestureTimer - effectiveDt);
      if (snap.referee.gestureTimer === 0) snap.referee.gesture = 'none';
    }

    // Half-time transition at 45:00
    if (snap.phase === 'first_half' && snap.clockSeconds >= 2700) {
      snap.clockSeconds = 2700;
      snap.minute = 45;
      snap.phase = 'halftime';
      this.recordEvent(
        'neutral',
        'halftime',
        `Half-time! ${snap.home.shortCode} ${snap.stats.home.goals} – ${snap.stats.away.goals} ${snap.away.shortCode}.`,
      );
      snap.latestBanner = {
        title: 'HALF-TIME STUDIO',
        subtitle: `${snap.home.clubName} ${snap.stats.home.goals} – ${snap.stats.away.goals} ${snap.away.clubName}`,
        accent: 'gold',
        expiresAtSimSec: 2740,
      };
      // Recover modest 7% stamina during the interval
      for (const p of snap.players) {
        p.staminaPct = Math.min(100, p.staminaPct + 7);
      }
      return snap;
    }

    // Full-time transition at 90:00
    if (snap.phase === 'second_half' && snap.clockSeconds >= 5400) {
      snap.clockSeconds = 5400;
      snap.minute = 90;
      snap.phase = 'full_time';
      this.recordEvent(
        'neutral',
        'fulltime',
        `Full-time whistle! Final score: ${snap.home.clubName} ${snap.stats.home.goals} – ${snap.stats.away.goals} ${snap.away.clubName}.`,
      );
      snap.latestBanner = {
        title: 'FULL-TIME',
        subtitle: `${snap.home.shortCode} ${snap.stats.home.goals} – ${snap.stats.away.goals} ${snap.away.shortCode}`,
        accent: 'gold',
        expiresAtSimSec: 9999,
      };
      return snap;
    }

    // Celebration / kickoff pause after goal
    if (this.celebratingTimer > 0) {
      this.celebratingTimer -= effectiveDt;
      this.stepBallPhysics(effectiveDt);
      if (this.celebratingTimer <= 0) {
        const concededTeam = snap.ball.lastTouchTeam === 'home' ? 'away' : 'home';
        this.resetForKickoff(concededTeam);
      }
      this.captureReplayFrame(effectiveDt);
      return snap;
    }

    if (this.varTimer > 0) {
      this.varTimer -= effectiveDt;
      return snap;
    }

    if (this.kickoffResetTimer > 0) {
      this.kickoffResetTimer -= effectiveDt;
      return snap;
    }

    // Possession stat accounting
    const possTeam = this.getPossessingTeam();
    if (possTeam === 'home') snap.stats.home.possessionTicks += 1;
    else if (possTeam === 'away') snap.stats.away.possessionTicks += 1;

    // 1. Update all 22 players' tactical targets, steering, individual stamina & animations
    this.updateAllPlayers(effectiveDt);

    // 2. Ball carrier decisions (pass, through-ball, cross, dribble, shoot) & defensive duels
    this.decisionCooldown -= effectiveDt;
    if (this.decisionCooldown <= 0) {
      this.resolveBallDecisions();
    }

    // 3. Ball physics & boundary / goal / GK save detection
    this.stepBallPhysics(effectiveDt);

    // 4. Referee positioning
    this.updateReferee(effectiveDt);

    // 5. Manager autonomous substitutions & injury management (after minute 58)
    this.evaluateManagerSubstitutions();

    // 6. Update tactical diagnostics (average defensive line height & stamina)
    this.updateDiagnostics();

    // 7. Capture slow-motion replay ring buffer (8 seconds @ 10Hz)
    this.captureReplayFrame(effectiveDt);

    return snap;
  }

  private getPossessingTeam(): 'home' | 'away' | null {
    if (!this.snapshot.ball.ownerId) return null;
    return this.snapshot.ball.ownerId.startsWith('home-') ? 'home' : 'away';
  }

  private getPlayerConfig(player: PitchPlayerState): PitchPlayerConfig {
    return (
      this.configMap.get(player.id) || {
        id: player.id,
        name: player.name,
        shirtNumber: player.shirtNumber,
        role: player.role,
        gsi: player.gsi,
        pace: 76,
        shooting: 72,
        passing: 76,
        dribbling: 75,
        defending: 70,
        stamina: 80,
        skinTone: player.skinTone,
        hairColor: player.hairColor,
        heightMeters: player.heightMeters,
      }
    );
  }

  private updateAllPlayers(dt: number): void {
    const snap = this.snapshot;
    const ball = snap.ball;
    const possTeam = this.getPossessingTeam();
    const ballOwner = ball.ownerId ? snap.players.find((p) => p.id === ball.ownerId) : null;

    // Identify nearest pressing defender for each team
    const nearestPresser = {
      home: this.findNearestOutfield('home', ball.x, ball.z, ball.ownerId),
      away: this.findNearestOutfield('away', ball.x, ball.z, ball.ownerId),
    };

    const secondPresser = {
      home: this.findNearestOutfield('home', ball.x, ball.z, nearestPresser.home?.id ?? null),
      away: this.findNearestOutfield('away', ball.x, ball.z, nearestPresser.away?.id ?? null),
    };

    for (let i = 0; i < snap.players.length; i++) {
      const p = snap.players[i];
      const cfg = this.getPlayerConfig(p);
      const teamSetup = p.team === 'home' ? snap.home : snap.away;
      const tactics = teamSetup.tactics;
      const teamIdx = i % 11;
      const isAttacking = possTeam === p.team;
      const attackDir = p.team === 'home' ? 1 : -1;

      if (p.animTimer > 0) {
        p.animTimer = Math.max(0, p.animTimer - dt);
      }

      // Compute role-intelligent tactical target rather than static formation anchor
      let targetX = p.x;
      let targetZ = p.z;
      let wantSprint = false;

      if (p.role === 'GK') {
        p.tacticalIntent = 'gk_cone';
        const ownGoalX = p.team === 'home' ? 2.2 : PITCH_LENGTH - 2.2;
        const ballDistFromGoal = Math.abs(ball.x - ownGoalX);
        const sweepAdvance = clamp((1 - ballDistFromGoal / 65) * 6.5, 0.8, 7.2);
        targetX = ownGoalX + attackDir * sweepAdvance;
        // Narrow shot cone toward ball Z
        const zPull = clamp((ball.z - PITCH_WIDTH / 2) * 0.24, -GOAL_HALF_WIDTH * 0.88, GOAL_HALF_WIDTH * 0.88);
        targetZ = PITCH_WIDTH / 2 + zPull;
        if (!ball.ownerId && Math.hypot(ball.x - p.x, ball.z - p.z) < 11) {
          targetX = ball.x;
          targetZ = ball.z;
          wantSprint = true;
        }
      } else if (p.hasBall) {
        p.tacticalIntent = 'carry';
        // Carry ball intelligently toward open channels / attacking goal
        const enemyGoalX = p.team === 'home' ? PITCH_LENGTH - 8 : 8;
        const lateralDrift =
          p.role === 'LW'
            ? 14
            : p.role === 'RW'
              ? PITCH_WIDTH - 14
              : PITCH_WIDTH / 2 + Math.sin(snap.clockSeconds * 0.08 + p.shirtNumber) * 12;
        targetX = enemyGoalX;
        targetZ = clamp(p.z * 0.65 + lateralDrift * 0.35, 5, PITCH_WIDTH - 5);
        wantSprint = tactics.tempo > 55 || Math.abs(p.x - enemyGoalX) < 35;
      } else if (!ball.ownerId && (nearestPresser[p.team]?.id === p.id)) {
        // Chase loose ball immediately
        p.tacticalIntent = 'press_ball';
        targetX = ball.x + ball.vx * 0.18;
        targetZ = ball.z + ball.vz * 0.18;
        wantSprint = true;
      } else {
        const slot = FORMATION_ANCHORS[tactics.formation][teamIdx] || { xRatio: 0.5, zRatio: 0.5 };
        // Tactical defensive line height visibly shifts the team block by up to +/-18m!
        const lineShiftM = ((tactics.defensiveLineHeight - 50) / 50) * 16;
        const mentalityShiftM = ((tactics.mentality - 50) / 50) * 11;
        const ballProgress = p.team === 'home' ? ball.x / PITCH_LENGTH : (PITCH_LENGTH - ball.x) / PITCH_LENGTH;

        let baseRatioX = slot.xRatio;
        if (isAttacking) {
          baseRatioX = clamp(slot.xRatio + 0.12 + (tactics.mentality / 100) * 0.1, 0.12, 0.92);
        } else {
          baseRatioX = clamp(slot.xRatio - 0.08 + ((tactics.defensiveLineHeight - 50) / 100) * 0.24, 0.08, 0.72);
        }

        const rawX = baseRatioX * PITCH_LENGTH + lineShiftM * 0.65 + mentalityShiftM * 0.35 + (ballProgress - 0.5) * 18;
        targetX = p.team === 'home' ? rawX : PITCH_LENGTH - rawX;

        // Tactical width stretches wingers & fullbacks to the touchlines or compresses narrow
        const widthFactor = 0.68 + (tactics.width / 100) * 0.58;
        const centeredZ = (slot.zRatio - 0.5) * PITCH_WIDTH * widthFactor;
        const ballZShift = (ball.z - PITCH_WIDTH / 2) * (isAttacking ? 0.28 : 0.42);
        targetZ = PITCH_WIDTH / 2 + centeredZ + ballZShift;

        // ROLE-SPECIFIC OFF-BALL INTELLIGENCE (Not static anchoring!)
        if (isAttacking) {
          if ((p.role === 'LB' || p.role === 'RB') && (tactics.approach === 'wing-play' || tactics.mentality >= 55)) {
            // Overlapping fullback surges past the ball down the flank
            p.tacticalIntent = 'overlap_run';
            targetX = clamp(ball.x + attackDir * 14, 14, PITCH_LENGTH - 10);
            targetZ = p.role === 'LB' ? 5.5 : PITCH_WIDTH - 5.5;
            wantSprint = true;
          } else if (p.role === 'ST') {
            // Striker makes diagonal decoy / in-behind runs off the last defender
            p.tacticalIntent = 'decoy_run';
            const channelOffset = Math.sin(snap.clockSeconds * 0.11 + i) * 13;
            targetX = clamp(ball.x + attackDir * 21, 10, PITCH_LENGTH - 8);
            targetZ = clamp(PITCH_WIDTH / 2 + channelOffset, 12, PITCH_WIDTH - 12);
            wantSprint = Math.abs(ball.x - p.x) < 35;
          } else if (p.role === 'LW' || p.role === 'RW') {
            // Inverted winger attacks half-space or stretches wide
            p.tacticalIntent = 'overlap_run';
            const cutInside =
              tactics.approach === 'tiki-taka'
                ? 0.42
                : tactics.approach === 'possession'
                  ? 0.55
                  : 0.9;
            targetX = clamp(ball.x + attackDir * (tactics.approach === 'tiki-taka' ? 12 : 17), 12, PITCH_LENGTH - 9);
            targetZ =
              p.role === 'LW'
                ? PITCH_WIDTH / 2 - 24 * cutInside
                : PITCH_WIDTH / 2 + 24 * cutInside;
            wantSprint = tactics.approach === 'wing-play' || tactics.approach === 'low-block-counter';
          } else if (p.role === 'CM' || p.role === 'CAM' || p.role === 'CDM') {
            // Support triangle around the ball carrier (tight 9m rondo for tiki-taka, 13m standard)
            p.tacticalIntent = 'support_triangle';
            const triRadius = tactics.approach === 'tiki-taka' ? 9.2 : 13;
            if (ballOwner && Math.hypot(ballOwner.x - p.x, ballOwner.z - p.z) < 28) {
              const angle = (p.role === 'CAM' ? 0.45 : p.role === 'CDM' ? 2.6 : -0.65) * attackDir;
              targetX = clamp(ballOwner.x + Math.cos(angle) * triRadius, 12, PITCH_LENGTH - 12);
              targetZ = clamp(ballOwner.z + Math.sin(angle) * triRadius, 6, PITCH_WIDTH - 6);
            }
          } else {
            p.tacticalIntent = 'hold_line';
          }
        } else {
          // DEFENSIVE PHASE: Pressing traps vs compact low block
          const isPrimaryPresser = nearestPresser[p.team]?.id === p.id;
          const isTriggerSecond =
            secondPresser[p.team]?.id === p.id && tactics.pressingIntensity >= 65;

          if (isPrimaryPresser || isTriggerSecond) {
            p.tacticalIntent = 'press_ball';
            targetX = ball.x - attackDir * (isPrimaryPresser ? 0.8 : 4.5);
            targetZ = ball.z + (isPrimaryPresser ? 0 : (p.z < ball.z ? -4.5 : 4.5));
            wantSprint = tactics.pressingIntensity >= 48 || isPrimaryPresser;
          } else if (p.role === 'CB' || p.role === 'CDM') {
            // Compact defensive line & Zone-14 protection
            p.tacticalIntent = 'hold_line';
            const deepAnchorX =
              p.team === 'home'
                ? clamp(16 + (tactics.defensiveLineHeight / 100) * 32, 14, 52)
                : clamp(PITCH_LENGTH - (16 + (tactics.defensiveLineHeight / 100) * 32), 53, PITCH_LENGTH - 14);
            targetX = p.team === 'home' ? Math.min(deepAnchorX, ball.x - 5) : Math.max(deepAnchorX, ball.x + 5);
          } else {
            // Shadow passing lanes
            p.tacticalIntent = 'mark_channel';
          }
        }
      }

      targetX = clamp(targetX, 2, PITCH_LENGTH - 2);
      targetZ = clamp(targetZ, 2, PITCH_WIDTH - 2);

      // INDIVIDUAL STAMINA & EXHAUSTION PHYSICS (Gap 2 Fix!)
      // Stamina curve drops max speed noticeably once below 65%, sharply below 40%
      const fatigueSpeedMultiplier =
        p.staminaPct >= 65
          ? 1.0
          : p.staminaPct >= 35
            ? 0.78 + ((p.staminaPct - 35) / 30) * 0.22
            : 0.56 + (p.staminaPct / 35) * 0.22;

      const injuryPenalty = p.injured ? 0.52 : 1.0;
      const baseMaxSpeed = (5.8 + (cfg.pace / 100) * 3.5) * fatigueSpeedMultiplier * injuryPenalty;
      const desiredSpeed = wantSprint ? baseMaxSpeed : baseMaxSpeed * 0.64;

      const dx = targetX - p.x;
      const dz = targetZ - p.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.35) {
        const dirX = dx / dist;
        const dirZ = dz / dist;
        const speed = Math.min(desiredSpeed, dist * 3.8);
        // Smooth acceleration/deceleration (prevents robotic snapping)
        const accelBlend = 1 - Math.exp(-7.5 * dt);
        p.vx += (dirX * speed - p.vx) * accelBlend;
        p.vz += (dirZ * speed - p.vz) * accelBlend;
      } else {
        const decelBlend = 1 - Math.exp(-9.0 * dt);
        p.vx *= 1 - decelBlend;
        p.vz *= 1 - decelBlend;
      }

      // Anti-teleport kinematic clamp (max 10.6 m/s physical sprint ceiling)
      const currentSpeed = Math.hypot(p.vx, p.vz);
      if (currentSpeed > 10.6) {
        const scale = 10.6 / currentSpeed;
        p.vx *= scale;
        p.vz *= scale;
      }

      const stepDist = Math.hypot(p.vx * dt, p.vz * dt);
      p.x = clamp(p.x + p.vx * dt, 1.2, PITCH_LENGTH - 1.2);
      p.z = clamp(p.z + p.vz * dt, 1.2, PITCH_WIDTH - 1.2);
      p.distanceCoveredM += stepDist;

      // Burn individual stamina based on actual movement, sprint intensity, pressing, and stamina attribute!
      const isSprinting = currentSpeed > baseMaxSpeed * 0.78 && dist > 1.2;
      if (isSprinting) p.sprintsCount += 1;

      const staminaResistance = 0.6 + (cfg.stamina / 100) * 0.9; // High stamina drains much slower
      const pressingLoad = tactics.pressingIntensity / 100;
      const tempoLoad = tactics.tempo / 100;
      const drainPerSec =
        ((isSprinting ? 0.58 : currentSpeed > 2.0 ? 0.22 : 0.05) *
          (0.75 + pressingLoad * 0.45 + tempoLoad * 0.25)) /
        staminaResistance;
      // Scale drain relative to match progression so 55-stamina players visibly tire by 70'
      p.staminaPct = clamp(p.staminaPct - drainPerSec * dt * 2.35, 8, 100);

      // Smooth facing orientation toward movement or ball
      const lookX = currentSpeed > 0.7 ? p.vx : ball.x - p.x;
      const lookZ = currentSpeed > 0.7 ? p.vz : ball.z - p.z;
      if (Math.hypot(lookX, lookZ) > 0.05) {
        p.facingRad = Math.atan2(lookZ, lookX);
      }

      // Update animation state if no one-shot action animation is active
      if (p.animTimer <= 0) {
        if (p.injured) {
          p.animState = 'injured';
        } else if (p.role === 'GK' && currentSpeed < 1.5) {
          p.animState = 'gk_ready';
        } else if (p.hasBall && currentSpeed > 1.0) {
          p.animState = 'dribble';
        } else if (p.staminaPct < 36 && currentSpeed < 2.2) {
          p.animState = 'exhausted';
        } else if (currentSpeed > 6.4) {
          p.animState = 'sprint';
        } else if (currentSpeed > 4.0) {
          p.animState = 'run';
        } else if (currentSpeed > 1.8) {
          p.animState = 'jog';
        } else if (currentSpeed > 0.4) {
          p.animState = 'walk';
        } else {
          p.animState = 'idle';
        }
      }

      // Keep ball glued cleanly to carrier's feet
      if (p.hasBall) {
        ball.x = p.x + Math.cos(p.facingRad) * 0.65;
        ball.z = p.z + Math.sin(p.facingRad) * 0.65;
        ball.y = BALL_RADIUS;
        ball.vx = p.vx;
        ball.vz = p.vz;
        ball.vy = 0;
      }
    }

    // Soft pairwise separation so players don't stack inside each other
    for (let i = 0; i < snap.players.length; i++) {
      for (let j = i + 1; j < snap.players.length; j++) {
        const a = snap.players[i];
        const b = snap.players[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < 1.35) {
          const push = (1.35 - d) * 0.35;
          const nx = dx / d;
          const nz = dz / d;
          a.x = clamp(a.x - nx * push, 1.2, PITCH_LENGTH - 1.2);
          a.z = clamp(a.z - nz * push, 1.2, PITCH_WIDTH - 1.2);
          b.x = clamp(b.x + nx * push, 1.2, PITCH_LENGTH - 1.2);
          b.z = clamp(b.z + nz * push, 1.2, PITCH_WIDTH - 1.2);
        }
      }
    }
  }

  private resolveBallDecisions(): void {
    const snap = this.snapshot;
    const ball = snap.ball;
    const owner = ball.ownerId ? snap.players.find((p) => p.id === ball.ownerId) : null;

    if (!owner) {
      this.decisionCooldown = 0.12;
      return;
    }

    const ownerCfg = this.getPlayerConfig(owner);
    const teamSetup = owner.team === 'home' ? snap.home : snap.away;
    const tactics = teamSetup.tactics;
    const enemyTeam: 'home' | 'away' = owner.team === 'home' ? 'away' : 'home';
    const enemyGoalX = owner.team === 'home' ? PITCH_LENGTH : 0;
    const distToGoal = Math.hypot(enemyGoalX - owner.x, PITCH_WIDTH / 2 - owner.z);

    // Individual fatigue degrades technical composure & tackle avoidance
    const fatiguePrecision = clamp(0.62 + (owner.staminaPct / 100) * 0.38, 0.58, 1.0);

    // Check immediate defensive tackle duel
    const nearestOpponent = this.findNearestOutfield(enemyTeam, owner.x, owner.z, null);
    if (nearestOpponent) {
      const oppDist = Math.hypot(nearestOpponent.x - owner.x, nearestOpponent.z - owner.z);
      if (oppDist < 2.2) {
        const oppCfg = this.getPlayerConfig(nearestOpponent);
        const oppFatigue = clamp(0.6 + (nearestOpponent.staminaPct / 100) * 0.4, 0.58, 1.0);
        const tackleScore = (oppCfg.defending * oppFatigue) / 100;
        const dribbleScore = (ownerCfg.dribbling * fatiguePrecision) / 100;
        const winProb = clamp(0.32 + (tackleScore - dribbleScore) * 0.55, 0.14, 0.68);

        if (this.rng() < winProb) {
          // Clean tackle won!
          owner.hasBall = false;
          owner.animState = 'disappointed';
          owner.animTimer = 0.7;

          nearestOpponent.hasBall = true;
          nearestOpponent.animState = 'tackle';
          nearestOpponent.animTimer = 0.55;

          ball.ownerId = nearestOpponent.id;
          ball.lastTouchTeam = enemyTeam;
          ball.lastTouchPlayerId = nearestOpponent.id;
          ball.isShot = false;

          snap.stats[enemyTeam].tacklesWon += 1;
          // Track high-press final-third regains for tactical A/B verification
          const inEnemyFinalThird =
            enemyTeam === 'home' ? nearestOpponent.x > PITCH_LENGTH * 0.66 : nearestOpponent.x < PITCH_LENGTH * 0.34;
          if (inEnemyFinalThird) {
            snap.stats[enemyTeam].finalThirdRegains += 1;
          }

          // Rare tactical foul / yellow card
          if (this.rng() < 0.045 && nearestOpponent.yellowCards === 0) {
            nearestOpponent.yellowCards = 1;
            snap.stats[enemyTeam].yellowCards += 1;
            snap.referee.gesture = 'card';
            snap.referee.gestureTimer = 2.0;
            this.recordEvent(
              enemyTeam,
              'yellow_card',
              `Yellow card shown to ${nearestOpponent.name} for a late sliding challenge on ${owner.name}.`,
              nearestOpponent.name,
            );
          } else if (this.rng() < 0.22) {
            this.recordEvent(
              enemyTeam,
              'tackle',
              `Crisp challenge by ${nearestOpponent.name} to dispossess ${owner.name} and launch a counter.`,
              nearestOpponent.name,
            );
          }

          this.decisionCooldown = 0.45;
          return;
        }
      }
    }

    // Decide whether to SHOOT (in range & clear angle)
    const shootRange = owner.role === 'ST' || owner.role === 'CAM' ? 27 : 22;
    if (owner.role !== 'GK' && distToGoal < shootRange) {
      const shootChance = clamp(0.36 + (1 - distToGoal / shootRange) * 0.5, 0.25, 0.85);
      if (this.rng() < shootChance) {
        this.executeShot(owner, ownerCfg, enemyGoalX, distToGoal, fatiguePrecision);
        this.decisionCooldown = 0.55;
        return;
      }
    }

    // Decide whether to PASS vs DRIBBLE based on tactical tempo & philosophy (Tiki-Taka fires rapid 1-2 touch combinations)
    const passProbability =
      owner.role === 'GK'
        ? 0.95
        : clamp(
            0.45 +
              (tactics.approach === 'tiki-taka'
                ? 0.36
                : tactics.approach === 'possession'
                  ? 0.28
                  : 0) +
              (tactics.tempo / 100) * 0.18,
            0.42,
            0.93,
          );

    if (this.rng() < passProbability) {
      const targetMate = this.choosePassTarget(owner, tactics);
      if (targetMate) {
        this.executePass(owner, ownerCfg, targetMate, fatiguePrecision, tactics);
        const baseCool = tactics.approach === 'tiki-taka' ? 0.36 : 0.55;
        this.decisionCooldown = clamp(baseCool - (tactics.tempo / 100) * 0.18, 0.18, 0.58);
        return;
      }
    }

    this.decisionCooldown = 0.35;
  }

  private choosePassTarget(
    owner: PitchPlayerState,
    tactics: ManagerTactics,
  ): PitchPlayerState | null {
    const attackDir = owner.team === 'home' ? 1 : -1;
    const teammates = this.snapshot.players.filter(
      (p) => p.team === owner.team && p.id !== owner.id && p.role !== 'GK',
    );
    let best: PitchPlayerState | null = null;
    let bestScore = -999;

    const maxRange =
      tactics.approach === 'low-block-counter'
        ? 52
        : tactics.approach === 'tiki-taka'
          ? 24
          : 38;
    const idealDist =
      tactics.approach === 'tiki-taka'
        ? 11
        : tactics.approach === 'low-block-counter'
          ? 28
          : 18;

    for (const mate of teammates) {
      const d = Math.hypot(mate.x - owner.x, mate.z - owner.z);
      if (d < 4.2 || d > maxRange) continue;

      const forwardGain = (mate.x - owner.x) * attackDir;
      const directWeight =
        tactics.approach === 'tiki-taka'
          ? 0.28
          : tactics.approach === 'possession'
            ? 0.4
            : tactics.approach === 'low-block-counter'
              ? 1.35
              : 0.95;
      const wideBonus =
        tactics.approach === 'wing-play' && (mate.z < 15 || mate.z > PITCH_WIDTH - 15) ? 10 : 0;
      const freshBonus = (mate.staminaPct - 50) * 0.08;
      const noise = (this.rng() - 0.5) * (tactics.approach === 'tiki-taka' ? 5 : 8);
      const score =
        forwardGain * directWeight +
        wideBonus +
        freshBonus -
        Math.abs(d - idealDist) * (tactics.approach === 'tiki-taka' ? 0.85 : 0.45) +
        noise;
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  private executePass(
    owner: PitchPlayerState,
    ownerCfg: PitchPlayerConfig,
    target: PitchPlayerState,
    fatiguePrecision: number,
    tactics: ManagerTactics,
  ): void {
    const ball = this.snapshot.ball;
    const stats = this.snapshot.stats[owner.team];
    stats.passesAttempted += 1;

    owner.hasBall = false;
    owner.animState = 'pass';
    owner.animTimer = 0.42;

    // Lead target slightly into their run
    const leadScale = tactics.approach === 'low-block-counter' ? 0.58 : 0.42;
    const leadX = clamp(target.x + target.vx * leadScale, 3, PITCH_LENGTH - 3);
    const leadZ = clamp(target.z + target.vz * leadScale, 3, PITCH_WIDTH - 3);
    const dx = leadX - ball.x;
    const dz = leadZ - ball.z;
    const dist = Math.max(1, Math.hypot(dx, dz));

    // Passing error rises as stamina drops; tight tiki-taka triangles receive crisp ground precision
    const tikiBonus = tactics.approach === 'tiki-taka' && dist < 16 ? 0.06 : 0;
    const accuracy = clamp((ownerCfg.passing / 100) * fatiguePrecision + tikiBonus, 0.45, 0.98);
    const spreadRad = (1 - accuracy) * 0.24 * (this.rng() - 0.5);
    const baseAngle = Math.atan2(dz, dx) + spreadRad;
    const speed = clamp(
      12 + dist * 0.42 + (tactics.tempo / 100) * 3 + (tactics.approach === 'low-block-counter' ? 2.5 : 0),
      12,
      27,
    );

    ball.ownerId = null;
    ball.vx = Math.cos(baseAngle) * speed;
    ball.vz = Math.sin(baseAngle) * speed;
    ball.vy = dist > 22 && tactics.approach !== 'tiki-taka' ? clamp(dist * 0.16, 2.2, 6.4) : 0.28;
    ball.spin = (this.rng() - 0.5) * 4;
    ball.isShot = false;
    ball.lastTouchTeam = owner.team;
    ball.lastTouchPlayerId = owner.id;
    owner.facingRad = baseAngle;

    if (dist > 26 && this.rng() < 0.28) {
      this.recordEvent(
        owner.team,
        'pass',
        tactics.approach === 'low-block-counter'
          ? `Rapid counter ball! ${owner.name} launches a direct pass into the stride of ${target.name}.`
          : `${owner.name} switches play diagonally into the stride of ${target.name}.`,
        owner.name,
      );
    } else if (tactics.approach === 'tiki-taka' && dist <= 14 && this.rng() < 0.12) {
      this.recordEvent(
        owner.team,
        'pass',
        `Crisp one-touch triangle from ${owner.name} into ${target.name} through midfield.`,
        owner.name,
      );
    }
  }

  private executeShot(
    owner: PitchPlayerState,
    ownerCfg: PitchPlayerConfig,
    enemyGoalX: number,
    distToGoal: number,
    fatiguePrecision: number,
  ): void {
    const snap = this.snapshot;
    const ball = snap.ball;
    const stats = snap.stats[owner.team];
    stats.shots += 1;

    const xg = clamp(0.46 - distToGoal * 0.014 + (ownerCfg.shooting - 75) * 0.004, 0.03, 0.58);
    stats.xg = Number((stats.xg + xg).toFixed(2));

    owner.hasBall = false;
    owner.animState = 'shoot';
    owner.animTimer = 0.58;

    // Aim for left or right corner of goal with fatigue-affected accuracy
    const cornerOffset = (this.rng() < 0.5 ? -1 : 1) * (1.4 + this.rng() * 1.9);
    const missError = (1 - clamp((ownerCfg.shooting / 100) * fatiguePrecision, 0.45, 0.95)) * 4.5 * (this.rng() - 0.5);
    const targetZ = PITCH_WIDTH / 2 + cornerOffset + missError;

    const dx = enemyGoalX - ball.x;
    const dz = targetZ - ball.z;
    const dist = Math.max(1, Math.hypot(dx, dz));
    const shotSpeed = 24 + (ownerCfg.shooting / 100) * 9;

    ball.ownerId = null;
    ball.vx = (dx / dist) * shotSpeed;
    ball.vz = (dz / dist) * shotSpeed;
    ball.vy = 2.6 + this.rng() * 3.1;
    ball.spin = (this.rng() - 0.5) * 9;
    ball.isShot = true;
    ball.lastTouchTeam = owner.team;
    ball.lastTouchPlayerId = owner.id;
    owner.facingRad = Math.atan2(dz, dx);

    this.recordEvent(
      owner.team,
      'shot',
      `${owner.name} unleashes a fierce strike from ${Math.round(distToGoal)}m (xG ${xg.toFixed(2)})!`,
      owner.name,
      undefined,
      xg,
    );
  }

  private stepBallPhysics(dt: number): void {
    const snap = this.snapshot;
    const ball = snap.ball;
    if (ball.ownerId) return;

    // Integrate ball trajectory + gravity + turf friction
    ball.x += ball.vx * dt;
    ball.z += ball.vz * dt;
    ball.y += ball.vy * dt;

    if (ball.y > BALL_RADIUS) {
      ball.vy -= 14.5 * dt; // Gravity
    }
    if (ball.y <= BALL_RADIUS) {
      ball.y = BALL_RADIUS;
      if (ball.vy < -1.5) {
        ball.vy = -ball.vy * 0.48;
      } else {
        ball.vy = 0;
      }
      const turfDrag = Math.exp(-1.9 * dt);
      ball.vx *= turfDrag;
      ball.vz *= turfDrag;
    } else {
      const airDrag = Math.exp(-0.35 * dt);
      ball.vx *= airDrag;
      ball.vz *= airDrag;
    }

    // Check GOAL or GOAL-LINE OUT
    const inGoalMouth = Math.abs(ball.z - PITCH_WIDTH / 2) <= GOAL_HALF_WIDTH && ball.y <= 2.48;

    if (ball.x >= PITCH_LENGTH) {
      if (inGoalMouth && this.celebratingTimer <= 0) {
        this.scoreGoal('home');
        return;
      }
      // Goal kick or corner
      this.restartFromEndline('away');
      return;
    }

    if (ball.x <= 0) {
      if (inGoalMouth && this.celebratingTimer <= 0) {
        this.scoreGoal('away');
        return;
      }
      this.restartFromEndline('home');
      return;
    }

    // Sideline bounce / throw-in quick restart
    if (ball.z <= 0.4 || ball.z >= PITCH_WIDTH - 0.4) {
      ball.z = clamp(ball.z, 1.5, PITCH_WIDTH - 1.5);
      ball.vz = -ball.vz * 0.4;
      const throwTeam: 'home' | 'away' = ball.lastTouchTeam === 'home' ? 'away' : 'home';
      const nearest = this.findNearestOutfield(throwTeam, ball.x, ball.z, null);
      if (nearest) {
        nearest.x = ball.x;
        nearest.z = ball.z;
        nearest.hasBall = true;
        ball.ownerId = nearest.id;
        ball.isShot = false;
      }
      return;
    }

    // Check goalkeeper reactive dive & save or outfield player reception/interception
    for (const p of snap.players) {
      if (p.id === ball.lastTouchPlayerId && Math.hypot(ball.vx, ball.vz) > 10) continue;
      const d = Math.hypot(p.x - ball.x, p.z - ball.z);

      if (p.role === 'GK' && ball.isShot && p.team !== ball.lastTouchTeam && d < 3.4 && ball.y < 2.6) {
        const gkCfg = this.getPlayerConfig(p);
        const saveProb = clamp(0.46 + (gkCfg.gsi - 75) * 0.015, 0.36, 0.78);
        p.animState = ball.z < p.z ? 'gk_dive_left' : 'gk_dive_right';
        p.animTimer = 0.85;
        if (this.rng() < saveProb) {
          // Goalkeeper save!
          snap.stats[ball.lastTouchTeam].shotsOnTarget += 1;
          snap.stats[p.team].saves += 1;
          ball.isShot = false;
          p.hasBall = true;
          ball.ownerId = p.id;
          ball.lastTouchTeam = p.team;
          ball.lastTouchPlayerId = p.id;
          this.recordEvent(
            p.team,
            'save',
            `Superb reflex dive by ${p.name} to keep out the effort!`,
            p.name,
          );
          return;
        }
      }

      if (d < 1.35 && ball.y < 1.85) {
        const wasTeammatePass = p.team === ball.lastTouchTeam;
        if (wasTeammatePass) {
          snap.stats[p.team].passesCompleted += 1;
        } else {
          snap.stats[p.team].interceptions += 1;
          const inEnemyThird =
            p.team === 'home' ? p.x > PITCH_LENGTH * 0.66 : p.x < PITCH_LENGTH * 0.34;
          if (inEnemyThird) snap.stats[p.team].finalThirdRegains += 1;
          if (this.rng() < 0.25) {
            this.recordEvent(
              p.team,
              'interception',
              `${p.name} reads the passing lane and intercepts cleanly.`,
              p.name,
            );
          }
        }
        p.hasBall = true;
        ball.ownerId = p.id;
        ball.lastTouchTeam = p.team;
        ball.lastTouchPlayerId = p.id;
        ball.isShot = false;
        this.decisionCooldown = 0.28;
        return;
      }
    }
  }

  private scoreGoal(scoringTeam: 'home' | 'away'): void {
    const snap = this.snapshot;
    const scorer =
      snap.players.find((p) => p.id === snap.ball.lastTouchPlayerId) ||
      snap.players.find((p) => p.team === scoringTeam && p.role === 'ST')!;

    snap.stats[scoringTeam].goals += 1;
    snap.stats[scoringTeam].shotsOnTarget += 1;
    snap.ball.vx *= 0.12;
    snap.ball.vz *= 0.12;
    snap.ball.x = scoringTeam === 'home' ? PITCH_LENGTH + 0.9 : -0.9;
    snap.ball.isShot = false;
    snap.ball.ownerId = null;

    // Trigger celebrations & disappointment animations + TV slow-motion highlight
    for (const p of snap.players) {
      p.hasBall = false;
      if (p.team === scoringTeam) {
        p.animState = 'celebrate';
        p.animTimer = 2.6;
      } else {
        p.animState = 'disappointed';
        p.animTimer = 2.4;
      }
    }

    snap.referee.gesture = 'goal';
    snap.referee.gestureTimer = 2.6;
    snap.slowMoTimer = 2.2;
    this.celebratingTimer = 2.5;

    const clubName = scoringTeam === 'home' ? snap.home.clubName : snap.away.clubName;
    this.recordEvent(
      scoringTeam,
      'goal',
      `GOAL! ${scorer.name} finishes clinically for ${clubName}! (${snap.home.shortCode} ${snap.stats.home.goals} – ${snap.stats.away.goals} ${snap.away.shortCode})`,
      scorer.name,
    );

    snap.latestBanner = {
      title: `GOAL · ${clubName.toUpperCase()}`,
      subtitle: `${scorer.name} (${snap.minute}') · ${snap.home.shortCode} ${snap.stats.home.goals} – ${snap.stats.away.goals} ${snap.away.shortCode}`,
      accent: 'emerald',
      expiresAtSimSec: snap.clockSeconds + 42,
    };
  }

  private restartFromEndline(defendingTeam: 'home' | 'away'): void {
    const snap = this.snapshot;
    const gk = snap.players.find((p) => p.team === defendingTeam && p.role === 'GK')!;
    for (const p of snap.players) p.hasBall = false;
    gk.x = defendingTeam === 'home' ? 5.5 : PITCH_LENGTH - 5.5;
    gk.z = PITCH_WIDTH / 2;
    gk.hasBall = true;
    snap.ball.x = gk.x;
    snap.ball.z = gk.z;
    snap.ball.y = BALL_RADIUS;
    snap.ball.vx = 0;
    snap.ball.vy = 0;
    snap.ball.vz = 0;
    snap.ball.ownerId = gk.id;
    snap.ball.lastTouchTeam = defendingTeam;
    snap.ball.lastTouchPlayerId = gk.id;
    snap.ball.isShot = false;
    this.decisionCooldown = 0.5;
  }

  private resetForKickoff(kickoffTeam: 'home' | 'away'): void {
    const snap = this.snapshot;
    for (const p of snap.players) {
      p.hasBall = false;
      p.vx = 0;
      p.vz = 0;
      p.animTimer = 0;
      const setup = p.team === 'home' ? snap.home : snap.away;
      const idx = snap.players.filter((x) => x.team === p.team).indexOf(p);
      const slot = FORMATION_ANCHORS[setup.tactics.formation][idx] || { xRatio: 0.4, zRatio: 0.5 };
      const halfX = Math.min(slot.xRatio * 0.68, 0.47) * PITCH_LENGTH;
      p.x = p.team === 'home' ? halfX : PITCH_LENGTH - halfX;
      p.z = slot.zRatio * PITCH_WIDTH;
      p.facingRad = p.team === 'home' ? 0 : Math.PI;
    }
    const taker = snap.players.find((p) => p.team === kickoffTeam && p.role === 'ST') || snap.players[9];
    taker.x = PITCH_LENGTH / 2 + (kickoffTeam === 'home' ? -0.5 : 0.5);
    taker.z = PITCH_WIDTH / 2;
    taker.hasBall = true;
    snap.ball.x = PITCH_LENGTH / 2;
    snap.ball.y = BALL_RADIUS;
    snap.ball.z = PITCH_WIDTH / 2;
    snap.ball.vx = 0;
    snap.ball.vy = 0;
    snap.ball.vz = 0;
    snap.ball.ownerId = taker.id;
    snap.ball.lastTouchTeam = kickoffTeam;
    snap.ball.lastTouchPlayerId = taker.id;
    snap.ball.isShot = false;
    this.kickoffResetTimer = 0.35;
  }

  private updateReferee(dt: number): void {
    const ref = this.snapshot.referee;
    const targetX = clamp(this.snapshot.ball.x - 7, 12, PITCH_LENGTH - 12);
    const targetZ = clamp(
      this.snapshot.ball.z + (this.snapshot.ball.z > PITCH_WIDTH / 2 ? -10 : 10),
      8,
      PITCH_WIDTH - 8,
    );
    const blend = 1 - Math.exp(-3.2 * dt);
    ref.x += (targetX - ref.x) * blend;
    ref.z += (targetZ - ref.z) * blend;
    ref.facingRad = Math.atan2(this.snapshot.ball.z - ref.z, this.snapshot.ball.x - ref.x);
  }

  private evaluateManagerSubstitutions(): void {
    const snap = this.snapshot;
    if (snap.minute < 58) return;
    for (const team of ['home', 'away'] as const) {
      if (snap.stats[team].substitutionsUsed >= 3) continue;
      const setup = team === 'home' ? snap.home : snap.away;
      const tiredPlayer = snap.players
        .filter((p) => p.team === team && p.role !== 'GK' && !p.hasBall && p.staminaPct < 48)
        .sort((a, b) => a.staminaPct - b.staminaPct)[0];
      if (!tiredPlayer) continue;

      const freshSub = setup.bench.find((b) => !this.usedBenchIds[team].has(b.id));
      if (!freshSub) continue;

      this.usedBenchIds[team].add(freshSub.id);
      const oldName = tiredPlayer.name;
      const newId = `${team}-${freshSub.id}`;
      this.configMap.set(newId, freshSub);
      tiredPlayer.id = newId;
      tiredPlayer.name = freshSub.name;
      tiredPlayer.shirtNumber = freshSub.shirtNumber;
      tiredPlayer.gsi = freshSub.gsi;
      tiredPlayer.staminaPct = 100; // Fresh legs!
      tiredPlayer.isSubstitute = true;
      tiredPlayer.injured = false;
      tiredPlayer.skinTone = freshSub.skinTone;
      tiredPlayer.hairColor = freshSub.hairColor;
      tiredPlayer.animState = 'jog';

      snap.stats[team].substitutionsUsed += 1;
      this.recordEvent(
        team,
        'substitution',
        `${setup.managerName} brings on fresh legs: ${freshSub.name} (#${freshSub.shirtNumber}) replaces ${oldName}.`,
        freshSub.name,
      );
      snap.latestBanner = {
        title: `SUBSTITUTION · ${setup.shortCode}`,
        subtitle: `IN: ${freshSub.name} (100% FIT) · OUT: ${oldName}`,
        accent: 'info',
        expiresAtSimSec: snap.clockSeconds + 26,
      };
    }
  }

  private updateDiagnostics(): void {
    const snap = this.snapshot;
    for (const team of ['home', 'away'] as const) {
      const teamPlayers = snap.players.filter((p) => p.team === team);
      const avgStam =
        teamPlayers.reduce((sum, p) => sum + p.staminaPct, 0) / Math.max(1, teamPlayers.length);
      snap.stats[team].avgStaminaPct = Math.round(avgStam);

      const defenders = teamPlayers.filter((p) => p.role === 'CB' || p.role === 'LB' || p.role === 'RB');
      if (defenders.length > 0) {
        const defX =
          defenders.reduce(
            (sum, d) => sum + (team === 'home' ? d.x : PITCH_LENGTH - d.x),
            0,
          ) / defenders.length;
        this.defLineSamples[team].push(defX);
        if (this.defLineSamples[team].length > 180) this.defLineSamples[team].shift();
        const avgLine =
          this.defLineSamples[team].reduce((a, b) => a + b, 0) / this.defLineSamples[team].length;
        snap.stats[team].avgDefensiveLineX = Number(avgLine.toFixed(1));
      }
    }
  }

  private captureReplayFrame(dt: number): void {
    this.replaySampleAccum += dt;
    if (this.replaySampleAccum < 0.1) return;
    this.replaySampleAccum = 0;

    const snap = this.snapshot;
    const frame: MatchReplayFrame = {
      clockSeconds: snap.clockSeconds,
      ball: { x: snap.ball.x, y: snap.ball.y, z: snap.ball.z },
      players: snap.players.map((p) => ({
        id: p.id,
        team: p.team,
        x: p.x,
        z: p.z,
        facingRad: p.facingRad,
        animState: p.animState,
        staminaPct: p.staminaPct,
      })),
    };
    snap.replayBuffer.push(frame);
    if (snap.replayBuffer.length > 80) {
      snap.replayBuffer.shift();
    }
  }

  private findNearestOutfield(
    team: 'home' | 'away',
    x: number,
    z: number,
    excludeId: string | null,
  ): PitchPlayerState | null {
    let best: PitchPlayerState | null = null;
    let bestDist = Infinity;
    for (const p of this.snapshot.players) {
      if (p.team !== team || p.role === 'GK' || p.id === excludeId) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  private recordEvent(
    team: 'home' | 'away' | 'neutral',
    type: MatchEventRecord['type'],
    commentary: string,
    playerName?: string,
    assistName?: string,
    xg?: number,
  ): void {
    const snap = this.snapshot;
    snap.events.unshift({
      id: `evt-${this.eventSeq++}`,
      minute: snap.minute,
      second: Math.floor(snap.clockSeconds % 60),
      team,
      type,
      playerName,
      assistName,
      commentary,
      xg,
      ballX: snap.ball.x,
      ballZ: snap.ball.z,
    });
    if (snap.events.length > 80) {
      snap.events.pop();
    }
  }
}
