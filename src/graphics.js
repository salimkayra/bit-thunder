// 3-Tier Graphics Quality Pipeline (1: CLASSIC -> 2: HIGH -> 3: ULTRA Cinematic Realism)
// Shared across Air, Sea, Ground, Helicopter, and Combined Arms theaters.
import { WORLD_W, WORLD_H, SUN_POS, clamp } from './constants.js';
import { state, getGraphicsConfig } from './state.js';

function makeRadialGrad(ctx, x0, y0, r0, x1, y1, r1, stops, fallbackColor) {
  if (typeof ctx.createRadialGradient === 'function') {
    const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (const [offset, col] of stops) g.addColorStop(offset, col);
    return g;
  }
  return fallbackColor;
}

function drawEllipse(ctx, x, y, rx, ry) {
  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(x, y, (rx + ry) * 0.5, 0, Math.PI * 2);
  }
  ctx.fill();
}

const SKY_PALETTES = {
  air: {
    CLASSIC:   [[0, '#0c4a8a'], [0.52, '#1d6fb8'], [0.88, '#58a6e8'], [1, '#93c5fd']],
    HIGH:      [[0, '#072448'], [0.32, '#0f4c85'], [0.64, '#2979bd'], [0.88, '#7cc0ee'], [1, '#dbeafe']],
    ULTRA:     [[0, '#04152e'], [0.22, '#0b3668'], [0.48, '#1d62a4'], [0.74, '#5ba3dc'], [0.91, '#b9dff8'], [1, '#fef3c7']],
    REALISTIC: [[0, '#10243d'], [0.22, '#244b75'], [0.46, '#4c7ca8'], [0.70, '#8db2cf'], [0.88, '#cfdce3'], [0.96, '#e9dfd1'], [1, '#f3dcc0']]
  },
  sea: {
    CLASSIC:   [[0, '#082f66'], [0.5, '#155e9e'], [0.86, '#3898d8'], [1, '#93c5fd']],
    HIGH:      [[0, '#051d42'], [0.34, '#0c447c'], [0.68, '#2075b8'], [0.9, '#6cb8e8'], [1, '#cfe8fa']],
    ULTRA:     [[0, '#031229'], [0.24, '#09305e'], [0.52, '#175e9a'], [0.78, '#4e9ed4'], [0.93, '#bae6fd'], [1, '#fde68a']],
    REALISTIC: [[0, '#0d2036'], [0.22, '#1e4268'], [0.48, '#427099'], [0.74, '#7ea5c2'], [0.90, '#c6dae3'], [1, '#e8dcc8']]
  },
  ground: {
    CLASSIC:   [[0, '#1e3a5f'], [0.5, '#3b73a8'], [0.84, '#7db4d8'], [1, '#d6c7a1']],
    HIGH:      [[0, '#112540'], [0.35, '#255586'], [0.68, '#5a94c2'], [0.89, '#b5c8d4'], [1, '#e7d5b0']],
    ULTRA:     [[0, '#0b182e'], [0.25, '#1b406c'], [0.54, '#3d79ad'], [0.78, '#8ab4cf'], [0.92, '#e2d2b5'], [1, '#fde68a']],
    REALISTIC: [[0, '#192a40'], [0.24, '#335375'], [0.52, '#6284a3'], [0.76, '#a5b7c2'], [0.90, '#d8ceb9'], [1, '#e8d4b2']]
  },
  heli: {
    CLASSIC:   [[0, '#0f2942'], [0.55, '#2563eb'], [0.86, '#7dd3fc'], [1, '#d9f99d']],
    HIGH:      [[0, '#091c33'], [0.35, '#1b4f8c'], [0.7, '#4e98d2'], [0.9, '#a5d8ee'], [1, '#e6f0c8']],
    ULTRA:     [[0, '#051224'], [0.26, '#143f73'], [0.54, '#347db9'], [0.78, '#7cc0e5'], [0.92, '#d8eccf'], [1, '#fef08a']],
    REALISTIC: [[0, '#142538'], [0.25, '#2d5073'], [0.54, '#5982a3'], [0.78, '#9cb6c4'], [0.92, '#d6ddd1'], [1, '#e9dec4']]
  },
  combined: {
    CLASSIC:   [[0, '#0c274d'], [0.55, '#2563eb'], [0.86, '#7dd3fc'], [1, '#dbeafe']],
    HIGH:      [[0, '#061a36'], [0.34, '#154b8a'], [0.68, '#3a86c9'], [0.9, '#8bc8ec'], [1, '#e0f2fe']],
    ULTRA:     [[0, '#031124'], [0.24, '#0e3a6e'], [0.52, '#246fb2'], [0.77, '#6cb2df'], [0.92, '#cde9fb'], [1, '#fef3c7']],
    REALISTIC: [[0, '#11233a'], [0.24, '#254a70'], [0.50, '#4f7ea6'], [0.75, '#91b2c9'], [0.90, '#cfdbe0'], [1, '#ecdec4']]
  }
};

// 1. Multi-Stop Atmospheric Sky Backdrop + Ultra Stratosphere Cirrus Streaks & Horizon Glow
export function renderSkyBackdrop(ctx, screenW, screenH, theme = 'air', viewY = 0) {
  const cfg = getGraphicsConfig();
  const palSet = SKY_PALETTES[theme] || SKY_PALETTES.air;
  const stops = palSet[cfg.id] || palSet.CLASSIC;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, screenH);
  for (const [offset, col] of stops) skyGrad.addColorStop(offset, col);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, screenW, screenH);

  if (cfg.tier >= 2) {
    // Subtle atmospheric horizon scattering band (HIGH, ULTRA & REALISTIC)
    const hazeGrad = ctx.createLinearGradient(0, screenH * 0.62, 0, screenH);
    hazeGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    hazeGrad.addColorStop(0.65, cfg.tier >= 3 ? 'rgba(254, 243, 199, 0.14)' : 'rgba(224, 242, 254, 0.1)');
    hazeGrad.addColorStop(1, cfg.tier >= 4 ? 'rgba(245, 217, 174, 0.22)' : (cfg.tier === 3 ? 'rgba(253, 224, 71, 0.18)' : 'rgba(186, 230, 253, 0.12)'));
    ctx.fillStyle = hazeGrad;
    ctx.fillRect(0, screenH * 0.62, screenW, screenH * 0.38);
  }

  if (cfg.tier >= 3) {
    // ULTRA & REALISTIC: Faint upper-atmosphere stars when climbing high into suborbital altitudes!
    if (viewY < 900) {
      const starAlpha = clamp((900 - viewY) / 900, 0, 0.72);
      ctx.save();
      ctx.fillStyle = `rgba(241, 245, 249, ${starAlpha.toFixed(2)})`;
      for (let i = 0; i < 42; i++) {
        const sx = ((i * 197 + 41) % 997) / 997 * screenW;
        const sy = ((i * 313 + 83) % 509) / 509 * (screenH * 0.62);
        const sz = (i % 4 === 0) ? 2 : 1.2;
        ctx.fillRect(sx, sy, sz, sz);
      }
      ctx.restore();
    }

    // ULTRA & REALISTIC: Wispy high-altitude cirrus cloud streaks across upper sky
    ctx.save();
    const drift = (state.match.timeSec || 0) * 6;
    const cirrusCount = cfg.tier >= 4 ? 10 : 6;
    for (let i = 0; i < cirrusCount; i++) {
      const cx = ((i * 260 + drift * (0.5 + (i % 3) * 0.22)) % (screenW + 460)) - 230;
      const cy = screenH * (0.08 + (i % 5) * 0.08);
      const cw = 200 + (i % 3) * 110;
      const ch = 5 + (i % 2) * 4;
      const cg = ctx.createLinearGradient(cx - cw / 2, cy, cx + cw / 2, cy);
      cg.addColorStop(0, 'rgba(255, 255, 255, 0)');
      cg.addColorStop(0.5, cfg.tier >= 4 ? 'rgba(255, 250, 242, 0.22)' : 'rgba(248, 250, 252, 0.18)');
      cg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = cg;
      drawEllipse(ctx, cx, cy, cw * 0.5, ch);
    }
    ctx.restore();
  }
}

