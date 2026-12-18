import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MatchXgKeyMoment, MatchXgMinutePoint } from '../../engine/match/matchTypes';
import { buildXgTimelineChartModel, XgTimelineSeriesSlot } from '../../engine/match/xgTimelineSelector';
import { GtexIcon } from '../ui/GtexIcon';

interface MatchXgTimelineChartProps {
  homeShortCode: string;
  awayShortCode: string;
  homeClubName: string;
  awayClubName: string;
  points: MatchXgMinutePoint[];
  keyMoments: MatchXgKeyMoment[];
  currentMinute: number;
  isHighlightsMode: boolean;
  onSelectMinute?: (minute: number) => void;
}

type MarkerFilterMode = 'decisive' | 'all_shots';

const HOME_COLOR = '#E8C766';
const AWAY_COLOR = '#4E8DF5';
const GOAL_COLOR = '#22C58B';
const DANGER_COLOR = '#F0523A';

function formatMomentBadge(m: MatchXgKeyMoment): string {
  switch (m.type) {
    case 'goal':
      return 'GOAL';
    case 'offside_goal':
      return 'OFFSIDE GOAL';
    case 'penalty':
      return 'PENALTY';
    case 'red_card':
      return 'RED CARD';
    case 'save':
      return 'SAVE';
    case 'missed_chance':
      return 'MISSED';
    default:
      return 'SHOT';
  }
}

/**
 * Interactive Zero-SVG HTML5 Canvas Expected Goals (xG) step timeline and diverging
 * momentum shift visualization synchronized with GTEX Matchday playback.
 */
