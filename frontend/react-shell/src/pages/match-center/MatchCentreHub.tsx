import React, { useMemo } from "react";
import { extractShotMarkers } from "@/match2d/matchStateAdapter";
import { MatchXgTimelineChart } from "@/pages/match-center/MatchXgTimelineChart";
import type {
  AuthoritativeMatchEventInput,
  HighlightLevel,
  HighlightWindow,
  LiveLineupPlayerRow,
  LiveMatchCentreStats,
  MatchPresentationStage,
} from "@/pages/match-center/matchHighlightPresentation";

export interface MatchCentreHubProps {
  stage: MatchPresentationStage;
  minute: number;
  homeName: string;
  awayName: string;
  homeScore: number;
  awayScore: number;
  homeFormation: string;
  awayFormation: string;
  homePrimaryColor: string;
  awayPrimaryColor: string;
  highlightLevel: HighlightLevel;
  onHighlightLevelChange: (level: HighlightLevel) => void;
  viewMode: "2d" | "3d";
  onViewModeChange: (mode: "2d" | "3d") => void;
  stats: LiveMatchCentreStats;
  homeLineup: LiveLineupPlayerRow[];
  awayLineup: LiveLineupPlayerRow[];
  analysisNotes: string[];
  recentEvents: AuthoritativeMatchEventInput[];
  nextHighlight: HighlightWindow | null;
  allEventsForChart: AuthoritativeMatchEventInput[];
  isPaused?: boolean;
  onTogglePause?: () => void;
  onStartSecondHalf?: () => void;
  onJumpToNextHighlight?: () => void;
  onReplayMatch?: () => void;
  homeTeamId?: string;
  awayTeamId?: string;
}

const STAT_ROWS: Array<{
  label: string;
  get: (s: LiveMatchCentreStats) => [number | null, number | null];
  suffix?: string;
  decimals?: number;
}> = [
  { label: "Possession", get: (s) => [s.homePossession, s.awayPossession], suffix: "%" },
  { label: "Expected Goals (xG)", get: (s) => [s.homeXg, s.awayXg], decimals: 2 },
  { label: "Shots", get: (s) => [s.homeShots, s.awayShots] },
  { label: "Shots on Target", get: (s) => [s.homeShotsOnTarget, s.awayShotsOnTarget] },
  { label: "Pass Accuracy", get: (s) => [s.homePassAccuracy, s.awayPassAccuracy], suffix: "%" },
  { label: "Goalkeeper Saves", get: (s) => [s.homeSaves, s.awaySaves] },
  { label: "Corners", get: (s) => [s.homeCorners, s.awayCorners] },
  { label: "Fouls", get: (s) => [s.homeFouls, s.awayFouls] },
  { label: "Yellow / Red Cards", get: (s) => [s.homeYellowCards + s.homeRedCards, s.awayYellowCards + s.awayRedCards] },
];

function ratingTone(rating: number): string {
  if (rating >= 7.5) return "bg-emerald-500/20 text-emerald-300 border-emerald-400/40";
  if (rating >= 6.9) return "bg-sky-500/15 text-sky-300 border-sky-400/30";
  if (rating < 6.0) return "bg-rose-500/20 text-rose-300 border-rose-400/40";
  return "bg-white/5 text-slate-200 border-white/10";
}

function energyBarColor(pct: number): string {
  if (pct >= 75) return "bg-emerald-400";
  if (pct >= 55) return "bg-amber-400";
  return "bg-rose-500";
}

