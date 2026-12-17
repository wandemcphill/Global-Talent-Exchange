import React, { useEffect, useRef } from 'react';
import { MatchSnapshot } from '../../engine/match/matchTypes';
import { PITCH_LENGTH, PITCH_WIDTH } from '../../engine/match/footballMatchEngine';

interface Pitch2DCanvasProps {
  snapshot: MatchSnapshot;
}

/**
 * Phase 2 — Zero-SVG HiDPI HTML5 <canvas> 2D Tactical Pitch Renderer.
 * Consumes the exact same authoritative MatchSnapshot as MatchPitch3DScene (100% 2D/3D parity).
 * Displays mowed turf stripes, FIFA lines, defensive line markers, all 22 players with
 * individual stamina rings, shirt numbers, facing arrows, referee, and 3D ball altitude shadow.
 */
export const Pitch2DCanvas: React.FC<Pitch2DCanvasProps> = ({ snapshot }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(Math.floor(rect.width), 320);
    const h = Math.max(Math.floor(rect.height), 220);

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Outer stadium dark navy frame
    ctx.fillStyle = '#07111e';
    ctx.fillRect(0, 0, w, h);

    const pad = 22;
    const pitchW = w - pad * 2;
    const pitchH = h - pad * 2;
    const toX = (mx: number) => pad + (mx / PITCH_LENGTH) * pitchW;
    const toY = (mz: number) => pad + (mz / PITCH_WIDTH) * pitchH;

    // Mowed turf stripes
    const stripes = 14;
    const sw = pitchW / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#1b5e2f' : '#175229';
      ctx.fillRect(pad + i * sw, pad, sw + 0.5, pitchH);
    }

    // Crisp pitch markings
    ctx.strokeStyle = 'rgba(242, 245, 250, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(pad, pad, pitchW, pitchH);

    // Halfway line & center circle
    ctx.beginPath();
    ctx.moveTo(toX(52.5), pad);
    ctx.lineTo(toX(52.5), pad + pitchH);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(toX(52.5), toY(34), (9.15 / PITCH_LENGTH) * pitchW, 0, Math.PI * 2);
    ctx.stroke();

    // Penalty boxes & goals
    const penW = (16.5 / PITCH_LENGTH) * pitchW;
    const penH = (40.32 / PITCH_WIDTH) * pitchH;
    ctx.strokeRect(pad, toY(34) - penH / 2, penW, penH);
    ctx.strokeRect(pad + pitchW - penW, toY(34) - penH / 2, penW, penH);

    const goalH = (7.32 / PITCH_WIDTH) * pitchH;
    ctx.strokeStyle = '#E8C766';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(pad - 6, toY(34) - goalH / 2, 6, goalH);
    ctx.strokeRect(pad + pitchW, toY(34) - goalH / 2, 6, goalH);

    // Subtle tactical defensive-line indicators
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
    const homeDefX = toX(snapshot.stats.home.avgDefensiveLineX);
    ctx.beginPath();
    ctx.moveTo(homeDefX, pad);
    ctx.lineTo(homeDefX, pad + pitchH);
    ctx.stroke();

    const awayDefX = toX(PITCH_LENGTH - snapshot.stats.away.avgDefensiveLineX);
    ctx.strokeStyle = 'rgba(78, 141, 245, 0.45)';
    ctx.beginPath();
    ctx.moveTo(awayDefX, pad);
    ctx.lineTo(awayDefX, pad + pitchH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw Referee
    const rx = toX(snapshot.referee.x);
    const ry = toY(snapshot.referee.z);
    ctx.fillStyle = '#0b1018';
    ctx.strokeStyle = '#E8C766';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(rx, ry, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Draw all 22 Players with individual stamina arcs, facing vectors & shirt numbers
    for (const p of snapshot.players) {
      const px = toX(p.x);
      const py = toY(p.z);
      const setup = p.team === 'home' ? snapshot.home : snapshot.away;
      const fill = p.role === 'GK' ? setup.kit.gkPrimary : setup.kit.primary;
      const border = p.hasBall ? '#E8C766' : setup.kit.accent;

      // Facing direction tick
      ctx.strokeStyle = 'rgba(242,245,250,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(p.facingRad) * 14, py + Math.sin(p.facingRad) * 14);
      ctx.stroke();

      // Individual stamina arc around player
      const stamFrac = Math.max(0.05, p.staminaPct / 100);
      ctx.strokeStyle = p.staminaPct > 65 ? '#22C58B' : p.staminaPct > 38 ? '#EFA83B' : '#F0523A';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(px, py, 12.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * stamFrac);
      ctx.stroke();

      // Player body circle
      ctx.fillStyle = fill;
      ctx.strokeStyle = border;
      ctx.lineWidth = p.hasBall ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Shirt number
      ctx.fillStyle = '#F2F5FA';
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(p.shirtNumber), px, py + 0.5);
    }

    // Draw Ball with loft elevation scale
    const bx = toX(snapshot.ball.x);
    const by = toY(snapshot.ball.z);
    const loftScale = 1 + Math.min(snapshot.ball.y * 0.18, 0.75);

    ctx.fillStyle = 'rgba(2, 6, 13, 0.5)';
    ctx.beginPath();
    ctx.ellipse(bx + 2, by + 3, 5, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#08111E';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(bx, by - snapshot.ball.y * 2.2, 4.6 * loftScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }, [snapshot]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="gtex-pitch-2d-canvas"
      className="w-full h-full block rounded-lg"
    />
  );
};
