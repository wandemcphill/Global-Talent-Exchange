import {
  FormationCode,
  ManagerTactics,
  PitchPlayerConfig,
  TeamKitColors,
  TeamMatchSetup,
} from '../engine/match/matchTypes';

export type GtexNavSection =
  | 'matchday'
  | 'club_world'
  | 'staff_market'
  | 'identity_studio'
  | 'academy'
  | 'hub_ecosystem';

export interface Crest3DDefinition {
  shape: 'shield' | 'roundel' | 'diamond' | 'pennant';
  primaryColor: string;
  metallicFinish: 'gold' | 'silver' | 'obsidian';
  emblem: 'crown' | 'star' | 'lion_crest' | 'pillars';
  starsCount: number;
  initials: string;
  reliefDepth: number;
}

export interface Kit3DDefinition {
  home: TeamKitColors;
  away: TeamKitColors;
  third: TeamKitColors;
}

export interface AraStaffMember {
  id: string;
  name: string;
  role: 'Manager' | 'Sporting Director' | 'Medical Director' | 'Head of Youth Dev' | 'Chief Scout';
  nationality: string;
  age: number;
  rating: number;
  wageFanPerWeek: number;
  severanceGtx: number;
  tacticalStyle: string;
  preferredFormation: FormationCode;
  tactics: ManagerTactics;
  winRatePct: number;
  trustScore: number;
  employedByClubId: string | null;
  careerHistory: string[];
  araProfile: {
    attire: 'executive_suit' | 'coaching_tracksuit' | 'medical_coat' | 'scout_jacket';
    skinTone: string;
    hairColor: string;
    suitColor: string;
    tieOrAccentColor: string;
    heightMeters: number;
    hasGlasses: boolean;
  };
}

export interface ExchangePlayerAsset {
  id: string;
  name: string;
  nationality: string;
  position: 'GK' | 'DEF' | 'MID' | 'FWD';
  eraOrClub: string;
  age: number;
  gsi: number;
  realPlayerTier: 'legend' | 'marquee' | 'archived_duplicate';
  legendaryProfileId: string | null;
  sourceDatabase: 'Sportmonks' | 'FM23' | 'SoFIFA';
  isTradable: boolean;
  totalShares: number; // Strictly 1 for legends, 200 for active marquee
  releasedShares: number;
  availableShares: number;
  ownedShares: number;
  sharePriceGtx: number;
  change24hPct: number;
  priceHistory: number[];
  honours: string[];
  attributes: {
    pace: number;
    shooting: number;
    passing: number;
    dribbling: number;
    defending: number;
    stamina: number;
  };
}

export interface AcademyProspect {
  id: string;
  name: string;
  nationality: string;
  age: number;
  role: PitchPlayerConfig['role'];
  currentGsi: number;
  potentialGsi: number;
  developmentProgressPct: number;
  trainingFocus: 'Passing' | 'Finishing' | 'Defending' | 'Goalkeeping' | 'Set Pieces';
  promotedToFirstTeam: boolean;
  skinTone: string;
  hairColor: string;
}

export interface ClubFacilityState {
  stadiumName: string;
  stadiumStage: 1 | 2 | 3 | 4; // 5k -> 18k -> 42k -> 75k
  stadiumCapacity: number;
  underConstruction: boolean;
  academyLevel: number;
  medicalLabLevel: number;
  trainingGroundLevel: number;
  commercialSuiteLevel: number;
  trophiesWon: Array<{ id: string; title: string; season: string; competition: string }>;
}

export interface OwnedClubRecord {
  id: string;
  name: string;
  shortCode: string;
  division: 'Foundation Division' | '3rd Division' | '2nd Division' | '1st Division';
  valuationGtx: number;
  crest: Crest3DDefinition;
  kits: Kit3DDefinition;
  facilities: ClubFacilityState;
  hiredManagerId: string | null;
  hiredStaffIds: string[];
}

export interface ChallengeOpponentClub {
  key: string;
  name: string;
  shortCode: string;
  tierLabel: 'Foundation XI' | 'Regional Contenders' | 'Continental Elite' | 'Pantheon Legends';
  avgGsi: number;
  managerName: string;
  tactics: ManagerTactics;
  kit: TeamKitColors;
  featuredCanonicalPlayerIds: string[]; // Read-only reference — ZERO share minting
  description: string;
}

export interface CompetitionRecord {
  id: string;
  name: string;
  divisionTier: string;
  kind: 'club' | 'national';
  entryFeeGtx: 0; // STRICT GTEX INVARIANT: ALWAYS FREE TO ENTER
  squadRentalFeeGtx?: number; // National team rental cost ONLY
  prizePoolGtx: number;
  prizePoolFan: number;
  fundingSource: 'GTEX-Funded';
  isEntered: boolean;
  rentedNation?: string;
  standings: Array<{
    rank: number;
    clubName: string;
    played: number;
    won: number;
    drawn: number;
    lost: number;
    gd: number;
    points: number;
    isUserClub?: boolean;
  }>;
}

export interface InboxMessage {
  id: string;
  channel: 'Direct Message' | 'Staff Room' | 'Boardroom Memo';
  sender: string;
  role: string;
  subject: string;
  body: string;
  timestamp: string;
  unread: boolean;
  confidential: true; // Strictly isolated from public Newsroom
}

export interface NewsroomArticle {
  id: string;
  category: 'Matchday' | 'Executive' | 'Transfer Exchange' | 'Academy' | 'Competitions';
  headline: string;
  summary: string;
  publishedAt: string;
  providerBadge: 'OpenAI Grounded Editorial';
  verifiedFactReceiptId: string;
}

export interface LedgerEntry {
  id: string;
  timestamp: string;
  type:
    | 'SHARE_BUY'
    | 'SHARE_SELL'
    | 'FACILITY_UPGRADE'
    | 'STAFF_CONTRACT'
    | 'SEVERANCE'
    | 'NATIONAL_RENTAL'
    | 'PRIZE_CREDIT';
  description: string;
  currency: 'GTX' | 'FAN';
  amount: number;
}

export interface GtexPlatformState {
  ownerName: string;
  maxClubsAllowed: 3;
  activeClubId: string;
  clubs: OwnedClubRecord[];
  gtxBalance: number; // Emerald #22C58B withdrawable
  fanBalance: number; // Gold #E8C766 non-withdrawable
  ngnPerGtx: number;
  legendaryRegistryMeta: {
    totalProfiles: 4134;
    sportmonksCount: 2539;
    fm23Count: 1483;
    sofifaCount: 86;
    cloudinaryFaceWorkflow: 'protected-no-overwrite';
  };
  exchangePlayers: ExchangePlayerAsset[];
  staffCatalog: AraStaffMember[];
  academyProspects: AcademyProspect[];
  challengeClubs: ChallengeOpponentClub[];
  competitions: CompetitionRecord[];
  inbox: InboxMessage[];
  newsroom: NewsroomArticle[];
  ledger: LedgerEntry[];
  matchHistory: Array<{
    matchId: string;
    date: string;
    homeClub: string;
    awayClub: string;
    homeGoals: number;
    awayGoals: number;
    competition: string;
  }>;
}

