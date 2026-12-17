import React from 'react';
import {
  CommentaryProviderSource,
  LiveCommentaryEntry,
} from '../../engine/match/liveCommentaryEngine';
import { CommentaryFilterMode } from './useLiveCommentaryStream';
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
    activeEntry?.tone === 'headline'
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
  const filteredEntries = entries.filter((entry) => {
    if (filter === 'all') return true;
    return entry.category === filter;
  });

  const providerLabel =
    provider === 'openai_sse'
      ? 'OpenAI Live SSE'
      : provider === 'gtex_grounded_sse'
        ? 'GTEX Grounded SSE'
        : 'GTEX Grounded Stream';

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

      {/* Functional Segmented Filter Controls */}
      <div className="flex items-center gap-1 p-1 bg-[#050B14] border border-[#1E3250] rounded-lg">
        {(
          [
            ['all', 'All Feed'],
            ['match_event', 'Match Events'],
            ['tactical_analysis', 'Tactical Desk'],
          ] as Array<[CommentaryFilterMode, string]>
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            onClick={() => onChangeFilter(mode)}
            className={`flex-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filter === mode
                ? 'bg-[#162742] text-[#F2F5FA]'
                : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Streamed Commentary Timeline */}
      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
        {filteredEntries.length === 0 ? (
          <div className="p-3 gx-well text-xs text-[#9BAAC2]">
            {isStreaming
              ? 'Streaming initial broadcast commentary...'
              : 'No entries in this filter yet. Click Analyze Now for a live tactical breakdown.'}
          </div>
        ) : (
          filteredEntries.slice(0, 16).map((entry) => {
            const isTactical = entry.category === 'tactical_analysis';
            const tagColor =
              entry.tone === 'headline'
                ? 'text-[#E8C766]'
                : isTactical
                  ? 'text-[#22C58B]'
                  : entry.tone === 'alert'
                    ? 'text-[#EFA83B]'
                    : 'text-[#94B8F8]';

            return (
              <article
                key={entry.id}
                className={`p-2.5 gx-well text-xs space-y-1 transition-colors ${
                  entry.isStreaming ? 'border-[#D4AF37]/70 bg-[#0D1A2E]' : ''
                }`}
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
