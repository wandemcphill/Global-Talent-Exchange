import React, { useEffect, useRef } from 'react';

interface PriceHistoryCanvasChartProps {
  points: number[];
  accentColor?: string;
  label: string;
}

/**
 * Phase 1 Gate 1.2 — Zero-SVG Canvas2D Price History Chart replacing recharts.
 */
export const PriceHistoryCanvasChart: React.FC<PriceHistoryCanvasChartProps> = ({
  points,
  accentColor = '#22C58B',
  label,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || points.length < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(canvas.clientWidth || 320, 200);
    const height = Math.max(canvas.clientHeight || 120, 96);
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#060d18';
    ctx.fillRect(0, 0, width, height);

    const padL = 44;
    const padR = 14;
    const padT = 16;
    const padB = 22;
    const chartW = width - padL - padR;
    const chartH = height - padT - padB;

    const minV = Math.min(...points) * 0.98;
    const maxV = Math.max(...points) * 1.02;
    const span = Math.max(maxV - minV, 1);

    // Subtle horizontal gridlines
    ctx.strokeStyle = 'rgba(46, 74, 115, 0.4)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#6B7E9B';
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 2; i++) {
      const y = padT + (chartH / 2) * i;
      const val = maxV - (span / 2) * i;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillText(Math.round(val).toLocaleString(), padL - 6, y + 3);
    }

    const coords = points.map((v, idx) => ({
      x: padL + (idx / (points.length - 1)) * chartW,
      y: padT + chartH - ((v - minV) / span) * chartH,
    }));

    // Gradient area fill
    const grad = ctx.createLinearGradient(0, padT, 0, padT + chartH);
    grad.addColorStop(0, accentColor === '#22C58B' ? 'rgba(34, 197, 139, 0.28)' : 'rgba(212, 175, 55, 0.28)');
    grad.addColorStop(1, 'rgba(8, 17, 30, 0.02)');
    ctx.beginPath();
    ctx.moveTo(coords[0].x, padT + chartH);
    for (const c of coords) ctx.lineTo(c.x, c.y);
    ctx.lineTo(coords[coords.length - 1].x, padT + chartH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Price curve stroke
    ctx.beginPath();
    ctx.moveTo(coords[0].x, coords[0].y);
    for (let i = 1; i < coords.length; i++) {
      ctx.lineTo(coords[i].x, coords[i].y);
    }
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Latest point dot
    const last = coords[coords.length - 1];
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(last.x, last.y, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }, [points, accentColor]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={`${label} 7-day price chart`}
      className="w-full h-28 block rounded-md border border-[#1E3250]"
    />
  );
};
