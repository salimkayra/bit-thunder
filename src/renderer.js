// World, terrain, airbases, aircraft sprites, world avionics reticles, and offscreen indicators renderer.
import { WORLD_W, WORLD_H, BASE_Y, PX_TO_M, WATER_Y, SUN_POS, BASES, terrainHeights, getSurfaceY, isWaterAt, clamp } from './constants.js';
import { SPRITE_CACHE, CLOUDS } from './sprites.js';
import { state, getGraphicsConfig } from './state.js';
import { getRadarMode } from './entities.js';
import { getRadarConeHalfRad } from './avionics.js';
import {
  renderSkyBackdrop,
  renderCelestialSun,
  renderAtmosphericMountains,
  renderClouds,
  renderWaterSurface,
  renderTerrainShadingOverlay,
  renderRealisticTerrain,
  renderWorldParticles,
  renderRealisticAircraftTrails,
  renderEntityShadowsAndReflections,
  renderDynamicWorldLighting,
  renderScreenPostFX
} from './graphics.js';
import { drawPlaneModel } from './models.js';

export function updateCamera(dt) {
  if (state.gameState === 'MENU') {
    const focus = state.planes.find((p) => p.alive && !p.abandoned) || { x: WORLD_W / 2, y: BASE_Y - 1050, vx: 0, vy: 0 };
    state.cam.targetX = focus.x + focus.vx * 0.35;
    state.cam.targetY = focus.y + focus.vy * 0.2;
  } else if (state.playerPilot && state.playerPilot.alive) {
    state.cam.targetX = state.playerPilot.x;
    state.cam.targetY = state.playerPilot.y - 60;
  } else if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
    state.cam.targetX = state.playerPlane.x + Math.cos(state.playerPlane.angle) * 135;
    state.cam.targetY = state.playerPlane.y + Math.sin(state.playerPlane.angle) * 75;
  }

  const halfW = state.screenW / 2;
  const halfH = state.screenH / 2;
  state.cam.targetX = clamp(state.cam.targetX, halfW, Math.max(halfW, WORLD_W - halfW));
  state.cam.targetY = clamp(state.cam.targetY, halfH, Math.max(halfH, WORLD_H - halfH));

  state.cam.x += (state.cam.targetX - state.cam.x) * Math.min(1, 6.5 * dt);
  state.cam.y += (state.cam.targetY - state.cam.y) * Math.min(1, 6.5 * dt);

  if (state.cam.shake > 0) {
    state.cam.shake = Math.max(0, state.cam.shake - 28 * dt);
  }
}

export function drawPixelCat(skyCtx, x, y, facing = 1) {
  const t = state.match.timeSec || 0;
  const rx = Math.round(x);
  const ry = Math.round(y);
  const tailWag = Math.round(Math.sin(t * 4.2) * 2);
  const blinking = (t % 4.5) > 4.32;

  skyCtx.save();
  skyCtx.translate(rx, ry);
  skyCtx.scale(facing, 1);

  // Cute swishing ginger tail
  skyCtx.fillStyle = '#ea580c';
  skyCtx.fillRect(-9, -6 + tailWag, 4, 2);
  skyCtx.fillRect(-10, -9 + tailWag, 2, 4);

  // Seated tabby body & paws
  skyCtx.fillStyle = '#f97316';
  skyCtx.fillRect(-5, -8, 10, 8);
  skyCtx.fillStyle = '#fed7aa'; // cream belly & front paws
  skyCtx.fillRect(0, -6, 4, 6);
  skyCtx.fillRect(2, -2, 4, 2);

  // Head + pointy ears
  skyCtx.fillStyle = '#f97316';
  skyCtx.fillRect(-3, -15, 9, 7);
  skyCtx.fillRect(-3, -18, 3, 3); // Left ear
  skyCtx.fillRect(3, -18, 3, 3);  // Right ear
  skyCtx.fillStyle = '#fda4af';   // Pink inner ears
  skyCtx.fillRect(-2, -17, 1, 2);
  skyCtx.fillRect(4, -17, 1, 2);

  // Cute collar with gold bell
  skyCtx.fillStyle = '#ef4444';
  skyCtx.fillRect(-3, -8, 8, 2);
  skyCtx.fillStyle = '#facc15';
  skyCtx.fillRect(2, -7, 2, 2);

  // Eyes (blinks softly) + pink nose
  skyCtx.fillStyle = '#0f172a';
  if (blinking) {
    skyCtx.fillRect(-1, -12, 2, 1);
    skyCtx.fillRect(3, -12, 2, 1);
  } else {
    skyCtx.fillRect(-1, -13, 2, 2);
    skyCtx.fillRect(3, -13, 2, 2);
  }
  skyCtx.fillStyle = '#fb7185';
  skyCtx.fillRect(2, -11, 1, 1);

  skyCtx.restore();
}