/**
 * Retired duplicate legend IDs from AGENTS.md governance — strictly excluded from all tradable markets.
 */
export const RETIRED_DUPLICATE_IDS = new Set([
  '106bbc0a-a8b3-408e-b856-a4dad15799fd', // Eric Cantona fake portrait
  '55f70b9b-dae9-4a55-8721-ccf9bdaa0154', // Andres Iniesta duplicate
  '0704b985-6e51-49fc-bf74-45820da69183', // Luis Figo duplicate
  '862d907b-917a-4508-a19d-da3481ae778d', // Emerson duplicate
]);

export function createInitialGtexState(): GtexPlatformState {
  const defaultClubId = 'club-meridian-fc';

  const staffCatalog: AraStaffMember[] = [
    {
      id: 'staff-mgr-kovac',
      name: 'Stefan Kovac',
      role: 'Manager',
      nationality: 'Croatia',
      age: 48,
      rating: 86,
      wageFanPerWeek: 4200,
      severanceGtx: 850,
      tacticalStyle: 'High-Press 4-3-3',
      preferredFormation: '4-3-3',
      tactics: {
        formation: '4-3-3',
        approach: 'high-press',
        mentality: 68,
        pressingIntensity: 84,
        defensiveLineHeight: 74,
        width: 72,
        tempo: 78,
      },
      winRatePct: 64,
      trustScore: 81,
      employedByClubId: defaultClubId,
      careerHistory: ['Dinamo Zagreb (2019–2022)', 'Eintracht Frankfurt (2022–2025)', 'Meridian Sovereign FC (2026–Present)'],
      araProfile: {
        attire: 'executive_suit',
        skinTone: '#e2b796',
        hairColor: '#3a3430',
        suitColor: '#0e1d35',
        tieOrAccentColor: '#D4AF37',
        heightMeters: 1.84,
        hasGlasses: false,
      },
    },
    {
      id: 'staff-mgr-valverde',
      name: 'Elena Morales',
      role: 'Manager',
      nationality: 'Spain',
      age: 43,
      rating: 89,
      wageFanPerWeek: 5400,
      severanceGtx: 1100,
      tacticalStyle: 'Positional Possession 4-2-3-1',
      preferredFormation: '4-2-3-1',
      tactics: {
        formation: '4-2-3-1',
        approach: 'possession',
        mentality: 62,
        pressingIntensity: 68,
        defensiveLineHeight: 66,
        width: 64,
        tempo: 56,
      },
      winRatePct: 69,
      trustScore: 88,
      employedByClubId: null,
      careerHistory: ['Real Sociedad B (2020–2023)', 'Villarreal CF (2023–2025)'],
      araProfile: {
        attire: 'executive_suit',
        skinTone: '#d9a985',
        hairColor: '#241a15',
        suitColor: '#15243b',
        tieOrAccentColor: '#E8C766',
        heightMeters: 1.72,
        hasGlasses: true,
      },
    },
    {
      id: 'staff-mgr-conteh',
      name: 'Ibrahim Conteh',
      role: 'Manager',
      nationality: 'Nigeria',
      age: 52,
      rating: 84,
      wageFanPerWeek: 3600,
      severanceGtx: 700,
      tacticalStyle: 'Compact Counter 5-4-1',
      preferredFormation: '5-4-1',
      tactics: {
        formation: '5-4-1',
        approach: 'low-block-counter',
        mentality: 36,
        pressingIntensity: 34,
        defensiveLineHeight: 26,
        width: 58,
        tempo: 82,
      },
      winRatePct: 59,
      trustScore: 76,
      employedByClubId: null,
      careerHistory: ['Lagos Sporting (2018–2022)', 'FC Basel (2022–2025)'],
      araProfile: {
        attire: 'coaching_tracksuit',
        skinTone: '#6f452d',
        hairColor: '#1a1817',
        suitColor: '#0f223d',
        tieOrAccentColor: '#22C58B',
        heightMeters: 1.86,
        hasGlasses: false,
      },
    },
    {
      id: 'staff-sd-berg',
      name: 'Henrik Lindqvist',
      role: 'Sporting Director',
      nationality: 'Sweden',
      age: 56,
      rating: 87,
      wageFanPerWeek: 3900,
      severanceGtx: 760,
      tacticalStyle: 'Recruitment Analytics & Contract Governance',
      preferredFormation: '4-3-3',
      tactics: {
        formation: '4-3-3',
        approach: 'balanced',
        mentality: 55,
        pressingIntensity: 60,
        defensiveLineHeight: 55,
        width: 65,
        tempo: 62,
      },
      winRatePct: 65,
      trustScore: 84,
      employedByClubId: defaultClubId,
      careerHistory: ['Malmo FF (2016–2021)', 'RB Leipzig Scouting (2021–2025)'],
      araProfile: {
        attire: 'executive_suit',
        skinTone: '#ecc6a8',
        hairColor: '#b5b8bd',
        suitColor: '#18263a',
        tieOrAccentColor: '#D4AF37',
        heightMeters: 1.88,
        hasGlasses: true,
      },
    },
    {
      id: 'staff-med-okafor',
      name: 'Dr. Amara Okafor',
      role: 'Medical Director',
      nationality: 'United Kingdom',
      age: 39,
      rating: 90,
      wageFanPerWeek: 3200,
      severanceGtx: 640,
      tacticalStyle: 'Load Recovery & Soft-Tissue Prevention',
      preferredFormation: '4-3-3',
      tactics: {
        formation: '4-3-3',
        approach: 'balanced',
        mentality: 50,
        pressingIntensity: 50,
        defensiveLineHeight: 50,
        width: 50,
        tempo: 50,
      },
      winRatePct: 72,
      trustScore: 91,
      employedByClubId: null,
      careerHistory: ['Aspetar Sports Medicine (2020–2024)', 'London Athletic Performance Lab (2024–2026)'],
      araProfile: {
        attire: 'medical_coat',
        skinTone: '#7a4b32',
        hairColor: '#181412',
        suitColor: '#e6ebf2',
        tieOrAccentColor: '#22C58B',
        heightMeters: 1.74,
        hasGlasses: true,
      },
    },
    {
      id: 'staff-hyd-santos',
      name: 'Sofia Vasconcelos',
      role: 'Head of Youth Dev',
      nationality: 'Portugal',
      age: 38,
      rating: 88,
      wageFanPerWeek: 3400,
      severanceGtx: 650,
      tacticalStyle: 'Technical Academy Pathways',
      preferredFormation: '4-3-3',
      tactics: {
        formation: '4-3-3',
        approach: 'wing-play',
        mentality: 65,
        pressingIntensity: 70,
        defensiveLineHeight: 62,
        width: 82,
        tempo: 72,
      },
      winRatePct: 68,
      trustScore: 86,
      employedByClubId: defaultClubId,
      careerHistory: ['Benfica Campus U19 (2017–2024)', 'Meridian Sovereign FC (2025–Present)'],
      araProfile: {
        attire: 'coaching_tracksuit',
        skinTone: '#dcb08c',
        hairColor: '#2a221c',
        suitColor: '#10243e',
        tieOrAccentColor: '#D4AF37',
        heightMeters: 1.79,
        hasGlasses: false,
      },
    },
  ];

  // Canonical GTEX Exchange Players adhering strictly to AGENTS.md governance:
  // - Only 4 players rated 98: Pele, Maradona, CR7 (age 20), Messi (age 20)
  // - Tier 2 Pantheon: 96 (R9, Zidane, Ronaldinho, Maldini)
  // - Legends: realPlayerTier = 'legend', totalShares = 1, releasedShares = 1 (ICON · 1 OF 1)
  // - Active superstars: realPlayerTier = 'marquee', totalShares = 200, releasedShares = 200, legendaryProfileId = null
  const exchangePlayers: ExchangePlayerAsset[] = [
    {
      id: 'legend-pele-98',
      name: 'Pelé',
      nationality: 'Brazil',
      position: 'FWD',
      eraOrClub: 'Pantheon Icon · 1958–1970',
      age: 22,
      gsi: 98,
      realPlayerTier: 'legend',
      legendaryProfileId: 'lp-0001-pele',
      sourceDatabase: 'FM23',
      isTradable: true,
      totalShares: 1,
      releasedShares: 1,
      availableShares: 1,
      ownedShares: 0,
      sharePriceGtx: 14800,
      change24hPct: 4.2,
      priceHistory: [13200, 13650, 13900, 14100, 14350, 14520, 14800],
      honours: ['3× FIFA World Cup', '2× Copa Libertadores', 'FIFA Player of the Century'],
      attributes: { pace: 95, shooting: 98, passing: 94, dribbling: 97, defending: 62, stamina: 92 },
    },
    {
      id: 'legend-maradona-98',
      name: 'Diego Maradona',
      nationality: 'Argentina',
      position: 'MID',
      eraOrClub: 'Pantheon Icon · 1986',
      age: 25,
      gsi: 98,
      realPlayerTier: 'legend',
      legendaryProfileId: 'lp-0002-maradona',
      sourceDatabase: 'FM23',
      isTradable: true,
      totalShares: 1,
      releasedShares: 1,
      availableShares: 1,
      ownedShares: 0,
      sharePriceGtx: 14650,
      change24hPct: 3.1,
      priceHistory: [13800, 13950, 14020, 14250, 14380, 14510, 14650],
      honours: ['1986 FIFA World Cup', 'World Cup Golden Ball', '2× Serie A'],
      attributes: { pace: 93, shooting: 95, passing: 96, dribbling: 99, defending: 54, stamina: 88 },
    },
    {
      id: 'legend-messi-98',
      name: 'Lionel Messi',
      nationality: 'Argentina',
      position: 'FWD',
      eraOrClub: 'Pantheon Peak · Age 20',
      age: 20, // Peak age governance
      gsi: 98,
      realPlayerTier: 'legend',
      legendaryProfileId: 'lp-0003-messi',
      sourceDatabase: 'Sportmonks',
      isTradable: true,
      totalShares: 1,
      releasedShares: 1,
      availableShares: 0,
      ownedShares: 1,
      sharePriceGtx: 15200,
      change24hPct: 5.4,
      priceHistory: [13900, 14120, 14400, 14680, 14850, 15010, 15200],
      honours: ['8× Ballon d\'Or', '2022 FIFA World Cup', '4× UEFA Champions League'],
      attributes: { pace: 93, shooting: 97, passing: 98, dribbling: 99, defending: 46, stamina: 86 },
    },
    {
      id: 'legend-cr7-98',
      name: 'Cristiano Ronaldo',
      nationality: 'Portugal',
      position: 'FWD',
      eraOrClub: 'Pantheon Peak · Age 20',
      age: 20, // Peak age governance
      gsi: 98,
      realPlayerTier: 'legend',
      legendaryProfileId: 'lp-0004-cr7',
      sourceDatabase: 'Sportmonks',
      isTradable: true,
      totalShares: 1,
      releasedShares: 1,
      availableShares: 1,
      ownedShares: 0,
      sharePriceGtx: 15100,
      change24hPct: 3.9,
      priceHistory: [14050, 14200, 14380, 14620, 14800, 14950, 15100],
      honours: ['5× Ballon d\'Or', '5× UEFA Champions League', 'UEFA Euro 2016'],
      attributes: { pace: 96, shooting: 98, passing: 87, dribbling: 94, defending: 50, stamina: 94 },
    },
    {
      id: 'legend-zidane-96',
      name: 'Zinedine Zidane',
      nationality: 'France',
      position: 'MID',
      eraOrClub: 'Tier 2 Pantheon · 1998–2006',
      age: 26,
      gsi: 96,
      realPlayerTier: 'legend',
      legendaryProfileId: 'lp-0006-zidane',
      sourceDatabase: 'FM23',
      isTradable: true,
      totalShares: 1,
      releasedShares: 1,
      availableShares: 1,
      ownedShares: 0,
      sharePriceGtx: 11200,
      change24hPct: 2.4,
      priceHistory: [10400, 10550, 10720, 10850, 10940, 11080, 11200],
      honours: ['1998 Ballon d\'Or', '1998 FIFA World Cup', 'UEFA Champions League'],
      attributes: { pace: 84, shooting: 91, passing: 96, dribbling: 96, defending: 72, stamina: 88 },
    },
    {
      id: 'legend-maldini-96',
      name: 'Paolo Maldini',
      nationality: 'Italy',
      position: 'DEF',
      eraOrClub: 'Tier 2 Pantheon · AC Milan',
      age: 26,
      gsi: 96,
      realPlayerTier: 'legend',
      legendaryProfileId: 'lp-0010-maldini',
      sourceDatabase: 'FM23',
      isTradable: true,
      totalShares: 1,
      releasedShares: 1,
      availableShares: 1,
      ownedShares: 0,
      sharePriceGtx: 10800,
      change24hPct: 1.9,
      priceHistory: [10150, 10280, 10390, 10500, 10610, 10720, 10800],
      honours: ['5× European Cup / UCL', '7× Serie A'],
      attributes: { pace: 87, shooting: 64, passing: 85, dribbling: 80, defending: 98, stamina: 93 },
    },
    {
      id: 'b421109b-b268-49cc-b2cb-0fe6cf40ce4a', // Authentic Eric Cantona ID (duplicate 106bbc0a retired!)
      name: 'Eric Cantona',
      nationality: 'France',
      position: 'FWD',
      eraOrClub: 'Icon · Manchester 1992–1997',
      age: 28,
      gsi: 90,
      realPlayerTier: 'legend',
      legendaryProfileId: 'lp-0042-cantona',
      sourceDatabase: 'SoFIFA',
      isTradable: true,
      totalShares: 1,
      releasedShares: 1,
      availableShares: 1,
      ownedShares: 0,
      sharePriceGtx: 6400,
      change24hPct: 1.5,
      priceHistory: [6020, 6110, 6190, 6240, 6300, 6340, 6400],
      honours: ['4× Premier League', '2× FA Cup'],
      attributes: { pace: 83, shooting: 90, passing: 88, dribbling: 91, defending: 56, stamina: 84 },
    },
    // Active Marquee Players (NOT legends — 200 shares, legendaryProfileId = null)
    {
      id: 'active-mbappe',
      name: 'Kylian Mbappé',
      nationality: 'France',
      position: 'FWD',
      eraOrClub: 'Active Marquee · Real Madrid',
      age: 27,
      gsi: 92,
      realPlayerTier: 'marquee',
      legendaryProfileId: null,
      sourceDatabase: 'Sportmonks',
      isTradable: true,
      totalShares: 200,
      releasedShares: 200,
      availableShares: 142,
      ownedShares: 8,
      sharePriceGtx: 485,
      change24hPct: 6.1,
      priceHistory: [430, 442, 455, 461, 470, 478, 485],
      honours: ['2018 FIFA World Cup', 'World Cup Golden Boot'],
      attributes: { pace: 97, shooting: 91, passing: 83, dribbling: 93, defending: 42, stamina: 88 },
    },
    {
      id: 'active-bellingham',
      name: 'Jude Bellingham',
      nationality: 'England',
      position: 'MID',
      eraOrClub: 'Active Marquee · Real Madrid',
      age: 23,
      gsi: 90,
      realPlayerTier: 'marquee',
      legendaryProfileId: null,
      sourceDatabase: 'Sportmonks',
      isTradable: true,
      totalShares: 200,
      releasedShares: 200,
      availableShares: 164,
      ownedShares: 6,
      sharePriceGtx: 412,
      change24hPct: 3.4,
      priceHistory: [382, 389, 395, 398, 404, 408, 412],
      honours: ['UEFA Champions League', 'La Liga Player of the Season'],
      attributes: { pace: 84, shooting: 86, passing: 87, dribbling: 90, defending: 80, stamina: 94 },
    },
    {
      id: 'active-rodri',
      name: 'Rodri',
      nationality: 'Spain',
      position: 'MID',
      eraOrClub: 'Active Marquee · Man City',
      age: 30,
      gsi: 91,
      realPlayerTier: 'marquee',
      legendaryProfileId: null,
      sourceDatabase: 'Sportmonks',
      isTradable: true,
      totalShares: 200,
      releasedShares: 200,
      availableShares: 171,
      ownedShares: 5,
      sharePriceGtx: 398,
      change24hPct: 2.2,
      priceHistory: [374, 379, 384, 388, 391, 395, 398],
      honours: ['2024 Ballon d\'Or', 'UEFA Euro 2024', 'UEFA Champions League'],
      attributes: { pace: 74, shooting: 82, passing: 91, dribbling: 84, defending: 90, stamina: 92 },
    },
    {
      id: 'active-kane',
      name: 'Harry Kane',
      nationality: 'England',
      position: 'FWD',
      eraOrClub: 'Active Marquee · Bayern Munich',
      age: 33,
      gsi: 90,
      realPlayerTier: 'marquee',
      legendaryProfileId: null,
      sourceDatabase: 'Sportmonks',
      isTradable: true,
      totalShares: 200,
      releasedShares: 200,
      availableShares: 185,
      ownedShares: 0,
      sharePriceGtx: 356,
      change24hPct: 1.7,
      priceHistory: [338, 341, 344, 348, 350, 353, 356],
      honours: ['European Golden Shoe', '3× Premier League Golden Boot'],
      attributes: { pace: 72, shooting: 94, passing: 86, dribbling: 83, defending: 52, stamina: 84 },
    },
    {
      id: 'active-courtois',
      name: 'Thibaut Courtois',
      nationality: 'Belgium',
      position: 'GK',
      eraOrClub: 'Active Marquee · Real Madrid',
      age: 34,
      gsi: 89,
      realPlayerTier: 'marquee',
      legendaryProfileId: null,
      sourceDatabase: 'Sportmonks',
      isTradable: true,
      totalShares: 200,
      releasedShares: 200,
      availableShares: 190,
      ownedShares: 2,
      sharePriceGtx: 295,
      change24hPct: 1.1,
      priceHistory: [284, 286, 288, 290, 291, 293, 295],
      honours: ['Yashin Trophy', '2× UEFA Champions League'],
      attributes: { pace: 60, shooting: 40, passing: 79, dribbling: 65, defending: 91, stamina: 82 },
    },
  ];

  const clubs: OwnedClubRecord[] = [
    {
      id: defaultClubId,
      name: 'Meridian Sovereign FC',
      shortCode: 'MSF',
      division: '2nd Division',
      valuationGtx: 64200,
      crest: {
        shape: 'shield',
        primaryColor: '#0E2444',
        metallicFinish: 'gold',
        emblem: 'crown',
        starsCount: 2,
        initials: 'MSF',
        reliefDepth: 0.24,
      },
      kits: {
        home: {
          primary: '#0F2547',
          secondary: '#1B3A6B',
          accent: '#D4AF37',
          shorts: '#091529',
          socks: '#D4AF37',
          gkPrimary: '#22C58B',
          pattern: 'stripes',
          clubTag: 'MERIDIAN',
        },
        away: {
          primary: '#EDE8DC',
          secondary: '#D8CFAF',
          accent: '#0F2547',
          shorts: '#0F2547',
          socks: '#EDE8DC',
          gkPrimary: '#EFA83B',
          pattern: 'sash',
          clubTag: 'MERIDIAN',
        },
        third: {
          primary: '#112E28',
          secondary: '#1B4B3F',
          accent: '#E8C766',
          shorts: '#0A1C18',
          socks: '#112E28',
          gkPrimary: '#4E8DF5',
          pattern: 'hoops',
          clubTag: 'MERIDIAN',
        },
      },
      facilities: {
        stadiumName: 'Meridian Sovereign Arena',
        stadiumStage: 2,
        stadiumCapacity: 18000,
        underConstruction: false,
        academyLevel: 3,
        medicalLabLevel: 2,
        trainingGroundLevel: 3,
        commercialSuiteLevel: 2,
        trophiesWon: [
          {
            id: 'tr-1',
            title: '3rd Division Championship Cup',
            season: '2025/26',
            competition: 'GTEX 3rd Division',
          },
          {
            id: 'tr-2',
            title: 'Atlantic Invitational Shield',
            season: '2025/26',
            competition: 'GTEX Continental Cup',
          },
        ],
      },
      hiredManagerId: 'staff-mgr-kovac',
      hiredStaffIds: ['staff-mgr-kovac', 'staff-sd-berg', 'staff-hyd-santos'],
    },
  ];

  const academyProspects: AcademyProspect[] = [
    {
      id: 'acad-adebayo',
      name: 'Tunde Adebayo',
      nationality: 'Nigeria',
      age: 18,
      role: 'LW',
      currentGsi: 74,
      potentialGsi: 89,
      developmentProgressPct: 86,
      trainingFocus: 'Finishing',
      promotedToFirstTeam: false,
      skinTone: '#6f452d',
      hairColor: '#161413',
    },
    {
      id: 'acad-silva',
      name: 'Mateo Valente',
      nationality: 'Portugal',
      age: 17,
      role: 'CM',
      currentGsi: 72,
      potentialGsi: 87,
      developmentProgressPct: 72,
      trainingFocus: 'Passing',
      promotedToFirstTeam: false,
      skinTone: '#e0b390',
      hairColor: '#2c221b',
    },
    {
      id: 'acad-brenner',
      name: 'Lukas Brenner',
      nationality: 'Germany',
      age: 19,
      role: 'CB',
      currentGsi: 76,
      potentialGsi: 85,
      developmentProgressPct: 92,
      trainingFocus: 'Defending',
      promotedToFirstTeam: false,
      skinTone: '#ecc4a5',
      hairColor: '#997a49',
    },
    {
      id: 'acad-diallo',
      name: 'Samba Diallo',
      nationality: 'Senegal',
      age: 18,
      role: 'GK',
      currentGsi: 71,
      potentialGsi: 86,
      developmentProgressPct: 68,
      trainingFocus: 'Goalkeeping',
      promotedToFirstTeam: false,
      skinTone: '#5a3622',
      hairColor: '#141212',
    },
  ];

  const challengeClubs: ChallengeOpponentClub[] = [
    {
      key: 'foundation-xi',
      name: 'Harbour Foundation XI',
      shortCode: 'HFX',
      tierLabel: 'Foundation XI',
      avgGsi: 74,
      managerName: 'Callum Reid',
      tactics: {
        formation: '4-4-2',
        approach: 'balanced',
        mentality: 48,
        pressingIntensity: 46,
        defensiveLineHeight: 42,
        width: 56,
        tempo: 52,
      },
      kit: {
        primary: '#9E2A2B',
        secondary: '#7B1E20',
        accent: '#F2F5FA',
        shorts: '#F2F5FA',
        socks: '#9E2A2B',
        gkPrimary: '#4E8DF5',
        pattern: 'solid',
        clubTag: 'HARBOUR',
      },
      featuredCanonicalPlayerIds: ['active-kane'],
      description: 'Disciplined two-bank 4-4-2 foundation opponent. Fair GSI-only scaling, zero hidden stat boosts.',
    },
    {
      key: 'regional-contenders',
      name: 'Valetta Athletic Club',
      shortCode: 'VAC',
      tierLabel: 'Regional Contenders',
      avgGsi: 81,
      managerName: 'Marco Bellini',
      tactics: {
        formation: '5-4-1',
        approach: 'low-block-counter',
        mentality: 38,
        pressingIntensity: 35,
        defensiveLineHeight: 28,
        width: 60,
        tempo: 80,
      },
      kit: {
        primary: '#D97706',
        secondary: '#B45309',
        accent: '#08111E',
        shorts: '#08111E',
        socks: '#D97706',
        gkPrimary: '#22C58B',
        pattern: 'halves',
        clubTag: 'VALETTA',
      },
      featuredCanonicalPlayerIds: ['active-bellingham', 'active-courtois'],
      description: 'Compact 5-4-1 low block built to spring rapid vertical counter-attacks down the channels.',
    },
    {
      key: 'continental-elite',
      name: 'Nordic Crown SC',
      shortCode: 'NCS',
      tierLabel: 'Continental Elite',
      avgGsi: 88,
      managerName: 'Soren Lindholm',
      tactics: {
        formation: '4-2-3-1',
        approach: 'possession',
        mentality: 66,
        pressingIntensity: 74,
        defensiveLineHeight: 68,
        width: 74,
        tempo: 64,
      },
      kit: {
        primary: '#E6ECF5',
        secondary: '#C7D3E3',
        accent: '#1D4ED8',
        shorts: '#1E3A8A',
        socks: '#E6ECF5',
        gkPrimary: '#EFA83B',
        pattern: 'sash',
        clubTag: 'NORDIC',
      },
      featuredCanonicalPlayerIds: ['active-mbappe', 'active-rodri', 'active-bellingham'],
      description: 'High-tempo continental powerhouse employing aggressive pressing triggers and wide overloads.',
    },
    {
      key: 'pantheon-legends',
      name: 'GTEX Pantheon XI',
      shortCode: 'GPX',
      tierLabel: 'Pantheon Legends',
      avgGsi: 96,
      managerName: 'Arrigo Moretti',
      tactics: {
        formation: '4-3-3',
        approach: 'high-press',
        mentality: 78,
        pressingIntensity: 86,
        defensiveLineHeight: 78,
        width: 78,
        tempo: 82,
      },
      kit: {
        primary: '#1E1B18',
        secondary: '#302920',
        accent: '#E8C766',
        shorts: '#141210',
        socks: '#E8C766',
        gkPrimary: '#F0523A',
        pattern: 'stripes',
        clubTag: 'PANTHEON',
      },
      featuredCanonicalPlayerIds: ['legend-pele-98', 'legend-maradona-98', 'legend-zidane-96', 'legend-maldini-96'],
      description: 'Simulation-only showcase roster referencing canonical 1-of-1 Legends read-only (zero share minting).',
    },
  ];

  const competitions: CompetitionRecord[] = [
    {
      id: 'comp-div-2',
      name: 'GTEX 2nd Division Championship',
      divisionTier: '2nd Division (Promotion to 1st)',
      kind: 'club',
      entryFeeGtx: 0,
      prizePoolGtx: 25000,
      prizePoolFan: 85000,
      fundingSource: 'GTEX-Funded',
      isEntered: true,
      standings: [
        { rank: 1, clubName: 'Nordic Crown SC', played: 14, won: 10, drawn: 2, lost: 2, gd: 19, points: 32 },
        { rank: 2, clubName: 'Meridian Sovereign FC', played: 14, won: 9, drawn: 3, lost: 2, gd: 15, points: 30, isUserClub: true },
        { rank: 3, clubName: 'Valetta Athletic Club', played: 14, won: 8, drawn: 3, lost: 3, gd: 10, points: 27 },
        { rank: 4, clubName: 'Lagos Imperial FC', played: 14, won: 7, drawn: 4, lost: 3, gd: 8, points: 25 },
        { rank: 5, clubName: 'Harbour Foundation XI', played: 14, won: 5, drawn: 3, lost: 6, gd: -4, points: 18 },
      ],
    },
    {
      id: 'comp-world-cup',
      name: 'GTEX Nations Cup (Squad Rental)',
      divisionTier: 'International Tournament · Free Entry',
      kind: 'national',
      entryFeeGtx: 0,
      squadRentalFeeGtx: 1200,
      prizePoolGtx: 60000,
      prizePoolFan: 150000,
      fundingSource: 'GTEX-Funded',
      isEntered: false,
      standings: [
        { rank: 1, clubName: 'Brazil National XI', played: 3, won: 3, drawn: 0, lost: 0, gd: 7, points: 9 },
        { rank: 2, clubName: 'Argentina National XI', played: 3, won: 2, drawn: 1, lost: 0, gd: 5, points: 7 },
        { rank: 3, clubName: 'Nigeria Super Eagles', played: 3, won: 2, drawn: 0, lost: 1, gd: 3, points: 6 },
        { rank: 4, clubName: 'Portugal Selecao', played: 3, won: 1, drawn: 1, lost: 1, gd: 1, points: 4 },
      ],
    },
  ];

  const inbox: InboxMessage[] = [
    {
      id: 'msg-1',
      channel: 'Boardroom Memo',
      sender: 'Henrik Lindqvist',
      role: 'Sporting Director',
      subject: 'Meridian Sovereign Promotion Push & Payroll Review',
      body: 'We sit 2nd in the 2nd Division, two points off Nordic Crown SC. Stadium Stage 3 expansion (42,000 seats) is approved for capital allocation whenever you authorise construction.',
      timestamp: 'Today · 09:40',
      unread: true,
      confidential: true,
    },
    {
      id: 'msg-2',
      channel: 'Staff Room',
      sender: 'Stefan Kovac',
      role: 'First-Team Manager',
      subject: 'Matchday Fitness Brief Ahead of Challenge Fixture',
      body: 'The high-press 4-3-3 has sharpened our final-third regains. Watch second-half stamina around the 65th minute — I have fresh bench options prepared.',
      timestamp: 'Today · 08:15',
      unread: true,
      confidential: true,
    },
    {
      id: 'msg-3',
      channel: 'Direct Message',
      sender: 'Sofia Vasconcelos',
      role: 'Head of Youth Dev',
      subject: 'Lukas Brenner & Tunde Adebayo Ready for First-Team Evaluation',
      body: 'Both academy graduates have cleared 85% development readiness in our training drills. You can review them live on the 3D Academy pitch and authorise promotion.',
      timestamp: 'Yesterday · 18:22',
      unread: false,
      confidential: true,
    },
  ];

  const newsroom: NewsroomArticle[] = [
    {
      id: 'news-1',
      category: 'Competitions',
      headline: 'Meridian Sovereign FC Tighten Grip on Automatic Promotion Spot in 2nd Division',
      summary: 'Grounded in official match records: 9 wins from 14 fixtures place Meridian Sovereign two points behind leaders Nordic Crown SC with zero entry fees across the GTEX pyramid.',
      publishedAt: '2 hours ago',
      providerBadge: 'OpenAI Grounded Editorial',
      verifiedFactReceiptId: 'rcpt-comp-div2-r14',
    },
    {
      id: 'news-2',
      category: 'Transfer Exchange',
      headline: '1-of-1 Legend Scarcity Drives Pantheon Demand Across GTEX Exchange',
      summary: 'Protected 4,134-player legendary registry continues operating with strict single-share supply on legends and 200-share pools on active marquee stars.',
      publishedAt: '5 hours ago',
      providerBadge: 'OpenAI Grounded Editorial',
      verifiedFactReceiptId: 'rcpt-mkt-daily-01',
    },
  ];

  const ledger: LedgerEntry[] = [
    {
      id: 'tx-101',
      timestamp: '2026-12-16 14:20',
      type: 'PRIZE_CREDIT',
      description: 'GTEX 2nd Division Matchday 14 Performance Distribution (GTEX-Funded)',
      currency: 'GTX',
      amount: 1450,
    },
    {
      id: 'tx-102',
      timestamp: '2026-12-15 11:05',
      type: 'SHARE_BUY',
      description: 'Acquired 2 shares of Jude Bellingham (Active Marquee · 200-share pool)',
      currency: 'GTX',
      amount: -824,
    },
    {
      id: 'tx-103',
      timestamp: '2026-12-14 09:00',
      type: 'STAFF_CONTRACT',
      description: 'Weekly First-Team & Academy Staff Payroll Settlement',
      currency: 'FAN',
      amount: -11500,
    },
  ];

  return {
    ownerName: 'A. Adeyemi',
    maxClubsAllowed: 3,
    activeClubId: defaultClubId,
    clubs,
    gtxBalance: 28450,
    fanBalance: 142800,
    ngnPerGtx: 1650,
    legendaryRegistryMeta: {
      totalProfiles: 4134,
      sportmonksCount: 2539,
      fm23Count: 1483,
      sofifaCount: 86,
      cloudinaryFaceWorkflow: 'protected-no-overwrite',
    },
    exchangePlayers,
    staffCatalog,
    academyProspects,
    challengeClubs,
    competitions,
    inbox,
    newsroom,
    ledger,
    matchHistory: [
      {
        matchId: 'hist-104',
        date: '2026-12-14',
        homeClub: 'Meridian Sovereign FC',
        awayClub: 'Lagos Imperial FC',
        homeGoals: 2,
        awayGoals: 1,
        competition: 'GTEX 2nd Division',
      },
      {
        matchId: 'hist-103',
        date: '2026-12-10',
        homeClub: 'Valetta Athletic Club',
        awayClub: 'Meridian Sovereign FC',
        homeGoals: 1,
        awayGoals: 1,
        competition: 'GTEX 2nd Division',
      },
    ],
  };
}

