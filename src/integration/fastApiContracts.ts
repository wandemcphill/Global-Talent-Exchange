/**
 * GTEX Stage B Antigravity Integration Contract — FastAPI Backend, OpenAI Editorial & Cloudinary Portraits.
 * Canonical Production API: https://gtex-api-2gtu.onrender.com (NEVER https://gtex-api.onrender.com).
 *
 * Evidence Status:
 * - TypeScript contracts & client fetch helpers: CODE PRESENT (unit-tested for URL/invariant compliance).
 * - Live production API calls against Render/PostgreSQL: NOT VERIFIED in isolated AI Studio sandbox;
 *   scheduled for Antigravity Stage B authenticated full-repo integration & E2E verification.
 */

export const GTEX_CANONICAL_API_BASE = 'https://gtex-api-2gtu.onrender.com';

export interface GtexApiEndpointSpec {
  id: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  domain: 'auth' | 'match' | 'club_world' | 'staff' | 'identity' | 'academy' | 'exchange' | 'competitions' | 'comms' | 'ai_editorial';
  authoritativeSource: 'FastAPI';
  requiresBearerAuth: boolean;
  notes: string;
}

export const GTEX_FASTAPI_ENDPOINTS: readonly GtexApiEndpointSpec[] = [
  {
    id: 'health',
    method: 'GET',
    path: '/health',
    domain: 'auth',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: false,
    notes: 'Readiness probe used by Render and local Cursor/Antigravity smoke checks.',
  },
  {
    id: 'login',
    method: 'POST',
    path: '/api/v2/auth/login',
    domain: 'auth',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: false,
    notes: 'Returns owner JWT & active club portfolio (max 3 clubs enforced server-side).',
  },
  {
    id: 'match_stream',
    method: 'POST',
    path: '/api/v2/matches/simulate',
    domain: 'match',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Authoritative match seed, gtex-possession-2 event log, and receipt commitment.',
  },
  {
    id: 'challenge_match',
    method: 'POST',
    path: '/api/v2/matches/challenge',
    domain: 'match',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Simulation-only CPU challenge match — strictly zero player-share minting.',
  },
  {
    id: 'club_facilities',
    method: 'PATCH',
    path: '/api/v2/clubs/{club_id}/facilities/stadium-upgrade',
    domain: 'club_world',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Debits GTX treasury, advances stadium stage 1..4, returns backendReceiptId for stadium_opening cinematic.',
  },
  {
    id: 'club_charter',
    method: 'POST',
    path: '/api/v2/clubs',
    domain: 'club_world',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Enforces max 3 clubs per owner and mandatory Foundation Division placement.',
  },
  {
    id: 'staff_hire',
    method: 'POST',
    path: '/api/v2/clubs/{club_id}/staff/hire',
    domain: 'staff',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Commits Ara staff contract, returns backendReceiptId for manager_hiring_arrival / staff_recruitment.',
  },
  {
    id: 'staff_dismiss',
    method: 'POST',
    path: '/api/v2/clubs/{club_id}/staff/{staff_id}/dismiss',
    domain: 'staff',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Settles severance GTX, returns backendReceiptId for manager_dismissal_departure.',
  },
  {
    id: 'identity_3d_publish',
    method: 'PATCH',
    path: '/api/v2/clubs/{club_id}/identity-3d',
    domain: 'identity',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Persists Zero-SVG 3D Crest JSON spec & Home/Away/Third kit palettes (replaces crest_svg_builder.py).',
  },
  {
    id: 'academy_promote',
    method: 'POST',
    path: '/api/v2/clubs/{club_id}/academy/{prospect_id}/promote',
    domain: 'academy',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Registers academy graduate into senior squad, returns receipt for academy_graduation cinematic.',
  },
  {
    id: 'exchange_buy',
    method: 'POST',
    path: '/api/v2/exchange/orders/buy',
    domain: 'exchange',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Enforces 1-of-1 legend zero-minting, 200-share active pools, and excludes archived_duplicate IDs.',
  },
  {
    id: 'national_rental',
    method: 'POST',
    path: '/api/v2/competitions/nations-cup/rent-squad',
    domain: 'competitions',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Charges squad rental fee ONLY; competition entryFeeGtx is strictly 0.',
  },
  {
    id: 'private_inbox',
    method: 'POST',
    path: '/api/v2/comms/inbox/direct',
    domain: 'comms',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'Private confidential messaging channel strictly isolated from public Newsroom tables.',
  },
  {
    id: 'openai_newsroom',
    method: 'POST',
    path: '/api/v2/editorial/openai-grounded-article',
    domain: 'ai_editorial',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: true,
    notes: 'OpenAI is the SOLE in-product AI provider. Requires verifiedFactReceiptId before publishing.',
  },
  {
    id: 'live_commentary_stream',
    method: 'POST',
    path: '/api/v2/commentary/stream',
    domain: 'ai_editorial',
    authoritativeSource: 'FastAPI',
    requiresBearerAuth: false,
    notes: 'Real-time SSE stream for grounded OpenAI play-by-play commentary & tactical analysis with deterministic GTEX phrasebook fallback.',
  },
];

export const GTEX_AI_PROVIDER_POLICY = {
  inProductProvider: 'OpenAI' as const,
  secondAiProviderAllowed: false as const,
  cloudinaryPortraitPolicy: 'protected-no-overwrite' as const,
  protectedLegendaryProfileCount: 4134 as const,
  canonicalApiBase: GTEX_CANONICAL_API_BASE,
};

export function resolveApiUrl(path: string, baseUrl: string = GTEX_CANONICAL_API_BASE): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  if (cleanBase === 'https://gtex-api.onrender.com') {
    throw new Error('Forbidden legacy API host https://gtex-api.onrender.com; use https://gtex-api-2gtu.onrender.com.');
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}
