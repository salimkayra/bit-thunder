// Ocean world renderer, Blue Aircraft Carrier, pixel warships, ballistic/CCIP sights, and naval CRT radar/HUD.
import { WORLD_W, WORLD_H, PX_TO_M, SUN_POS, RADAR_RANGES, clamp } from './constants.js';
import { SEA_SURFACE_Y, SEA_FLOOR_Y, CARRIER_BLUE, DEEP_SEA_RADAR_MAX_M } from './seaConstants.js';
import { SPRITE_CACHE, SHIP_SPRITE_CACHE, CLOUDS } from './sprites.js';
import { audio } from './audio.js';
import { state, updateHullPaperDoll } from './state.js';
import {
  SHELL_GRAVITY,
  getShipRadarMode,
  evaluateShipRadarDetection,
  computeBallisticSplashX,
  computeBombImpactX
} from './seaEntities.js';
import { solvePredictiveBallisticAim } from './ballistics.js';
import { drawWorldAvionicsReticles, drawPixelCat } from './renderer.js';
import { renderDrones } from './drones.js';

export function updateSeaCamera(dt) {
  if (state.gameState === 'MENU') {
    const focus = state.ships.find((s) => s.alive) || { x: WORLD_W / 2, vx: 0 };
    state.cam.targetX = focus.x + focus.vx * 0.4;
    state.cam.targetY = SEA_SURFACE_Y - 170;
  } else if (state.playerPilot && state.playerPilot.alive) {
    state.cam.targetX = state.playerPilot.x;
    state.cam.targetY = state.playerPilot.y - 60;
  } else if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
    state.cam.targetX = state.playerPlane.x + Math.cos(state.playerPlane.angle) * 145;
    state.cam.targetY = state.playerPlane.y + Math.sin(state.playerPlane.angle) * 85 + 35;
  } else if (state.activeGuidedMissile && state.activeGuidedMissile.life > 0) {
    const gm = state.activeGuidedMissile;
    if (gm.type === 'SUBORBITAL_MSL') {
      state.cam.targetX = gm.x + Math.cos(gm.angle) * 140;
      state.cam.targetY = gm.suborbitalPhase === 'TERMINAL' ? (gm.y + 135) : (gm.y - 35);
    } else {
      state.cam.targetX = gm.x + Math.cos(gm.angle) * 120;
      state.cam.targetY = gm.y + Math.sin(gm.angle) * 60;
    }
  } else if (state.activeDrone && state.activeDrone.alive) {
    state.cam.targetX = state.activeDrone.x + state.activeDrone.facing * 140;
    state.cam.targetY = state.activeDrone.y + 50;
  } else if (state.playerShip && state.playerShip.alive) {
    state.cam.targetX = state.playerShip.x + state.playerShip.facing * 230;
    state.cam.targetY = state.playerShip.isSubmarine ? (state.playerShip.y - 90) : (SEA_SURFACE_Y - 175);
  }

  const halfW = state.screenW / 2;
  const halfH = state.screenH / 2;
  state.cam.targetX = clamp(state.cam.targetX, halfW, Math.max(halfW, WORLD_W - halfW));
  state.cam.targetY = clamp(state.cam.targetY, halfH, Math.max(halfH, WORLD_H - halfH));

  state.cam.x += (state.cam.targetX - state.cam.x) * Math.min(1, 6.2 * dt);
  state.cam.y += (state.cam.targetY - state.cam.y) * Math.min(1, 6.2 * dt);

  if (state.cam.shake > 0) {
    state.cam.shake = Math.max(0, state.cam.shake - 28 * dt);
  }
}

export function drawAircraftCarrier(skyCtx) {
  const c = CARRIER_BLUE;
  const deckW = c.deckX2 - c.deckX1;
  const y = c.deckY;

  // Massive Naval Carrier Hull
  skyCtx.fillStyle = '#334155';
  skyCtx.beginPath();
  skyCtx.moveTo(c.deckX1 + 26, SEA_SURFACE_Y + 14);
  skyCtx.lineTo(c.deckX1, y + 6);
  skyCtx.lineTo(c.deckX2, y + 6);
  skyCtx.lineTo(c.deckX2 - 34, SEA_SURFACE_Y + 14);
  skyCtx.closePath();
  skyCtx.fill();

  // Red anti-fouling lower waterline stripe
  skyCtx.fillStyle = '#991b1b';
  skyCtx.fillRect(c.deckX1 + 24, SEA_SURFACE_Y - 2, deckW - 56, 8);

  // Armored Flight Deck Surface
  skyCtx.fillStyle = '#1e293b';
  skyCtx.fillRect(c.deckX1 - 8, y - 4, deckW + 16, 10);
  skyCtx.fillStyle = '#475569';
  skyCtx.fillRect(c.deckX1 - 6, y - 4, deckW + 12, 4);

  // White Centerline & Yellow Catapult/Arresting Markings
  skyCtx.fillStyle = '#f8fafc';
  for (let rx = c.deckX1 + 22; rx < c.deckX2 - 22; rx += 42) {
    skyCtx.fillRect(rx, y - 3, 20, 2);
  }
  skyCtx.fillStyle = '#facc15';
  skyCtx.fillRect(c.deckX1 + 14, y - 4, 8, 4);
  skyCtx.fillRect(c.deckX2 - 22, y - 4, 8, 4);

  // Carrier Island Superstructure & Spinning Radar Mast
  const ix = c.islandX;
  skyCtx.fillStyle = '#475569';
  skyCtx.fillRect(ix - 34, y - 58, 68, 54);
  skyCtx.fillStyle = '#1e3a8a';
  skyCtx.fillRect(ix - 30, y - 54, 60, 12);
  skyCtx.fillStyle = '#38bdf8';
  skyCtx.fillRect(ix - 24, y - 49, 48, 5); // Bridge glass
  skyCtx.fillStyle = '#f8fafc';
  skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
  skyCtx.textAlign = 'center';
  skyCtx.fillText('CVN-76', ix, y - 22);

  // Spinning Carrier Radar Dish
  skyCtx.strokeStyle = '#94a3b8';
  skyCtx.lineWidth = 2;
  skyCtx.beginPath();
  skyCtx.moveTo(ix, y - 58);
  skyCtx.lineTo(ix, y - 82);
  skyCtx.stroke();
  const dishW = Math.max(4, Math.abs(Math.cos(state.match.timeSec * 3.0)) * 24);
  skyCtx.fillStyle = '#e2e8f0';
  skyCtx.fillRect(Math.round(ix - dishW / 2), y - 88, Math.round(dishW), 7);

  // Pulsing Landing Guidance Beacon Lights on Stern
  const blink = Math.sin(state.match.timeSec * 6) > 0;
  skyCtx.fillStyle = blink ? '#4ade80' : '#166534';
  skyCtx.fillRect(c.deckX1 - 6, y - 8, 6, 4);
  skyCtx.fillRect(c.deckX2, y - 8, 6, 4);

  // Carrier mascot pixel cat sitting happily on the Blue Aircraft Carrier deck by the island!
  drawPixelCat(skyCtx, ix + 48, y - 4, 1);
}