export const MatchXgTimelineChart: React.FC<MatchXgTimelineChartProps> = ({
  homeShortCode,
  awayShortCode,
  homeClubName,
  awayClubName,
  points,
  keyMoments,
  currentMinute,
  isHighlightsMode,
  onSelectMinute,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [revealFullMatch, setRevealFullMatch] = useState<boolean>(isHighlightsMode);
  const [markerFilter, setMarkerFilter] = useState<MarkerFilterMode>('decisive');
  const [hoveredMinute, setHoveredMinute] = useState<number | null>(null);
  const [canvasWidth, setCanvasWidth] = useState<number>(920);

  useEffect(() => {
    setRevealFullMatch(isHighlightsMode);
  }, [isHighlightsMode]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const nextW = Math.max(300, Math.round(el.clientWidth));
      setCanvasWidth((prev) => (Math.abs(prev - nextW) > 1 ? nextW : prev));
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const model = useMemo(
    () =>
      buildXgTimelineChartModel({
        points,
        keyMoments,
        currentMinute,
        revealFullMatch,
      }),
    [points, keyMoments, currentMinute, revealFullMatch],
  );

  const visibleMoments = useMemo(() => {
    if (markerFilter === 'all_shots') return model.keyMoments;
    return model.keyMoments.filter(
      (m) =>
        m.type === 'goal' ||
        m.type === 'offside_goal' ||
        m.type === 'red_card' ||
        m.type === 'penalty' ||
        m.type === 'missed_chance' ||
        (m.type === 'save' && m.xg >= 0.18),
    );
  }, [model.keyMoments, markerFilter]);

  const padL = 42;
  const padR = 16;
  const padT = 18;
  const chartHeight = 236;
  const padB = 24;

  // Draw synchronized xG step curve (top) + diverging momentum shift chart (bottom)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, canvasWidth);
    const h = chartHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Chart slate surface
    ctx.fillStyle = '#060D18';
    ctx.fillRect(0, 0, w, h);

    const plotW = Math.max(80, w - padL - padR);
    const innerH = h - padT - padB;
    const xgTop = padT;
    const xgHeight = Math.round(innerH * 0.56);
    const xgBottom = xgTop + xgHeight;
    const bandGap = 22;
    const momTop = xgBottom + bandGap;
    const momHeight = Math.max(42, h - padB - momTop);
    const momMidY = momTop + momHeight / 2;

    const maxAxisMin = Math.max(15, model.horizonMinute, 90);
    const xForMinute = (m: number) => padL + (m / maxAxisMin) * plotW;
    const yForXg = (xg: number) => xgBottom - (Math.min(xg, model.yMaxXg) / model.yMaxXg) * xgHeight;

    // 1. Horizontal Y gridlines & labels for xG top panel
    ctx.strokeStyle = 'rgba(46, 74, 115, 0.35)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#7E90AC';
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    for (const tick of model.yTicks) {
      const y = yForXg(tick);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.fillText(tick.toFixed(1), padL - 6, y + 3);
    }

    // Panel sub-headers placed cleanly clear of data baselines
    ctx.textAlign = 'left';
    ctx.fillStyle = '#9BAAC2';
    ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('CUMULATIVE xG', padL + 4, xgTop + 10);
    ctx.fillText('MOMENTUM SHIFT', padL + 4, xgBottom + 14);

    // 2. Vertical 15' markers & 45' HT dashed guide
    for (const tickMin of [0, 15, 30, 45, 60, 75, 90]) {
      const x = xForMinute(tickMin);
      ctx.save();
      if (tickMin === 45) {
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.38)';
        ctx.setLineDash([4, 3]);
      } else {
        ctx.strokeStyle = 'rgba(30, 50, 80, 0.45)';
      }
      ctx.beginPath();
      ctx.moveTo(x, xgTop);
      ctx.lineTo(x, momTop + momHeight);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = tickMin === 45 ? '#E8C766' : '#6B7E9B';
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = tickMin === 0 ? 'left' : tickMin === 90 ? 'right' : 'center';
      ctx.fillText(tickMin === 45 ? 'HT' : `${tickMin}'`, x, h - 7);
    }

    // Helper to draw a stepped-after cumulative xG line + fill
    const drawTeamStepSeries = (
      selector: (s: XgTimelineSeriesSlot) => number,
      strokeColor: string,
      fillTopRgba: string,
      onlyPast: boolean,
    ) => {
      const pts = onlyPast
        ? model.series.filter((s) => !s.isFuture)
        : model.series;
      if (pts.length === 0) return;

      ctx.save();
      if (!onlyPast) {
        ctx.globalAlpha = 0.65;
      }

      // Stepped area fill
      const grad = ctx.createLinearGradient(0, xgTop, 0, xgBottom);
      grad.addColorStop(0, fillTopRgba);
      grad.addColorStop(1, 'rgba(6, 13, 24, 0.02)');

      ctx.beginPath();
      const firstX = xForMinute(pts[0].minute);
      ctx.moveTo(firstX, xgBottom);
      ctx.lineTo(firstX, yForXg(selector(pts[0])));
      for (let i = 1; i < pts.length; i++) {
        const px = xForMinute(pts[i].minute);
        const prevY = yForXg(selector(pts[i - 1]));
        const currY = yForXg(selector(pts[i]));
        ctx.lineTo(px, prevY);
        ctx.lineTo(px, currY);
      }
      ctx.lineTo(xForMinute(pts[pts.length - 1].minute), xgBottom);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Crisp stepped stroke
      ctx.beginPath();
      ctx.moveTo(xForMinute(pts[0].minute), yForXg(selector(pts[0])));
      for (let i = 1; i < pts.length; i++) {
        const px = xForMinute(pts[i].minute);
        const prevY = yForXg(selector(pts[i - 1]));
        const currY = yForXg(selector(pts[i]));
        ctx.lineTo(px, prevY);
        ctx.lineTo(px, currY);
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = onlyPast ? 2.3 : 1.7;
      ctx.stroke();
      ctx.restore();
    };

    if (revealFullMatch) {
      drawTeamStepSeries((s) => s.awayCumulativeXg, AWAY_COLOR, 'rgba(78, 141, 245, 0.14)', false);
      drawTeamStepSeries((s) => s.homeCumulativeXg, HOME_COLOR, 'rgba(232, 199, 102, 0.16)', false);
    }
    drawTeamStepSeries((s) => s.awayCumulativeXg, AWAY_COLOR, 'rgba(78, 141, 245, 0.18)', true);
    drawTeamStepSeries((s) => s.homeCumulativeXg, HOME_COLOR, 'rgba(232, 199, 102, 0.22)', true);

    // 3. Momentum shift zero baseline & diverging bars
    ctx.strokeStyle = 'rgba(155, 170, 194, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, momMidY);
    ctx.lineTo(w - padR, momMidY);
    ctx.stroke();

    const slotWidth = Math.max(2, plotW / maxAxisMin - 1.2);
    const halfMomH = momHeight / 2 - 4;
    for (const slot of model.series) {
      if (slot.minute === 0) continue;
      const x = xForMinute(slot.minute) - slotWidth / 2;
      const val = slot.smoothedMomentum;
      if (Math.abs(val) < 2) continue;
      const barH = Math.max(2, (Math.abs(val) / 100) * halfMomH);
      const isHomeDom = val >= 0;

      ctx.save();
      ctx.globalAlpha = slot.isFuture ? 0.56 : 0.9;
      ctx.fillStyle = isHomeDom ? HOME_COLOR : AWAY_COLOR;
      if (isHomeDom) {
        ctx.fillRect(x, momMidY - barH, slotWidth, barH);
      } else {
        ctx.fillRect(x, momMidY, slotWidth, barH);
      }
      ctx.restore();
    }

    // Momentum crossover ticks on the centerline
    for (const swingMin of model.momentumShiftMinutes) {
      const sx = xForMinute(swingMin);
      ctx.fillStyle = '#F2F5FA';
      ctx.beginPath();
      ctx.arc(sx, momMidY, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Key match markers along the step curve
    for (const m of visibleMoments) {
      const x = xForMinute(m.minute);
      const y = yForXg(m.team === 'home' ? m.homeCumulativeXg : m.awayCumulativeXg);
      const isFutureMarker = m.minute > model.playheadMinute;

      ctx.save();
      if (isFutureMarker) ctx.globalAlpha = 0.78;

      if (m.type === 'goal') {
        ctx.fillStyle = m.team === 'home' ? GOAL_COLOR : '#38BDF8';
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#060D18';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Crisp outer glow ring for goal highlights
        ctx.strokeStyle = m.team === 'home' ? 'rgba(34, 197, 139, 0.55)' : 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(x, y, 7.6, 0, Math.PI * 2);
        ctx.stroke();
      } else if (m.type === 'offside_goal' || m.type === 'red_card') {
        ctx.fillStyle = DANGER_COLOR;
        ctx.beginPath();
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x + 4.5, y);
        ctx.lineTo(x, y + 5);
        ctx.lineTo(x - 4.5, y);
        ctx.closePath();
        ctx.fill();
      } else if (m.type === 'save' || m.type === 'missed_chance' || m.type === 'penalty') {
        ctx.fillStyle = '#060D18';
        ctx.beginPath();
        ctx.arc(x, y, 3.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = m.type === 'save' ? '#93C5FD' : '#E8C766';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = m.team === 'home' ? HOME_COLOR : AWAY_COLOR;
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5. Live Playhead Cursor + minute tag
    const playX = xForMinute(model.playheadMinute);
    ctx.save();
    ctx.strokeStyle = 'rgba(232, 199, 102, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playX, xgTop);
    ctx.lineTo(playX, momTop + momHeight);
    ctx.stroke();

    const tagText = `${model.playheadMinute}'`;
    ctx.font = '600 9px "JetBrains Mono", monospace';
    const tagW = Math.max(22, ctx.measureText(tagText).width + 8);
    const tagX = Math.min(w - padR - tagW, Math.max(padL, playX - tagW / 2));
    ctx.fillStyle = '#D4AF37';
    ctx.fillRect(tagX, 2, tagW, 13);
    ctx.fillStyle = '#060D18';
    ctx.textAlign = 'center';
    ctx.fillText(tagText, tagX + tagW / 2, 11.5);

    const activeSlot = model.series[Math.min(model.playheadMinute, model.series.length - 1)];
    if (activeSlot) {
      for (const [val, color] of [
        [activeSlot.homeCumulativeXg, HOME_COLOR],
        [activeSlot.awayCumulativeXg, AWAY_COLOR],
      ] as Array<[number, string]>) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(playX, yForXg(val), 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#060D18';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.restore();

    // 6. Hovered inspection crosshair & point highlight
    if (hoveredMinute !== null) {
      const hoverSlot = model.series.find((s) => s.minute === hoveredMinute);
      if (hoverSlot) {
        const hx = xForMinute(hoveredMinute);
        ctx.save();
        ctx.strokeStyle = 'rgba(242, 245, 250, 0.45)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, xgTop);
        ctx.lineTo(hx, momTop + momHeight);
        ctx.stroke();

        for (const [val, color] of [
          [hoverSlot.homeCumulativeXg, HOME_COLOR],
          [hoverSlot.awayCumulativeXg, AWAY_COLOR],
        ] as Array<[number, string]>) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(hx, yForXg(val), 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    ctx.restore();
  }, [canvasWidth, hoveredMinute, model, revealFullMatch, visibleMoments]);

  const maxAxisMin = Math.max(15, model.horizonMinute, 90);
  const plotW = Math.max(80, canvasWidth - padL - padR);

  const handlePointerMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left - padL;
    const clampedRatio = Math.max(0, Math.min(1, relX / Math.max(1, plotW)));
    const maxInteractiveMin = revealFullMatch ? model.horizonMinute : model.playheadMinute;
    const rawMin = Math.round(clampedRatio * maxAxisMin);
    setHoveredMinute(Math.max(0, Math.min(maxInteractiveMin, rawMin)));
  };

  const handleCanvasClick = () => {
    if (hoveredMinute !== null && onSelectMinute) {
      onSelectMinute(hoveredMinute);
    }
  };

  const hoveredSlot =
    hoveredMinute !== null ? model.series.find((s) => s.minute === hoveredMinute) ?? null : null;
  const tooltipLeftPct =
    hoveredSlot !== null ? ((padL + (hoveredSlot.minute / maxAxisMin) * plotW) / Math.max(300, canvasWidth)) * 100 : 0;
  const tooltipFlipLeft = tooltipLeftPct > 64;

  const momentumText =
    model.currentMomentumTeam === 'home'
      ? `${homeShortCode} Surge (+${model.currentMomentum})`
      : model.currentMomentumTeam === 'away'
        ? `${awayShortCode} Surge (${model.currentMomentum})`
        : 'Contested Balance';

  const momentumBadgeClass =
    model.currentMomentumTeam === 'home'
      ? 'bg-[#2a220c] border-[#D4AF37]/60 text-[#E8C766]'
      : model.currentMomentumTeam === 'away'
        ? 'bg-[#0f2444] border-[#4E8DF5]/60 text-[#93C5FD]'
        : 'bg-[#0F1C30] border-[#1E3250] text-[#9BAAC2]';

  return (
    <section
      data-testid="gtex-xg-timeline-panel"
      aria-label="Expected Goals Timeline and Momentum Shift Chart"
      className="gx-panel p-4 space-y-3"
    >
      {/* Top Analytical Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-md bg-[#12233D] border border-[#2E4A73] flex items-center justify-center text-[#E8C766]">
              <GtexIcon name="chart-line-up" size={16} />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-[#F2F5FA] leading-tight">
                Expected Goals (xG) Timeline &amp; Momentum Shifts
              </h2>
              <p className="text-[11px] text-[#9BAAC2]">
                Cumulative step chance curve ({homeClubName} vs {awayClubName}) · Minute-by-minute
                territorial pressure
              </p>
            </div>
          </div>

          <span
            data-testid="gtex-xg-momentum-badge"
            className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold font-mono-tabular ${momentumBadgeClass}`}
          >
            {momentumText}
          </span>
          <span className="px-2 py-1 rounded-md bg-[#0A1526] border border-[#1E3250] text-[11px] font-mono-tabular text-[#CBD5E1]">
            Swings: {model.shiftCount}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Team Legend & Active/Full xG Values */}
          {(() => {
            const lastSlot = model.series[model.series.length - 1];
            const displayHomeXg = revealFullMatch
              ? (lastSlot?.homeCumulativeXg ?? model.activeHomeXg)
              : model.activeHomeXg;
            const displayAwayXg = revealFullMatch
              ? (lastSlot?.awayCumulativeXg ?? model.activeAwayXg)
              : model.activeAwayXg;
            return (
              <div className="flex items-center gap-3 px-2.5 py-1 rounded-md bg-[#07101E] border border-[#1E3250] text-xs font-mono-tabular">
                <span className="flex items-center gap-1.5 text-[#E8C766] font-semibold">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#E8C766]" />
                  {homeShortCode} {displayHomeXg.toFixed(2)}
                </span>
                <span className="text-[#2E4A73]">|</span>
                <span className="flex items-center gap-1.5 text-[#93C5FD] font-semibold">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#4E8DF5]" />
                  {awayShortCode} {displayAwayXg.toFixed(2)}
                </span>
              </div>
            );
          })()}

          {/* Key Event Filter Toggle */}
          <div className="flex items-center rounded-md border border-[#1E3250] bg-[#07101E] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setMarkerFilter('decisive')}
              className={`px-2 py-1 rounded cursor-pointer font-semibold transition-colors ${
                markerFilter === 'decisive'
                  ? 'bg-[#1a3052] text-[#E8C766]'
                  : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              Decisive Events
            </button>
            <button
              type="button"
              onClick={() => setMarkerFilter('all_shots')}
              className={`px-2 py-1 rounded cursor-pointer font-semibold transition-colors ${
                markerFilter === 'all_shots'
                  ? 'bg-[#1a3052] text-[#E8C766]'
                  : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              All Shots
            </button>
          </div>

          {isHighlightsMode && (
            <button
              type="button"
              onClick={() => setRevealFullMatch((v) => !v)}
              className={`px-2.5 py-1.5 rounded-md border text-[11px] font-semibold cursor-pointer transition-colors ${
                revealFullMatch
                  ? 'bg-[#1a3052] border-[#D4AF37]/60 text-[#E8C766]'
                  : 'bg-[#07101E] border-[#1E3250] text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              {revealFullMatch ? "Full 90' Curve" : `Up to ${model.playheadMinute}'`}
            </button>
          )}
        </div>
      </div>

      {/* Canvas Container + Interactive Crosshair HUD Tooltip */}
      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          data-testid="gtex-xg-timeline-canvas"
          aria-label={`Expected Goals timeline and momentum chart for ${homeClubName} versus ${awayClubName}`}
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoveredMinute(null)}
          onClick={handleCanvasClick}
          style={{ height: `${chartHeight}px` }}
          className={`w-full block rounded-lg border border-[#1E3250] ${
            onSelectMinute ? 'cursor-crosshair' : 'cursor-default'
          }`}
        />

        {hoveredSlot && (
          <div
            data-testid="gtex-xg-timeline-tooltip"
            style={{
              left: tooltipFlipLeft ? undefined : `calc(${Math.min(72, tooltipLeftPct)}% + 10px)`,
              right: tooltipFlipLeft ? `calc(${Math.max(4, 100 - tooltipLeftPct)}% + 10px)` : undefined,
            }}
            className="pointer-events-none absolute top-3 z-20 w-60 rounded-lg border border-[#2E4A73] bg-[#08111E]/95 p-2.5 text-[11px] shadow-xl space-y-1.5"
          >
            <div className="flex items-center justify-between border-b border-[#1E3250] pb-1 font-mono-tabular">
              <span className="font-bold text-[#E8C766]">
                Minute {hoveredSlot.minute}&apos;
              </span>
              <span className="text-[#CBD5E1]">
                Score {hoveredSlot.homeGoals}–{hoveredSlot.awayGoals}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1 font-mono-tabular">
              <div className="text-[#E8C766]">
                {homeShortCode} xG: {hoveredSlot.homeCumulativeXg.toFixed(2)}
              </div>
              <div className="text-right text-[#93C5FD]">
                {awayShortCode} xG: {hoveredSlot.awayCumulativeXg.toFixed(2)}
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] text-[#9BAAC2] font-mono-tabular">
              <span>Momentum:</span>
              <span
                className={
                  hoveredSlot.smoothedMomentum >= 10
                    ? 'text-[#E8C766]'
                    : hoveredSlot.smoothedMomentum <= -10
                      ? 'text-[#93C5FD]'
                      : 'text-[#CBD5E1]'
                }
              >
                {hoveredSlot.smoothedMomentum > 0
                  ? `${homeShortCode} +${hoveredSlot.smoothedMomentum}`
                  : hoveredSlot.smoothedMomentum < 0
                    ? `${awayShortCode} ${hoveredSlot.smoothedMomentum}`
                    : 'Even (0)'}
              </span>
            </div>

            {hoveredSlot.moments.length > 0 && (
              <div className="border-t border-[#1E3250] pt-1 space-y-0.5">
                {hoveredSlot.moments.slice(0, 3).map((evt) => (
                  <div key={evt.id} className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="truncate text-[#F2F5FA]">
                      <span
                        className={
                          evt.type === 'goal'
                            ? 'text-[#22C58B] font-bold'
                            : evt.type === 'offside_goal' || evt.type === 'red_card'
                              ? 'text-[#F87171] font-bold'
                              : 'text-[#E8C766] font-semibold'
                        }
                      >
                        {formatMomentBadge(evt)}
                      </span>{' '}
                      · {evt.playerName || (evt.team === 'home' ? homeShortCode : awayShortCode)}
                    </span>
                    {evt.xg > 0 && (
                      <span className="font-mono-tabular text-[#9BAAC2] shrink-0">
                        {evt.xg.toFixed(2)} xG
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Summary Strip (Peak Surges + Marker Key) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9BAAC2]">
        <div className="flex flex-wrap items-center gap-3 font-mono-tabular">
          <span>
            Peak {homeShortCode} Surge:{' '}
            <strong className="text-[#E8C766]">
              {model.peakHomeSurge.value > 0
                ? `+${model.peakHomeSurge.value} @ ${model.peakHomeSurge.minute}'`
                : '—'}
            </strong>
          </span>
          <span className="text-[#2E4A73]">·</span>
          <span>
            Peak {awayShortCode} Surge:{' '}
            <strong className="text-[#93C5FD]">
              {model.peakAwaySurge.value < 0
                ? `${model.peakAwaySurge.value} @ ${model.peakAwaySurge.minute}'`
                : '—'}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[10px]">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#22C58B] inline-block" /> Goal
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rotate-45 bg-[#F0523A] inline-block" /> Offside / Red Card
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-[#E8C766] inline-block" /> Big Chance / Save
          </span>
          {onSelectMinute && (
            <span className="text-[#6B7E9B] hidden sm:inline">
              · Click any minute to jump highlights
            </span>
          )}
        </div>
      </div>
    </section>
  );
};
