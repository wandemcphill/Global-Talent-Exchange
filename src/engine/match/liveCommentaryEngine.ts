import { MatchEventRecord, MatchSnapshot, TacticalApproach } from './matchTypes';
import { PITCH_LENGTH, PITCH_WIDTH } from './footballMatchEngine';

export type CommentaryCategory = 'match_event' | 'tactical_analysis';

export type CommentaryTone = 'headline' | 'play_by_play' | 'tactical' | 'alert';

export type CommentaryProviderSource = 'openai_sse' | 'gtex_grounded_sse' | 'gtex_grounded_local';

export type CommentaryFilterMode =
  | 'all'
  | 'goal'
  | 'card'
  | 'missed_chance'
  | 'save'
  | 'offside_goal'
  | 'match_event'
  | 'tactical_analysis';

export interface PitchZoneDescriptor {
  third: 'defensive_third' | 'middle_third' | 'final_third';
  lane: 'left_wing' | 'left_half_space' | 'central_corridor' | 'right_half_space' | 'right_wing';
  label: string;
}

export interface TacticalTelemetryContext {
  matchId: string;
  minute: number;
  phase: MatchSnapshot['phase'];
  homeClubName: string;
  homeShortCode: string;
  awayClubName: string;
  awayShortCode: string;
  homeManager: string;
  awayManager: string;
  homeFormation: string;
  awayFormation: string;
  homeApproach: TacticalApproach;
  awayApproach: TacticalApproach;
  homeGoals: number;
  awayGoals: number;
  homePossessionPct: number;
  awayPossessionPct: number;
  homeShots: number;
  awayShots: number;
  homeShotsOnTarget: number;
  awayShotsOnTarget: number;
  homeXg: number;
  awayXg: number;
  homeDefLineM: number;
  awayDefLineM: number;
  homeFinalThirdRegains: number;
  awayFinalThirdRegains: number;
  homeAvgStaminaPct: number;
  awayAvgStaminaPct: number;
  homeSubsUsed: number;
  awaySubsUsed: number;
  mostFatiguedHomePlayer: { name: string; role: string; staminaPct: number } | null;
  ballZone: PitchZoneDescriptor;
}

export interface CommentaryMemoryState {
  savesByTeam: { home: number; away: number };
  shotsByPlayer: Record<string, number>;
  goalsByPlayer: Record<string, number>;
  tacklesByTeam: { home: number; away: number };
  lastTacticalPulseMinute: number;
  totalEmitted: number;
}

export interface LiveCommentaryEntry {
  id: string;
  matchId: string;
  eventId: string;
  minute: number;
  second: number;
  category: CommentaryCategory;
  tone: CommentaryTone;
  eventType: MatchEventRecord['type'] | 'tactical_pulse';
  team: 'home' | 'away' | 'neutral';
  headline: string;
  text: string;
  tacticalTag: string;
  zoneLabel: string;
  provider: CommentaryProviderSource;
  isStreaming: boolean;
  createdAtMs: number;
}

export interface CommentaryStreamRequestPayload {
  matchId: string;
  mode: CommentaryCategory;
  event?: {
    id: string;
    minute: number;
    second: number;
    team: 'home' | 'away' | 'neutral';
    type: MatchEventRecord['type'];
    playerName?: string;
    assistName?: string;
    commentary: string;
    xg?: number;
    ballX: number;
    ballZ: number;
  };
  tacticalContext: TacticalTelemetryContext;
  memorySummary: {
    homeSaves: number;
    awaySaves: number;
    playerGoalsSoFar: number;
    playerShotsSoFar: number;
  };
}

export interface GroundedCommentaryDraft {
  headline: string;
  text: string;
  tone: CommentaryTone;
  tacticalTag: string;
  zoneLabel: string;
}

const VALID_EVENT_TYPES = new Set<MatchEventRecord['type']>([
  'kickoff',
  'pass',
  'tackle',
  'interception',
  'shot',
  'missed_chance',
  'save',
  'goal',
  'offside_goal',
  'var_check',
  'yellow_card',
  'red_card',
  'penalty',
  'injury',
  'substitution',
  'halftime',
  'fulltime',
]);

const VALID_APPROACHES = new Set<TacticalApproach>([
  'tiki-taka',
  'high-press',
  'possession',
  'balanced',
  'wing-play',
  'low-block-counter',
]);

const VALID_PHASES = new Set<MatchSnapshot['phase']>([
  'pre_match',
  'lineups',
  'first_half',
  'halftime',
  'second_half',
  'full_time',
]);

/**
 * Deterministic 32-bit FNV-1a hash matching GTEX_COMMENTARY_ENGINE.md replay stability invariant.
 */
