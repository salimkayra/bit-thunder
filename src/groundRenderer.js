// Ground theater renderer: rough terrain, Blue Airbase, Red Military Base, Supply Convoys, slope-tilted Tanks, Predictive FCC, CCIP & Tank HUD.
import { WORLD_W, WORLD_H, PX_TO_M, SUN_POS, RADAR_RANGES, clamp } from './constants.js';
import {
  GROUND_WORLD_W,
  GROUND_BASE_Y,
  GROUND_BLUE_BASE,
  GROUND_RED_BASE,
  groundTerrainHeights,
  getGroundTerrainY
} from './groundConstants.js';
import { SPRITE_CACHE, TANK_SPRITE_CACHE, CLOUDS } from './sprites.js';
import { audio } from './audio.js';
import { state, updateHullPaperDoll } from './state.js';
import { solvePredictiveBallisticAim } from './ballistics.js';
import {
  TANK_SHELL_GRAVITY,
  getTankRadarMode,
  evaluateTankRadarDetection,
  computeGroundBombImpact
} from './groundEntities.js';
import { isGroundStrikeMode } from './groundCombat.js';
import { drawAirbase, drawWorldAvionicsReticles, drawPixelCat } from './renderer.js';
import { findLaserDesignatedGroundTarget } from './seaEntities.js';
import { drawSuborbitalImpactGuide, drawGuidedMissileOverlay } from './seaRenderer.js';
import { renderDrones } from './drones.js';
import { renderHelicopters } from './helicopters.js';

export function updateGroundCamera(dt) {
  if (state.gameState === 'MENU') {
    const focus = state.tanks.find((t) => t.alive) || { x: 7400, y: GROUND_BASE_Y - 120, vx: 0 };
    state.cam.targetX = focus.x + focus.vx * 0.4;
    state.cam.targetY = focus.y - 160;
  } else if (state.playerPilot && state.playerPilot.alive) {
    state.cam.targetX = state.playerPilot.x;
    state.cam.targetY = state.playerPilot.y - 60;
  } else if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
    state.cam.targetX = state.playerPlane.x + Math.cos(state.playerPlane.angle) * 145;
    state.cam.targetY = state.playerPlane.y + Math.sin(state.playerPlane.angle) * 85 + 30;
  } else if (state.playerHeli && state.playerHeli.alive) {
    state.cam.targetX = state.playerHeli.x + state.playerHeli.facing * 160;
    state.cam.targetY = state.playerHeli.y + 40;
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
    state.cam.targetX = state.activeDrone.x + (state.activeDrone.facing || 1) * 140;
    state.cam.targetY = state.activeDrone.y + 80;
  } else if (state.playerTank && state.playerTank.alive) {
    state.cam.targetX = state.playerTank.x + state.playerTank.facing * 220;
    state.cam.targetY = state.playerTank.y - 155;
  }

  const halfW = state.screenW / 2;
  const halfH = state.screenH / 2;
  const worldLimitW = (state.selectedMode === 'ground_artillery' || state.artilleryEnabled) ? GROUND_WORLD_W : WORLD_W;
  state.cam.targetX = clamp(state.cam.targetX, halfW, Math.max(halfW, worldLimitW - halfW));
  state.cam.targetY = clamp(state.cam.targetY, halfH, Math.max(halfH, WORLD_H - halfH));

  state.cam.x += (state.cam.targetX - state.cam.x) * Math.min(1, 6.2 * dt);
  state.cam.y += (state.cam.targetY - state.cam.y) * Math.min(1, 6.2 * dt);

  if (state.cam.shake > 0) {
    state.cam.shake = Math.max(0, state.cam.shake - 28 * dt);
  }
}