const LineupColumn: React.FC<{
  teamName: string;
  formation: string;
  accentColor: string;
  players: LiveLineupPlayerRow[];
  testId: string;
}> = ({ teamName, formation, accentColor, players, testId }) => (
  <div
    data-testid={testId}
    className="flex flex-col rounded-lg border border-white/10 bg-slate-900/80 p-3"
  >
    <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="h-3 w-3 shrink-0 rounded-full border border-white/30"
          style={{ backgroundColor: accentColor }}
        />
        <span className="truncate text-xs font-black uppercase tracking-wider text-white">
          {teamName}
        </span>
      </div>
      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
        {formation}
      </span>
    </div>

    <div className="grid grid-cols-[26px_1fr_52px_38px] items-center gap-1.5 pb-1 text-[9px] font-bold uppercase tracking-wider text-slate-500">
      <span>Pos</span>
      <span>Player</span>
      <span className="text-right">Energy</span>
      <span className="text-right">Rat</span>
    </div>

    <ul className="space-y-1">
      {players.slice(0, 11).map((p) => (
        <li
          key={p.playerId}
          data-testid={`lineup-player-${p.playerId}`}
          className={`grid grid-cols-[26px_1fr_52px_38px] items-center gap-1.5 rounded px-1.5 py-1 text-[11px] ${
            p.redCard
              ? "bg-rose-950/50 text-rose-200"
              : p.formTag === "standout"
                ? "bg-emerald-950/35 text-white"
                : "bg-slate-950/50 text-slate-200"
          }`}
        >
          <span className="font-mono text-[10px] font-bold text-slate-400">
            {p.role}
          </span>
          <div className="flex items-center gap-1 min-w-0">
            <span className="font-mono text-[10px] text-slate-500">{p.shirtNumber}</span>
            <span className="truncate font-medium">{p.name}</span>
            {p.goals > 0 && (
              <span
                title={`${p.goals} goal(s)`}
                className="rounded bg-emerald-500/20 px-1 font-mono text-[9px] font-black text-emerald-300"
              >
                G{p.goals > 1 ? p.goals : ""}
              </span>
            )}
            {p.assists > 0 && (
              <span
                title={`${p.assists} assist(s)`}
                className="rounded bg-sky-500/20 px-1 font-mono text-[9px] font-black text-sky-300"
              >
                A
              </span>
            )}
            {p.yellowCards > 0 && (
              <span
                data-testid={`card-yellow-${p.playerId}`}
                title="Yellow card"
                className="inline-block h-2.5 w-2 rounded-[1px] bg-amber-400"
              />
            )}
            {p.redCard && (
              <span
                data-testid={`card-red-${p.playerId}`}
                title="Red card"
                className="inline-block h-2.5 w-2 rounded-[1px] bg-rose-500"
              />
            )}
            {p.substitutedInMinute !== null && (
              <span className="font-mono text-[9px] font-bold text-emerald-400">
                ↑{p.substitutedInMinute}&apos;
              </span>
            )}
            {p.substitutedOutMinute !== null && (
              <span className="font-mono text-[9px] font-bold text-rose-400">
                ↓{p.substitutedOutMinute}&apos;
              </span>
            )}
          </div>
          <div className="flex items-center justify-end gap-1">
            <div className="h-1.5 w-8 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full ${energyBarColor(p.energyPct)}`}
                style={{ width: `${p.energyPct}%` }}
              />
            </div>
            <span className="w-6 text-right font-mono text-[9px] text-slate-400">
              {p.energyPct}
            </span>
          </div>
          <span
            className={`rounded border px-1 py-0.5 text-center font-mono text-[10px] font-black ${ratingTone(p.rating)}`}
          >
            {p.rating.toFixed(1)}
          </span>
        </li>
      ))}
    </ul>
  </div>
);

