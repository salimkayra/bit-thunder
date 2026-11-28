// 3-Tier Progressive Vehicle Model Renderer (1: CLASSIC Pixel -> 2: HIGH Detailed Shaded -> 3: ULTRA Cinematic Realism)
// Covers Aircraft (Fighters, Bombers, A-10, Seaplane, Stealth Sea Hawk), Warships, Submarines,
// Tanks, Anti-Air, Artillery, M142 HIMARS, and Attack Helicopters.
import { PALETTES } from './constants.js';
import { SHIP_PALETTES } from './seaConstants.js';
import { TANK_PALETTES } from './groundConstants.js';
import { HELI_PALETTES } from './heliConstants.js';
import { SPRITE_CACHE, SHIP_SPRITE_CACHE, TANK_SPRITE_CACHE, HELI_SPRITE_CACHE } from './sprites.js';
import { state, getGraphicsConfig } from './state.js';

function getTier(overrideTier = null) {
  if (overrideTier !== null && overrideTier !== undefined) return overrideTier;
  return getGraphicsConfig().tier || 1;
}

function makeLinearGrad(ctx, x0, y0, x1, y1, stops, fallback) {
  if (typeof ctx.createLinearGradient === 'function') {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [o, c] of stops) g.addColorStop(o, c);
    return g;
  }
  return fallback;
}

function makeRadialGrad(ctx, x0, y0, r0, x1, y1, r1, stops, fallback) {
  if (typeof ctx.createRadialGradient === 'function') {
    const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (const [o, c] of stops) g.addColorStop(o, c);
    return g;
  }
  return fallback;
}

function drawEllipsePath(ctx, x, y, rx, ry) {
  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  } else {
    ctx.arc(x, y, (rx + ry) * 0.5, 0, Math.PI * 2);
  }
}

function resolvePalette(palMap, key, fallbackKey = 'blue') {
  return palMap[key] || palMap[fallbackKey] || palMap.blue;
}