export function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function createInitialCommentaryMemory(): CommentaryMemoryState {
  return {
    savesByTeam: { home: 0, away: 0 },
    shotsByPlayer: {},
    goalsByPlayer: {},
    tacklesByTeam: { home: 0, away: 0 },
    lastTacticalPulseMinute: -10,
    totalEmitted: 0,
  };
}

export function describePitchZone(
  ballX: number,
  ballZ: number,
  attackingTeam: 'home' | 'away' | 'neutral',
): PitchZoneDescriptor {
  const clampedX = Math.max(0, Math.min(PITCH_LENGTH, ballX));
  const clampedZ = Math.max(0, Math.min(PITCH_WIDTH, ballZ));
  const progressX =
    attackingTeam === 'away' ? (PITCH_LENGTH - clampedX) / PITCH_LENGTH : clampedX / PITCH_LENGTH;

  let third: PitchZoneDescriptor['third'] = 'middle_third';
  if (progressX < 0.34) {
    third = 'defensive_third';
  } else if (progressX >= 0.67) {
    third = 'final_third';
  }

  const widthRatio = clampedZ / PITCH_WIDTH;
  let lane: PitchZoneDescriptor['lane'] = 'central_corridor';
  if (widthRatio < 0.2) lane = 'left_wing';
  else if (widthRatio < 0.38) lane = 'left_half_space';
  else if (widthRatio <= 0.62) lane = 'central_corridor';
  else if (widthRatio <= 0.8) lane = 'right_half_space';
  else lane = 'right_wing';

  const thirdLabel =
    third === 'final_third'
      ? 'Final Third'
      : third === 'defensive_third'
        ? 'Build-Up Third'
        : 'Midfield Zone';

  const laneLabel =
    lane === 'left_wing'
      ? 'Left Touchline'
      : lane === 'left_half_space'
        ? 'Left Half-Space'
        : lane === 'right_half_space'
          ? 'Right Half-Space'
          : lane === 'right_wing'
            ? 'Right Touchline'
            : 'Central Channel';

  return {
    third,
    lane,
    label: `${thirdLabel} · ${laneLabel}`,
  };
}

export function buildTacticalTelemetryContext(snapshot: MatchSnapshot): TacticalTelemetryContext {
  const totalPoss = Math.max(
    1,
    snapshot.stats.home.possessionTicks + snapshot.stats.away.possessionTicks,
  );
  const homePossessionPct = Math.round((snapshot.stats.home.possessionTicks / totalPoss) * 100);
  const awayPossessionPct = 100 - homePossessionPct;

  const homeOutfield = snapshot.players
    .filter((p) => p.team === 'home' && p.role !== 'GK')
    .sort((a, b) => a.staminaPct - b.staminaPct);

  const tired = homeOutfield[0]
    ? {
        name: homeOutfield[0].name,
        role: homeOutfield[0].role,
        staminaPct: Math.round(homeOutfield[0].staminaPct),
      }
    : null;

  return {
    matchId: snapshot.matchId,
    minute: snapshot.minute,
    phase: snapshot.phase,
    homeClubName: snapshot.home.clubName,
    homeShortCode: snapshot.home.shortCode,
    awayClubName: snapshot.away.clubName,
    awayShortCode: snapshot.away.shortCode,
    homeManager: snapshot.home.managerName,
    awayManager: snapshot.away.managerName,
    homeFormation: snapshot.home.tactics.formation,
    awayFormation: snapshot.away.tactics.formation,
    homeApproach: snapshot.home.tactics.approach,
    awayApproach: snapshot.away.tactics.approach,
    homeGoals: snapshot.stats.home.goals,
    awayGoals: snapshot.stats.away.goals,
    homePossessionPct,
    awayPossessionPct,
    homeShots: snapshot.stats.home.shots,
    awayShots: snapshot.stats.away.shots,
    homeShotsOnTarget: snapshot.stats.home.shotsOnTarget,
    awayShotsOnTarget: snapshot.stats.away.shotsOnTarget,
    homeXg: Number(snapshot.stats.home.xg.toFixed(2)),
    awayXg: Number(snapshot.stats.away.xg.toFixed(2)),
    homeDefLineM: Math.round(snapshot.stats.home.avgDefensiveLineX),
    awayDefLineM: Math.round(snapshot.stats.away.avgDefensiveLineX),
    homeFinalThirdRegains: snapshot.stats.home.finalThirdRegains,
    awayFinalThirdRegains: snapshot.stats.away.finalThirdRegains,
    homeAvgStaminaPct: Math.round(snapshot.stats.home.avgStaminaPct),
    awayAvgStaminaPct: Math.round(snapshot.stats.away.avgStaminaPct),
    homeSubsUsed: snapshot.stats.home.substitutionsUsed,
    awaySubsUsed: snapshot.stats.away.substitutionsUsed,
    mostFatiguedHomePlayer: tired,
    ballZone: describePitchZone(
      snapshot.ball.x,
      snapshot.ball.z,
      snapshot.ball.lastTouchTeam,
    ),
  };
}

