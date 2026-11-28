// True 3D Spatial Movement, 3D Mouse Steering & Aiming, 3D Ballistics/Missiles/Collisions,
// MQ-9 Reaper 3D Laser Targeting, and 3D Volumetric Radar (Height x Length x Width).
import {
  WORLD_W,
  WORLD_H,
  BASE_Y,
  WATER_Y,
  PX_TO_M,
  RADAR_RANGES,
  BASES,
  terrainHeights,
  getSurfaceY,
  wrapAngle,
  clamp
} from './constants.js';
import { SEA_SURFACE_Y, SEA_FLOOR_Y } from './seaConstants.js';
import {
  GROUND_WORLD_W,
  GROUND_BLUE_BASE,
  GROUND_RED_BASE,
  groundTerrainHeights,
  getGroundTerrainY
} from './groundConstants.js';
import { state, pushEventToast } from './state.js';
import { audio } from './audio.js';
import { applyDamage, spawnExplosion } from './combat.js';
import { applyShipDamage } from './seaCombat.js';
import { applyTankDamage, applyGroundTargetDamage } from './groundCombat.js';
import { applyHeliDamage } from './helicopters.js';
import { COMBINED_COAST_X, isCombinedNoSeaMode } from './combined.js';

export const WORLD_3D_Z_LIMIT = 2400;
const GRAVITY_3D_BOMB = 290;
const GRAVITY_3D_SHELL = 225;

// Left-handed 3D forward unit vector: (+X east/length, +Y up/height, -Z right when turning clockwise from +X)
export function dirFromYawPitch(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [cp * Math.cos(yaw), Math.sin(pitch), -cp * Math.sin(yaw)];
}

export function get3DWorldMaxX() {
  if (state.theater === 'GROUND' && (state.selectedMode === 'ground_artillery' || state.artilleryEnabled)) {
    return GROUND_WORLD_W;
  }
  return WORLD_W;
}

// Exact 3D surface Y in 2D coordinates (smaller = higher) matching renderer3d.js terrainHeight3D!
export function get3DSurfaceY2D(wx, wz = 0) {
  const maxX = get3DWorldMaxX();
  const cx = clamp(wx, 0, maxX);
  if (state.theater === 'SEA') return SEA_SURFACE_Y;
  if (state.theater === 'COMBINED' && !isCombinedNoSeaMode() && cx >= COMBINED_COAST_X) {
    return SEA_SURFACE_Y;
  }
  const useGround = state.theater === 'GROUND' || state.theater === 'HELI' || state.theater === 'COMBINED';
  const heights = useGround ? groundTerrainHeights : terrainHeights;
  const flatZones = useGround ? [GROUND_BLUE_BASE, GROUND_RED_BASE] : [BASES.blue, BASES.red];
  const ix = Math.round(clamp(cx, 0, heights.length - 1));
  let baseY2D = heights[ix];
  if (Math.abs(wz) > 10) {
    let flatMask = 1;
    for (const fz of flatZones) {
      if (cx >= fz.x1 - 120 && cx <= fz.x2 + 120) {
        flatMask = 0.06;
        break;
      }
    }
    const zBlend = clamp(Math.abs(wz) / 340, 0, 1) * flatMask;
    const undul =
      Math.sin(cx * 0.0028 + wz * 0.0042) * 58 +
      Math.cos(cx * 0.0061 - wz * 0.0031) * 28 +
      (Math.abs(wz) > 420 ? Math.max(0, Math.sin(cx * 0.0017 + Math.abs(wz) * 0.0022)) * (Math.abs(wz) - 420) * 0.17 : 0);
    baseY2D -= undul * zBlend;
  }
  if (!useGround) baseY2D = Math.min(WATER_Y, baseY2D);
  return baseY2D;
}

export function getActive3DPlayer() {
  if (state.activeGuidedMissile && state.activeGuidedMissile.life > 0) {
    const m = state.activeGuidedMissile;
    return { entity: m, kind: m.type === 'SUBORBITAL_MSL' ? 'suborbital' : 'missile' };
  }
  if (state.activeDrone && state.activeDrone.alive) {
    return { entity: state.activeDrone, kind: 'drone' };
  }
  if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
    return { entity: state.playerPlane, kind: 'plane' };
  }
  if (state.playerHeli && state.playerHeli.alive) {
    return { entity: state.playerHeli, kind: 'heli' };
  }
  if (state.playerTank && state.playerTank.alive) {
    return { entity: state.playerTank, kind: 'tank' };
  }
  if (state.playerShip && state.playerShip.alive) {
    return { entity: state.playerShip, kind: state.playerShip.isSubmarine ? 'sub' : 'ship' };
  }
  return { entity: null, kind: 'none' };
}

function initEntity3D(e, isPlayer = false) {
  if (e._has3D) return;
  e._has3D = true;
  if (e.z === undefined) {
    if (isPlayer) {
      e.z = 0;
    } else {
      // Spread AI formations realistically across 3D Width (-1350 .. +1350)
      const seed = ((e.id || 1) * 2654435761) >>> 0;
      const frac = ((seed % 1000) / 1000) * 2 - 1;
      e.z = Math.round(frac * 1350);
    }
  }
  if (e.vz === undefined) e.vz = 0;
  const baseYaw = e.facing !== undefined
    ? (e.facing < 0 ? Math.PI : 0)
    : (e.angle !== undefined ? (Math.cos(e.angle) < 0 ? Math.PI : 0) : 0);
  if (e.yaw3d === undefined) e.yaw3d = baseYaw;
  if (e.pitch3d === undefined) e.pitch3d = 0;
  if (e.roll3d === undefined) e.roll3d = 0;
  if (e.aimYaw3d === undefined) e.aimYaw3d = e.yaw3d;
  if (e.aimPitch3d === undefined) e.aimPitch3d = e.turretElev || 0;
}

export function ensure3DEntities() {
  for (const p of state.planes) initEntity3D(p, Boolean(p.isPlayer));
  for (const s of state.ships) initEntity3D(s, Boolean(s.isPlayer));
  for (const t of state.tanks) initEntity3D(t, Boolean(t.isPlayer));
  for (const h of state.helicopters) initEntity3D(h, Boolean(h.isPlayer));
  for (const d of state.drones) initEntity3D(d, d === state.activeDrone);
  for (const gt of state.groundTargets) initEntity3D(gt, false);
  for (const m of state.missiles) { if (m.z === undefined) m.z = 0; if (m.vz === undefined) m.vz = 0; }
  for (const b of state.bullets) { if (b.z === undefined) b.z = 0; if (b.vz === undefined) b.vz = 0; }
  for (const sh of state.shells) { if (sh.z === undefined) sh.z = 0; if (sh.vz === undefined) sh.vz = 0; }
  for (const bm of state.bombs) { if (bm.z === undefined) bm.z = 0; if (bm.vz === undefined) bm.vz = 0; }
  for (const tp of state.torpedoes) { if (tp.z === undefined) tp.z = 0; if (tp.vz === undefined) tp.vz = 0; }
  for (const pt of state.particles) { if (pt.z === undefined) pt.z = 0; if (pt.vz === undefined) pt.vz = 0; }

  if (!state.true3D.initialized) {
    state.true3D.initialized = true;
    const { entity } = getActive3DPlayer();
    if (entity) {
      state.true3D.aimYaw = entity.yaw3d || 0;
      state.true3D.aimPitch = entity.pitch3d || 0;
    }
  }
}

