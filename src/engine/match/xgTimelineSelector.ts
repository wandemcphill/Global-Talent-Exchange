import { MatchXgKeyMoment, MatchXgMinutePoint } from './matchTypes';

export interface XgTimelineSeriesSlot extends MatchXgMinutePoint {
  smoothedMomentum: number;
  moments: MatchXgKeyMoment[];
  isFuture: boolean;
}

export interface XgTimelineChartModel {
  horizonMinute: number;
  playheadMinute: number;
  series: XgTimelineSeriesSlot[];
  yMaxXg: number;
  yTicks: number[];
  momentumShiftMinutes: number[];
  shiftCount: number;
  currentMomentum: number;
  currentMomentumTeam: 'home' | 'away' | 'neutral';
  peakHomeSurge: { minute: number; value: number };
  peakAwaySurge: { minute: number; value: number };
  keyMoments: MatchXgKeyMoment[];
  activeHomeXg: number;
  activeAwayXg: number;
  activeHomeGoals: number;
  activeAwayGoals: number;
}

/** Computes a crisp rounded ceiling for the cumulative xG axis. */
export function computeNiceXgCeiling(rawMaxXg: number): number {
  const safeMax = Math.max(0.6, rawMaxXg);
  const candidates = [1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 8.0, 10.0, 12.0, 15.0, 20.0, 25.0, 30.0, 40.0];
  for (const c of candidates) {
    if (safeMax <= c * 0.92) return c;
  }
  return Math.ceil((safeMax * 1.15) / 5) * 5;
}

/**
 * Transforms raw match minute samples and uncapped xG key moments into a normalized
 * 0..90' timeline series with smoothed momentum shifts, swing markers, and axis bounds.
 */
export function buildXgTimelineChartModel(options: {
  points: MatchXgMinutePoint[];
  keyMoments: MatchXgKeyMoment[];
  currentMinute: number;
  revealFullMatch?: boolean;
}): XgTimelineChartModel {
  const playheadMinute = Math.max(0, Math.min(90, Math.round(options.currentMinute)));
  const pointByMinute = new Map<number, MatchXgMinutePoint>();
  let maxDataMinute = 0;

  for (const pt of options.points) {
    const m = Math.max(0, Math.min(90, Math.round(pt.minute)));
    pointByMinute.set(m, pt);
    if (m > maxDataMinute) maxDataMinute = m;
  }

  const horizonMinute = options.revealFullMatch
    ? Math.max(90, maxDataMinute, playheadMinute)
    : playheadMinute;

  const momentsByMinute = new Map<number, MatchXgKeyMoment[]>();
  const filteredMoments: MatchXgKeyMoment[] = [];
  for (const moment of options.keyMoments) {
    const m = Math.max(0, Math.min(90, Math.round(moment.minute)));
    if (!options.revealFullMatch && m > playheadMinute) continue;
    filteredMoments.push(moment);
    const bucket = momentsByMinute.get(m);
    if (bucket) bucket.push(moment);
    else momentsByMinute.set(m, [moment]);
  }

  // Forward-fill continuous 0..horizonMinute slots so the step curve never has gaps
  const rawSlots: MatchXgMinutePoint[] = [];
  let carry: MatchXgMinutePoint = {
    minute: 0,
    homeCumulativeXg: 0,
    awayCumulativeXg: 0,
    momentumShift: 0,
    homeGoals: 0,
    awayGoals: 0,
  };

  for (let m = 0; m <= horizonMinute; m++) {
    const sample = pointByMinute.get(m);
    if (sample) {
      carry = {
        minute: m,
        homeCumulativeXg: sample.homeCumulativeXg,
        awayCumulativeXg: sample.awayCumulativeXg,
        momentumShift: sample.momentumShift,
        homeGoals: sample.homeGoals,
        awayGoals: sample.awayGoals,
      };
      rawSlots.push(carry);
    } else {
      rawSlots.push({
        minute: m,
        homeCumulativeXg: carry.homeCumulativeXg,
        awayCumulativeXg: carry.awayCumulativeXg,
        momentumShift: 0,
        homeGoals: carry.homeGoals,
        awayGoals: carry.awayGoals,
      });
    }
  }

  // Weighted 3-minute smoothing preserves sharp goal/shot impulses while filtering single-tick noise
  const series: XgTimelineSeriesSlot[] = [];
  let peakHomeSurge = { minute: 0, value: 0 };
  let peakAwaySurge = { minute: 0, value: 0 };
  let maxObservedXg = 0;

  for (let m = 0; m < rawSlots.length; m++) {
    const prev = rawSlots[Math.max(0, m - 1)].momentumShift;
    const curr = rawSlots[m].momentumShift;
    const next = rawSlots[Math.min(rawSlots.length - 1, m + 1)].momentumShift;
    const smoothed = Math.max(-100, Math.min(100, Math.round(prev * 0.22 + curr * 0.56 + next * 0.22)));
    const isFuture = m > playheadMinute;

    if (!isFuture || options.revealFullMatch) {
      maxObservedXg = Math.max(
        maxObservedXg,
        rawSlots[m].homeCumulativeXg,
        rawSlots[m].awayCumulativeXg,
      );
      if (smoothed > peakHomeSurge.value) {
        peakHomeSurge = { minute: m, value: smoothed };
      }
      if (smoothed < peakAwaySurge.value) {
        peakAwaySurge = { minute: m, value: smoothed };
      }
    }

    series.push({
      ...rawSlots[m],
      smoothedMomentum: smoothed,
      moments: momentsByMinute.get(m) ?? [],
      isFuture,
    });
  }

  // Count decisive momentum crossovers across neutral threshold (+/-12) so brief dips don't spam switches
  const momentumShiftMinutes: number[] = [];
  let activeDominant: 'home' | 'away' | 'neutral' = 'neutral';
  for (let m = 1; m <= (options.revealFullMatch ? horizonMinute : playheadMinute); m++) {
    const val = series[m]?.smoothedMomentum ?? 0;
    const nextSide: 'home' | 'away' | 'neutral' =
      val >= 14 ? 'home' : val <= -14 ? 'away' : activeDominant;
    if (
      activeDominant !== 'neutral' &&
      nextSide !== 'neutral' &&
      nextSide !== activeDominant
    ) {
      momentumShiftMinutes.push(m);
    }
    if (nextSide !== 'neutral') {
      activeDominant = nextSide;
    }
  }

  const playheadSlot = series[Math.min(playheadMinute, series.length - 1)] ?? series[0];
  const currentMomentum = playheadSlot?.smoothedMomentum ?? 0;
  const currentMomentumTeam: 'home' | 'away' | 'neutral' =
    currentMomentum >= 12 ? 'home' : currentMomentum <= -12 ? 'away' : 'neutral';

  const yMaxXg = computeNiceXgCeiling(maxObservedXg);
  const yTicks = [0, Number((yMaxXg * 0.5).toFixed(2)), yMaxXg];

  return {
    horizonMinute,
    playheadMinute,
    series,
    yMaxXg,
    yTicks,
    momentumShiftMinutes,
    shiftCount: momentumShiftMinutes.length,
    currentMomentum,
    currentMomentumTeam,
    peakHomeSurge,
    peakAwaySurge,
    keyMoments: filteredMoments,
    activeHomeXg: playheadSlot?.homeCumulativeXg ?? 0,
    activeAwayXg: playheadSlot?.awayCumulativeXg ?? 0,
    activeHomeGoals: playheadSlot?.homeGoals ?? 0,
    activeAwayGoals: playheadSlot?.awayGoals ?? 0,
  };
}