export function drawAirbase(base) {
  const skyCtx = state.skyCtx;
  const rwLen = base.x2 - base.x1;
  const realistic = getGraphicsConfig().realistic;

  if (realistic) {
    // Weathered military concrete/asphalt runway + rubber tire touchdown marks
    const rwGrad = skyCtx.createLinearGradient(0, base.y - 7, 0, base.y + 6);
    rwGrad.addColorStop(0, '#47505c');
    rwGrad.addColorStop(0.55, '#2b323b');
    rwGrad.addColorStop(1, '#181d23');
    skyCtx.fillStyle = rwGrad;
    skyCtx.fillRect(base.x1, base.y - 6, rwLen, 12);
    // Subtle dark rubber skid marks near touchdown zones
    skyCtx.fillStyle = 'rgba(12, 16, 22, 0.45)';
    skyCtx.fillRect(base.x1 + 36, base.y - 5, 96, 4);
    skyCtx.fillRect(base.x2 - 132, base.y - 5, 96, 4);
    // Threshold piano keys + worn centerline paint
    skyCtx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    for (let rx = base.x1 + 24; rx < base.x2 - 24; rx += 44) {
      skyCtx.fillRect(rx, base.y - 4, 22, 2);
    }
    // Concrete shoulder edge line
    skyCtx.fillStyle = 'rgba(250, 204, 21, 0.55)';
    skyCtx.fillRect(base.x1 + 4, base.y - 6, rwLen - 8, 1);
  } else {
    skyCtx.fillStyle = '#334155';
    skyCtx.fillRect(base.x1, base.y - 6, rwLen, 10);
    skyCtx.fillStyle = '#1e293b';
    skyCtx.fillRect(base.x1, base.y, rwLen, 6);

    skyCtx.fillStyle = '#f8fafc';
    for (let rx = base.x1 + 24; rx < base.x2 - 24; rx += 44) {
      skyCtx.fillRect(rx, base.y - 4, 22, 3);
    }
  }

  const bx = base.hangarX - 42;
  const by = base.y - 52;
  if (realistic) {
    // Realistic hardened military steel aircraft shelter with roof shading & ribs
    const wallGrad = skyCtx.createLinearGradient(bx, by + 16, bx, by + 52);
    wallGrad.addColorStop(0, base.team === 'blue' ? '#64748b' : '#57534e');
    wallGrad.addColorStop(1, base.team === 'blue' ? '#334155' : '#292524');
    skyCtx.fillStyle = wallGrad;
    skyCtx.fillRect(bx, by + 16, 84, 36);
    // Corrugated steel vertical seams
    skyCtx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    skyCtx.lineWidth = 1;
    for (let sx = bx + 8; sx < bx + 80; sx += 10) {
      skyCtx.beginPath();
      skyCtx.moveTo(sx, by + 16);
      skyCtx.lineTo(sx, by + 52);
      skyCtx.stroke();
    }
    const roofGrad = skyCtx.createLinearGradient(bx, by - 4, bx, by + 16);
    roofGrad.addColorStop(0, '#94a3b8');
    roofGrad.addColorStop(1, '#334155');
    skyCtx.fillStyle = roofGrad;
    skyCtx.beginPath();
    skyCtx.moveTo(bx - 6, by + 16);
    skyCtx.lineTo(bx + 42, by - 4);
    skyCtx.lineTo(bx + 90, by + 16);
    skyCtx.closePath();
    skyCtx.fill();
    // Subtle coalition identification stripe on hangar fascia
    skyCtx.fillStyle = base.team === 'blue' ? '#38bdf8' : '#b91c1c';
    skyCtx.fillRect(bx + 2, by + 17, 80, 3);
    skyCtx.fillStyle = '#090d16';
    skyCtx.fillRect(bx + 24, by + 24, 36, 28);
    skyCtx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
    skyCtx.lineWidth = 1.5;
    skyCtx.strokeRect(bx, by + 16, 84, 36);
  } else {
    skyCtx.fillStyle = base.team === 'blue' ? '#1d4ed8' : '#b91c1c';
    skyCtx.fillRect(bx, by + 16, 84, 36);
    skyCtx.fillStyle = base.team === 'blue' ? '#1e3a8a' : '#7f1d1d';
    skyCtx.beginPath();
    skyCtx.moveTo(bx - 6, by + 16);
    skyCtx.lineTo(bx + 42, by - 4);
    skyCtx.lineTo(bx + 90, by + 16);
    skyCtx.closePath();
    skyCtx.fill();

    skyCtx.fillStyle = '#0f172a';
    skyCtx.fillRect(bx + 24, by + 24, 36, 28);
    skyCtx.strokeStyle = '#f8fafc';
    skyCtx.lineWidth = 2;
    skyCtx.strokeRect(bx, by + 16, 84, 36);
  }

  const tx = base.radarX;
  const ty = base.y;
  skyCtx.strokeStyle = '#94a3b8';
  skyCtx.lineWidth = 2;
  skyCtx.beginPath();
  skyCtx.moveTo(tx - 10, ty);
  skyCtx.lineTo(tx, ty - 42);
  skyCtx.lineTo(tx + 10, ty);
  skyCtx.stroke();

  const dishW = Math.max(4, Math.abs(Math.cos(state.match.timeSec * 2.8)) * 22);
  skyCtx.fillStyle = '#e2e8f0';
  skyCtx.fillRect(Math.round(tx - dishW / 2), ty - 50, Math.round(dishW), 8);

  const sx = base.sockX;
  skyCtx.fillStyle = '#cbd5e1';
  skyCtx.fillRect(sx, base.y - 28, 3, 28);
  const waveY = Math.sin(state.match.timeSec * 7) * 2;
  skyCtx.fillStyle = base.team === 'blue' ? '#38bdf8' : '#fb7185';
  skyCtx.fillRect(sx + 3, Math.round(base.y - 27 + waveY), 16, 6);
  skyCtx.fillStyle = '#ffffff';
  skyCtx.fillRect(sx + 9, Math.round(base.y - 27 + waveY), 5, 6);

  // Friendly pixel mascot cat sitting right next to the Blue Hangar Barn!
  if (base.team === 'blue') {
    drawPixelCat(skyCtx, base.hangarX + 54, base.y, 1);
  }
}

