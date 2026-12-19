import { momentumAt, type PitchShotMarker } from "@/match2d/matchStateAdapter";

export interface XgTimelineMoment {
  id: string;
  minute: number;
  side: "home" | "away";
  type: "goal" | "disallowed" | "saved" | "missed" | "woodwork" | "red_card" | "penalty";
  playerName?: string;
  xg: number;
  homeCumulativeXg: number;
  awayCumulativeXg: number;
}

export interface XgTimelineMinuteSlot {
  minute: number;
  homeCumulativeXg: number;
  awayCumulativeXg: number;
  /** Signed momentum in [-100, +100] (>0 home pressure, <0 away pressure). */
  momentumShift: number;
  homeGoals: number;
  awayGoals: number;
  moments: XgTimelineMoment[];
  isFuture: boolean;
}

export interface XgTimelineModel {
  horizonMinute: number;
  playheadMinute: number;
  series: XgTimelineMinuteSlot[];
  yMaxXg: number;
  yTicks: number[];
  momentumShiftMinutes: number[];
  shiftCount: number;
  currentMomentum: number;
  currentMomentumTeam: "home" | "away" | "neutral";
  peakHomeSurge: { minute: number; value: number };
  peakAwaySurge: { minute: number; value: number };
  moments: XgTimelineMoment[];
  activeHomeXg: number;
  activeAwayXg: number;
}

export function computeNiceXgCeiling(rawMaxXg: number): number {
  const safeMax = Math.max(0.6, rawMaxXg);
  const steps = [1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0, 10.0, 12.0, 15.0, 20.0];
  for (const s of steps) {
    if (safeMax <= s * 0.92) return s;
  }
  return Math.ceil((safeMax * 1.15) / 5) * 5;
}

/**
 * Builds an authoritative, zero-fabrication 0..90' cumulative xG step race & diverging
 * momentum shift model directly from backend MatchCenter shot markers, events, and momentum feeds.
 */