export function apply3DMouseDelta(dx, dy) {
  state.true3D.mouseDeltaX += dx;
  state.true3D.mouseDeltaY += dy;
}

function update3DMouseAim(dt) {
  const t3 = state.true3D;
  const sens = 0.0042;

  // 1. Direct pointer-lock / drag mouse delta
  if (Math.abs(t3.mouseDeltaX) > 0.001 || Math.abs(t3.mouseDeltaY) > 0.001) {
    t3.aimYaw = wrapAngle(t3.aimYaw + t3.mouseDeltaX * sens);
    t3.aimPitch = clamp(t3.aimPitch - t3.mouseDeltaY * sens, -1.32, 1.32);
    t3.mouseDeltaX = 0;
    t3.mouseDeltaY = 0;
    return;
  }

  // 2. Smooth free-cursor 3D mouse control (works immediately without requiring Pointer Lock!)
  if (state.gameState === 'PLAYING' && dt > 0 && !t3.pointerLocked) {
    const halfW = Math.max(1, state.screenW * 0.5);
    const halfH = Math.max(1, state.screenH * 0.5);
    const nx = clamp((state.mouseState.clientX - halfW) / halfW, -1, 1);
    const ny = clamp((state.mouseState.clientY - halfH) / halfH, -1, 1);
    if (Math.abs(nx) > 0.10) {
      const sign = Math.sign(nx);
      const mag = (Math.abs(nx) - 0.10) / 0.90;
      t3.aimYaw = wrapAngle(t3.aimYaw + sign * mag * mag * 1.85 * dt);
    }
    if (Math.abs(ny) > 0.10) {
      const sign = Math.sign(ny);
      const mag = (Math.abs(ny) - 0.10) / 0.90;
      t3.aimPitch = clamp(t3.aimPitch - sign * mag * mag * 1.45 * dt, -1.25, 1.25);
    }
  }
}

// =========================================================================
// 3D BALLISTIC IMPACT CALCULATORS (FOR BOMBING VIEW, TANK CANNON & DECK VIEW)
// =========================================================================
export function compute3DBombImpact(p) {
  if (!p) return { x: 0, y: BASE_Y, z: 0, tti: 0 };
  let px = p.x;
  let py = p.y;
  let pz = p.z || 0;
  const vx = p.vx || 0;
  let vy = p.vy || 0;
  const vz = p.vz || 0;
  let t = 0;
  const step = 0.08;
  for (let i = 0; i < 120; i++) {
    t += step;
    vy += GRAVITY_3D_BOMB * step;
    px += vx * step;
    py += vy * step;
    pz += vz * step;
    const sy = get3DSurfaceY2D(px, pz);
    if (py >= sy) {
      return { x: px, y: sy, z: pz, tti: t };
    }
  }
  return { x: px, y: get3DSurfaceY2D(px, pz), z: pz, tti: t };
}

