import {
  HighlightEventType,
  MatchEventRecord,
  MatchHighlightClip,
  MatchReplayFrame,
  MatchSnapshot,
  TeamMatchSetup,
  TeamMatchStats,
} from './matchTypes';
import { FootballMatchEngine } from './footballMatchEngine';

export interface HighlightSimulationResult {
  clips: MatchHighlightClip[];
  finalSnapshot: MatchSnapshot;
  initialSnapshot: MatchSnapshot;
  simulationMs: number;
}

export interface HighlightSimulationOptions {
  seed: number;
  matchId: string;
  home: TeamMatchSetup;
  away: TeamMatchSetup;
  isChallengeMatch?: boolean;
  /** Maximum number of extended highlights to keep for crisp broadcast pacing (default 14). */
  maxClips?: number;
}

const HIGHLIGHT_EVENT_MAP: Partial<Record<MatchEventRecord['type'], HighlightEventType>> = {
  goal: 'goal',
  offside_goal: 'offside_goal',
  red_card: 'red_card',
  save: 'big_save',
  missed_chance: 'missed_chance',
  penalty: 'penalty',
};

const HIGHLIGHT_PRIORITY: Record<HighlightEventType, number> = {
  goal: 100,
  red_card: 95,
  penalty: 92,
  offside_goal: 90,
  big_save: 65,
  missed_chance: 55,
};

function cloneStats(stats: { home: TeamMatchStats; away: TeamMatchStats }): {
  home: TeamMatchStats;
  away: TeamMatchStats;
} {
  return {
    home: { ...stats.home },
    away: { ...stats.away },
  };
}