export function drawShipBallisticReticle(skyCtx, s, viewX, viewY) {
  const muzzleX = s.x + s.facing * (s.hullW * 0.28);
  const muzzleY = s.y - s.hullH * 0.62;
  const speed = s.isOverpowered ? 1150 : s.def.shellSpeed;
  const vx = s.vx * 0.25 + Math.cos(s.aimAngle) * speed;
  const vy = Math.sin(s.aimAngle) * speed;

  // Dotted Ballistic Shell Arc Preview
  skyCtx.fillStyle = s.isOverpowered ? 'rgba(56, 189, 248, 0.72)' : 'rgba(253, 224, 71, 0.65)';
  for (let t = 0.15; t <= 5.5; t += 0.22) {
    const px = muzzleX + vx * t;
    const py = muzzleY + vy * t + 0.5 * SHELL_GRAVITY * t * t;
    if (py >= SEA_SURFACE_Y) break;
    skyCtx.fillRect(Math.round(px - 2), Math.round(py - 2), 4, 4);
  }

  // Water Impact Splash Reticle
  const splashX = computeBallisticSplashX(muzzleX, muzzleY, s.aimAngle, speed, SHELL_GRAVITY);
  skyCtx.strokeStyle = s.isOverpowered ? '#38bdf8' : '#fde047';
  skyCtx.lineWidth = 2;
  skyCtx.beginPath();
  skyCtx.arc(Math.round(splashX), SEA_SURFACE_Y, 12, 0, Math.PI * 2);
  skyCtx.stroke();
  skyCtx.beginPath();
  skyCtx.moveTo(splashX - 18, SEA_SURFACE_Y);
  skyCtx.lineTo(splashX + 18, SEA_SURFACE_Y);
  skyCtx.stroke();

  if (state.steerMode === 'MOUSE') {
    const mx = viewX + state.mouseState.clientX;
    const my = viewY + state.mouseState.clientY;
    skyCtx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    skyCtx.lineWidth = 2;
    skyCtx.beginPath();
    skyCtx.arc(mx, my, 12, 0, Math.PI * 2);
    skyCtx.stroke();
  }

  // Green CRT STT Radar Lock Box + Predictive Ballistic Fire-Control Solution!
  if (s.radarTarget && s.radarTarget.alive) {
    const rt = s.radarTarget;
    const distM = Math.hypot(rt.x - s.x, rt.y - s.y) * PX_TO_M;
    const boxW = rt.hullW ? Math.round(rt.hullW * 0.55) : 24;
    skyCtx.strokeStyle = '#4ade80';
    skyCtx.lineWidth = 2;
    skyCtx.strokeRect(Math.round(rt.x - boxW), Math.round(rt.y - 46), boxW * 2, 54);

    const fcc = solvePredictiveBallisticAim({
      muzzleX,
      muzzleY,
      shooterVx: s.vx,
      vxCarry: 0.25,
      targetX: rt.x,
      targetY: rt.y - 12,
      targetVx: rt.vx || 0,
      targetVy: rt.vy || 0,
      speed,
      gravity: SHELL_GRAVITY,
      minElev: 0.08,
      maxElev: 1.28,
      currentElevRad: s.turretElev,
      shooterFacing: s.facing
    });

    // Ghost recommended turret elevation guide line from cannon muzzle
    skyCtx.strokeStyle = fcc.onTarget ? 'rgba(74, 222, 128, 0.9)' : 'rgba(56, 189, 248, 0.72)';
    skyCtx.lineWidth = 2;
    skyCtx.setLineDash([4, 4]);
    skyCtx.beginPath();
    skyCtx.moveTo(Math.round(muzzleX), Math.round(muzzleY));
    skyCtx.lineTo(Math.round(muzzleX + Math.cos(fcc.aimAngle) * 76), Math.round(muzzleY + Math.sin(fcc.aimAngle) * 76));
    skyCtx.stroke();

    // Velocity lead vector & predicted impact crosshair on moving target!
    skyCtx.strokeStyle = '#38bdf8';
    skyCtx.lineWidth = 1.5;
    skyCtx.beginPath();
    skyCtx.moveTo(Math.round(rt.x), Math.round(rt.y - 12));
    skyCtx.lineTo(Math.round(fcc.leadX), Math.round(fcc.leadY));
    skyCtx.stroke();
    skyCtx.setLineDash([]);

    const lx = Math.round(fcc.leadX);
    const ly = Math.round(fcc.leadY);
    skyCtx.strokeStyle = fcc.onTarget ? '#4ade80' : '#38bdf8';
    skyCtx.lineWidth = 2;
    skyCtx.beginPath();
    skyCtx.arc(lx, ly, 10, 0, Math.PI * 2);
    skyCtx.moveTo(lx - 14, ly);
    skyCtx.lineTo(lx + 14, ly);
    skyCtx.moveTo(lx, ly - 14);
    skyCtx.lineTo(lx, ly + 14);
    skyCtx.stroke();

    skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
    skyCtx.fillStyle = fcc.onTarget ? '#4ade80' : '#6ee7b7';
    skyCtx.textAlign = 'center';
    skyCtx.fillText(`STT ${(distM / 1000).toFixed(1)}km • ${fcc.cueText}`, Math.round(rt.x), Math.round(rt.y + 24));
  }
}

export function drawBomberCCIPSight(skyCtx, p) {
  if (!p || !p.alive || p.abandoned || p.onGround || p.bombAmmo <= 0) return;
  const impX = computeBombImpactX(p);
  const splashR = p.def.bombSplash || 120;
  const alignedOnShip = state.ships.some((s) => s.alive && s.team !== p.team && Math.abs(s.x - impX) < s.hullW * 0.65 + splashR * 0.55);

  skyCtx.strokeStyle = alignedOnShip ? 'rgba(74, 222, 128, 0.85)' : 'rgba(251, 191, 36, 0.55)';
  skyCtx.lineWidth = alignedOnShip ? 2 : 1.5;
  skyCtx.setLineDash([5, 5]);
  skyCtx.beginPath();
  skyCtx.moveTo(p.x, p.y + 10);
  skyCtx.lineTo(impX, SEA_SURFACE_Y);
  skyCtx.stroke();
  skyCtx.setLineDash([]);

  // Show outer splash radius preview ring so aiming bombs is effortless!
  skyCtx.strokeStyle = alignedOnShip ? 'rgba(74, 222, 128, 0.42)' : 'rgba(253, 224, 71, 0.25)';
  skyCtx.lineWidth = 1.5;
  skyCtx.beginPath();
  skyCtx.arc(Math.round(impX), SEA_SURFACE_Y - 2, Math.round(splashR * 0.5), 0, Math.PI * 2);
  skyCtx.stroke();

  skyCtx.strokeStyle = alignedOnShip ? '#4ade80' : '#fde047';
  skyCtx.lineWidth = alignedOnShip ? 3 : 2;
  skyCtx.beginPath();
  skyCtx.arc(Math.round(impX), SEA_SURFACE_Y - 2, alignedOnShip ? 20 : 14, 0, Math.PI * 2);
  skyCtx.stroke();
  skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
  skyCtx.fillStyle = alignedOnShip ? '#4ade80' : '#fde047';
  skyCtx.textAlign = 'center';
  skyCtx.fillText(alignedOnShip ? '✓ DROP NOW!' : 'CCIP', Math.round(impX), SEA_SURFACE_Y + 20);
}

function drawSeaOffscreenIndicators(skyCtx, viewX, viewY) {
  const cx = viewX + state.screenW / 2;
  const cy = viewY + state.screenH / 2;
  const pad = 34;

  const drawArrow = (txWorld, tyWorld, color, label = '') => {
    if (txWorld >= viewX + 10 && txWorld <= viewX + state.screenW - 10 && tyWorld >= viewY + 10 && tyWorld <= viewY + state.screenH - 10) {
      return;
    }
    const ang = Math.atan2(tyWorld - cy, txWorld - cx);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const tx = Math.abs(cos) > 0.001 ? ((cos > 0 ? state.screenW / 2 - pad : -state.screenW / 2 + pad) / cos) : Infinity;
    const ty = Math.abs(sin) > 0.001 ? ((sin > 0 ? state.screenH / 2 - pad : -state.screenH / 2 + pad) / sin) : Infinity;
    const k = Math.min(Math.abs(tx), Math.abs(ty));
    const sx = state.screenW / 2 + cos * k;
    const sy = state.screenH / 2 + sin * k;

    skyCtx.save();
    skyCtx.translate(sx, sy);
    skyCtx.rotate(ang);
    skyCtx.fillStyle = color;
    skyCtx.beginPath();
    skyCtx.moveTo(11, 0);
    skyCtx.lineTo(-7, -6);
    skyCtx.lineTo(-4, 0);
    skyCtx.lineTo(-7, 6);
    skyCtx.closePath();
    skyCtx.fill();
    skyCtx.restore();

    if (label) {
      skyCtx.font = 'bold 9px "JetBrains Mono", monospace';
      skyCtx.fillStyle = color;
      skyCtx.textAlign = 'center';
      skyCtx.fillText(label, sx, sy + 16);
    }
  };

  // Show Blue Aircraft Carrier offscreen arrow in Bomber Mode (pulses gold if out of bombs!)
  if (state.selectedMode === 'sea_bomber') {
    const outOfBombs = state.playerPlane && state.playerPlane.bombAmmo <= 0;
    drawArrow(CARRIER_BLUE.x, CARRIER_BLUE.deckY, outOfBombs ? '#facc15' : '#38bdf8', outOfBombs ? 'REARM' : 'CVN');
  }

  for (const s of state.ships) {
    if (!s.alive || s.isPlayer) continue;
    const locked = (state.playerShip && state.playerShip.radarTarget === s) || (state.playerPlane && state.playerPlane.radarTarget === s);
    const col = s.team === 'blue' ? '#38bdf8' : (locked ? '#4ade80' : '#fb7185');
    drawArrow(s.x, s.y - 20, col);
  }
}