/**
 * Enforces GTEX strict invariants on player share purchase:
 * - Retired duplicate IDs rejected
 * - 1-of-1 Legends NEVER mint additional shares (totalShares === 1, availableShares drops 1 -> 0)
 * - Active marquee stars strictly trade within 200-share supply
 */
export function executePlayerSharePurchase(
  state: GtexPlatformState,
  playerId: string,
  quantity: number,
): { ok: boolean; error?: string; nextState: GtexPlatformState; receiptId?: string } {
  if (RETIRED_DUPLICATE_IDS.has(playerId)) {
    return { ok: false, error: 'Archived duplicate record cannot be traded.', nextState: state };
  }
  const qty = Math.floor(quantity);
  if (qty <= 0) {
    return { ok: false, error: 'Quantity must be at least 1 share.', nextState: state };
  }
  const idx = state.exchangePlayers.findIndex((p) => p.id === playerId);
  if (idx === -1) {
    return { ok: false, error: 'Player asset not found.', nextState: state };
  }
  const player = state.exchangePlayers[idx];
  if (!player.isTradable || player.realPlayerTier === 'archived_duplicate') {
    return { ok: false, error: 'Asset is not tradable.', nextState: state };
  }
  if (player.realPlayerTier === 'legend' && (qty > 1 || player.availableShares < 1)) {
    return {
      ok: false,
      error: 'ICON · 1 OF 1 Legend assets have strictly 1 share; no additional shares may be minted.',
      nextState: state,
    };
  }
  if (qty > player.availableShares) {
    return {
      ok: false,
      error: `Only ${player.availableShares} share(s) currently available in the ${player.totalShares}-share pool.`,
      nextState: state,
    };
  }
  const totalCost = Number((player.sharePriceGtx * qty).toFixed(2));
  if (totalCost > state.gtxBalance) {
    return {
      ok: false,
      error: `Insufficient GTX balance (need ${totalCost.toLocaleString()} GTX, available ${state.gtxBalance.toLocaleString()} GTX).`,
      nextState: state,
    };
  }

  const receiptId = `rcpt-trade-${player.id}-${Date.now()}`;
  const updatedPlayer: ExchangePlayerAsset = {
    ...player,
    availableShares: player.availableShares - qty,
    ownedShares: player.ownedShares + qty,
    // Strictly preserve totalShares & releasedShares — NEVER mint shares!
    totalShares: player.totalShares,
    releasedShares: player.releasedShares,
  };
  const nextPlayers = [...state.exchangePlayers];
  nextPlayers[idx] = updatedPlayer;

  const nextState: GtexPlatformState = {
    ...state,
    gtxBalance: Number((state.gtxBalance - totalCost).toFixed(2)),
    exchangePlayers: nextPlayers,
    ledger: [
      {
        id: receiptId,
        timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        type: 'SHARE_BUY',
        description: `Acquired ${qty}× ${player.name} (${player.realPlayerTier === 'legend' ? 'ICON · 1 OF 1' : '200-Share Active'})`,
        currency: 'GTX',
        amount: -totalCost,
      },
      ...state.ledger,
    ],
    newsroom:
      player.realPlayerTier === 'legend' || totalCost >= 1000
        ? [
            {
              id: `news-${receiptId}`,
              category: 'Transfer Exchange',
              headline: `${state.ownerName} Acquires ${player.realPlayerTier === 'legend' ? '1-of-1 Legend' : `${qty} Shares of`} ${player.name}`,
              summary: `Confirmed transaction ${receiptId}: ${totalCost.toLocaleString()} GTX settled on the GTEX Exchange with zero supply inflation.`,
              publishedAt: 'Just now',
              providerBadge: 'OpenAI Grounded Editorial',
              verifiedFactReceiptId: receiptId,
            },
            ...state.newsroom,
          ]
        : state.newsroom,
  };

  return { ok: true, nextState, receiptId };
}