// =========================================================================
// 1. AIRCRAFT MODELS (Fighters, Bombers, A-10 Warthog, Seaplane, Sea Hawk)
// =========================================================================
export function drawPlaneModel(ctx, p, opts = {}) {
  const tier = getTier(opts.tier);
  const timeSec = opts.timeSec !== undefined ? opts.timeSec : (state.match.timeSec || 0);
  const def = p.def;
  const spriteKey = p.isDrone
    ? 'drone'
    : (p.paletteKey || (SPRITE_CACHE[def.id] && SPRITE_CACHE[def.id][p.team] ? p.team : 'blue'));
  const pal = resolvePalette(PALETTES, spriteKey, 'blue');
  const showGear = Boolean(opts.showGear);
  const scale = opts.scale || 1;

  ctx.save();
  if (!opts.isPreview) {
    ctx.translate(Math.round(p.x), Math.round(p.y));
    ctx.rotate(p.angle || 0);
    ctx.scale(scale, (p.upright || 1) * scale);
  } else {
    ctx.scale(scale, scale);
  }

  // Stealth visual shimmer on F-35X Sea Hawk
  if (p.stealthActive) {
    ctx.globalAlpha = tier === 3 ? 0.62 : 0.68;
  }

  // TIER 1: Classic Pixel-Art Sprite
  if (tier === 1) {
    if (!opts.isPreview && p.throttle > 95 && !p.abandoned) {
      const flLen = p.throttle > 100
        ? (p.isOverpowered ? 28 + Math.floor(Math.random() * 12) : 18 + Math.floor(Math.random() * 10))
        : 9;
      ctx.fillStyle = p.isOverpowered ? '#06b6d4' : (p.throttle > 100 ? '#f97316' : '#facc15');
      ctx.fillRect(-36 - flLen + 6, -4, flLen, 8);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(-36 - Math.floor(flLen * 0.55) + 6, -2, Math.floor(flLen * 0.55), 4);
    }
    if (showGear) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-12, 8, 3, 6);
      ctx.fillRect(10, 8, 3, 6);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-13, 12, 5, 4);
      ctx.fillRect(9, 12, 5, 4);
    }
    const sprite = SPRITE_CACHE[def.id] && SPRITE_CACHE[def.id][spriteKey];
    if (sprite) {
      const w = sprite.width * 3;
      const h = sprite.height * 3;
      ctx.drawImage(sprite, -Math.round(w * 0.46), -Math.round(h * 0.52), w, h);
    }
    ctx.restore();
    return;
  }

  // TIER 2 (HIGH) & TIER 3 (ULTRA): Realistic Contoured Military Aircraft Models!
  const isUltra = tier >= 3;
  const id = def.id || 'sabre';
  const isA10 = id === 'a10';
  const isStealth = id === 'seahawk_plane' || Boolean(def.isStealthPlane);
  const isSeaplane = id === 'seaplane' || Boolean(def.isSeaplane);
  const isProp = !def.isJet || id === 'dauntless' || isSeaplane;
  const isBomber = Boolean(def.isBomber) && !isA10 && !isStealth && !isSeaplane;
  const isMig = id === 'mig21';
  const isTwinTail = id === 'tomcat' || id === 'hornet' || isStealth || isA10;

  // 1. Realistic Landing Gear Oleo Struts & Rubber Tires (when deployed)
  if (showGear) {
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-10, 6); ctx.lineTo(-12, 15);
    ctx.moveTo(14, 5); ctx.lineTo(15, 14);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-12, 15.5, 3.2, 0, Math.PI * 2);
    ctx.arc(15, 14.5, 2.6, 0, Math.PI * 2);
    ctx.fill();
    if (isUltra) {
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(-12, 15.5, 1.3, 0, Math.PI * 2);
      ctx.arc(15, 14.5, 1.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Multi-Stage Realistic Jet Afterburner Plume (with Mach Shock Diamonds on ULTRA!)
  if (!opts.isPreview && !isProp && p.throttle > 85 && !p.abandoned) {
    const wep = p.throttle > 100;
    const flLen = wep
      ? (p.isOverpowered ? 38 : 26) + Math.sin(timeSec * 55 + (p.id || 0)) * 5
      : 12 + Math.sin(timeSec * 40) * 2;
    const nozX = isA10 ? -24 : -31;
    const nozY = isA10 ? -6 : 0;
    const outerCol = p.isOverpowered ? 'rgba(6, 182, 212, 0.85)' : (wep ? 'rgba(249, 115, 22, 0.88)' : 'rgba(250, 204, 21, 0.72)');
    const plumeGrad = makeLinearGrad(ctx, nozX, nozY, nozX - flLen, nozY, [
      [0, '#ffffff'],
      [0.28, p.isOverpowered ? '#67e8f9' : '#fef08a'],
      [0.65, outerCol],
      [1, 'rgba(249, 115, 22, 0)']
    ], outerCol);
    ctx.fillStyle = plumeGrad;
    ctx.beginPath();
    ctx.moveTo(nozX, nozY - 4.2);
    ctx.lineTo(nozX - flLen, nozY);
    ctx.lineTo(nozX, nozY + 4.2);
    ctx.closePath();
    ctx.fill();

    if (isUltra && wep) {
      // Mach shock-diamond nodes inside afterburner exhaust
      ctx.fillStyle = p.isOverpowered ? '#e0f2fe' : '#fef9c3';
      for (let d = 0; d < 3; d++) {
        const dx = nozX - 5 - d * (flLen * 0.24);
        const dr = Math.max(1.2, 3.2 - d * 0.8);
        ctx.beginPath();
        ctx.moveTo(dx + dr, nozY);
        ctx.lineTo(dx, nozY - dr * 0.7);
        ctx.lineTo(dx - dr * 1.4, nozY);
        ctx.lineTo(dx, nozY + dr * 0.7);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // 3. Far-side Stabilizer & Vertical Tail Fin(s)
  const tailGrad = makeLinearGrad(ctx, -28, -16, -24, 2, [
    [0, pal.L],
    [0.55, pal.B],
    [1, pal.D]
  ], pal.B);
  ctx.fillStyle = tailGrad;
  ctx.strokeStyle = pal.O;
  ctx.lineWidth = isUltra ? 1.2 : 1.4;
  ctx.beginPath();
  if (isStealth) {
    // Canted stealth V-tail
    ctx.moveTo(-29, -2);
    ctx.lineTo(-34, -14);
    ctx.lineTo(-24, -14);
    ctx.lineTo(-16, -2);
  } else if (isA10) {
    // A-10 broad vertical stabilizer
    ctx.moveTo(-32, -2);
    ctx.lineTo(-34, -14);
    ctx.lineTo(-25, -14);
    ctx.lineTo(-22, -2);
  } else {
    // Swept supersonic vertical tailfin
    ctx.moveTo(-31, -2);
    ctx.lineTo(-36, -15);
    ctx.lineTo(-27, -15);
    ctx.lineTo(-18, -2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tail insignia accent stripe
  ctx.fillStyle = pal.Y;
  ctx.fillRect(-31, -11, 6, 2.2);

  if (isTwinTail && isUltra) {
    ctx.fillStyle = pal.D;
    ctx.beginPath();
    ctx.moveTo(-28, -2);
    ctx.lineTo(-31, -12);
    ctx.lineTo(-25, -12);
    ctx.lineTo(-20, -2);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Metallic Shaded Aerodynamic Fuselage
  const bodyGrad = makeLinearGrad(ctx, 0, -9, 0, 9, [
    [0, pal.L],
    [0.36, pal.B],
    [0.78, pal.D],
    [1, '#0f172a']
  ], pal.B);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  if (isSeaplane) {
    // PBY-X Flying Boat Boat-Hull Fuselage + Dorsal Wing Pylon
    ctx.moveTo(-31, -3);
    ctx.lineTo(-16, -6);
    ctx.lineTo(14, -7);
    ctx.lineTo(29, -3);
    ctx.lineTo(31, 3);
    ctx.lineTo(22, 8);
    ctx.lineTo(-10, 8);
    ctx.lineTo(-31, 2);
  } else if (isA10) {
    // A-10C Warthog armored tub + blunt cannon nose
    ctx.moveTo(-30, -3);
    ctx.lineTo(-10, -5);
    ctx.lineTo(18, -6);
    ctx.lineTo(31, -2);
    ctx.lineTo(31, 4);
    ctx.lineTo(16, 6);
    ctx.lineTo(-16, 5);
    ctx.lineTo(-30, 3);
  } else if (isStealth) {
    // F-35X Sea Hawk faceted stealth chine profile
    ctx.moveTo(-31, -3);
    ctx.lineTo(-12, -5.5);
    ctx.lineTo(16, -5);
    ctx.lineTo(36, 0.5);
    ctx.lineTo(18, 5.5);
    ctx.lineTo(-14, 5.5);
    ctx.lineTo(-31, 3.5);
  } else if (isMig) {
    // MiG-21 sleek cigar fuselage + pointed shock cone
    ctx.moveTo(-32, -3.5);
    ctx.lineTo(22, -4.5);
    ctx.lineTo(35, 0);
    ctx.lineTo(22, 4.5);
    ctx.lineTo(-32, 3.5);
  } else if (isBomber) {
    // Heavy carrier strike bomber belly
    ctx.moveTo(-32, -3.5);
    ctx.lineTo(-14, -6);
    ctx.lineTo(18, -6);
    ctx.lineTo(33, 0);
    ctx.lineTo(20, 6.5);
    ctx.lineTo(-16, 6);
    ctx.lineTo(-32, 3.5);
  } else {
    // Classic sleek swept jet fighter (Sabre / Phantom / Tomcat)
    ctx.moveTo(-32, -3.5);
    ctx.lineTo(-12, -5.5);
    ctx.lineTo(15, -5);
    ctx.lineTo(35, 0);
    ctx.lineTo(16, 5.5);
    ctx.lineTo(-14, 5.5);
    ctx.lineTo(-32, 3.5);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Exhaust nozzle shroud (jet) or spinning nose propeller (prop)
  if (!isProp) {
    ctx.fillStyle = '#334155';
    ctx.fillRect(isA10 ? -24 : -34, isA10 ? -9.5 : -3.2, 5, 6.4);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(isA10 ? -25 : -35, isA10 ? -8.5 : -2.2, 2, 4.4);
  }
  if (isA10) {
    // High-mounted TF34 dorsal engine pod + 30mm GAU-8 rotary gun barrel under nose
    ctx.fillStyle = makeLinearGrad(ctx, 0, -11, 0, -4, [[0, pal.L], [0.5, pal.B], [1, pal.D]], pal.B);
    ctx.fillRect(-22, -11, 15, 6.5);
    ctx.strokeRect(-22, -11, 15, 6.5);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-8, -10, 2, 4.5);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(28, 1.5, 9, 2.4);
  }
  if (isProp) {
    const propX = isSeaplane ? 14 : 33;
    const propY = isSeaplane ? -8 : 0;
    const bladeH = 8 + Math.abs(Math.sin(timeSec * 38)) * 6;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.lineWidth = isUltra ? 2.5 : 2;
    ctx.beginPath();
    ctx.moveTo(propX, propY - bladeH);
    ctx.lineTo(propX, propY + bladeH);
    ctx.stroke();
    ctx.fillStyle = pal.Y;
    ctx.beginPath();
    ctx.arc(propX, propY, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Swept / Delta / High Wing & Underwing Ordnance
  const wingGrad = makeLinearGrad(ctx, -10, 0, 10, 10, [[0, pal.L], [0.5, pal.B], [1, pal.D]], pal.D);
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  if (isSeaplane) {
    // High parasol seaplane wing + wingtip float
    ctx.moveTo(-8, -9);
    ctx.lineTo(14, -9);
    ctx.lineTo(11, -5);
    ctx.lineTo(-10, -5);
  } else {
    ctx.moveTo(-14, 1);
    ctx.lineTo(8, 1);
    ctx.lineTo(-4, isBomber || isA10 ? 10 : 8.5);
    ctx.lineTo(-17, isBomber || isA10 ? 9 : 7.5);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isUltra) {
    // Metallic upper fuselage specular highlight + panel seams + underwing pylon missile
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-22, -3.6);
    ctx.lineTo(24, -2.8);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(-6, -4.5); ctx.lineTo(-6, 4.5);
    ctx.moveTo(9, -4.5); ctx.lineTo(9, 4.5);
    ctx.stroke();

    // Air intake scoop
    if (!isProp) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(4, 1);
      ctx.lineTo(10, 1);
      ctx.lineTo(8, 5);
      ctx.lineTo(3, 4.5);
      ctx.closePath();
      ctx.fill();
    }

    // Underwing ordnance pylon (missile/bomb silhouette)
    if (!isStealth) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-6, 6.5, 11, 2.4);
      ctx.fillStyle = isBomber || isA10 ? '#f97316' : '#ef4444';
      ctx.fillRect(3, 6.5, 3, 2.4);
    }

    // Stealth radar-absorbing cyan facet outline on Sea Hawk
    if (isStealth && p.stealthActive) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-31, -3); ctx.lineTo(36, 0.5); ctx.lineTo(-31, 3.5);
      ctx.stroke();
    }
  }

  // 6. Tinted Bubble Glass Cockpit Canopy + Specular Sun Glint
  const canX = isSeaplane ? 16 : (isBomber ? 14 : 11);
  const canY = isSeaplane ? -6 : -4.8;
  const canGrad = makeLinearGrad(ctx, canX - 7, canY - 5, canX + 7, canY + 2, [
    [0, isStealth ? '#fde047' : '#e0f2fe'],
    [0.35, isStealth ? '#d97706' : '#38bdf8'],
    [0.85, '#0c4a6e'],
    [1, '#020617']
  ], '#38bdf8');
  ctx.fillStyle = canGrad;
  drawEllipsePath(ctx, canX, canY, isBomber ? 9 : 7.5, 3.8);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Crisp white glass glint on canopy
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  drawEllipsePath(ctx, canX + 1.5, canY - 1.5, 3.4, 1.1);
  ctx.fill();

  // ULTRA: Pulsing wingtip / tailfin anti-collision navigation strobe light
  if (isUltra && !opts.isPreview && Math.sin(timeSec * 8 + (p.id || 0)) > 0.65) {
    ctx.fillStyle = p.team === 'blue' ? '#38bdf8' : '#fb7185';
    ctx.beginPath();
    ctx.arc(-31, -14, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-31, -14, 1.0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// =========================================================================
// 2. NAVAL WARSHIP & SUBMARINE MODELS
// =========================================================================
export function drawShipModel(ctx, s, opts = {}) {
  const tier = getTier(opts.tier);
  const timeSec = opts.timeSec !== undefined ? opts.timeSec : (state.match.timeSec || 0);
  const def = s.def;
  const spriteKey = s.isDrone
    ? 'drone'
    : (s.paletteKey || (SHIP_SPRITE_CACHE[def.id] && SHIP_SPRITE_CACHE[def.id][s.team] ? s.team : 'red'));
  const pal = resolvePalette(SHIP_PALETTES, spriteKey, 'blue');
  const hw = s.hullW || def.hullW || 112;
  const hh = s.hullH || def.hullH || 36;

  // TIER 1: Classic Pixel Warship / Submarine
  if (tier === 1) {
    if (!opts.isPreview && !s.isSubmarine) {
      const turretX = s.x + s.facing * (hw * 0.28);
      const turretY = s.y - hh * 0.62;
      ctx.strokeStyle = s.isOverpowered ? '#38bdf8' : '#cbd5e1';
      ctx.lineWidth = def.shellBurst >= 3 || s.isOverpowered ? 5 : 3.5;
      ctx.beginPath();
      ctx.moveTo(Math.round(turretX), Math.round(turretY));
      ctx.lineTo(Math.round(turretX + Math.cos(s.aimAngle || 0) * 24), Math.round(turretY + Math.sin(s.aimAngle || 0) * 24));
      ctx.stroke();
    }
    const sprite = SHIP_SPRITE_CACHE[def.id] && SHIP_SPRITE_CACHE[def.id][spriteKey];
    ctx.save();
    if (!opts.isPreview) {
      ctx.translate(Math.round(s.x), Math.round(s.y - hh * 0.36));
      ctx.scale(s.facing || 1, 1);
    }
    if (sprite) ctx.drawImage(sprite, -Math.round(hw * 0.5), -Math.round(hh * 0.5), hw, hh);
    ctx.restore();
    return;
  }

  // TIER 2 (HIGH) & TIER 3 (ULTRA): Realistic Naval Warships & Submarines!
  const isUltra = tier >= 3;
  const halfW = hw * 0.5;
  const halfH = hh * 0.5;

  // Draw articulated gun barrel in world space first (for surface warships)
  if (!s.isSubmarine) {
    const turretX = opts.isPreview ? (halfW * 0.56) : (s.x + (s.facing || 1) * (hw * 0.28));
    const turretY = opts.isPreview ? (-halfH * 0.26) : (s.y - hh * 0.62);
    const aimAng = opts.isPreview ? -0.35 : (s.aimAngle || -0.35);
    const barrelLen = def.isNavalArtillery || def.shellBurst >= 3 ? 29 : 25;
    const bw = def.shellBurst >= 3 || s.isOverpowered ? 5.2 : 3.8;
    ctx.save();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = bw + 2;
    ctx.beginPath();
    ctx.moveTo(turretX, turretY);
    ctx.lineTo(turretX + Math.cos(aimAng) * barrelLen, turretY + Math.sin(aimAng) * barrelLen);
    ctx.stroke();

    ctx.strokeStyle = s.isOverpowered ? '#38bdf8' : '#e2e8f0';
    ctx.lineWidth = bw;
    ctx.beginPath();
    ctx.moveTo(turretX, turretY);
    ctx.lineTo(turretX + Math.cos(aimAng) * barrelLen, turretY + Math.sin(aimAng) * barrelLen);
    ctx.stroke();

    if (isUltra) {
      // Muzzle brake & recoil collar
      const mx = turretX + Math.cos(aimAng) * (barrelLen - 2);
      const my = turretY + Math.sin(aimAng) * (barrelLen - 2);
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(mx, my, bw * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.save();
  if (!opts.isPreview) {
    ctx.translate(Math.round(s.x), Math.round(s.y - hh * 0.36));
    ctx.scale(s.facing || 1, 1);
  }

  if (s.isSubmarine) {
    // Sleek Hydrodynamic Submarine Hull (Virginia SSN / Ohio SSGN)
    const isOhio = def.id === 'ohio';
    const subGrad = makeLinearGrad(ctx, 0, -halfH * 0.35, 0, halfH * 0.55, [
      [0, pal.L],
      [0.28, pal.B],
      [0.65, pal.D],
      [1, '#090f1a']
    ], pal.D);

    // Conning tower sail + hydroplane dive fin + masts
    ctx.fillStyle = makeLinearGrad(ctx, 0, -halfH, 0, -2, [[0, pal.L], [0.5, pal.S], [1, pal.D]], pal.S);
    ctx.strokeStyle = pal.O;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-6, -2);
    ctx.lineTo(-3, -halfH * 0.92);
    ctx.lineTo(10, -halfH * 0.92);
    ctx.lineTo(13, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Periscope / deep-sea radar snorkel mast
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(3, -halfH * 0.92);
    ctx.lineTo(3, -halfH * 1.24);
    ctx.lineTo(6, -halfH * 1.24);
    ctx.stroke();

    // Fairwater diving plane
    ctx.fillStyle = pal.W;
    ctx.fillRect(-1, -halfH * 0.55, 10, 2.5);

    // Streamlined pressure hull
    ctx.fillStyle = subGrad;
    ctx.beginPath();
    ctx.moveTo(-halfW * 0.92, 3);
    ctx.lineTo(-halfW * 0.65, -4);
    ctx.lineTo(halfW * 0.72, -4);
    ctx.quadraticCurveTo(halfW, -2, halfW, 4);
    ctx.quadraticCurveTo(halfW, 11, halfW * 0.72, 12);
    ctx.lineTo(-halfW * 0.68, 11);
    ctx.lineTo(-halfW * 0.92, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Vertical tail rudder & spinning bronze screw propeller
    ctx.fillStyle = pal.D;
    ctx.beginPath();
    ctx.moveTo(-halfW * 0.82, 0);
    ctx.lineTo(-halfW * 0.96, -8);
    ctx.lineTo(-halfW * 0.78, -8);
    ctx.lineTo(-halfW * 0.7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const screwH = 4 + Math.abs(Math.sin(timeSec * 22)) * 4;
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-halfW * 0.98, 4 - screwH * 0.5, 3, screwH);

    // Ohio SSGN dorsal VLS missile bay hatches (HIGH+)
    if (isOhio) {
      ctx.fillStyle = '#475569';
      for (let h = 0; h < 5; h++) ctx.fillRect(-halfW * 0.45 + h * 7, -4.5, 5, 2);
    }

    // ULTRA: Anechoic hull tile seams, specular top spine, bow torpedo doors, sail nav strobe & cavitation sheen!
    if (isUltra) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.fillRect(-halfW * 0.56, -2.5, halfW * 1.24, 2);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.52)';
      ctx.lineWidth = 1;
      for (let seam = -2; seam <= 2; seam++) {
        const sx = seam * (halfW * 0.24);
        ctx.beginPath();
        ctx.moveTo(sx, -3.5);
        ctx.lineTo(sx, 11);
        ctx.stroke();
      }
      // Bow torpedo tube shutters & periscope optics lens
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(halfW * 0.72, 1, 4, 2);
      ctx.fillRect(halfW * 0.72, 5, 4, 2);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(6.5, -halfH * 1.24, 1.5, 0, Math.PI * 2);
      ctx.fill();
      // Sail bridge navigation light
      ctx.fillStyle = s.team === 'blue' ? '#4ade80' : '#fb7185';
      ctx.beginPath();
      ctx.arc(9, -halfH * 0.76, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Surface Warship Multi-Tier Armored Superstructure & Flared Steel Hull
  const isTrimaran = def.id === 'independence_x';
  const isStealthShip = def.id === 'viper' || isTrimaran;
  const isDread = def.id === 'titan';

  // Aft & Mid Superstructure Deckhouse
  const supGrad = makeLinearGrad(ctx, 0, -halfH * 0.95, 0, 2, [
    [0, '#94a3b8'],
    [0.5, pal.S],
    [1, '#334155']
  ], pal.S);
  ctx.fillStyle = supGrad;
  ctx.strokeStyle = pal.O;
  ctx.lineWidth = 1.4;

  ctx.beginPath();
  if (isStealthShip) {
    // Faceted stealth radar-evading superstructure
    ctx.moveTo(-halfW * 0.42, 2);
    ctx.lineTo(-halfW * 0.3, -halfH * 0.65);
    ctx.lineTo(halfW * 0.16, -halfH * 0.72);
    ctx.lineTo(halfW * 0.3, 2);
  } else {
    // Classic Aegis / Cruiser tiered superstructure
    ctx.moveTo(-halfW * 0.52, 2);
    ctx.lineTo(-halfW * 0.48, -halfH * 0.46);
    ctx.lineTo(-halfW * 0.24, -halfH * 0.46);
    ctx.lineTo(-halfW * 0.18, -halfH * 0.85);
    ctx.lineTo(halfW * 0.16, -halfH * 0.85);
    ctx.lineTo(halfW * 0.24, -halfH * 0.42);
    ctx.lineTo(halfW * 0.34, 2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bridge glass windows (glowing cyan/white reflection)
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(-halfW * 0.08, -halfH * 0.72, halfW * 0.2, 3.6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.fillRect(-halfW * 0.05, -halfH * 0.72, halfW * 0.08, 1.5);

  // Phased-Array Radar Mast & Animated Spinning Radar Bar
  const mastX = -halfW * 0.02;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(mastX, -halfH * 0.82);
  ctx.lineTo(mastX, -halfH * 1.24);
  ctx.stroke();

  const barW = 5 + Math.abs(Math.cos(timeSec * 3.8 + (s.id || 0))) * 14;
  ctx.fillStyle = pal.R;
  ctx.fillRect(mastX - barW * 0.5, -halfH * 1.28, barW, 3.2);

  // Forward Main Cannon Turret Housing (plus aft turret on Dreadnought / Cruiser!)
  ctx.fillStyle = makeLinearGrad(ctx, 0, -halfH * 0.45, 0, 2, [[0, pal.W], [0.5, pal.S], [1, '#1e293b']], pal.S);
  ctx.beginPath();
  ctx.moveTo(halfW * 0.42, 2);
  ctx.lineTo(halfW * 0.48, -halfH * 0.36);
  ctx.lineTo(halfW * 0.66, -halfH * 0.32);
  ctx.lineTo(halfW * 0.69, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isDread || def.id === 'kraken') {
    ctx.fillRect(-halfW * 0.68, -halfH * 0.28, halfW * 0.18, halfH * 0.3);
    ctx.strokeRect(-halfW * 0.68, -halfH * 0.28, halfW * 0.18, halfH * 0.3);
  }

  // Main Flared Steel Hull with Metallic Top-to-Bottom Gradient
  const hullGrad = makeLinearGrad(ctx, 0, 0, 0, halfH * 0.85, [
    [0, pal.L],
    [0.25, pal.B],
    [0.72, pal.D],
    [1, '#0f172a']
  ], pal.B);
  ctx.fillStyle = hullGrad;
  ctx.beginPath();
  ctx.moveTo(-halfW * 0.94, 1);
  ctx.lineTo(halfW * 0.98, 0);
  ctx.lineTo(halfW * 0.82, halfH * 0.72);
  ctx.lineTo(-halfW * 0.86, halfH * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crimson anti-fouling lower waterline band
  ctx.fillStyle = '#991b1b';
  ctx.fillRect(-halfW * 0.85, halfH * 0.54, halfW * 1.68, halfH * 0.18);

  if (isUltra) {
    // Specular deck rim highlight, hull plating rivets, VLS cell hatch, nav strobe & dynamic bow wave spray
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(-halfW * 0.88, 1.5, halfW * 1.78, 2);
    ctx.fillStyle = pal.Y;
    ctx.fillRect(halfW * 0.28, 0, 12, 2.5); // VLS hatch markings
    ctx.fillStyle = '#1e293b';
    for (let p = -3; p <= 3; p++) {
      ctx.fillRect(p * (halfW * 0.18), 5.5, 3, 2); // Hull portholes/scuppers
    }
    if (!opts.isPreview && Math.sin(timeSec * 6 + (s.id || 0)) > 0.4) {
      ctx.fillStyle = s.team === 'blue' ? '#4ade80' : '#fb7185';
      ctx.beginPath();
      ctx.arc(mastX, -halfH * 1.32, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!opts.isPreview && Math.abs(s.vx || 0) > 12) {
      // Dynamic white bow-wave curl when cutting through ocean swells!
      ctx.strokeStyle = 'rgba(240, 249, 255, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(halfW * 0.9, halfH * 0.65);
      ctx.quadraticCurveTo(halfW * 1.06, halfH * 0.35, halfW * 0.84, halfH * 0.38);
      ctx.stroke();
    }
  }

  ctx.restore();
}

// =========================================================================
// 3. GROUND ARMOR MODELS (MBTs, AA Tanks, Artillery & M142 HIMARS!)
// =========================================================================
export function drawTankModel(ctx, t, opts = {}) {
  const tier = getTier(opts.tier);
  const timeSec = opts.timeSec !== undefined ? opts.timeSec : (state.match.timeSec || 0);
  const def = t.def;
  const spriteKey = t.isDrone
    ? 'drone'
    : (t.paletteKey || (TANK_SPRITE_CACHE[def.id] && TANK_SPRITE_CACHE[def.id][t.team] ? t.team : 'red'));
  const pal = resolvePalette(TANK_PALETTES, spriteKey, 'blue');
  const hw = t.hullW || def.hullW || 78;
  const hh = t.hullH || def.hullH || 34;

  // TIER 1: Classic Pixel Tank / AA / Artillery / HIMARS
  if (tier === 1) {
    if (!opts.isPreview) {
      const turretX = t.x + (t.facing || 1) * 10;
      const turretY = t.y - 24;
      ctx.strokeStyle = t.isOverpowered ? '#38bdf8' : '#cbd5e1';
      ctx.lineWidth = t.isOverpowered ? 5 : 3.5;
      ctx.beginPath();
      ctx.moveTo(Math.round(turretX), Math.round(turretY));
      ctx.lineTo(Math.round(turretX + Math.cos(t.aimAngle || 0) * 26), Math.round(turretY + Math.sin(t.aimAngle || 0) * 26));
      ctx.stroke();
    }
    const sprite = TANK_SPRITE_CACHE[def.id] && TANK_SPRITE_CACHE[def.id][spriteKey];
    ctx.save();
    if (!opts.isPreview) {
      ctx.translate(Math.round(t.x), Math.round(t.y - hh * 0.44));
      ctx.rotate(t.slope || 0);
      ctx.scale(t.facing || 1, 1);
    }
    if (sprite) ctx.drawImage(sprite, -Math.round(hw * 0.5), -Math.round(hh * 0.5), hw, hh);
    ctx.restore();
    return;
  }

  // TIER 2 (HIGH) & TIER 3 (ULTRA): Realistic Military Armor & HIMARS Models!
  const isUltra = tier >= 3;
  const halfW = hw * 0.5;
  const halfH = hh * 0.5;
  const isHimars = Boolean(def.isHimars);
  const isAA = Boolean(def.isAA);
  const isArty = Boolean(def.isArtillery);
  const wheelSpin = ((t.x || 0) * 0.18);

  // Articulated Cannon Barrel (for non-HIMARS armored vehicles)
  if (!isHimars) {
    const turretX = opts.isPreview ? 6 : (t.x + (t.facing || 1) * 10);
    const turretY = opts.isPreview ? -6 : (t.y - 24);
    const aimAng = opts.isPreview ? -0.16 : (t.aimAngle || -0.16);
    const bLen = isArty ? 34 : (def.id === 'leopard' ? 32 : 28);
    const bw = t.isOverpowered ? 5.2 : (isArty ? 4.8 : (isAA ? 3.2 : 4.0));
    const drawBarrel = (yOff = 0) => {
      ctx.save();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = bw + 2;
      ctx.beginPath();
      ctx.moveTo(turretX, turretY + yOff);
      ctx.lineTo(turretX + Math.cos(aimAng) * bLen, turretY + yOff + Math.sin(aimAng) * bLen);
      ctx.stroke();
      ctx.strokeStyle = t.isOverpowered ? '#38bdf8' : '#e2e8f0';
      ctx.lineWidth = bw;
      ctx.beginPath();
      ctx.moveTo(turretX, turretY + yOff);
      ctx.lineTo(turretX + Math.cos(aimAng) * bLen, turretY + yOff + Math.sin(aimAng) * bLen);
      ctx.stroke();
      if (isUltra) {
        // Bore evacuator (fume extractor) + slotted muzzle brake
        const ex = turretX + Math.cos(aimAng) * (bLen * 0.52);
        const ey = turretY + yOff + Math.sin(aimAng) * (bLen * 0.52);
        ctx.fillStyle = pal.S || '#64748b';
        ctx.beginPath();
        ctx.arc(ex, ey, bw * 0.72, 0, Math.PI * 2);
        ctx.fill();
        const mx = turretX + Math.cos(aimAng) * (bLen - 1);
        const my = turretY + yOff + Math.sin(aimAng) * (bLen - 1);
        ctx.fillStyle = '#334155';
        ctx.fillRect(mx - 2.5, my - 2.5, 5, 5);
      }
      ctx.restore();
    };
    drawBarrel(0);
    if (isAA) drawBarrel(-4);
  }

  ctx.save();
  if (!opts.isPreview) {
    ctx.translate(Math.round(t.x), Math.round(t.y - hh * 0.44));
    ctx.rotate(t.slope || 0);
    ctx.scale(t.facing || 1, 1);
  }

  const hullGrad = makeLinearGrad(ctx, 0, -halfH * 0.5, 0, halfH * 0.5, [
    [0, pal.L],
    [0.42, pal.B],
    [0.88, pal.D],
    [1, '#0f172a']
  ], pal.B);

  if (isHimars) {
    // M142 HIMARS 6x6 Armored Tactical Rocket Truck!
    // Elevated Hydraulic 6-Tube HIMARS Missile Pod on Rear Bed
    ctx.save();
    ctx.translate(-12, -2);
    ctx.rotate(-0.46);
    const podGrad = makeLinearGrad(ctx, -18, -14, 18, 2, [[0, pal.L], [0.45, pal.B], [1, pal.D]], pal.B);
    ctx.fillStyle = podGrad;
    ctx.strokeStyle = pal.O;
    ctx.lineWidth = 1.5;
    ctx.fillRect(-18, -13, 34, 13);
    ctx.strokeRect(-18, -13, 34, 13);
    // 6-Tube Rocket Pod Front Grille + High-Vis Rocket Tips
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(12, -11.5, 4, 10);
    ctx.fillStyle = pal.Y;
    ctx.fillRect(-16, -11, 24, 3);
    if (isUltra) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(13, -10.5, 2.5, 3);
      ctx.fillRect(13, -6, 2.5, 3);
    }
    ctx.restore();

    // Hydraulic Lifting Piston
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-4, 4); ctx.lineTo(4, -7);
    ctx.stroke();

    // Heavy FMTV Truck Flatbed Chassis & Armored Cab
    ctx.fillStyle = hullGrad;
    ctx.strokeStyle = pal.O;
    ctx.lineWidth = 1.4;
    ctx.fillRect(-halfW * 0.9, 1, halfW * 1.4, 8);
    ctx.strokeRect(-halfW * 0.9, 1, halfW * 1.4, 8);

    // Armored Forward Truck Cab
    ctx.beginPath();
    ctx.moveTo(halfW * 0.34, 9);
    ctx.lineTo(halfW * 0.34, -10);
    ctx.lineTo(halfW * 0.78, -10);
    ctx.lineTo(halfW * 0.94, -2);
    ctx.lineTo(halfW * 0.94, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tinted Armored Windshield + Specular Glint
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(halfW * 0.62, -8);
    ctx.lineTo(halfW * 0.78, -8);
    ctx.lineTo(halfW * 0.89, -2);
    ctx.lineTo(halfW * 0.62, -2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillRect(halfW * 0.65, -7, 4, 2);

    // 3 Heavy Off-Road Rubber Tires with Rotating Steel Wheel Hubs
    for (const wx of [-halfW * 0.64, -halfW * 0.22, halfW * 0.62]) {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(wx, 10.5, 6.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = pal.W;
      ctx.beginPath();
      ctx.arc(wx, 10.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
      if (isUltra) {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(wx + Math.cos(wheelSpin) * 2.8, 10.5 + Math.sin(wheelSpin) * 2.8);
        ctx.lineTo(wx - Math.cos(wheelSpin) * 2.8, 10.5 - Math.sin(wheelSpin) * 2.8);
        ctx.stroke();
      }
    }

    if (isUltra) {
      // Glowing LED truck headlight
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(halfW * 0.91, 1.5, 3.5, 3);
    }

    ctx.restore();
    return;
  }

  // Tracked Armored Vehicles (MBT / IFV / AA / Artillery)
  // 1. Armored Track Assembly + 6 Individual Shaded Road Wheels
  ctx.fillStyle = '#1e293b';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-halfW * 0.82, 4);
  ctx.lineTo(halfW * 0.84, 4);
  ctx.lineTo(halfW * 0.92, 10);
  ctx.lineTo(halfW * 0.80, halfH * 0.92);
  ctx.lineTo(-halfW * 0.80, halfH * 0.92);
  ctx.lineTo(-halfW * 0.92, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const wheelCount = 6;
  for (let w = 0; w < wheelCount; w++) {
    const wx = -halfW * 0.66 + (w / (wheelCount - 1)) * (halfW * 1.32);
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(wx, 10.8, 4.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.W;
    ctx.beginPath();
    ctx.arc(wx, 10.8, 1.9, 0, Math.PI * 2);
    ctx.fill();
    if (isUltra) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(wx, 10.8);
      ctx.lineTo(wx + Math.cos(wheelSpin + w) * 3.4, 10.8 + Math.sin(wheelSpin + w) * 3.4);
      ctx.stroke();
    }
  }

  // 2. Sloped Composite Hull & Armored Side Skirts
  ctx.fillStyle = hullGrad;
  ctx.strokeStyle = pal.O;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-halfW * 0.9, 6);
  ctx.lineTo(-halfW * 0.84, -2);
  ctx.lineTo(halfW * 0.64, -2);
  ctx.lineTo(halfW * 0.96, 3);
  ctx.lineTo(halfW * 0.90, 7.5);
  ctx.lineTo(-halfW * 0.88, 7.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 3. Archetype-Specific Armored Turret
  const turGrad = makeLinearGrad(ctx, 0, -halfH * 0.95, 0, 0, [[0, pal.L], [0.45, pal.B], [1, pal.D]], pal.B);
  ctx.fillStyle = turGrad;
  ctx.beginPath();
  if (def.id === 't90m') {
    // Low cast dome turret with ERA bricks
    ctx.moveTo(-halfW * 0.44, -2);
    ctx.quadraticCurveTo(-halfW * 0.36, -halfH * 0.86, 0, -halfH * 0.86);
    ctx.quadraticCurveTo(halfW * 0.44, -halfH * 0.84, halfW * 0.48, -2);
  } else if (isArty) {
    // Tall rear-mounted Paladin/Smerch turret box
    ctx.moveTo(-halfW * 0.72, -2);
    ctx.lineTo(-halfW * 0.66, -halfH * 0.98);
    ctx.lineTo(halfW * 0.18, -halfH * 0.98);
    ctx.lineTo(halfW * 0.28, -2);
  } else if (isAA) {
    // Boxy ADATS / Shilka SPAA radar turret
    ctx.moveTo(-halfW * 0.48, -2);
    ctx.lineTo(-halfW * 0.42, -halfH * 0.88);
    ctx.lineTo(halfW * 0.32, -halfH * 0.88);
    ctx.lineTo(halfW * 0.42, -2);
  } else {
    // Sleek angular NATO composite turret (Abrams / Leopard / Bradley)
    ctx.moveTo(-halfW * 0.54, -2);
    ctx.lineTo(-halfW * 0.48, -halfH * 0.84);
    ctx.lineTo(halfW * 0.24, -halfH * 0.84);
    ctx.lineTo(halfW * 0.50, -halfH * 0.38);
    ctx.lineTo(halfW * 0.44, -2);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // AA Animated Spinning Air-Search Radar Dish
  if (isAA) {
    const dw = 4 + Math.abs(Math.cos(timeSec * 5.2 + (t.id || 0))) * 14;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-4, -halfH * 0.88);
    ctx.lineTo(-4, -halfH * 1.18);
    ctx.stroke();
    ctx.fillStyle = pal.R;
    ctx.fillRect(-4 - dw * 0.5, -halfH * 1.26, dw, 4);
  }

  // Commander Optics Cupola & Team Stripe
  ctx.fillStyle = pal.Y;
  ctx.fillRect(-halfW * 0.22, -halfH * 0.52, halfW * 0.32, 2.6);

  if (isUltra) {
    // Upper turret specular gleam, ERA panel lines, commander thermal optic glow, whip antenna & headlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.fillRect(-halfW * 0.4, -halfH * 0.8, halfW * 0.55, 2);

    ctx.fillStyle = '#34d399';
    ctx.fillRect(halfW * 0.06, -halfH * 0.96, 5, 3); // Commander thermal optic

    // Warm armored front headlight
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(halfW * 0.85, 1.5, 4, 2.8);

    // Flexible whip radio antenna swaying with motion
    const sway = Math.sin(timeSec * 5 + (t.id || 0)) * 2.5 - (t.vx || 0) * 0.03;
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-halfW * 0.42, -halfH * 0.82);
    ctx.lineTo(-halfW * 0.48 + sway, -halfH * 1.48);
    ctx.stroke();
  }

  ctx.restore();
}

// =========================================================================
// 4. ATTACK HELICOPTER GUNSHIP MODELS (Apache, Ka-52, Viper, Hind)
// =========================================================================
export function drawHeliModel(ctx, h, opts = {}) {
  const tier = getTier(opts.tier);
  const timeSec = opts.timeSec !== undefined ? opts.timeSec : (state.match.timeSec || 0);
  const def = h.def;
  const spriteKey = h.isDrone
    ? 'drone'
    : (h.paletteKey || (HELI_SPRITE_CACHE[def.id] && HELI_SPRITE_CACHE[def.id][h.team] ? h.team : 'red'));
  const pal = resolvePalette(HELI_PALETTES, spriteKey, 'blue');
  const hw = h.hullW || def.hullW || 82;
  const hh = h.hullH || def.hullH || 34;
  const rotorPhase = h.rotorPhase !== undefined ? h.rotorPhase : (timeSec * 30);

  ctx.save();
  if (!opts.isPreview) {
    ctx.translate(Math.round(h.x), Math.round(h.y));
    ctx.rotate(h.tilt || 0);
    ctx.scale(h.facing || 1, 1);
  }

  // TIER 1: Classic Pixel Helicopter
  if (tier === 1) {
    const mainSpan = Math.round(32 + Math.abs(Math.cos(rotorPhase)) * 34);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillRect(-mainSpan, -Math.round(hh * 0.52) - 4, mainSpan * 2, 3);
    const tailR = Math.round(5 + Math.abs(Math.sin(rotorPhase * 1.6)) * 5);
    ctx.fillRect(-Math.round(hw * 0.45), -tailR - 2, 2, tailR * 2);
    const sprite = HELI_SPRITE_CACHE[def.id] && HELI_SPRITE_CACHE[def.id][spriteKey];
    if (sprite) ctx.drawImage(sprite, -Math.round(hw * 0.5), -Math.round(hh * 0.5), hw, hh);
    ctx.restore();
    return;
  }

  // TIER 2 (HIGH) & TIER 3 (ULTRA): Realistic Attack Gunship Models!
  const isUltra = tier >= 3;
  const isCoaxial = def.id === 'ka52';
  const isHind = def.id === 'hind';
  const halfW = hw * 0.5;
  const halfH = hh * 0.5;

  const bodyGrad = makeLinearGrad(ctx, 0, -halfH * 0.55, 0, halfH * 0.55, [
    [0, pal.L],
    [0.4, pal.B],
    [0.85, pal.D],
    [1, '#0f172a']
  ], pal.B);

  // 1. Landing Gear Wheels / Skids
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  if (def.id === 'viper_heli') {
    // AH-1Z skids
    ctx.beginPath();
    ctx.moveTo(-8, 7); ctx.lineTo(-10, 14);
    ctx.moveTo(12, 7); ctx.lineTo(14, 14);
    ctx.moveTo(-18, 14); ctx.lineTo(22, 14);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(10, 7); ctx.lineTo(13, 14);
    ctx.moveTo(-26, 4); ctx.lineTo(-28, 11);
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(13, 14.5, 3.0, 0, Math.PI * 2);
    ctx.arc(-28, 11.5, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Tapered Tail Boom, Stabilizer & Tail Fin
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = pal.O;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-halfW * 0.92, -3);
  ctx.lineTo(-halfW * 0.98, -14);
  ctx.lineTo(-halfW * 0.80, -14);
  ctx.lineTo(-halfW * 0.68, -4);
  ctx.lineTo(-10, -6);
  ctx.lineTo(-10, 4);
  ctx.lineTo(-halfW * 0.84, 1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Spinning Tail Rotor Disc (non-coaxial gunships)
  if (!isCoaxial) {
    const tailX = -halfW * 0.88;
    const tailY = -8;
    ctx.fillStyle = isUltra ? 'rgba(226, 232, 240, 0.25)' : 'rgba(226, 232, 240, 0.45)';
    ctx.beginPath();
    ctx.arc(tailX, tailY, 8, 0, Math.PI * 2);
    ctx.fill();
    const tr = 7;
    const ta = rotorPhase * 1.8;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(tailX + Math.cos(ta) * tr, tailY + Math.sin(ta) * tr);
    ctx.lineTo(tailX - Math.cos(ta) * tr, tailY - Math.sin(ta) * tr);
    ctx.stroke();
  }

  // 3. Armored Gunship Fuselage & Twin Turbine Nacelle
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-16, -6);
  ctx.lineTo(-6, -10);
  ctx.lineTo(14, -9);
  ctx.lineTo(32, -2);
  ctx.lineTo(isHind ? 35 : 33, 5);
  ctx.lineTo(22, 9);
  ctx.lineTo(-14, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Stub Weapon Wing + Underwing Hellfire Missiles & Rocket Pod
  ctx.fillStyle = pal.D;
  ctx.beginPath();
  ctx.moveTo(-8, 1);
  ctx.lineTo(10, 1);
  ctx.lineTo(6, 7);
  ctx.lineTo(-10, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(-4, 7.5, 11, 2.4);
  ctx.fillStyle = '#f97316';
  ctx.fillRect(5, 7.5, 3, 2.4);

  // 4. Tandem Armored Glass Canopy with Specular Reflection
  const canGrad = makeLinearGrad(ctx, 8, -10, 26, 2, [
    [0, '#e0f2fe'],
    [0.35, '#38bdf8'],
    [0.85, '#0c4a6e'],
    [1, '#020617']
  ], '#38bdf8');
  ctx.fillStyle = canGrad;
  ctx.beginPath();
  ctx.moveTo(4, -2);
  ctx.lineTo(8, -9.5);
  ctx.lineTo(20, -8.5);
  ctx.lineTo(29, -2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.fillRect(11, -7.8, 7, 1.8);

  // 5. Nose FLIR / TADS Targeting Turret + Articulated 30mm Chin Gun
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(33, 2, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#34d399';
  ctx.beginPath();
  ctx.arc(34.5, 1.5, 1.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(22, 8);
  ctx.lineTo(35, 11);
  ctx.stroke();

  // 6. Rotor Mast, Longbow Radar Dome & Translucent Spinning Main Rotor Disc(s)
  const mastX = 2;
  const drawRotorDisc = (ry, span) => {
    const discGrad = makeRadialGrad(ctx, mastX, ry, 2, mastX, ry, span, [
      [0, 'rgba(241, 245, 249, 0.58)'],
      [0.65, 'rgba(203, 213, 225, 0.28)'],
      [1, 'rgba(248, 250, 252, 0.05)']
    ], 'rgba(226, 232, 240, 0.4)');
    ctx.fillStyle = discGrad;
    drawEllipsePath(ctx, mastX, ry, span, isUltra ? 3.2 : 2.2);
    ctx.fill();
    const bladeLen = span * (0.45 + 0.55 * Math.abs(Math.cos(rotorPhase)));
    ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
    ctx.fillRect(mastX - bladeLen, ry - 1.2, bladeLen * 2, 2.4);
  };

  ctx.fillStyle = '#334155';
  ctx.fillRect(mastX - 2, -17, 4, 8);
  drawRotorDisc(-16, isUltra ? 48 : 44);
  if (isCoaxial) {
    ctx.fillRect(mastX - 1.5, -23, 3, 7);
    drawRotorDisc(-22, isUltra ? 44 : 40);
  }

  if (isUltra) {
    // Longbow Mast-Mounted Fire-Control Radar Dome (Apache / Ka-52) + Tail Beacon Strobe
    if (def.id === 'apache' || isCoaxial) {
      ctx.fillStyle = '#475569';
      drawEllipsePath(ctx, mastX, isCoaxial ? -25.5 : -19.5, 6.5, 3.2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (!opts.isPreview && Math.sin(timeSec * 7 + (h.id || 0)) > 0.55) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(-halfW * 0.89, -15, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

// =========================================================================
// 5. MENU PREVIEW CARD RENDERER (Live-Upgrades Preview Cards with GFX Tier!)
// =========================================================================
export function drawPreviewModel(ctx, width, height, category, def) {
  ctx.clearRect(0, 0, width, height);
  const tier = getTier();
  ctx.imageSmoothingEnabled = tier >= 2;
  ctx.webkitImageSmoothingEnabled = tier >= 2;

  if (tier === 1) {
    const cache = category === 'heli'
      ? HELI_SPRITE_CACHE
      : (category === 'sea' ? SHIP_SPRITE_CACHE : (category === 'ground' ? TANK_SPRITE_CACHE : SPRITE_CACHE));
    if (cache[def.id] && cache[def.id].blue) {
      ctx.drawImage(cache[def.id].blue, 0, 0, width, height);
    }
    return;
  }

  ctx.save();
  ctx.translate(width * 0.5, height * 0.56);
  const dummyTime = 1.2;
  if (category === 'heli') {
    const sx = (width * 0.88) / Math.max(82, def.hullW || 82);
    ctx.scale(sx, sx);
    drawHeliModel(ctx, { def, team: 'blue', facing: 1, hullW: def.hullW, hullH: def.hullH, rotorPhase: 0.4 }, { isPreview: true, timeSec: dummyTime });
  } else if (category === 'sea') {
    const sx = (width * 0.86) / Math.max(108, def.hullW || 112);
    ctx.scale(sx, sx);
    drawShipModel(ctx, { def, team: 'blue', facing: 1, isSubmarine: Boolean(def.isSubmarine), hullW: def.hullW, hullH: def.hullH }, { isPreview: true, timeSec: dummyTime });
  } else if (category === 'ground') {
    const sx = (width * 0.86) / Math.max(76, def.hullW || 78);
    ctx.scale(sx, sx);
    drawTankModel(ctx, { def, team: 'blue', facing: 1, hullW: def.hullW, hullH: def.hullH, x: 0 }, { isPreview: true, timeSec: dummyTime });
  } else {
    const sx = (width * 0.90) / 72;
    ctx.scale(sx, sx);
    drawPlaneModel(ctx, { def, team: 'blue', upright: 1, throttle: 80 }, { isPreview: true, timeSec: dummyTime });
  }
  ctx.restore();
}