export function advanceCommentaryMemory(
  memory: CommentaryMemoryState,
  event: MatchEventRecord,
): CommentaryMemoryState {
  const next: CommentaryMemoryState = {
    savesByTeam: { ...memory.savesByTeam },
    shotsByPlayer: { ...memory.shotsByPlayer },
    goalsByPlayer: { ...memory.goalsByPlayer },
    tacklesByTeam: { ...memory.tacklesByTeam },
    lastTacticalPulseMinute: memory.lastTacticalPulseMinute,
    totalEmitted: memory.totalEmitted + 1,
  };

  if (event.type === 'save' && (event.team === 'home' || event.team === 'away')) {
    next.savesByTeam[event.team] += 1;
  }
  if (event.type === 'shot' && event.playerName) {
    next.shotsByPlayer[event.playerName] = (next.shotsByPlayer[event.playerName] || 0) + 1;
  }
  if (event.type === 'goal' && event.playerName) {
    next.goalsByPlayer[event.playerName] = (next.goalsByPlayer[event.playerName] || 0) + 1;
  }
  if ((event.type === 'tackle' || event.type === 'interception') && (event.team === 'home' || event.team === 'away')) {
    next.tacklesByTeam[event.team] += 1;
  }

  return next;
}

function pickPhrase(pool: readonly string[], seedKey: string): string {
  const idx = fnv1aHash(seedKey) % pool.length;
  return pool[idx];
}

function formatApproachName(approach: TacticalApproach): string {
  switch (approach) {
    case 'tiki-taka':
      return 'tiki-taka short-passing carousel';
    case 'high-press':
      return 'high press';
    case 'possession':
      return 'possession structure';
    case 'wing-play':
      return 'wide-channel overload';
    case 'low-block-counter':
      return 'compact low-block counter';
    default:
      return 'balanced mid-block';
  }
}

function buildLateMatchClause(
  ctx: TacticalTelemetryContext,
  team: 'home' | 'away' | 'neutral',
): string {
  if (ctx.minute < 75) return '';
  const diff = ctx.homeGoals - ctx.awayGoals;
  if (diff === 0) {
    return ` With the score locked at ${ctx.homeGoals}-${ctx.awayGoals} entering the closing stages, every duel carries decisive weight.`;
  }
  const leadingClub = diff > 0 ? ctx.homeClubName : ctx.awayClubName;
  const chasingClub = diff > 0 ? ctx.awayClubName : ctx.homeClubName;
  if ((team === 'home' && diff < 0) || (team === 'away' && diff > 0)) {
    return ` ${chasingClub} are committing numbers forward in search of a late reply.`;
  }
  return ` ${leadingClub} are managing the tempo carefully to protect their advantage.`;
}

/**
 * Generates strictly fact-grounded play-by-play commentary from an authoritative MatchEvent.
 * Adheres to GTEX_COMMENTARY_ENGINE.md: never invents goals, saves, or shots not present in the event.
 */