export function drawWorldAvionicsReticles(pp, viewX, viewY) {
  const skyCtx = state.skyCtx;
  const noseX = pp.x + Math.cos(pp.angle) * 190;
  const noseY = pp.y + Math.sin(pp.angle) * 190;
  skyCtx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  skyCtx.lineWidth = 1.5;
  skyCtx.beginPath();
  skyCtx.moveTo(noseX - 6, noseY);
  skyCtx.lineTo(noseX + 6, noseY);
  skyCtx.moveTo(noseX, noseY - 6);
  skyCtx.lineTo(noseX, noseY + 6);
  skyCtx.stroke();

  if (state.steerMode === 'MOUSE' && !pp.onGround) {
    const mx = viewX + state.mouseState.clientX;
    const my = viewY + state.mouseState.clientY;
    skyCtx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    skyCtx.lineWidth = 2;
    skyCtx.beginPath();
    skyCtx.arc(mx, my, 14, 0, Math.PI * 2);
    skyCtx.stroke();
  }

  if (pp.activeWeapon === 'IR' && pp.irAmmo > 0 && !pp.onGround) {
    skyCtx.strokeStyle = pp.irState === 2 ? '#fb7185' : 'rgba(251, 191, 36, 0.65)';
    skyCtx.lineWidth = pp.irState === 2 ? 2.5 : 1.5;
    skyCtx.beginPath();
    skyCtx.arc(noseX, noseY, 44, 0, Math.PI * 2);
    skyCtx.stroke();

    // Spinning Red IR Heat Lock Diamond on Locked Target or Sun Glare!
    const irTargetPos = pp.irLockedTarget || (pp.irSunGlare ? SUN_POS : null);
    if (irTargetPos) {
      skyCtx.strokeStyle = '#ef4444';
      skyCtx.lineWidth = 2.5;
      skyCtx.save();
      skyCtx.translate(Math.round(irTargetPos.x), Math.round(irTargetPos.y));
      skyCtx.rotate(Math.PI / 4 + state.match.timeSec * 3);
      skyCtx.strokeRect(-15, -15, 30, 30);
      skyCtx.restore();
    }
  }

  // World-space ACM Dogfight Radar Cone Beams
  if (getRadarMode(pp) === 'ACM' && !pp.onGround) {
    const acmHalf = getRadarConeHalfRad(pp, 'ACM');
    skyCtx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
    skyCtx.lineWidth = 1.5;
    skyCtx.setLineDash([6, 6]);
    skyCtx.beginPath();
    skyCtx.moveTo(pp.x, pp.y);
    skyCtx.lineTo(pp.x + Math.cos(pp.angle - acmHalf) * 520, pp.y + Math.sin(pp.angle - acmHalf) * 520);
    skyCtx.moveTo(pp.x, pp.y);
    skyCtx.lineTo(pp.x + Math.cos(pp.angle + acmHalf) * 520, pp.y + Math.sin(pp.angle + acmHalf) * 520);
    skyCtx.stroke();
    skyCtx.setLineDash([]);
  }

  if (pp.radarTarget && pp.radarTarget.alive) {
    const rt = pp.radarTarget;
    const dist = Math.hypot(rt.x - pp.x, rt.y - pp.y);
    const distM = dist * PX_TO_M;
    skyCtx.strokeStyle = '#4ade80';
    skyCtx.lineWidth = 2;
    skyCtx.strokeRect(Math.round(rt.x - 22), Math.round(rt.y - 22), 44, 44);

    skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
    skyCtx.fillStyle = '#6ee7b7';
    skyCtx.textAlign = 'center';
    skyCtx.fillText(`STT ${(distM / 1000).toFixed(1)}km`, Math.round(rt.x), Math.round(rt.y + 35));

    // EEGS Lead-Computing Cannon Pipper with Ballistic Drop Compensation
    if (distM < 1500) {
      const tLead = dist / (pp.isOverpowered ? 1650 : 980);
      const lx = rt.x + (rt.vx - pp.vx * 0.35) * tLead;
      const ly = rt.y + (rt.vy - pp.vy * 0.35) * tLead + 0.5 * 45 * tLead * tLead;
      skyCtx.strokeStyle = '#fde047';
      skyCtx.lineWidth = 1.5;
      skyCtx.beginPath();
      skyCtx.arc(lx, ly, 8, 0, Math.PI * 2);
      skyCtx.stroke();
      skyCtx.setLineDash([3, 3]);
      skyCtx.beginPath();
      skyCtx.moveTo(rt.x, rt.y);
      skyCtx.lineTo(lx, ly);
      skyCtx.stroke();
      skyCtx.setLineDash([]);
    }
  }
}

