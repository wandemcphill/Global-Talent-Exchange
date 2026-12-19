import React, { useEffect, useMemo, useRef, useState } from "react";
import type { PitchShotMarker } from "@/match2d/matchStateAdapter";
import {
  buildMatchCenterXgTimeline,
  type XgTimelineMinuteSlot,
  type XgTimelineMoment,
} from "./xgTimelineModel";

export interface MatchXgTimelineChartProps {
  homeLabel: string;
  awayLabel: string;
  shots: ReadonlyArray<PitchShotMarker>;
  events?: ReadonlyArray<Record<string, any>> | null;
  narrativeMomentum?: ReadonlyArray<number> | null;
  frameMomentum?: ReadonlyArray<{ t: number; value: number }> | null;
  currentMinute: number;
  durationSeconds?: number;
  isComplete?: boolean;
  authoritativeXg?: { home?: number | null; away?: number | null } | null;
  onSeekSeconds?: (seconds: number) => void;
}

const HOME_COLOR = "#E8C766";
const AWAY_COLOR = "#4E8DF5";
const GOAL_COLOR = "#22C58B";
const DANGER_COLOR = "#F0523A";

function badgeLabel(m: XgTimelineMoment): string {
  switch (m.type) {
    case "goal":
      return "GOAL";
    case "disallowed":
      return "OFFSIDE";
    case "red_card":
      return "RED CARD";
    case "penalty":
      return "PENALTY";
    case "saved":
      return "SAVE";
    case "woodwork":
      return "POST";
    default:
      return "SHOT";
  }
}

/**
 * Interactive Zero-SVG HTML5 Canvas Expected Goals (xG) Step Timeline & Diverging Momentum Chart
 * ported from GTEX Stage A into the canonical MatchCenter production shell.
 */