export function composeGroundedEventCommentary(
  payload: CommentaryStreamRequestPayload,
): GroundedCommentaryDraft {
  const ctx = payload.tacticalContext;
  const event = payload.event;
  if (!event) {
    return composeGroundedTacticalAnalysis(ctx, `fallback-${ctx.matchId}-${ctx.minute}`);
  }

  const zone = describePitchZone(event.ballX, event.ballZ, event.team);
  const seedKey = `${event.id}:${zone.third}:${zone.lane}:${event.type}:${event.minute}`;
  const teamClub =
    event.team === 'home'
      ? ctx.homeClubName
      : event.team === 'away'
        ? ctx.awayClubName
        : 'Both sides';
  const oppClub =
    event.team === 'home'
      ? ctx.awayClubName
      : event.team === 'away'
        ? ctx.homeClubName
        : ctx.awayClubName;
  const player = event.playerName || teamClub;
  const lateClause = buildLateMatchClause(ctx, event.team);

  switch (event.type) {
    case 'goal': {
      const goalsByScorer = payload.memorySummary.playerGoalsSoFar;
      const milestone =
        goalsByScorer >= 3
          ? ' That completes a remarkable hat-trick!'
          : goalsByScorer === 2
            ? ' A clinical second goal of the evening.'
            : '';
      const assistClause = event.assistName ? ` Teed up by ${event.assistName}.` : '';
      const xgClause = typeof event.xg === 'number' ? ` (Chance value ${event.xg.toFixed(2)} xG.)` : '';
      const opener = pickPhrase(
        [
          `GOAL for ${teamClub}! ${player} finishes ruthlessly from the ${zone.label.toLowerCase()}`,
          `Clinical breakthrough for ${teamClub}! ${player} punishes ${oppClub} inside the ${zone.label.toLowerCase()}`,
          `The net ripples for ${teamClub}! ${player} converts with composure from the ${zone.label.toLowerCase()}`,
        ],
        seedKey,
      );
      return {
        headline: `GOAL · ${ctx.homeShortCode} ${ctx.homeGoals}–${ctx.awayGoals} ${ctx.awayShortCode}`,
        text: `${opener} to make it ${ctx.homeShortCode} ${ctx.homeGoals}-${ctx.awayGoals} ${ctx.awayShortCode}.${assistClause}${milestone}${xgClause}`,
        tone: 'headline',
        tacticalTag: 'Clinical Finish',
        zoneLabel: zone.label,
      };
    }

    case 'save': {
      const saveCount =
        event.team === 'home' ? payload.memorySummary.homeSaves : payload.memorySummary.awaySaves;
      const memoryClause =
        saveCount >= 2
          ? ` That is intervention number ${saveCount} from the goalkeeper tonight.`
          : '';
      const line = pickPhrase(
        [
          `${player} reacts sharply to deny ${oppClub} from the ${zone.label.toLowerCase()}, preserving the ${ctx.homeGoals}-${ctx.awayGoals} scoreline.`,
          `Strong hands by ${player}! The keeper narrows the angle cleanly to turn away ${oppClub}'s effort.`,
          `Crucial stop from ${player}—reading the strike early and keeping ${teamClub} firmly in the contest.`,
        ],
        seedKey,
      );
      return {
        headline: `Key Save · ${player}`,
        text: `${line}${memoryClause}${lateClause}`,
        tone: 'alert',
        tacticalTag: 'Shot-Stopping',
        zoneLabel: zone.label,
      };
    }

    case 'shot': {
      const repeats = payload.memorySummary.playerShotsSoFar;
      const repeatClause =
        repeats >= 2 ? ` ${player} continues to find pockets—now ${repeats} attempts recorded.` : '';
      const xgClause = typeof event.xg === 'number' ? ` Rated ${event.xg.toFixed(2)} xG.` : '';
      const line = pickPhrase(
        [
          `${player} pulls the trigger for ${teamClub} from the ${zone.label.toLowerCase()} after working a yard of separation.`,
          `Opening carved out by ${teamClub}—${player} strikes at goal as ${oppClub}'s back line scrambles to recover.`,
          `${teamClub} test the defensive block through ${player}, firing from the ${zone.label.toLowerCase()}.`,
        ],
        seedKey,
      );
      return {
        headline: `Effort on Goal · ${player}`,
        text: `${line}${xgClause}${repeatClause}${lateClause}`,
        tone: 'play_by_play',
        tacticalTag: 'Attacking Threat',
        zoneLabel: zone.label,
      };
    }

    case 'tackle':
    case 'interception': {
      const line = pickPhrase(
        [
          `Clean defensive read by ${player} in the ${zone.label.toLowerCase()}, stepping in to break ${oppClub}'s rhythm.`,
          `${teamClub} snap the pressing trap shut—${player} wins possession cleanly and triggers a transition window.`,
          `Well-timed recovery from ${player}, cutting the passing lane and halting ${oppClub}'s progression.`,
        ],
        seedKey,
      );
      return {
        headline: event.type === 'interception' ? `Interception · ${player}` : `Ball Recovery · ${player}`,
        text: `${line}${lateClause}`,
        tone: 'play_by_play',
        tacticalTag: zone.third === 'final_third' ? 'High Regain' : 'Defensive Duel',
        zoneLabel: zone.label,
      };
    }

    case 'substitution': {
      return {
        headline: `Touchline Substitution · ${teamClub}`,
        text: `${event.commentary} Fresh legs enter to sustain ${formatApproachName(
          event.team === 'home' ? ctx.homeApproach : ctx.awayApproach,
        )} intensity as average stamina sits at ${
          event.team === 'home' ? ctx.homeAvgStaminaPct : ctx.awayAvgStaminaPct
        }%.`,
        tone: 'tactical',
        tacticalTag: 'Squad Rotation',
        zoneLabel: 'Technical Area',
      };
    }

    case 'halftime': {
      return {
        headline: `Half-Time Whistle · ${ctx.homeShortCode} ${ctx.homeGoals}–${ctx.awayGoals} ${ctx.awayShortCode}`,
        text: `The first half closes with ${ctx.homeClubName} holding ${ctx.homePossessionPct}% possession and ${ctx.homeXg.toFixed(
          2,
        )} xG against ${ctx.awayClubName}'s ${ctx.awayXg.toFixed(
          2,
        )} xG. ${ctx.homeManager} has a clear tactical decision before the restart.`,
        tone: 'headline',
        tacticalTag: 'Half-Time Brief',
        zoneLabel: 'Centre Circle',
      };
    }

    case 'fulltime': {
      const verdict =
        ctx.homeGoals > ctx.awayGoals
          ? `${ctx.homeClubName} seal the victory`
          : ctx.awayGoals > ctx.homeGoals
            ? `${ctx.awayClubName} take the full-time honours`
            : `Both clubs share the spoils in a hard-fought draw`;
      return {
        headline: `Full-Time · ${ctx.homeShortCode} ${ctx.homeGoals}–${ctx.awayGoals} ${ctx.awayShortCode}`,
        text: `${verdict}. Final expected goals stand at ${ctx.homeXg.toFixed(2)} to ${ctx.awayXg.toFixed(
          2,
        )}, with ${ctx.homeClubName} recording ${ctx.homeFinalThirdRegains} final-third regains.`,
        tone: 'headline',
        tacticalTag: 'Full-Time Report',
        zoneLabel: 'Full Pitch',
      };
    }

    case 'kickoff': {
      return {
        headline: `Kickoff · ${ctx.homeClubName} vs ${ctx.awayClubName}`,
        text: `We are underway under the floodlights. ${ctx.homeManager}'s ${ctx.homeFormation} (${formatApproachName(
          ctx.homeApproach,
        )}) faces ${ctx.awayManager}'s ${ctx.awayFormation} (${formatApproachName(ctx.awayApproach)}).`,
        tone: 'headline',
        tacticalTag: 'Match Start',
        zoneLabel: 'Centre Spot',
      };
    }

    case 'missed_chance': {
      const line = pickPhrase(
        [
          `Agonizing miss for ${teamClub}! ${player} goes close from the ${zone.label.toLowerCase()} but fails to convert.`,
          `So close! ${player} bends it narrowly past the target after carving open ${oppClub}'s back line.`,
          `Big chance wasted by ${player}—the crowd holds its breath as the strike flashes off frame.`,
        ],
        seedKey,
      );
      return {
        headline: `Missed Chance · ${player}`,
        text: `${line}${lateClause}`,
        tone: 'alert',
        tacticalTag: 'Missed Chance',
        zoneLabel: zone.label,
      };
    }

    case 'offside_goal': {
      return {
        headline: `DISALLOWED · Offside (${player})`,
        text: `The net bulges through ${player}, but the assistant's flag shoots up immediately. VAR confirms ${teamClub} were marginally offside in the buildup.`,
        tone: 'alert',
        tacticalTag: 'VAR Offside',
        zoneLabel: zone.label,
      };
    }

    case 'red_card': {
      return {
        headline: `RED CARD · ${player}`,
        text: `${event.commentary} ${teamClub} must reorganize immediately down to ten men.`,
        tone: 'alert',
        tacticalTag: 'Red Card',
        zoneLabel: zone.label,
      };
    }

    case 'yellow_card': {
      return {
        headline: `Yellow Card · ${player}`,
        text: `${event.commentary}${lateClause}`,
        tone: 'alert',
        tacticalTag: 'Booking',
        zoneLabel: zone.label,
      };
    }

    case 'penalty': {
      return {
        headline: `PENALTY · ${teamClub}`,
        text: `${event.commentary} High drama inside the box as the referee points straight to the spot.`,
        tone: 'headline',
        tacticalTag: 'Penalty',
        zoneLabel: zone.label,
      };
    }

    default: {
      return {
        headline: `${event.type.replace(/_/g, ' ')} · ${player}`,
        text: `${event.commentary}${lateClause}`,
        tone: 'play_by_play',
        tacticalTag: 'Live Phase',
        zoneLabel: zone.label,
      };
    }
  }
}

