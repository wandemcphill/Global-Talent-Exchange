export type FormationCode = '4-3-3' | '4-2-3-1' | '3-5-2' | '5-4-1' | '4-4-2';

export type TacticalApproach =
  | 'tiki-taka'
  | 'high-press'
  | 'possession'
  | 'balanced'
  | 'wing-play'
  | 'low-block-counter';

export type MatchPhase =
  | 'pre_match'
  | 'lineups'
  | 'first_half'
  | 'halftime'
  | 'second_half'
  | 'full_time';

export type PlayerAnimState =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'jog_back'
  | 'run'
  | 'sprint'
  | 'dribble'
  | 'receive'
  | 'pass'
  | 'shoot'
  | 'chip_shot'
  | 'tackle'
  | 'fall'
  | 'hurt'
  | 'throw_in'
  | 'header'
  | 'gk_ready'
  | 'gk_dive_left'
  | 'gk_dive_right'
  | 'gk_miss'
  | 'gk_catch'
  | 'celebrate'
  | 'disappointed'
  | 'exhausted'
  | 'injured';

export interface ManagerTactics {
  formation: FormationCode;
  approach: TacticalApproach;
  mentality: number; // 0 (ultra-defensive) .. 100 (all-out attack)
  pressingIntensity: number; // 0 .. 100
  defensiveLineHeight: number; // 0 (deep 22m) .. 100 (high 48m)
  width: number; // 0 (narrow) .. 100 (touchline wide)
  tempo: number; // 0 (patient) .. 100 (direct rapid)
}

export interface PitchPlayerConfig {
  id: string;
  name: string;
  shirtNumber: number;
  role: 'GK' | 'LB' | 'CB' | 'RB' | 'CDM' | 'CM' | 'CAM' | 'LW' | 'RW' | 'ST';
  gsi: number;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  stamina: number; // 40..99 attribute
  skinTone: string;
  hairColor: string;
  heightMeters: number;
}

export interface TeamKitColors {
  primary: string;
  secondary: string;
  accent: string;
  shorts: string;
  socks: string;
  gkPrimary: string;
  pattern: 'solid' | 'stripes' | 'hoops' | 'sash' | 'halves';
  clubTag: string;
}

export interface TeamMatchSetup {
  clubId: string;
  clubName: string;
  shortCode: string;
  managerName: string;
  tactics: ManagerTactics;
  kit: TeamKitColors;
  starters: PitchPlayerConfig[]; // 11 players
  bench: PitchPlayerConfig[]; // 5 substitutes
}

export interface PitchPlayerState {
  id: string;
  name: string;
  team: 'home' | 'away';
  shirtNumber: number;
  role: PitchPlayerConfig['role'];
  gsi: number;
  x: number; // 0..105 meters (home attacks +X)
  z: number; // 0..68 meters
  vx: number;
  vz: number;
  facingRad: number;
  staminaPct: number; // 0..100 live stamina
  distanceCoveredM: number;
  sprintsCount: number;
  hasBall: boolean;
  yellowCards: number;
  redCarded?: boolean;
  sentOff?: boolean;
  injured: boolean;
  isSubstitute: boolean;
  animState: PlayerAnimState;
  animTimer: number;
  skinTone: string;
  hairColor: string;
  heightMeters: number;
  tacticalIntent:
    | 'carry'
    | 'breakaway_drive'
    | 'support_triangle'
    | 'overlap_run'
    | 'decoy_run'
    | 'press_ball'
    | 'mark_channel'
    | 'hold_line'
    | 'gk_cone';
}

export interface BallState {
  x: number; // 0..105
  y: number; // altitude meters >= 0.11
  z: number; // 0..68
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  ownerId: string | null;
  lastTouchTeam: 'home' | 'away';
  lastTouchPlayerId: string | null;
  isShot: boolean;
}

export interface RefereeState {
  x: number;
  z: number;
  facingRad: number;
  gesture: 'none' | 'whistle' | 'goal' | 'card' | 'red_card' | 'offside' | 'var_review';
  gestureTimer: number;
}

export type HighlightEventType =
  | 'goal'
  | 'missed_chance'
  | 'big_save'
  | 'offside_goal'
  | 'red_card'
  | 'penalty';

