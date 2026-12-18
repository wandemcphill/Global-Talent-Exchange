import {
  BallState,
  FormationCode,
  ManagerTactics,
  MatchEventRecord,
  MatchPhase,
  MatchReplayFrame,
  MatchSnapshot,
  MatchXgKeyMoment,
  MatchXgMinutePoint,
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
    redCards: 0,
    offsideGoals: 0,
    missedChances: 0,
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
  private offsideDisallowedTimer = 0;
  private pendingOffside: { team: 'home' | 'away'; lineX: number; attackerId: string; expiresAt: number } | null = null;
  private replaySampleAccum = 0;
  private eventSeq = 1;
  private defLineSamples = { home: [] as number[], away: [] as number[] };
  private usedBenchIds = { home: new Set<string>(), away: new Set<string>() };
  private lastTimelineMinute = 0;
  private minuteHomePressure = 0;
  private minuteAwayPressure = 0;
  private pendingShotMoment: { id: string; minute: number; team: 'home' | 'away'; xg: number } | null = null;
  private shotCooldownByTeam = { home: 0, away: 0 };
  private lastShotOriginDist = 18;
  private pendingPenalty: { team: 'home' | 'away'; takerId: string; timer: number } | null = null;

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
      offsideLineX: null,
      replayBuffer: [],
      xgTimeline: [
        {
          minute: 0,
          homeCumulativeXg: 0,
          awayCumulativeXg: 0,
          momentumShift: 0,
          homeGoals: 0,
          awayGoals: 0,
        },
      ],
      xgKeyMoments: [],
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
    if (snap.minute > this.lastTimelineMinute) {
      this.rollXgTimelineToMinute(snap.minute);
    }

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
      if (snap.minute > this.lastTimelineMinute) {
        this.rollXgTimelineToMinute(snap.minute);
      }
      this.syncCurrentXgTimelinePoint();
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
      if (snap.minute > this.lastTimelineMinute) {
        this.rollXgTimelineToMinute(snap.minute);
      }
      this.syncCurrentXgTimelinePoint();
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

    if (this.pendingOffside && snap.clockSeconds > this.pendingOffside.expiresAt) {
      this.pendingOffside = null;
    }

    if (this.offsideDisallowedTimer > 0) {
      this.offsideDisallowedTimer -= effectiveDt;
      this.stepBallPhysics(effectiveDt);
      if (this.offsideDisallowedTimer <= 0) {
        const defTeam: 'home' | 'away' = snap.ball.lastTouchTeam === 'home' ? 'away' : 'home';
        snap.offsideLineX = null;
        this.restartFromEndline(defTeam);
      }
      this.captureReplayFrame(effectiveDt);
      return snap;
    }

    if (this.varTimer > 0) {
      this.varTimer -= effectiveDt;
      this.captureReplayFrame(effectiveDt);
      return snap;
    }

    if (this.kickoffResetTimer > 0) {
      this.kickoffResetTimer -= effectiveDt;
      return snap;
    }

    // Countdown team shot cooldowns for realistic multi-pass buildup between open-play chances
    if (this.shotCooldownByTeam.home > 0) {
      this.shotCooldownByTeam.home = Math.max(0, this.shotCooldownByTeam.home - effectiveDt);
    }
    if (this.shotCooldownByTeam.away > 0) {
      this.shotCooldownByTeam.away = Math.max(0, this.shotCooldownByTeam.away - effectiveDt);
    }

    // Execute staged penalty kick after brief spot setup pause
    if (this.pendingPenalty) {
      this.pendingPenalty.timer -= effectiveDt;
      if (this.pendingPenalty.timer <= 0) {
        const pen = this.pendingPenalty;
        this.pendingPenalty = null;
        this.executePenaltyKick(pen.team, pen.takerId);
      }
      this.captureReplayFrame(effectiveDt);
      this.syncCurrentXgTimelinePoint();
      return snap;
    }

    // Possession stat accounting + territorial momentum accumulation
    const possTeam = this.getPossessingTeam();
    if (possTeam === 'home') {
      snap.stats.home.possessionTicks += 1;
      const zoneWeight =
        snap.ball.x > PITCH_LENGTH * 0.66 ? 2.1 : snap.ball.x > PITCH_LENGTH * 0.5 ? 1.35 : 0.9;
      this.minuteHomePressure += zoneWeight;
    } else if (possTeam === 'away') {
      snap.stats.away.possessionTicks += 1;
      const zoneWeight =
        snap.ball.x < PITCH_LENGTH * 0.34 ? 2.1 : snap.ball.x < PITCH_LENGTH * 0.5 ? 1.35 : 0.9;
      this.minuteAwayPressure += zoneWeight;
    }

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

    // 8. Sync authoritative minute-by-minute xG & momentum timeline
    this.syncCurrentXgTimelinePoint();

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

    const getLastDefLineX = (defTeam: 'home' | 'away'): number => {
      const xs = snap.players
        .filter((pl) => pl.team === defTeam && !pl.sentOff)
        .map((pl) => pl.x)
        .sort((a, b) => (defTeam === 'home' ? a - b : b - a));
      return xs[1] ?? (defTeam === 'home' ? 22 : PITCH_LENGTH - 22);
    };
    const awayLastDefX = getLastDefLineX('away');
    const homeLastDefX = getLastDefLineX('home');

    for (let i = 0; i < snap.players.length; i++) {
      const p = snap.players[i];
      if (p.sentOff) {
        // Sent-off player walks off toward nearest touchline and stops outside play
        const exitZ = p.z < PITCH_WIDTH / 2 ? -1.2 : PITCH_WIDTH + 1.2;
        if (Math.abs(p.z - exitZ) > 0.4) {
          const dirZ = exitZ > p.z ? 1 : -1;
          p.vz = dirZ * 2.4;
          p.vx = 0;
          p.z += p.vz * dt;
          p.facingRad = Math.atan2(dirZ, 0);
          p.animState = 'walk';
        } else {
          p.vx = 0;
          p.vz = 0;
          p.animState = 'idle';
        }
        p.hasBall = false;
        continue;
      }

      const cfg = this.getPlayerConfig(p);
      const teamSetup = p.team === 'home' ? snap.home : snap.away;
      const tactics = teamSetup.tactics;
      const teamIdx = i % 11;
      const isAttacking = possTeam === p.team;
      const attackDir = p.team === 'home' ? 1 : -1;
      const oppLastDefX = p.team === 'home' ? awayLastDefX : homeLastDefX;

      if (p.animTimer > 0) {
        p.animTimer = Math.max(0, p.animTimer - dt);
      }

      // Compute role-intelligent tactical target rather than static formation anchor
      let targetX = p.x;
      let targetZ = p.z;
      let wantSprint = false;

      if (p.role === 'GK') {
        p.tacticalIntent = 'gk_cone';
        const ownGoalX = p.team === 'home' ? 1.8 : PITCH_LENGTH - 1.8;
        const ballDistFromGoal = Math.abs(ball.x - ownGoalX);
        // Stay anchored inside the 6-yard box when defending shots, sweeping out moderately on breaks
        const sweepAdvance = clamp((1 - ballDistFromGoal / 68) * 3.8, 0.4, 4.4);
        targetX = ownGoalX + attackDir * sweepAdvance;
        // Narrow shot cone toward ball Z across the 7.32m goal frame
        const zPull = clamp((ball.z - PITCH_WIDTH / 2) * 0.28, -GOAL_HALF_WIDTH * 0.85, GOAL_HALF_WIDTH * 0.85);
        targetZ = PITCH_WIDTH / 2 + zPull;
        if (!ball.ownerId && !ball.isShot && Math.hypot(ball.x - p.x, ball.z - p.z) < 9.5) {
          targetX = ball.x;
          targetZ = ball.z;
          wantSprint = true;
        }
      } else if (p.hasBall) {
        const throughOnGoal = this.isThroughOnGoal(p);
        p.tacticalIntent = throughOnGoal ? 'breakaway_drive' : 'carry';
        // Carry ball intelligently toward open channels / attacking goal
        const enemyGoalX = p.team === 'home' ? PITCH_LENGTH - 5.5 : 5.5;
        if (throughOnGoal) {
          // Clean through on goal: sprint straight at the goal mouth — NEVER drift sideways or turn back!
          targetX = enemyGoalX;
          targetZ = clamp(PITCH_WIDTH / 2 + (p.z - PITCH_WIDTH / 2) * 0.2, PITCH_WIDTH / 2 - 4, PITCH_WIDTH / 2 + 4);
          wantSprint = true;
        } else {
          const lateralDrift =
            p.role === 'LW'
              ? 14
              : p.role === 'RW'
                ? PITCH_WIDTH - 14
                : PITCH_WIDTH / 2 + Math.sin(snap.clockSeconds * 0.08 + p.shirtNumber) * 12;
          targetX = p.team === 'home' ? PITCH_LENGTH - 8 : 8;
          targetZ = clamp(p.z * 0.65 + lateralDrift * 0.35, 5, PITCH_WIDTH - 5);
          wantSprint = tactics.tempo > 55 || Math.abs(p.x - targetX) < 35;
        }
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
          const counterPush = tactics.approach === 'low-block-counter' ? 0.16 : 0;
          baseRatioX = clamp(
            slot.xRatio + 0.12 + counterPush + (tactics.mentality / 100) * 0.1,
            0.12,
            0.92,
          );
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
            // Striker times runs intelligently on the shoulder of the last defender (no camping 12m offside!)
            p.tacticalIntent = 'decoy_run';
            const channelOffset = Math.sin(snap.clockSeconds * 0.14 + i) * 11;
            const onShoulderX =
              p.team === 'home'
                ? Math.min(ball.x + 21, oppLastDefX - 0.6)
                : Math.max(ball.x - 21, oppLastDefX + 0.6);
            // Occasionally darts marginally beyond line to create real offside danger
            const dartBonus = Math.sin(snap.clockSeconds * 0.42 + i * 2) > 0.74 ? attackDir * 2.5 : 0;
            targetX = clamp(onShoulderX + dartBonus, 10, PITCH_LENGTH - 8);
            targetZ = clamp(PITCH_WIDTH / 2 + channelOffset, 12, PITCH_WIDTH - 12);
            wantSprint = Math.abs(ball.x - p.x) < 35;
          } else if (p.role === 'LW' || p.role === 'RW') {
            // Inverted winger attacks half-space or stretches wide without camping offside
            p.tacticalIntent = 'overlap_run';
            const cutInside =
              tactics.approach === 'tiki-taka'
                ? 0.42
                : tactics.approach === 'possession'
                  ? 0.55
                  : 0.9;
            const rawWingX = ball.x + attackDir * (tactics.approach === 'tiki-taka' ? 12 : 17);
            targetX = clamp(
              p.team === 'home'
                ? Math.min(rawWingX, oppLastDefX - 0.4)
                : Math.max(rawWingX, oppLastDefX + 0.4),
              12,
              PITCH_LENGTH - 9,
            );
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

      // Lock movement during active goalkeeper dives, falls, tackles so players don't skate mid-action
      const isActionLocked =
        p.animTimer > 0 &&
        (p.animState === 'gk_dive_left' ||
          p.animState === 'gk_dive_right' ||
          p.animState === 'gk_miss' ||
          p.animState === 'gk_catch' ||
          p.animState === 'fall' ||
          p.animState === 'tackle');

      if (isActionLocked) {
        const lockDrag = Math.exp(-9.0 * dt);
        p.vx *= lockDrag;
        p.vz *= lockDrag;
      } else if (dist > 0.35) {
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
      // Scale drain relative to 90' match progression (~75-86% at 30', ~48-70% at 60', subs trigger naturally)
      p.staminaPct = clamp(p.staminaPct - drainPerSec * dt * 0.88, 12, 100);

      // Smooth facing orientation: lock during dives/shots/tackles/falls; backpedal defenders face the ball
      const moveAngle = Math.atan2(p.vz, p.vx);
      const ballAngle = Math.atan2(ball.z - p.z, ball.x - p.x);
      const isBackpedaling =
        !p.hasBall &&
        !isAttacking &&
        currentSpeed > 1.2 &&
        Math.hypot(ball.x - p.x, ball.z - p.z) < 22 &&
        Math.cos(moveAngle - ballAngle) < -0.2;

      const isKickOrDiveLocked =
        p.animTimer > 0 &&
        (isActionLocked ||
          p.animState === 'shoot' ||
          p.animState === 'chip_shot' ||
          p.animState === 'pass');

      if (!isKickOrDiveLocked) {
        if (isBackpedaling) {
          p.facingRad = ballAngle;
        } else {
          const lookX = currentSpeed > 0.7 ? p.vx : ball.x - p.x;
          const lookZ = currentSpeed > 0.7 ? p.vz : ball.z - p.z;
          if (Math.hypot(lookX, lookZ) > 0.05) {
            p.facingRad = Math.atan2(lookZ, lookX);
          }
        }
      }

      // Update animation state if no one-shot action animation is active
      if (p.animTimer <= 0) {
        if (p.injured) {
          p.animState = 'hurt';
        } else if (p.role === 'GK' && currentSpeed < 1.5) {
          p.animState = 'gk_ready';
        } else if (p.hasBall && currentSpeed > 1.0) {
          p.animState = 'dribble';
        } else if (isBackpedaling) {
          p.animState = 'jog_back';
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

      // Keep ball naturally stride-coupled ahead of carrier's boots during dribbling
      if (p.hasBall) {
        const dribbleTouchOffset =
          currentSpeed > 1.2
            ? 0.58 + Math.abs(Math.sin(snap.clockSeconds * 5.2 + i)) * 0.3
            : 0.56;
        ball.x = p.x + Math.cos(p.facingRad) * dribbleTouchOffset;
        ball.z = p.z + Math.sin(p.facingRad) * dribbleTouchOffset;
        ball.y = BALL_RADIUS;
        ball.vx = p.vx;
        ball.vz = p.vz;
        ball.vy = 0;
      }
    }

    // Soft pairwise separation so players don't stack inside each other
    for (let i = 0; i < snap.players.length; i++) {
      const a = snap.players[i];
      if (a.sentOff) continue;
      for (let j = i + 1; j < snap.players.length; j++) {
        const b = snap.players[j];
        if (b.sentOff) continue;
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
          // Victim reacts cleanly to the challenge
          owner.hasBall = false;
          nearestOpponent.animState = 'tackle';
          nearestOpponent.animTimer = 0.65;

          const foulRoll = this.rng();
          const teamReds = snap.stats[enemyTeam].redCards;
          const totalReds = snap.stats.home.redCards + snap.stats.away.redCards;
          const canSendOff = teamReds < 1 && totalReds < 2 && !nearestOpponent.redCarded;
          const isSecondYellow = canSendOff && nearestOpponent.yellowCards === 1 && foulRoll < 0.018;
          const isStraightRed = canSendOff && !isSecondYellow && foulRoll < 0.0022;
          const isYellow = !isSecondYellow && !isStraightRed && foulRoll < 0.024 && nearestOpponent.yellowCards === 0;

          const inEnemyBox =
            (owner.team === 'home' ? owner.x >= PITCH_LENGTH - 16.5 : owner.x <= 16.5) &&
            Math.abs(owner.z - PITCH_WIDTH / 2) <= 20.16;

          if (inEnemyBox && (isYellow || isStraightRed || foulRoll < 0.036) && !this.pendingPenalty) {
            // Award a genuine Penalty Kick for a foul inside the 18-yard box!
            if (isStraightRed || isSecondYellow) {
              nearestOpponent.redCarded = true;
              nearestOpponent.sentOff = true;
              snap.stats[enemyTeam].redCards += 1;
            } else if (isYellow && nearestOpponent.yellowCards === 0) {
              nearestOpponent.yellowCards = 1;
              snap.stats[enemyTeam].yellowCards += 1;
            }
            this.stagePenaltyKick(owner.team, owner, nearestOpponent);
            this.decisionCooldown = 0.8;
            return;
          }

          if (isStraightRed || isSecondYellow) {
            // Dramatic red card send-off!
            nearestOpponent.redCarded = true;
            nearestOpponent.sentOff = true;
            nearestOpponent.hasBall = false;
            nearestOpponent.animState = 'disappointed';
            nearestOpponent.animTimer = 2.6;
            snap.stats[enemyTeam].redCards += 1;
            if (isSecondYellow) snap.stats[enemyTeam].yellowCards += 1;

            // Victim falls hard and lies hurt
            owner.animState = 'fall';
            owner.animTimer = 1.6;
            owner.hasBall = true;
            ball.ownerId = owner.id;
            ball.lastTouchTeam = owner.team;
            ball.lastTouchPlayerId = owner.id;

            snap.referee.gesture = 'red_card';
            snap.referee.gestureTimer = 3.0;
            this.varTimer = 2.2;
            const redClub = enemyTeam === 'home' ? snap.home.clubName : snap.away.clubName;
            this.recordEvent(
              enemyTeam,
              'red_card',
              isSecondYellow
                ? `SECOND YELLOW — RED CARD! ${nearestOpponent.name} is sent off for a cynical foul on ${owner.name}! ${redClub} are down to 10 men.`
                : `STRAIGHT RED CARD! Reckless lunge by ${nearestOpponent.name} wipes out ${owner.name}! Referee shows the red card immediately.`,
              nearestOpponent.name,
            );
            snap.latestBanner = {
              title: `RED CARD · ${redClub.toUpperCase()}`,
              subtitle: `${nearestOpponent.name} (${snap.minute}') sent off · Down to 10 men`,
              accent: 'danger',
              expiresAtSimSec: snap.clockSeconds + 45,
            };
          } else if (isYellow) {
            owner.animState = 'fall';
            owner.animTimer = 1.1;
            owner.hasBall = true;
            ball.ownerId = owner.id;
            nearestOpponent.yellowCards = 1;
            snap.stats[enemyTeam].yellowCards += 1;
            snap.referee.gesture = 'card';
            snap.referee.gestureTimer = 2.2;
            this.recordEvent(
              enemyTeam,
              'yellow_card',
              `Yellow card shown to ${nearestOpponent.name} for a late sliding challenge on ${owner.name}.`,
              nearestOpponent.name,
            );
          } else {
            owner.animState = this.rng() < 0.45 ? 'fall' : 'disappointed';
            owner.animTimer = 0.75;
            nearestOpponent.hasBall = true;
            ball.ownerId = nearestOpponent.id;
            ball.lastTouchTeam = enemyTeam;
            ball.lastTouchPlayerId = nearestOpponent.id;
            ball.isShot = false;
            snap.stats[enemyTeam].tacklesWon += 1;
            const inEnemyFinalThird =
              enemyTeam === 'home' ? nearestOpponent.x > PITCH_LENGTH * 0.66 : nearestOpponent.x < PITCH_LENGTH * 0.34;
            if (inEnemyFinalThird) {
              snap.stats[enemyTeam].finalThirdRegains += 1;
            }
            if (this.rng() < 0.22) {
              this.recordEvent(
                enemyTeam,
                'tackle',
                `Crisp challenge by ${nearestOpponent.name} to dispossess ${owner.name} and launch a counter.`,
                nearestOpponent.name,
              );
            }
          }

          this.decisionCooldown = 0.5;
          return;
        }
      }
    }

    const throughOnGoal = this.isThroughOnGoal(owner);
    const enemyGk = snap.players.find((p) => p.team === enemyTeam && p.role === 'GK');
    const distToGk = enemyGk ? Math.hypot(enemyGk.x - owner.x, enemyGk.z - owner.z) : 99;
    const distToNearestDef = nearestOpponent
      ? Math.hypot(nearestOpponent.x - owner.x, nearestOpponent.z - owner.z)
      : 99;

    // Through on goal: drive straight into the box & finish decisively — NEVER turn back or pass back!
    if (throughOnGoal) {
      if (distToGoal < 21 || (distToGoal < 26 && (distToGk < 6.0 || distToNearestDef < 4.5))) {
        this.executeShot(owner, ownerCfg, enemyGoalX, distToGoal, fatiguePrecision);
        this.shotCooldownByTeam[owner.team] = 16 + this.rng() * 12;
        this.decisionCooldown = 0.65;
        return;
      }
      // Only allow a rare square tap-in pass inside the penalty box to an open teammate ahead/level
      if (distToGoal < 16 && this.rng() < 0.14) {
        const squareMate = this.choosePassTarget(owner, tactics, { forbidBackward: true, distToGoal });
        if (squareMate) {
          this.executePass(owner, ownerCfg, squareMate, fatiguePrecision, tactics);
          this.decisionCooldown = 0.32;
          return;
        }
      }
      // Otherwise keep sprinting straight at goal!
      this.decisionCooldown = 0.18;
      return;
    }

    // Decide whether to SHOOT (realistic shooting corridor, angle gating & build-up cooldown)
    const shootRange =
      owner.role === 'ST' || owner.role === 'CAM' || owner.role === 'LW' || owner.role === 'RW'
        ? 26
        : 22;
    const lateralAngleOffset = Math.abs(owner.z - PITCH_WIDTH / 2);
    const hasReasonableAngle = lateralAngleOffset < 18.5 || distToGoal < 15;
    if (
      owner.role !== 'GK' &&
      this.shotCooldownByTeam[owner.team] <= 0 &&
      distToGoal < shootRange &&
      hasReasonableAngle
    ) {
      const defenderPressurePenalty = distToNearestDef < 2.6 ? 0.58 : distToNearestDef < 4.5 ? 0.84 : 1.0;
      const anglePenalty = clamp(1 - (lateralAngleOffset / 25) * 0.38, 0.52, 1.0);
      const rawShootChance = clamp(0.24 + (1 - distToGoal / shootRange) * 0.34, 0.18, 0.54);
      const shootChance = rawShootChance * defenderPressurePenalty * anglePenalty;
      if (this.rng() < shootChance) {
        this.executeShot(owner, ownerCfg, enemyGoalX, distToGoal, fatiguePrecision);
        this.shotCooldownByTeam[owner.team] = 7.5 + this.rng() * 7.5;
        this.decisionCooldown = 0.62;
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
      const targetMate = this.choosePassTarget(owner, tactics, { distToGoal });
      if (targetMate) {
        this.executePass(owner, ownerCfg, targetMate, fatiguePrecision, tactics);
        const baseCool = tactics.approach === 'tiki-taka' ? 0.26 : 0.56;
        this.decisionCooldown = clamp(baseCool - (tactics.tempo / 100) * 0.16, 0.14, 0.58);
        return;
      }
    }

    this.decisionCooldown = 0.35;
  }

  /**
   * Detects a clean breakaway / through-on-goal situation:
   * attacker in the opposing half within 36m of goal with at most 1 non-GK opponent closer to goal.
   */
  public isThroughOnGoal(owner: PitchPlayerState): boolean {
    if (owner.role === 'GK' || owner.sentOff) return false;
    const attackDir = owner.team === 'home' ? 1 : -1;
    const enemyTeam: 'home' | 'away' = owner.team === 'home' ? 'away' : 'home';
    const enemyGoalX = owner.team === 'home' ? PITCH_LENGTH : 0;
    const distToGoal = Math.hypot(enemyGoalX - owner.x, PITCH_WIDTH / 2 - owner.z);
    const inOppHalf = owner.team === 'home' ? owner.x > PITCH_LENGTH * 0.5 : owner.x < PITCH_LENGTH * 0.5;
    if (!inOppHalf || distToGoal > 36) return false;

    let defendersAhead = 0;
    for (const opp of this.snapshot.players) {
      if (opp.team !== enemyTeam || opp.role === 'GK' || opp.sentOff) continue;
      if ((opp.x - owner.x) * attackDir > 0.5) {
        defendersAhead += 1;
        if (defendersAhead > 0) return false;
      }
    }
    return true;
  }

  private choosePassTarget(
    owner: PitchPlayerState,
    tactics: ManagerTactics,
    options?: { forbidBackward?: boolean; distToGoal?: number },
  ): PitchPlayerState | null {
    const attackDir = owner.team === 'home' ? 1 : -1;
    const teammates = this.snapshot.players.filter(
      (p) => p.team === owner.team && p.id !== owner.id && p.role !== 'GK' && !p.sentOff,
    );
    let best: PitchPlayerState | null = null;
    let bestScore = -999;

    const maxRange =
      owner.role === 'GK'
        ? 68
        : tactics.approach === 'low-block-counter'
          ? 52
          : tactics.approach === 'tiki-taka'
            ? 24
            : 38;
    const idealDist =
      owner.role === 'GK'
        ? 44
        : tactics.approach === 'tiki-taka'
          ? 11
          : tactics.approach === 'low-block-counter'
            ? 28
            : 18;
    const inAttackingThird =
      owner.role !== 'GK' && typeof options?.distToGoal === 'number' && options.distToGoal < 32;

    for (const mate of teammates) {
      const d = Math.hypot(mate.x - owner.x, mate.z - owner.z);
      if (d < 4.2 || d > maxRange) continue;

      const forwardGain = (mate.x - owner.x) * attackDir;
      if (options?.forbidBackward && forwardGain < 0) continue;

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
      const backpassPenalty = inAttackingThird && forwardGain < -4 ? -18 : 0;
      const freshBonus = (mate.staminaPct - 50) * 0.08;
      const noise = (this.rng() - 0.5) * (tactics.approach === 'tiki-taka' ? 5 : 8);
      const score =
        forwardGain * directWeight +
        wideBonus +
        backpassPenalty +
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
    // GK drop-kicks / clearances travel fast and high over the high press into midfield/attack
    const speed =
      owner.role === 'GK' && dist > 26
        ? clamp(20 + dist * 0.24, 22, 31)
        : clamp(
            12 + dist * 0.42 + (tactics.tempo / 100) * 3 + (tactics.approach === 'low-block-counter' ? 2.5 : 0),
            12,
            27,
          );

    ball.ownerId = null;
    ball.vx = Math.cos(baseAngle) * speed;
    ball.vz = Math.sin(baseAngle) * speed;
    ball.vy =
      owner.role === 'GK' && dist > 26
        ? clamp(dist * 0.22, 4.8, 9.2)
        : dist > 22 && tactics.approach !== 'tiki-taka'
          ? clamp(dist * 0.16, 2.2, 6.4)
          : 0.28;
    ball.spin = (this.rng() - 0.5) * 4;
    ball.isShot = false;
    ball.lastTouchTeam = owner.team;
    ball.lastTouchPlayerId = owner.id;
    owner.facingRad = baseAngle;

    // Detect borderline through-ball offside flag for dramatic disallowed offside goals!
    const defTeam: 'home' | 'away' = owner.team === 'home' ? 'away' : 'home';
    const defXs = this.snapshot.players
      .filter((pl) => pl.team === defTeam && !pl.sentOff)
      .map((pl) => pl.x)
      .sort((a, b) => (defTeam === 'home' ? a - b : b - a));
    const offsideLineX = defXs[1] ?? (defTeam === 'home' ? 22 : PITCH_LENGTH - 22);
    const inOppHalf = owner.team === 'home' ? target.x > PITCH_LENGTH * 0.5 : target.x < PITCH_LENGTH * 0.5;
    const aheadOfBall = owner.team === 'home' ? target.x > owner.x + 1.5 : target.x < owner.x - 1.5;
    const marginallyOffside =
      inOppHalf &&
      aheadOfBall &&
      (owner.team === 'home' ? target.x > offsideLineX + 0.35 : target.x < offsideLineX - 0.35);

    if (marginallyOffside) {
      this.pendingOffside = {
        team: owner.team,
        lineX: offsideLineX,
        attackerId: target.id,
        expiresAt: this.snapshot.clockSeconds + 45,
      };
    }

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

    // Calibrated Opta-style xG (0.03 from distance/tight angle up to 0.42 clean 1v1 inside 6-yard area)
    const lateralOffset = Math.abs(owner.z - PITCH_WIDTH / 2);
    const angleFactor = clamp(1 - (lateralOffset / 24) * 0.52, 0.35, 1.0);
    const baseXg = clamp(0.38 - distToGoal * 0.0135 + (ownerCfg.shooting - 78) * 0.0025, 0.03, 0.44);
    const xg = Number(clamp(baseXg * angleFactor, 0.03, 0.44).toFixed(2));
    stats.xg = Number((stats.xg + xg).toFixed(2));
    this.lastShotOriginDist = distToGoal;

    owner.hasBall = false;
    owner.animState = distToGoal < 14 && this.rng() < 0.2 ? 'chip_shot' : 'shoot';
    owner.animTimer = 0.6;

    // Realistic shot dispersion: ~50% on target, ~50% off target (wide / over / post)
    const offTargetProb = clamp(0.46 + (distToGoal / 45) * 0.14 - (ownerCfg.shooting - 80) * 0.003, 0.36, 0.64);
    const isOffTargetAttempt = this.rng() < offTargetProb;
    const sideSign = this.rng() < 0.5 ? -1 : 1;
    let targetZ = PITCH_WIDTH / 2;
    let shotVy = 2.4 + this.rng() * 3.0;
    if (isOffTargetAttempt) {
      const missType = this.rng();
      if (missType < 0.45) {
        // Just wide of the post
        targetZ = PITCH_WIDTH / 2 + sideSign * (GOAL_HALF_WIDTH + 0.8 + this.rng() * 2.4);
        shotVy = 1.6 + this.rng() * 2.0;
      } else {
        // Blazed narrowly over the crossbar
        targetZ = PITCH_WIDTH / 2 + sideSign * (0.6 + this.rng() * 2.4);
        shotVy = 6.8 + this.rng() * 2.6;
      }
    } else {
      const cornerOffset = sideSign * (1.3 + this.rng() * 2.1);
      const missError = (1 - clamp((ownerCfg.shooting / 100) * fatiguePrecision, 0.45, 0.95)) * 2.2 * (this.rng() - 0.5);
      targetZ = PITCH_WIDTH / 2 + cornerOffset + missError;
    }

    const dx = enemyGoalX - ball.x;
    const dz = targetZ - ball.z;
    const dist = Math.max(1, Math.hypot(dx, dz));
    const shotSpeed = 24 + (ownerCfg.shooting / 100) * 9;

    ball.ownerId = null;
    ball.vx = (dx / dist) * shotSpeed;
    ball.vz = (dz / dist) * shotSpeed;
    ball.vy = shotVy;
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

  private stagePenaltyKick(
    attackingTeam: 'home' | 'away',
    fouledPlayer: PitchPlayerState,
    offender: PitchPlayerState,
  ): void {
    const snap = this.snapshot;
    const spotX = attackingTeam === 'home' ? PITCH_LENGTH - 11 : 11;
    const spotZ = PITCH_WIDTH / 2;
    const defendingTeam: 'home' | 'away' = attackingTeam === 'home' ? 'away' : 'home';

    const taker =
      snap.players
        .filter((p) => p.team === attackingTeam && p.role !== 'GK' && !p.sentOff)
        .sort((a, b) => this.getPlayerConfig(b).shooting - this.getPlayerConfig(a).shooting)[0] ??
      fouledPlayer;
    const gk = snap.players.find((p) => p.team === defendingTeam && p.role === 'GK');

    for (const p of snap.players) p.hasBall = false;
    snap.ball.x = spotX;
    snap.ball.y = BALL_RADIUS;
    snap.ball.z = spotZ;
    snap.ball.vx = 0;
    snap.ball.vy = 0;
    snap.ball.vz = 0;
    snap.ball.ownerId = taker.id;
    snap.ball.lastTouchTeam = attackingTeam;
    snap.ball.lastTouchPlayerId = taker.id;
    snap.ball.isShot = false;

    taker.hasBall = true;
    taker.x = attackingTeam === 'home' ? spotX - 1.2 : spotX + 1.2;
    taker.z = spotZ;
    taker.facingRad = attackingTeam === 'home' ? 0 : Math.PI;
    taker.animState = 'idle';
    taker.animTimer = 0.6;

    if (gk) {
      gk.x = defendingTeam === 'home' ? 1.1 : PITCH_LENGTH - 1.1;
      gk.z = spotZ;
      gk.facingRad = defendingTeam === 'home' ? 0 : Math.PI;
      gk.animState = 'gk_ready';
      gk.animTimer = 0.6;
    }

    snap.referee.gesture = 'whistle';
    snap.referee.gestureTimer = 2.4;
    const clubName = attackingTeam === 'home' ? snap.home.clubName : snap.away.clubName;
    this.recordEvent(
      attackingTeam,
      'penalty',
      `PENALTY AWARDED! ${offender.name} brings down ${fouledPlayer.name} inside the area — ${taker.name} steps up to the spot for ${clubName}!`,
      taker.name,
      undefined,
      0.76,
    );
    snap.latestBanner = {
      title: `PENALTY · ${clubName.toUpperCase()}`,
      subtitle: `${taker.name} (${snap.minute}') steps up to the 12-yard spot`,
      accent: 'gold',
      expiresAtSimSec: snap.clockSeconds + 42,
    };

    this.pendingPenalty = { team: attackingTeam, takerId: taker.id, timer: 0.75 };
  }

  private executePenaltyKick(attackingTeam: 'home' | 'away', takerId: string): void {
    const snap = this.snapshot;
    const taker = snap.players.find((p) => p.id === takerId);
    if (!taker) return;
    const takerCfg = this.getPlayerConfig(taker);
    const enemyGoalX = attackingTeam === 'home' ? PITCH_LENGTH : 0;
    const stats = snap.stats[attackingTeam];
    stats.shots += 1;
    stats.xg = Number((stats.xg + 0.76).toFixed(2));
    this.lastShotOriginDist = 11;

    taker.hasBall = false;
    taker.animState = 'shoot';
    taker.animTimer = 0.75;

    const sideSign = this.rng() < 0.5 ? -1 : 1;
    const isMissedWide = this.rng() < 0.08;
    const targetZ = isMissedWide
      ? PITCH_WIDTH / 2 + sideSign * (GOAL_HALF_WIDTH + 0.9)
      : PITCH_WIDTH / 2 + sideSign * (2.1 + this.rng() * 1.15);
    const dx = enemyGoalX - snap.ball.x;
    const dz = targetZ - snap.ball.z;
    const dist = Math.max(1, Math.hypot(dx, dz));
    const speed = 28 + (takerCfg.shooting / 100) * 5;

    snap.ball.ownerId = null;
    snap.ball.vx = (dx / dist) * speed;
    snap.ball.vz = (dz / dist) * speed;
    snap.ball.vy = 1.6 + this.rng() * 1.6;
    snap.ball.spin = sideSign * 4;
    snap.ball.isShot = true;
    snap.ball.lastTouchTeam = attackingTeam;
    snap.ball.lastTouchPlayerId = taker.id;
    taker.facingRad = Math.atan2(dz, dx);
  }

  private stepBallPhysics(dt: number): void {
    const snap = this.snapshot;
    const ball = snap.ball;
    if (ball.ownerId) return;

    const prevBallX = ball.x;
    const prevBallZ = ball.z;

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

    // Check GOAL, POST/BAR, MISSED CHANCE, or GOAL-LINE OUT
    const distFromCenterZ = Math.abs(ball.z - PITCH_WIDTH / 2);
    const inGoalMouth = distFromCenterZ <= GOAL_HALF_WIDTH && ball.y <= 2.48;
    const hitPost = Math.abs(distFromCenterZ - GOAL_HALF_WIDTH) < 0.42 && ball.y <= 2.65 && ball.isShot;

    if (ball.x >= PITCH_LENGTH) {
      if (inGoalMouth && this.celebratingTimer <= 0 && this.offsideDisallowedTimer <= 0) {
        this.scoreGoal('home');
        return;
      }
      if (ball.isShot) {
        this.recordMissedChance('home', hitPost);
        if (hitPost) {
          ball.x = PITCH_LENGTH - 0.5;
          ball.vx = -Math.abs(ball.vx) * 0.48;
          ball.vz += (this.rng() - 0.5) * 5;
          ball.isShot = false;
          return;
        }
      }
      this.restartFromEndline('away');
      return;
    }

    if (ball.x <= 0) {
      if (inGoalMouth && this.celebratingTimer <= 0 && this.offsideDisallowedTimer <= 0) {
        this.scoreGoal('away');
        return;
      }
      if (ball.isShot) {
        this.recordMissedChance('away', hitPost);
        if (hitPost) {
          ball.x = 0.5;
          ball.vx = Math.abs(ball.vx) * 0.48;
          ball.vz += (this.rng() - 0.5) * 5;
          ball.isShot = false;
          return;
        }
      }
      this.restartFromEndline('home');
      return;
    }

    // Sideline bounce / loose ball restart — NO player teleportation! Nearest player sprints to collect naturally.
    if (ball.z <= 0.4 || ball.z >= PITCH_WIDTH - 0.4) {
      ball.z = clamp(ball.z, 1.6, PITCH_WIDTH - 1.6);
      ball.vz = -ball.vz * 0.35;
      ball.vx *= 0.45;
      ball.vy = 0;
      ball.ownerId = null;
      ball.isShot = false;
      const throwTeam: 'home' | 'away' = ball.lastTouchTeam === 'home' ? 'away' : 'home';
      const nearest = this.findNearestOutfield(throwTeam, ball.x, ball.z, null);
      if (nearest && Math.hypot(nearest.x - ball.x, nearest.z - ball.z) < 2.1) {
        nearest.hasBall = true;
        nearest.animState = 'receive';
        nearest.animTimer = 0.38;
        ball.ownerId = nearest.id;
        ball.lastTouchTeam = throwTeam;
        ball.lastTouchPlayerId = nearest.id;
      }
      return;
    }

    // Check goalkeeper reactive dive & save (using continuous swept segment distance so fast shots cannot tunnel past GK)
    const segDx = ball.x - prevBallX;
    const segDz = ball.z - prevBallZ;
    const segLenSq = segDx * segDx + segDz * segDz;

    for (const p of snap.players) {
      if (p.sentOff) continue;
      if (p.id === ball.lastTouchPlayerId && Math.hypot(ball.vx, ball.vz) > 10) continue;

      let closestX = ball.x;
      let closestZ = ball.z;
      if (segLenSq > 1e-6) {
        const proj = clamp(((p.x - prevBallX) * segDx + (p.z - prevBallZ) * segDz) / segLenSq, 0, 1);
        closestX = prevBallX + segDx * proj;
        closestZ = prevBallZ + segDz * proj;
      }
      const d = Math.hypot(p.x - closestX, p.z - closestZ);

      // Outfield defender shot-blocking in front of goal (prevents unrealistic point-blank bombardment through crowded boxes)
      if (
        p.role !== 'GK' &&
        ball.isShot &&
        p.team !== ball.lastTouchTeam &&
        d < 1.12 &&
        ball.y < 1.75
      ) {
        const defCfg = this.getPlayerConfig(p);
        const blockProb = clamp(0.28 + (defCfg.defending - 72) * 0.008, 0.2, 0.56);
        if (this.rng() < blockProb) {
          snap.stats[p.team].interceptions += 1;
          ball.isShot = false;
          ball.vx = -ball.vx * 0.32 + (this.rng() - 0.5) * 4;
          ball.vz = ball.vz * 0.35 + (this.rng() - 0.5) * 6;
          ball.vy = Math.max(1.2, ball.vy * 0.45);
          ball.lastTouchTeam = p.team;
          ball.lastTouchPlayerId = p.id;
          p.animState = 'tackle';
          p.animTimer = 0.5;
          return;
        }
      }

      const withinGoalFrame = Math.abs(closestZ - PITCH_WIDTH / 2) <= GOAL_HALF_WIDTH + 0.45 && ball.y < 2.65;
      if (p.role === 'GK' && ball.isShot && p.team !== ball.lastTouchTeam && d < 3.45 && withinGoalFrame) {
        const gkCfg = this.getPlayerConfig(p);
        const distBonus = clamp((this.lastShotOriginDist - 12) * 0.014, -0.1, 0.18);
        const lateralReachPenalty = clamp((d - 1.1) * 0.09, 0, 0.24);
        const saveProb = clamp(
          0.56 + (gkCfg.gsi - 80) * 0.011 + distBonus - lateralReachPenalty,
          0.32,
          0.8,
        );
        // Face out toward the pitch/shooter before diving so left/right dive aligns with the goal frame
        p.facingRad = p.team === 'home' ? 0 : Math.PI;
        p.vx *= 0.18;
        p.vz *= 0.18;
        const diveRight = p.team === 'home' ? closestZ > p.z : closestZ < p.z;
        p.animState = ball.y > 1.7 ? 'gk_catch' : diveRight ? 'gk_dive_right' : 'gk_dive_left';
        p.animTimer = 0.95;
        if (this.rng() < saveProb) {
          snap.stats[ball.lastTouchTeam].shotsOnTarget += 1;
          snap.stats[p.team].saves += 1;
          ball.isShot = false;
          ball.vx = 0;
          ball.vy = 0;
          ball.vz = 0;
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
          snap.latestBanner = {
            title: 'BIG SAVE',
            subtitle: `${p.name} (${snap.minute}') denies a huge chance`,
            accent: 'info',
            expiresAtSimSec: snap.clockSeconds + 32,
          };
          return;
        } else {
          // Ball beats the keeper — play jump-and-miss clip and let shot continue into the net!
          p.animState = 'gk_miss';
          p.animTimer = 1.05;
          ball.isShot = false;
          continue;
        }
      }

      if (p.role === 'GK' && p.animState === 'gk_miss' && p.animTimer > 0) {
        continue;
      }

      if (d < 1.35 && ball.y < 1.85) {
        const wasTeammatePass = p.team === ball.lastTouchTeam;
        if (wasTeammatePass) {
          snap.stats[p.team].passesCompleted += 1;
          p.animState = 'receive';
          p.animTimer = 0.42;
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
          // Intercepted pass cancels pending offside buildup
          this.pendingOffside = null;
        }
        p.hasBall = true;
        ball.ownerId = p.id;
        ball.lastTouchTeam = p.team;
        ball.lastTouchPlayerId = p.id;
        ball.isShot = false;
        const recvApproach = (p.team === 'home' ? snap.home : snap.away).tactics.approach;
        this.decisionCooldown =
          recvApproach === 'tiki-taka'
            ? 0.12
            : recvApproach === 'low-block-counter'
              ? 0.42
              : 0.28;
        return;
      }
    }
  }

  private recordMissedChance(shootingTeam: 'home' | 'away', hitWoodwork: boolean): void {
    const snap = this.snapshot;
    const shooter =
      snap.players.find((p) => p.id === snap.ball.lastTouchPlayerId) ||
      snap.players.find((p) => p.team === shootingTeam && p.role === 'ST');
    if (shooter) {
      shooter.animState = 'disappointed';
      shooter.animTimer = 1.8;
    }
    snap.stats[shootingTeam].missedChances += 1;
    const clubName = shootingTeam === 'home' ? snap.home.clubName : snap.away.clubName;
    const desc = hitWoodwork
      ? `OFF THE WOODWORK! ${shooter?.name ?? 'Striker'} rattles the frame for ${clubName} — agonizingly close!`
      : `Missed chance! ${shooter?.name ?? 'Striker'} bends the effort narrowly off target for ${clubName}.`;
    this.recordEvent(shootingTeam, 'missed_chance', desc, shooter?.name);
    snap.latestBanner = {
      title: hitWoodwork ? 'WOODWORK!' : 'MISSED CHANCE',
      subtitle: `${shooter?.name ?? clubName} (${snap.minute}') · ${hitWoodwork ? 'Strikes the post' : 'Just off target'}`,
      accent: 'gold',
      expiresAtSimSec: snap.clockSeconds + 30,
    };
  }

  private scoreGoal(scoringTeam: 'home' | 'away'): void {
    const snap = this.snapshot;
    const scorer =
      snap.players.find((p) => p.id === snap.ball.lastTouchPlayerId) ||
      snap.players.find((p) => p.team === scoringTeam && p.role === 'ST')!;
    const clubName = scoringTeam === 'home' ? snap.home.clubName : snap.away.clubName;

    snap.ball.vx *= 0.12;
    snap.ball.vz *= 0.12;
    snap.ball.x = scoringTeam === 'home' ? PITCH_LENGTH + 0.9 : -0.9;
    snap.ball.isShot = false;
    snap.ball.ownerId = null;

    // Check borderline offside goal -> disallowed by flag / VAR!
    const triggeredOffside =
      this.pendingOffside &&
      this.pendingOffside.team === scoringTeam &&
      this.pendingOffside.attackerId === scorer.id;
    const offsideLineForGoal = triggeredOffside ? this.pendingOffside!.lineX : null;
    this.pendingOffside = null;

    if (triggeredOffside && offsideLineForGoal !== null) {
      snap.stats[scoringTeam].offsideGoals += 1;
      snap.offsideLineX = offsideLineForGoal;
      for (const p of snap.players) {
        p.hasBall = false;
        p.animState = p.team === scoringTeam ? 'disappointed' : 'idle';
        p.animTimer = 2.2;
      }
      snap.referee.gesture = 'offside';
      snap.referee.gestureTimer = 2.8;
      snap.slowMoTimer = 2.0;
      this.offsideDisallowedTimer = 2.4;

      this.recordEvent(
        scoringTeam,
        'offside_goal',
        `DISALLOWED — OFFSIDE! ${scorer.name} puts the ball in the net, but the flag is up! VAR confirms marginally offside.`,
        scorer.name,
      );
      snap.latestBanner = {
        title: 'DISALLOWED · OFFSIDE',
        subtitle: `${scorer.name} (${snap.minute}') · Goal ruled out by VAR`,
        accent: 'danger',
        expiresAtSimSec: snap.clockSeconds + 42,
      };
      return;
    }

    snap.stats[scoringTeam].goals += 1;
    snap.stats[scoringTeam].shotsOnTarget += 1;

    for (const p of snap.players) {
      p.hasBall = false;
      if (p.sentOff) continue;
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
    // Do NOT teleport the keeper back to center — keep GK at their real position unless outside bounds
    const goalKickX = defendingTeam === 'home' ? 5.5 : PITCH_LENGTH - 5.5;
    const goalKickZ = clamp(gk.z, PITCH_WIDTH / 2 - 7.5, PITCH_WIDTH / 2 + 7.5);
    gk.x = clamp(gk.x, 1.5, PITCH_LENGTH - 1.5);
    gk.z = clamp(gk.z, 1.5, PITCH_WIDTH - 1.5);
    snap.ball.y = BALL_RADIUS;
    snap.ball.vx = 0;
    snap.ball.vy = 0;
    snap.ball.vz = 0;
    snap.ball.lastTouchTeam = defendingTeam;
    snap.ball.lastTouchPlayerId = gk.id;
    snap.ball.isShot = false;

    const distToSpot = Math.hypot(gk.x - goalKickX, gk.z - goalKickZ);
    if (distToSpot <= 4.0) {
      gk.hasBall = true;
      snap.ball.x = gk.x + (defendingTeam === 'home' ? 0.55 : -0.55);
      snap.ball.z = gk.z;
      snap.ball.ownerId = gk.id;
    } else {
      // Ball rests at the 6-yard goal-kick spot; keeper jogs over naturally without teleporting
      snap.ball.x = goalKickX;
      snap.ball.z = goalKickZ;
      snap.ball.ownerId = null;
    }
    this.decisionCooldown = 0.5;
  }

  private resetForKickoff(kickoffTeam: 'home' | 'away'): void {
    const snap = this.snapshot;
    for (const p of snap.players) {
      if (p.sentOff) {
        p.hasBall = false;
        p.vx = 0;
        p.vz = 0;
        continue;
      }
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
        .filter((p) => p.team === team && p.role !== 'GK' && !p.sentOff && !p.hasBall && p.staminaPct < 72)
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
      const teamPlayers = snap.players.filter((p) => p.team === team && !p.sentOff);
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
      minute: snap.minute,
      ball: {
        x: snap.ball.x,
        y: snap.ball.y,
        z: snap.ball.z,
        vx: snap.ball.vx,
        vy: snap.ball.vy,
        vz: snap.ball.vz,
        spin: snap.ball.spin,
        ownerId: snap.ball.ownerId,
        lastTouchTeam: snap.ball.lastTouchTeam,
        lastTouchPlayerId: snap.ball.lastTouchPlayerId,
        isShot: snap.ball.isShot,
      },
      referee: { ...snap.referee },
      offsideLineX: snap.offsideLineX ?? null,
      banner: snap.latestBanner ? { ...snap.latestBanner } : null,
      players: snap.players.map((p) => ({
        id: p.id,
        name: p.name,
        shirtNumber: p.shirtNumber,
        team: p.team,
        role: p.role,
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        facingRad: p.facingRad,
        hasBall: p.hasBall,
        animState: p.animState,
        staminaPct: p.staminaPct,
        sentOff: p.sentOff,
        yellowCards: p.yellowCards,
        redCarded: p.redCarded,
        tacticalIntent: p.tacticalIntent,
      })),
    };
    snap.replayBuffer.push(frame);
    if (snap.replayBuffer.length > 90) {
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
      if (p.team !== team || p.role === 'GK' || p.sentOff || p.id === excludeId) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  private computeCurrentMomentumScore(): number {
    const net = this.minuteHomePressure - this.minuteAwayPressure;
    const denom = Math.max(18, this.minuteHomePressure + this.minuteAwayPressure);
    return clamp(Math.round((net / denom) * 100), -100, 100);
  }

  private rollXgTimelineToMinute(targetMinute: number): void {
    const snap = this.snapshot;
    const timeline = (snap.xgTimeline ??= []);
    const finalizedMomentum = this.computeCurrentMomentumScore();
    const lastEntry = timeline[timeline.length - 1];
    if (lastEntry && lastEntry.minute === this.lastTimelineMinute) {
      lastEntry.momentumShift = finalizedMomentum;
      lastEntry.homeCumulativeXg = snap.stats.home.xg;
      lastEntry.awayCumulativeXg = snap.stats.away.xg;
      lastEntry.homeGoals = snap.stats.home.goals;
      lastEntry.awayGoals = snap.stats.away.goals;
    }

    for (let m = this.lastTimelineMinute + 1; m <= targetMinute; m++) {
      timeline.push({
        minute: m,
        homeCumulativeXg: snap.stats.home.xg,
        awayCumulativeXg: snap.stats.away.xg,
        momentumShift: m < targetMinute ? Math.round(finalizedMomentum * 0.5) : 0,
        homeGoals: snap.stats.home.goals,
        awayGoals: snap.stats.away.goals,
      });
    }

    this.minuteHomePressure = 0;
    this.minuteAwayPressure = 0;
    this.lastTimelineMinute = targetMinute;
  }

  private syncCurrentXgTimelinePoint(): void {
    const snap = this.snapshot;
    const timeline = (snap.xgTimeline ??= []);
    const momentum = this.computeCurrentMomentumScore();
    const existing = timeline[timeline.length - 1];
    const point: MatchXgMinutePoint = {
      minute: snap.minute,
      homeCumulativeXg: snap.stats.home.xg,
      awayCumulativeXg: snap.stats.away.xg,
      momentumShift: momentum,
      homeGoals: snap.stats.home.goals,
      awayGoals: snap.stats.away.goals,
    };
    if (existing && existing.minute === snap.minute) {
      timeline[timeline.length - 1] = point;
    } else {
      timeline.push(point);
    }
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
    const eventId = `evt-${this.eventSeq++}`;
    const second = Math.floor(snap.clockSeconds % 60);
    snap.events.unshift({
      id: eventId,
      minute: snap.minute,
      second,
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

    // Feed pressure impulses and uncapped key xG moments into xgTimeline / xgKeyMoments
    if (team !== 'neutral') {
      const impulse =
        type === 'goal' || type === 'penalty'
          ? 42
          : type === 'shot' || type === 'missed_chance'
            ? 18 + (xg ?? 0.1) * 45
            : type === 'offside_goal' || type === 'save'
              ? 22
              : type === 'interception' || type === 'tackle'
                ? 7
                : 0;
      if (type === 'red_card') {
        // Opposition gains momentum surge when defender is sent off
        if (team === 'home') this.minuteAwayPressure += 34;
        else this.minuteHomePressure += 34;
      } else if (impulse > 0) {
        if (team === 'home') this.minuteHomePressure += impulse;
        else this.minuteAwayPressure += impulse;
      }

      const keyMoments = (snap.xgKeyMoments ??= []);
      if (type === 'shot') {
        const shotXg = xg ?? 0;
        const shotMoment: MatchXgKeyMoment = {
          id: eventId,
          minute: snap.minute,
          second,
          team,
          type: 'shot',
          playerName,
          xg: shotXg,
          homeCumulativeXg: snap.stats.home.xg,
          awayCumulativeXg: snap.stats.away.xg,
        };
        keyMoments.push(shotMoment);
        this.pendingShotMoment = { id: eventId, minute: snap.minute, team, xg: shotXg };
      } else if (
        type === 'goal' ||
        type === 'offside_goal' ||
        type === 'missed_chance' ||
        type === 'save' ||
        type === 'penalty' ||
        type === 'red_card'
      ) {
        // Resolve/upgrade a just-preceding shot from the attacking team on goal / offside_goal / missed_chance
        const shotTeamForEvent: 'home' | 'away' =
          type === 'save' ? (team === 'home' ? 'away' : 'home') : team;
        const pendingMatches =
          this.pendingShotMoment &&
          this.pendingShotMoment.team === shotTeamForEvent &&
          snap.minute - this.pendingShotMoment.minute <= 2;
        const inheritedXg = pendingMatches ? this.pendingShotMoment!.xg : (xg ?? 0);

        if (
          pendingMatches &&
          (type === 'goal' || type === 'offside_goal' || type === 'missed_chance')
        ) {
          const prev = keyMoments.find((m) => m.id === this.pendingShotMoment!.id);
          if (prev) {
            prev.type = type;
            prev.minute = snap.minute;
            prev.second = second;
            prev.homeCumulativeXg = snap.stats.home.xg;
            prev.awayCumulativeXg = snap.stats.away.xg;
            if (playerName) prev.playerName = playerName;
            this.pendingShotMoment = null;
            return;
          }
        }

        keyMoments.push({
          id: eventId,
          minute: snap.minute,
          second,
          team,
          type,
          playerName,
          xg: type === 'red_card' ? 0 : inheritedXg,
          homeCumulativeXg: snap.stats.home.xg,
          awayCumulativeXg: snap.stats.away.xg,
        });
        if (type === 'save' || type === 'goal' || type === 'offside_goal' || type === 'missed_chance') {
          this.pendingShotMoment = null;
        }
      }
    }
  }
}