function cloneReplayFrame(frame: MatchReplayFrame): MatchReplayFrame {
  return {
    clockSeconds: frame.clockSeconds,
    minute: frame.minute,
    ball: { ...frame.ball },
    referee: { ...frame.referee },
    offsideLineX: frame.offsideLineX,
    banner: frame.banner ? { ...frame.banner } : null,
    players: frame.players.map((p) => ({ ...p })),
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(from: number, to: number, t: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * t;
}

function getHeadline(
  type: HighlightEventType,
  evt: MatchEventRecord,
  home: TeamMatchSetup,
  away: TeamMatchSetup,
  scoreAfter: { home: number; away: number },
): string {
  const club = evt.team === 'home' ? home.shortCode : away.shortCode;
  switch (type) {
    case 'goal':
      return `GOAL · ${club} (${scoreAfter.home}–${scoreAfter.away})`;
    case 'offside_goal':
      return `DISALLOWED · OFFSIDE`;
    case 'red_card':
      return `RED CARD · ${club}`;
    case 'penalty':
      return `PENALTY · ${club}`;
    case 'big_save':
      return `BIG SAVE · ${club}`;
    case 'missed_chance':
      return `MISSED CHANCE · ${club}`;
  }
}

export function getHighlightBadgeMeta(type: HighlightEventType): {
  label: string;
  colorClass: string;
  dotColor: string;
} {
  switch (type) {
    case 'goal':
      return {
        label: 'GOAL',
        colorClass: 'text-[#22C58B] border-[#22C58B]/50 bg-[#07261B]/90',
        dotColor: '#22C58B',
      };
    case 'offside_goal':
      return {
        label: 'OFFSIDE',
        colorClass: 'text-[#F0523A] border-[#F0523A]/55 bg-[#2A0E0E]/90',
        dotColor: '#F0523A',
      };
    case 'red_card':
      return {
        label: 'RED CARD',
        colorClass: 'text-[#F87171] border-[#EF4444]/60 bg-[#320D0D]/90',
        dotColor: '#EF4444',
      };
    case 'penalty':
      return {
        label: 'PENALTY',
        colorClass: 'text-[#E8C766] border-[#D4AF37]/60 bg-[#261E0A]/90',
        dotColor: '#E8C766',
      };
    case 'big_save':
      return {
        label: 'SAVE',
        colorClass: 'text-[#60A5FA] border-[#60A5FA]/50 bg-[#0C1E3A]/90',
        dotColor: '#60A5FA',
      };
    case 'missed_chance':
      return {
        label: 'MISS',
        colorClass: 'text-[#EFA83B] border-[#EFA83B]/50 bg-[#291B07]/90',
        dotColor: '#EFA83B',
      };
  }
}

interface PendingHighlightCapture {
  eventId: string;
  type: HighlightEventType;
  evt: MatchEventRecord;
  scoreBefore: { home: number; away: number };
  scoreAfter: { home: number; away: number };
  offsideLineX: number | null;
  preFrames: MatchReplayFrame[];
  postFrames: MatchReplayFrame[];
  remainingPostSteps: number;
  statsAtEnd: { home: TeamMatchStats; away: TeamMatchStats };
  eventsUpToClip: MatchEventRecord[];
}

/**
 * Authoritatively simulates all 90 minutes via FootballMatchEngine and extracts
 * coherent extended action highlights (goals, missed chances, big saves,
 * disallowed offside goals, red cards, penalties).
 *
 * Viewers watch these extended highlights instead of 90 continuous minutes of
 * quiet circulation play, matching the GTEX matchday architecture.
 */
export function simulateMatchHighlights(
  options: HighlightSimulationOptions,
): HighlightSimulationResult {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const maxClips = options.maxClips ?? 14;

  const engine = new FootballMatchEngine(options.home, options.away, {
    seed: options.seed,
    matchId: options.matchId,
    isChallengeMatch: options.isChallengeMatch ?? false,
    startPhase: 'first_half',
  });

  const initialSnapshot = structuredClone(engine.getSnapshot());

  const rawClips: MatchHighlightClip[] = [];
  const pending: PendingHighlightCapture[] = [];
  const seenEventIds = new Set<string>();
  let prevScore = { home: 0, away: 0 };
  let lastBufferClock = -1;

  const flushPending = (cap: PendingHighlightCapture) => {
    const combined = [...cap.preFrames, ...cap.postFrames];
    // Trim extreme length while keeping crisp buildup (up to 42 pre) + climax + reaction (up to 28 post)
    if (combined.length < 6) return;
    const eventIdx = Math.max(0, cap.preFrames.length - 1);
    const frameInterval = 0.1; // 10 Hz replay sampling
    const durationSeconds = Math.max(3.6, Math.min(8.2, combined.length * frameInterval));
    const eventOffsetSeconds = Math.min(
      durationSeconds - 0.6,
      (eventIdx / Math.max(1, combined.length - 1)) * durationSeconds,
    );

    const headline = getHeadline(cap.type, cap.evt, options.home, options.away, cap.scoreAfter);
    rawClips.push({
      id: `hl-${cap.eventId}`,
      type: cap.type,
      minute: cap.evt.minute,
      second: cap.evt.second,
      team: cap.evt.team === 'away' ? 'away' : 'home',
      primaryPlayerName: cap.evt.playerName || 'Player',
      headline,
      commentary: cap.evt.commentary,
      xg: cap.evt.xg,
      eventOffsetSeconds,
      durationSeconds,
      offsideLineX: cap.offsideLineX,
      scoreBefore: cap.scoreBefore,
      scoreAfter: cap.scoreAfter,
      statsAtEnd: cap.statsAtEnd,
      eventsUpToClip: cap.eventsUpToClip,
      frames: combined,
    });
  };

  // Simulate full 90 minutes deterministically (13,500 max steps @ 0.05s, multiplier 8)
  const dt = 0.05;
  for (let stepIdx = 0; stepIdx < 18000; stepIdx++) {
    const snap = engine.step(dt, 8);

    // Automatically kick off the second half after halftime
    if (snap.phase === 'halftime') {
      engine.setPhase('second_half');
    }

    // Track whether a new replay frame was appended this step
    const latestBuf = snap.replayBuffer[snap.replayBuffer.length - 1];
    const hasNewFrame = !!latestBuf && latestBuf.clockSeconds !== lastBufferClock;
    if (hasNewFrame && latestBuf) {
      lastBufferClock = latestBuf.clockSeconds;
      const frameClone = cloneReplayFrame(latestBuf);
      for (let i = pending.length - 1; i >= 0; i--) {
        const cap = pending[i];
        cap.postFrames.push(frameClone);
        cap.remainingPostSteps -= 1;
        if (cap.remainingPostSteps <= 0) {
          flushPending(cap);
          pending.splice(i, 1);
        }
      }
    }

    // Detect newly recorded key highlight events
    const newestEvent = snap.events[0];
    if (newestEvent && !seenEventIds.has(newestEvent.id)) {
      // Mark all recent unseen events so we don't miss rapid combos
      for (const evt of snap.events) {
        if (seenEventIds.has(evt.id)) break;
        seenEventIds.add(evt.id);

        const hlType = HIGHLIGHT_EVENT_MAP[evt.type];
        if (!hlType) continue;

        const scoreAfter = { home: snap.stats.home.goals, away: snap.stats.away.goals };
        const scoreBefore =
          hlType === 'goal'
            ? {
                home: evt.team === 'home' ? Math.max(0, scoreAfter.home - 1) : scoreAfter.home,
                away: evt.team === 'away' ? Math.max(0, scoreAfter.away - 1) : scoreAfter.away,
              }
            : { ...prevScore };

        // Keep up to 44 pre-buildup frames (~4.4s real football action before climax)
        const preFrames = snap.replayBuffer.slice(-44).map(cloneReplayFrame);
        const postFramesTarget =
          hlType === 'goal' || hlType === 'offside_goal' || hlType === 'red_card' ? 28 : 20;

        pending.push({
          eventId: evt.id,
          type: hlType,
          evt: { ...evt },
          scoreBefore,
          scoreAfter,
          offsideLineX: hlType === 'offside_goal' ? (snap.offsideLineX ?? null) : null,
          preFrames,
          postFrames: [],
          remainingPostSteps: postFramesTarget,
          statsAtEnd: cloneStats(snap.stats),
          eventsUpToClip: snap.events.slice(0, 40).map((e) => ({ ...e })),
        });
      }
      prevScore = { home: snap.stats.home.goals, away: snap.stats.away.goals };
    }

    if (snap.phase === 'full_time') {
      break;
    }
  }

  // Flush any remaining captures at full-time
  for (const cap of pending) {
    flushPending(cap);
  }

  // Keep ALL mandatory decisive moments (goals, offside_goals, red_cards, penalties),
  // and fill remaining broadcast reel budget with the best saves & missed chances spaced across the 90'.
  let selectedClips = rawClips;
  if (rawClips.length > maxClips) {
    const ranked = rawClips
      .map((clip, idx) => ({ clip, idx, priority: HIGHLIGHT_PRIORITY[clip.type] }))
      .sort((a, b) => b.priority - a.priority || a.clip.minute - b.clip.minute);

    const keepIndices = new Set<number>();
    // Always keep goals, red cards, penalties, and offside goals
    for (const item of ranked) {
      if (item.priority >= 90) {
        keepIndices.add(item.idx);
      }
    }
    // Fill remaining slots with evenly spaced saves and missed chances
    const optional = rawClips
      .map((clip, idx) => ({ clip, idx }))
      .filter((item) => !keepIndices.has(item.idx));
    const remainingSlots = Math.max(0, maxClips - keepIndices.size);
    if (remainingSlots > 0 && optional.length > 0) {
      const stride = optional.length / remainingSlots;
      for (let i = 0; i < remainingSlots; i++) {
        const pick = optional[Math.min(optional.length - 1, Math.floor(i * stride))];
        if (pick) keepIndices.add(pick.idx);
      }
    }
    selectedClips = rawClips.filter((_, idx) => keepIndices.has(idx));
  }

  selectedClips.sort((a, b) => a.minute - b.minute || a.second - b.second);

  const finalSnapshot = structuredClone(engine.getSnapshot());
  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    clips: selectedClips,
    finalSnapshot,
    initialSnapshot,
    simulationMs: Number((endedAt - startedAt).toFixed(1)),
  };
}

/**
 * Smoothly interpolates two 10Hz replay frames so 3D playback runs at 60fps.
 */
export function interpolateReplayFrame(
  a: MatchReplayFrame,
  b: MatchReplayFrame,
  alpha: number,
): MatchReplayFrame {
  const t = Math.max(0, Math.min(1, alpha));
  const bMap = new Map(b.players.map((p) => [p.id, p]));

  return {
    clockSeconds: lerp(a.clockSeconds, b.clockSeconds, t),
    minute: t < 0.5 ? a.minute : b.minute,
    ball: {
      x: lerp(a.ball.x, b.ball.x, t),
      y: lerp(a.ball.y, b.ball.y, t),
      z: lerp(a.ball.z, b.ball.z, t),
      vx: lerp(a.ball.vx, b.ball.vx, t),
      vy: lerp(a.ball.vy, b.ball.vy, t),
      vz: lerp(a.ball.vz, b.ball.vz, t),
      spin: lerp(a.ball.spin, b.ball.spin, t),
      ownerId: t < 0.5 ? a.ball.ownerId : b.ball.ownerId,
      lastTouchTeam: t < 0.5 ? a.ball.lastTouchTeam : b.ball.lastTouchTeam,
      lastTouchPlayerId: t < 0.5 ? a.ball.lastTouchPlayerId : b.ball.lastTouchPlayerId,
      isShot: t < 0.5 ? a.ball.isShot : b.ball.isShot,
    },
    referee: {
      x: lerp(a.referee.x, b.referee.x, t),
      z: lerp(a.referee.z, b.referee.z, t),
      facingRad: lerpAngle(a.referee.facingRad, b.referee.facingRad, t),
      gesture: t < 0.5 ? a.referee.gesture : b.referee.gesture,
      gestureTimer: lerp(a.referee.gestureTimer, b.referee.gestureTimer, t),
    },
    offsideLineX: t < 0.5 ? a.offsideLineX : b.offsideLineX,
    banner: t < 0.5 ? a.banner : b.banner,
    players: a.players.map((pa) => {
      const pb = bMap.get(pa.id);
      if (!pb) return { ...pa };
      // Prevent teleports if a substitution or kickoff reset happened between frames
      const jumpDist = Math.hypot(pb.x - pa.x, pb.z - pa.z);
      if (jumpDist > 7) {
        return t < 0.5 ? { ...pa } : { ...pb };
      }
      return {
        ...pa,
        name: t < 0.5 ? pa.name : pb.name,
        shirtNumber: t < 0.5 ? pa.shirtNumber : pb.shirtNumber,
        x: lerp(pa.x, pb.x, t),
        z: lerp(pa.z, pb.z, t),
        vx: lerp(pa.vx, pb.vx, t),
        vz: lerp(pa.vz, pb.vz, t),
        facingRad: lerpAngle(pa.facingRad, pb.facingRad, t),
        hasBall: t < 0.5 ? pa.hasBall : pb.hasBall,
        animState: t < 0.5 ? pa.animState : pb.animState,
        staminaPct: lerp(pa.staminaPct, pb.staminaPct, t),
        sentOff: t < 0.5 ? pa.sentOff : pb.sentOff,
        yellowCards: t < 0.5 ? pa.yellowCards : pb.yellowCards,
        redCarded: t < 0.5 ? pa.redCarded : pb.redCarded,
        tacticalIntent: t < 0.5 ? pa.tacticalIntent : pb.tacticalIntent,
      };
    }),
  };
}

/**
 * Projects a clip + local elapsed playback time onto a MatchSnapshot ready for
 * MatchPitch3DScene and the GTEX Broadcast HUD.
 */
export function applyHighlightClipToSnapshot(
  template: MatchSnapshot,
  clip: MatchHighlightClip,
  localTimeSeconds: number,
  options?: { isInSlowMo?: boolean },
): MatchSnapshot {
  const frames = clip.frames;
  if (frames.length === 0) return template;

  const ratio = Math.max(0, Math.min(1, localTimeSeconds / Math.max(0.1, clip.durationSeconds)));
  const scaled = ratio * (frames.length - 1);
  const idxA = Math.floor(scaled);
  const idxB = Math.min(frames.length - 1, idxA + 1);
  const alpha = scaled - idxA;
  const frame = idxA === idxB ? frames[idxA] : interpolateReplayFrame(frames[idxA], frames[idxB], alpha);

  const reachedClimax = localTimeSeconds >= clip.eventOffsetSeconds - 0.12;
  const activeScore = reachedClimax ? clip.scoreAfter : clip.scoreBefore;

  const playerFrameMap = new Map(frame.players.map((p) => [p.id, p]));
  const updatedPlayers = template.players.map((base, idx) => {
    const pf = playerFrameMap.get(base.id) ?? frame.players[idx];
    if (!pf) return base;
    return {
      ...base,
      id: pf.id,
      name: pf.name,
      shirtNumber: pf.shirtNumber,
      x: pf.x,
      z: pf.z,
      vx: pf.vx,
      vz: pf.vz,
      facingRad: pf.facingRad,
      hasBall: pf.hasBall,
      animState: pf.animState,
      staminaPct: pf.staminaPct,
      sentOff: pf.sentOff,
      yellowCards: pf.yellowCards,
      redCarded: pf.redCarded,
      tacticalIntent: pf.tacticalIntent,
    };
  });

  const bannerAccent =
    clip.type === 'goal'
      ? 'emerald'
      : clip.type === 'offside_goal' || clip.type === 'red_card'
        ? 'danger'
        : clip.type === 'big_save'
          ? 'info'
          : 'gold';

  const latestBanner = reachedClimax
    ? {
        title: clip.headline,
        subtitle: `${clip.primaryPlayerName} (${clip.minute}')`,
        accent: bannerAccent as 'emerald' | 'danger' | 'info' | 'gold',
        expiresAtSimSec: 99999,
      }
    : frame.banner;

  const stats = cloneStats(clip.statsAtEnd);
  stats.home.goals = activeScore.home;
  stats.away.goals = activeScore.away;

  return {
    ...template,
    phase: frame.minute < 45 ? 'first_half' : 'second_half',
    clockSeconds: frame.clockSeconds,
    minute: frame.minute,
    ball: {
      ...template.ball,
      ...frame.ball,
    },
    referee: { ...frame.referee },
    players: updatedPlayers,
    stats,
    events: clip.eventsUpToClip,
    offsideLineX:
      clip.type === 'offside_goal' && reachedClimax
        ? (clip.offsideLineX ?? frame.offsideLineX)
        : frame.offsideLineX,
    latestBanner,
    slowMoTimer: options?.isInSlowMo ? 1 : 0,
  };
}