/**
 * Enforces GTEX strict maximum of 3 clubs per owner.
 */
export function createAdditionalClub(
  state: GtexPlatformState,
  name: string,
  shortCode: string,
): { ok: boolean; error?: string; nextState: GtexPlatformState; clubId?: string } {
  if (state.clubs.length >= state.maxClubsAllowed) {
    return {
      ok: false,
      error: `GTEX governance enforces a strict maximum of ${state.maxClubsAllowed} clubs per owner.`,
      nextState: state,
    };
  }
  const cleanName = name.trim();
  const cleanCode = shortCode.trim().toUpperCase().slice(0, 3);
  if (cleanName.length < 3 || cleanCode.length < 2) {
    return {
      ok: false,
      error: 'Provide a valid club name (min 3 chars) and 2–3 letter tag.',
      nextState: state,
    };
  }
  const clubId = `club-${cleanCode.toLowerCase()}-${Date.now()}`;
  const newClub: OwnedClubRecord = {
    id: clubId,
    name: cleanName,
    shortCode: cleanCode,
    division: 'Foundation Division', // Strict GTEX rule: new clubs ALWAYS start in Foundation Division!
    valuationGtx: 12000,
    crest: {
      shape: 'roundel',
      primaryColor: '#102A43',
      metallicFinish: 'gold',
      emblem: 'star',
      starsCount: 1,
      initials: cleanCode,
      reliefDepth: 0.22,
    },
    kits: {
      home: {
        primary: '#102A43',
        secondary: '#1D4268',
        accent: '#D4AF37',
        shorts: '#08111E',
        socks: '#102A43',
        gkPrimary: '#22C58B',
        pattern: 'solid',
        clubTag: cleanCode,
      },
      away: {
        primary: '#F0ECE2',
        secondary: '#D9D2C0',
        accent: '#102A43',
        shorts: '#102A43',
        socks: '#F0ECE2',
        gkPrimary: '#EFA83B',
        pattern: 'sash',
        clubTag: cleanCode,
      },
      third: {
        primary: '#1E293B',
        secondary: '#334155',
        accent: '#E8C766',
        shorts: '#0F172A',
        socks: '#1E293B',
        gkPrimary: '#4E8DF5',
        pattern: 'stripes',
        clubTag: cleanCode,
      },
    },
    facilities: {
      stadiumName: `${cleanName} Ground`,
      stadiumStage: 1,
      stadiumCapacity: 5000,
      underConstruction: false,
      academyLevel: 1,
      medicalLabLevel: 1,
      trainingGroundLevel: 1,
      commercialSuiteLevel: 1,
      trophiesWon: [],
    },
    hiredManagerId: null,
    hiredStaffIds: [],
  };

  return {
    ok: true,
    clubId,
    nextState: {
      ...state,
      activeClubId: clubId,
      clubs: [...state.clubs, newClub],
    },
  };
}