export interface MatchEventRecord {
  id: string;
  minute: number;
  second: number;
  team: 'home' | 'away' | 'neutral';
  type:
    | 'kickoff'
    | 'pass'
    | 'tackle'
    | 'interception'
    | 'shot'
    | 'missed_chance'
    | 'save'
    | 'goal'
    | 'offside_goal'
    | 'var_check'
    | 'yellow_card'
    | 'red_card'
    | 'penalty'
    | 'injury'
    | 'substitution'
    | 'halftime'
    | 'fulltime';
  playerName?: string;
  assistName?: string;
  commentary: string;
  xg?: number;
  ballX: number;
  ballZ: number;
}

export interface TeamMatchStats {
  goals: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  possessionTicks: number;
  passesCompleted: number;
  passesAttempted: number;
  tacklesWon: number;
  interceptions: number;
  saves: number;
  corners: number;
  yellowCards: number;
  redCards: number;
  offsideGoals: number;
  missedChances: number;
  substitutionsUsed: number;
  avgDefensiveLineX: number;
  finalThirdRegains: number;
  avgStaminaPct: number;
}

export interface MatchReplayPlayerFrame {
  id: string;
  name: string;
  shirtNumber: number;
  team: 'home' | 'away';
  role: PitchPlayerConfig['role'];
  x: number;
  z: number;
  vx: number;
  vz: number;
  facingRad: number;
  hasBall: boolean;
  animState: PlayerAnimState;
  staminaPct: number;
  sentOff?: boolean;
  yellowCards: number;
  redCarded?: boolean;
  tacticalIntent: PitchPlayerState['tacticalIntent'];
}

export interface MatchReplayFrame {
  clockSeconds: number;
  minute: number;
  ball: Pick<BallState, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'spin' | 'ownerId' | 'lastTouchTeam' | 'lastTouchPlayerId' | 'isShot'>;
  referee: RefereeState;
  offsideLineX: number | null;
  banner: MatchSnapshot['latestBanner'];
  players: MatchReplayPlayerFrame[];
}

export interface MatchHighlightClip {
  id: string;
  type: HighlightEventType;
  minute: number;
  second: number;
  team: 'home' | 'away';
  primaryPlayerName: string;
  headline: string;
  commentary: string;
  xg?: number;
  eventOffsetSeconds: number; // relative timestamp in clip where the key climax hits
  durationSeconds: number;
  offsideLineX: number | null;
  scoreBefore: { home: number; away: number };
  scoreAfter: { home: number; away: number };
  statsAtEnd: { home: TeamMatchStats; away: TeamMatchStats };
  eventsUpToClip: MatchEventRecord[];
  frames: MatchReplayFrame[];
}

export interface MatchXgMinutePoint {
  minute: number; // 0..90
  homeCumulativeXg: number;
  awayCumulativeXg: number;
  /** Net territorial & threat momentum for this minute in [-100, +100] (>0 Home pressure, <0 Away pressure). */
  momentumShift: number;
  homeGoals: number;
  awayGoals: number;
}

export interface MatchXgKeyMoment {
  id: string;
  minute: number;
  second: number;
  team: 'home' | 'away';
  type: 'shot' | 'goal' | 'offside_goal' | 'missed_chance' | 'save' | 'penalty' | 'red_card';
  playerName?: string;
  xg: number;
  homeCumulativeXg: number;
  awayCumulativeXg: number;
}

export interface MatchSnapshot {
  simulationVersion: 'gtex-possession-2';
  seed: number;
  matchId: string;
  phase: MatchPhase;
  clockSeconds: number; // 0..5400 simulated match seconds (90 mins)
  minute: number;
  home: TeamMatchSetup;
  away: TeamMatchSetup;
  players: PitchPlayerState[];
  ball: BallState;
  referee: RefereeState;
  stats: {
    home: TeamMatchStats;
    away: TeamMatchStats;
  };
  events: MatchEventRecord[];
  latestBanner: {
    title: string;
    subtitle: string;
    accent: 'gold' | 'emerald' | 'live' | 'info' | 'danger';
    expiresAtSimSec: number;
  } | null;
  offsideLineX?: number | null;
  replayBuffer: MatchReplayFrame[];
  xgTimeline?: MatchXgMinutePoint[];
  xgKeyMoments?: MatchXgKeyMoment[];
  slowMoTimer: number;
  spectatorCount: number;
  isChallengeMatch: boolean;
}