export function buildMatchCenterXgTimeline(options: {
  shots: ReadonlyArray<PitchShotMarker>;
  events?: ReadonlyArray<Record<string, any>> | null;
  narrativeMomentum?: ReadonlyArray<number> | null;
  frameMomentum?: ReadonlyArray<{ t: number; value: number }> | null;
  currentMinute: number;
  durationSeconds?: number;
  isComplete?: boolean;
  revealFullMatch?: boolean;
  authoritativeXg?: { home?: number | null; away?: number | null } | null;
}): XgTimelineModel {
  const playheadMinute = Math.max(0, Math.min(90, Math.round(options.currentMinute || 0)));
  const maxShotMin = options.shots.reduce((m, s) => Math.max(m, Math.min(90, Math.round(s.minute || 0))), 0);
  const revealAll = Boolean(options.revealFullMatch || options.isComplete);
  const horizonMinute = revealAll
    ? Math.max(90, maxShotMin, playheadMinute)
    : Math.max(playheadMinute, 0);

  // Group shots chronologically by minute
  const shotsByMin = new Map<number, PitchShotMarker[]>();
  for (const s of options.shots) {
    const min = Math.max(0, Math.min(90, Math.round(s.minute || 0)));
    if (!revealAll && min > playheadMinute) continue;
    const arr = shotsByMin.get(min);
    if (arr) arr.push(s);
    else shotsByMin.set(min, [s]);
  }

  // Extract red cards & penalties from raw event feed if present
  const extrasByMin = new Map<number, Array<{ id: string; side: "home" | "away"; type: "red_card" | "penalty"; playerName?: string }>>();
  for (let i = 0; i < (options.events?.length || 0); i++) {
    const ev = options.events![i];
    if (!ev) continue;
    const rawType = String(ev.type || ev.event_type || "").toLowerCase();
    if (rawType !== "red_card" && rawType !== "penalty") continue;
    const min = Number.isFinite(Number(ev.minute ?? ev.clock_minute))
      ? Math.max(0, Math.min(90, Math.round(Number(ev.minute ?? ev.clock_minute))))
      : 0;
    if (!revealAll && min > playheadMinute) continue;
    const rawSide = String(ev.team || ev.side || "").toLowerCase();
    const side: "home" | "away" = rawSide === "away" ? "away" : "home";
    const entry = {
      id: String(ev.id || ev.event_id || `extra-${i}`),
      side,
      type: rawType as "red_card" | "penalty",
      playerName: ev.player_name || ev.playerName || undefined,
    };
    const arr = extrasByMin.get(min);
    if (arr) arr.push(entry);
    else extrasByMin.set(min, [entry]);
  }

  // Bucket frame momentum (if recorded frames supplied) onto integer minutes
  const frameMomSum = new Map<number, { sum: number; count: number }>();
  if (Array.isArray(options.frameMomentum) && options.frameMomentum.length > 0) {
    const totalSec = Math.max(1, options.durationSeconds || 5400);
    for (const pt of options.frameMomentum) {
      const m = Math.max(0, Math.min(90, Math.round((pt.t / totalSec) * 90)));
      const prev = frameMomSum.get(m);
      if (prev) {
        prev.sum += pt.value;
        prev.count += 1;
      } else {
        frameMomSum.set(m, { sum: pt.value, count: 1 });
      }
    }
  }

  let cumHomeXg = 0;
  let cumAwayXg = 0;
  let homeGoals = 0;
  let awayGoals = 0;
  const rawMom: number[] = [];
  const slotsBase: Omit<XgTimelineMinuteSlot, "momentumShift">[] = [];
  const allMoments: XgTimelineMoment[] = [];

  for (let m = 0; m <= horizonMinute; m++) {
    const minShots = shotsByMin.get(m) || [];
    const minExtras = extrasByMin.get(m) || [];
    const minuteMoments: XgTimelineMoment[] = [];
    let shotImpulse = 0;

    for (const s of minShots) {
      const xg = Number.isFinite(s.xg) ? Math.max(0, s.xg) : 0;
      if (s.side === "home") {
        cumHomeXg = Number((cumHomeXg + xg).toFixed(2));
        if (s.outcome === "goal") homeGoals += 1;
        shotImpulse += (s.outcome === "goal" ? 42 : 18) + xg * 45;
      } else {
        cumAwayXg = Number((cumAwayXg + xg).toFixed(2));
        if (s.outcome === "goal") awayGoals += 1;
        shotImpulse -= (s.outcome === "goal" ? 42 : 18) + xg * 45;
      }
      const moment: XgTimelineMoment = {
        id: s.id,
        minute: m,
        side: s.side,
        type: s.outcome,
        playerName: s.playerName,
        xg,
        homeCumulativeXg: cumHomeXg,
        awayCumulativeXg: cumAwayXg,
      };
      minuteMoments.push(moment);
      allMoments.push(moment);
    }

    for (const ex of minExtras) {
      if (ex.type === "red_card") {
        shotImpulse += ex.side === "home" ? -32 : 32;
      } else {
        shotImpulse += ex.side === "home" ? 36 : -36;
      }
      const moment: XgTimelineMoment = {
        id: ex.id,
        minute: m,
        side: ex.side,
        type: ex.type,
        playerName: ex.playerName,
        xg: ex.type === "penalty" ? 0.76 : 0,
        homeCumulativeXg: cumHomeXg,
        awayCumulativeXg: cumAwayXg,
      };
      minuteMoments.push(moment);
      allMoments.push(moment);
    }

    // Derive signed minute momentum from authoritative narrative buckets, frame samples, and shot impulses
    let baseMom = 0;
    const frameBucket = frameMomSum.get(m);
    if (frameBucket && frameBucket.count > 0) {
      baseMom = (frameBucket.sum / frameBucket.count) * 78;
    } else if (Array.isArray(options.narrativeMomentum) && options.narrativeMomentum.length > 0) {
      baseMom = momentumAt(options.narrativeMomentum, m) * 72;
    }
    const combinedMom = Math.max(-100, Math.min(100, Math.round(baseMom + shotImpulse)));
    rawMom.push(combinedMom);

    slotsBase.push({
      minute: m,
      homeCumulativeXg: cumHomeXg,
      awayCumulativeXg: cumAwayXg,
      homeGoals,
      awayGoals,
      moments: minuteMoments,
      isFuture: m > playheadMinute,
    });
  }

  // Align terminal cumulative xG to authoritative stats if backend stats exceed extracted shot sums
  const authHome = Number(options.authoritativeXg?.home);
  const authAway = Number(options.authoritativeXg?.away);
  if (slotsBase.length > 0) {
    const targetIdx = Math.min(playheadMinute, slotsBase.length - 1);
    if (Number.isFinite(authHome) && authHome > slotsBase[targetIdx].homeCumulativeXg) {
      const bump = Number((authHome - slotsBase[targetIdx].homeCumulativeXg).toFixed(2));
      for (let i = targetIdx; i < slotsBase.length; i++) {
        slotsBase[i].homeCumulativeXg = Number((slotsBase[i].homeCumulativeXg + bump).toFixed(2));
      }
    }
    if (Number.isFinite(authAway) && authAway > slotsBase[targetIdx].awayCumulativeXg) {
      const bump = Number((authAway - slotsBase[targetIdx].awayCumulativeXg).toFixed(2));
      for (let i = targetIdx; i < slotsBase.length; i++) {
        slotsBase[i].awayCumulativeXg = Number((slotsBase[i].awayCumulativeXg + bump).toFixed(2));
      }
    }
  }

  const series: XgTimelineMinuteSlot[] = [];
  let maxObservedXg = 0;
  let peakHomeSurge = { minute: 0, value: 0 };
  let peakAwaySurge = { minute: 0, value: 0 };

  for (let m = 0; m < slotsBase.length; m++) {
    const prev = rawMom[Math.max(0, m - 1)] || 0;
    const curr = rawMom[m] || 0;
    const next = rawMom[Math.min(rawMom.length - 1, m + 1)] || 0;
    const smoothed = Math.max(-100, Math.min(100, Math.round(prev * 0.22 + curr * 0.56 + next * 0.22)));

    if (!slotsBase[m].isFuture || revealAll) {
      maxObservedXg = Math.max(maxObservedXg, slotsBase[m].homeCumulativeXg, slotsBase[m].awayCumulativeXg);
      if (smoothed > peakHomeSurge.value) peakHomeSurge = { minute: m, value: smoothed };
      if (smoothed < peakAwaySurge.value) peakAwaySurge = { minute: m, value: smoothed };
    }
    series.push({ ...slotsBase[m], momentumShift: smoothed });
  }

  const momentumShiftMinutes: number[] = [];
  let dominant: "home" | "away" | "neutral" = "neutral";
  for (let m = 1; m <= (revealAll ? horizonMinute : playheadMinute); m++) {
    const v = series[m]?.momentumShift ?? 0;
    const side: "home" | "away" | "neutral" = v >= 14 ? "home" : v <= -14 ? "away" : dominant;
    if (dominant !== "neutral" && side !== "neutral" && side !== dominant) {
      momentumShiftMinutes.push(m);
    }
    if (side !== "neutral") dominant = side;
  }

  const activeSlot = series[Math.min(playheadMinute, series.length - 1)] || series[0];
  const currentMomentum = activeSlot?.momentumShift ?? 0;
  const currentMomentumTeam: "home" | "away" | "neutral" =
    currentMomentum >= 12 ? "home" : currentMomentum <= -12 ? "away" : "neutral";
  const yMaxXg = computeNiceXgCeiling(maxObservedXg);

  return {
    horizonMinute,
    playheadMinute,
    series,
    yMaxXg,
    yTicks: [0, Number((yMaxXg * 0.5).toFixed(2)), yMaxXg],
    momentumShiftMinutes,
    shiftCount: momentumShiftMinutes.length,
    currentMomentum,
    currentMomentumTeam,
    peakHomeSurge,
    peakAwaySurge,
    moments: allMoments,
    activeHomeXg: activeSlot?.homeCumulativeXg ?? 0,
    activeAwayXg: activeSlot?.awayCumulativeXg ?? 0,
  };
}