export function compute3DShellImpact(ox, oy, oz, yaw, pitch, speed = 780, gravity = GRAVITY_3D_SHELL) {
  const [fx, fyUp, fz] = dirFromYawPitch(yaw, pitch);
  let px = ox;
  let py = oy;
  let pz = oz;
  const vx = fx * speed;
  let vy = -fyUp * speed;
  const vz = fz * speed;
  const step = 0.09;
  const maxX = get3DWorldMaxX();
  for (let i = 0; i < 95; i++) {
    vy += gravity * step;
    px = clamp(px + vx * step, 0, maxX);
    py += vy * step;
    pz = clamp(pz + vz * step, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    const sy = get3DSurfaceY2D(px, pz);
    if (py >= sy) {
      return { x: px, y: sy, z: pz, distM: Math.hypot(px - ox, py - oy, pz - oz) * PX_TO_M };
    }
  }
  return { x: px, y: get3DSurfaceY2D(px, pz), z: pz, distM: Math.hypot(px - ox, py - oy, pz - oz) * PX_TO_M };
}

// =========================================================================
// 3D WEAPON FIRING, 3D TARGET LOCK & MQ-9 REAPER 3D LASER TARGETING
// =========================================================================
function collect3DHostiles(team) {
  const out = [];
  for (const p of state.planes) if (p.alive && !p.abandoned && p.team !== team) out.push(p);
  for (const s of state.ships) if (s.alive && s.team !== team) out.push(s);
  for (const t of state.tanks) if (t.alive && t.team !== team) out.push(t);
  for (const h of state.helicopters) if (h.alive && h.team !== team) out.push(h);
  for (const gt of state.groundTargets) if (gt.alive && gt.team !== team) out.push(gt);
  return out;
}

export function lock3DTarget(owner = null) {
  const act = owner ? { entity: owner } : getActive3DPlayer();
  const me = act.entity;
  if (!me || !me.alive) return null;
  const foes = collect3DHostiles(me.team || 'blue');
  if (foes.length === 0) {
    me.radarTarget = null;
    pushEventToast('3D RADAR: NO CONTACTS IN SECTOR', 'text-slate-300 border-slate-500');
    return null;
  }
  const [afx, afy, afz] = dirFromYawPitch(state.true3D.aimYaw, state.true3D.aimPitch);
  const scored = foes.map((f) => {
    const dx = f.x - me.x;
    const dyUp = -(f.y - me.y);
    const dz = (f.z || 0) - (me.z || 0);
    const dist = Math.hypot(dx, dyUp, dz) || 1;
    const align = (dx * afx + dyUp * afy + dz * afz) / dist;
    return { f, score: (1.2 - align) * 4000 + dist };
  }).sort((a, b) => a.score - b.score);

  const curIdx = scored.findIndex((s) => s.f === me.radarTarget);
  const next = scored[(curIdx + 1) % scored.length].f;
  me.radarTarget = next;
  audio.beep(1180, 0.08, 0.05, 'square');
  const distKm = ((Math.hypot(next.x - me.x, next.y - me.y, (next.z || 0) - (me.z || 0)) * PX_TO_M) / 1000).toFixed(1);
  pushEventToast(`🎯 3D STT LOCK: ${next.callsign || 'HOSTILE'} (${distKm} km)`, 'text-emerald-300 border-emerald-400');
  return next;
}

export function update3DReaperLaser() {
  const { entity } = getActive3DPlayer();
  const reaper = state.drones.find((d) => d.alive && (d.type === 'naval_reaper' || d.type === 'artillery_reaper'));
  const originX = reaper ? reaper.x : (entity ? entity.x : state.cam.x);
  const originY = reaper ? reaper.y : (entity ? Math.min(entity.y - 680, BASE_Y - 900) : BASE_Y - 1100);
  const originZ = reaper ? (reaper.z || 0) : (entity ? (entity.z || 0) : 0);

  // Cast 3D Laser Designator Ray along steep downward pitch + mouse aimYaw!
  const pitchDown = clamp(state.true3D.aimPitch - 0.52, -1.38, -0.18);
  const [fx, fyUp, fz] = dirFromYawPitch(state.true3D.aimYaw, pitchDown);
  let lx = originX;
  let ly = originY;
  let lz = originZ;
  const maxX = get3DWorldMaxX();
  for (let step = 1; step <= 110; step++) {
    lx = clamp(originX + fx * step * 48, 0, maxX);
    ly = originY - fyUp * step * 48;
    lz = clamp(originZ + fz * step * 48, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    const sy = get3DSurfaceY2D(lx, lz);
    if (ly >= sy) {
      ly = sy;
      break;
    }
  }

  // Snap laser designator cleanly onto any enemy within 180px 3D radius!
  const foes = collect3DHostiles(entity ? entity.team : 'blue');
  let best = null;
  let bestD = 220;
  for (const f of foes) {
    const d = Math.hypot(f.x - lx, f.y - ly, (f.z || 0) - lz);
    if (d < bestD) { bestD = d; best = f; }
  }
  if (best) {
    lx = best.x; ly = best.y; lz = best.z || 0;
  }
  state.true3D.laserTarget = best;
  state.true3D.laserWorldPos = { x: lx, y: ly, z: lz };
  return { originX, originY, originZ, lx, ly, lz, target: best };
}

export function fire3DPrimaryWeapon(owner = null, kind = null) {
  const act = owner ? { entity: owner, kind: kind || owner.entityType } : getActive3DPlayer();
  const me = act.entity;
  if (!me || !me.alive) return false;

  // In MQ-9 Reaper Laser Targeting View: [SPACE] calls precision 3D Laser-Guided Artillery Shell onto the laser spot!
  if (state.true3DView === 'REAPER_LASER') {
    if (me.gunCooldown > 0) return false;
    me.gunCooldown = 0.65;
    const lp = state.true3D.laserWorldPos;
    state.shells.push({
      team: me.team || 'blue',
      owner: me,
      x: lp.x - 160,
      y: lp.y - 720,
      z: lp.z,
      vx: 220,
      vy: 640,
      vz: 0,
      dmg: 145,
      splashR: 135,
      isArtillery: true,
      isHyper: Boolean(me.isOverpowered),
      life: 4.5,
      is3D: true
    });
    audio.playCannon();
    pushEventToast('☄️ 3D REAPER LASER ARTILLERY INBOUND!', 'text-emerald-300 border-emerald-400');
    return true;
  }

  if (me.gunCooldown > 0) return false;
  const yaw = state.true3D.aimYaw;
  const pitch = state.true3D.aimPitch;
  const [fx, fyUp, fz] = dirFromYawPitch(yaw, pitch);

  if (act.kind === 'tank' || act.kind === 'ship') {
    const spd = me.isOverpowered ? 1150 : ((me.def && me.def.shellSpeed) || 820);
    me.gunCooldown = me.isOverpowered ? 0.2 : ((me.def && me.def.gunCooldown) || 0.72);
    if (!me.isOverpowered && me.gunAmmo > 0) me.gunAmmo--;
    state.shells.push({
      team: me.team || 'blue',
      owner: me,
      x: me.x + fx * 34,
      y: me.y - 24 - fyUp * 34,
      z: (me.z || 0) + fz * 34,
      vx: (me.vx || 0) * 0.25 + fx * spd,
      vy: -fyUp * spd,
      vz: (me.vz || 0) * 0.25 + fz * spd,
      dmg: me.isOverpowered ? 160 : ((me.def && me.def.gunDmg) || 68),
      splashR: (me.def && me.def.isArtillery) ? 130 : 75,
      isArtillery: Boolean(me.def && me.def.isArtillery),
      isHyper: Boolean(me.isOverpowered),
      life: 6.5,
      is3D: true
    });
    audio.playCannon();
    return true;
  }

  // Aircraft / Helicopter / Drone 3D Cannon Rounds
  if (!me.isOverpowered && me.gunAmmo <= 0) return false;
  me.gunCooldown = me.isOverpowered ? 0.04 : 0.085;
  if (!me.isOverpowered && me.gunAmmo > 0) me.gunAmmo--;
  const spd = me.isOverpowered ? 1620 : 1140;
  state.bullets.push({
    team: me.team || 'blue',
    owner: me,
    x: me.x + fx * 30,
    y: me.y - fyUp * 30,
    z: (me.z || 0) + fz * 30,
    vx: (me.vx || 0) * 0.4 + fx * spd,
    vy: (me.vy || 0) * 0.4 - fyUp * spd,
    vz: (me.vz || 0) * 0.4 + fz * spd,
    dmg: me.isOverpowered ? 45 : 22,
    isHyper: Boolean(me.isOverpowered),
    life: 2.0,
    is3D: true
  });
  audio.playCannon();
  return true;
}

export function fire3DMissile(owner = null, forcedType = null) {
  const act = owner ? { entity: owner, kind: owner.entityType } : getActive3DPlayer();
  const me = act.entity;
  if (!me || !me.alive || me.mslCooldown > 0) return false;
  me.mslCooldown = 0.45;

  const isSub = forcedType === 'SUBORBITAL_MSL';
  const isTV = forcedType === 'TV_MSL';
  const yaw = state.true3D.aimYaw;
  const pitch = isSub ? 1.28 : state.true3D.aimPitch;
  const [fx, fyUp, fz] = dirFromYawPitch(yaw, pitch);

  let target = (me.radarTarget && me.radarTarget.alive) ? me.radarTarget : state.true3D.laserTarget;
  if (!target && !isSub && !isTV) {
    const foes = collect3DHostiles(me.team || 'blue');
    if (foes.length > 0) {
      foes.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y, (a.z || 0) - (me.z || 0)) - Math.hypot(b.x - me.x, b.y - me.y, (b.z || 0) - (me.z || 0)));
      target = foes[0];
    }
  }

  const msl = {
    id: state.nextEntityId++,
    type: forcedType || (state.true3DView === 'REAPER_LASER' ? 'ATGM' : 'IR'),
    team: me.team || 'blue',
    shooter: me,
    target: target || null,
    x: me.x + fx * 30,
    y: me.y - 12 - fyUp * 30,
    z: (me.z || 0) + fz * 30,
    vx: fx * 420,
    vy: -fyUp * 420,
    vz: fz * 420,
    yaw3d: yaw,
    pitch3d: pitch,
    angle: Math.atan2(-fyUp, fx),
    speed: 440,
    maxSpeed: isSub ? 1120 : 940,
    accel: 460,
    life: isSub ? 18 : 11,
    isHyper: Boolean(me.isOverpowered),
    isPlayerGuided: isSub || isTV,
    suborbitalPhase: isSub ? 'BOOST' : null,
    boostTimer: isSub ? 3.0 : 0,
    speedMode: 'CRUISE',
    is3D: true
  };
  state.missiles.push(msl);
  if (isSub || isTV) state.activeGuidedMissile = msl;
  audio.playMissileLaunch(true);
  pushEventToast(`🚀 3D ${msl.type} LAUNCHED!`, 'text-orange-300 border-orange-400');
  return true;
}