/**
 * Pure filter helper matching live commentary entries by event category chip and free-text query.
 */
export function matchesCommentaryFilter(
  entry: LiveCommentaryEntry,
  filter: CommentaryFilterMode,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'goal':
      return entry.eventType === 'goal' || entry.eventType === 'penalty';
    case 'card':
      return entry.eventType === 'yellow_card' || entry.eventType === 'red_card';
    case 'missed_chance':
      return entry.eventType === 'missed_chance';
    case 'save':
      return entry.eventType === 'save';
    case 'offside_goal':
      return entry.eventType === 'offside_goal';
    case 'match_event':
      return entry.category === 'match_event';
    case 'tactical_analysis':
      return entry.category === 'tactical_analysis';
    default:
      return true;
  }
}

export function filterCommentaryEntries(
  entries: readonly LiveCommentaryEntry[],
  filter: CommentaryFilterMode,
  query = '',
): LiveCommentaryEntry[] {
  const normalizedQuery = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (!matchesCommentaryFilter(entry, filter)) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      `${entry.minute}'`,
      `${entry.minute}`,
      entry.eventType.replace(/_/g, ' '),
      entry.headline,
      entry.text,
      entry.tacticalTag,
      entry.zoneLabel,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function countCommentaryByFilter(
  entries: readonly LiveCommentaryEntry[],
): Record<CommentaryFilterMode, number> {
  const counts: Record<CommentaryFilterMode, number> = {
    all: entries.length,
    goal: 0,
    card: 0,
    missed_chance: 0,
    save: 0,
    offside_goal: 0,
    match_event: 0,
    tactical_analysis: 0,
  };
  for (const entry of entries) {
    if (entry.eventType === 'goal' || entry.eventType === 'penalty') counts.goal += 1;
    if (entry.eventType === 'yellow_card' || entry.eventType === 'red_card') counts.card += 1;
    if (entry.eventType === 'missed_chance') counts.missed_chance += 1;
    if (entry.eventType === 'save') counts.save += 1;
    if (entry.eventType === 'offside_goal') counts.offside_goal += 1;
    if (entry.category === 'match_event') counts.match_event += 1;
    if (entry.category === 'tactical_analysis') counts.tactical_analysis += 1;
  }
  return counts;
}

/**
 * Generates deep, strictly telemetry-grounded Tactical Desk analysis from live MatchSnapshot metrics.
 */
export function composeGroundedTacticalAnalysis(
  ctx: TacticalTelemetryContext,
  seedKey: string,
): GroundedCommentaryDraft {
  const xgDelta = Number((ctx.homeXg - ctx.awayXg).toFixed(2));
  const possDelta = ctx.homePossessionPct - ctx.awayPossessionPct;
  const lineSummary =
    ctx.homeDefLineM >= 39
      ? `aggressive ${ctx.homeDefLineM}m high line`
      : ctx.homeDefLineM <= 27
        ? `compact ${ctx.homeDefLineM}m deep block`
        : `measured ${ctx.homeDefLineM}m mid-block`;

  const staminaNote =
    ctx.mostFatiguedHomePlayer && ctx.mostFatiguedHomePlayer.staminaPct <= 68
      ? ` ${ctx.mostFatiguedHomePlayer.name} (${ctx.mostFatiguedHomePlayer.role}) has dipped to ${ctx.mostFatiguedHomePlayer.staminaPct}% stamina, signaling an upcoming rotation trigger.`
      : ` Squad energy remains healthy at ${ctx.homeAvgStaminaPct}% average stamina.`;

  let tacticalFocus: string;
  let tacticalTag: string;

  if (xgDelta >= 0.35) {
    tacticalTag = 'xG Advantage';
    tacticalFocus = `${ctx.homeClubName} are creating the cleaner shooting lanes (${ctx.homeXg.toFixed(
      2,
    )} vs ${ctx.awayXg.toFixed(2)} xG) while holding a ${lineSummary} in their ${ctx.homeFormation} shape.`;
  } else if (xgDelta <= -0.35) {
    tacticalTag = 'Defensive Alert';
    tacticalFocus = `${ctx.awayClubName} hold the chance-quality edge (${ctx.awayXg.toFixed(
      2,
    )} vs ${ctx.homeXg.toFixed(2)} xG). ${ctx.homeManager}'s ${lineSummary} needs tighter protection across the ${ctx.ballZone.label.toLowerCase()}.`;
  } else if (Math.abs(possDelta) >= 12) {
    const controller = possDelta > 0 ? ctx.homeClubName : ctx.awayClubName;
    const pct = Math.max(ctx.homePossessionPct, ctx.awayPossessionPct);
    tacticalTag = 'Tempo Control';
    tacticalFocus = `${controller} dictate ball circulation at ${pct}% possession, probing the ${ctx.ballZone.label.toLowerCase()} with ${ctx.homeFinalThirdRegains} home final-third regains logged.`;
  } else {
    tacticalTag = 'Tactical Shape';
    tacticalFocus = pickPhrase(
      [
        `Balanced tactical duel between ${ctx.homeManager}'s ${ctx.homeFormation} (${lineSummary}) and ${ctx.awayManager}'s ${ctx.awayFormation}. Possession sits ${ctx.homePossessionPct}%–${ctx.awayPossessionPct}% with ${ctx.homeShots}–${ctx.awayShots} shots.`,
        `Midfield spacing is tight at ${ctx.minute}': ${ctx.homeClubName} operate a ${lineSummary} with ${ctx.homeFinalThirdRegains} final-third regains, matching ${ctx.awayClubName}'s ${formatApproachName(
          ctx.awayApproach,
        )}.`,
      ],
      seedKey,
    );
  }

  return {
    headline: `Tactical Desk · ${ctx.minute}' Shape & Press Read`,
    text: `${tacticalFocus}${staminaNote}`,
    tone: 'tactical',
    tacticalTag,
    zoneLabel: ctx.ballZone.label,
  };
}

/**
 * Splits broadcast prose into natural streaming chunks (1–2 words per SSE token delta).
 */
export function tokenizeForBroadcastStream(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += 2) {
    const slice = words.slice(i, i + 2).join(' ');
    chunks.push(i === 0 ? slice : ` ${slice}`);
  }
  return chunks;
}