export function drawOffscreenIndicators(viewX, viewY) {
  const skyCtx = state.skyCtx;
  const cx = viewX + state.screenW / 2;
  const cy = viewY + state.screenH / 2;
  const pad = 34;

  for (const p of state.planes) {
    if (!p.alive || p.abandoned || p.isPlayer) continue;
    if (p.x >= viewX + 10 && p.x <= viewX + state.screenW - 10 && p.y >= viewY + 10 && p.y <= viewY + state.screenH - 10) {
      continue;
    }
    const ang = Math.atan2(p.y - cy, p.x - cx);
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
    skyCtx.fillStyle = p.team === 'blue' ? '#38bdf8' : (p === (state.playerPlane && state.playerPlane.radarTarget) ? '#4ade80' : '#fb7185');
    skyCtx.beginPath();
    skyCtx.moveTo(10, 0);
    skyCtx.lineTo(-7, -6);
    skyCtx.lineTo(-4, 0);
    skyCtx.lineTo(-7, 6);
    skyCtx.closePath();
    skyCtx.fill();
    skyCtx.restore();
  }
}

export function renderWorld(dt) {
  const skyCtx = state.skyCtx;
  const { screenW, screenH, cam } = state;

  const shakeX = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0;
  const shakeY = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0;
  const viewX = Math.round(cam.x - screenW / 2 + shakeX);
  const viewY = Math.round(cam.y - screenH / 2 + shakeY);

  renderSkyBackdrop(skyCtx, screenW, screenH, 'air', viewY);

  skyCtx.save();
  skyCtx.translate(-viewX, -viewY);

  // Sun, Parallax Mountains & Volumetric/Pixel Clouds (scales with CLASSIC / HIGH / ULTRA)
  renderCelestialSun(skyCtx, viewX, viewY, screenW, screenH, state.match.timeSec);
  renderAtmosphericMountains(skyCtx, viewX, viewY, screenW, BASE_Y, { isSea: false, warmCanyon: false });
  renderClouds(skyCtx, CLOUDS, viewX, screenW, dt);

  // Water Bodies (with reflections & sun shimmer on HIGH / ULTRA)
  renderWaterSurface(skyCtx, viewX, screenW, WATER_Y, null, state.match.timeSec);

  // Terrain Polygon (Continuous Natural Landscape on REALISTIC, Stylized Pixel Terrain on CLASSIC/HIGH/ULTRA)
  const startX = Math.max(0, Math.floor(viewX / 8) * 8 - 16);
  const endX = Math.min(WORLD_W, Math.ceil((viewX + screenW) / 8) * 8 + 16);

  if (!renderRealisticTerrain(skyCtx, terrainHeights, startX, endX, WATER_Y, 'air')) {
    skyCtx.fillStyle = '#3f2e21';
    skyCtx.beginPath();
    skyCtx.moveTo(startX, WORLD_H);
    for (let x = startX; x <= endX; x += 8) {
      skyCtx.lineTo(x, terrainHeights[x]);
    }
    skyCtx.lineTo(endX, WORLD_H);
    skyCtx.closePath();
    skyCtx.fill();

    for (let x = startX; x < endX; x += 8) {
      const ty = terrainHeights[x];
      skyCtx.fillStyle = '#654321';
      skyCtx.fillRect(x, ty + 8, 9, 18);
      skyCtx.fillStyle = ty > WATER_Y + 4 ? '#94a3b8' : '#22c55e';
      skyCtx.fillRect(x, ty, 9, 9);
      if (ty <= WATER_Y + 4) {
        skyCtx.fillStyle = '#4ade80';
        skyCtx.fillRect(x, ty, 9, 3);
      }
    }
    renderTerrainShadingOverlay(skyCtx, terrainHeights, startX, endX, WATER_Y, 'air');
  }
  renderEntityShadowsAndReflections(skyCtx, {
    planes: state.planes,
    groundTargets: state.groundTargets,
    surfaceYFn: getSurfaceY,
    timeSec: state.match.timeSec
  });

  // Airbases
  drawAirbase(BASES.blue);
  drawAirbase(BASES.red);

  // Friendly Blue Supply Convoy in Air Jet Escort Mode
  for (const gt of state.groundTargets) {
    if (!gt.alive) continue;
    skyCtx.save();
    skyCtx.translate(Math.round(gt.x), Math.round(gt.y));
    skyCtx.scale(gt.facing || 1, 1);
    skyCtx.fillStyle = gt.team === 'blue' ? '#1d4ed8' : '#991b1b';
    skyCtx.fillRect(-26, -22, 34, 15);
    skyCtx.fillStyle = gt.team === 'blue' ? '#38bdf8' : '#d97706';
    skyCtx.fillRect(8, -19, 16, 12);
    skyCtx.fillStyle = '#0f172a';
    skyCtx.fillRect(-22, -7, 9, 7);
    skyCtx.fillRect(-4, -7, 9, 7);
    skyCtx.fillRect(12, -7, 9, 7);
    skyCtx.restore();
    const hpFrac = clamp(gt.hp / gt.hpMax, 0, 1);
    skyCtx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    skyCtx.fillRect(Math.round(gt.x - 23), Math.round(gt.y - 36), 46, 5);
    skyCtx.fillStyle = gt.team === 'blue' ? '#38bdf8' : '#facc15';
    skyCtx.fillRect(Math.round(gt.x - 22), Math.round(gt.y - 35), Math.round(44 * hpFrac), 3);
  }

  // Countermeasures
  for (const cm of state.countermeasures) {
    if (cm.type === 'chaff') {
      const alpha = clamp(cm.life / cm.maxLife, 0.15, 0.7);
      skyCtx.fillStyle = `rgba(186, 230, 253, ${alpha * 0.45})`;
      for (let k = 0; k < 7; k++) {
        const ox = Math.sin(k * 2.1 + state.match.timeSec * 3) * cm.radius * 0.7;
        const oy = Math.cos(k * 1.7 + state.match.timeSec * 2) * cm.radius * 0.5;
        skyCtx.fillRect(Math.round(cm.x + ox), Math.round(cm.y + oy), 4, 4);
      }
    } else {
      skyCtx.fillStyle = '#fde047';
      skyCtx.fillRect(Math.round(cm.x - 5), Math.round(cm.y - 5), 10, 10);
      skyCtx.fillStyle = '#ffffff';
      skyCtx.fillRect(Math.round(cm.x - 3), Math.round(cm.y - 3), 6, 6);
    }
  }

  // Particles (Volumetric Smoke/Fireballs on REALISTIC, Crisp Pixel on Tiers 1-3)
  renderWorldParticles(skyCtx, state.particles);

  // Cannon Tracer Rounds
  for (const b of state.bullets) {
    if (b.isHyper) {
      skyCtx.strokeStyle = '#38bdf8';
      skyCtx.lineWidth = 5;
      skyCtx.beginPath();
      skyCtx.moveTo(b.x, b.y);
      skyCtx.lineTo(b.x - b.vx * 0.028, b.y - b.vy * 0.028);
      skyCtx.stroke();
      skyCtx.strokeStyle = '#fef08a';
      skyCtx.lineWidth = 2;
      skyCtx.beginPath();
      skyCtx.moveTo(b.x, b.y);
      skyCtx.lineTo(b.x - b.vx * 0.018, b.y - b.vy * 0.018);
      skyCtx.stroke();
    } else {
      skyCtx.strokeStyle = b.team === 'blue' ? '#fde047' : '#fb7185';
      skyCtx.lineWidth = 3;
      skyCtx.beginPath();
      skyCtx.moveTo(b.x, b.y);
      skyCtx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022);
      skyCtx.stroke();
    }
  }

  // Guided Missiles
  for (const m of state.missiles) {
    skyCtx.save();
    skyCtx.translate(Math.round(m.x), Math.round(m.y));
    skyCtx.rotate(m.angle);
    if (m.life > 1.2) {
      skyCtx.fillStyle = m.isHyper ? '#38bdf8' : '#fb923c';
      skyCtx.fillRect(-16, -2, 8, 4);
    }
    skyCtx.fillStyle = '#f8fafc';
    skyCtx.fillRect(-8, -2, 16, 4);
    skyCtx.fillStyle = m.type === 'SARH' ? '#10b981' : '#f59e0b';
    skyCtx.fillRect(5, -2, 5, 4);
    skyCtx.restore();
  }

  // Parachuting & Sprinting Pilots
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
    skyCtx.fillStyle = pl.team === 'blue' ? '#38bdf8' : '#f43f5e';
    skyCtx.fillRect(px - 3, py - 8, 6, 6);
    skyCtx.fillStyle = '#fde047';
    skyCtx.fillRect(px - 2, py - 12, 4, 4);
    skyCtx.fillStyle = '#0f172a';
    skyCtx.fillRect(px - 3 + stride, py - 2, 3, 4);
    skyCtx.fillRect(px - stride, py - 2, 3, 4);
  }

  // High-Altitude Condensation Contrails (REALISTIC) + Fighter Aircraft (4-Tier Realism!)
  renderRealisticAircraftTrails(skyCtx, state.planes);
  for (const p of state.planes) {
    if (!p.alive) continue;
    const pBase = BASES[p.team] || (p.x < WORLD_W / 2 ? BASES.blue : BASES.red);
    const showGear = p.onGround || (p.y > pBase.y - 95 && Math.abs(p.x - (pBase.x1 + pBase.x2) * 0.5) < 520);
    drawPlaneModel(skyCtx, p, { showGear, timeSec: state.match.timeSec });

    if (state.gameState === 'PLAYING' && !p.isPlayer && !p.abandoned) {
      const distM = Math.hypot(p.x - cam.x, p.y - cam.y) * PX_TO_M;
      if (distM < 2800) {
        skyCtx.font = 'bold 10px "JetBrains Mono", monospace';
        skyCtx.textAlign = 'center';
        skyCtx.fillStyle = p.team === 'blue' ? '#7dd3fc' : (state.selectedMode === 'ffa' ? '#e9d5ff' : (p.isDrone ? '#fdba74' : '#fda4af'));
        skyCtx.fillText(p.callsign, Math.round(p.x), Math.round(p.y - 24));
      }
    }
  }

  // Dynamic World Bloom Halos (HIGH / ULTRA)
  renderDynamicWorldLighting(skyCtx, viewX, viewY, screenW, screenH);

  // World-Space Avionics Reticles
  if (state.gameState === 'PLAYING' && state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
    drawWorldAvionicsReticles(state.playerPlane, viewX, viewY);
  }

  skyCtx.restore();

  renderScreenPostFX(skyCtx, screenW, screenH, state.match.timeSec, 'air');

  if (state.gameState === 'PLAYING') {
    drawOffscreenIndicators(viewX, viewY);
  }
}