/**
 * Builds a complete 11-starter + 5-bench TeamMatchSetup for either the owner's active club
 * or a simulation-only CPU Challenge club (strictly read-only on canonical exchange players!).
 */
export function buildHomeMatchSetup(state: GtexPlatformState): TeamMatchSetup {
  const club = state.clubs.find((c) => c.id === state.activeClubId) || state.clubs[0];
  const manager =
    state.staffCatalog.find((s) => s.id === club.hiredManagerId) ||
    state.staffCatalog.find((s) => s.role === 'Manager')!;

  const skins = ['#e3b996', '#72462e', '#c99772', '#f0cfb2', '#5b3622', '#b47e5a'];
  const hairs = ['#1a1715', '#3b2b1e', '#7a5c32', '#121212', '#4a3525', '#211c18'];

  const promotedYouth = state.academyProspects.filter((a) => a.promotedToFirstTeam);

  const starters: PitchPlayerConfig[] = [
    { id: 'h-gk', name: 'T. Courtois', shirtNumber: 1, role: 'GK', gsi: 89, pace: 60, shooting: 40, passing: 79, dribbling: 65, defending: 91, stamina: 86, skinTone: skins[3], hairColor: hairs[1], heightMeters: 1.98 },
    { id: 'h-lb', name: 'A. Mendes', shirtNumber: 3, role: 'LB', gsi: 84, pace: 90, shooting: 68, passing: 81, dribbling: 83, defending: 80, stamina: 88, skinTone: skins[1], hairColor: hairs[0], heightMeters: 1.80 },
    { id: 'h-lcb', name: 'R. Dias', shirtNumber: 4, role: 'CB', gsi: 88, pace: 74, shooting: 52, passing: 80, dribbling: 72, defending: 90, stamina: 89, skinTone: skins[0], hairColor: hairs[1], heightMeters: 1.87 },
    { id: 'h-rcb', name: promotedYouth[0]?.role === 'CB' ? promotedYouth[0].name : 'W. Saliba', shirtNumber: 5, role: 'CB', gsi: 87, pace: 83, shooting: 50, passing: 79, dribbling: 74, defending: 89, stamina: 88, skinTone: skins[1], hairColor: hairs[0], heightMeters: 1.92 },
    { id: 'h-rb', name: 'A. Hakimi', shirtNumber: 2, role: 'RB', gsi: 86, pace: 94, shooting: 75, passing: 82, dribbling: 84, defending: 78, stamina: 91, skinTone: skins[2], hairColor: hairs[0], heightMeters: 1.81 },
    { id: 'h-cdm', name: 'Rodri', shirtNumber: 6, role: 'CDM', gsi: 91, pace: 74, shooting: 82, passing: 91, dribbling: 84, defending: 90, stamina: 93, skinTone: skins[0], hairColor: hairs[1], heightMeters: 1.91 },
    { id: 'h-lcm', name: 'J. Bellingham', shirtNumber: 8, role: 'CM', gsi: 90, pace: 84, shooting: 86, passing: 87, dribbling: 90, defending: 80, stamina: 94, skinTone: skins[2], hairColor: hairs[0], heightMeters: 1.86 },
    { id: 'h-rcm', name: 'M. Odegaard', shirtNumber: 11, role: 'CAM', gsi: 88, pace: 79, shooting: 83, passing: 91, dribbling: 89, defending: 68, stamina: 87, skinTone: skins[3], hairColor: hairs[2], heightMeters: 1.78 },
    { id: 'h-lw', name: promotedYouth[0]?.role === 'LW' ? promotedYouth[0].name : 'K. Mbappé', shirtNumber: 7, role: 'LW', gsi: 92, pace: 97, shooting: 91, passing: 83, dribbling: 93, defending: 42, stamina: 86, skinTone: skins[1], hairColor: hairs[0], heightMeters: 1.78 },
    { id: 'h-st', name: 'V. Osimhen', shirtNumber: 9, role: 'ST', gsi: 88, pace: 91, shooting: 88, passing: 73, dribbling: 83, defending: 48, stamina: 85, skinTone: skins[4], hairColor: hairs[2], heightMeters: 1.86 },
    { id: 'h-rw', name: 'L. Messi', shirtNumber: 10, role: 'RW', gsi: 98, pace: 93, shooting: 97, passing: 98, dribbling: 99, defending: 46, stamina: 82, skinTone: skins[0], hairColor: hairs[1], heightMeters: 1.70 },
  ];

  const bench: PitchPlayerConfig[] = [
    { id: 'h-sub1', name: 'E. Camavinga', shirtNumber: 16, role: 'CM', gsi: 85, pace: 84, shooting: 72, passing: 84, dribbling: 86, defending: 82, stamina: 92, skinTone: skins[4], hairColor: hairs[0], heightMeters: 1.82 },
    { id: 'h-sub2', name: 'R. Leao', shirtNumber: 17, role: 'LW', gsi: 86, pace: 94, shooting: 82, passing: 79, dribbling: 89, defending: 40, stamina: 88, skinTone: skins[4], hairColor: hairs[0], heightMeters: 1.88 },
    { id: 'h-sub3', name: 'T. Adebayo', shirtNumber: 24, role: 'RW', gsi: 79, pace: 89, shooting: 78, passing: 76, dribbling: 84, defending: 45, stamina: 90, skinTone: skins[1], hairColor: hairs[0], heightMeters: 1.79 },
  ];

  return {
    clubId: club.id,
    clubName: club.name,
    shortCode: club.shortCode,
    managerName: manager.name,
    tactics: structuredClone(manager.tactics),
    kit: structuredClone(club.kits.home),
    starters,
    bench,
  };
}