export function drop3DBomb(owner = null) {
  const act = owner ? { entity: owner } : getActive3DPlayer();
  const me = act.entity;
  if (!me || !me.alive) return false;
  if ((!me.bombCap || me.bombCap <= 0) && (me.bombAmmo === undefined || me.bombAmmo <= 0)) {
    me.bombCap = 4;
    me.bombAmmo = 4;
  }
  if (me.bombAmmo !== undefined && me.bombAmmo <= 0 && !me.isOverpowered) {
    pushEventToast('OUT OF BOMBS!', 'text-rose-300 border-rose-400');
    return false;
  }
  if (me.bombAmmo > 0 && !me.isOverpowered) me.bombAmmo--;
  state.bombs.push({
    team: me.team || 'blue',
    owner: me,
    x: me.x,
    y: me.y + 12,
    z: me.z || 0,
    vx: me.vx || 0,
    vy: (me.vy || 0) + 35,
    vz: me.vz || 0,
    dmg: 240,
    splashR: 155,
    isLaserGuided: true,
    laserTarget: state.true3D.laserTarget || me.radarTarget || null,
    life: 12,
    is3D: true
  });
  audio.beep(380, 0.08, 0.05, 'triangle');
  pushEventToast('💣 3D LASER-GUIDED BOMB DROPPED!', 'text-amber-300 border-amber-400');
  return true;
}

export function fire3DTorpedo(owner = null) {
  const act = owner ? { entity: owner } : getActive3DPlayer();
  const me = act.entity;
  if (!me || !me.alive) return false;
  if (me.torpAmmo !== undefined && me.torpAmmo <= 0 && !me.isOverpowered) return false;
  if (me.torpAmmo > 0 && !me.isOverpowered) me.torpAmmo--;
  const [fx, , fz] = dirFromYawPitch(state.true3D.aimYaw, 0);
  const spd = 280;
  state.torpedoes.push({
    id: state.nextEntityId++,
    alive: true,
    team: me.team || 'blue',
    owner: me,
    x: me.x + fx * 36,
    y: Math.max(SEA_SURFACE_Y + 8, me.y),
    z: (me.z || 0) + fz * 36,
    vx: fx * spd,
    vy: 0,
    vz: fz * spd,
    dmg: 220,
    life: 14,
    is3D: true
  });
  audio.beep(260, 0.1, 0.05, 'sine');
  pushEventToast('🐟 3D TORPEDO AWAY!', 'text-cyan-300 border-cyan-400');
  return true;
}

// =========================================================================
// MAIN TRUE 3D MOVEMENT, AI & 3D COLLISION STEPPER
// =========================================================================
function apply3DHit(victim, dmg, attacker, hx, hy, label) {
  if (!victim || !victim.alive) return;
  if (victim.entityType === 'ship') applyShipDamage(victim, dmg, attacker, hx, hy, label);
  else if (victim.entityType === 'tank') applyTankDamage(victim, dmg, attacker, hx, hy, label);
  else if (victim.entityType === 'helicopter') applyHeliDamage(victim, dmg, attacker, hx, hy, label);
  else if (victim.entityType === 'groundTarget') applyGroundTargetDamage(victim, dmg, attacker, hx, hy, label);
  else applyDamage(victim, dmg, attacker, hx, hy, label);
}