export function drawSuborbitalImpactGuide(skyCtx, m, surfaceYFn, maxWorldW = WORLD_W) {
  if (!m || m.type !== 'SUBORBITAL_MSL' || m.suborbitalPhase !== 'TERMINAL' || m.life <= 0) return;
  const dirX = Math.cos(m.angle);
  const dirY = Math.max(0.15, Math.sin(m.angle));
  let impX = m.x;
  let impY = surfaceYFn(m.x);
  for (let step = 1; step <= 80; step++) {
    const px = clamp(m.x + dirX * step * 60, 0, maxWorldW);
    const py = m.y + dirY * step * 60;
    const sy = surfaceYFn(px);
    if (py >= sy) {
      impX = px;
      impY = sy;
      break;
    }
    impX = px;
    impY = sy;
  }
  skyCtx.save();
  skyCtx.strokeStyle = 'rgba(251, 146, 60, 0.78)';
  skyCtx.lineWidth = 2;
  skyCtx.setLineDash([7, 5]);
  skyCtx.beginPath();
  skyCtx.moveTo(Math.round(m.x), Math.round(m.y));
  skyCtx.lineTo(Math.round(impX), Math.round(impY));
  skyCtx.stroke();
  skyCtx.setLineDash([]);

  skyCtx.strokeStyle = '#fb923c';
  skyCtx.lineWidth = 2.5;
  skyCtx.beginPath();
  skyCtx.arc(Math.round(impX), Math.round(impY - 2), 20, 0, Math.PI * 2);
  skyCtx.moveTo(Math.round(impX - 28), Math.round(impY - 2));
  skyCtx.lineTo(Math.round(impX + 28), Math.round(impY - 2));
  skyCtx.stroke();
  skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
  skyCtx.fillStyle = '#fde047';
  skyCtx.textAlign = 'center';
  skyCtx.fillText('☄️ IMPACT', Math.round(impX), Math.round(impY + 22));
  skyCtx.restore();
}

export function drawGuidedMissileOverlay(skyCtx, screenW, screenH) {
  const gm = state.activeGuidedMissile;
  if (state.gameState !== 'PLAYING' || !gm || gm.life <= 0) return;
  const cx = screenW / 2;
  const cy = screenH / 2;
  skyCtx.save();
  if (gm.type === 'SUBORBITAL_MSL') {
    const isBoost = gm.suborbitalPhase === 'BOOST';
    skyCtx.strokeStyle = isBoost ? 'rgba(56, 189, 248, 0.85)' : 'rgba(251, 146, 60, 0.9)';
    skyCtx.lineWidth = 2;
    skyCtx.strokeRect(cx - 155, cy - 92, 310, 184);
    skyCtx.beginPath();
    skyCtx.moveTo(cx - 26, cy); skyCtx.lineTo(cx + 26, cy);
    skyCtx.moveTo(cx, cy - 26); skyCtx.lineTo(cx, cy + 26);
    skyCtx.stroke();
    skyCtx.font = 'bold 12px "JetBrains Mono", monospace';
    skyCtx.fillStyle = isBoost ? '#38bdf8' : '#fde047';
    skyCtx.textAlign = 'center';
    if (isBoost) {
      skyCtx.fillText(
        `🚀 SUBORBITAL BOOST STAGE — CONTROL IN ${Math.max(0, gm.boostTimer).toFixed(1)}s`,
        cx,
        cy - 102
      );
    } else {
      const spdTag = gm.speedMode || 'CRUISE';
      skyCtx.fillText(
        `☄️ SUBORBITAL RE-ENTRY (CONSTANT DESCENT) • ${spdTag} (${Math.round(gm.speed)}) • ←→ AIM • ↑↓ DIVE • [Q/SPC/1-3] SPD`,
        cx,
        cy - 102
      );
    }
  } else {
    skyCtx.strokeStyle = 'rgba(74, 222, 128, 0.85)';
    skyCtx.lineWidth = 2;
    skyCtx.strokeRect(cx - 140, cy - 88, 280, 176);
    skyCtx.beginPath();
    skyCtx.moveTo(cx - 24, cy); skyCtx.lineTo(cx + 24, cy);
    skyCtx.moveTo(cx, cy - 24); skyCtx.lineTo(cx, cy + 24);
    skyCtx.stroke();
    skyCtx.font = 'bold 12px "JetBrains Mono", monospace';
    skyCtx.fillStyle = '#4ade80';
    skyCtx.textAlign = 'center';
    const tvSpdTag = gm.speedMode || 'CRUISE';
    skyCtx.fillText(
      `📺 TV-GUIDED CAM • SPEED: ${tvSpdTag} (${Math.round(gm.speed)}) • [Q / SPC / 1-3] SPEED • ↑↓←→ STEER`,
      cx,
      cy - 98
    );
  }
  skyCtx.restore();
}