export function buildChallengeOpponentSetup(opponent: ChallengeOpponentClub): TeamMatchSetup {
  const gsi = opponent.avgGsi;
  const skins = ['#dca984', '#6d442d', '#ecc5a7', '#c5906a', '#593420'];
  const hairs = ['#231b15', '#121212', '#6f5129', '#382a20', '#181513'];
  const roles: PitchPlayerConfig['role'][] = ['GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'ST', 'RW'];
  const namesByTier: Record<ChallengeOpponentClub['key'], string[]> = {
    'foundation-xi': ['M. Vance', 'L. Owen', 'D. Grant', 'K. Osei', 'P. Novak', 'R. Doyle', 'S. Bello', 'J. Park', 'C. Vega', 'N. Mensah', 'A. Sato'],
    'regional-contenders': ['T. Courtois', 'G. Di Lorenzo', 'A. Bastoni', 'M. Akanji', 'D. Dumfries', 'N. Barella', 'J. Bellingham', 'F. De Jong', 'F. Chiesa', 'L. Martinez', 'B. Saka'],
    'continental-elite': ['G. Donnarumma', 'T. Hernandez', 'V. van Dijk', 'J. Gvardiol', 'T. Alexander-Arnold', 'Rodri', 'J. Bellingham', 'K. De Bruyne', 'K. Mbappé', 'H. Kane', 'M. Salah'],
    'pantheon-legends': ['L. Yashin', 'R. Carlos', 'P. Maldini', 'F. Beckenbauer', 'Cafu', 'L. Matthaus', 'Z. Zidane', 'D. Maradona', 'Ronaldinho', 'Pelé', 'C. Ronaldo'],
  };
  const rosterNames = namesByTier[opponent.key] || namesByTier['foundation-xi'];

  const starters: PitchPlayerConfig[] = roles.map((role, idx) => ({
    id: `${opponent.key}-p${idx + 1}`,
    name: rosterNames[idx] || `Player ${idx + 1}`,
    shirtNumber: idx === 0 ? 1 : idx + 1,
    role,
    gsi: Math.min(98, Math.max(68, gsi + (idx >= 8 ? 2 : 0))),
    pace: Math.min(97, gsi + (role === 'LW' || role === 'RW' || role === 'ST' ? 5 : -2)),
    shooting: Math.min(98, role === 'GK' ? 40 : gsi + (role === 'ST' ? 4 : -4)),
    passing: Math.min(98, gsi + (role === 'CM' || role === 'CDM' ? 3 : -2)),
    dribbling: Math.min(99, gsi + (role === 'LW' || role === 'RW' ? 4 : -3)),
    defending: Math.min(98, role === 'CB' || role === 'GK' || role === 'CDM' ? gsi + 3 : gsi - 24),
    stamina: Math.min(95, Math.max(66, gsi - 2 + (idx % 3) * 3)),
    skinTone: skins[idx % skins.length],
    hairColor: hairs[idx % hairs.length],
    heightMeters: role === 'GK' ? 1.94 : role === 'CB' ? 1.88 : 1.79,
  }));

  const bench: PitchPlayerConfig[] = [0, 1, 2].map((i) => ({
    id: `${opponent.key}-sub${i + 1}`,
    name: `${opponent.shortCode} Sub ${i + 14}`,
    shirtNumber: 14 + i,
    role: i === 0 ? 'CM' : i === 1 ? 'LW' : 'ST',
    gsi: Math.max(70, gsi - 2),
    pace: Math.min(94, gsi + 3),
    shooting: gsi,
    passing: gsi,
    dribbling: gsi + 1,
    defending: 62,
    stamina: 92,
    skinTone: skins[(i + 2) % skins.length],
    hairColor: hairs[i % hairs.length],
    heightMeters: 1.8,
  }));

  return {
    clubId: `sim-${opponent.key}`,
    clubName: opponent.name,
    shortCode: opponent.shortCode,
    managerName: opponent.managerName,
    tactics: structuredClone(opponent.tactics),
    kit: structuredClone(opponent.kit),
    starters,
    bench,
  };
}