/**
 * Fact-grounding guardrail: verifies commentary text does not invent a goal on a non-goal event.
 */
export function verifyCommentaryGrounding(
  text: string,
  eventType: MatchEventRecord['type'] | 'tactical_pulse',
): boolean {
  if (eventType === 'goal' || eventType === 'halftime' || eventType === 'fulltime') {
    return true;
  }
  const fabricatedGoalPattern = /\b(GOAL!|scores!\s|into the back of the net|makes it \d+-\d+)\b/i;
  return !fabricatedGoalPattern.test(text);
}

function clampString(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned.slice(0, maxLen) : fallback;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

/**
 * Strict server-side input sanitizer & validator for POST /api/v2/commentary/stream.
 */
export function sanitizeCommentaryStreamRequest(
  raw: unknown,
): CommentaryStreamRequestPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const mode = body.mode === 'tactical_analysis' ? 'tactical_analysis' : body.mode === 'match_event' ? 'match_event' : null;
  if (!mode) return null;

  const rawCtx = body.tacticalContext;
  if (!rawCtx || typeof rawCtx !== 'object') return null;
  const ctx = rawCtx as Record<string, unknown>;

  const matchId = clampString(body.matchId ?? ctx.matchId, 80, '');
  if (!matchId) return null;

  const phase: MatchSnapshot['phase'] = VALID_PHASES.has(ctx.phase as MatchSnapshot['phase'])
    ? (ctx.phase as MatchSnapshot['phase'])
    : 'first_half';

  const homeApproach: TacticalApproach = VALID_APPROACHES.has(ctx.homeApproach as TacticalApproach)
    ? (ctx.homeApproach as TacticalApproach)
    : 'balanced';
  const awayApproach: TacticalApproach = VALID_APPROACHES.has(ctx.awayApproach as TacticalApproach)
    ? (ctx.awayApproach as TacticalApproach)
    : 'balanced';

  const rawZone = (ctx.ballZone && typeof ctx.ballZone === 'object'
    ? ctx.ballZone
    : {}) as Record<string, unknown>;

  const rawTired =
    ctx.mostFatiguedHomePlayer && typeof ctx.mostFatiguedHomePlayer === 'object'
      ? (ctx.mostFatiguedHomePlayer as Record<string, unknown>)
      : null;

  const tacticalContext: TacticalTelemetryContext = {
    matchId,
    minute: Math.round(clampNumber(ctx.minute, 0, 130, 0)),
    phase,
    homeClubName: clampString(ctx.homeClubName, 60, 'Home Club'),
    homeShortCode: clampString(ctx.homeShortCode, 6, 'HOM'),
    awayClubName: clampString(ctx.awayClubName, 60, 'Away Club'),
    awayShortCode: clampString(ctx.awayShortCode, 6, 'AWY'),
    homeManager: clampString(ctx.homeManager, 60, 'Home Manager'),
    awayManager: clampString(ctx.awayManager, 60, 'Away Manager'),
    homeFormation: clampString(ctx.homeFormation, 12, '4-3-3'),
    awayFormation: clampString(ctx.awayFormation, 12, '4-3-3'),
    homeApproach,
    awayApproach,
    homeGoals: Math.round(clampNumber(ctx.homeGoals, 0, 30, 0)),
    awayGoals: Math.round(clampNumber(ctx.awayGoals, 0, 30, 0)),
    homePossessionPct: Math.round(clampNumber(ctx.homePossessionPct, 0, 100, 50)),
    awayPossessionPct: Math.round(clampNumber(ctx.awayPossessionPct, 0, 100, 50)),
    homeShots: Math.round(clampNumber(ctx.homeShots, 0, 99, 0)),
    awayShots: Math.round(clampNumber(ctx.awayShots, 0, 99, 0)),
    homeShotsOnTarget: Math.round(clampNumber(ctx.homeShotsOnTarget, 0, 99, 0)),
    awayShotsOnTarget: Math.round(clampNumber(ctx.awayShotsOnTarget, 0, 99, 0)),
    homeXg: Number(clampNumber(ctx.homeXg, 0, 20, 0).toFixed(2)),
    awayXg: Number(clampNumber(ctx.awayXg, 0, 20, 0).toFixed(2)),
    homeDefLineM: Math.round(clampNumber(ctx.homeDefLineM, 10, 70, 32)),
    awayDefLineM: Math.round(clampNumber(ctx.awayDefLineM, 10, 70, 32)),
    homeFinalThirdRegains: Math.round(clampNumber(ctx.homeFinalThirdRegains, 0, 99, 0)),
    awayFinalThirdRegains: Math.round(clampNumber(ctx.awayFinalThirdRegains, 0, 99, 0)),
    homeAvgStaminaPct: Math.round(clampNumber(ctx.homeAvgStaminaPct, 0, 100, 100)),
    awayAvgStaminaPct: Math.round(clampNumber(ctx.awayAvgStaminaPct, 0, 100, 100)),
    homeSubsUsed: Math.round(clampNumber(ctx.homeSubsUsed, 0, 5, 0)),
    awaySubsUsed: Math.round(clampNumber(ctx.awaySubsUsed, 0, 5, 0)),
    mostFatiguedHomePlayer: rawTired
      ? {
          name: clampString(rawTired.name, 50, 'Midfielder'),
          role: clampString(rawTired.role, 8, 'CM'),
          staminaPct: Math.round(clampNumber(rawTired.staminaPct, 0, 100, 80)),
        }
      : null,
    ballZone: {
      third:
        rawZone.third === 'defensive_third' ||
        rawZone.third === 'middle_third' ||
        rawZone.third === 'final_third'
          ? rawZone.third
          : 'middle_third',
      lane:
        rawZone.lane === 'left_wing' ||
        rawZone.lane === 'left_half_space' ||
        rawZone.lane === 'central_corridor' ||
        rawZone.lane === 'right_half_space' ||
        rawZone.lane === 'right_wing'
          ? rawZone.lane
          : 'central_corridor',
      label: clampString(rawZone.label, 48, 'Midfield Zone · Central Channel'),
    },
  };

  let sanitizedEvent: CommentaryStreamRequestPayload['event'];
  if (mode === 'match_event') {
    if (!body.event || typeof body.event !== 'object') return null;
    const rawEvt = body.event as Record<string, unknown>;
    if (!VALID_EVENT_TYPES.has(rawEvt.type as MatchEventRecord['type'])) return null;
    const team =
      rawEvt.team === 'home' || rawEvt.team === 'away' || rawEvt.team === 'neutral'
        ? rawEvt.team
        : 'neutral';
    sanitizedEvent = {
      id: clampString(rawEvt.id, 64, `evt-${tacticalContext.minute}`),
      minute: Math.round(clampNumber(rawEvt.minute, 0, 130, tacticalContext.minute)),
      second: Math.round(clampNumber(rawEvt.second, 0, 59, 0)),
      team,
      type: rawEvt.type as MatchEventRecord['type'],
      playerName:
        typeof rawEvt.playerName === 'string' && rawEvt.playerName.trim()
          ? clampString(rawEvt.playerName, 60, '')
          : undefined,
      assistName:
        typeof rawEvt.assistName === 'string' && rawEvt.assistName.trim()
          ? clampString(rawEvt.assistName, 60, '')
          : undefined,
      commentary: clampString(rawEvt.commentary, 240, 'Play continues across midfield.'),
      xg: typeof rawEvt.xg === 'number' ? Number(clampNumber(rawEvt.xg, 0, 1, 0).toFixed(2)) : undefined,
      ballX: clampNumber(rawEvt.ballX, 0, PITCH_LENGTH, PITCH_LENGTH / 2),
      ballZ: clampNumber(rawEvt.ballZ, 0, PITCH_WIDTH, PITCH_WIDTH / 2),
    };
  }

  const rawMem =
    body.memorySummary && typeof body.memorySummary === 'object'
      ? (body.memorySummary as Record<string, unknown>)
      : {};

  return {
    matchId,
    mode,
    event: sanitizedEvent,
    tacticalContext,
    memorySummary: {
      homeSaves: Math.round(clampNumber(rawMem.homeSaves, 0, 50, 0)),
      awaySaves: Math.round(clampNumber(rawMem.awaySaves, 0, 50, 0)),
      playerGoalsSoFar: Math.round(clampNumber(rawMem.playerGoalsSoFar, 0, 15, 0)),
      playerShotsSoFar: Math.round(clampNumber(rawMem.playerShotsSoFar, 0, 30, 0)),
    },
  };
}
