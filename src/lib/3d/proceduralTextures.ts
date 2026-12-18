import * as THREE from 'three';

/**
 * Generates high-resolution FIFA-proportioned mowed grass pitch texture with crisp lines,
 * penalty boxes, D-arcs, center circle, penalty spots, and corner arcs.
 * Zero external files / zero 404 risk.
 */
export function createPitchTurfTexture(maxAnisotropy = 8): THREE.CanvasTexture {
  const width = 2048;
  const height = Math.round((width * 76) / 115); // Exact 115m x 76m apron aspect ratio
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Exact FIFA 105m x 68m field mapped inside the 115m x 76m pitch plane (5m end apron, 4m sideline apron)
  const padX = width * (5 / 115);
  const padY = height * (4 / 76);
  const fieldW = width - padX * 2;
  const fieldH = height - padY * 2;
  const pxPerMeterX = fieldW / 105;
  const pxPerMeterY = fieldH / 68;

  // Deep manicured stadium perimeter apron turf
  ctx.fillStyle = '#153b13';
  ctx.fillRect(0, 0, width, height);

  // Subtle perimeter apron frame gradient
  const apronGrad = ctx.createRadialGradient(
    width / 2,
    height / 2,
    fieldH * 0.38,
    width / 2,
    height / 2,
    width * 0.62,
  );
  apronGrad.addColorStop(0, 'rgba(28, 76, 24, 0.22)');
  apronGrad.addColorStop(1, 'rgba(8, 22, 9, 0.42)');
  ctx.fillStyle = apronGrad;
  ctx.fillRect(0, 0, width, height);

  // Rich saturated Premier League ryegrass field base
  ctx.fillStyle = '#1f541a';
  ctx.fillRect(padX, padY, fieldW, fieldH);

  // Crisp alternating mowed stripes (18 bands across 105m playable pitch — classic Premier League cut)
  const stripeCount = 18;
  const stripeW = fieldW / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    const sx = padX + i * stripeW;
    ctx.fillStyle = i % 2 === 0 ? '#286a22' : '#1e5019';
    ctx.fillRect(sx, padY, stripeW + 0.5, fieldH);

    // Subtle roller edge micro-transition
    const edgeGrad = ctx.createLinearGradient(sx, 0, sx + stripeW, 0);
    edgeGrad.addColorStop(0, 'rgba(0, 0, 0, 0.06)');
    edgeGrad.addColorStop(0.06, 'rgba(0, 0, 0, 0)');
    edgeGrad.addColorStop(0.94, 'rgba(0, 0, 0, 0)');
    edgeGrad.addColorStop(1, 'rgba(220, 255, 195, 0.025)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(sx, padY, stripeW, fieldH);
  }

  // Subtle cross-cut mow sheen (gives authentic stadium checkerboard depth without washing out color)
  const crossRows = 12;
  const crossH = fieldH / crossRows;
  for (let r = 0; r < crossRows; r++) {
    if (r % 2 === 0) {
      ctx.fillStyle = 'rgba(200, 240, 175, 0.018)';
      ctx.fillRect(padX, padY + r * crossH, fieldW, crossH);
    } else {
      ctx.fillStyle = 'rgba(0, 18, 4, 0.035)';
      ctx.fillRect(padX, padY + r * crossH, fieldW, crossH);
    }
  }

  // High-frequency organic grass blade micro-grain (no chunky 2px dots)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 42000; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const light = rand() > 0.48;
    ctx.fillStyle = light ? 'rgba(182, 224, 130, 0.048)' : 'rgba(10, 32, 10, 0.065)';
    ctx.fillRect(x, y, 1.5, rand() > 0.5 ? 2 : 1);
  }

  // Realistic subtle wear zones in both 6-yard boxes, penalty spots, and center circle
  const drawWear = (cx: number, cy: number, rx: number, ry: number, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
    g.addColorStop(0, `rgba(116, 106, 62, ${alpha})`);
    g.addColorStop(0.55, `rgba(92, 100, 52, ${alpha * 0.45})`);
    g.addColorStop(1, 'rgba(60, 96, 42, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawWear(padX + 2.5 * pxPerMeterX, height / 2, 4.2 * pxPerMeterX, 4.8 * pxPerMeterY, 0.22);
  drawWear(padX + fieldW - 2.5 * pxPerMeterX, height / 2, 4.2 * pxPerMeterX, 4.8 * pxPerMeterY, 0.22);
  drawWear(padX + 11 * pxPerMeterX, height / 2, 2.2 * pxPerMeterX, 2.2 * pxPerMeterY, 0.14);
  drawWear(padX + fieldW - 11 * pxPerMeterX, height / 2, 2.2 * pxPerMeterX, 2.2 * pxPerMeterY, 0.14);
  drawWear(width / 2, height / 2, 5.5 * pxPerMeterX, 5.5 * pxPerMeterY, 0.08);

  // Subtle dark track border right along the pitch apron edge (around 1m outside touchlines)
  ctx.strokeStyle = 'rgba(20, 48, 20, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(padX - 6, padY - 6, fieldW + 12, fieldH + 12);

  // Crisp chalk pitch markings (FIFA 105m x 68m exact, subtle anti-aliased grass bleed)
  const drawMarkings = (strokeStyle: string, lineWidth: number) => {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;

    // Outer touchlines & goal lines
    ctx.strokeRect(padX, padY, fieldW, fieldH);

    // Halfway line
    ctx.beginPath();
    ctx.moveTo(width / 2, padY);
    ctx.lineTo(width / 2, padY + fieldH);
    ctx.stroke();

    // Center circle (9.15m radius)
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, 9.15 * pxPerMeterX, 0, Math.PI * 2);
    ctx.stroke();

    // Penalty areas (16.5m x 40.32m) & 6-yard boxes (5.5m x 18.32m)
    const penW = 16.5 * pxPerMeterX;
    const penH = 40.32 * pxPerMeterY;
    const sixW = 5.5 * pxPerMeterX;
    const sixH = 18.32 * pxPerMeterY;
    const penSpotOffset = 11 * pxPerMeterX;
    const dArcHalfAngle = Math.acos((16.5 - 11) / 9.15);

    // Left box + D-arc
    ctx.strokeRect(padX, height / 2 - penH / 2, penW, penH);
    ctx.strokeRect(padX, height / 2 - sixH / 2, sixW, sixH);
    ctx.beginPath();
    ctx.arc(padX + penSpotOffset, height / 2, 9.15 * pxPerMeterX, -dArcHalfAngle, dArcHalfAngle);
    ctx.stroke();

    // Right box + D-arc
    ctx.strokeRect(padX + fieldW - penW, height / 2 - penH / 2, penW, penH);
    ctx.strokeRect(padX + fieldW - sixW, height / 2 - sixH / 2, sixW, sixH);
    ctx.beginPath();
    ctx.arc(
      padX + fieldW - penSpotOffset,
      height / 2,
      9.15 * pxPerMeterX,
      Math.PI - dArcHalfAngle,
      Math.PI + dArcHalfAngle,
    );
    ctx.stroke();

    // Corner arcs (1.0m FIFA radius)
    const cornerR = 1.0 * pxPerMeterX;
    const corners: Array<[number, number, number, number]> = [
      [padX, padY, 0, Math.PI / 2],
      [padX + fieldW, padY, Math.PI / 2, Math.PI],
      [padX + fieldW, padY + fieldH, Math.PI, Math.PI * 1.5],
      [padX, padY + fieldH, Math.PI * 1.5, Math.PI * 2],
    ];
    for (const [cx, cy, a0, a1] of corners) {
      ctx.beginPath();
      ctx.arc(cx, cy, cornerR, a0, a1);
      ctx.stroke();
    }

    // Subtle 9.15m corner-kick guide hash marks outside touchlines/goal lines
    const hashLen = 0.8 * pxPerMeterX;
    const cornerDist = 9.15 * pxPerMeterX;
    for (const endX of [padX, padX + fieldW]) {
      ctx.beginPath();
      ctx.moveTo(endX + (endX === padX ? -hashLen : 0), padY + cornerDist);
      ctx.lineTo(endX + (endX === padX ? 0 : hashLen), padY + cornerDist);
      ctx.moveTo(endX + (endX === padX ? -hashLen : 0), padY + fieldH - cornerDist);
      ctx.lineTo(endX + (endX === padX ? 0 : hashLen), padY + fieldH - cornerDist);
      ctx.stroke();
    }
    for (const sideY of [padY, padY + fieldH]) {
      ctx.beginPath();
      ctx.moveTo(padX + cornerDist, sideY + (sideY === padY ? -hashLen : 0));
      ctx.lineTo(padX + cornerDist, sideY + (sideY === padY ? 0 : hashLen));
      ctx.moveTo(padX + fieldW - cornerDist, sideY + (sideY === padY ? -hashLen : 0));
      ctx.lineTo(padX + fieldW - cornerDist, sideY + (sideY === padY ? 0 : hashLen));
      ctx.stroke();
    }
  };

  // Soft grass edge shadow under paint + crisp FIFA chalk top coat
  drawMarkings('rgba(16, 42, 16, 0.25)', 6.2);
  drawMarkings('rgba(242, 246, 248, 0.94)', 3.6);

  // Subtle North-side Manager Technical Areas (aligned with Home & Away dugouts at X = ±16m)
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = 'rgba(232, 238, 244, 0.55)';
  ctx.lineWidth = 2.2;
  const techW = 9.2 * pxPerMeterX;
  const techH = 2.4 * pxPerMeterY;
  ctx.strokeRect(width / 2 - 16 * pxPerMeterX - techW / 2, padY - 2.9 * pxPerMeterY, techW, techH);
  ctx.strokeRect(width / 2 + 16 * pxPerMeterX - techW / 2, padY - 2.9 * pxPerMeterY, techW, techH);
  ctx.restore();

  // Center spot & penalty spots
  ctx.fillStyle = '#F2F6F8';
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(padX + 11 * pxPerMeterX, height / 2, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(padX + fieldW - 11 * pxPerMeterX, height / 2, 4.2, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Matching mowing-sheen roughness map for the 115m x 76m FIFA pitch.
 * Alternating blade directions reflect floodlights/sunlight softly differently,
 * giving true stadium broadcast turf depth instead of flat green plastic.
 */
export function createPitchTurfRoughnessTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const width = 1024;
  const height = Math.round((width * 76) / 115);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const padX = width * (5 / 115);
  const padY = height * (4 / 76);
  const fieldW = width - padX * 2;
  const fieldH = height - padY * 2;

  // High matte roughness on outer apron (0.94 -> gray ~240)
  ctx.fillStyle = 'rgb(240,240,240)';
  ctx.fillRect(0, 0, width, height);

  const stripeCount = 18;
  const stripeW = fieldW / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    // Alternate between ~0.72 (184) and ~0.94 (240) roughness across mowed stripes
    ctx.fillStyle = i % 2 === 0 ? 'rgb(184,184,184)' : 'rgb(240,240,240)';
    ctx.fillRect(padX + i * stripeW, padY, stripeW + 0.5, fieldH);
  }

  // Faint fine-grain variation so light breaks naturally over grass
  for (let i = 0; i < 6000; i++) {
    const x = (i * 4999) % width;
    const y = (i * 3571) % height;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(120,120,120,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates procedural jersey fabric texture supporting GTEX Kit Studio patterns
 * (solid, stripes, hoops, sash, halves) + crisp shirt number & sponsor bar.
 */
export function createKitJerseyTexture(options: {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  pattern: 'solid' | 'stripes' | 'hoops' | 'sash' | 'halves';
  number?: number;
  clubTag?: string;
}): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = options.primaryColor;
  ctx.fillRect(0, 0, 512, 512);

  ctx.fillStyle = options.secondaryColor;
  if (options.pattern === 'stripes') {
    for (let x = 0; x < 512; x += 64) {
      ctx.fillRect(x, 0, 32, 512);
    }
  } else if (options.pattern === 'hoops') {
    for (let y = 0; y < 512; y += 64) {
      ctx.fillRect(0, y, 512, 32);
    }
  } else if (options.pattern === 'halves') {
    ctx.fillRect(256, 0, 256, 512);
  } else if (options.pattern === 'sash') {
    ctx.beginPath();
    ctx.moveTo(0, 420);
    ctx.lineTo(420, 0);
    ctx.lineTo(512, 0);
    ctx.lineTo(512, 92);
    ctx.lineTo(92, 512);
    ctx.lineTo(0, 512);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle fabric weave
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < 512; y += 4) {
    ctx.fillRect(0, y, 512, 1);
  }

  // Collar trim
  ctx.fillStyle = options.accentColor;
  ctx.fillRect(0, 0, 512, 24);

  // Chest sponsor band & tag
  ctx.fillStyle = 'rgba(8, 17, 30, 0.45)';
  ctx.fillRect(96, 178, 320, 58);
  ctx.fillStyle = options.accentColor;
  ctx.font = '700 32px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(options.clubTag || 'GTEX', 256, 218);

  if (options.number !== undefined) {
    ctx.fillStyle = '#F2F5FA';
    ctx.font = '800 132px "Barlow Condensed", sans-serif';
    ctx.fillText(String(options.number), 256, 392);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates dark-navy architectural wood/marble procedural surface texture for GTEX Club HQ interiors.
 */
export function createArchitecturalSurfaceTexture(
  variant: 'marble-navy' | 'walnut-wood' | 'led-perimeter',
  labelText = 'GTEX · GLOBAL TALENT EXCHANGE · FREE-ENTRY FOOTBALL PYRAMID',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = variant === 'led-perimeter' ? 1024 : 512;
  canvas.height = variant === 'led-perimeter' ? 128 : 512;
  const ctx = canvas.getContext('2d')!;

  if (variant === 'marble-navy') {
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#0a1628');
    grad.addColorStop(0.5, '#12243f');
    grad.addColorStop(1, '#081222');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.14)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      ctx.moveTo(0, i * 42);
      ctx.bezierCurveTo(160, i * 42 + 24, 340, i * 42 - 20, 512, i * 42 + 12);
      ctx.stroke();
    }
  } else if (variant === 'walnut-wood') {
    ctx.fillStyle = '#2d1c13';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 6) {
      ctx.fillStyle = y % 12 === 0 ? 'rgba(72, 44, 28, 0.45)' : 'rgba(22, 12, 7, 0.35)';
      ctx.fillRect(0, y, 512, 3);
    }
  } else {
    ctx.fillStyle = '#07101d';
    ctx.fillRect(0, 0, 1024, 128);
    ctx.fillStyle = '#D4AF37';
    ctx.fillRect(0, 0, 1024, 8);
    ctx.fillRect(0, 120, 1024, 8);
    ctx.font = '700 44px "Barlow Condensed", sans-serif';
    ctx.fillStyle = '#E8C766';
    ctx.textAlign = 'center';
    ctx.fillText(labelText, 512, 78);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates animated 360° GTEX Premier League LED perimeter board texture alternating royal navy
 * GTEX panels and emerald broadcast messaging, plus a gold GOAL celebration variant.
 */
export function createGtexLedPerimeterTexture(goalMode = false): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  if (goalMode) {
    ctx.fillStyle = '#0a182d';
    ctx.fillRect(0, 0, 2048, 128);
    for (let i = 0; i < 4; i++) {
      const x = i * 512;
      ctx.fillStyle = i % 2 === 0 ? '#D4AF37' : '#0f284a';
      ctx.fillRect(x, 0, 512, 128);
      ctx.fillStyle = i % 2 === 0 ? '#08111E' : '#E8C766';
      ctx.font = '800 58px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(i % 2 === 0 ? 'GOAL!  GTEX PREMIER LEAGUE' : 'PLAY YOUR LEGACY', x + 256, 84);
    }
  } else {
    const panels: Array<{ bg: string; fg: string; accent: string; text: string }> = [
      { bg: '#0c2c59', fg: '#F8FAFC', accent: '#D4AF37', text: 'GTEX' },
      { bg: '#15803d', fg: '#F8FAFC', accent: '#E8C766', text: 'PLAY YOUR LEGACY' },
      { bg: '#0c2c59', fg: '#F8FAFC', accent: '#D4AF37', text: 'GTEX EXCHANGE' },
      { bg: '#15803d', fg: '#F8FAFC', accent: '#E8C766', text: 'NIGERIAN FOOTBALL. OUR PRIDE.' },
      { bg: '#091a33', fg: '#E8C766', accent: '#22C58B', text: '1 OF 1 LEGENDS · FREE ENTRY' },
      { bg: '#166534', fg: '#F8FAFC', accent: '#D4AF37', text: 'GTEX PREMIER LEAGUE LIVE' },
    ];
    const panelW = 2048 / panels.length;
    for (let i = 0; i < panels.length; i++) {
      const p = panels[i];
      const x = i * panelW;
      ctx.fillStyle = p.bg;
      ctx.fillRect(x, 0, panelW, 128);
      ctx.fillStyle = p.accent;
      ctx.fillRect(x, 0, panelW, 6);
      ctx.fillRect(x, 122, panelW, 6);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(x, 0, 3, 128);
      ctx.fillStyle = p.fg;
      ctx.font = i % 2 === 0 ? '800 42px "Barlow Condensed", sans-serif' : '700 32px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.text, x + panelW / 2, 78);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates secondary concrete tier fascia advertising ribbon behind the pitchside LED boards.
 */
export function createStadiumFasciaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const slides = [
    { bg: '#162844', fg: '#E8C766', label: 'GLOBAL TALENT EXCHANGE' },
    { bg: '#1d3a2f', fg: '#F2F5FA', label: 'OFFICIAL STADIUM BROADCAST' },
    { bg: '#0f1f36', fg: '#94B8F8', label: 'FOUNDATION TO PREMIER PYRAMID' },
    { bg: '#223859', fg: '#F2F5FA', label: 'GTEX MATCHDAY LIVE 3D' },
  ];
  const w = 1024 / slides.length;
  slides.forEach((s, idx) => {
    ctx.fillStyle = s.bg;
    ctx.fillRect(idx * w, 0, w, 64);
    ctx.fillStyle = s.fg;
    ctx.font = '700 22px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(s.label, idx * w + w / 2, 40);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates soft radial contact-shadow texture placed beneath footballers, staff, and furniture.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(3, 8, 15, 0.62)');
  grad.addColorStop(0.55, 'rgba(3, 8, 15, 0.25)');
  grad.addColorStop(1, 'rgba(3, 8, 15, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