export const MatchXgTimelineChart: React.FC<MatchXgTimelineChartProps> = ({
  homeLabel,
  awayLabel,
  shots,
  events,
  narrativeMomentum,
  frameMomentum,
  currentMinute,
  durationSeconds,
  isComplete = false,
  authoritativeXg,
  onSeekSeconds,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [markerFilter, setMarkerFilter] = useState<"decisive" | "all">("decisive");
  const [hoveredMinute, setHoveredMinute] = useState<number | null>(null);
  const [canvasWidth, setCanvasWidth] = useState<number>(820);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const sync = () => {
      const next = Math.max(280, Math.round(el.clientWidth || 820));
      setCanvasWidth((prev) => (Math.abs(prev - next) > 1 ? next : prev));
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const model = useMemo(
    () =>
      buildMatchCenterXgTimeline({
        shots,
        events,
        narrativeMomentum,
        frameMomentum,
        currentMinute,
        durationSeconds,
        isComplete,
        revealFullMatch: isComplete,
        authoritativeXg,
      }),
    [shots, events, narrativeMomentum, frameMomentum, currentMinute, durationSeconds, isComplete, authoritativeXg],
  );

  const visibleMoments = useMemo(() => {
    if (markerFilter === "all") return model.moments;
    return model.moments.filter(
      (m) =>
        m.type === "goal" ||
        m.type === "disallowed" ||
        m.type === "red_card" ||
        m.type === "penalty" ||
        m.type === "woodwork" ||
        (m.type === "saved" && m.xg >= 0.16),
    );
  }, [model.moments, markerFilter]);

  const padL = 40;
  const padR = 14;
  const padT = 18;
  const chartHeight = 218;
  const padB = 22;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "")) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(280, canvasWidth);
    const h = chartHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = "#060D18";
    ctx.fillRect(0, 0, w, h);

    const plotW = Math.max(80, w - padL - padR);
    const innerH = h - padT - padB;
    const xgTop = padT;
    const xgHeight = Math.round(innerH * 0.56);
    const xgBottom = xgTop + xgHeight;
    const bandGap = 20;
    const momTop = xgBottom + bandGap;
    const momHeight = Math.max(40, h - padB - momTop);
    const momMidY = momTop + momHeight / 2;
    const maxAxisMin = Math.max(90, model.horizonMinute);

    const xForMinute = (m: number) => padL + (m / maxAxisMin) * plotW;
    const yForXg = (xg: number) => xgBottom - (Math.min(xg, model.yMaxXg) / model.yMaxXg) * xgHeight;

    ctx.strokeStyle = "rgba(46, 74, 115, 0.35)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#7E90AC";
    ctx.font = '500 10px monospace';
    ctx.textAlign = "right";
    for (const tick of model.yTicks) {
      const y = yForXg(tick);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.fillText(tick.toFixed(1), padL - 6, y + 3);
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#9BAAC2";
    ctx.font = '600 9px sans-serif';
    ctx.fillText("CUMULATIVE xG", padL + 4, xgTop + 10);
    ctx.fillText("MOMENTUM SHIFT", padL + 4, xgBottom + 13);

    for (const tickMin of [0, 15, 30, 45, 60, 75, 90]) {
      const x = xForMinute(tickMin);
      ctx.save();
      if (tickMin === 45) {
        ctx.strokeStyle = "rgba(212, 175, 55, 0.38)";
        ctx.setLineDash([4, 3]);
      } else {
        ctx.strokeStyle = "rgba(30, 50, 80, 0.45)";
      }
      ctx.beginPath();
      ctx.moveTo(x, xgTop);
      ctx.lineTo(x, momTop + momHeight);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = tickMin === 45 ? "#E8C766" : "#6B7E9B";
      ctx.font = '500 10px monospace';
      ctx.textAlign = tickMin === 0 ? "left" : tickMin === 90 ? "right" : "center";
      ctx.fillText(tickMin === 45 ? "HT" : `${tickMin}'`, x, h - 6);
    }

    const drawStepCurve = (
      selector: (s: XgTimelineMinuteSlot) => number,
      strokeColor: string,
      fillRgba: string,
    ) => {
      const pts = model.series;
      if (pts.length === 0) return;

      const grad = ctx.createLinearGradient(0, xgTop, 0, xgBottom);
      grad.addColorStop(0, fillRgba);
      grad.addColorStop(1, "rgba(6, 13, 24, 0.02)");

      ctx.beginPath();
      const firstX = xForMinute(pts[0].minute);
      ctx.moveTo(firstX, xgBottom);
      ctx.lineTo(firstX, yForXg(selector(pts[0])));
      for (let i = 1; i < pts.length; i++) {
        const px = xForMinute(pts[i].minute);
        ctx.lineTo(px, yForXg(selector(pts[i - 1])));
        ctx.lineTo(px, yForXg(selector(pts[i])));
      }
      ctx.lineTo(xForMinute(pts[pts.length - 1].minute), xgBottom);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(firstX, yForXg(selector(pts[0])));
      for (let i = 1; i < pts.length; i++) {
        const px = xForMinute(pts[i].minute);
        ctx.lineTo(px, yForXg(selector(pts[i - 1])));
        ctx.lineTo(px, yForXg(selector(pts[i])));
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.1;
      ctx.stroke();
    };

    drawStepCurve((s) => s.awayCumulativeXg, AWAY_COLOR, "rgba(78, 141, 245, 0.18)");
    drawStepCurve((s) => s.homeCumulativeXg, HOME_COLOR, "rgba(232, 199, 102, 0.22)");

    // Diverging momentum bars
    ctx.strokeStyle = "rgba(155, 170, 194, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, momMidY);
    ctx.lineTo(w - padR, momMidY);
    ctx.stroke();

    const barW = Math.max(2, plotW / maxAxisMin - 1.2);
    const halfH = momHeight / 2 - 3;
    for (const slot of model.series) {
      if (slot.minute === 0 || Math.abs(slot.momentumShift) < 2) continue;
      const x = xForMinute(slot.minute) - barW / 2;
      const barH = Math.max(2, (Math.abs(slot.momentumShift) / 100) * halfH);
      ctx.fillStyle = slot.momentumShift >= 0 ? HOME_COLOR : AWAY_COLOR;
      ctx.globalAlpha = slot.isFuture ? 0.55 : 0.88;
      if (slot.momentumShift >= 0) {
        ctx.fillRect(x, momMidY - barH, barW, barH);
      } else {
        ctx.fillRect(x, momMidY, barW, barH);
      }
    }
    ctx.globalAlpha = 1;

    for (const swingMin of model.momentumShiftMinutes) {
      ctx.fillStyle = "#F2F5FA";
      ctx.beginPath();
      ctx.arc(xForMinute(swingMin), momMidY, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const m of visibleMoments) {
      const x = xForMinute(m.minute);
      const y = yForXg(m.side === "home" ? m.homeCumulativeXg : m.awayCumulativeXg);
      if (m.type === "goal") {
        ctx.fillStyle = m.side === "home" ? GOAL_COLOR : "#38BDF8";
        ctx.beginPath();
        ctx.arc(x, y, 4.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#060D18";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (m.type === "disallowed" || m.type === "red_card") {
        ctx.fillStyle = DANGER_COLOR;
        ctx.beginPath();
        ctx.moveTo(x, y - 4.5);
        ctx.lineTo(x + 4, y);
        ctx.lineTo(x, y + 4.5);
        ctx.lineTo(x - 4, y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = "#060D18";
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = m.type === "saved" ? "#93C5FD" : "#E8C766";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // Playhead cursor
    const playX = xForMinute(model.playheadMinute);
    ctx.strokeStyle = "rgba(232, 199, 102, 0.85)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(playX, xgTop);
    ctx.lineTo(playX, momTop + momHeight);
    ctx.stroke();

    if (hoveredMinute !== null) {
      const hx = xForMinute(hoveredMinute);
      ctx.save();
      ctx.strokeStyle = "rgba(242, 245, 250, 0.45)";
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, xgTop);
      ctx.lineTo(hx, momTop + momHeight);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [canvasWidth, hoveredMinute, model, visibleMoments]);

  const maxAxisMin = Math.max(90, model.horizonMinute);
  const plotW = Math.max(80, canvasWidth - padL - padR);
  const hoveredSlot =
    hoveredMinute !== null ? model.series.find((s) => s.minute === hoveredMinute) || null : null;
  const tooltipLeftPct =
    hoveredSlot !== null ? ((padL + (hoveredSlot.minute / maxAxisMin) * plotW) / Math.max(280, canvasWidth)) * 100 : 0;
  const flipLeft = tooltipLeftPct > 64;

  const lastSlot = model.series[model.series.length - 1];
  const displayHomeXg = isComplete ? (lastSlot?.homeCumulativeXg ?? model.activeHomeXg) : model.activeHomeXg;
  const displayAwayXg = isComplete ? (lastSlot?.awayCumulativeXg ?? model.activeAwayXg) : model.activeAwayXg;

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / Math.max(1, plotW)));
    const raw = Math.round(ratio * maxAxisMin);
    setHoveredMinute(Math.max(0, Math.min(model.horizonMinute, raw)));
  };

  const handleClick = () => {
    if (hoveredMinute !== null && onSeekSeconds) {
      const total = Math.max(60, durationSeconds || 5400);
      onSeekSeconds((hoveredMinute / 90) * total);
    }
  };

  return (
    <section
      data-testid="match-xg-timeline-panel"
      aria-label="Expected Goals Timeline and Momentum Chart"
      className="mt-3 rounded-lg border border-white/10 bg-slate-950/85 p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-black uppercase tracking-wider text-white">
            xG Timeline &amp; Momentum Shifts
          </h3>
          <span
            data-testid="match-xg-momentum-pill"
            className="rounded border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-200 gx-mono"
          >
            {model.currentMomentumTeam === "home"
              ? `${homeLabel} +${model.currentMomentum}`
              : model.currentMomentumTeam === "away"
                ? `${awayLabel} ${model.currentMomentum}`
                : "Even Balance"}
          </span>
          <span className="rounded border border-white/10 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-slate-300 gx-mono">
            Swings: {model.shiftCount}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded border border-white/10 bg-slate-900/90 px-2 py-0.5 text-[11px] font-bold gx-mono">
            <span className="text-amber-300">
              {homeLabel} {displayHomeXg.toFixed(2)}
            </span>
            <span className="text-slate-600">|</span>
            <span className="text-sky-300">
              {awayLabel} {displayAwayXg.toFixed(2)}
            </span>
          </div>

          <div className="flex items-center rounded border border-white/10 bg-slate-900 p-0.5 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setMarkerFilter("decisive")}
              className={`rounded px-2 py-0.5 ${
                markerFilter === "decisive" ? "bg-slate-700 text-amber-200" : "text-slate-400 hover:text-white"
              }`}
            >
              Decisive
            </button>
            <button
              type="button"
              onClick={() => setMarkerFilter("all")}
              className={`rounded px-2 py-0.5 ${
                markerFilter === "all" ? "bg-slate-700 text-amber-200" : "text-slate-400 hover:text-white"
              }`}
            >
              All Shots
            </button>
          </div>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          data-testid="match-xg-timeline-canvas"
          aria-label={`Expected goals and momentum timeline for ${homeLabel} versus ${awayLabel}`}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoveredMinute(null)}
          onClick={handleClick}
          style={{ height: `${chartHeight}px` }}
          className={`block w-full rounded-md border border-slate-800 ${onSeekSeconds ? "cursor-crosshair" : "cursor-default"}`}
        />

        {hoveredSlot && (
          <div
            data-testid="match-xg-timeline-tooltip"
            style={{
              left: flipLeft ? undefined : `calc(${Math.min(72, tooltipLeftPct)}% + 8px)`,
              right: flipLeft ? `calc(${Math.max(4, 100 - tooltipLeftPct)}% + 8px)` : undefined,
            }}
            className="pointer-events-none absolute top-2 z-20 w-56 rounded-md border border-slate-700 bg-slate-950/95 p-2 text-[11px] shadow-xl space-y-1"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-1 font-bold gx-mono">
              <span className="text-amber-300">Minute {hoveredSlot.minute}&apos;</span>
              <span className="text-slate-300">
                {hoveredSlot.homeGoals}–{hoveredSlot.awayGoals}
              </span>
            </div>
            <div className="flex items-center justify-between gx-mono text-[10px]">
              <span className="text-amber-200">
                {homeLabel}: {hoveredSlot.homeCumulativeXg.toFixed(2)} xG
              </span>
              <span className="text-sky-300">
                {awayLabel}: {hoveredSlot.awayCumulativeXg.toFixed(2)} xG
              </span>
            </div>
            <div className="text-[10px] text-slate-400 gx-mono">
              Momentum:{" "}
              <span className="text-slate-200">
                {hoveredSlot.momentumShift > 0
                  ? `${homeLabel} +${hoveredSlot.momentumShift}`
                  : hoveredSlot.momentumShift < 0
                    ? `${awayLabel} ${hoveredSlot.momentumShift}`
                    : "Even (0)"}
              </span>
            </div>
            {hoveredSlot.moments.length > 0 && (
              <div className="border-t border-slate-800 pt-1 space-y-0.5">
                {hoveredSlot.moments.slice(0, 3).map((evt) => (
                  <div key={evt.id} className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="truncate text-white">
                      <span className="font-bold text-emerald-400">{badgeLabel(evt)}</span>
                      {evt.playerName ? ` · ${evt.playerName}` : ""}
                    </span>
                    {evt.xg > 0 && <span className="gx-mono text-slate-400">{evt.xg.toFixed(2)}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
