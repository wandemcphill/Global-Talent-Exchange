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
  | 'run'
  | 'sprint'
  | 'dribble'
  | 'pass'
  | 'shoot'
  | 'tackle'
  | 'header'
  | 'gk_ready'
  | 'gk_dive_left'
  | 'gk_dive_right'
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
  injured: boolean;
  isSubstitute: boolean;
  animState: PlayerAnimState;
  animTimer: number;
  skinTone: string;
  hairColor: string;
  heightMeters: number;
  tacticalIntent:
    | 'carry'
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
  gesture: 'none' | 'whistle' | 'goal' | 'card' | 'var_review';
  gestureTimer: number;
}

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
    | 'save'
    | 'goal'
    | 'var_check'
    | 'yellow_card'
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
  substitutionsUsed: number;
  avgDefensiveLineX: number;
  finalThirdRegains: number;
  avgStaminaPct: number;
}

export interface MatchReplayFrame {
  clockSeconds: number;
  ball: Pick<BallState, 'x' | 'y' | 'z'>;
  players: Array<{
    id: string;
    team: 'home' | 'away';
    x: number;
    z: number;
    facingRad: number;
    animState: PlayerAnimState;
    staminaPct: number;
  }>;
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
    accent: 'gold' | 'emerald' | 'live' | 'info';
    expiresAtSimSec: number;
  } | null;
  replayBuffer: MatchReplayFrame[];
  slowMoTimer: number;
  spectatorCount: number;
  isChallengeMatch: boolean;
}
