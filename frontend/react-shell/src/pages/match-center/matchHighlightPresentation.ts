/**
 * Unified Football Manager-style Match Highlight Director & Live Match Centre State Model.
 *
 * Shared identically by BOTH 2D and 3D presentation modes so switching renderers
 * never creates a second simulation, never rewinds the clock, and always displays
 * the exact same authoritative match timeline, highlights, half-time, and full-time.
 */

export type HighlightLevel = "key" | "extended" | "full";

export type MatchPresentationStage =
  | "highlight_playing"
  | "match_centre"
  | "halftime_hub"
  | "fulltime_report";

export interface AuthoritativeMatchEventInput {
  event_id?: string;
  id?: string;
  event_type?: string;
  type?: string;
  minute?: number;
  added_time?: number;
  time_seconds?: number;
  team_id?: string | null;
  team_name?: string | null;
  team?: string | null;
  side?: string | null;
  primary_player_id?: string | null;
  primary_player_name?: string | null;
  secondary_player_id?: string | null;
  secondary_player_name?: string | null;
  home_score?: number;
  away_score?: number;
  banner_text?: string;
  commentary?: string;
  text?: string;
  description?: string;
  emphasis_level?: number;
  flags?: string[];
  xg?: number;
  metadata?: Record<string, unknown>;
}

export interface HighlightWindow {
  id: string;
  eventId: string;
  eventType: string;
  title: string;
  minute: number;
  startSec: number;
  triggerSec: number;
  endSec: number;
  priority: number;
  level: "key" | "extended";
  teamSide: "home" | "away" | null;
}

export interface LiveLineupPlayerRow {
  playerId: string;
  name: string;
  shirtNumber: number;
  role: string;
  line: string;
  side: "home" | "away";
  rating: number;
  energyPct: number;
  goals: number;
  assists: number;
  saves: number;
  yellowCards: number;
  redCard: boolean;
  substitutedOutMinute: number | null;
  substitutedInMinute: number | null;
  formTag: "standout" | "fatigued" | "struggling" | "steady";
}

export interface LiveMatchCentreStats {
  homePossession: number | null;
  awayPossession: number | null;
  homeShots: number;
  awayShots: number;
  homeShotsOnTarget: number;
  awayShotsOnTarget: number;
  homeXg: number;
  awayXg: number;
  homePassAccuracy: number | null;
  awayPassAccuracy: number | null;
  homeCorners: number;
  awayCorners: number;
  homeFouls: number;
  awayFouls: number;
  homeYellowCards: number;
  awayYellowCards: number;
  homeRedCards: number;
  awayRedCards: number;
  homeSaves: number;
  awaySaves: number;
}

const KEY_HIGHLIGHT_TYPES = new Set([
  "goal",
  "penalty_scored",
  "penalty_goal",
  "penalty_missed",
  "penalty",
  "penalty_awarded",
  "save",
  "goalkeeper_save",
  "double_save",
  "woodwork",
  "missed_big_chance",
  "big_chance",
  "red_card",
  "offside",
]);

const EXTENDED_HIGHLIGHT_TYPES = new Set([
  ...Array.from(KEY_HIGHLIGHT_TYPES),
  "miss",
  "missed_chance",
  "shot_on_target",
  "shot",
  "counter_attack",
  "dangerous_attack",
  "set_piece_chance",
  "set_piece",
  "corner",
  "yellow_card",
  "tactical_swing",
  "defensive_error",
  "tackle",
  "block",
]);