function updatePlayer3DMovement(dt) {
  const { entity, kind } = getActive3DPlayer();
  if (!entity || !entity.alive) return;

  const up = state.keys['KeyW'] || state.keys['ArrowUp'] || state.touchState.up;
  const down = state.keys['KeyS'] || state.keys['ArrowDown'] || state.touchState.down;
  const left = state.keys['KeyA'] || state.keys['ArrowLeft'] || state.touchState.ccw;
  const right = state.keys['KeyD'] || state.keys['ArrowRight'] || state.touchState.cw;
  const fireHeld = state.keys['Space'] || state.touchState.gun || state.mouseState.down;
  const maxX = get3DWorldMaxX();

  if (kind === 'plane') {
    const p = entity;
    if (p.gunCooldown > 0) p.gunCooldown = Math.max(0, p.gunCooldown - dt);
    if (p.mslCooldown > 0) p.mslCooldown = Math.max(0, p.mslCooldown - dt);
    p.onGround = false;

    // Throttle control
    if (up) p.throttle = clamp((p.throttle || 80) + 52 * dt, 25, 110);
    if (down) p.throttle = clamp((p.throttle || 80) - 52 * dt, 25, 110);
    // Keyboard yaw adds smoothly to 3D aimYaw!
    if (left) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw - 1.65 * dt);
    if (right) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw + 1.65 * dt);

    const dyaw = wrapAngle(state.true3D.aimYaw - p.yaw3d);
    const dpitch = state.true3D.aimPitch - p.pitch3d;
    p.yaw3d = wrapAngle(p.yaw3d + clamp(dyaw, -2.4 * dt, 2.4 * dt));
    p.pitch3d = clamp(p.pitch3d + clamp(dpitch, -2.1 * dt, 2.1 * dt), -1.25, 1.25);
    p.roll3d = clamp(-dyaw * 1.4, -0.95, 0.95);

    const maxSpd = p.isOverpowered ? 680 : ((p.def && p.def.maxSpeed) || 420);
    const goalSpd = Math.max(150, maxSpd * ((p.throttle || 80) / 100));
    p.speed = (p.speed || 260) + (goalSpd - (p.speed || 260)) * Math.min(1, 2.5 * dt);
    const [fx, fyUp, fz] = dirFromYawPitch(p.yaw3d, p.pitch3d);
    p.vx = fx * p.speed;
    p.vy = -fyUp * p.speed;
    p.vz = fz * p.speed;
    p.x = clamp(p.x + p.vx * dt, 100, maxX - 100);
    p.z = clamp((p.z || 0) + p.vz * dt, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    const surfY = get3DSurfaceY2D(p.x, p.z);
    p.y = clamp(p.y + p.vy * dt, 160, surfY - 26);
    p.angle = Math.atan2(p.vy, Math.cos(p.yaw3d) >= 0 ? Math.max(40, Math.abs(p.vx)) : -Math.max(40, Math.abs(p.vx)));
    p.upright = Math.cos(p.yaw3d) >= 0 ? 1 : -1;
    p.aimYaw3d = state.true3D.aimYaw;
    p.aimPitch3d = state.true3D.aimPitch;

    if (fireHeld) fire3DPrimaryWeapon(p, 'plane');
  } else if (kind === 'heli') {
    const h = entity;
    if (h.gunCooldown > 0) h.gunCooldown = Math.max(0, h.gunCooldown - dt);
    if (h.mslCooldown > 0) h.mslCooldown = Math.max(0, h.mslCooldown - dt);
    h.rotorPhase = (h.rotorPhase || 0) + dt * 32;
    if (left) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw - 1.8 * dt);
    if (right) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw + 1.8 * dt);
    h.yaw3d = wrapAngle(h.yaw3d + clamp(wrapAngle(state.true3D.aimYaw - h.yaw3d), -2.6 * dt, 2.6 * dt));
    const [fx, fyUp, fz] = dirFromYawPitch(h.yaw3d, state.true3D.aimPitch);
    const spd = ((h.def && h.def.maxSpeed) || 260) * (h.isOverpowered ? 1.35 : 1);
    const fwd = up ? 1 : (down ? -0.65 : 0);
    h.vx += (fx * spd * fwd - (h.vx || 0)) * Math.min(1, 3.8 * dt);
    h.vz += (fz * spd * fwd - (h.vz || 0)) * Math.min(1, 3.8 * dt);
    const climb = up ? (-fyUp * spd * 0.9) : (down ? 90 : 0);
    h.vy += (climb - (h.vy || 0)) * Math.min(1, 4.0 * dt);
    h.x = clamp(h.x + h.vx * dt, 100, maxX - 100);
    h.z = clamp((h.z || 0) + h.vz * dt, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    const floorY = get3DSurfaceY2D(h.x, h.z) - 24;
    h.y = clamp(h.y + h.vy * dt, 180, floorY);
    h.facing = Math.cos(h.yaw3d) >= 0 ? 1 : -1;
    h.tilt = clamp(fwd * 0.2, -0.25, 0.25);
    h.aimYaw3d = state.true3D.aimYaw;
    h.aimPitch3d = state.true3D.aimPitch;
    if (fireHeld) fire3DPrimaryWeapon(h, 'heli');
  } else if (kind === 'ship' || kind === 'sub') {
    const s = entity;
    if (s.gunCooldown > 0) s.gunCooldown = Math.max(0, s.gunCooldown - dt);
    if (s.mslCooldown > 0) s.mslCooldown = Math.max(0, s.mslCooldown - dt);
    if (left) s.yaw3d = wrapAngle(s.yaw3d - 0.95 * dt);
    if (right) s.yaw3d = wrapAngle(s.yaw3d + 0.95 * dt);
    const maxSpd = ((s.def && s.def.maxSpeed) || 120) * (s.isOverpowered ? 1.4 : 1);
    const thrust = up ? maxSpd : (down ? -maxSpd * 0.55 : 0);
    const [hx, , hz] = dirFromYawPitch(s.yaw3d, 0);
    s.vx += (hx * thrust - (s.vx || 0)) * Math.min(1, 2.2 * dt);
    s.vz += (hz * thrust - (s.vz || 0)) * Math.min(1, 2.2 * dt);
    s.x = clamp(s.x + s.vx * dt, 140, maxX - 140);
    s.z = clamp((s.z || 0) + s.vz * dt, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    if (s.isSubmarine) {
      if (state.keys['ShiftLeft'] || state.keys['ShiftRight']) s.depth = clamp((s.depth || 0) + 65 * dt, 0, 260);
      if (state.keys['ControlLeft'] || state.keys['ControlRight']) s.depth = clamp((s.depth || 0) - 65 * dt, 0, 260);
      s.isSubmerged = (s.depth || 0) > 12;
      s.y = SEA_SURFACE_Y + (s.depth || 0);
    } else {
      s.y = SEA_SURFACE_Y;
    }
    s.facing = Math.cos(s.yaw3d) >= 0 ? 1 : -1;
    s.aimYaw3d = state.true3D.aimYaw;
    s.aimPitch3d = clamp(state.true3D.aimPitch, -0.15, 1.24);
    s.turretElev = clamp(s.aimPitch3d, 0.05, 1.24);
    if (fireHeld) fire3DPrimaryWeapon(s, 'ship');
  } else if (kind === 'tank') {
    const t = entity;
    if (t.gunCooldown > 0) t.gunCooldown = Math.max(0, t.gunCooldown - dt);
    if (t.mslCooldown > 0) t.mslCooldown = Math.max(0, t.mslCooldown - dt);
    if (left) t.yaw3d = wrapAngle(t.yaw3d - 1.35 * dt);
    if (right) t.yaw3d = wrapAngle(t.yaw3d + 1.35 * dt);
    const maxSpd = ((t.def && t.def.maxSpeed) || 140) * (t.isOverpowered ? 1.45 : 1);
    const drive = up ? maxSpd : (down ? -maxSpd * 0.65 : 0);
    const [hx, , hz] = dirFromYawPitch(t.yaw3d, 0);
    t.vx += (hx * drive - (t.vx || 0)) * Math.min(1, 3.6 * dt);
    t.vz += (hz * drive - (t.vz || 0)) * Math.min(1, 3.6 * dt);
    t.x = clamp(t.x + t.vx * dt, 100, maxX - 100);
    t.z = clamp((t.z || 0) + t.vz * dt, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    t.y = get3DSurfaceY2D(t.x, t.z);
    const aheadY = get3DSurfaceY2D(t.x + hx * 20, t.z + hz * 20);
    t.slope = clamp(Math.atan2(aheadY - t.y, 20), -0.45, 0.45);
    t.facing = Math.cos(t.yaw3d) >= 0 ? 1 : -1;
    t.aimYaw3d = state.true3D.aimYaw;
    t.aimPitch3d = clamp(state.true3D.aimPitch, -0.52, 1.24);
    t.turretElev = t.aimPitch3d;
    if (fireHeld) fire3DPrimaryWeapon(t, 'tank');
  } else if (kind === 'suborbital' || kind === 'missile') {
    const m = entity;
    if (left) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw - 1.8 * dt);
    if (right) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw + 1.8 * dt);
    if (m.type === 'SUBORBITAL_MSL' && m.suborbitalPhase === 'TERMINAL') {
      state.true3D.aimPitch = clamp(state.true3D.aimPitch, -1.35, -0.24);
    }
    m.yaw3d = state.true3D.aimYaw;
    m.pitch3d = state.true3D.aimPitch;
  }
}

