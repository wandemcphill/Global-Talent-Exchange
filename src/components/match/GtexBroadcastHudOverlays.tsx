import React from 'react';
import { MatchSnapshot, PitchPlayerState } from '../../engine/match/matchTypes';
import { LiveCommentaryEntry } from '../../engine/match/liveCommentaryEngine';
import { StadiumLightingMode } from '../../lib/3d/scenes/MatchPitch3DScene';
import { GtexIcon } from '../ui/GtexIcon';

const ROLE_LABELS: Record<PitchPlayerState['role'], string> = {
  GK: 'GOALKEEPER',
  LB: 'LEFT BACK',
  CB: 'CENTRE BACK',
  RB: 'RIGHT BACK',
  CDM: 'DEFENSIVE MIDFIELDER',
  CM: 'CENTRAL MIDFIELDER',
  CAM: 'ATTACKING MIDFIELDER',
  LW: 'LEFT WINGER',
  RW: 'RIGHT WINGER',
  ST: 'CENTRE FORWARD',
};

function computeLiveMatchRating(player: PitchPlayerState, snapshot: MatchSnapshot): number {
  let rating = 6.5 + (player.gsi - 78) * 0.03;
  if (player.hasBall) rating += 0.3;
  if (player.staminaPct > 72) rating += 0.2;
  else if (player.staminaPct < 45) rating -= 0.35;
  const teamGoals = snapshot.stats[player.team].goals;
  rating += Math.min(1.1, teamGoals * 0.35);
  return Math.max(5.5, Math.min(9.6, Number(rating.toFixed(1))));
}

interface ActivePlayerSpotlightProps {
  snapshot: MatchSnapshot;
}

/**
 * Bottom-left GTEX Premier League active ball-carrier spotlight card with live circular rating ring.
 * Pure CSS conic-gradient rating ring — Zero SVG, zero backdrop-filter.
 */