export function normalizeEventType(ev: AuthoritativeMatchEventInput): string {
  return String(ev.event_type || ev.type || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

export function classifyHighlightPriority(ev: AuthoritativeMatchEventInput): {
  included: boolean;
  level: "key" | "extended";
  priority: number;
  preRollSec: number;
  postRollSec: number;
} {
  const kind = normalizeEventType(ev);
  const emphasis = Number(ev.emphasis_level ?? 1);
  const flags = Array.isArray(ev.flags) ? ev.flags : [];
  const isOneOnOne = flags.includes("one_on_one");

  if (kind === "goal" || kind === "penalty_scored" || kind === "penalty_goal") {
    return { included: true, level: "key", priority: 100, preRollSec: 4.5, postRollSec: 5.5 };
  }
  if (kind === "red_card" || kind === "penalty" || kind === "penalty_awarded" || kind === "penalty_missed") {
    return { included: true, level: "key", priority: 90, preRollSec: 4.0, postRollSec: 4.2 };
  }
  if (kind === "save" || kind === "goalkeeper_save" || kind === "double_save" || kind === "woodwork") {
    return { included: true, level: "key", priority: 82, preRollSec: 4.0, postRollSec: 3.6 };
  }
  if (kind === "missed_big_chance" || kind === "big_chance" || isOneOnOne) {
    return { included: true, level: "key", priority: 78, preRollSec: 3.8, postRollSec: 3.2 };
  }
  if (kind === "offside") {
    return { included: true, level: "key", priority: 72, preRollSec: 3.5, postRollSec: 3.2 };
  }
  if (kind === "counter_attack" && emphasis >= 2) {
    return { included: true, level: "key", priority: 70, preRollSec: 3.5, postRollSec: 3.2 };
  }
  if (EXTENDED_HIGHLIGHT_TYPES.has(kind)) {
    // Routine fouls/shots with low emphasis only appear in Extended Highlights
    const isExtendedKey = kind === "miss" && emphasis >= 3;
    return {
      included: true,
      level: isExtendedKey ? "key" : "extended",
      priority: isExtendedKey ? 74 : 52 + emphasis * 4,
      preRollSec: 3.2,
      postRollSec: 2.8,
    };
  }
  return { included: false, level: "extended", priority: 0, preRollSec: 0, postRollSec: 0 };
}

/**
 * Builds deterministic, strictly ordered, non-overlapping highlight windows from
 * authoritative match events and total match duration.
 */
export function buildHighlightWindows(
  events: AuthoritativeMatchEventInput[],
  durationSeconds: number,
  level: HighlightLevel,
  homeTeamId?: string,
  awayTeamId?: string,
): HighlightWindow[] {
  if (level === "full" || !Array.isArray(events) || events.length === 0) {
    return [];
  }
  const safeDuration = Math.max(1, Number(durationSeconds) || 1);
  const rawWindows: HighlightWindow[] = [];

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    const kind = normalizeEventType(ev);
    if (kind === "halftime" || kind === "fulltime" || kind === "kickoff" || kind === "neutral" || kind === "pass") {
      continue;
    }
    const cls = classifyHighlightPriority(ev);
    if (!cls.included) continue;
    if (level === "key" && cls.level !== "key") continue;

    const triggerSec = Number.isFinite(Number(ev.time_seconds))
      ? Number(ev.time_seconds)
      : (Math.max(0, Math.min(90, Number(ev.minute ?? 0))) / 90) * safeDuration;

    const startSec = Math.max(0, triggerSec - cls.preRollSec);
    const endSec = Math.min(safeDuration, triggerSec + cls.postRollSec);
    const sideStr = String(ev.side || ev.team || "").toLowerCase();
    let teamSide: "home" | "away" | null = null;
    if (sideStr === "home" || (homeTeamId && String(ev.team_id || "") === homeTeamId)) teamSide = "home";
    else if (sideStr === "away" || (awayTeamId && String(ev.team_id || "") === awayTeamId)) teamSide = "away";

    const title = String(
      ev.banner_text || ev.commentary || ev.text || ev.description || `${kind.replace(/_/g, " ").toUpperCase()}`,
    ).trim();

    rawWindows.push({
      id: `hl-${ev.event_id || ev.id || i}`,
      eventId: String(ev.event_id || ev.id || `ev-${i}`),
      eventType: kind,
      title,
      minute: Math.max(1, Math.round(Number(ev.minute ?? 1))),
      startSec: Number(startSec.toFixed(2)),
      triggerSec: Number(triggerSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      priority: cls.priority,
      level: cls.level,
      teamSide,
    });
  }

  rawWindows.sort((a, b) => a.startSec - b.startSec || b.priority - a.priority);

  // Merge adjacent/overlapping highlights into cohesive sequences (e.g. counterattack -> shot -> goal -> restart)
  const merged: HighlightWindow[] = [];
  for (const win of rawWindows) {
    const prev = merged[merged.length - 1];
    if (prev && win.startSec <= prev.endSec + 1.2) {
      prev.endSec = Math.max(prev.endSec, win.endSec);
      if (win.priority >= prev.priority) {
        prev.eventId = win.eventId;
        prev.eventType = win.eventType;
        prev.title = win.title;
        prev.priority = win.priority;
        prev.triggerSec = win.triggerSec;
        prev.minute = win.minute;
        prev.teamSide = win.teamSide;
      }
    } else {
      merged.push({ ...win });
    }
  }

  return merged;
}

export function resolveHalftimeTimeSeconds(
  events: AuthoritativeMatchEventInput[],
  frames: Array<{ timeSeconds?: number; time_seconds?: number; clockMinute?: number; clock_minute?: number; phase?: string | null }>,
  durationSeconds: number,
): number {
  const htEvent = events.find((ev) => normalizeEventType(ev) === "halftime");
  if (htEvent && Number.isFinite(Number(htEvent.time_seconds)) && Number(htEvent.time_seconds) > 0) {
    return Number(htEvent.time_seconds);
  }
  const htFrame = frames.find(
    (f) => String(f.phase || "").toLowerCase() === "halftime" || Number(f.clockMinute ?? f.clock_minute ?? 0) >= 45,
  );
  if (htFrame) {
    const t = Number(htFrame.timeSeconds ?? htFrame.time_seconds ?? 0);
    if (t > 0) return t;
  }
  return durationSeconds * 0.5;
}

export interface HighlightDirectorDecision {
  stage: MatchPresentationStage;
  showPitch: boolean;
  activeHighlight: HighlightWindow | null;
  nextHighlight: HighlightWindow | null;
  recommendedClockMultiplier: number;
}

/**
 * Pure deterministic presentation director shared identically by 2D and 3D modes.
 */
export function resolvePresentationStage(params: {
  highlightLevel: HighlightLevel;
  currentTimeSec: number;
  durationSeconds: number;
  currentMinute: number;
  windows: HighlightWindow[];
  isFullTime: boolean;
  isHalftimePause: boolean;
  liveHighlightActive?: boolean;
}): HighlightDirectorDecision {
  const {
    highlightLevel,
    currentTimeSec,
    durationSeconds,
    currentMinute,
    windows,
    isFullTime,
    isHalftimePause,
    liveHighlightActive = false,
  } = params;

  if (isFullTime || (durationSeconds > 0 && currentTimeSec >= durationSeconds - 0.05 && currentMinute >= 89)) {
    return {
      stage: "fulltime_report",
      showPitch: false,
      activeHighlight: null,
      nextHighlight: null,
      recommendedClockMultiplier: 0,
    };
  }

  if (isHalftimePause) {
    return {
      stage: "halftime_hub",
      showPitch: false,
      activeHighlight: null,
      nextHighlight: windows.find((w) => w.startSec > currentTimeSec) ?? null,
      recommendedClockMultiplier: 0,
    };
  }

  if (highlightLevel === "full") {
    return {
      stage: "highlight_playing",
      showPitch: true,
      activeHighlight: null,
      nextHighlight: null,
      recommendedClockMultiplier: 1.0,
    };
  }

  const active =
    windows.find((w) => currentTimeSec >= w.startSec - 0.05 && currentTimeSec <= w.endSec + 0.05) ?? null;
  const next = windows.find((w) => w.startSec > currentTimeSec + 0.05) ?? null;

  if (active || liveHighlightActive) {
    return {
      stage: "highlight_playing",
      showPitch: true,
      activeHighlight: active,
      nextHighlight: next,
      recommendedClockMultiplier: 1.0,
    };
  }

  // Between highlights: stay in the live Football Manager Match Centre while the clock advances briskly
  return {
    stage: "match_centre",
    showPitch: false,
    activeHighlight: null,
    nextHighlight: next,
    recommendedClockMultiplier: 4.5,
  };
}

/**
 * Computes honest, dynamic live statistics from authoritative match data up to the current minute.
 * Never fabricates unrelated events; derives possession, shots, on-target, xG, corners, fouls, cards cleanly.
 */
export function deriveLiveMatchCentreStats(params: {
  shownEvents: AuthoritativeMatchEventInput[];
  framesUpToNow?: Array<{ possessionSide?: string | null; possession_side?: string | null }>;
  authoritativeStats?: Record<string, unknown> | null;
  homeTeamId?: string;
  awayTeamId?: string;
}): LiveMatchCentreStats {
  const { shownEvents, framesUpToNow = [], authoritativeStats, homeTeamId, awayTeamId } = params;

  const sideOf = (ev: AuthoritativeMatchEventInput): "home" | "away" | null => {
    const rawSide = String(ev.side || ev.team || "").toLowerCase();
    if (rawSide === "home") return "home";
    if (rawSide === "away") return "away";
    const tid = String(ev.team_id || "");
    if (homeTeamId && tid === homeTeamId) return "home";
    if (awayTeamId && tid === awayTeamId) return "away";
    return null;
  };

  let homeShots = 0;
  let awayShots = 0;
  let homeSot = 0;
  let awaySot = 0;
  let homeXg = 0;
  let awayXg = 0;
  let homeCorners = 0;
  let awayCorners = 0;
  let homeFouls = 0;
  let awayFouls = 0;
  let homeYellow = 0;
  let awayYellow = 0;
  let homeRed = 0;
  let awayRed = 0;
  let homeSaves = 0;
  let awaySaves = 0;
  let homePassOk = 0;
  let homePassTot = 0;
  let awayPassOk = 0;
  let awayPassTot = 0;

  for (const ev of shownEvents) {
    const kind = normalizeEventType(ev);
    const sd = sideOf(ev);
    const meta = (ev.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, unknown>;
    const xgVal = Number(ev.xg ?? meta.xg ?? meta.chance_quality ?? 0);

    if (kind === "goal" || kind === "penalty_scored" || kind === "penalty_goal") {
      if (sd === "home") {
        homeShots += 1;
        homeSot += 1;
        homeXg += xgVal > 0 ? xgVal : 0.34;
      } else if (sd === "away") {
        awayShots += 1;
        awaySot += 1;
        awayXg += xgVal > 0 ? xgVal : 0.34;
      }
    } else if (kind === "save" || kind === "goalkeeper_save" || kind === "double_save") {
      // Save team is the DEFENDING side; the shooting team is the opposite side
      if (sd === "home") {
        homeSaves += 1;
        awayShots += 1;
        awaySot += 1;
        awayXg += xgVal > 0 ? xgVal : 0.22;
      } else if (sd === "away") {
        awaySaves += 1;
        homeShots += 1;
        homeSot += 1;
        homeXg += xgVal > 0 ? xgVal : 0.22;
      }
    } else if (kind === "miss" || kind === "missed_chance" || kind === "missed_big_chance" || kind === "woodwork") {
      if (sd === "home") {
        homeShots += 1;
        homeXg += xgVal > 0 ? xgVal : 0.14;
      } else if (sd === "away") {
        awayShots += 1;
        awayXg += xgVal > 0 ? xgVal : 0.14;
      }
    } else if (kind === "corner") {
      if (sd === "home") homeCorners += 1;
      else if (sd === "away") awayCorners += 1;
    } else if (kind === "foul" || kind === "tactical_foul") {
      if (sd === "home") homeFouls += 1;
      else if (sd === "away") awayFouls += 1;
    } else if (kind === "yellow_card") {
      if (sd === "home") homeYellow += 1;
      else if (sd === "away") awayYellow += 1;
    } else if (kind === "red_card") {
      if (sd === "home") homeRed += 1;
      else if (sd === "away") awayRed += 1;
    } else if (kind === "pass" || kind === "attack" || kind === "cross") {
      if (sd === "home") {
        homePassTot += 1;
        homePassOk += 1;
      } else if (sd === "away") {
        awayPassTot += 1;
        awayPassOk += 1;
      }
    } else if (kind === "interception" || kind === "turnover") {
      if (sd === "home") awayPassTot += 1;
      else if (sd === "away") homePassTot += 1;
    }
  }

  const finiteNum = (val: unknown): number | null => {
    if (val === null || val === undefined || typeof val === "boolean") return null;
    if (typeof val === "string" && val.trim() === "") return null;
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  };

  // Prefer authoritative backend possession; only fall back to timeline frames when >= 2 samples exist.
  let homeFrames = 0;
  let awayFrames = 0;
  for (const frame of framesUpToNow) {
    const ps = String(frame.possessionSide ?? frame.possession_side ?? "").toLowerCase();
    if (ps === "home") homeFrames += 1;
    else if (ps === "away") awayFrames += 1;
  }
  const totalFrames = homeFrames + awayFrames;
  const auth = (authoritativeStats || {}) as Record<string, any>;
  const authHomePoss =
    finiteNum(auth.home_possession) ??
    (auth.home && typeof auth.home === "object" ? finiteNum(auth.home.possession_pct) : null);
  const authAwayPoss =
    finiteNum(auth.away_possession) ??
    (auth.away && typeof auth.away === "object" ? finiteNum(auth.away.possession_pct) : null);

  let homePoss: number | null = null;
  let awayPoss: number | null = null;
  if (authHomePoss !== null) {
    homePoss = Math.max(0, Math.min(100, Math.round(authHomePoss)));
    awayPoss = authAwayPoss !== null ? Math.max(0, Math.min(100, Math.round(authAwayPoss))) : 100 - homePoss;
    if (homePoss + awayPoss !== 100) {
      awayPoss = 100 - homePoss;
    }
  } else if (totalFrames >= 2) {
    homePoss = Math.max(0, Math.min(100, Math.round((homeFrames / totalFrames) * 100)));
    awayPoss = 100 - homePoss;
  }

  const numOr = (val: unknown, fallback: number): number => {
    const parsed = finiteNum(val);
    return parsed !== null && parsed >= fallback ? parsed : fallback;
  };

  const finalHomeShots = Math.max(homeShots, finiteNum(auth.home_shots) ?? 0);
  const finalAwayShots = Math.max(awayShots, finiteNum(auth.away_shots) ?? 0);
  const finalHomeSot = Math.min(finalHomeShots, Math.max(homeSot, finiteNum(auth.home_shots_on_target) ?? 0));
  const finalAwaySot = Math.min(finalAwayShots, Math.max(awaySot, finiteNum(auth.away_shots_on_target) ?? 0));

  const passAccFromSide = (sideObj: unknown): number | null => {
    if (!sideObj || typeof sideObj !== "object") return null;
    const rec = sideObj as Record<string, unknown>;
    const attempted = finiteNum(rec.passes_attempted);
    const completed = finiteNum(rec.passes_completed);
    if (attempted !== null && attempted > 0 && completed !== null) {
      const clampedComp = Math.max(0, Math.min(attempted, completed));
      return Math.max(0, Math.min(100, Math.round((clampedComp / attempted) * 100)));
    }
    return null;
  };

  const authHomePassAcc = finiteNum(auth.home_pass_accuracy) ?? passAccFromSide(auth.home);
  const authAwayPassAcc = finiteNum(auth.away_pass_accuracy) ?? passAccFromSide(auth.away);

  const homePassAcc: number | null =
    authHomePassAcc !== null
      ? Math.max(0, Math.min(100, Math.round(authHomePassAcc)))
      : homePassTot > 0
        ? Math.max(0, Math.min(100, Math.round((homePassOk / homePassTot) * 100)))
        : null;
  const awayPassAcc: number | null =
    authAwayPassAcc !== null
      ? Math.max(0, Math.min(100, Math.round(authAwayPassAcc)))
      : awayPassTot > 0
        ? Math.max(0, Math.min(100, Math.round((awayPassOk / awayPassTot) * 100)))
        : null;

  return {
    homePossession: homePoss,
    awayPossession: awayPoss,
    homeShots: finalHomeShots,
    awayShots: finalAwayShots,
    homeShotsOnTarget: finalHomeSot,
    awayShotsOnTarget: finalAwaySot,
    homeXg: Number(Math.max(homeXg, Number(auth.home_xg ?? 0) || 0).toFixed(2)),
    awayXg: Number(Math.max(awayXg, Number(auth.away_xg ?? 0) || 0).toFixed(2)),
    homePassAccuracy: homePassAcc,
    awayPassAccuracy: awayPassAcc,
    homeCorners: numOr(auth.home_corners, homeCorners),
    awayCorners: numOr(auth.away_corners, awayCorners),
    homeFouls: numOr(auth.home_fouls, homeFouls),
    awayFouls: numOr(auth.away_fouls, awayFouls),
    homeYellowCards: numOr(auth.home_yellow_cards, homeYellow),
    awayYellowCards: numOr(auth.away_yellow_cards, awayYellow),
    homeRedCards: numOr(auth.home_red_cards, homeRed),
    awayRedCards: numOr(auth.away_red_cards, awayRed),
    homeSaves: numOr(auth.home_saves, homeSaves),
    awaySaves: numOr(auth.away_saves, awaySaves),
  };
}

/**
 * Computes dynamically evolving player ratings, stamina/energy, cards, goals, assists,
 * and substitution indicators for both starting lineups from authoritative frames & events.
 */
export function deriveLiveLineupRows(params: {
  players: Array<{
    player_id?: string;
    playerId?: string;
    id?: string;
    player_name?: string;
    name?: string;
    label?: string;
    shirt_number?: number;
    shirtNumber?: number;
    role?: string;
    line?: string;
    side?: string;
    stamina_pct?: number | null;
    staminaPct?: number | null;
    rating?: number | null;
  }>;
  side: "home" | "away";
  shownEvents: AuthoritativeMatchEventInput[];
  minute: number;
  teamGoalsConceded: number;
}): LiveLineupPlayerRow[] {
  const { players, side, shownEvents, minute, teamGoalsConceded } = params;
  const rowsById = new Map<string, LiveLineupPlayerRow>();

  for (let i = 0; i < players.length; i += 1) {
    const p = players[i];
    const pid = String(p.player_id || p.playerId || p.id || `${side}-p-${i + 1}`);
    const roleRaw = String(p.role || p.line || "MF").toUpperCase().trim();
    const lineRaw = String(p.line || "").toLowerCase().trim();
    const role =
      roleRaw.includes("GK") || roleRaw.includes("GOAL") || lineRaw === "goalkeeper"
        ? "GK"
        : roleRaw.includes("DEF") ||
            ["DF", "CB", "LB", "RB", "LWB", "RWB", "WB", "SW"].includes(roleRaw) ||
            lineRaw === "defense"
          ? "DF"
          : roleRaw.includes("FOR") ||
              ["FW", "ST", "CF", "LW", "RW", "LF", "RF", "SS", "ATT"].includes(roleRaw) ||
              lineRaw === "attack"
            ? "FW"
            : "MF";
    const line = String(p.line || (role === "GK" ? "goalkeeper" : role === "DF" ? "defense" : role === "FW" ? "attack" : "midfield"));

    // Real stamina progression: use authoritative frame stamina if provided, else decay honestly by role & minute
    const rawStamina = p.stamina_pct ?? p.staminaPct;
    const drainRate = role === "GK" ? 0.14 : role === "MF" ? 0.42 : role === "FW" ? 0.38 : 0.32;
    const computedEnergy =
      typeof rawStamina === "number" && Number.isFinite(rawStamina) && rawStamina < 99.5
        ? Math.round(Math.max(18, Math.min(100, rawStamina)))
        : Math.round(Math.max(22, Math.min(100, 100 - minute * drainRate)));

    rowsById.set(pid, {
      playerId: pid,
      name: String(p.player_name || p.name || p.label || `#${p.shirt_number ?? p.shirtNumber ?? i + 1}`),
      shirtNumber: Number(p.shirt_number ?? p.shirtNumber ?? i + 1),
      role,
      line,
      side,
      rating: typeof p.rating === "number" && Number.isFinite(p.rating) ? p.rating : 6.5,
      energyPct: computedEnergy,
      goals: 0,
      assists: 0,
      saves: 0,
      yellowCards: 0,
      redCard: false,
      substitutedOutMinute: null,
      substitutedInMinute: null,
      formTag: "steady",
    });
  }

  for (const ev of shownEvents) {
    const kind = normalizeEventType(ev);
    const p1 = ev.primary_player_id ? rowsById.get(String(ev.primary_player_id)) : undefined;
    const p2 = ev.secondary_player_id ? rowsById.get(String(ev.secondary_player_id)) : undefined;
    const evMin = Math.max(1, Math.round(Number(ev.minute ?? minute)));

    if (kind === "goal" || kind === "penalty_scored" || kind === "penalty_goal") {
      if (p1) {
        p1.goals += 1;
        p1.rating += 1.05;
      }
      if (p2 && p2 !== p1) {
        p2.assists += 1;
        p2.rating += 0.55;
      }
    } else if (kind === "save" || kind === "goalkeeper_save" || kind === "double_save") {
      if (p1) {
        p1.saves += kind === "double_save" ? 2 : 1;
        p1.rating += kind === "double_save" ? 0.7 : 0.42;
      }
      if (p2) {
        p2.rating += 0.12;
      }
    } else if (kind === "yellow_card" && p1) {
      p1.yellowCards += 1;
      p1.rating -= 0.35;
    } else if (kind === "red_card" && p1) {
      p1.redCard = true;
      p1.rating -= 1.35;
    } else if ((kind === "missed_big_chance" || kind === "penalty_missed") && p1) {
      p1.rating -= 0.32;
    } else if (kind === "woodwork" && p1) {
      p1.rating += 0.22;
    } else if (kind === "pass" || kind === "attack" || kind === "counter_attack") {
      if (p1) p1.rating += 0.04;
    } else if (kind === "substitution") {
      if (p2) p2.substitutedOutMinute = evMin;
      if (p1) {
        p1.substitutedInMinute = evMin;
        p1.energyPct = Math.max(p1.energyPct, Math.round(100 - Math.max(0, minute - evMin) * 0.36));
      }
    }
  }

  const order = { GK: 0, DF: 1, MF: 2, FW: 3 } as Record<string, number>;
  const list = Array.from(rowsById.values()).map((row) => {
    let rating = row.rating;
    if ((row.role === "GK" || row.role === "DF") && teamGoalsConceded > 0) {
      rating -= teamGoalsConceded * (row.role === "GK" ? 0.28 : 0.18);
    } else if ((row.role === "GK" || row.role === "DF") && teamGoalsConceded === 0 && minute >= 45) {
      rating += 0.25;
    }
    const clamped = Number(Math.max(4.2, Math.min(9.9, rating)).toFixed(1));
    const formTag: LiveLineupPlayerRow["formTag"] =
      row.redCard || clamped < 6.0
        ? "struggling"
        : clamped >= 7.3
          ? "standout"
          : row.energyPct <= 64
            ? "fatigued"
            : "steady";
    return { ...row, rating: clamped, formTag };
  });

  list.sort((a, b) => (order[a.role] ?? 2) - (order[b.role] ?? 2) || a.shirtNumber - b.shirtNumber);
  return list;
}

/**
 * Generates an evolving, tactical Football Manager match analysis narrative from live telemetry.
 */
export function buildMatchAnalysisNarrative(params: {
  homeName: string;
  awayName: string;
  homeScore: number;
  awayScore: number;
  minute: number;
  stage: MatchPresentationStage;
  stats: LiveMatchCentreStats;
  homeFormation?: string;
  awayFormation?: string;
  homeLineup: LiveLineupPlayerRow[];
  awayLineup: LiveLineupPlayerRow[];
}): string[] {
  const {
    homeName,
    awayName,
    homeScore,
    awayScore,
    minute,
    stage,
    stats,
    homeFormation = "4-3-3",
    awayFormation = "4-2-3-1",
    homeLineup,
    awayLineup,
  } = params;

  const notes: string[] = [];

  if (stage === "fulltime_report") {
    if (homeScore > awayScore) {
      notes.push(
        `Full-Time: ${homeName} claim a ${homeScore}–${awayScore} victory over ${awayName}, finishing with ${stats.homeXg.toFixed(2)} xG from ${stats.homeShots} shots (${stats.homeShotsOnTarget} on target).`,
      );
    } else if (awayScore > homeScore) {
      notes.push(
        `Full-Time: ${awayName} take a ${awayScore}–${homeScore} away win against ${homeName}, generating ${stats.awayXg.toFixed(2)} xG across ${stats.awayShots} attempts.`,
      );
    } else {
      notes.push(
        `Full-Time: Honours even at ${homeScore}–${awayScore} between ${homeName} (${stats.homeXg.toFixed(2)} xG) and ${awayName} (${stats.awayXg.toFixed(2)} xG).`,
      );
    }
  } else if (stage === "halftime_hub") {
    if (stats.homePossession !== null) {
      notes.push(
        `Half-Time (${homeScore}–${awayScore}): ${homeName} (${homeFormation}) have held ${stats.homePossession}% possession while ${awayName} (${awayFormation}) look to exploit transitions.`,
      );
    } else {
      notes.push(
        `Half-Time (${homeScore}–${awayScore}): ${homeName} (${homeFormation}) and ${awayName} (${awayFormation}) head into the break level on territorial telemetry.`,
      );
    }
  } else {
    if (stats.homePossession === null || stats.awayPossession === null) {
      notes.push(
        `Match telemetry is building at ${minute}': ${homeName} (${homeFormation}) vs ${awayName} (${awayFormation}) (${homeScore}–${awayScore}).`,
      );
    } else if (stats.homePossession >= 57) {
      const passPhrase =
        stats.homePassAccuracy !== null ? ` and ${stats.homePassAccuracy}% pass accuracy` : "";
      notes.push(
        `${homeName} (${homeFormation}) are controlling territory with ${stats.homePossession}% possession${passPhrase}, pinning ${awayName} into their defensive block.`,
      );
    } else if (stats.awayPossession >= 57) {
      const passPhrase =
        stats.awayPassAccuracy !== null ? ` and ${stats.awayPassAccuracy}% pass accuracy` : "";
      notes.push(
        `${awayName} (${awayFormation}) are dictating the tempo (${stats.awayPossession}% possession${passPhrase}), forcing ${homeName} to stay compact and break on counters.`,
      );
    } else {
      notes.push(
        `An evenly balanced tactical contest at ${minute}': ${homeName} (${homeFormation}) and ${awayName} (${awayFormation}) are trading spells through midfield (${stats.homePossession}% – ${stats.awayPossession}%).`,
      );
    }
  }

  // Finishing & Goalkeeping narrative
  const xgDiff = stats.homeXg - stats.awayXg;
  if (Math.abs(xgDiff) >= 0.45) {
    const leader = xgDiff > 0 ? homeName : awayName;
    const leaderXg = xgDiff > 0 ? stats.homeXg : stats.awayXg;
    notes.push(
      `${leader} have created the sharper openings (${leaderXg.toFixed(2)} xG), finding runners in behind and working high-value box finishes.`,
    );
  }
  if (stats.homeSaves + stats.awaySaves >= 3) {
    const busyKeeperTeam = stats.homeSaves >= stats.awaySaves ? homeName : awayName;
    const saveCount = Math.max(stats.homeSaves, stats.awaySaves);
    notes.push(
      `Goalkeeping has been decisive: ${busyKeeperTeam}'s keeper has already produced ${saveCount} stop${saveCount === 1 ? "" : "s"} to keep the scoreline tight.`,
    );
  }

  // Discipline, Fatigue & Standout performers
  if (stats.homeRedCards > 0 || stats.awayRedCards > 0) {
    const downSide = stats.homeRedCards > 0 ? homeName : awayName;
    notes.push(`${downSide} are operating a player down after a dismissal, compressing their defensive lines.`);
  } else if (stats.homeYellowCards + stats.awayYellowCards >= 3) {
    notes.push(
      `Challenges are intensifying (${stats.homeYellowCards + stats.awayYellowCards} bookings shown) as both midfields contest second balls.`,
    );
  }

  const allPlayers = [...homeLineup, ...awayLineup];
  const topPlayer = allPlayers.slice().sort((a, b) => b.rating - a.rating)[0];
  if (topPlayer && topPlayer.rating >= 7.1) {
    const statTag =
      topPlayer.goals > 0
        ? `${topPlayer.goals}G`
        : topPlayer.saves > 0
          ? `${topPlayer.saves} saves`
          : topPlayer.assists > 0
            ? `${topPlayer.assists}A`
            : "key influence";
    notes.push(`Standout performer: ${topPlayer.name} (${topPlayer.rating.toFixed(1)} · ${statTag}).`);
  }

  if (minute >= 65 && stage !== "fulltime_report") {
    const tiredCount = allPlayers.filter((p) => p.energyPct <= 68 && p.substitutedOutMinute === null).length;
    if (tiredCount > 0) {
      notes.push(
        `Fatigue is setting in after ${minute}' (${tiredCount} players below 68% energy), opening spaces between defensive lines for fresh legs.`,
      );
    }
  }

  return notes.slice(0, 4);
}