function drawGroundTargetSprite(skyCtx, gt) {
  skyCtx.save();
  skyCtx.translate(Math.round(gt.x), Math.round(gt.y));
  if (gt.moveSpeed > 0) skyCtx.rotate(gt.slope || 0);

  if (gt.kind === 'truck' || gt.kind === 'aaa_truck') {
    const dir = gt.facing || 1;
    skyCtx.scale(dir, 1);
    // Cargo/AA Truck Chassis (Blue friendly convoy vs Red enemy convoy)
    skyCtx.fillStyle = gt.team === 'blue' ? '#1d4ed8' : (gt.kind === 'aaa_truck' ? '#7f1d1d' : '#991b1b');
    skyCtx.fillRect(-26, -22, 34, 15);
    skyCtx.fillStyle = gt.team === 'blue' ? '#38bdf8' : (gt.kind === 'aaa_truck' ? '#475569' : '#d97706');
    skyCtx.fillRect(8, -19, 16, 12); // Cab
    skyCtx.fillStyle = '#38bdf8';
    skyCtx.fillRect(15, -17, 7, 5); // Windshield
    if (gt.kind === 'aaa_truck') {
      skyCtx.strokeStyle = '#e2e8f0';
      skyCtx.lineWidth = 3;
      skyCtx.beginPath();
      skyCtx.moveTo(-10, -22);
      skyCtx.lineTo(-22, -36);
      skyCtx.stroke();
    } else {
      skyCtx.fillStyle = '#fef08a';
      skyCtx.fillRect(-16, -18, 12, 4); // Supply emblem
    }
    // Wheels
    skyCtx.fillStyle = '#0f172a';
    skyCtx.fillRect(-22, -7, 9, 7);
    skyCtx.fillRect(-4, -7, 9, 7);
    skyCtx.fillRect(12, -7, 9, 7);
  } else if (gt.kind === 'sam_site') {
    skyCtx.fillStyle = '#334155';
    skyCtx.fillRect(-26, -14, 52, 14);
    skyCtx.fillStyle = '#b91c1c';
    skyCtx.fillRect(-16, -26, 32, 12);
    // Angled SAM missile tubes
    skyCtx.strokeStyle = '#f8fafc';
    skyCtx.lineWidth = 4;
    skyCtx.beginPath();
    skyCtx.moveTo(-6, -24);
    skyCtx.lineTo(-24, -40);
    skyCtx.moveTo(6, -24);
    skyCtx.lineTo(-12, -40);
    skyCtx.stroke();
  } else if (gt.kind === 'aaa_gun') {
    skyCtx.fillStyle = '#475569';
    skyCtx.fillRect(-20, -14, 40, 14);
    skyCtx.fillStyle = '#991b1b';
    skyCtx.fillRect(-12, -22, 24, 10);
    skyCtx.strokeStyle = '#cbd5e1';
    skyCtx.lineWidth = 3;
    skyCtx.beginPath();
    skyCtx.moveTo(0, -22);
    skyCtx.lineTo(-18, -36);
    skyCtx.stroke();
  } else if (gt.kind === 'hq') {
    skyCtx.fillStyle = '#7f1d1d';
    skyCtx.fillRect(-46, -44, 92, 44);
    skyCtx.fillStyle = '#475569';
    skyCtx.fillRect(-48, -48, 96, 8);
    skyCtx.fillStyle = '#facc15';
    skyCtx.fillRect(-8, -36, 16, 16);
    skyCtx.fillStyle = '#0f172a';
    skyCtx.fillRect(-16, -16, 32, 16);
  } else if (gt.kind === 'depot') {
    skyCtx.fillStyle = '#9a3412';
    skyCtx.fillRect(-38, -32, 34, 32);
    skyCtx.fillRect(4, -32, 34, 32);
    skyCtx.fillStyle = '#fb923c';
    skyCtx.fillRect(-34, -26, 26, 6);
    skyCtx.fillRect(8, -26, 26, 6);
  } else if (gt.kind === 'radar_site') {
    skyCtx.fillStyle = '#475569';
    skyCtx.fillRect(-24, -22, 48, 22);
    skyCtx.strokeStyle = '#cbd5e1';
    skyCtx.lineWidth = 3;
    skyCtx.beginPath();
    skyCtx.moveTo(-12, -22);
    skyCtx.lineTo(0, -48);
    skyCtx.lineTo(12, -22);
    skyCtx.stroke();
    const dw = Math.max(5, Math.abs(Math.cos(state.match.timeSec * 3.2)) * 28);
    skyCtx.fillStyle = '#f8fafc';
    skyCtx.fillRect(-dw / 2, -56, dw, 9);
  } else {
    // Reinforced Bunker / Hangar
    skyCtx.fillStyle = '#64748b';
    skyCtx.fillRect(-38, -32, 76, 32);
    skyCtx.fillStyle = '#991b1b';
    skyCtx.fillRect(-34, -36, 68, 8);
    skyCtx.fillStyle = '#0f172a';
    skyCtx.fillRect(-14, -20, 28, 20);
  }

  skyCtx.restore();

  // HP bar & objective tag
  const hpFrac = clamp(gt.hp / gt.hpMax, 0, 1);
  const bw = 46;
  const bx = Math.round(gt.x - bw / 2);
  const by = Math.round(gt.y - gt.height - 16);
  skyCtx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  skyCtx.fillRect(bx - 1, by - 1, bw + 2, 6);
  skyCtx.fillStyle = gt.isPrimaryObjective ? '#facc15' : '#fb7185';
  skyCtx.fillRect(bx, by, Math.round(bw * hpFrac), 4);
  skyCtx.font = 'bold 9px "JetBrains Mono", monospace';
  skyCtx.textAlign = 'center';
  skyCtx.fillStyle = gt.isPrimaryObjective ? '#fef08a' : '#fda4af';
  skyCtx.fillText(gt.callsign, Math.round(gt.x), by - 4);
}