function updateAIAndProjectiles3D(dt) {
  const maxX = get3DWorldMaxX();
  const t = state.match.timeSec || 0;

  // Gentle realistic 3D patrol / dogfight motion for AI units in (X, Y, Z)
  for (const p of state.planes) {
    if (!p.alive || p.isPlayer) continue;
    p.yaw3d = wrapAngle(p.yaw3d + Math.sin(t * 0.45 + p.id) * 0.42 * dt);
    p.pitch3d = Math.sin(t * 0.6 + p.id * 1.7) * 0.22;
    p.roll3d = Math.cos(t * 0.45 + p.id) * 0.35;
    const spd = Math.max(190, p.speed || 260);
    const [fx, fyUp, fz] = dirFromYawPitch(p.yaw3d, p.pitch3d);
    p.vx = fx * spd; p.vy = -fyUp * spd; p.vz = fz * spd;
    p.x = clamp(p.x + p.vx * dt, 180, maxX - 180);
    p.z = clamp((p.z || 0) + p.vz * dt, -WORLD_3D_Z_LIMIT + 200, WORLD_3D_Z_LIMIT - 200);
    if (Math.abs(p.z) > WORLD_3D_Z_LIMIT - 260 || p.x < 260 || p.x > maxX - 260) {
      p.yaw3d = wrapAngle(p.yaw3d + 1.4 * dt);
    }
    const sy = get3DSurfaceY2D(p.x, p.z);
    p.y = clamp(p.y + p.vy * dt, 240, sy - 160);
  }
  for (const s of state.ships) {
    if (!s.alive || s.isPlayer) continue;
    const spd = 48;
    const [fx, , fz] = dirFromYawPitch(s.yaw3d, 0);
    s.vx = fx * spd; s.vz = fz * spd;
    s.x = clamp(s.x + s.vx * dt, 240, maxX - 240);
    s.z = clamp((s.z || 0) + s.vz * dt, -WORLD_3D_Z_LIMIT + 300, WORLD_3D_Z_LIMIT - 300);
    if (Math.abs(s.z) > WORLD_3D_Z_LIMIT - 360) s.yaw3d = wrapAngle(s.yaw3d + 0.8 * dt);
    s.y = s.isSubmarine && s.isSubmerged ? SEA_SURFACE_Y + (s.depth || 60) : SEA_SURFACE_Y;
  }
  for (const tk of state.tanks) {
    if (!tk.alive || tk.isPlayer) continue;
    const spd = 42;
    const [fx, , fz] = dirFromYawPitch(tk.yaw3d, 0);
    tk.vx = fx * spd; tk.vz = fz * spd;
    tk.x = clamp(tk.x + tk.vx * dt, 180, maxX - 180);
    tk.z = clamp((tk.z || 0) + tk.vz * dt, -WORLD_3D_Z_LIMIT + 300, WORLD_3D_Z_LIMIT - 300);
    tk.y = get3DSurfaceY2D(tk.x, tk.z);
  }
  for (const h of state.helicopters) {
    if (!h.alive || h.isPlayer) continue;
    h.rotorPhase = (h.rotorPhase || 0) + dt * 30;
    h.yaw3d = wrapAngle(h.yaw3d + Math.sin(t * 0.5 + h.id) * 0.5 * dt);
    const [fx, , fz] = dirFromYawPitch(h.yaw3d, 0);
    h.x = clamp(h.x + fx * 90 * dt, 180, maxX - 180);
    h.z = clamp((h.z || 0) + fz * 90 * dt, -WORLD_3D_Z_LIMIT + 300, WORLD_3D_Z_LIMIT - 300);
    h.y = clamp(h.y + Math.sin(t + h.id) * 18 * dt, 220, get3DSurfaceY2D(h.x, h.z) - 180);
  }

  // Update 3D Bullets + 3D Hit Detection
  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const b = state.bullets[i];
    b.life -= dt;
    b.x += (b.vx || 0) * dt;
    b.y += (b.vy || 0) * dt;
    b.z = (b.z || 0) + (b.vz || 0) * dt;
    if (b.life <= 0 || b.y >= get3DSurfaceY2D(b.x, b.z)) {
      state.bullets.splice(i, 1);
      continue;
    }
    const foes = collect3DHostiles(b.team);
    let hit = false;
    for (const f of foes) {
      if (Math.hypot(f.x - b.x, f.y - b.y, (f.z || 0) - b.z) < 52) {
        apply3DHit(f, b.dmg || 22, b.owner, b.x, b.y, '3D GUN');
        hit = true;
        break;
      }
    }
    if (hit) state.bullets.splice(i, 1);
  }

  // Update 3D Explosive Shells + Splash
  for (let i = state.shells.length - 1; i >= 0; i--) {
    const sh = state.shells[i];
    sh.life -= dt;
    sh.vy += GRAVITY_3D_SHELL * dt;
    sh.x += (sh.vx || 0) * dt;
    sh.y += (sh.vy || 0) * dt;
    sh.z = (sh.z || 0) + (sh.vz || 0) * dt;
    const surfY = get3DSurfaceY2D(sh.x, sh.z);
    const foes = collect3DHostiles(sh.team);
    let detonated = sh.y >= surfY || sh.life <= 0;
    if (!detonated) {
      for (const f of foes) {
        if (Math.hypot(f.x - sh.x, f.y - sh.y, (f.z || 0) - sh.z) < 58) {
          detonated = true;
          break;
        }
      }
    }
    if (detonated) {
      const splash = sh.splashR || 95;
      for (const f of foes) {
        const d = Math.hypot(f.x - sh.x, f.y - sh.y, (f.z || 0) - sh.z);
        if (d < splash) apply3DHit(f, (sh.dmg || 75) * (1 - d / (splash * 1.4)), sh.owner, sh.x, sh.y, '3D SHELL');
      }
      spawnExplosion(sh.x, Math.min(sh.y, surfY), Boolean(sh.isArtillery));
      for (let k = Math.max(0, state.particles.length - 12); k < state.particles.length; k++) {
        if (state.particles[k].z === undefined) state.particles[k].z = sh.z;
      }
      state.shells.splice(i, 1);
    }
  }

  // Update 3D Bombs + Laser Homing
  for (let i = state.bombs.length - 1; i >= 0; i--) {
    const bm = state.bombs[i];
    bm.life -= dt;
    bm.vy += GRAVITY_3D_BOMB * dt;
    if (bm.isLaserGuided && bm.laserTarget && bm.laserTarget.alive) {
      bm.vx += clamp((bm.laserTarget.x - bm.x) * 1.8, -140, 140) * dt;
      bm.vz = (bm.vz || 0) + clamp(((bm.laserTarget.z || 0) - (bm.z || 0)) * 1.8, -140, 140) * dt;
    }
    bm.x += (bm.vx || 0) * dt;
    bm.y += (bm.vy || 0) * dt;
    bm.z = (bm.z || 0) + (bm.vz || 0) * dt;
    const surfY = get3DSurfaceY2D(bm.x, bm.z);
    if (bm.y >= surfY || bm.life <= 0) {
      const foes = collect3DHostiles(bm.team);
      const splash = bm.splashR || 155;
      for (const f of foes) {
        const d = Math.hypot(f.x - bm.x, f.y - bm.y, (f.z || 0) - bm.z);
        if (d < splash) apply3DHit(f, bm.dmg || 220, bm.owner, bm.x, bm.y, '3D LGB');
      }
      spawnExplosion(bm.x, surfY, true);
      for (let k = Math.max(0, state.particles.length - 16); k < state.particles.length; k++) {
        if (state.particles[k].z === undefined) state.particles[k].z = bm.z;
      }
      state.bombs.splice(i, 1);
    }
  }

  // Update 3D Torpedoes
  for (let i = state.torpedoes.length - 1; i >= 0; i--) {
    const tp = state.torpedoes[i];
    if (!tp.alive) { state.torpedoes.splice(i, 1); continue; }
    tp.life -= dt;
    tp.x += (tp.vx || 0) * dt;
    tp.z = (tp.z || 0) + (tp.vz || 0) * dt;
    const foes = state.ships.filter((s) => s.alive && s.team !== tp.team);
    let hit = false;
    for (const s of foes) {
      if (Math.hypot(s.x - tp.x, (s.z || 0) - tp.z) < 72) {
        applyShipDamage(s, tp.dmg || 200, tp.owner, tp.x, tp.y, '3D TORPEDO');
        spawnExplosion(tp.x, SEA_SURFACE_Y, true);
        hit = true;
        break;
      }
    }
    if (hit || tp.life <= 0) state.torpedoes.splice(i, 1);
  }

  // Update 3D Guided & Suborbital Missiles
  for (let i = state.missiles.length - 1; i >= 0; i--) {
    const m = state.missiles[i];
    m.life -= dt;
    if (m.type === 'SUBORBITAL_MSL' && m.suborbitalPhase === 'BOOST') {
      m.boostTimer = Math.max(0, (m.boostTimer || 0) - dt);
      m.pitch3d = 1.25;
      if (m.boostTimer <= 0) {
        m.suborbitalPhase = 'TERMINAL';
        m.pitch3d = -0.82;
        state.true3D.aimPitch = -0.82;
      }
    } else if (!m.isPlayerGuided && m.target && m.target.alive) {
      const dx = m.target.x - m.x;
      const dyUp = -(m.target.y - m.y);
      const dz = (m.target.z || 0) - (m.z || 0);
      const horiz = Math.hypot(dx, dz) || 1;
      const goalYaw = Math.atan2(-dz, dx);
      const goalPitch = Math.atan2(dyUp, horiz);
      m.yaw3d = wrapAngle((m.yaw3d || 0) + clamp(wrapAngle(goalYaw - (m.yaw3d || 0)), -4.5 * dt, 4.5 * dt));
      m.pitch3d = clamp((m.pitch3d || 0) + clamp(goalPitch - (m.pitch3d || 0), -4.5 * dt, 4.5 * dt), -1.35, 1.35);
    }
    m.speed = Math.min(m.maxSpeed || 920, (m.speed || 460) + (m.accel || 420) * dt);
    const [fx, fyUp, fz] = dirFromYawPitch(m.yaw3d || 0, m.pitch3d || 0);
    m.vx = fx * m.speed; m.vy = -fyUp * m.speed; m.vz = fz * m.speed;
    m.x += m.vx * dt; m.y += m.vy * dt; m.z = (m.z || 0) + m.vz * dt;
    m.angle = Math.atan2(m.vy, m.vx);

    const surfY = get3DSurfaceY2D(m.x, m.z);
    const foes = collect3DHostiles(m.team);
    let det = m.y >= surfY || m.life <= 0;
    if (!det) {
      for (const f of foes) {
        if (Math.hypot(f.x - m.x, f.y - m.y, (f.z || 0) - m.z) < 62) {
          det = true;
          break;
        }
      }
    }
    if (det) {
      const splash = m.type === 'SUBORBITAL_MSL' ? 220 : 95;
      const dmg = m.type === 'SUBORBITAL_MSL' ? 320 : 120;
      for (const f of foes) {
        const d = Math.hypot(f.x - m.x, f.y - m.y, (f.z || 0) - m.z);
        if (d < splash) apply3DHit(f, dmg, m.shooter, m.x, m.y, `3D ${m.type}`);
      }
      spawnExplosion(m.x, Math.min(m.y, surfY), true);
      if (state.activeGuidedMissile === m) state.activeGuidedMissile = null;
      state.missiles.splice(i, 1);
    }
  }

  // Update 3D Particles
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.life -= dt;
    pt.x += (pt.vx || 0) * dt;
    pt.y += (pt.vy || 0) * dt;
    pt.z = (pt.z || 0) + (pt.vz || 0) * dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }
}