// 2. Celestial Sun: Pixel Square (CLASSIC) -> Radial Corona (HIGH) -> Volumetric God-Rays & Lens Flare (ULTRA)
export function renderCelestialSun(ctx, viewX, viewY, screenW, screenH, timeSec = 0) {
  const cfg = getGraphicsConfig();
  const sx = SUN_POS.x;
  const sy = SUN_POS.y;
  const margin = cfg.tier >= 3 ? 720 : (cfg.tier === 2 ? 380 : 240);
  if (sx < viewX - margin || sx > viewX + screenW + margin || sy < viewY - margin || sy > viewY + screenH + margin) {
    return;
  }

  if (cfg.tier === 1) {
    ctx.fillStyle = 'rgba(254, 240, 138, 0.16)';
    ctx.fillRect(sx - 96, sy - 96, 192, 192);
    ctx.fillStyle = 'rgba(253, 224, 71, 0.34)';
    ctx.fillRect(sx - 64, sy - 64, 128, 128);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(sx - 40, sy - 40, 80, 80);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx - 26, sy - 26, 52, 52);
    return;
  }

  ctx.save();
  if (cfg.godRays) {
    // ULTRA: Volumetric crepuscular sunbeams fanning slowly across the sky
    const rayCount = 8;
    for (let r = 0; r < rayCount; r++) {
      const baseAng = (r / rayCount) * Math.PI * 2 + Math.sin(timeSec * 0.18 + r) * 0.08;
      const spread = 0.075 + (r % 2) * 0.035;
      const len = 620 + (r % 3) * 180;
      const rg = makeRadialGrad(
        ctx, sx, sy, 30, sx, sy, len,
        [[0, 'rgba(254, 249, 195, 0.18)'], [0.45, 'rgba(253, 224, 71, 0.07)'], [1, 'rgba(253, 224, 71, 0)']],
        'rgba(254, 249, 195, 0.08)'
      );
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(baseAng - spread) * len, sy + Math.sin(baseAng - spread) * len);
      ctx.lineTo(sx + Math.cos(baseAng + spread) * len, sy + Math.sin(baseAng + spread) * len);
      ctx.closePath();
      ctx.fill();
    }
  }

  // HIGH, ULTRA & REALISTIC: Multi-layer radial solar corona & blazing solar disc
  const outerR = cfg.tier >= 4 ? 360 : (cfg.tier === 3 ? 280 : 185);
  ctx.fillStyle = makeRadialGrad(
    ctx, sx, sy, 18, sx, sy, outerR,
    [
      [0, 'rgba(255, 255, 255, 1)'],
      [0.18, 'rgba(254, 249, 195, 0.92)'],
      [0.42, 'rgba(253, 224, 71, 0.42)'],
      [0.72, 'rgba(251, 146, 60, 0.12)'],
      [1, 'rgba(251, 146, 60, 0)']
    ],
    'rgba(253, 224, 71, 0.35)'
  );
  ctx.beginPath();
  ctx.arc(sx, sy, outerR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(sx, sy, cfg.tier >= 3 ? 38 : 34, 0, Math.PI * 2);
  ctx.fill();

  // ULTRA: Subtle chromatic anamorphic lens flare toward camera center
  if (cfg.godRays) {
    const camCenterX = viewX + screenW * 0.5;
    const camCenterY = viewY + screenH * 0.5;
    const dx = camCenterX - sx;
    const dy = camCenterY - sy;
    const flareStops = [
      { t: 0.32, r: 22, col: 'rgba(253, 224, 71, 0.14)' },
      { t: 0.58, r: 36, col: 'rgba(56, 189, 248, 0.11)' },
      { t: 0.85, r: 16, col: 'rgba(244, 114, 182, 0.11)' },
      { t: 1.18, r: 28, col: 'rgba(134, 239, 172, 0.09)' }
    ];
    for (const fl of flareStops) {
      ctx.fillStyle = fl.col;
      ctx.beginPath();
      ctx.arc(sx + dx * fl.t, sy + dy * fl.t, fl.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// 3. Layered Parallax Mountains / Islands with Atmospheric Perspective Haze
export function renderAtmosphericMountains(ctx, viewX, viewY, screenW, baseY, opts = {}) {
  const cfg = getGraphicsConfig();
  const isSea = Boolean(opts.isSea);
  const step = cfg.tier >= 4 ? 10 : (cfg.tier === 3 ? 14 : (cfg.tier === 2 ? 18 : 24));

  if (isSea) {
    // Distant Archipelago Silhouettes (1 layer CLASSIC -> 2 HIGH -> 3 ULTRA -> 4 REALISTIC aerial haze!)
    const layers = cfg.tier === 1
      ? [{ par: 0.72, amp1: 180, amp2: 65, freq1: 0.00085, freq2: 0.0021, col: 'rgba(15, 45, 78, 0.35)', quant: 6 }]
      : (cfg.tier === 2
        ? [
            { par: 0.82, amp1: 230, amp2: 75, freq1: 0.00062, freq2: 0.0017, col: 'rgba(30, 74, 122, 0.32)', quant: 1 },
            { par: 0.68, amp1: 155, amp2: 55, freq1: 0.00092, freq2: 0.0023, col: 'rgba(15, 45, 78, 0.48)', quant: 1 }
          ]
        : (cfg.tier === 3
          ? [
              { par: 0.86, amp1: 265, amp2: 85, freq1: 0.00055, freq2: 0.0015, col: 'rgba(71, 120, 168, 0.28)', quant: 1 },
              { par: 0.72, amp1: 185, amp2: 68, freq1: 0.00084, freq2: 0.0021, col: 'rgba(26, 62, 102, 0.44)', quant: 1 },
              { par: 0.56, amp1: 112, amp2: 42, freq1: 0.00125, freq2: 0.0031, col: 'rgba(15, 39, 68, 0.62)', quant: 1 }
            ]
          : [
              { par: 0.90, amp1: 280, amp2: 90, freq1: 0.00048, freq2: 0.0013, col: 'rgba(138, 166, 188, 0.30)', quant: 1 },
              { par: 0.78, amp1: 215, amp2: 72, freq1: 0.00070, freq2: 0.0018, col: 'rgba(84, 114, 140, 0.42)', quant: 1 },
              { par: 0.64, amp1: 145, amp2: 54, freq1: 0.00098, freq2: 0.0025, col: 'rgba(46, 72, 94, 0.58)', quant: 1 },
              { par: 0.50, amp1: 88,  amp2: 34, freq1: 0.00140, freq2: 0.0035, col: 'rgba(28, 45, 62, 0.72)', quant: 1 }
            ]));

    for (const ly of layers) {
      ctx.fillStyle = ly.col;
      ctx.beginPath();
      ctx.moveTo(viewX - 24, baseY);
      for (let sxs = -24; sxs <= screenW + 48; sxs += step) {
        const wx = viewX + sxs;
        const fx = wx - viewX * ly.par;
        const wave = Math.max(0, Math.sin(fx * ly.freq1)) * ly.amp1 + Math.max(0, Math.sin(fx * ly.freq2)) * ly.amp2;
        const yVal = ly.quant > 1 ? Math.round((baseY - wave) / ly.quant) * ly.quant : (baseY - wave);
        ctx.lineTo(wx, yVal);
      }
      ctx.lineTo(viewX + screenW + 48, baseY);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }

  // Land / Canyon / Alpine Mountain Ridges
  const parOffsetY = (viewY - (baseY - 900)) * 0.55;
  const ridgeBaseCol = opts.warmCanyon ? 'rgba(65, 58, 72, 0.44)' : 'rgba(30, 58, 95, 0.36)';
  const layers = cfg.tier === 1
    ? [{ par: 0.65, yShift: 340, a1: 440, a2: 130, f1: 0.001, f2: 0.0029, col: ridgeBaseCol, quant: 6, snowCap: false }]
    : (cfg.tier === 2
      ? [
          { par: 0.78, yShift: 440, a1: 520, a2: 145, f1: 0.00072, f2: 0.0021, col: opts.warmCanyon ? 'rgba(108, 126, 152, 0.34)' : 'rgba(71, 114, 158, 0.32)', quant: 1, snowCap: true },
          { par: 0.58, yShift: 280, a1: 360, a2: 110, f1: 0.00112, f2: 0.0032, col: opts.warmCanyon ? 'rgba(72, 62, 74, 0.48)' : 'rgba(28, 56, 92, 0.46)', quant: 1, snowCap: false }
        ]
      : (cfg.tier === 3
        ? [
            { par: 0.84, yShift: 520, a1: 580, a2: 165, f1: 0.00062, f2: 0.0018, col: opts.warmCanyon ? 'rgba(130, 148, 174, 0.32)' : 'rgba(105, 148, 192, 0.32)', quant: 1, snowCap: true },
            { par: 0.68, yShift: 370, a1: 430, a2: 128, f1: 0.00095, f2: 0.0027, col: opts.warmCanyon ? 'rgba(84, 78, 94, 0.46)' : 'rgba(42, 78, 118, 0.44)', quant: 1, snowCap: true },
            { par: 0.50, yShift: 225, a1: 270, a2: 92,  f1: 0.00142, f2: 0.0038, col: opts.warmCanyon ? 'rgba(58, 49, 54, 0.58)' : 'rgba(22, 46, 76, 0.58)', quant: 1, snowCap: false }
          ]
        : [
            { par: 0.90, yShift: 560, a1: 600, a2: 175, f1: 0.00054, f2: 0.0016, col: opts.warmCanyon ? 'rgba(176, 184, 194, 0.34)' : 'rgba(154, 176, 196, 0.34)', quant: 1, snowCap: true },
            { par: 0.77, yShift: 430, a1: 470, a2: 140, f1: 0.00078, f2: 0.0022, col: opts.warmCanyon ? 'rgba(128, 126, 134, 0.44)' : 'rgba(92, 118, 138, 0.44)', quant: 1, snowCap: true },
            { par: 0.62, yShift: 300, a1: 340, a2: 108, f1: 0.00112, f2: 0.0030, col: opts.warmCanyon ? 'rgba(86, 78, 76, 0.56)' : 'rgba(54, 76, 86, 0.56)', quant: 1, snowCap: false },
            { par: 0.46, yShift: 180, a1: 215, a2: 74,  f1: 0.00158, f2: 0.0042, col: opts.warmCanyon ? 'rgba(56, 48, 42, 0.68)' : 'rgba(34, 52, 48, 0.68)', quant: 1, snowCap: false }
          ]));

  for (const ly of layers) {
    ctx.fillStyle = ly.col;
    ctx.beginPath();
    ctx.moveTo(viewX - 24, WORLD_H);
    const pts = [];
    for (let sxScreen = -24; sxScreen <= screenW + 48; sxScreen += step) {
      const wx = viewX + sxScreen;
      const featX = wx - viewX * ly.par;
      const rawMh = baseY - ly.yShift - Math.abs(Math.sin(featX * ly.f1)) * ly.a1 - Math.sin(featX * ly.f2) * ly.a2 + parOffsetY;
      const mh = ly.quant > 1 ? Math.round(rawMh / ly.quant) * ly.quant : rawMh;
      ctx.lineTo(wx, mh);
      if (ly.snowCap) pts.push([wx, mh]);
    }
    ctx.lineTo(viewX + screenW + 48, WORLD_H);
    ctx.closePath();
    ctx.fill();

    // Sunlit ridge snow/rim highlight on HIGH, ULTRA & REALISTIC mountain peaks
    if (ly.snowCap && pts.length > 2) {
      ctx.save();
      ctx.strokeStyle = cfg.tier >= 4 ? 'rgba(248, 244, 232, 0.44)' : (cfg.tier === 3 ? 'rgba(254, 249, 195, 0.38)' : 'rgba(241, 245, 249, 0.25)');
      ctx.lineWidth = cfg.tier >= 3 ? 3 : 2;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i][0], pts[i][1] + 1);
        else ctx.lineTo(pts[i][0], pts[i][1] + 1);
      }
      ctx.stroke();
      ctx.restore();
    }
  }
}

// 4. Drifting Clouds: Flat Pixel Blocks (CLASSIC) -> Soft Cumulus (HIGH/ULTRA) -> Photographic Volumetric Clouds (REALISTIC)
export function renderClouds(ctx, clouds, viewX, screenW, dt, maxY = Infinity) {
  const cfg = getGraphicsConfig();
  for (const cl of clouds) {
    cl.x += cl.speed * dt;
    if (cl.x - cl.w > WORLD_W) cl.x = -cl.w;
    if (cl.y > maxY) continue;
    if (cl.x + cl.w < viewX - 180 || cl.x - cl.w > viewX + screenW + 180) continue;

    if (cfg.tier === 1) {
      ctx.fillStyle = cl.layer === 0 ? 'rgba(226, 232, 240, 0.65)' : 'rgba(255, 255, 255, 0.85)';
      ctx.fillRect(Math.round(cl.x), cl.y, cl.w, cl.h);
      ctx.fillRect(Math.round(cl.x + cl.w * 0.18), cl.y - 14, Math.round(cl.w * 0.62), 16);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.fillRect(Math.round(cl.x), cl.y + cl.h - 6, cl.w, 6);
      continue;
    }

    const cx = cl.x + cl.w * 0.5;
    const cy = cl.y + cl.h * 0.45;
    const rx = cl.w * 0.52;
    const ry = Math.max(14, cl.h * 0.68);
    const baseAlpha = cl.layer === 0 ? 0.56 : 0.82;

    if (cfg.realistic) {
      // REALISTIC: Ultra-soft multi-puff billowing volumetric cumulus (zero hard edges!)
      ctx.save();
      const puffs = [
        { ox: -0.48, oy: 0.22, r: 0.54, shade: 'shadow' },
        { ox: 0.48,  oy: 0.24, r: 0.50, shade: 'shadow' },
        { ox: 0.0,   oy: 0.32, r: 0.62, shade: 'shadow' },
        { ox: -0.34, oy: -0.02, r: 0.58, shade: 'body' },
        { ox: 0.32,  oy: 0.02,  r: 0.54, shade: 'body' },
        { ox: -0.08, oy: -0.26, r: 0.68, shade: 'crown' },
        { ox: 0.16,  oy: -0.18, r: 0.56, shade: 'crown' }
      ];
      for (const pf of puffs) {
        const px = cx + pf.ox * rx;
        const py = cy + pf.oy * ry;
        const rad = Math.max(16, pf.r * rx * 0.72);
        const col0 = pf.shade === 'shadow'
          ? `rgba(112, 134, 158, ${(baseAlpha * 0.46).toFixed(2)})`
          : (pf.shade === 'crown'
            ? `rgba(255, 252, 245, ${Math.min(0.95, baseAlpha + 0.1).toFixed(2)})`
            : `rgba(241, 245, 249, ${(baseAlpha * 0.86).toFixed(2)})`);
        ctx.fillStyle = makeRadialGrad(ctx, px, py - rad * 0.15, 2, px, py, rad, [
          [0, col0],
          [0.55, col0],
          [1, 'rgba(241, 245, 249, 0)']
        ], col0);
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      continue;
    }

    ctx.save();
    // Cool ambient underside shadow puff
    ctx.fillStyle = `rgba(100, 126, 158, ${(baseAlpha * (cfg.tier >= 3 ? 0.42 : 0.32)).toFixed(2)})`;
    drawEllipse(ctx, cx, cy + ry * 0.34, rx * 0.95, ry * 0.58);

    // Main volumetric puffs (left, center crown, right)
    const bodyCol = cfg.tier >= 3
      ? makeRadialGrad(
          ctx, cx - rx * 0.1, cy - ry * 0.45, 6, cx, cy, rx * 1.15,
          [
            [0, `rgba(255, 255, 255, ${Math.min(0.96, baseAlpha + 0.12).toFixed(2)})`],
            [0.58, `rgba(241, 245, 249, ${baseAlpha.toFixed(2)})`],
            [1, `rgba(186, 206, 228, ${(baseAlpha * 0.68).toFixed(2)})`]
          ],
          `rgba(248, 250, 252, ${baseAlpha.toFixed(2)})`
        )
      : `rgba(248, 250, 252, ${baseAlpha.toFixed(2)})`;

    ctx.fillStyle = bodyCol;
    drawEllipse(ctx, cx - rx * 0.42, cy + 3, rx * 0.5, ry * 0.62);
    drawEllipse(ctx, cx + rx * 0.44, cy + 4, rx * 0.48, ry * 0.58);
    drawEllipse(ctx, cx, cy - ry * 0.25, rx * 0.64, ry * 0.84);

    // ULTRA: Warm sunlit rim / silver lining highlight on top cloud crown
    if (cfg.tier >= 3) {
      ctx.fillStyle = `rgba(254, 252, 232, ${(baseAlpha * 0.52).toFixed(2)})`;
      drawEllipse(ctx, cx - rx * 0.12, cy - ry * 0.54, rx * 0.46, ry * 0.34);
    }
    ctx.restore();
  }
}

// 5. Ocean / Water Surface with Reflections, Sun Glitter & Underwater Caustics
export function renderWaterSurface(ctx, viewX, screenW, waterY, floorY, timeSec, opts = {}) {
  const cfg = getGraphicsConfig();
  const xStart = opts.xStart !== undefined ? opts.xStart : (viewX - 32);
  const width = opts.width !== undefined ? opts.width : (screenW + 64);

  const oceanGrad = ctx.createLinearGradient(0, waterY, 0, WORLD_H);
  if (cfg.tier === 1) {
    oceanGrad.addColorStop(0, '#0284c7');
    oceanGrad.addColorStop(0.25, '#0369a1');
    oceanGrad.addColorStop(0.75, '#0c4a6e');
    oceanGrad.addColorStop(1, '#082f49');
  } else if (cfg.tier === 2) {
    oceanGrad.addColorStop(0, '#0ea5e9');
    oceanGrad.addColorStop(0.14, '#0369a1');
    oceanGrad.addColorStop(0.55, '#0c4a6e');
    oceanGrad.addColorStop(1, '#041c2e');
  } else if (cfg.tier === 3) {
    oceanGrad.addColorStop(0, '#38bdf8');
    oceanGrad.addColorStop(0.06, '#0284c7');
    oceanGrad.addColorStop(0.28, '#03568a');
    oceanGrad.addColorStop(0.68, '#082f4e');
    oceanGrad.addColorStop(1, '#021222');
  } else {
    // REALISTIC: Deep Atlantic naval ocean palette (natural sea-slate turquoise -> pelagic navy -> abyss!)
    oceanGrad.addColorStop(0, '#3f7691');
    oceanGrad.addColorStop(0.05, '#1d4d6b');
    oceanGrad.addColorStop(0.22, '#103552');
    oceanGrad.addColorStop(0.58, '#082038');
    oceanGrad.addColorStop(1, '#020b16');
  }
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(xStart, waterY, width, WORLD_H - waterY);

  // Seabed layer
  if (floorY && floorY < WORLD_H) {
    ctx.fillStyle = cfg.realistic ? '#091826' : (cfg.tier >= 2 ? '#0b2238' : '#0f2942');
    ctx.fillRect(xStart, floorY, width, WORLD_H - floorY);
  }

  // HIGH, ULTRA & REALISTIC: Sun glitter shimmer path across the water surface
  if (cfg.waterReflections) {
    const sunX = SUN_POS.x;
    if (sunX > xStart - 520 && sunX < xStart + width + 520) {
      ctx.save();
      const bands = cfg.tier >= 3 ? 12 : 6;
      for (let b = 0; b < bands; b++) {
        const yOff = waterY + 3 + b * (cfg.tier >= 3 ? 11 : 15);
        const shimmerW = Math.max(16, (cfg.tier >= 4 ? 260 : (cfg.tier === 3 ? 210 : 140)) - b * 15 + Math.sin(timeSec * 3.4 + b * 1.7) * 26);
        const jitterX = Math.sin(timeSec * 2.6 + b * 2.3) * (12 + b * 3);
        const alpha = clamp(0.44 - b * 0.032, 0.05, 0.46);
        ctx.fillStyle = b < 3 ? `rgba(255, 248, 224, ${alpha.toFixed(2)})` : `rgba(253, 224, 138, ${(alpha * 0.68).toFixed(2)})`;
        ctx.fillRect(Math.round(sunX - shimmerW * 0.5 + jitterX), yOff, Math.round(shimmerW), cfg.tier >= 3 ? 3.5 : 3);
      }
      ctx.restore();
    }
  }

  // ULTRA & REALISTIC: Underwater Caustic God-Rays piercing down from surface waves into ocean depths!
  if (cfg.underwaterCaustics && floorY) {
    ctx.save();
    const rayStep = cfg.realistic ? 145 : 175;
    const firstRay = Math.floor(xStart / rayStep) * rayStep;
    const endRay = xStart + width + rayStep;
    for (let rx = firstRay; rx < endRay; rx += rayStep) {
      const sway = Math.sin(timeSec * 1.15 + rx * 0.012) * 32;
      const topW = 24 + (Math.abs(rx) % 28);
      const botW = topW * 3.2;
      const depthH = Math.min(480, floorY - waterY);
      const rg = ctx.createLinearGradient(rx, waterY, rx + sway, waterY + depthH);
      rg.addColorStop(0, cfg.realistic ? 'rgba(148, 206, 226, 0.17)' : 'rgba(125, 211, 252, 0.16)');
      rg.addColorStop(0.55, 'rgba(56, 189, 248, 0.06)');
      rg.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(rx - topW * 0.5, waterY);
      ctx.lineTo(rx + topW * 0.5, waterY);
      ctx.lineTo(rx + sway + botW * 0.5, waterY + depthH);
      ctx.lineTo(rx + sway - botW * 0.5, waterY + depthH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // REALISTIC: Continuous smooth layered sinusoidal ocean swells + organic foaming whitecaps!
  if (cfg.realistic) {
    ctx.save();
    // Horizon marine mist softening ocean-sky seam
    const mist = ctx.createLinearGradient(0, waterY - 26, 0, waterY + 12);
    mist.addColorStop(0, 'rgba(205, 224, 232, 0)');
    mist.addColorStop(0.65, 'rgba(205, 224, 232, 0.24)');
    mist.addColorStop(1, 'rgba(63, 118, 145, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(xStart, waterY - 26, width, 38);

    const swellDefs = [
      { yOff: -2, amp: 3.4, freq: 0.022, spd: 2.2, col: 'rgba(218, 236, 244, 0.72)', lw: 2.4 },
      { yOff: 9,  amp: 2.8, freq: 0.031, spd: -1.7, col: 'rgba(126, 182, 206, 0.42)', lw: 2.0 },
      { yOff: 24, amp: 2.2, freq: 0.018, spd: 1.3, col: 'rgba(72, 132, 162, 0.30)', lw: 1.8 }
    ];
    for (const sw of swellDefs) {
      ctx.strokeStyle = sw.col;
      ctx.lineWidth = sw.lw;
      ctx.beginPath();
      const s0 = Math.floor(xStart / 18) * 18;
      const sEnd = xStart + width + 18;
      for (let wx = s0; wx <= sEnd; wx += 18) {
        const wy = waterY + sw.yOff + Math.sin(wx * sw.freq + timeSec * sw.spd) * sw.amp;
        if (wx === s0) ctx.moveTo(wx, wy);
        else ctx.lineTo(wx, wy);
      }
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Animated Surface Wave Crests (CLASSIC / HIGH / ULTRA)
  const waveSpan = cfg.tier >= 3 ? 44 : 56;
  const waveShift = Math.floor(timeSec * 32) % waveSpan;
  const wStart = Math.floor(xStart / waveSpan) * waveSpan - waveSpan;
  const wEnd = xStart + width + waveSpan;
  for (let wx = wStart; wx < wEnd; wx += waveSpan) {
    const rx = wx + waveShift;
    const bob = cfg.tier >= 2 ? Math.sin(timeSec * 2.8 + wx * 0.03) * 1.5 : 0;
    ctx.fillStyle = cfg.tier >= 3 ? 'rgba(240, 249, 255, 0.92)' : '#bae6fd';
    ctx.fillRect(rx, waterY - 2 + bob, 26, cfg.tier >= 3 ? 3 : 4);
    ctx.fillStyle = cfg.tier >= 3 ? 'rgba(125, 211, 252, 0.72)' : '#38bdf8';
    ctx.fillRect(rx + 14, waterY + 12 + bob * 0.6, 18, 3);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.fillRect(rx + 6, waterY + 34, 24, 3);
    if (cfg.tier >= 2) {
      ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
      ctx.fillRect(rx + 22, waterY + 62, 20, 2);
    }
  }
}

// 6. Terrain Directional Sunlight/Slope Shading, Strata & Ridge Foliage (HIGH & ULTRA)
export function renderTerrainShadingOverlay(ctx, heights, startX, endX, waterY = Infinity, theme = 'air') {
  const cfg = getGraphicsConfig();
  if (!cfg.terrainShading) return;

  ctx.save();
  // Sub-surface rock/earth depth gradient
  const rockGrad = ctx.createLinearGradient(0, 3050, 0, WORLD_H);
  rockGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  rockGrad.addColorStop(0.5, 'rgba(15, 23, 42, 0.24)');
  rockGrad.addColorStop(1, 'rgba(2, 6, 23, 0.55)');
  ctx.fillStyle = rockGrad;
  ctx.beginPath();
  ctx.moveTo(startX, WORLD_H);
  for (let x = startX; x <= endX; x += 16) {
    const idx = clamp(x, 0, heights.length - 1);
    ctx.lineTo(x, heights[idx] + 12);
  }
  ctx.lineTo(endX, WORLD_H);
  ctx.closePath();
  ctx.fill();

  // Directional sun slope lighting + subtle ridge foliage/rocks
  const step = cfg.tier === 3 ? 8 : 16;
  for (let x = startX; x < endX; x += step) {
    const i0 = clamp(x, 0, heights.length - 1);
    const i1 = clamp(x + step, 0, heights.length - 1);
    const y0 = heights[i0];
    const y1 = heights[i1];
    if (y0 > waterY + 4) continue;
    const slope = (y1 - y0) / step;
    // Left-facing / sunlit ridges get warm golden rim, right-facing slopes get cool ambient shadow
    if (slope < -0.02) {
      ctx.fillStyle = cfg.tier === 3 ? 'rgba(254, 240, 138, 0.24)' : 'rgba(254, 240, 138, 0.14)';
      ctx.fillRect(x, y0 - 1, step + 1, 5);
    } else if (slope > 0.02) {
      ctx.fillStyle = cfg.tier === 3 ? 'rgba(15, 23, 42, 0.28)' : 'rgba(15, 23, 42, 0.16)';
      ctx.fillRect(x, y0 + 2, step + 1, 14);
    }

    // ULTRA: Deterministic pixel scrub/pine tufts & pebbles along natural ridges
    if (cfg.tier === 3 && x % 64 === 0 && x > 1400 && x < heights.length - 1400) {
      const hash = ((x * 73) ^ (Math.round(y0) * 31)) & 15;
      if (hash < 4) {
        ctx.fillStyle = theme === 'ground' ? '#365314' : '#15803d';
        ctx.fillRect(x - 3, y0 - 8, 6, 8);
        ctx.fillStyle = theme === 'ground' ? '#65a30d' : '#22c55e';
        ctx.fillRect(x - 5, y0 - 11, 10, 5);
      } else if (hash === 7) {
        ctx.fillStyle = '#57534e';
        ctx.fillRect(x - 4, y0 - 3, 8, 4);
      }
    }
  }
  ctx.restore();
}

// 6b. Photorealistic Continuous Landscape Renderer for Tier 4 (REALISTIC) — Zero Blocky Pixel Squares!
// Returns true when it rendered the full terrain (Tier 4), or false so callers render classic pixel terrain (Tiers 1-3).
export function renderRealisticTerrain(ctx, heights, startX, endX, waterY = Infinity, theme = 'air', redBaseX1 = Infinity) {
  const cfg = getGraphicsConfig();
  if (!cfg.realistic) return false;

  ctx.save();
  // 1. Deep Natural Geological Cross-Section (Sunlit Earth -> Limestone/Granite Strata -> Shadowed Bedrock)
  const earthGrad = ctx.createLinearGradient(0, 2900, 0, WORLD_H);
  if (theme === 'ground') {
    earthGrad.addColorStop(0, '#786c52');
    earthGrad.addColorStop(0.28, '#594c3a');
    earthGrad.addColorStop(0.65, '#3b3228');
    earthGrad.addColorStop(1, '#1e1915');
  } else {
    earthGrad.addColorStop(0, '#5a6345');
    earthGrad.addColorStop(0.22, '#4c4638');
    earthGrad.addColorStop(0.60, '#332d26');
    earthGrad.addColorStop(1, '#1a1714');
  }
  ctx.fillStyle = earthGrad;
  ctx.beginPath();
  ctx.moveTo(startX, WORLD_H);
  for (let x = startX; x <= endX; x += 6) {
    ctx.lineTo(x, heights[clamp(x, 0, heights.length - 1)]);
  }
  ctx.lineTo(endX, WORLD_H);
  ctx.closePath();
  ctx.fill();

  // 2. Natural Organic Topsoil & Moss/Meadow Ribbon (continuous smooth stroke along terrain curve!)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Warm organic topsoil band beneath turf
  ctx.strokeStyle = theme === 'ground' ? '#6b5b45' : '#574837';
  ctx.lineWidth = 14;
  ctx.beginPath();
  for (let x = startX; x <= endX; x += 6) {
    const ty = heights[clamp(x, 0, heights.length - 1)] + 8;
    if (x === startX) ctx.moveTo(x, ty);
    else ctx.lineTo(x, ty);
  }
  ctx.stroke();

  // Natural muted meadow grass / steppe olive turf ribbon
  ctx.strokeStyle = theme === 'ground' ? '#6a7248' : '#4a6b38';
  ctx.lineWidth = 8;
  ctx.beginPath();
  for (let x = startX; x <= endX; x += 6) {
    const ty = heights[clamp(x, 0, heights.length - 1)] + 2;
    if (x === startX) ctx.moveTo(x, ty);
    else ctx.lineTo(x, ty);
  }
  ctx.stroke();

  // 3. Directional Solar Slope Lighting + Conifer Pine Trees, Scrub & Boulders!
  for (let x = startX; x < endX; x += 12) {
    const i0 = clamp(x, 0, heights.length - 1);
    const i1 = clamp(x + 12, 0, heights.length - 1);
    const y0 = heights[i0];
    const y1 = heights[i1];
    if (y0 > waterY + 4) continue;
    const slope = (y1 - y0) / 12;

    if (x >= redBaseX1) {
      // Concrete military base apron
      ctx.fillStyle = '#525b66';
      ctx.fillRect(x, y0 - 1, 13, 7);
      continue;
    }

    if (slope < -0.015) {
      ctx.strokeStyle = 'rgba(235, 224, 178, 0.36)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x + 12, y1);
      ctx.stroke();
    } else if (slope > 0.015) {
      ctx.strokeStyle = 'rgba(18, 28, 34, 0.34)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x, y0 + 3);
      ctx.lineTo(x + 12, y1 + 3);
      ctx.stroke();
    }

    // Organic layered pine trees & natural rocks (kept clear of runways!)
    const clearOfBases = x > 1450 && x < heights.length - 1500 && x < redBaseX1 - 80;
    if (clearOfBases && x % 48 === 0) {
      const hash = ((x * 97) ^ (Math.round(y0) * 53)) & 31;
      if (hash < 8) {
        const treeH = 16 + (hash % 4) * 5;
        // Ground shadow under tree
        ctx.fillStyle = 'rgba(10, 18, 22, 0.32)';
        drawEllipse(ctx, x + 3, y0 + 1, 7, 2.5);
        // Trunk
        ctx.fillStyle = '#3d2f24';
        ctx.fillRect(x - 1.2, y0 - 5, 2.4, 6);
        // Multi-tier conifer pine canopy (shaded side + sunlit left edge!)
        const pineDark = theme === 'ground' ? '#314228' : '#243d25';
        const pineLit = theme === 'ground' ? '#4d613b' : '#3b5c34';
        for (let tier = 0; tier < 3; tier++) {
          const ty = y0 - 4 - tier * (treeH * 0.28);
          const tw = (7.5 - tier * 1.8);
          const th = treeH * 0.42;
          ctx.fillStyle = pineDark;
          ctx.beginPath();
          ctx.moveTo(x, ty - th);
          ctx.lineTo(x + tw, ty);
          ctx.lineTo(x - tw, ty);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = pineLit;
          ctx.beginPath();
          ctx.moveTo(x, ty - th);
          ctx.lineTo(x, ty);
          ctx.lineTo(x - tw, ty);
          ctx.closePath();
          ctx.fill();
        }
      } else if (hash >= 14 && hash <= 17) {
        // Natural weathered rock outcrop
        ctx.fillStyle = '#5c5852';
        ctx.beginPath();
        ctx.moveTo(x - 7, y0 + 1);
        ctx.lineTo(x - 3, y0 - 5);
        ctx.lineTo(x + 4, y0 - 4);
        ctx.lineTo(x + 8, y0 + 1);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(226, 222, 212, 0.25)';
        ctx.beginPath();
        ctx.moveTo(x - 7, y0 + 1);
        ctx.lineTo(x - 3, y0 - 5);
        ctx.lineTo(x, y0 + 1);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
  ctx.restore();
  return true;
}

// 7b. Unified Particle Renderer: Crisp Pixel (Tiers 1-3) -> Volumetric Soft Smoke & Fireballs (Tier 4 REALISTIC!)
export function renderWorldParticles(ctx, particles) {
  const cfg = getGraphicsConfig();
  for (const pt of particles) {
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    if (pt.isShockwave) {
      const rad = Math.max(8, Math.round((1 - a) * (pt.maxRadius || 180)));
      ctx.save();
      ctx.globalAlpha = a * 0.5;
      ctx.fillStyle = cfg.realistic
        ? makeRadialGrad(ctx, pt.x, pt.y, 4, pt.x, pt.y, rad, [
            [0, 'rgba(255, 248, 220, 0.8)'],
            [0.45, 'rgba(251, 146, 60, 0.38)'],
            [1, 'rgba(251, 146, 60, 0)']
          ], pt.innerColor || '#fef08a')
        : (pt.innerColor || '#fef08a');
      ctx.beginPath();
      ctx.arc(Math.round(pt.x), Math.round(pt.y), Math.round(rad * (cfg.realistic ? 0.92 : 0.55)), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = a * 0.88;
      ctx.strokeStyle = cfg.realistic ? 'rgba(255, 237, 213, 0.72)' : (pt.color || '#fb923c');
      ctx.lineWidth = Math.max(2, Math.round(6 * a));
      ctx.beginPath();
      ctx.arc(Math.round(pt.x), Math.round(pt.y), rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (cfg.realistic) {
      const rad = Math.max(2.5, pt.size * (0.85 + (1 - a) * 0.95));
      ctx.save();
      ctx.globalAlpha = a * 0.85;
      ctx.fillStyle = makeRadialGrad(ctx, pt.x, pt.y, 0.5, pt.x, pt.y, rad, [
        [0, pt.color],
        [0.52, pt.color],
        [1, 'rgba(30, 41, 59, 0)']
      ], pt.color);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      continue;
    }

    ctx.globalAlpha = a;
    ctx.fillStyle = pt.color;
    const sz = Math.max(2, Math.round(pt.size * (0.6 + 0.4 * a)));
    ctx.fillRect(Math.round(pt.x - sz / 2), Math.round(pt.y - sz / 2), sz, sz);
  }
  ctx.globalAlpha = 1;
}

// 7c. High-Altitude Condensation Contrails & Wingtip Vapor Streaks (REALISTIC Mode!)
export function renderRealisticAircraftTrails(ctx, planes) {
  const cfg = getGraphicsConfig();
  if (!cfg.realistic) return;
  ctx.save();
  for (const p of planes) {
    if (!p.alive || p.abandoned || p.onGround || (p.speed || 0) < 220) continue;
    const len = clamp((p.speed - 180) * 0.42, 24, 155);
    const cos = Math.cos(p.angle || 0);
    const sin = Math.sin(p.angle || 0);
    const tailX = p.x - cos * 32;
    const tailY = p.y - sin * 32;
    const endX = tailX - cos * len;
    const endY = tailY - sin * len;
    const tg = ctx.createLinearGradient(tailX, tailY, endX, endY);
    tg.addColorStop(0, 'rgba(241, 245, 249, 0.48)');
    tg.addColorStop(0.45, 'rgba(226, 232, 240, 0.22)');
    tg.addColorStop(1, 'rgba(226, 232, 240, 0)');
    ctx.strokeStyle = tg;
    ctx.lineWidth = Math.abs(p.gLoad || 1) > 4.2 ? 5.5 : 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(endX, endY);
    ctx.stroke();
  }
  ctx.restore();
}

// 7. Dynamic Contact Shadows (HIGH+) & Shimmering Water Hull Reflections (ULTRA/REALISTIC)
export function renderEntityShadowsAndReflections(ctx, opts = {}) {
  const cfg = getGraphicsConfig();
  if (!cfg.entityShadows) return;

  const {
    planes = [],
    ships = [],
    tanks = [],
    helicopters = [],
    groundTargets = [],
    surfaceYFn = null,
    waterY = null,
    timeSec = 0
  } = opts;

  ctx.save();
  // Ground contact shadows under Tanks & Ground Targets
  for (const t of tanks) {
    if (!t.alive) continue;
    ctx.fillStyle = cfg.tier >= 3 ? 'rgba(2, 6, 23, 0.44)' : 'rgba(2, 6, 23, 0.28)';
    drawEllipse(ctx, t.x + 2, t.y + 1, t.hullW * 0.48, 5);
  }
  for (const gt of groundTargets) {
    if (!gt.alive) continue;
    ctx.fillStyle = cfg.tier >= 3 ? 'rgba(2, 6, 23, 0.4)' : 'rgba(2, 6, 23, 0.25)';
    drawEllipse(ctx, gt.x + 2, gt.y + 1, gt.width * 0.5, 5);
  }

  // Soft altitude-scaled ground/water shadows under low-flying Planes & Helicopters
  if (surfaceYFn) {
    for (const p of planes) {
      if (!p.alive) continue;
      const sy = surfaceYFn(p.x);
      const alt = sy - p.y;
      if (alt > 0 && alt < 420) {
        const frac = 1 - alt / 420;
        ctx.fillStyle = `rgba(2, 6, 23, ${(frac * (cfg.tier >= 3 ? 0.36 : 0.24)).toFixed(2)})`;
        drawEllipse(ctx, p.x + alt * 0.14, sy + 2, 18 + frac * 22, 3 + frac * 4);
      }
    }
    for (const h of helicopters) {
      if (!h.alive) continue;
      const sy = surfaceYFn(h.x);
      const alt = sy - h.y;
      if (alt > 0 && alt < 480) {
        const frac = 1 - alt / 480;
        ctx.fillStyle = `rgba(2, 6, 23, ${(frac * (cfg.tier >= 3 ? 0.38 : 0.25)).toFixed(2)})`;
        drawEllipse(ctx, h.x + alt * 0.12, sy + 2, 22 + frac * 24, 4 + frac * 4);
      }
    }
  }

  // Waterline shadows (HIGH+) & shimmering mirrored hull reflections (ULTRA / REALISTIC) under surface warships
  if (waterY !== null) {
    for (const s of ships) {
      if (!s.alive || s.isSubmerged) continue;
      ctx.fillStyle = 'rgba(2, 18, 36, 0.36)';
      drawEllipse(ctx, s.x, waterY + 5, s.hullW * 0.5, 6);
      if (cfg.tier >= 3) {
        const reflCol = cfg.realistic
          ? 'rgba(148, 163, 184, 0.20)'
          : (s.team === 'blue' ? 'rgba(56, 189, 248, 0.2)' : 'rgba(251, 113, 133, 0.18)');
        const strips = cfg.realistic ? 7 : 5;
        for (let strip = 0; strip < strips; strip++) {
          const jitter = Math.sin(timeSec * 4.2 + strip * 1.4 + s.id) * (4 + strip * 2);
          const rw = s.hullW * (0.86 - strip * 0.09);
          ctx.fillStyle = strip === 0 ? 'rgba(15, 23, 42, 0.28)' : reflCol;
          ctx.fillRect(Math.round(s.x - rw * 0.5 + jitter), waterY + 6 + strip * 5, Math.round(rw), cfg.realistic ? 3 : 4);
        }
      }
    }
  }
  ctx.restore();
}

// 8. Dynamic World-Space Bloom Halos around Explosions, Missiles, Flares & Afterburners (HIGH / ULTRA / REALISTIC)
export function renderDynamicWorldLighting(ctx, viewX, viewY, screenW, screenH) {
  const cfg = getGraphicsConfig();
  if (!cfg.dynamicBloom) return;

  const isUltra = cfg.tier >= 3;
  const prevComp = ctx.globalCompositeOperation;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const drawGlow = (x, y, rad, innerCol, outerCol) => {
    if (x < viewX - rad || x > viewX + screenW + rad || y < viewY - rad || y > viewY + screenH + rad) return;
    ctx.fillStyle = makeRadialGrad(ctx, x, y, 2, x, y, rad, [[0, innerCol], [1, outerCol]], innerCol);
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  };

  // Glowing flare halos
  for (const cm of state.countermeasures) {
    if (cm.type !== 'flare' || cm.life <= 0) continue;
    drawGlow(cm.x, cm.y, isUltra ? 42 : 26, 'rgba(254, 240, 138, 0.42)', 'rgba(251, 146, 60, 0)');
  }

  // Glowing missile exhaust & blazing suborbital re-entry plasma halos
  for (const m of state.missiles) {
    const isSub = m.type === 'SUBORBITAL_MSL';
    const rad = isSub ? (isUltra ? 76 : 48) : (isUltra ? 34 : 22);
    const col = isSub
      ? 'rgba(251, 146, 60, 0.46)'
      : (m.isHyper ? 'rgba(56, 189, 248, 0.4)' : 'rgba(251, 146, 60, 0.3)');
    drawGlow(m.x, m.y, rad, col, 'rgba(251, 146, 60, 0)');
  }

  // Afterburner glow on WEP jets
  for (const p of state.planes) {
    if (!p.alive || p.abandoned || p.throttle <= 95) continue;
    const bx = p.x - Math.cos(p.angle) * 34;
    const by = p.y - Math.sin(p.angle) * 34;
    const rad = p.throttle > 100 ? (isUltra ? 46 : 30) : (isUltra ? 26 : 18);
    drawGlow(bx, by, rad, p.isOverpowered ? 'rgba(34, 211, 238, 0.36)' : 'rgba(251, 146, 60, 0.34)', 'rgba(251, 146, 60, 0)');
  }

  // Dynamic explosion shockwave & fireball illumination (capped for smooth 60 FPS)
  let glowBudget = isUltra ? 24 : 12;
  for (let i = state.particles.length - 1; i >= 0 && glowBudget > 0; i--) {
    const pt = state.particles[i];
    if (pt.isShockwave) {
      const a = clamp(pt.life / pt.maxLife, 0, 1);
      drawGlow(pt.x, pt.y, (pt.maxRadius || 160) * (isUltra ? 0.9 : 0.65), `rgba(253, 224, 71, ${(a * 0.42).toFixed(2)})`, 'rgba(251, 146, 60, 0)');
      glowBudget--;
    } else if (pt.size >= 7 && (pt.color === '#ffffff' || pt.color === '#fef08a' || pt.color === '#fb923c' || pt.color === '#ef4444')) {
      const a = clamp(pt.life / pt.maxLife, 0, 1);
      drawGlow(pt.x, pt.y, pt.size * (isUltra ? 4.4 : 2.8), `rgba(251, 146, 60, ${(a * 0.28).toFixed(2)})`, 'rgba(239, 68, 68, 0)');
      glowBudget--;
    }
  }

  ctx.globalCompositeOperation = prevComp || 'source-over';
  ctx.restore();
}

// 9. Screen-Space Cinematic Post-Processing (ULTRA: Airborne Atmosphere Motes + Warm Rim Bloom + Subtle Vignette)
export function renderScreenPostFX(ctx, screenW, screenH, timeSec = 0, theme = 'air') {
  const cfg = getGraphicsConfig();
  if (!cfg.atmosphereMotes && !cfg.vignette) return;

  ctx.save();
  // Floating sunlit dust motes / ocean sea-spray mist
  if (cfg.atmosphereMotes) {
    const moteCol = theme === 'sea' ? 'rgba(224, 242, 254, 0.24)' : 'rgba(254, 249, 195, 0.22)';
    ctx.fillStyle = moteCol;
    for (let i = 0; i < 24; i++) {
      const mx = ((i * 157 + timeSec * (18 + (i % 5) * 9)) % (screenW + 40)) - 20;
      const my = ((i * 97 + Math.sin(timeSec * 0.9 + i) * 28 + screenH) % screenH);
      const mr = 1.2 + (i % 3) * 0.6;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle cinematic edge vignette for photographic depth without dimming center action
  if (cfg.vignette) {
    const cx = screenW * 0.5;
    const cy = screenH * 0.5;
    const outerR = Math.hypot(cx, cy);
    ctx.fillStyle = makeRadialGrad(
      ctx, cx, cy, outerR * 0.55, cx, cy, outerR,
      [[0, 'rgba(0, 0, 0, 0)'], [0.78, 'rgba(2, 6, 23, 0.08)'], [1, 'rgba(2, 6, 23, 0.34)']],
      'rgba(0, 0, 0, 0)'
    );
    ctx.fillRect(0, 0, screenW, screenH);
  }
  ctx.restore();
}