export function drawTankBallisticReticle(skyCtx, t, viewX, viewY) {
  const muzzleX = t.x + t.facing * 12;
  const muzzleY = t.y - 24;
  const speed = t.isOverpowered ? 1120 : t.def.shellSpeed;
  const vx = t.vx * 0.2 + Math.cos(t.aimAngle) * speed;
  const vy = Math.sin(t.aimAngle) * speed;

  // Dotted Ballistic Trajectory Arc against Rough Ground Terrain!
  skyCtx.fillStyle = t.isOverpowered ? 'rgba(56, 189, 248, 0.78)' : 'rgba(253, 224, 71, 0.7)';
  let impX = muzzleX;
  let impY = muzzleY;
  for (let tm = 0.08; tm <= 6.5; tm += 0.14) {
    const px = clamp(muzzleX + vx * tm, 0, WORLD_W);
    const py = muzzleY + vy * tm + 0.5 * TANK_SHELL_GRAVITY * tm * tm;
    const gy = getGroundTerrainY(px);
    if (py >= gy) {
      impX = px;
      impY = gy;
      break;
    }
    skyCtx.fillRect(Math.round(px - 2), Math.round(py - 2), 4, 4);
    impX = px;
    impY = py;
  }

  // Terrain Impact Splash Ring
  skyCtx.strokeStyle = t.isOverpowered ? '#38bdf8' : '#fde047';
  skyCtx.lineWidth = 2;
  skyCtx.beginPath();
  skyCtx.arc(Math.round(impX), Math.round(impY), 10, 0, Math.PI * 2);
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
  if (t.radarTarget && t.radarTarget.alive) {
    const rt = t.radarTarget;
    const distM = Math.hypot(rt.x - t.x, rt.y - t.y) * PX_TO_M;
    skyCtx.strokeStyle = '#4ade80';
    skyCtx.lineWidth = 2;
    skyCtx.strokeRect(Math.round(rt.x - 36), Math.round(rt.y - 42), 72, 46);

    const fcc = solvePredictiveBallisticAim({
      muzzleX,
      muzzleY,
      shooterVx: t.vx,
      vxCarry: 0.2,
      targetX: rt.x,
      targetY: rt.y - 14,
      targetVx: rt.vx || 0,
      targetVy: rt.vy || 0,
      speed,
      gravity: TANK_SHELL_GRAVITY,
      minElev: -0.55,
      maxElev: 1.24,
      currentElevRad: t.turretElev,
      shooterFacing: t.facing,
      groundYFn: getGroundTerrainY,
      targetYOffset: 14,
      worldW: GROUND_WORLD_W
    });

    // Ghost recommended turret elevation guide line from tank cannon
    skyCtx.strokeStyle = fcc.onTarget ? 'rgba(74, 222, 128, 0.92)' : 'rgba(56, 189, 248, 0.75)';
    skyCtx.lineWidth = 2;
    skyCtx.setLineDash([4, 4]);
    skyCtx.beginPath();
    skyCtx.moveTo(Math.round(muzzleX), Math.round(muzzleY));
    skyCtx.lineTo(Math.round(muzzleX + Math.cos(fcc.aimAngle) * 76), Math.round(muzzleY + Math.sin(fcc.aimAngle) * 76));
    skyCtx.stroke();

    // Predicted moving target lead crosshair!
    skyCtx.strokeStyle = '#38bdf8';
    skyCtx.lineWidth = 1.5;
    skyCtx.beginPath();
    skyCtx.moveTo(Math.round(rt.x), Math.round(rt.y - 14));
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
    skyCtx.fillText(`STT ${(distM / 1000).toFixed(1)}km • ${fcc.cueText}`, Math.round(rt.x), Math.round(rt.y + 20));
  }
}

export function drawGroundBombCCIP(skyCtx, p) {
  if (!p || !p.alive || p.abandoned || p.onGround || p.bombAmmo <= 0) return;
  const imp = computeGroundBombImpact(p);
  const splashR = p.def.bombSplash || 120;
  const laserTgt = findLaserDesignatedGroundTarget(p);
  const aligned = Boolean(laserTgt) || state.groundTargets.some((gt) => gt.alive && gt.team !== p.team && Math.abs(gt.x - imp.x) < gt.width * 0.65 + splashR * 0.55);

  // Laser Designator Beam for Ground Laser-Guided Bombs (LGB)!
  if (laserTgt) {
    skyCtx.strokeStyle = 'rgba(74, 222, 128, 0.72)';
    skyCtx.lineWidth = 2;
    skyCtx.setLineDash([7, 4]);
    skyCtx.beginPath();
    skyCtx.moveTo(p.x, p.y + 8);
    skyCtx.lineTo(laserTgt.x, laserTgt.y - 12);
    skyCtx.stroke();
    skyCtx.setLineDash([]);

    skyCtx.strokeStyle = '#4ade80';
    skyCtx.lineWidth = 2;
    skyCtx.strokeRect(Math.round(laserTgt.x - 24), Math.round(laserTgt.y - 34), 48, 36);
    skyCtx.font = 'bold 10px "JetBrains Mono", monospace';
    skyCtx.fillStyle = '#4ade80';
    skyCtx.textAlign = 'center';
    skyCtx.fillText('LGB LASER LOCK ✓', Math.round(laserTgt.x), Math.round(laserTgt.y - 40));
  }

  skyCtx.strokeStyle = aligned ? 'rgba(74, 222, 128, 0.85)' : 'rgba(251, 191, 36, 0.55)';
  skyCtx.lineWidth = aligned ? 2 : 1.5;
  skyCtx.setLineDash([5, 5]);
  skyCtx.beginPath();
  skyCtx.moveTo(p.x, p.y + 10);
  skyCtx.lineTo(imp.x, imp.y);
  skyCtx.stroke();
  skyCtx.setLineDash([]);

  skyCtx.strokeStyle = aligned ? '#4ade80' : '#fde047';
  skyCtx.lineWidth = aligned ? 3 : 2;
  skyCtx.beginPath();
  skyCtx.arc(Math.round(imp.x), Math.round(imp.y - 2), aligned ? 20 : 14, 0, Math.PI * 2);
  skyCtx.stroke();
  skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
  skyCtx.fillStyle = aligned ? '#4ade80' : '#fde047';
  skyCtx.textAlign = 'center';
  skyCtx.fillText(laserTgt ? '✓ LGB DROP!' : (aligned ? '✓ DROP NOW!' : 'CCIP LGB'), Math.round(imp.x), Math.round(imp.y + 20));
}

