import React, { useEffect, useRef } from 'react';
import { MatchSnapshot } from '../../engine/match/matchTypes';
import { PITCH_LENGTH, PITCH_WIDTH } from '../../engine/match/footballMatchEngine';

interface PitchRadarOverlayProps {
  snapshot: MatchSnapshot;
}

/**
 * Compact translucent Canvas2D tactical radar minimap anchored at bottom-center of the 3D broadcast view,
 * matching the GTEX Premier League broadcast layout. Zero SVG, zero backdrop-filter.
 */
export const PitchRadarOverlay: React.FC<PitchRadarOverlayProps> = ({ snapshot }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const pad = 8;
    const fw = w - pad * 2;
    const fh = h - pad * 2;

    ctx.clearRect(0, 0, w, h);

    // Translucent dark pitch slate backing
    ctx.fillStyle = 'rgba(8, 17, 30, 0.72)';
    ctx.fillRect(0, 0, w, h);

    // Crisp hairline FIFA pitch lines
    ctx.strokeStyle = 'rgba(242, 245, 250, 0.42)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad, pad, fw, fh);

    // Halfway line & center circle
    ctx.beginPath();
    ctx.moveTo(pad + fw / 2, pad);
    ctx.lineTo(pad + fw / 2, pad + fh);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pad + fw / 2, pad + fh / 2, (9.15 / PITCH_LENGTH) * fw, 0, Math.PI * 2);
    ctx.stroke();

    // Penalty boxes
    const penW = (16.5 / PITCH_LENGTH) * fw;
    const penH = (40.32 / PITCH_WIDTH) * fh;
    const sixW = (5.5 / PITCH_LENGTH) * fw;
    const sixH = (18.32 / PITCH_WIDTH) * fh;
    ctx.strokeRect(pad, pad + (fh - penH) / 2, penW, penH);
    ctx.strokeRect(pad, pad + (fh - sixH) / 2, sixW, sixH);
    ctx.strokeRect(pad + fw - penW, pad + (fh - penH) / 2, penW, penH);
    ctx.strokeRect(pad + fw - sixW, pad + (fh - sixH) / 2, sixW, sixH);

    // 22 players
    for (const p of snapshot.players) {
      const px = pad + (p.x / PITCH_LENGTH) * fw;
      const py = pad + (p.z / PITCH_WIDTH) * fh;
      const kit = p.team === 'home' ? snapshot.home.kit : snapshot.away.kit;
      ctx.fillStyle = p.role === 'GK' ? kit.gkPrimary : kit.primary;
      ctx.beginPath();
      ctx.arc(px, py, p.hasBall ? 4.1 : 3.0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = p.hasBall ? '#E8C766' : 'rgba(5, 11, 20, 0.85)';
      ctx.lineWidth = p.hasBall ? 1.5 : 0.8;
      ctx.stroke();
    }

    // Match ball
    const bx = pad + (snapshot.ball.x / PITCH_LENGTH) * fw;
    const by = pad + (snapshot.ball.z / PITCH_WIDTH) * fh;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(bx, by, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }, [snapshot]);

  return (
    <div
      data-testid="gtex-pitch-radar"
      className="hidden md:block rounded-md overflow-hidden border border-[#F2F5FA]/25 shadow-lg pointer-events-none"
    >
      <canvas ref={canvasRef} width={204} height={116} className="block w-[204px] h-[116px]" />
    </div>
  );
};
