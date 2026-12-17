import * as THREE from 'three';

/**
 * Generates high-resolution FIFA-proportioned mowed grass pitch texture with crisp lines,
 * penalty boxes, D-arcs, center circle, penalty spots, and corner arcs.
 * Zero external files / zero 404 risk.
 */
export function createPitchTurfTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const width = 2048;
  const height = 1326; // Matches 105:68 aspect ratio
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Base lush championship stadium turf (FM23 / GTEX Premier League grass register)
  ctx.fillStyle = '#387d2e';
  ctx.fillRect(0, 0, width, height);

  // Alternating crisp mowed stripes (20 stripes across pitch length)
  const stripeCount = 20;
  const stripeW = width / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#408b34' : '#337529';
    ctx.fillRect(i * stripeW, 0, stripeW, height);
  }

  // Subtle cross-cut mow sheen bands
  for (let r = 0; r < 10; r++) {
    if (r % 2 === 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
      ctx.fillRect(0, r * (height / 10), width, height / 10);
    }
  }

  // Organic turf micro-grain
  for (let i = 0; i < 18000; i++) {
    const x = (i * 7919) % width;
    const y = (i * 6271) % height;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp chalk pitch markings (FIFA 105m x 68m mapped onto padded canvas)
  const padX = width * 0.045;
  const padY = height * 0.055;
  const fieldW = width - padX * 2;
  const fieldH = height - padY * 2;
  const pxPerMeterX = fieldW / 105;
  const pxPerMeterY = fieldH / 68;

  ctx.strokeStyle = 'rgba(244, 248, 252, 0.92)';
  ctx.lineWidth = 4.5;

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

  // Center spot
  ctx.fillStyle = '#F4F8FC';
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, 5, 0, Math.PI * 2);
  ctx.fill();

  // Penalty areas (16.5m deep x 40.32m wide) & 6-yard boxes (5.5m x 18.32m)
  const penW = 16.5 * pxPerMeterX;
  const penH = 40.32 * pxPerMeterY;
  const sixW = 5.5 * pxPerMeterX;
  const sixH = 18.32 * pxPerMeterY;
  const penSpotOffset = 11 * pxPerMeterX;

  // Left box
  ctx.strokeRect(padX, height / 2 - penH / 2, penW, penH);
  ctx.strokeRect(padX, height / 2 - sixH / 2, sixW, sixH);
  ctx.beginPath();
  ctx.arc(padX + penSpotOffset, height / 2, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(padX + penSpotOffset, height / 2, 9.15 * pxPerMeterX, -0.64, 0.64);
  ctx.stroke();

  // Right box
  ctx.strokeRect(padX + fieldW - penW, height / 2 - penH / 2, penW, penH);
  ctx.strokeRect(padX + fieldW - sixW, height / 2 - sixH / 2, sixW, sixH);
  ctx.beginPath();
  ctx.arc(padX + fieldW - penSpotOffset, height / 2, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(padX + fieldW - penSpotOffset, height / 2, 9.15 * pxPerMeterX, Math.PI - 0.64, Math.PI + 0.64);
  ctx.stroke();

  // Corner arcs
  const cornerR = 1.4 * pxPerMeterX;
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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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