function drawGroundOffscreenIndicators(skyCtx, viewX, viewY) {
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
    skyCtx.moveTo(10, 0);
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

  if (isGroundStrikeMode()) {
    const outOfBombs = state.playerPlane && state.playerPlane.bombAmmo <= 0;
    drawArrow(GROUND_BLUE_BASE.x1 + 350, GROUND_BLUE_BASE.y - 20, outOfBombs ? '#facc15' : '#38bdf8', outOfBombs ? 'REARM' : 'BASE');
    for (const gt of state.groundTargets) {
      if (!gt.alive) continue;
      drawArrow(gt.x, gt.y - 16, gt.isPrimaryObjective ? '#facc15' : '#fb7185', gt.isPrimaryObjective ? 'OBJ' : '');
    }
    for (const p of state.planes) {
      if (!p.alive || p.isPlayer || p.abandoned) continue;
      drawArrow(p.x, p.y, '#fb7185', 'ESC');
    }
  } else {
    if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
      const outOfBombs = state.playerPlane.bombAmmo <= 0;
      drawArrow(GROUND_BLUE_BASE.x1 + 350, GROUND_BLUE_BASE.y - 20, outOfBombs ? '#facc15' : '#38bdf8', outOfBombs ? 'REARM' : 'BASE');
    }
    for (const t of state.tanks) {
      if (!t.alive || t.isPlayer) continue;
      const locked = state.playerTank && state.playerTank.radarTarget === t;
      drawArrow(t.x, t.y - 16, t.team === 'blue' ? '#38bdf8' : (locked ? '#4ade80' : '#fb7185'));
    }
  }
}