export function renderSeaWorld(dt) {
  const skyCtx = state.skyCtx;
  const { screenW, screenH, cam } = state;

  // 1. Nautical Banded Sky Gradient
  const skyGrad = skyCtx.createLinearGradient(0, 0, 0, screenH);
  skyGrad.addColorStop(0, '#082f66');
  skyGrad.addColorStop(0.5, '#155e9e');
  skyGrad.addColorStop(0.86, '#3898d8');
  skyGrad.addColorStop(1, '#93c5fd');
  skyCtx.fillStyle = skyGrad;
  skyCtx.fillRect(0, 0, screenW, screenH);

  const shakeX = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0;
  const shakeY = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0;
  const viewX = Math.round(cam.x - screenW / 2 + shakeX);
  const viewY = Math.round(cam.y - screenH / 2 + shakeY);

  skyCtx.save();
  skyCtx.translate(-viewX, -viewY);

  // 2. Pixel Sun
  const sx = SUN_POS.x;
  const sy = SUN_POS.y;
  if (sx > viewX - 240 && sx < viewX + screenW + 240 && sy > viewY - 240 && sy < viewY + screenH + 240) {
    skyCtx.fillStyle = 'rgba(254, 240, 138, 0.16)';
    skyCtx.fillRect(sx - 96, sy - 96, 192, 192);
    skyCtx.fillStyle = 'rgba(253, 224, 71, 0.34)';
    skyCtx.fillRect(sx - 64, sy - 64, 128, 128);
    skyCtx.fillStyle = '#fde047';
    skyCtx.fillRect(sx - 40, sy - 40, 80, 80);
    skyCtx.fillStyle = '#ffffff';
    skyCtx.fillRect(sx - 26, sy - 26, 52, 52);
  }

  // 3. Distant Parallax Archipelago Silhouette
  skyCtx.fillStyle = 'rgba(15, 45, 78, 0.35)';
  skyCtx.beginPath();
  skyCtx.moveTo(viewX - 24, SEA_SURFACE_Y);
  for (let sxs = -24; sxs <= screenW + 48; sxs += 24) {
    const wx = viewX + sxs;
    const fx = wx - viewX * 0.72;
    const islandWave = Math.max(0, Math.sin(fx * 0.00085)) * 180 + Math.max(0, Math.sin(fx * 0.0021)) * 65;
    skyCtx.lineTo(wx, Math.round((SEA_SURFACE_Y - islandWave) / 6) * 6);
  }
  skyCtx.lineTo(viewX + screenW + 48, SEA_SURFACE_Y);
  skyCtx.closePath();
  skyCtx.fill();

  // 4. Drifting Pixel Clouds
  for (const cl of CLOUDS) {
    cl.x += cl.speed * dt;
    if (cl.x - cl.w > WORLD_W) cl.x = -cl.w;
    if (cl.y > SEA_SURFACE_Y - 220) continue;
    if (cl.x + cl.w < viewX - 150 || cl.x - cl.w > viewX + screenW + 150) continue;
    skyCtx.fillStyle = cl.layer === 0 ? 'rgba(226, 232, 240, 0.62)' : 'rgba(255, 255, 255, 0.84)';
    skyCtx.fillRect(Math.round(cl.x), cl.y, cl.w, cl.h);
    skyCtx.fillRect(Math.round(cl.x + cl.w * 0.18), cl.y - 14, Math.round(cl.w * 0.62), 16);
  }

  // 5. Deep Ocean Water & Seabed Layer (below SEA_SURFACE_Y)
  const oceanGrad = skyCtx.createLinearGradient(0, SEA_SURFACE_Y, 0, WORLD_H);
  oceanGrad.addColorStop(0, '#0284c7');
  oceanGrad.addColorStop(0.25, '#0369a1');
  oceanGrad.addColorStop(0.75, '#0c4a6e');
  oceanGrad.addColorStop(1, '#082f49');
  skyCtx.fillStyle = oceanGrad;
  skyCtx.fillRect(viewX - 32, SEA_SURFACE_Y, screenW + 64, WORLD_H - SEA_SURFACE_Y);

  // Pixel Seabed
  skyCtx.fillStyle = '#0f2942';
  skyCtx.fillRect(viewX - 32, SEA_FLOOR_Y, screenW + 64, WORLD_H - SEA_FLOOR_Y);

  // Animated Surface Wave Crests & Shimmer
  const waveShift = Math.floor(state.match.timeSec * 32) % 56;
  for (let wx = Math.floor(viewX / 56) * 56 - 56; wx < viewX + screenW + 56; wx += 56) {
    const rx = wx + waveShift;
    skyCtx.fillStyle = '#bae6fd';
    skyCtx.fillRect(rx, SEA_SURFACE_Y - 2, 26, 4);
    skyCtx.fillStyle = '#38bdf8';
    skyCtx.fillRect(rx + 14, SEA_SURFACE_Y + 12, 18, 3);
    skyCtx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    skyCtx.fillRect(rx + 6, SEA_SURFACE_Y + 34, 24, 3);
  }

  // 6. Friendly Blue Aircraft Carrier (Bomber Mode)
  if (state.selectedMode === 'sea_bomber') {
    drawAircraftCarrier(skyCtx);
  }

  // 7. Underwater Torpedoes & Nixie Decoys
  for (const t of state.torpedoes) {
    if (!t.alive) continue;
    const tx = Math.round(t.x);
    const ty = Math.round(t.y);
    const dir = t.vx >= 0 ? 1 : -1;
    skyCtx.fillStyle = t.isHyper ? '#38bdf8' : '#e2e8f0';
    skyCtx.fillRect(tx - 9, ty - 2, 18, 4);
    skyCtx.fillStyle = t.team === 'blue' ? '#facc15' : '#fb7185';
    skyCtx.fillRect(dir === 1 ? tx + 6 : tx - 10, ty - 2, 4, 4);
    // Subtle sonar pulse ring
    if (Math.sin(state.match.timeSec * 12 + t.id) > 0.6) {
      skyCtx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
      skyCtx.lineWidth = 1;
      skyCtx.beginPath();
      skyCtx.arc(tx, ty, 12, 0, Math.PI * 2);
      skyCtx.stroke();
    }
  }

  // 8. Countermeasures (Chaff, Flares, Underwater Nixie Decoys)
  for (const cm of state.countermeasures) {
    if (cm.type === 'chaff') {
      const alpha = clamp(cm.life / cm.maxLife, 0.15, 0.7);
      skyCtx.fillStyle = `rgba(186, 230, 253, ${alpha * 0.5})`;
      for (let k = 0; k < 7; k++) {
        const ox = Math.sin(k * 2.1 + state.match.timeSec * 3) * cm.radius * 0.7;
        const oy = Math.cos(k * 1.7 + state.match.timeSec * 2) * cm.radius * 0.5;
        skyCtx.fillRect(Math.round(cm.x + ox), Math.round(cm.y + oy), 4, 4);
      }
    } else if (cm.type === 'nixie') {
      skyCtx.strokeStyle = '#38bdf8';
      skyCtx.lineWidth = 1.5;
      skyCtx.beginPath();
      skyCtx.arc(Math.round(cm.x), Math.round(cm.y), 6 + (Math.sin(state.match.timeSec * 14) + 1) * 4, 0, Math.PI * 2);
      skyCtx.stroke();
    } else {
      skyCtx.fillStyle = '#fde047';
      skyCtx.fillRect(Math.round(cm.x - 5), Math.round(cm.y - 5), 10, 10);
      skyCtx.fillStyle = '#ffffff';
      skyCtx.fillRect(Math.round(cm.x - 3), Math.round(cm.y - 3), 6, 6);
    }
  }

  // 9. Pixel Warships & Submarines + Articulated Next-Gen Cannon Turrets
  const pSubSubmerged = Boolean(state.playerShip && state.playerShip.alive && state.playerShip.isSubmarine && state.playerShip.isSubmerged && !state.activeGuidedMissile);
  const subVisualRangePx = state.screenW * 0.25;

  for (const s of state.ships) {
    if (!s.alive) continue;
    // Hide submerged enemy submarines visually unless detected inside 2 km Deep Sea Radar!
    if (s.isSubmarine && s.isSubmerged && !s.isPlayer && state.playerShip && s.team !== state.playerShip.team) {
      const distM = Math.hypot(s.x - state.playerShip.x, s.y - state.playerShip.y) * PX_TO_M;
      if (distM > DEEP_SEA_RADAR_MAX_M) continue;
    }
    // When player sub is submerged, visual sight outside ~25% radius is obscured (must rely on radar/sonar!)
    if (pSubSubmerged && !s.isPlayer && Math.hypot(s.x - state.playerShip.x, s.y - state.playerShip.y) > subVisualRangePx) {
      continue;
    }
    const spriteKey = s.isDrone ? 'drone' : (s.paletteKey || (SHIP_SPRITE_CACHE[s.def.id][s.team] ? s.team : 'red'));
    const sprite = SHIP_SPRITE_CACHE[s.def.id][spriteKey];

    // Main Heavy Explosive Cannon Turret Barrel (surface warships only)
    if (!s.isSubmarine) {
      const turretX = s.x + s.facing * (s.hullW * 0.28);
      const turretY = s.y - s.hullH * 0.62;
      skyCtx.strokeStyle = s.isOverpowered ? '#38bdf8' : '#cbd5e1';
      skyCtx.lineWidth = s.def.shellBurst >= 3 || s.isOverpowered ? 5 : 3.5;
      skyCtx.beginPath();
      skyCtx.moveTo(Math.round(turretX), Math.round(turretY));
      skyCtx.lineTo(Math.round(turretX + Math.cos(s.aimAngle) * 24), Math.round(turretY + Math.sin(s.aimAngle) * 24));
      skyCtx.stroke();
    }

    // Draw crisp scaled pixel warship / submarine sprite
    skyCtx.save();
    skyCtx.translate(Math.round(s.x), Math.round(s.y - s.hullH * 0.36));
    skyCtx.scale(s.facing, 1);
    skyCtx.drawImage(sprite, -Math.round(s.hullW * 0.5), -Math.round(s.hullH * 0.5), s.hullW, s.hullH);
    skyCtx.restore();

    // Waterline hull foam (when on surface)
    if (!s.isSubmerged) {
      skyCtx.fillStyle = 'rgba(224, 242, 254, 0.75)';
      skyCtx.fillRect(Math.round(s.x - s.hullW * 0.44), SEA_SURFACE_Y - 1, Math.round(s.hullW * 0.88), 3);
    }

    // Health bar & callsign
    if (state.gameState === 'PLAYING' && Math.abs(s.x - cam.x) * PX_TO_M < 3800) {
      const hpFrac = clamp(s.hp / s.hpMax, 0, 1);
      const barW = 54;
      const bx = Math.round(s.x - barW / 2);
      const by = Math.round(s.y - s.hullH - 18);
      skyCtx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      skyCtx.fillRect(bx - 1, by - 1, barW + 2, 6);
      skyCtx.fillStyle = s.team === 'blue' ? '#38bdf8' : (hpFrac > 0.45 ? '#fb7185' : '#facc15');
      skyCtx.fillRect(bx, by, Math.round(barW * hpFrac), 4);

      if (!s.isPlayer) {
        skyCtx.font = 'bold 10px "JetBrains Mono", monospace';
        skyCtx.textAlign = 'center';
        skyCtx.fillStyle = s.team === 'blue' ? '#7dd3fc' : (s.isDrone ? '#fdba74' : '#fda4af');
        skyCtx.fillText(s.callsign, Math.round(s.x), by - 4);
      }
    }
  }

  // 10. Particles & Expanding Naval Artillery Shockwave Rings
  for (const pt of state.particles) {
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    if (pt.isShockwave) {
      const rad = Math.max(8, Math.round((1 - a) * (pt.maxRadius || 180)));
      skyCtx.save();
      skyCtx.globalAlpha = a * 0.48;
      skyCtx.fillStyle = pt.innerColor || '#fef08a';
      skyCtx.beginPath();
      skyCtx.arc(Math.round(pt.x), Math.round(pt.y), Math.round(rad * 0.55), 0, Math.PI * 2);
      skyCtx.fill();
      skyCtx.globalAlpha = a * 0.92;
      skyCtx.strokeStyle = pt.color || '#fb923c';
      skyCtx.lineWidth = Math.max(2, Math.round(6 * a));
      skyCtx.beginPath();
      skyCtx.arc(Math.round(pt.x), Math.round(pt.y), rad, 0, Math.PI * 2);
      skyCtx.stroke();
      skyCtx.restore();
      continue;
    }
    skyCtx.globalAlpha = a;
    skyCtx.fillStyle = pt.color;
    const sz = Math.max(2, Math.round(pt.size * (0.6 + 0.4 * a)));
    skyCtx.fillRect(Math.round(pt.x - sz / 2), Math.round(pt.y - sz / 2), sz, sz);
  }
  skyCtx.globalAlpha = 1;

  // 11. Next-Gen Heavy Explosive & Naval Artillery Shells
  for (const sh of state.shells) {
    skyCtx.strokeStyle = sh.isHyper ? '#38bdf8' : (sh.isArtillery ? '#ef4444' : '#fb923c');
    skyCtx.lineWidth = sh.isHyper ? 5 : (sh.isArtillery ? 5.5 : 4);
    skyCtx.beginPath();
    skyCtx.moveTo(sh.x, sh.y);
    skyCtx.lineTo(sh.x - sh.vx * (sh.isArtillery ? 0.036 : 0.045), sh.y - sh.vy * (sh.isArtillery ? 0.036 : 0.045));
    skyCtx.stroke();
    skyCtx.fillStyle = '#fef08a';
    const r = sh.isArtillery ? 4 : 3;
    skyCtx.fillRect(Math.round(sh.x - r), Math.round(sh.y - r), r * 2, r * 2);
  }

  // 12. Carrier Bomber Naval Bombs
  for (const bm of state.bombs) {
    skyCtx.save();
    skyCtx.translate(Math.round(bm.x), Math.round(bm.y));
    skyCtx.rotate(Math.atan2(bm.vy, bm.vx));
    skyCtx.fillStyle = '#1e293b';
    skyCtx.fillRect(-7, -3, 14, 6);
    skyCtx.fillStyle = '#facc15';
    skyCtx.fillRect(4, -2, 3, 4);
    skyCtx.restore();
  }

  // 13. Cannon / CIWS Gatling Tracers
  for (const b of state.bullets) {
    skyCtx.strokeStyle = b.isHyper ? '#38bdf8' : (b.team === 'blue' ? '#fde047' : '#fb7185');
    skyCtx.lineWidth = b.isHyper ? 4 : 2.5;
    skyCtx.beginPath();
    skyCtx.moveTo(b.x, b.y);
    skyCtx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022);
    skyCtx.stroke();
  }

  // 14. Guided Missiles (ASM-84, SAM, IR, TV-Guided, Suborbital Ballistic!)
  for (const m of state.missiles) {
    skyCtx.save();
    skyCtx.translate(Math.round(m.x), Math.round(m.y));
    skyCtx.rotate(m.angle);
    if (m.type === 'SUBORBITAL_MSL') {
      const isBoost = m.suborbitalPhase === 'BOOST';
      skyCtx.fillStyle = isBoost ? '#f97316' : '#fde047';
      skyCtx.fillRect(isBoost ? -28 : -20, -3, isBoost ? 14 : 8, 6);
      skyCtx.fillStyle = '#f8fafc';
      skyCtx.fillRect(-14, -3, 24, 6);
      skyCtx.fillStyle = isBoost ? '#ef4444' : '#fb923c';
      skyCtx.fillRect(9, -3, 7, 6);
      if (!isBoost) {
        skyCtx.strokeStyle = 'rgba(254, 240, 138, 0.9)';
        skyCtx.lineWidth = 2;
        skyCtx.beginPath();
        skyCtx.arc(13, 0, 7, -Math.PI * 0.45, Math.PI * 0.45);
        skyCtx.stroke();
      }
    } else {
      if (m.life > 1.0) {
        skyCtx.fillStyle = m.isHyper ? '#38bdf8' : '#fb923c';
        skyCtx.fillRect(-16, -2, 8, 4);
      }
      skyCtx.fillStyle = '#f8fafc';
      skyCtx.fillRect(-9, -2, 18, 4);
      skyCtx.fillStyle = m.type === 'ASM' ? '#10b981' : (m.type === 'TV_MSL' ? '#22d3ee' : (m.type === 'SAM' ? '#ef4444' : '#f59e0b'));
      skyCtx.fillRect(6, -2, 5, 4);
    }
    skyCtx.restore();
    if (m.type === 'SUBORBITAL_MSL' && m.isPlayerGuided) {
      drawSuborbitalImpactGuide(skyCtx, m, () => SEA_SURFACE_Y, WORLD_W);
    }
  }

  // 15. Ejected Parachuting & Swimming Pilots
  for (const pl of state.pilots) {
    if (!pl.alive) continue;
    const px = Math.round(pl.x);
    const py = Math.round(pl.y);
    if (pl.chuteOpen && !pl.onGround) {
      skyCtx.strokeStyle = '#cbd5e1';
      skyCtx.lineWidth = 1;
      skyCtx.beginPath();
      skyCtx.moveTo(px - 12, py - 22);
      skyCtx.lineTo(px, py - 6);
      skyCtx.moveTo(px + 12, py - 22);
      skyCtx.lineTo(px, py - 6);
      skyCtx.stroke();
      skyCtx.fillStyle = '#ef4444';
      skyCtx.fillRect(px - 14, py - 28, 28, 7);
      skyCtx.fillStyle = '#ffffff';
      skyCtx.fillRect(px - 6, py - 28, 12, 7);
    }
    const stride = pl.onGround ? Math.round(Math.sin(pl.animPhase) * 3) : 0;
    skyCtx.fillStyle = '#38bdf8';
    skyCtx.fillRect(px - 3, py - 8, 6, 6);
    skyCtx.fillStyle = '#fde047';
    skyCtx.fillRect(px - 2, py - 12, 4, 4);
    skyCtx.fillStyle = '#0f172a';
    skyCtx.fillRect(px - 3 + stride, py - 2, 3, 4);
    skyCtx.fillRect(px - stride, py - 2, 3, 4);
  }

  // 16. Carrier Bomber Aircraft (Bomber Mode)
  for (const p of state.planes) {
    if (!p.alive) continue;
    const spriteKey = p.paletteKey || (SPRITE_CACHE[p.def.id] && SPRITE_CACHE[p.def.id][p.team] ? p.team : 'blue');
    const sprite = SPRITE_CACHE[p.def.id][spriteKey];

    skyCtx.save();
    skyCtx.translate(Math.round(p.x), Math.round(p.y));
    skyCtx.rotate(p.angle);
    skyCtx.scale(1, p.upright);

    if (p.throttle > 95 && !p.abandoned) {
      const flLen = p.throttle > 100 ? 18 + Math.floor(Math.random() * 10) : 9;
      skyCtx.fillStyle = p.throttle > 100 ? '#f97316' : '#facc15';
      skyCtx.fillRect(-36 - flLen + 6, -4, flLen, 8);
    }
    if (p.onGround || (p.y > CARRIER_BLUE.deckY - 95 && Math.abs(p.x - CARRIER_BLUE.x) < 420)) {
      skyCtx.fillStyle = '#cbd5e1';
      skyCtx.fillRect(-12, 8, 3, 6);
      skyCtx.fillRect(10, 8, 3, 6);
      skyCtx.fillStyle = '#0f172a';
      skyCtx.fillRect(-13, 12, 5, 4);
      skyCtx.fillRect(9, 12, 5, 4);
    }
    const w = sprite.width * 3;
    const h = sprite.height * 3;
    if (p.stealthActive) {
      skyCtx.globalAlpha = 0.68;
      skyCtx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
      skyCtx.lineWidth = 2;
      skyCtx.setLineDash([4, 3]);
      skyCtx.strokeRect(-Math.round(w * 0.5), -Math.round(h * 0.56), w + 4, h + 4);
      skyCtx.setLineDash([]);
    }
    skyCtx.drawImage(sprite, -Math.round(w * 0.46), -Math.round(h * 0.52), w, h);
    skyCtx.restore();
    if (p.stealthActive && p.isPlayer) {
      skyCtx.font = 'bold 10px "JetBrains Mono", monospace';
      skyCtx.fillStyle = '#22d3ee';
      skyCtx.textAlign = 'center';
      skyCtx.fillText('👻 STEALTH ACTIVE', Math.round(p.x), Math.round(p.y - 26));
    }
  }

  // 16b. Tactical Ship Drones
  renderDrones(skyCtx);

  // 17. World-Space Tactical Reticles (Ship Ballistic Arc OR Bomber CCIP + Avionics)
  if (state.gameState === 'PLAYING') {
    if (state.playerShip && state.playerShip.alive && !state.playerShip.isSubmarine) {
      drawShipBallisticReticle(skyCtx, state.playerShip, viewX, viewY);
    } else if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
      if (state.playerPlane.bombCap > 0) drawBomberCCIPSight(skyCtx, state.playerPlane);
      drawWorldAvionicsReticles(state.playerPlane, viewX, viewY);
    }
  }

  skyCtx.restore();

  // 18. Submarine Underwater 25% Visibility Abyssal Fog Overlay (100% clear on surface!)
  if (state.gameState === 'PLAYING' && pSubSubmerged && state.playerShip) {
    const subSX = state.playerShip.x - viewX;
    const subSY = state.playerShip.y - viewY;
    const visR = Math.round(Math.min(screenW, screenH) * 0.25);
    skyCtx.save();
    skyCtx.fillStyle = 'rgba(2, 10, 24, 0.90)';
    // Darken outer 75% around the ~25% underwater sight window
    skyCtx.beginPath();
    skyCtx.rect(0, 0, screenW, screenH);
    skyCtx.arc(subSX, subSY, visR, 0, Math.PI * 2, true);
    skyCtx.fill();
    skyCtx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
    skyCtx.lineWidth = 2;
    skyCtx.setLineDash([6, 4]);
    skyCtx.beginPath();
    skyCtx.arc(subSX, subSY, visR, 0, Math.PI * 2);
    skyCtx.stroke();
    skyCtx.setLineDash([]);
    skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
    skyCtx.fillStyle = '#22d3ee';
    skyCtx.textAlign = 'center';
    skyCtx.fillText(`SUBMERGED (${Math.round(state.playerShip.depth)}m) — 25% VISIBILITY • USE DEEP SEA RADAR/SONAR`, screenW / 2, screenH - 58);
    skyCtx.restore();
  }

  // 19. TV-Guided & Suborbital Ballistic Missile Seeker Camera Overlay!
  drawGuidedMissileOverlay(skyCtx, screenW, screenH);

  if (state.gameState === 'PLAYING') {
    drawSeaOffscreenIndicators(skyCtx, viewX, viewY);
  }
}