export const MatchCentreHub: React.FC<MatchCentreHubProps> = ({
  stage,
  minute,
  homeName,
  awayName,
  homeScore,
  awayScore,
  homeFormation,
  awayFormation,
  homePrimaryColor,
  awayPrimaryColor,
  highlightLevel,
  onHighlightLevelChange,
  viewMode,
  onViewModeChange,
  stats,
  homeLineup,
  awayLineup,
  analysisNotes,
  recentEvents,
  nextHighlight,
  allEventsForChart,
  isPaused = false,
  onTogglePause,
  onStartSecondHalf,
  onJumpToNextHighlight,
  onReplayMatch,
  homeTeamId,
  awayTeamId,
}) => {
  const chartShots = useMemo(
    () => extractShotMarkers(allEventsForChart as any[]),
    [allEventsForChart],
  );

  const stageBadge =
    stage === "fulltime_report"
      ? "FULL-TIME MATCH REPORT"
      : stage === "halftime_hub"
        ? "HALF-TIME ANALYSIS"
        : "LIVE MATCH CENTRE · BETWEEN HIGHLIGHTS";

  const stageAccent =
    stage === "fulltime_report"
      ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
      : stage === "halftime_hub"
        ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
        : "border-sky-400/40 bg-sky-500/15 text-sky-300";

  return (
    <section
      data-testid="fm-match-centre-hub"
      data-stage={stage}
      className="flex flex-col gap-4 rounded-xl border border-white/15 bg-slate-950/95 p-4 text-slate-100 shadow-2xl"
    >
      {/* Header: Live Clock, Scoreline, Highlight Level Selector & 2D/3D Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className={`rounded-md border px-2.5 py-1 font-mono text-[10px] font-black tracking-wider ${stageAccent}`}>
            {stageBadge}
          </span>
          <div data-testid="fm-match-clock" className="flex items-center gap-2 font-mono text-lg font-black text-white">
            <span className="rounded bg-amber-400/15 px-2 py-0.5 text-amber-300">
              {stage === "fulltime_report" ? "FT" : stage === "halftime_hub" ? "HT" : `${minute}'`}
            </span>
            <span>{homeName}</span>
            <span data-testid="fm-match-score" className="rounded bg-white/10 px-2.5 py-0.5 text-emerald-300">
              {homeScore} – {awayScore}
            </span>
            <span>{awayName}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Highlight Level Switcher */}
          <div className="flex items-center rounded-lg border border-white/10 bg-slate-900 p-0.5" role="group" aria-label="Highlight Level">
            {(
              [
                { id: "key", label: "Key Highlights" },
                { id: "extended", label: "Extended" },
                { id: "full", label: "Full Match" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`highlight-level-${opt.id}`}
                aria-pressed={highlightLevel === opt.id}
                onClick={() => onHighlightLevelChange(opt.id)}
                className={`rounded-md px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-colors ${
                  highlightLevel === opt.id
                    ? "bg-amber-400 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* 2D / 3D Parity Switcher */}
          <div className="flex items-center rounded-lg border border-white/10 bg-slate-900 p-0.5" role="group" aria-label="Pitch Mode">
            <button
              type="button"
              data-testid="fm-mode-2d"
              aria-pressed={viewMode === "2d"}
              onClick={() => onViewModeChange("2d")}
              className={`rounded-md px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${
                viewMode === "2d" ? "bg-sky-400 text-slate-950" : "text-slate-400 hover:text-white"
              }`}
            >
              2D Pitch
            </button>
            <button
              type="button"
              data-testid="fm-mode-3d"
              aria-pressed={viewMode === "3d"}
              onClick={() => onViewModeChange("3d")}
              className={`rounded-md px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${
                viewMode === "3d" ? "bg-emerald-400 text-slate-950" : "text-slate-400 hover:text-white"
              }`}
            >
              3D WebGL
            </button>
          </div>

          {stage === "halftime_hub" && onStartSecondHalf && (
            <button
              type="button"
              data-testid="fm-start-second-half"
              onClick={onStartSecondHalf}
              className="rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-black uppercase tracking-wider text-slate-950 hover:bg-emerald-300"
            >
              Kick Off 2nd Half →
            </button>
          )}
          {stage === "match_centre" && nextHighlight && onJumpToNextHighlight && (
            <button
              type="button"
              data-testid="fm-next-highlight-btn"
              onClick={onJumpToNextHighlight}
              className="rounded-lg border border-amber-400/40 bg-amber-400/15 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-amber-200 hover:bg-amber-400/25"
            >
              Next Highlight ({nextHighlight.minute}&apos;) →
            </button>
          )}
          {stage === "match_centre" && onTogglePause && (
            <button
              type="button"
              data-testid="fm-toggle-pause"
              onClick={onTogglePause}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold uppercase text-slate-200 hover:bg-white/10"
            >
              {isPaused ? "Resume Clock" : "Pause"}
            </button>
          )}
          {stage === "fulltime_report" && onReplayMatch && (
            <button
              type="button"
              data-testid="fm-replay-match"
              onClick={onReplayMatch}
              className="rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-black uppercase tracking-wider text-slate-950 hover:bg-sky-300"
            >
              Replay Highlights
            </button>
          )}
        </div>
      </div>

      {/* Main Split Grid: Analysis Area (Left) + Prominently Visible Lineups (Right) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Main Analysis Area (Stats, xG Timeline Canvas, Narrative, Key Events) */}
        <div className="flex flex-col gap-3 xl:col-span-6">
          {/* Evolving Match Analysis Narrative */}
          <div
            data-testid="fm-analysis-narrative"
            className="rounded-lg border border-white/10 bg-slate-900/80 p-3"
          >
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                Tactical Match Analysis
              </h3>
              {stage === "match_centre" && nextHighlight && (
                <span className="font-mono text-[10px] text-slate-400">
                  Next highlight queued · {nextHighlight.minute}&apos; ({nextHighlight.eventType.replace(/_/g, " ")})
                </span>
              )}
            </div>
            <ul className="space-y-1.5 text-xs leading-relaxed text-slate-200">
              {analysisNotes.map((note, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Live Match Statistics Comparison Bars */}
          <div
            data-testid="fm-live-stats-panel"
            className="rounded-lg border border-white/10 bg-slate-900/80 p-3"
          >
            <div className="mb-2 flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
              <span style={{ color: homePrimaryColor }}>{homeName}</span>
              <span className="text-slate-400">Live Match Statistics</span>
              <span style={{ color: awayPrimaryColor }}>{awayName}</span>
            </div>
            <div className="space-y-2">
              {STAT_ROWS.map((row) => {
                const [hv, av] = row.get(stats);
                const bothAvailable = hv !== null && av !== null;
                const total = bothAvailable ? Math.max(0.001, hv + av) : 1;
                const homePct = bothAvailable ? Math.round((hv / total) * 100) : 50;
                const fmt = (n: number | null) =>
                  n === null ? "—" : row.decimals ? n.toFixed(row.decimals) : `${Math.round(n)}${row.suffix || ""}`;
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className={`font-bold ${hv === null ? "text-slate-500" : "text-white"}`}>{fmt(hv)}</span>
                      <span className="text-[10px] font-sans uppercase tracking-wider text-slate-400">
                        {row.label}
                      </span>
                      <span className={`font-bold ${av === null ? "text-slate-500" : "text-white"}`}>{fmt(av)}</span>
                    </div>
                    <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-800">
                      {bothAvailable ? (
                        <>
                          <div
                            style={{ width: `${homePct}%`, backgroundColor: homePrimaryColor }}
                            className="h-full transition-all duration-300"
                          />
                          <div
                            style={{ width: `${100 - homePct}%`, backgroundColor: awayPrimaryColor }}
                            className="h-full transition-all duration-300"
                          />
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Interactive HTML5 Canvas xG & Momentum Chart (Zero-SVG Compliant) */}
          <MatchXgTimelineChart
            homeLabel={homeName}
            awayLabel={awayName}
            shots={chartShots}
            events={allEventsForChart as ReadonlyArray<Record<string, any>>}
            currentMinute={minute}
            isComplete={stage === "fulltime_report"}
            authoritativeXg={{ home: stats.homeXg, away: stats.awayXg }}
          />

          {/* Recent Key Match Events */}
          <div
            data-testid="fm-key-events-feed"
            className="rounded-lg border border-white/10 bg-slate-900/80 p-3"
          >
            <h3 className="mb-2 text-[11px] font-black uppercase tracking-widest text-slate-400">
              Match Timeline Events
            </h3>
            {recentEvents.length === 0 ? (
              <p className="text-xs text-slate-500">Match underway — tracking build-up and tactical shape.</p>
            ) : (
              <ol className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                {recentEvents.slice(-8).reverse().map((ev, idx) => (
                  <li
                    key={`${ev.event_id || ev.id || idx}`}
                    className="flex items-start gap-2 rounded bg-slate-950/60 px-2 py-1 text-xs"
                  >
                    <span className="w-8 shrink-0 font-mono font-bold text-amber-300">
                      {Math.max(1, Math.round(Number(ev.minute ?? minute)))}&apos;
                    </span>
                    <span className="text-slate-200">
                      {String(ev.banner_text || ev.commentary || ev.text || ev.description || ev.event_type || "")}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        {/* Prominently Visible Both Teams' Lineups, Ratings, Energy & Cards (NOT behind a tab!) */}
        <div
          data-testid="fm-lineups-panel"
          className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:col-span-6"
        >
          <LineupColumn
            teamName={homeName}
            formation={homeFormation}
            accentColor={homePrimaryColor}
            players={homeLineup}
            testId="fm-home-lineup"
          />
          <LineupColumn
            teamName={awayName}
            formation={awayFormation}
            accentColor={awayPrimaryColor}
            players={awayLineup}
            testId="fm-away-lineup"
          />
        </div>
      </div>
    </section>
  );
};