export function renderGroundWorld(dt) {
  const skyCtx = state.skyCtx;
  const { screenW, screenH, cam } = state;

  // 1. Warm Tactical Steppe / Canyon Sky Gradient
  const skyGrad = skyCtx.createLinearGradient(0, 0, 0, screenH);
  skyGrad.addColorStop(0, '#1e3a5f');
  skyGrad.addColorStop(0.5, '#3b73a8');
  skyGrad.addColorStop(0.84, '#7db4d8');
  skyGrad.addColorStop(1, '#d6c7a1');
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
    skyCtx.fillStyle = '#fde047';
    skyCtx.fillRect(sx - 40, sy - 40, 80, 80);
    skyCtx.fillStyle = '#ffffff';
    skyCtx.fillRect(sx - 26, sy - 26, 52, 52);
  }

  // 3. Distant Rugged Canyon Horizon & Clouds
  const parOffsetY = (viewY - (GROUND_BASE_Y - 900)) * 0.5;
  skyCtx.fillStyle = 'rgba(71, 61, 52, 0.36)';
  skyCtx.beginPath();
  skyCtx.moveTo(viewX - 24, WORLD_H);
  for (let sxs = -24; sxs <= screenW + 48; sxs += 24) {
    const wx = viewX + sxs;
    const fx = wx - viewX * 0.65;
    const mh = GROUND_BASE_Y - 380 - Math.abs(Math.sin(fx * 0.0012)) * 380 - Math.sin(fx * 0.0033) * 120 + parOffsetY;
    skyCtx.lineTo(wx, Math.round(mh / 6) * 6);
  }
  skyCtx.lineTo(viewX + screenW + 48, WORLD_H);
  skyCtx.closePath();
  skyCtx.fill();

  for (const cl of CLOUDS) {
    cl.x += cl.speed * dt;
    if (cl.x - cl.w > WORLD_W) cl.x = -cl.w;
    if (cl.x + cl.w < viewX - 150 || cl.x - cl.w > viewX + screenW + 150) continue;
    skyCtx.fillStyle = cl.layer === 0 ? 'rgba(226, 232, 240, 0.58)' : 'rgba(255, 255, 255, 0.8)';
    skyCtx.fillRect(Math.round(cl.x), cl.y, cl.w, cl.h);
    skyCtx.fillRect(Math.round(cl.x + cl.w * 0.18), cl.y - 14, Math.round(cl.w * 0.62), 16);
  }

  // 4. Rough Multi-Layered Ground Terrain Polygon (supports up to 30km GROUND_WORLD_W!)
  const maxTerrainX = (state.selectedMode === 'ground_artillery' || state.artilleryEnabled) ? GROUND_WORLD_W : WORLD_W;
  const startX = Math.max(0, Math.floor(viewX / 8) * 8 - 16);
  const endX = Math.min(maxTerrainX, Math.ceil((viewX + screenW) / 8) * 8 + 16);

  skyCtx.fillStyle = '#3b2f26';
  skyCtx.beginPath();
  skyCtx.moveTo(startX, WORLD_H);
  for (let x = startX; x <= endX; x += 8) {
    skyCtx.lineTo(x, groundTerrainHeights[x]);
  }
  skyCtx.lineTo(endX, WORLD_H);
  skyCtx.closePath();
  skyCtx.fill();

  // Rocky soil band, boulders, and olive steppe turf
  for (let x = startX; x < endX; x += 8) {
    const ty = groundTerrainHeights[x];
    skyCtx.fillStyle = '#5c4738';
    skyCtx.fillRect(x, ty + 8, 9, 22);
    const rocky = x > 1500 && x < 13500 && ((x / 8) % 5 === 0);
    skyCtx.fillStyle = x >= GROUND_RED_BASE.x1 ? '#64748b' : (rocky ? '#78716c' : '#65a30d');
    skyCtx.fillRect(x, ty, 9, 9);
    skyCtx.fillStyle = x >= GROUND_RED_BASE.x1 ? '#94a3b8' : (rocky ? '#a8a29e' : '#84cc16');
    skyCtx.fillRect(x, ty, 9, 3);
  }

  // 5. Blue Airbase (Runway + Hangar Barn + Barn Roof Cat for Ground Bomber Modes!)
  drawAirbase(GROUND_BLUE_BASE);
  if (isGroundStrikeMode()) {
    drawPixelCat(skyCtx, GROUND_BLUE_BASE.hangarX, GROUND_BLUE_BASE.y - 54, 1);
  }

  // 6. Ground Targets (Supply Convoy Trucks, Red Base Structures, SAM & AAA Sites)
  for (const gt of state.groundTargets) {
    if (!gt.alive) continue;
    drawGroundTargetSprite(skyCtx, gt);
  }

  // 7. Countermeasures (Flares & Smoke/Chaff)
  for (const cm of state.countermeasures) {
    if (cm.type === 'chaff') {
      const alpha = clamp(cm.life / cm.maxLife, 0.15, 0.72);
      skyCtx.fillStyle = `rgba(226, 232, 240, ${alpha * 0.55})`;
      for (let k = 0; k < 7; k++) {
        const ox = Math.sin(k * 2.1 + state.match.timeSec * 3) * cm.radius * 0.7;
        const oy = Math.cos(k * 1.7 + state.match.timeSec * 2) * cm.radius * 0.5;
        skyCtx.fillRect(Math.round(cm.x + ox), Math.round(cm.y + oy), 5, 5);
      }
    } else {
      skyCtx.fillStyle = '#fde047';
      skyCtx.fillRect(Math.round(cm.x - 5), Math.round(cm.y - 5), 10, 10);
      skyCtx.fillStyle = '#ffffff';
      skyCtx.fillRect(Math.round(cm.x - 3), Math.round(cm.y - 3), 6, 6);
    }
  }

  // 8. Pixel Tanks Tilted Along Rough Terrain Slope
  for (const t of state.tanks) {
    if (!t.alive) continue;
    const spriteKey = t.isDrone ? 'drone' : (t.paletteKey || (TANK_SPRITE_CACHE[t.def.id][t.team] ? t.team : 'red'));
    const sprite = TANK_SPRITE_CACHE[t.def.id][spriteKey];

    // Articulated Tank Cannon Barrel
    const turretX = t.x + t.facing * 10;
    const turretY = t.y - 24;
    skyCtx.strokeStyle = t.isOverpowered ? '#38bdf8' : '#cbd5e1';
    skyCtx.lineWidth = t.isOverpowered ? 5 : 3.5;
    skyCtx.beginPath();
    skyCtx.moveTo(Math.round(turretX), Math.round(turretY));
    skyCtx.lineTo(Math.round(turretX + Math.cos(t.aimAngle) * 26), Math.round(turretY + Math.sin(t.aimAngle) * 26));
    skyCtx.stroke();

    skyCtx.save();
    skyCtx.translate(Math.round(t.x), Math.round(t.y - t.hullH * 0.44));
    skyCtx.rotate(t.slope || 0);
    skyCtx.scale(t.facing, 1);
    skyCtx.drawImage(sprite, -Math.round(t.hullW * 0.5), -Math.round(t.hullH * 0.5), t.hullW, t.hullH);
    skyCtx.restore();

    if (state.gameState === 'PLAYING' && Math.abs(t.x - cam.x) * PX_TO_M < 3600) {
      const hpFrac = clamp(t.hp / t.hpMax, 0, 1);
      const barW = 48;
      const bx = Math.round(t.x - barW / 2);
      const by = Math.round(t.y - t.hullH - 18);
      skyCtx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      skyCtx.fillRect(bx - 1, by - 1, barW + 2, 6);
      skyCtx.fillStyle = t.team === 'blue' ? '#38bdf8' : (hpFrac > 0.45 ? '#fb7185' : '#facc15');
      skyCtx.fillRect(bx, by, Math.round(barW * hpFrac), 4);
      if (!t.isPlayer) {
        skyCtx.font = 'bold 10px "JetBrains Mono", monospace';
        skyCtx.textAlign = 'center';
        skyCtx.fillStyle = t.team === 'blue' ? '#7dd3fc' : (t.isDrone ? '#fdba74' : '#fda4af');
        skyCtx.fillText(t.callsign, Math.round(t.x), by - 4);
      }
    }
  }

  // 9. Particles & Expanding Artillery Shockwave Explosions
  for (const pt of state.particles) {
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    if (pt.isShockwave) {
      const rad = Math.max(8, Math.round((1 - a) * (pt.maxRadius || 180)));
      skyCtx.save();
      skyCtx.globalAlpha = a * 0.5;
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

  // 10. Explosive Tank & Blazing Artillery Shells + LGB Bombs
  for (const sh of state.shells) {
    skyCtx.strokeStyle = sh.isHyper ? '#38bdf8' : (sh.isArtillery ? '#ef4444' : '#fb923c');
    skyCtx.lineWidth = sh.isHyper ? 5 : (sh.isArtillery ? 5.5 : 4);
    skyCtx.beginPath();
    skyCtx.moveTo(sh.x, sh.y);
    skyCtx.lineTo(sh.x - sh.vx * (sh.isArtillery ? 0.032 : 0.04), sh.y - sh.vy * (sh.isArtillery ? 0.032 : 0.04));
    skyCtx.stroke();
    skyCtx.fillStyle = '#fef08a';
    const r = sh.isArtillery ? 4 : 3;
    skyCtx.fillRect(Math.round(sh.x - r), Math.round(sh.y - r), r * 2, r * 2);
  }
  for (const bm of state.bombs) {
    skyCtx.save();
    skyCtx.translate(Math.round(bm.x), Math.round(bm.y));
    skyCtx.rotate(Math.atan2(bm.vy, bm.vx));
    skyCtx.fillStyle = '#1e293b';
    skyCtx.fillRect(-7, -3, 14, 6);
    skyCtx.fillStyle = bm.isLaserGuided ? '#4ade80' : '#facc15';
    skyCtx.fillRect(4, -2, 4, 4);
    skyCtx.restore();
  }

  // 11. Bullets & Missiles (ATGMs, SAMs, IR)
  for (const b of state.bullets) {
    skyCtx.strokeStyle = b.isHyper ? '#38bdf8' : (b.team === 'blue' ? '#fde047' : '#fb7185');
    skyCtx.lineWidth = b.isHyper ? 4 : 2.5;
    skyCtx.beginPath();
    skyCtx.moveTo(b.x, b.y);
    skyCtx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022);
    skyCtx.stroke();
  }
  const activeWorldLimit = (state.selectedMode === 'ground_artillery' || state.artilleryEnabled) ? GROUND_WORLD_W : WORLD_W;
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
        skyCtx.fillRect(-14, -2, 7, 4);
      }
      skyCtx.fillStyle = '#f8fafc';
      skyCtx.fillRect(-8, -2, 16, 4);
      skyCtx.fillStyle = m.type === 'TV_MSL' ? '#22d3ee' : (m.type === 'ATGM' ? '#f97316' : '#ef4444');
      skyCtx.fillRect(5, -2, 4, 4);
    }
    skyCtx.restore();
    if (m.type === 'SUBORBITAL_MSL' && m.isPlayerGuided) {
      drawSuborbitalImpactGuide(skyCtx, m, getGroundTerrainY, activeWorldLimit);
    }
  }

  // 12. Ejected Parachuting Pilots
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

  // 13. Aircraft (Ground Strike Bomber + Enemy Convoy Escorts)
  for (const p of state.planes) {
    if (!p.alive) continue;
    const spriteKey = p.paletteKey || (SPRITE_CACHE[p.def.id] && SPRITE_CACHE[p.def.id][p.team] ? p.team : 'red');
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
    const w = sprite.width * 3;
    const h = sprite.height * 3;
    skyCtx.drawImage(sprite, -Math.round(w * 0.46), -Math.round(h * 0.52), w, h);
    skyCtx.restore();
  }

  // 13b. Tactical Drones & Killstreak Attack Helicopters
  renderDrones(skyCtx);
  renderHelicopters(skyCtx);

  // 14. World-Space Reticles (Tank Predictive FCC OR Strike Bomber CCIP)
  if (state.gameState === 'PLAYING') {
    if (state.playerTank && state.playerTank.alive) {
      drawTankBallisticReticle(skyCtx, state.playerTank, viewX, viewY);
    } else if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
      drawGroundBombCCIP(skyCtx, state.playerPlane);
      drawWorldAvionicsReticles(state.playerPlane, viewX, viewY);
    }
  }

  skyCtx.restore();

  drawGuidedMissileOverlay(skyCtx, screenW, screenH);

  if (state.gameState === 'PLAYING') {
    drawGroundOffscreenIndicators(skyCtx, viewX, viewY);
  }
}