export function updateTrue3DWorld(dt) {
  ensure3DEntities();
  update3DMouseAim(dt);
  if (state.gameState === 'PLAYING') {
    updatePlayer3DMovement(dt);
  }
  updateAIAndProjectiles3D(dt);
  if (state.true3DView === 'REAPER_LASER' || state.drones.some((d) => d.alive && (d.type === 'naval_reaper' || d.type === 'artillery_reaper'))) {
    update3DReaperLaser();
  }
  const { entity } = getActive3DPlayer();
  if (entity) {
    state.cam.x = entity.x;
    state.cam.y = entity.y;
  }
  if (state.cam.shake > 0) state.cam.shake = Math.max(0, state.cam.shake - 28 * dt);
}

// =========================================================================
// TRUE 3D VOLUMETRIC RADAR SCOPE (HEIGHT x LENGTH x WIDTH!) + 3D RWR
// =========================================================================
export function render3DRadarAndRWR(dt) {
  if (state.gameState !== 'PLAYING') return;
  const { radarCanvas, radarCtx, rwrCanvas, rwrCtx } = state;
  if (!radarCanvas || !radarCtx) return;

  const rw = radarCanvas.width;
  const rh = radarCanvas.height;
  radarCtx.fillStyle = '#031107';
  radarCtx.fillRect(0, 0, rw, rh);

  const modeEl = document.getElementById('radar-mode-txt');
  if (modeEl) modeEl.textContent = '3D-LWH';

  const maxRangeM = RADAR_RANGES[state.radarRangeIdx] || 8000;
  const maxRangePx = maxRangeM / PX_TO_M;
  const maxAltPx = 1600;

  // Isometric 3D Volumetric Radar Cube projection:
  // nL (Length -1..1), nW (Width -1..1), nH (Height -1..1) -> screen (sx, sy)
  const cx = rw * 0.50;
  const cy = rh * 0.56;
  const scaleL = rw * 0.30;
  const scaleW = rw * 0.28;
  const scaleH = rh * 0.28;
  const projCube = (nL, nW, nH) => ({
    sx: cx + nW * scaleW - nL * scaleL * 0.42,
    sy: cy - nL * scaleL * 0.32 + nW * scaleW * 0.18 - nH * scaleH
  });

  // Draw glowing green 3D Wireframe Radar Volume Box (Bottom & Top faces + 4 Height pillars)
  const drawEdge = (a, b, col, lw = 1) => {
    const p1 = projCube(a[0], a[1], a[2]);
    const p2 = projCube(b[0], b[1], b[2]);
    radarCtx.strokeStyle = col;
    radarCtx.lineWidth = lw;
    radarCtx.beginPath();
    radarCtx.moveTo(p1.sx, p1.sy);
    radarCtx.lineTo(p2.sx, p2.sy);
    radarCtx.stroke();
  };

  const c00 = [-1, -1], c10 = [1, -1], c11 = [1, 1], c01 = [-1, 1];
  const corners = [c00, c10, c11, c01];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    drawEdge([a[0], a[1], -1], [b[0], b[1], -1], 'rgba(16, 185, 129, 0.34)', 1); // Floor (L x W)
    drawEdge([a[0], a[1], 1], [b[0], b[1], 1], 'rgba(16, 185, 129, 0.20)', 1);   // Ceiling
    drawEdge([a[0], a[1], -1], [a[0], a[1], 1], 'rgba(16, 185, 129, 0.24)', 1);  // Height pillars
  }
  // Center horizontal L/W crosshairs on mid-plane (H = 0)
  drawEdge([-1, 0, 0], [1, 0, 0], 'rgba(52, 211, 153, 0.45)', 1); // LENGTH axis
  drawEdge([0, -1, 0], [0, 1, 0], 'rgba(52, 211, 153, 0.45)', 1); // WIDTH axis
  drawEdge([0, 0, -1], [0, 0, 1], 'rgba(56, 189, 248, 0.45)', 1); // HEIGHT axis

  // Axis Labels: HEIGHT (H), LENGTH (L), WIDTH (W)
  const pLen = projCube(1.12, 0, 0);
  const pWid = projCube(0, 1.14, 0);
  const pHgt = projCube(0, 0, 1.16);
  radarCtx.font = 'bold 9px "JetBrains Mono", monospace';
  radarCtx.textAlign = 'center';
  radarCtx.fillStyle = '#4ade80';
  radarCtx.fillText('LEN', pLen.sx, pLen.sy);
  radarCtx.fillStyle = '#fde047';
  radarCtx.fillText('WID', pWid.sx, pWid.sy);
  radarCtx.fillStyle = '#38bdf8';
  radarCtx.fillText('HGT', pHgt.sx, pHgt.sy);

  // Rotating 3D radar sweep plane
  state.match.radarSweepPhase = (state.match.radarSweepPhase || 0) + dt * 3.0;
  const swA = state.match.radarSweepPhase;
  const pOrig = projCube(0, 0, 0);
  const pSw = projCube(Math.cos(swA), Math.sin(swA), 0);
  radarCtx.strokeStyle = 'rgba(110, 231, 183, 0.72)';
  radarCtx.lineWidth = 1.5;
  radarCtx.beginPath();
  radarCtx.moveTo(pOrig.sx, pOrig.sy);
  radarCtx.lineTo(pSw.sx, pSw.sy);
  radarCtx.stroke();

  // Player center origin marker
  radarCtx.fillStyle = '#ffffff';
  radarCtx.fillRect(pOrig.sx - 2, pOrig.sy - 2, 4, 4);

  const { entity: me } = getActive3DPlayer();
  if (me) {
    const yaw = me.yaw3d || 0;
    const [fx, , fz] = dirFromYawPitch(yaw, 0);
    // Right vector in (X, Z) = (fz, -fx)
    const rx = fz;
    const rz = -fx;

    const plot3DContacts = (list, col) => {
      for (const o of list) {
        if (o === me || !o.alive || o.abandoned) continue;
        const dx = o.x - me.x;
        const dz = (o.z || 0) - (me.z || 0);
        const dH = -(o.y - me.y); // + = above player
        const relL = dx * fx + dz * fz;
        const relW = dx * rx + dz * rz;
        if (Math.hypot(relL, relW) > maxRangePx) continue;
        const nL = clamp(relL / maxRangePx, -1, 1);
        const nW = clamp(relW / maxRangePx, -1, 1);
        const nH = clamp(dH / maxAltPx, -1, 1);

        const pBase = projCube(nL, nW, 0);
        const pBlip = projCube(nL, nW, nH);
        // Vertical HEIGHT stalk connecting floor footprint (L, W) to 3D altitude (H)!
        radarCtx.strokeStyle = nH >= 0 ? 'rgba(74, 222, 128, 0.7)' : 'rgba(56, 189, 248, 0.7)';
        radarCtx.lineWidth = 1;
        radarCtx.beginPath();
        radarCtx.moveTo(pBase.sx, pBase.sy);
        radarCtx.lineTo(pBlip.sx, pBlip.sy);
        radarCtx.stroke();

        radarCtx.fillStyle = o.team === me.team ? '#38bdf8' : col;
        radarCtx.fillRect(pBlip.sx - 2.5, pBlip.sy - 2.5, 5, 5);
        if (me.radarTarget === o) {
          radarCtx.strokeStyle = '#fde047';
          radarCtx.lineWidth = 1.5;
          radarCtx.strokeRect(pBlip.sx - 6, pBlip.sy - 6, 12, 12);
        }
      }
    };

    plot3DContacts(state.planes, '#4ade80');
    plot3DContacts(state.helicopters, '#a3e635');
    plot3DContacts(state.ships, '#fb923c');
    plot3DContacts(state.tanks, '#facc15');
    plot3DContacts(state.groundTargets, '#fb7185');

    const sttStrip = document.getElementById('radar-stt-strip');
    const sttEl = sttStrip ? sttStrip.firstElementChild : null;
    const clutterEl = document.getElementById('radar-clutter-flag');
    if (clutterEl) clutterEl.textContent = 'L×W×H';
    if (sttEl) {
      if (me.radarTarget && me.radarTarget.alive) {
        const tgt = me.radarTarget;
        const dx = tgt.x - me.x;
        const dz = (tgt.z || 0) - (me.z || 0);
        const relLKm = (((dx * fx + dz * fz) * PX_TO_M) / 1000).toFixed(1);
        const relWKm = (((dx * rx + dz * rz) * PX_TO_M) / 1000).toFixed(1);
        const relHM = Math.round(-(tgt.y - me.y) * PX_TO_M);
        sttEl.textContent = `3D L:${relLKm}k W:${relWKm}k H:${relHM >= 0 ? '+' : ''}${relHM}m`;
      } else {
        sttEl.textContent = `3D L×W×H • HDG ${Math.round(((wrapAngle(state.true3D.aimYaw) + Math.PI * 2) % (Math.PI * 2)) * (180 / Math.PI))}° [R]`;
      }
    }
  }

  // RWR Scope (3D Azimuthal Bearing!)
  if (rwrCanvas && rwrCtx) {
    const w = rwrCanvas.width;
    const h = rwrCanvas.height;
    rwrCtx.fillStyle = '#031107';
    rwrCtx.fillRect(0, 0, w, h);
    rwrCtx.strokeStyle = 'rgba(16, 185, 129, 0.32)';
    rwrCtx.beginPath();
    rwrCtx.arc(w / 2, h / 2, 18, 0, Math.PI * 2);
    rwrCtx.arc(w / 2, h / 2, 38, 0, Math.PI * 2);
    rwrCtx.stroke();
    const tag = document.getElementById('rwr-status-tag');
    if (tag) {
      const mslIn = state.missiles.some((m) => me && m.team !== me.team && m.target === me);
      tag.textContent = mslIn ? 'LAUNCH!' : '3D OK';
      tag.className = mslIn ? 'text-rose-400 blink-alert' : 'text-emerald-300';
    }
  }
}