export const ActivePlayerSpotlightCard: React.FC<ActivePlayerSpotlightProps> = ({ snapshot }) => {
  const activePlayer =
    (snapshot.ball.ownerId
      ? snapshot.players.find((p) => p.id === snapshot.ball.ownerId)
      : undefined) ||
    (snapshot.ball.lastTouchPlayerId
      ? snapshot.players.find((p) => p.id === snapshot.ball.lastTouchPlayerId)
      : undefined) ||
    snapshot.players.find((p) => p.team === 'home' && p.role === 'ST') ||
    snapshot.players[0];

  if (!activePlayer) return null;

  const teamSetup = activePlayer.team === 'home' ? snapshot.home : snapshot.away;
  const rating = computeLiveMatchRating(activePlayer, snapshot);
  const ratingPct = Math.round(((rating - 5) / 5) * 100);
  const ringColor = rating >= 7.4 ? '#22C58B' : rating >= 6.6 ? '#E8C766' : '#EFA83B';

  return (
    <div
      data-testid="gtex-active-player-spotlight"
      className="gx-hud-surface px-3 py-2 flex items-center gap-2.5 max-w-[260px] sm:max-w-[290px] pointer-events-none"
    >
      {/* Kit Number Badge */}
      <div
        className="w-10 h-10 rounded-md flex flex-col items-center justify-center shrink-0 border border-white/15"
        style={{ backgroundColor: teamSetup.kit.primary }}
      >
        <span className="font-display text-lg font-bold leading-none text-[#F8FAFC]">
          {activePlayer.shirtNumber}
        </span>
        <span className="text-[9px] font-semibold tracking-wider text-[#F8FAFC]/80 leading-none mt-0.5">
          {activePlayer.role}
        </span>
      </div>

      {/* Player Identity */}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-bold text-[#F2F5FA] uppercase tracking-wide truncate">
          {activePlayer.name}
        </div>
        <div className="text-[10px] font-medium text-[#9BAAC2] uppercase tracking-wider truncate">
          {teamSetup.clubName}
        </div>
        <div className="text-[10px] font-semibold text-[#22C58B] uppercase tracking-wider truncate mt-0.5">
          {ROLE_LABELS[activePlayer.role]}
        </div>
      </div>

      {/* Live Match Rating Conic Ring (Zero SVG) */}
      <div
        className="w-10 h-10 rounded-full p-[3px] shrink-0 flex items-center justify-center"
        style={{
          background: `conic-gradient(${ringColor} ${ratingPct}%, rgba(30, 50, 80, 0.75) 0%)`,
        }}
      >
        <div className="w-full h-full rounded-full bg-[#08111E] flex items-center justify-center font-mono-tabular text-xs font-bold text-[#F2F5FA]">
          {rating.toFixed(1)}
        </div>
      </div>
    </div>
  );
};

interface BroadcastMatchStatsOverlayProps {
  snapshot: MatchSnapshot;
  homePossPct: number;
  awayPossPct: number;
}

/**
 * Bottom-right compact GTEX Premier League Match Stats HUD card.
 */
export const BroadcastMatchStatsOverlay: React.FC<BroadcastMatchStatsOverlayProps> = ({
  snapshot,
  homePossPct,
  awayPossPct,
}) => {
  const rows: Array<{ label: string; homeVal: string; awayVal: string; homeRatio: number }> = [
    {
      label: 'POSSESSION',
      homeVal: `${homePossPct}%`,
      awayVal: `${awayPossPct}%`,
      homeRatio: homePossPct / 100,
    },
    {
      label: 'SHOTS',
      homeVal: String(snapshot.stats.home.shots),
      awayVal: String(snapshot.stats.away.shots),
      homeRatio:
        snapshot.stats.home.shots + snapshot.stats.away.shots > 0
          ? snapshot.stats.home.shots / (snapshot.stats.home.shots + snapshot.stats.away.shots)
          : 0.5,
    },
    {
      label: 'ON TARGET',
      homeVal: String(snapshot.stats.home.shotsOnTarget),
      awayVal: String(snapshot.stats.away.shotsOnTarget),
      homeRatio:
        snapshot.stats.home.shotsOnTarget + snapshot.stats.away.shotsOnTarget > 0
          ? snapshot.stats.home.shotsOnTarget /
            (snapshot.stats.home.shotsOnTarget + snapshot.stats.away.shotsOnTarget)
          : 0.5,
    },
    {
      label: 'EXP. GOALS (xG)',
      homeVal: snapshot.stats.home.xg.toFixed(2),
      awayVal: snapshot.stats.away.xg.toFixed(2),
      homeRatio:
        snapshot.stats.home.xg + snapshot.stats.away.xg > 0
          ? snapshot.stats.home.xg / (snapshot.stats.home.xg + snapshot.stats.away.xg)
          : 0.5,
    },
  ];

  return (
    <div
      data-testid="gtex-match-stats-overlay"
      className="hidden xl:block gx-hud-surface px-3 py-2 w-[238px] pointer-events-none space-y-1.5"
    >
      <div className="flex items-center justify-between text-[10px] font-bold tracking-wider text-[#9BAAC2] border-b border-[#1E3250] pb-1">
        <span className="text-[#E8C766]">{snapshot.home.shortCode}</span>
        <span>MATCH STATS</span>
        <span className="text-[#94B8F8]">{snapshot.away.shortCode}</span>
      </div>
      {rows.map((r) => (
        <div key={r.label} className="space-y-0.5">
          <div className="flex items-center justify-between text-[10px] font-mono-tabular">
            <span className="text-[#F2F5FA] font-semibold">{r.homeVal}</span>
            <span className="text-[9px] text-[#9BAAC2] font-sans tracking-wider">{r.label}</span>
            <span className="text-[#F2F5FA] font-semibold">{r.awayVal}</span>
          </div>
          <div className="h-1 w-full bg-[#1a3358] rounded-xs overflow-hidden flex">
            <div
              className="h-full bg-[#D4AF37]"
              style={{ width: `${Math.round(r.homeRatio * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
};

interface BroadcastRightFeedRailProps {
  snapshot: MatchSnapshot;
  lightingMode: StadiumLightingMode;
  entries: LiveCommentaryEntry[];
  isStreaming: boolean;
  onRequestTacticalPulse: () => void;
  onHideRail: () => void;
}

/**
 * Right-side GTEX Premier League broadcast rail:
 * Weather + Crowd header, GTEX LIVE FEED (streaming AI commentary), and live LEAGUE TABLE.
 */
export const BroadcastRightFeedRail: React.FC<BroadcastRightFeedRailProps> = ({
  snapshot,
  lightingMode,
  entries,
  isStreaming,
  onRequestTacticalPulse,
  onHideRail,
}) => {
  const weather =
    lightingMode === 'daylight'
      ? { temp: '28°C', desc: 'Sunny', icon: 'sun' as const }
      : lightingMode === 'golden_hour'
        ? { temp: '24°C', desc: 'Dusk', icon: 'sun' as const }
        : { temp: '21°C', desc: 'Floodlit', icon: 'moon' as const };

  const homeLivePts =
    snapshot.stats.home.goals > snapshot.stats.away.goals
      ? 3
      : snapshot.stats.home.goals === snapshot.stats.away.goals
        ? 1
        : 0;
  const homeLiveGd = snapshot.stats.home.goals - snapshot.stats.away.goals;

  const standings = [
    { club: 'Remo Stars', p: 20, gd: 18, pts: 42, isUser: false },
    { club: 'Rivers Utd', p: 20, gd: 15, pts: 39, isUser: false },
    {
      club: snapshot.home.clubName,
      p: 20,
      gd: 10 + homeLiveGd,
      pts: 36 + homeLivePts,
      isUser: true,
    },
    { club: snapshot.away.clubName, p: 20, gd: 8 - homeLiveGd, pts: 34 + (homeLivePts === 0 ? 3 : homeLivePts === 1 ? 1 : 0), isUser: false },
    { club: 'Sunshine Stars', p: 20, gd: 6, pts: 31, isUser: false },
  ].sort((a, b) => b.pts - a.pts || b.gd - a.gd);

  return (
    <aside
      data-testid="gtex-broadcast-right-rail"
      aria-label="GTEX Live Feed and League Table"
      className="hidden lg:flex flex-col gap-2 w-[252px] absolute top-3 right-3 bottom-3 z-10 pointer-events-auto"
    >
      {/* Top Weather & Crowd Box */}
      <div className="gx-hud-surface px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GtexIcon name={weather.icon} size={18} className="text-[#E8C766]" />
          <div>
            <div className="font-mono-tabular text-xs font-bold text-[#F2F5FA] leading-tight">
              {weather.temp}
            </div>
            <div className="text-[10px] text-[#9BAAC2] leading-tight">{weather.desc}</div>
          </div>
        </div>
        <div className="text-right border-l border-[#1E3250] pl-3">
          <div className="text-[10px] text-[#9BAAC2] leading-tight">Crowd</div>
          <div className="font-mono-tabular text-xs font-bold text-[#F2F5FA] leading-tight">
            {(32000 + snapshot.spectatorCount).toLocaleString()}
          </div>
        </div>
        <button
          type="button"
          onClick={onHideRail}
          aria-label="Hide broadcast sidebar"
          className="p-1 text-[#6B7E9B] hover:text-[#F2F5FA] cursor-pointer"
        >
          <GtexIcon name="x" size={13} />
        </button>
      </div>

      {/* GTEX LIVE FEED (Real-Time Streamed AI Commentary & Tactical Read) */}
      <div className="gx-hud-surface p-2.5 flex-1 min-h-0 flex flex-col gap-2">
        <div className="flex items-center justify-between border-b border-[#1E3250] pb-1.5">
          <div className="flex items-center gap-1.5">
            {isStreaming && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#22C58B] shrink-0"
                aria-label="Live stream active"
              />
            )}
            <span className="font-display text-sm font-bold tracking-wide text-[#F2F5FA]">
              GTEX <span className="text-[#F0523A]">LIVE FEED</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onRequestTacticalPulse}
            className="text-[10px] font-semibold text-[#E8C766] hover:text-[#F2F5FA] cursor-pointer whitespace-nowrap"
          >
            + Tactical Read
          </button>
        </div>

        <div className="space-y-2 overflow-y-auto pr-0.5 flex-1" aria-live="polite">
          {entries.slice(0, 5).map((entry) => {
            const isTactical = entry.category === 'tactical_analysis';
            const iconName =
              entry.eventType === 'goal' || entry.eventType === 'penalty'
                ? 'soccer-ball'
                : entry.eventType === 'red_card' ||
                    entry.eventType === 'yellow_card' ||
                    entry.eventType === 'missed_chance'
                  ? 'warning-circle'
                  : entry.eventType === 'offside_goal'
                    ? 'flag'
                    : isTactical
                      ? 'chart-line-up'
                      : entry.eventType === 'save'
                        ? 'shield-star'
                        : 'broadcast';
            const iconColor =
              entry.eventType === 'goal' || entry.eventType === 'penalty'
                ? 'text-[#E8C766]'
                : entry.eventType === 'red_card' || entry.eventType === 'offside_goal'
                  ? 'text-[#F87171]'
                  : entry.eventType === 'yellow_card' || entry.eventType === 'missed_chance'
                    ? 'text-[#EFA83B]'
                    : isTactical
                      ? 'text-[#22C58B]'
                      : 'text-[#94B8F8]';

            return (
              <div
                key={entry.id}
                className={`p-2 rounded bg-[#050B14]/80 border text-[11px] leading-snug ${
                  entry.isStreaming ? 'border-[#D4AF37]/75' : 'border-[#1E3250]/80'
                }`}
              >
                <div className="flex items-center gap-1.5 mb-0.5">
                  <GtexIcon name={iconName} size={12} className={iconColor} />
                  <span className="font-mono-tabular text-[10px] font-bold text-[#D4AF37]">
                    {entry.minute}&apos;
                  </span>
                  <span className="text-[10px] font-semibold text-[#9BAAC2] truncate">
                    {entry.tacticalTag}
                  </span>
                </div>
                <p className="text-[#E2E8F0]">
                  {entry.text}
                  {entry.isStreaming && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-1.5 h-3 bg-[#D4AF37] ml-1 align-middle"
                    />
                  )}
                </p>
              </div>
            );
          })}
        </div>

        {/* Compact Live LEAGUE TABLE */}
        <div className="border-t border-[#1E3250] pt-2">
          <div className="font-display text-xs font-bold tracking-wider text-[#F2F5FA] mb-1">
            LEAGUE TABLE
          </div>
          <div className="space-y-0.5 font-mono-tabular text-[10px]">
            <div className="grid grid-cols-[18px_1fr_22px_28px_24px] text-[#6B7E9B] pb-0.5">
              <span>#</span>
              <span>CLUB</span>
              <span className="text-right">P</span>
              <span className="text-right">GD</span>
              <span className="text-right">PTS</span>
            </div>
            {standings.map((row, idx) => (
              <div
                key={row.club}
                className={`grid grid-cols-[18px_1fr_22px_28px_24px] py-0.5 ${
                  row.isUser ? 'text-[#E8C766] font-semibold' : 'text-[#CBD5E1]'
                }`}
              >
                <span>{idx + 1}</span>
                <span className="font-sans truncate pr-1">{row.club}</span>
                <span className="text-right">{row.p}</span>
                <span className="text-right">{row.gd >= 0 ? `+${row.gd}` : row.gd}</span>
                <span className="text-right font-semibold">{row.pts}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
};