// =========================================================================
// NAVAL CRT RADAR SCOPE, RWR & SHIP/BOMBER HUD
// =========================================================================
export function renderShipRadarAndRWR(dt) {
  if (state.gameState !== 'PLAYING' || !state.playerShip) return;
  const { radarCanvas, radarCtx, rwrCanvas, rwrCtx } = state;
  const s = state.playerShip.alive ? state.playerShip : null;
  const mode = s ? getShipRadarMode(s) : 'OFF';
  const maxRangeM = RADAR_RANGES[state.radarRangeIdx];

  const rw = radarCanvas.width;
  const rh = radarCanvas.height;
  radarCtx.fillStyle = '#031107';
  radarCtx.fillRect(0, 0, rw, rh);
  document.getElementById('radar-mode-txt').textContent = mode;

  const ox = rw / 2;
  const oy = rh - 18;
  const maxR = Math.min(rw / 2 - 10, rh - 28);

  // Naval Horizon + Semicircular Range Rings
  radarCtx.strokeStyle = 'rgba(16, 185, 129, 0.28)';
  radarCtx.lineWidth = 1;
  [0.33, 0.66, 1.0].forEach((f) => {
    radarCtx.beginPath();
    radarCtx.arc(ox, oy, maxR * f, -Math.PI, 0);
    radarCtx.stroke();
  });
  radarCtx.beginPath();
  radarCtx.moveTo(ox - maxR, oy);
  radarCtx.lineTo(ox + maxR, oy);
  radarCtx.stroke();

  // Deep Sea Radar 2 km (2000m) Sonar Ring (detects submerged submarines!)
  const deepSonarR = clamp((DEEP_SEA_RADAR_MAX_M / maxRangeM) * maxR, 14, maxR);
  radarCtx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
  radarCtx.lineWidth = 1.5;
  radarCtx.setLineDash([4, 3]);
  radarCtx.beginPath();
  radarCtx.arc(ox, oy, deepSonarR, -Math.PI, 0);
  radarCtx.stroke();
  radarCtx.setLineDash([]);

  if (!s || mode === 'OFF') {
    radarCtx.fillStyle = '#34d399';
    radarCtx.font = '16px "VT323", monospace';
    radarCtx.textAlign = 'center';
    radarCtx.fillText(s && s.comp.radar < 0.22 ? 'RADAR DAMAGED' : 'RADAR STANDBY [OFF]', ox, rh / 2);
    document.getElementById('radar-stt-strip').firstElementChild.textContent =
      s && s.comp.radar < 0.22 ? 'MAST OFFLINE' : 'EMCON SILENT [PRESS V]';
    document.getElementById('radar-clutter-flag').textContent = '';
  } else {
    state.match.radarSweepPhase += dt * (mode === 'ACM' ? 6.5 : 2.8);
    const sweepAng = -Math.PI / 2 + Math.sin(state.match.radarSweepPhase) * (mode === 'ACM' ? 0.5 : Math.PI * 0.48);
    radarCtx.strokeStyle = 'rgba(110, 231, 183, 0.85)';
    radarCtx.lineWidth = 1.5;
    radarCtx.beginPath();
    radarCtx.moveTo(ox, oy);
    radarCtx.lineTo(ox + Math.cos(sweepAng) * maxR, oy + Math.sin(sweepAng) * maxR);
    radarCtx.stroke();

    // Plot Warships along the Sea Surface Axis + Airborne Missiles above!
    for (const other of state.ships) {
      if (other === s || !other.alive) continue;
      const dx = other.x - s.x;
      const distM = Math.abs(dx) * PX_TO_M;
      if (distM > maxRangeM) continue;

      if (other.team === s.team) {
        const bx = ox + clamp((dx * PX_TO_M) / maxRangeM, -1, 1) * maxR;
        radarCtx.strokeStyle = '#38bdf8';
        radarCtx.strokeRect(bx - 3, oy - 6, 6, 6);
      } else {
        const det = evaluateShipRadarDetection(s, other);
        if (det.detected) {
          const bx = ox + clamp((dx * PX_TO_M) / maxRangeM, -1, 1) * maxR;
          const by = other.isSubmerged ? (oy + 5) : (oy - 6);
          radarCtx.fillStyle = other.isSubmerged ? '#22d3ee' : '#4ade80';
          radarCtx.fillRect(bx - 3, by, 6, 4);
          if (s.radarTarget === other) {
            radarCtx.strokeStyle = '#fde047';
            radarCtx.lineWidth = 1.5;
            radarCtx.strokeRect(bx - 6, by - 3, 12, 12);
          }
        }
      }
    }

    // Plot Inbound Missiles & Torpedoes on Naval Scope
    for (const m of state.missiles) {
      const dxM = (m.x - s.x) * PX_TO_M;
      const altM = Math.max(0, (SEA_SURFACE_Y - m.y) * PX_TO_M);
      if (Math.hypot(dxM, altM) > maxRangeM) continue;
      const bx = ox + clamp(dxM / maxRangeM, -1, 1) * maxR;
      const by = oy - clamp(altM / maxRangeM, 0, 1) * maxR;
      radarCtx.fillStyle = m.team === s.team ? '#38bdf8' : '#fb7185';
      radarCtx.fillRect(bx - 2, by - 2, 4, 4);
    }

    for (const t of state.torpedoes) {
      if (!t.alive || t.team === s.team) continue;
      const dxM = (t.x - s.x) * PX_TO_M;
      if (Math.abs(dxM) > maxRangeM) continue;
      const bx = ox + clamp(dxM / maxRangeM, -1, 1) * maxR;
      radarCtx.fillStyle = '#38bdf8';
      radarCtx.fillRect(bx - 2, oy + 3, 4, 4);
    }

    const sttTextEl = document.getElementById('radar-stt-strip').firstElementChild;
    document.getElementById('radar-clutter-flag').textContent = mode === 'PD' ? 'PD-SEA' : '';
    if (s.radarTarget && s.radarTarget.alive) {
      const rt = s.radarTarget;
      const distKm = ((Math.hypot(rt.x - s.x, rt.y - s.y) * PX_TO_M) / 1000).toFixed(1);
      const fcc = solvePredictiveBallisticAim({
        muzzleX: s.x + s.facing * (s.hullW * 0.28),
        muzzleY: s.y - s.hullH * 0.62,
        shooterVx: s.vx,
        vxCarry: 0.25,
        targetX: rt.x,
        targetY: rt.y - 12,
        targetVx: rt.vx || 0,
        targetVy: rt.vy || 0,
        speed: s.isOverpowered ? 1150 : s.def.shellSpeed,
        gravity: SHELL_GRAVITY,
        currentElevRad: s.turretElev,
        shooterFacing: s.facing
      });
      sttTextEl.textContent = `STT ${rt.def.code} ${distKm}km | ${fcc.cueText}`;
    } else {
      sttTextEl.textContent = mode === 'ACM' ? 'ACM AUTO-SCAN...' : 'NO LOCK [PRESS R]';
    }
  }

  // Render RWR Scope for Ship
  const w = rwrCanvas.width;
  const h = rwrCanvas.height;
  const rcx = w / 2;
  const rcy = h / 2;
  rwrCtx.fillStyle = '#031107';
  rwrCtx.fillRect(0, 0, w, h);
  rwrCtx.strokeStyle = 'rgba(16, 185, 129, 0.3)';
  rwrCtx.lineWidth = 1;
  rwrCtx.beginPath();
  rwrCtx.arc(rcx, rcy, 18, 0, Math.PI * 2);
  rwrCtx.arc(rcx, rcy, 38, 0, Math.PI * 2);
  rwrCtx.stroke();
  rwrCtx.strokeStyle = '#34d399';
  rwrCtx.beginPath();
  rwrCtx.moveTo(rcx - 5, rcy);
  rwrCtx.lineTo(rcx + 5, rcy);
  rwrCtx.moveTo(rcx, rcy - 6);
  rwrCtx.lineTo(rcx, rcy + 4);
  rwrCtx.stroke();

  const tag = document.getElementById('rwr-status-tag');
  if (!s || s.rwrState === 0) {
    tag.textContent = 'CLEAR';
    tag.className = 'text-emerald-300';
  } else {
    if (s.rwrState === 3) {
      tag.textContent = s.torpWarning ? 'TORP!' : 'LAUNCH!';
      tag.className = 'text-rose-400 blink-alert';
    } else if (s.rwrState === 2) {
      tag.textContent = 'LOCK';
      tag.className = 'text-amber-300 blink-alert';
    } else {
      tag.textContent = 'SCAN';
      tag.className = 'text-emerald-300';
    }
    for (const c of s.rwrContacts) {
      const rad = c.distNorm * 38;
      const tx = rcx + Math.sin(c.relBearing) * rad;
      const ty = rcy - Math.cos(c.relBearing) * rad;
      rwrCtx.fillStyle = c.status === 'MSL' ? '#fb7185' : (c.status === 'LOCK' ? '#fde047' : '#4ade80');
      rwrCtx.font = 'bold 9px "JetBrains Mono", monospace';
      rwrCtx.textAlign = 'center';
      rwrCtx.textBaseline = 'middle';
      rwrCtx.fillText(c.code, tx, ty);
    }
  }
}

