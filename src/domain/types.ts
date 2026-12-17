export type PlayerTier = 'legend' | 'marquee' | 'archived_duplicate';

export type PositionCode = 'GK' | 'DEF' | 'MID' | 'FWD';

export type WorkspaceTab =
  | 'hq'
  | 'market'
  | 'matchday'
  | 'competitions'
  | 'treasury';

export interface PlayerAsset {
  id: string;
  name: string;
  nationality: string;
  position: PositionCode;
  eraOrClub: string;
  age: number;
  gsi: number;
  realPlayerTier: PlayerTier;
  legendaryProfileId: string | null;
  isTradable: boolean;
  totalShares: number;
  releasedShares: number;
  availableShares: number;
  ownedShares: number;
  sharePriceGtx: number;
  change24hPct: number;
  honours: string[];
  attributes: {
    pace: number;
    shooting: number;
    passing: number;
    dribbling: number;
    defending: number;
    composure: number;
  };
}

export interface BoardroomDecision {
  id: string;
  title: string;
  category: 'Capital' | 'Facilities' | 'Mandate' | 'Commercial';
  summary: string;
  costGtx: number;
  costFan: number;
  impactLabel: string;
  status: 'pending' | 'approved' | 'deferred';
}

export interface ManagerProfile {
  id: string;
  name: string;
  nationality: string;
  tacticalStyle: string;
  formation: string;
  mandateObjective: string;
  wageFanPerWeek: number;
  winRatePct: number;
  trustScore: number;
}

export interface StandingRow {
  rank: number;
  clubName: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalDiff: number;
  points: number;
  isUserClub?: boolean;
  zone?: 'promotion' | 'relegation' | 'title';
}

export interface Competition {
  id: string;
  name: string;
  divisionTier: string;
  kind: 'club' | 'national';
  entryFeeGtx: 0;
  squadRentalFeeGtx?: number;
  prizePoolGtx: number;
  prizePoolFan: number;
  entrantsCount: number;
  maxEntrants: number;
  isEntered: boolean;
  fundingSource: 'GTEX-Funded';
  nextFixture: string;
  standings: StandingRow[];
}

export interface LedgerTransaction {
  id: string;
  timestamp: string;
  type: 'SHARE_BUY' | 'SHARE_SELL' | 'BOARDROOM' | 'TREASURY_ALLOCATION' | 'NATIONAL_RENTAL' | 'PRIZE_CREDIT';
  description: string;
  currency: 'GTX' | 'FAN';
  amount: number;
  status: 'Settled' | 'Escrow';
}

export interface ClubState {
  clubName: string;
  clubTag: string;
  division: string;
  foundationYear: number;
  ownerName: string;
  gtxBalance: number;
  fanBalance: number;
  ngnPerGtx: number;
  recruitmentBudgetGtx: number;
  stadiumCapacity: number;
  trainingGrade: string;
  clubValuationGtx: number;
  hiredManager: ManagerProfile;
  availableManagers: ManagerProfile[];
  players: PlayerAsset[];
  decisions: BoardroomDecision[];
  competitions: Competition[];
  transactions: LedgerTransaction[];
}

export interface TradeResult {
  ok: boolean;
  error?: string;
  state: ClubState;
}