// =========================================================================
// TANK CRT RADAR SCOPE, RWR & TANK HUD
// =========================================================================
export function renderTankRadarAndRWR(dt) {
  if (state.gameState !== 'PLAYING' || !state.playerTank) return;
  const { radarCanvas, radarCtx, rwrCanvas, rwrCtx } = state;
  const t = state.playerTank.alive ? state.playerTank : null;
  const mode = t ? getTankRadarMode(t) : 'OFF';
  const maxRangeM = RADAR_RANGES[state.radarRangeIdx];

  const rw = radarCanvas.width;
  const rh = radarCanvas.height;
  radarCtx.fillStyle = '#031107';
  radarCtx.fillRect(0, 0, rw, rh);
  document.getElementById('radar-mode-txt').textContent = mode;

  const ox = rw / 2;
  const oy = rh - 18;
  const maxR = Math.min(rw / 2 - 10, rh - 28);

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

  if (!t || mode === 'OFF') {
    radarCtx.fillStyle = '#34d399';
    radarCtx.font = '16px "VT323", monospace';
    radarCtx.textAlign = 'center';
    radarCtx.fillText(t && t.comp.radar < 0.22 ? 'RADAR DAMAGED' : 'RADAR STANDBY [OFF]', ox, rh / 2);
    document.getElementById('radar-stt-strip').firstElementChild.textContent = 'EMCON SILENT [PRESS V]';
    document.getElementById('radar-clutter-flag').textContent = '';
  } else {
    state.match.radarSweepPhase += dt * (mode === 'ACM' ? 6.5 : 3.0);
    const sweepAng = -Math.PI / 2 + Math.sin(state.match.radarSweepPhase) * (mode === 'ACM' ? 0.5 : Math.PI * 0.48);
    radarCtx.strokeStyle = 'rgba(110, 231, 183, 0.85)';
    radarCtx.lineWidth = 1.5;
    radarCtx.beginPath();
    radarCtx.moveTo(ox, oy);
    radarCtx.lineTo(ox + Math.cos(sweepAng) * maxR, oy + Math.sin(sweepAng) * maxR);
    radarCtx.stroke();

    for (const other of state.tanks) {
      if (other === t || !other.alive) continue;
      const dx = other.x - t.x;
      const distM = Math.abs(dx) * PX_TO_M;
      if (distM > maxRangeM) continue;
      const bx = ox + clamp((dx * PX_TO_M) / maxRangeM, -1, 1) * maxR;
      const elevOff = clamp(((t.y - other.y) * PX_TO_M) / 900, -1, 1) * 16;

      if (other.team === t.team) {
        radarCtx.strokeStyle = '#38bdf8';
        radarCtx.strokeRect(bx - 3, oy - 8 - elevOff, 6, 6);
      } else {
        const det = evaluateTankRadarDetection(t, other);
        if (det.detected) {
          radarCtx.fillStyle = '#4ade80';
          radarCtx.fillRect(bx - 3, oy - 8 - elevOff, 6, 4);
          if (t.radarTarget === other) {
            radarCtx.strokeStyle = '#fde047';
            radarCtx.lineWidth = 1.5;
            radarCtx.strokeRect(bx - 6, oy - 11 - elevOff, 12, 12);
          }
        }
      }
    }

    const sttTextEl = document.getElementById('radar-stt-strip').firstElementChild;
    document.getElementById('radar-clutter-flag').textContent = mode === 'PD' ? 'PD-GND' : '';
    if (t.radarTarget && t.radarTarget.alive) {
      const rt = t.radarTarget;
      const distKm = ((Math.hypot(rt.x - t.x, rt.y - t.y) * PX_TO_M) / 1000).toFixed(1);
      const fcc = solvePredictiveBallisticAim({
        muzzleX: t.x + t.facing * 12,
        muzzleY: t.y - 24,
        shooterVx: t.vx,
        vxCarry: 0.2,
        targetX: rt.x,
        targetY: rt.y - 14,
        targetVx: rt.vx || 0,
        targetVy: rt.vy || 0,
        speed: t.isOverpowered ? 1120 : t.def.shellSpeed,
        gravity: TANK_SHELL_GRAVITY,
        minElev: -0.55,
        maxElev: 1.24,
        currentElevRad: t.turretElev,
        shooterFacing: t.facing,
        groundYFn: getGroundTerrainY,
        targetYOffset: 14
      });
      sttTextEl.textContent = `STT ${rt.def.code} ${distKm}km | ${fcc.cueText}`;
    } else {
      sttTextEl.textContent = mode === 'ACM' ? 'ACM AUTO-SCAN...' : 'NO LOCK [PRESS R]';
    }
  }

  // Tank RWR Scope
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
  if (!t || t.rwrState === 0) {
    tag.textContent = 'CLEAR';
    tag.className = 'text-emerald-300';
  } else {
    if (t.rwrState === 3) {
      tag.textContent = 'ATGM!';
      tag.className = 'text-rose-400 blink-alert';
    } else if (t.rwrState === 2) {
      tag.textContent = 'LOCK';
      tag.className = 'text-amber-300 blink-alert';
    } else {
      tag.textContent = 'SCAN';
      tag.className = 'text-emerald-300';
    }
    for (const c of t.rwrContacts) {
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

export function updateTankHUD(dt) {
  if (state.gameState !== 'PLAYING' || !state.playerTank) return;
  const t = state.playerTank;
  const active = t && t.alive;

  if (active) {
    const drivePct = Math.round(t.throttle * 100);
    const thrEl = document.getElementById('hud-thr');
    thrEl.textContent = `${drivePct}%`;
    thrEl.className = drivePct > 100 ? 'font-extrabold text-orange-400' : 'font-extrabold text-white';

    const kmh = Math.round(Math.abs(t.vx) * 0.48);
    document.getElementById('hud-ias').textContent = `${kmh} km/h`;

    const elevDeg = Math.round((t.turretElev * 180) / Math.PI);
    document.getElementById('hud-alt').textContent = `EL ${elevDeg}°`;

    const gEl = document.getElementById('hud-g');
    gEl.textContent = `${Math.round((-t.slope * 180) / Math.PI)}° SLP`;
    gEl.className = 'font-bold text-emerald-300';

    const lblGun = document.getElementById('lbl-gun');
    if (lblGun) lblGun.textContent = t.def.isHimars ? 'GMLRS HE' : 'HE SHELL';
    document.getElementById('hud-gun').textContent = t.shellAmmo;
    document.getElementById('hud-ir').textContent = t.def.isHimars ? (t.suborbitalAmmo || 0) : t.atgmAmmo;
    document.getElementById('hud-sarh').textContent = t.def.isHimars ? (t.tvMissileAmmo || 0) : t.mgAmmo;
    document.getElementById('hud-cm').textContent = t.cmAmmo;

    const rowIr = document.getElementById('row-ir');
    const rowSarh = document.getElementById('row-sarh');
    const pill = document.getElementById('hud-weapon-pill');

    if (t.def.isHimars) {
      const subSel = t.activeWeapon !== 'TV';
      rowIr.className = subSel ? 'flex justify-between gap-2 px-1 rounded bg-amber-500/25 border border-amber-400/60' : 'flex justify-between gap-2 px-1 rounded';
      rowSarh.className = !subSel ? 'flex justify-between gap-2 px-1 rounded bg-emerald-500/25 border border-emerald-400/60' : 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = subSel ? '►SUBORB [B]' : 'SUBORB [B]';
      rowSarh.firstElementChild.textContent = !subSel ? '►TV-MSL [E]' : 'TV-MSL [E]';
      pill.textContent = subSel
        ? `🚀 M142 HIMARS: SUBORBITAL (${t.suborbitalAmmo || 0}) [X/B] (3s BOOST → DESCENT AIM) • TV-MSL (${t.tvMissileAmmo || 0}) [E] • [Q] SWAP`
        : `📺 M142 HIMARS: TV-GUIDED (${t.tvMissileAmmo || 0}) [X/E] (YOU STEER + [Q/1-3] SPD) • SUBORB (${t.suborbitalAmmo || 0}) [B] • [Q] SWAP`;
      pill.className = subSel
        ? 'bg-amber-950/90 border border-amber-400 px-3 py-0.5 rounded text-[11px] font-bold text-amber-200'
        : 'bg-emerald-950/90 border border-emerald-400 px-3 py-0.5 rounded text-[11px] font-bold text-emerald-200';
    } else {
      rowIr.className = 'flex justify-between gap-2 px-1 rounded bg-orange-500/25 border border-orange-400/60';
      rowSarh.className = 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = t.isOverpowered ? '►4x ATGM-X' : '►ATGM [X]';
      rowSarh.firstElementChild.textContent = 'COAX MG [G]';
      pill.textContent = t.isOverpowered
        ? '⚡ 5x HYPER RAIL-HE + 4x ATGM SWARM + 6x ARMOR [SPACE/X] ⚡'
        : (t.radarTarget
          ? 'RADAR FIRE-CONTROL ACTIVE: MATCH AIM EL & PRESS [SPACE] / [X] ATGM!'
          : 'TANK COMBAT: LOCK ENEMY WITH [R] FOR PREDICTIVE AIM • [SPACE] HE • [X] ATGM');
      pill.className = t.isOverpowered
        ? 'bg-rose-950/90 border border-rose-400 px-3 py-0.5 rounded text-[11px] font-bold text-rose-200'
        : 'bg-slate-950/80 border border-amber-400/60 px-3 py-0.5 rounded text-[11px] font-bold text-amber-300';
    }

    const hpPct = Math.max(0, Math.round((t.hp / t.hpMax) * 100));
    let noteText = 'ARMOR INTACT';
    let noteClass = 'text-emerald-300';
    if (t.comp.radar < 0.22) {
      noteText = 'RADAR DAMAGED!';
      noteClass = 'text-rose-400 font-bold';
    } else if (t.comp.weapons < 0.6) {
      noteText = 'TURRET HIT';
      noteClass = 'text-amber-300';
    } else if (t.comp.engine < 0.6) {
      noteText = 'ENGINE DAMAGED';
      noteClass = 'text-amber-300';
    } else if (t.comp.hull < 0.6) {
      noteText = 'TRACKS DAMAGED';
      noteClass = 'text-amber-300';
    }
    updateHullPaperDoll(
      'tank',
      { c1: t.comp.radar, c2: t.comp.weapons, c3: t.comp.engine, c4: t.comp.hull },
      t.def.name,
      hpPct,
      noteText,
      noteClass
    );
  }

  const leftEl = document.getElementById('hud-score-left');
  const modeEl = document.getElementById('hud-mode-label');
  const rightEl = document.getElementById('hud-score-right');

  if (state.selectedMode === 'ground_dogfight') {
    leftEl.textContent = `BLUE: ${state.match.blueScore}/12`;
    modeEl.textContent = '4v4 TANKS';
    rightEl.textContent = `RED: ${state.match.redScore}/12`;
  } else if (state.selectedMode === 'ground_convoy_defend') {
    const trucksLeft = state.groundTargets.filter((g) => g.team === 'blue' && g.alive).length;
    leftEl.textContent = `RAIDERS: ${state.match.blueScore}`;
    modeEl.textContent = `AA ESCORT W${state.match.wave}`;
    rightEl.textContent = `CONVOY: ${trucksLeft}/5`;
  } else if (state.selectedMode === 'ground_killstreak') {
    const ks = state.killstreak;
    leftEl.textContent = `BLUE: ${state.match.blueScore}/30`;
    modeEl.textContent = `8v8 • 🪙 ${ks.tokens} TKN [K]`;
    rightEl.textContent = `RED: ${state.match.redScore}/30`;
  } else if (state.selectedMode === 'ground_artillery') {
    leftEl.textContent = `KILLS: ${state.match.blueScore}`;
    modeEl.textContent = 'ARTILLERY >20KM';
    rightEl.textContent = 'REAPER [U]';
  } else if (state.selectedMode === 'ground_ffa') {
    leftEl.textContent = `YOU: ${state.match.blueScore}`;
    modeEl.textContent = 'TANK FFA • ∞';
    rightEl.textContent = `AI KILLS: ${state.match.redScore}`;
  } else if (state.selectedMode === 'ground_overpowered') {
    leftEl.textContent = `KILLS: ${state.match.blueScore}`;
    modeEl.textContent = '⚡ TANK OP ⚡';
    rightEl.textContent = 'ONLY YOU OP • ∞';
  } else if (state.selectedMode === 'ground_duel') {
    leftEl.textContent = `YOU: ${state.match.blueScore}/3`;
    modeEl.textContent = '1v1 TANK DUEL';
    rightEl.textContent = `ACE: ${state.match.redScore}/3`;
  } else {
    leftEl.textContent = `STEP ${state.match.academyStep}/4`;
    modeEl.textContent = 'TANK ACADEMY';
    rightEl.textContent = 'TUTORIAL';
  }

  const alertEl = document.getElementById('hud-alert-banner');
  const inboundMsl = active && state.missiles.some((m) => m.team !== t.team && m.target === t && !m.lostLock);
  if (inboundMsl) {
    alertEl.textContent = '⚠ INCOMING ANTI-TANK MISSILE! POP FLARES/SMOKE [F]! ⚠';
    alertEl.className = 'font-pixel text-[10px] sm:text-xs px-3.5 py-1.5 rounded border-2 shadow-lg text-center bg-rose-950/95 border-rose-400 text-rose-200 blink-alert';
  } else {
    alertEl.classList.add('hidden');
  }

  audio.updateContinuous(
    active && !state.isPausedForHelp,
    active ? Math.abs(t.throttle) * 55 : 0,
    false,
    0,
    active ? t.rwrState : 0,
    dt,
    state.match.timeSec
  );
}
