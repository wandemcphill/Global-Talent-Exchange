import React from 'react';
import {
  CommentaryFilterMode,
  CommentaryProviderSource,
  countCommentaryByFilter,
  filterCommentaryEntries,
  LiveCommentaryEntry,
} from '../../engine/match/liveCommentaryEngine';
import { GtexIcon } from '../ui/GtexIcon';

interface BroadcastTickerOverlayProps {
  activeEntry: LiveCommentaryEntry | null;
  isStreaming: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onRequestTacticalPulse: () => void;
  dockExpanded: boolean;
}

/**
 * Compact on-stage broadcast live commentary & tactical ticker anchored above the Matchday dock.
 * Zero-SVG, zero backdrop-filter, and collapsible so the 3D pitch stays unobstructed.
 */
export const BroadcastCommentaryTickerBar: React.FC<BroadcastTickerOverlayProps> = ({
  activeEntry,
  isStreaming,
  expanded,
  onToggleExpanded,
  onRequestTacticalPulse,
  dockExpanded,
}) => {
  const bottomOffsetClass = dockExpanded ? 'bottom-[92px] sm:bottom-[86px]' : 'bottom-11';

  if (!expanded) {
    return (
      <div
        className={`absolute ${bottomOffsetClass} right-3 z-10 pointer-events-auto transition-transform duration-150`}
      >
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-label="Show live commentary ticker"
          className="gx-hud-surface px-3 py-1.5 text-[11px] font-medium text-[#E8C766] hover:text-[#F2F5FA] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <GtexIcon name="broadcast" size={13} />
          <span>Show Live Ticker</span>
        </button>
      </div>
    );
  }

  const isTactical = activeEntry?.category === 'tactical_analysis';
  const accentTextClass =
    activeEntry?.eventType === 'red_card' || activeEntry?.eventType === 'offside_goal'
      ? 'text-[#F87171]'
      : activeEntry?.eventType === 'goal' || activeEntry?.tone === 'headline'
        ? 'text-[#E8C766]'
        : isTactical
          ? 'text-[#22C58B]'
          : activeEntry?.tone === 'alert'
            ? 'text-[#EFA83B]'
            : 'text-[#94B8F8]';

  return (
    <div
      data-testid="gtex-live-commentary-ticker"
      aria-live="polite"
      className={`absolute ${bottomOffsetClass} left-1/2 -translate-x-1/2 z-10 w-[min(920px,95%)] gx-hud-surface px-3 py-2 pointer-events-auto`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {/* Live Stream Lead-In (Status dot strictly reflects real active SSE streaming) */}
        <div className="flex items-center gap-1.5 shrink-0 pr-2.5 border-r border-[#2E4A73]">
          {isStreaming && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-[#22C58B] shrink-0"
              aria-label="Streaming live tokens"
            />
          )}
          <span className="font-mono-tabular text-xs font-semibold text-[#D4AF37]">
            {activeEntry ? `${activeEntry.minute}'` : "0'"}
          </span>
          <span className={`text-[11px] font-semibold whitespace-nowrap ${accentTextClass}`}>
            {isTactical ? 'Tactical Desk' : activeEntry?.tacticalTag || 'Live Feed'}
          </span>
        </div>

        {/* Real-time streamed sentence */}
        <div className="min-w-0 flex-1 overflow-hidden">
          <p
            data-testid="gtex-live-ticker-text"
            className="text-xs text-[#F2F5FA] truncate leading-snug"
            title={activeEntry?.text || 'Waiting for next match event...'}
          >
            {activeEntry?.text || 'Connecting to GTEX live match commentary stream...'}
            {isStreaming && (
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-3 bg-[#D4AF37] ml-1 align-middle"
              />
            )}
          </p>
        </div>

        {/* Inline Functional Ticker Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRequestTacticalPulse}
            className="hidden sm:flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#E8C766] hover:text-[#08111E] hover:bg-[#D4AF37] bg-[#0F1C30] border border-[#2E4A73] rounded transition-colors cursor-pointer whitespace-nowrap"
          >
            <GtexIcon name="chart-line-up" size={12} />
            <span>Tactical Read</span>
          </button>
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-label="Hide live commentary ticker"
            className="p-1 text-[#9BAAC2] hover:text-[#F2F5FA] cursor-pointer"
          >
            <GtexIcon name="x" size={13} />
          </button>
        </div>
      </div>
    </div>
  );
};

interface CommentaryDeskPanelProps {
  entries: LiveCommentaryEntry[];
  isStreaming: boolean;
  autoStreamEnabled: boolean;
  onToggleAutoStream: () => void;
  onRequestTacticalPulse: () => void;
  filter: CommentaryFilterMode;
  onChangeFilter: (mode: CommentaryFilterMode) => void;
  provider: CommentaryProviderSource;
  subsUsed: number;
  finalThirdRegains: number;
}

const FILTER_CHIPS: ReadonlyArray<{ mode: CommentaryFilterMode; label: string; activeClass: string }> = [
  { mode: 'all', label: 'All', activeClass: 'bg-[#162742] text-[#F2F5FA] border-[#2E4A73]' },
  { mode: 'goal', label: 'Goals', activeClass: 'bg-[#2a230d] text-[#E8C766] border-[#D4AF37]/70' },
  { mode: 'card', label: 'Cards', activeClass: 'bg-[#35151a] text-[#F87171] border-[#EF4444]/70' },
  { mode: 'missed_chance', label: 'Missed', activeClass: 'bg-[#2e200d] text-[#F5B94E] border-[#EFA83B]/70' },
  { mode: 'save', label: 'Saves', activeClass: 'bg-[#102642] text-[#93C5FD] border-[#60A5FA]/70' },
  { mode: 'offside_goal', label: 'Offside', activeClass: 'bg-[#2c1522] text-[#FDA4AF] border-[#F43F5E]/70' },
  { mode: 'tactical_analysis', label: 'Tactical', activeClass: 'bg-[#112e26] text-[#22C58B] border-[#22C58B]/70' },
];

/**
 * Below-viewport AI Live Commentary & Tactical Desk panel synchronized with the 3D ticker stream.
 */
export const LiveCommentaryDeskPanel: React.FC<CommentaryDeskPanelProps> = ({
  entries,
  isStreaming,
  autoStreamEnabled,
  onToggleAutoStream,
  onRequestTacticalPulse,
  filter,
  onChangeFilter,
  provider,
  subsUsed,
  finalThirdRegains,
}) => {
  const [searchQuery, setSearchQuery] = React.useState('');
  const counts = React.useMemo(() => countCommentaryByFilter(entries), [entries]);
  const filteredEntries = React.useMemo(
    () => filterCommentaryEntries(entries, filter, searchQuery),
    [entries, filter, searchQuery],
  );

  const providerLabel =
    provider === 'openai_sse'
      ? 'OpenAI Live SSE'
      : provider === 'gtex_grounded_sse'
        ? 'GTEX Grounded SSE'
        : 'GTEX Grounded Stream';

  const hasActiveFilter = filter !== 'all' || searchQuery.trim().length > 0;

  return (
    <div
      data-testid="gtex-commentary-desk-panel"
      className="lg:col-span-4 gx-panel p-4 flex flex-col gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-[#F2F5FA]">
            AI Live Commentary &amp; Tactical Desk
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9BAAC2] mt-0.5">
            <span>{providerLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">Subs {subsUsed}/3</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">Regains {finalThirdRegains}</span>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onRequestTacticalPulse}
            className="px-2.5 py-1 text-[11px] font-semibold bg-[#162742] hover:bg-[#1E3559] border border-[#2E4A73] text-[#E8C766] rounded cursor-pointer whitespace-nowrap"
          >
            Analyze Now
          </button>
          <button
            type="button"
            onClick={onToggleAutoStream}
            aria-label={autoStreamEnabled ? 'Pause live commentary stream' : 'Resume live commentary stream'}
            className="px-2 py-1 text-[11px] font-medium bg-[#0A1526] border border-[#1E3250] text-[#9BAAC2] hover:text-[#F2F5FA] rounded cursor-pointer whitespace-nowrap"
          >
            {autoStreamEnabled ? 'Auto' : 'Hold'}
          </button>
        </div>
      </div>

      {/* Live Commentary Search Input */}
      <div className="relative flex items-center">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search player, minute, goal, card, miss..."
          aria-label="Search match commentary feed"
          data-testid="gtex-commentary-search"
          className="w-full px-3 py-1.5 pr-8 text-xs bg-[#050B14] border border-[#1E3250] focus:border-[#D4AF37]/70 rounded-lg text-[#F2F5FA] placeholder-[#6B7E9B] outline-none transition-colors"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear commentary search"
            className="absolute right-2 p-0.5 text-[#9BAAC2] hover:text-[#F2F5FA] cursor-pointer"
          >
            <GtexIcon name="x" size={12} />
          </button>
        )}
      </div>

      {/* Event-Type Filter Chips with Live Counts */}
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label="Filter commentary by event type"
      >
        {FILTER_CHIPS.map(({ mode, label, activeClass }) => {
          const active = filter === mode;
          const count = counts[mode];
          return (
            <button
              key={mode}
              type="button"
              data-testid={`gtex-commentary-filter-${mode}`}
              aria-pressed={active}
              onClick={() => onChangeFilter(mode)}
              className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                active
                  ? activeClass
                  : 'bg-[#08111E] border-[#1E3250] text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              <span>{label}</span>
              <span className="font-mono-tabular text-[10px] opacity-80">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Streamed Commentary Timeline */}
      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
        {filteredEntries.length === 0 ? (
          <div className="p-3 gx-well text-xs text-[#9BAAC2] flex items-center justify-between gap-2">
            <span>
              {isStreaming && !hasActiveFilter
                ? 'Streaming initial broadcast commentary...'
                : hasActiveFilter
                  ? 'No commentary matches this filter and search query.'
                  : 'No entries yet. Click Analyze Now for a live tactical breakdown.'}
            </span>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  onChangeFilter('all');
                }}
                className="text-[11px] font-semibold text-[#E8C766] hover:text-[#F2F5FA] whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        ) : (
          filteredEntries.slice(0, 30).map((entry) => {
            const isTactical = entry.category === 'tactical_analysis';
            const tagColor =
              entry.eventType === 'red_card' || entry.eventType === 'offside_goal'
                ? 'text-[#F87171]'
                : entry.eventType === 'goal' || entry.eventType === 'penalty' || entry.tone === 'headline'
                  ? 'text-[#E8C766]'
                  : entry.eventType === 'missed_chance' || entry.eventType === 'yellow_card'
                    ? 'text-[#EFA83B]'
                    : isTactical
                      ? 'text-[#22C58B]'
                      : entry.eventType === 'save'
                        ? 'text-[#93C5FD]'
                        : 'text-[#94B8F8]';

            const borderAccent =
              entry.eventType === 'red_card'
                ? 'border-[#EF4444]/60'
                : entry.eventType === 'goal'
                  ? 'border-[#D4AF37]/50'
                  : entry.eventType === 'missed_chance'
                    ? 'border-[#EFA83B]/45'
                    : entry.isStreaming
                      ? 'border-[#D4AF37]/70 bg-[#0D1A2E]'
                      : '';

            return (
              <article
                key={entry.id}
                data-event-type={entry.eventType}
                className={`p-2.5 gx-well text-xs space-y-1 transition-colors ${borderAccent}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono-tabular text-[#D4AF37] font-semibold shrink-0">
                      {entry.minute}&apos;
                    </span>
                    <span className={`font-semibold truncate ${tagColor}`}>
                      {entry.headline}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#6B7E9B] shrink-0 whitespace-nowrap">
                    {entry.tacticalTag}
                  </span>
                </div>
                <p className="text-[#CBD5E1] leading-snug">
                  {entry.text}
                  {entry.isStreaming && (
                    <span
                      aria-hidden="true"
                      className="inline-block w-1.5 h-3 bg-[#D4AF37] ml-1 align-middle"
                    />
                  )}
                </p>
                <div className="text-[10px] text-[#6B7E9B]">
                  {entry.zoneLabel}
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
};