export function updateShipHUD(dt) {
  if (state.gameState !== 'PLAYING' || !state.playerShip) return;
  const s = state.playerShip;
  const active = s && s.alive;

  if (active) {
    const helmPct = Math.round(s.throttle * 100);
    const thrEl = document.getElementById('hud-thr');
    thrEl.textContent = `${helmPct}%`;
    thrEl.className = helmPct > 100 ? 'font-extrabold text-orange-400' : 'font-extrabold text-white';

    const knots = Math.round(Math.abs(s.vx) * 0.32);
    document.getElementById('hud-ias').textContent = `${knots} kts`;

    const elevDeg = Math.round((s.turretElev * 180) / Math.PI);
    document.getElementById('hud-alt').textContent = s.isSubmarine
      ? (s.isSubmerged ? `-${Math.round(s.depth)}m` : 'SURFACE')
      : `EL ${elevDeg}°`;

    const gEl = document.getElementById('hud-g');
    if (s.isSubmarine) {
      gEl.textContent = s.isSubmerged ? 'VIS 25%' : 'VIS 100%';
      gEl.className = s.isSubmerged ? 'font-extrabold text-cyan-300' : 'font-bold text-emerald-300';
    } else {
      gEl.textContent = s.cramActive ? `ARMED ${s.cramAmmo}` : `OFF ${s.cramAmmo}`;
      gEl.className = s.cramActive
        ? 'font-extrabold text-amber-300 blink-alert'
        : (s.cramAmmo < 4 ? 'font-bold text-rose-400' : 'font-bold text-slate-300');
    }

    const lblGun = document.getElementById('lbl-gun');
    if (lblGun) lblGun.textContent = s.isSubmarine ? 'SUBORB [B]' : 'HE SHELL';
    document.getElementById('hud-gun').textContent = s.isSubmarine ? (s.suborbitalAmmo || 0) : s.shellAmmo;
    document.getElementById('hud-ir').textContent = s.isSubmarine
      ? (s.tvMissileAmmo || 0)
      : (s.activeWeapon === 'SUBORBITAL' ? (s.suborbitalAmmo || 0) : s.asmAmmo);
    document.getElementById('hud-sarh').textContent = s.torpAmmo;
    document.getElementById('hud-cm').textContent = s.cmAmmo;

    const rowIr = document.getElementById('row-ir');
    const rowSarh = document.getElementById('row-sarh');
    const pill = document.getElementById('hud-weapon-pill');

    if (s.isSubmarine) {
      const tvSel = s.activeWeapon === 'TV';
      const suborbSel = s.activeWeapon === 'SUBORBITAL';
      const torpSel = s.activeWeapon === 'TORP';
      rowIr.className = tvSel ? 'flex justify-between gap-2 px-1 rounded bg-emerald-500/25 border border-emerald-400/60' : 'flex justify-between gap-2 px-1 rounded';
      rowSarh.className = torpSel ? 'flex justify-between gap-2 px-1 rounded bg-sky-500/25 border border-sky-400/60' : 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = tvSel ? '►TV-MSL [E]' : 'TV-MSL [E]';
      rowSarh.firstElementChild.textContent = torpSel ? '►MK-48 TORP' : 'MK-48 TORP';
      if (suborbSel) {
        pill.textContent = `🚀 SUBORBITAL ACTIVE (${s.suborbitalAmmo || 0} LEFT): [X/B] LAUNCH — 3s BOOST → CONSTANT-DESCENT AIM AT SHIPS!`;
        pill.className = 'bg-amber-950/90 border border-amber-400 px-3 py-0.5 rounded text-[11px] font-bold text-amber-200';
      } else {
        pill.textContent = s.isSubmerged
          ? `SUBMERGED (25% VIS • STEALTH >2km): [SPC/Z] TORP • [B] SUBORBITAL (${s.suborbitalAmmo || 0}) • [↑/W] SURFACE FOR TV-MSL!`
          : `SURFACED (100% VIS): [E] TV-MSL (${s.tvMissileAmmo || 0}) • [B] SUBORBITAL (${s.suborbitalAmmo || 0}) • [↓/S] DIVE!`;
        pill.className = s.isSubmerged
          ? 'bg-cyan-950/90 border border-cyan-400 px-3 py-0.5 rounded text-[11px] font-bold text-cyan-200'
          : 'bg-slate-950/80 border border-emerald-400/60 px-3 py-0.5 rounded text-[11px] font-bold text-emerald-300';
      }
    } else if (s.activeWeapon === 'SUBORBITAL') {
      rowIr.className = 'flex justify-between gap-2 px-1 rounded bg-amber-500/25 border border-amber-400/60';
      rowSarh.className = 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = '►SUBORB [B]';
      rowSarh.firstElementChild.textContent = s.isOverpowered ? '4x TORP-X' : 'MK-48 TORP';
      pill.textContent = `🚀 SUBORBITAL BALLISTIC MISSILE (${s.suborbitalAmmo || 0} LEFT): [X/B] LAUNCH — 3s BOOST → AIM DESCENT AT ENEMY SHIPS!`;
      pill.className = 'bg-amber-950/90 border border-amber-400 px-3 py-0.5 rounded text-[11px] font-bold text-amber-200';
    } else if (s.activeWeapon === 'ASM') {
      rowIr.className = 'flex justify-between gap-2 px-1 rounded bg-emerald-500/25 border border-emerald-400/60';
      rowSarh.className = 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = s.isOverpowered ? '►4x ASM-84X' : '►ASM-84';
      rowSarh.firstElementChild.textContent = s.isOverpowered ? '4x TORP-X' : 'MK-48 TORP';
      pill.textContent = s.isOverpowered
        ? '⚡ 4x HYPER ASM-84X SWARM + 5x RAIL-HE + SUBORBITAL [B] ⚡'
        : (s.def.hasNavalReaper
          ? `INDEPENDENCE X: ARTILLERY [SPC] • [B] SUBORB (${s.suborbitalAmmo || 0}) • MQ-9 REAPER [U]/[I]`
          : (s.radarTarget
            ? `ASM-84 LOCKED [X] • [B] SUBORBITAL (${s.suborbitalAmmo || 0}) • [Q] SWAP`
            : `ASM-84 [LOCK R] • [B] SUBORBITAL (${s.suborbitalAmmo || 0}) • [Q] SWAP`));
      pill.className = 'bg-slate-950/80 border border-emerald-400/60 px-3 py-0.5 rounded text-[11px] font-bold text-emerald-300';
    } else {
      rowIr.className = 'flex justify-between gap-2 px-1 rounded';
      rowSarh.className = 'flex justify-between gap-2 px-1 rounded bg-sky-500/25 border border-sky-400/60';
      rowIr.firstElementChild.textContent = s.isOverpowered ? '4x ASM-84X' : 'ASM-84';
      rowSarh.firstElementChild.textContent = s.isOverpowered ? '►4x TORP-X' : '►MK-48 TORP';
      pill.textContent = s.isOverpowered
        ? '⚡ 4x SUPERCAVITATING HYPER-TORPEDOES + SUBORBITAL [B] ⚡'
        : `MK-48 TORPEDO [X] • [B] SUBORBITAL (${s.suborbitalAmmo || 0}) • [Q] SWAP`;
      pill.className = 'bg-slate-950/80 border border-sky-400/60 px-3 py-0.5 rounded text-[11px] font-bold text-sky-300';
    }

    const hpPct = Math.max(0, Math.round((s.hp / s.hpMax) * 100));
    let noteText = 'ALL DECKS READY';
    let noteClass = 'text-emerald-300';
    if (s.comp.radar < 0.22) {
      noteText = 'RADAR MAST HIT!';
      noteClass = 'text-rose-400 font-bold';
    } else if (s.comp.weapons < 0.6) {
      noteText = 'TURRET DAMAGED';
      noteClass = 'text-amber-300';
    } else if (s.comp.engine < 0.6) {
      noteText = 'PROPULSION LOSS';
      noteClass = 'text-amber-300';
    } else if (s.comp.hull < 0.6) {
      noteText = 'HULL BREACHED';
      noteClass = 'text-amber-300';
    }
    updateHullPaperDoll(
      'ship',
      { c1: s.comp.radar, c2: s.comp.weapons, c3: s.comp.engine, c4: s.comp.hull },
      s.def.name,
      hpPct,
      noteText,
      noteClass
    );
  }

  const leftEl = document.getElementById('hud-score-left');
  const modeEl = document.getElementById('hud-mode-label');
  const rightEl = document.getElementById('hud-score-right');

  if (state.selectedMode === 'sea_dogfight') {
    leftEl.textContent = `BLUE: ${state.match.blueScore}/12`;
    modeEl.textContent = '4v4 FLEET';
    rightEl.textContent = `RED: ${state.match.redScore}/12`;
  } else if (state.selectedMode === 'sea_token_war') {
    leftEl.textContent = `BLUE: ${state.match.blueScore}/30`;
    modeEl.textContent = `8v8 • 🪙 ${state.killstreak.tokens} TKN [K]`;
    rightEl.textContent = `RED: ${state.match.redScore}/30`;
  } else if (state.selectedMode === 'sea_ffa') {
    leftEl.textContent = `YOU: ${state.match.blueScore}`;
    modeEl.textContent = 'SEA FFA • ∞';
    rightEl.textContent = `AI SUNK: ${state.match.redScore}`;
  } else if (state.selectedMode === 'sea_overpowered') {
    leftEl.textContent = `SUNK: ${state.match.blueScore}`;
    modeEl.textContent = '⚡ SEA OVERPOWERED ⚡';
    rightEl.textContent = 'ONLY YOU OP • ∞';
  } else if (state.selectedMode === 'sea_duel') {
    leftEl.textContent = `YOU: ${state.match.blueScore}/3`;
    modeEl.textContent = '1v1 NAVAL DUEL';
    rightEl.textContent = `RED: ${state.match.redScore}/3`;
  } else {
    leftEl.textContent = `STEP ${state.match.academyStep}/4`;
    modeEl.textContent = 'NAVAL ACADEMY';
    rightEl.textContent = 'TUTORIAL';
  }

  const alertEl = document.getElementById('hud-alert-banner');
  const inboundMsl = active && state.missiles.some((m) => m.team !== s.team && m.target === s && !m.lostLock);
  if (inboundMsl) {
    alertEl.textContent = s.cramActive
      ? `⚠ MISSILE INBOUND! EMERGENCY C-RAM ARMED (${s.cramAmmo} AMMO) — POP CHAFF [F]! ⚠`
      : `⚠ MISSILE INBOUND! PRESS [T] EMERGENCY C-RAM (${s.cramAmmo}) OR CHAFF [F]! ⚠`;
    alertEl.className = 'font-pixel text-[10px] sm:text-xs px-3.5 py-1.5 rounded border-2 shadow-lg text-center bg-rose-950/95 border-rose-400 text-rose-200 blink-alert';
  } else if (active && s.torpWarning) {
    alertEl.textContent = '⚠ TORPEDO IN THE WATER! EVADE & DROP NIXIE DECOY [F]! ⚠';
    alertEl.className = 'font-pixel text-[10px] sm:text-xs px-3.5 py-1.5 rounded border-2 shadow-lg text-center bg-sky-950/95 border-sky-400 text-sky-200 blink-alert';
  } else {
    alertEl.classList.add('hidden');
  }

  audio.updateContinuous(
    active && !state.isPausedForHelp,
    active ? Math.abs(s.throttle) * 50 : 0,
    false,
    0,
    active ? s.rwrState : 0,
    dt,
    state.match.timeSec
  );
}
