// War Thunder-Style True 3D Physics, Mouse-Aim Instructor, Independent Turret Traverse,
// Active 3D AI Dogfights/Broadsides/Armor Combat, Penetration Crosshair, Hit/Kill Banners,
// MQ-9 Reaper 3D Laser Targeting, and 3D Volumetric Radar (Height x Length x Width).
import {
  WORLD_W,
  BASE_Y,
  WATER_Y,
  PX_TO_M,
  RADAR_RANGES,
  BASES,
  terrainHeights,
  wrapAngle,
  clamp
} from './constants.js';
import { SEA_SURFACE_Y } from './seaConstants.js';
import {
  GROUND_WORLD_W,
  GROUND_BLUE_BASE,
  GROUND_RED_BASE,
  groundTerrainHeights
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

// War Thunder-style tactical capture zones (A, B, C) for 3D spatial orientation
export const CAPTURE_ZONES_3D = [
  { label: 'A', x: 5600, z: -480, color: '#38bdf8' },
  { label: 'B', x: 7800, z: 0,    color: '#facc15' },
  { label: 'C', x: 10000, z: 480, color: '#fb7185' }
];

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
      // Spread AI formations realistically across 3D Width (-1200 .. +1200)
      const seed = ((e.id || 1) * 2654435761) >>> 0;
      const frac = ((seed % 1000) / 1000) * 2 - 1;
      e.z = Math.round(frac * 1200);
    }
  }
  if (e.vz === undefined) e.vz = 0;
  const baseYaw = e.facing !== undefined
    ? (e.facing < 0 ? Math.PI : 0)
    : (e.angle !== undefined ? (Math.cos(e.angle) < 0 ? Math.PI : 0) : 0);
  if (e.yaw3d === undefined) e.yaw3d = baseYaw;
  if (e.pitch3d === undefined) e.pitch3d = 0;
  if (e.roll3d === undefined) e.roll3d = 0;
  if (e.turretYaw3d === undefined) e.turretYaw3d = e.yaw3d;
  if (e.turretPitch3d === undefined) e.turretPitch3d = e.turretElev || 0;
  if (e.aimYaw3d === undefined) e.aimYaw3d = e.yaw3d;
  if (e.aimPitch3d === undefined) e.aimPitch3d = e.turretElev || 0;
  if (e.muzzleFlashTimer === undefined) e.muzzleFlashTimer = 0;
  if (e.ai3dFireCd === undefined) e.ai3dFireCd = 1.2 + Math.random() * 1.8;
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

// =========================================================================
// WAR THUNDER MOUSE-AIM INSTRUCTOR & SNIPER ZOOM CONTROLS
// =========================================================================
export function apply3DMouseDelta(dx, dy) {
  state.true3D.mouseDeltaX += dx;
  state.true3D.mouseDeltaY += dy;
}

export function toggle3DSniperZoom(announce = false) {
  const t3 = state.true3D;
  t3.sniperZoom = !t3.sniperZoom;
  t3.targetZoom = t3.sniperZoom ? 2.35 : 1.0;
  audio.beep(t3.sniperZoom ? 1020 : 680, 0.04, 0.03, 'sine');
  if (announce && state.gameState === 'PLAYING') {
    pushEventToast(t3.sniperZoom ? '🔍 OPTICS ZOOM 2.4x [SHIFT / WHEEL]' : '🔍 OPTICS ZOOM 1.0x', 'text-sky-300 border-sky-400');
  }
  return t3.sniperZoom;
}

export function adjust3DZoom(delta) {
  const t3 = state.true3D;
  t3.targetZoom = clamp((t3.targetZoom || 1.0) + delta, 1.0, 2.8);
  t3.sniperZoom = t3.targetZoom > 1.35;
}

function update3DMouseAim(dt) {
  const t3 = state.true3D;
  // Smooth War Thunder Sniper Zoom interpolation
  const curZ = t3.zoom || 1.0;
  const tgtZ = t3.targetZoom || 1.0;
  t3.zoom = dt > 0 ? curZ + (tgtZ - curZ) * Math.min(1, dt * 11) : tgtZ;

  // Zoom-scaled sensitivity (slower & ultra-precise when zoomed in Sniper Optics!)
  const sens = 0.0038 / Math.max(1, t3.zoom * 0.85);

  if (Math.abs(t3.mouseDeltaX) > 0.001 || Math.abs(t3.mouseDeltaY) > 0.001) {
    t3.aimYaw = wrapAngle(t3.aimYaw + t3.mouseDeltaX * sens);
    t3.aimPitch = clamp(t3.aimPitch - t3.mouseDeltaY * sens, -1.32, 1.32);
    t3.mouseDeltaX = 0;
    t3.mouseDeltaY = 0;
    return;
  }

  // Gentle screen-edge pan ONLY after mouse has moved & ONLY near extreme outer 14% window rim
  if (state.gameState === 'PLAYING' && dt > 0 && !t3.pointerLocked && t3.lastClientX !== null && t3.lastClientY !== null) {
    const halfW = Math.max(1, state.screenW * 0.5);
    const halfH = Math.max(1, state.screenH * 0.5);
    const nx = clamp((state.mouseState.clientX - halfW) / halfW, -1, 1);
    const ny = clamp((state.mouseState.clientY - halfH) / halfH, -1, 1);
    if (Math.abs(nx) > 0.82) {
      const mag = (Math.abs(nx) - 0.82) / 0.18;
      t3.aimYaw = wrapAngle(t3.aimYaw + Math.sign(nx) * mag * 1.45 * dt);
    }
    if (Math.abs(ny) > 0.84) {
      const mag = (Math.abs(ny) - 0.84) / 0.16;
      t3.aimPitch = clamp(t3.aimPitch - Math.sign(ny) * mag * 1.05 * dt, -1.25, 1.25);
    }
  }
}

// =========================================================================
// 3D BALLISTICS, PENETRATION CROSSHAIR & HIT/KILL BANNERS
// =========================================================================
export function compute3DBombImpact(p) {
  if (!p) return { x: 0, y: BASE_Y, z: 0, tti: 0 };
  let px = p.x, py = p.y, pz = p.z || 0;
  const vx = p.vx || 0, vz = p.vz || 0;
  let vy = p.vy || 0, t = 0;
  const step = 0.08;
  for (let i = 0; i < 120; i++) {
    t += step;
    vy += GRAVITY_3D_BOMB * step;
    px += vx * step; py += vy * step; pz += vz * step;
    const sy = get3DSurfaceY2D(px, pz);
    if (py >= sy) return { x: px, y: sy, z: pz, tti: t };
  }
  return { x: px, y: get3DSurfaceY2D(px, pz), z: pz, tti: t };
}

export function compute3DShellImpact(ox, oy, oz, yaw, pitch, speed = 820, gravity = GRAVITY_3D_SHELL) {
  const [fx, fyUp, fz] = dirFromYawPitch(yaw, pitch);
  let px = ox, py = oy, pz = oz;
  const vx = fx * speed, vz = fz * speed;
  let vy = -fyUp * speed;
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

function collect3DHostiles(team) {
  const out = [];
  for (const p of state.planes) if (p.alive && !p.abandoned && p.team !== team) out.push(p);
  for (const s of state.ships) if (s.alive && s.team !== team) out.push(s);
  for (const t of state.tanks) if (t.alive && t.team !== team) out.push(t);
  for (const h of state.helicopters) if (h.alive && h.team !== team) out.push(h);
  for (const gt of state.groundTargets) if (gt.alive && gt.team !== team) out.push(gt);
  return out;
}

// War Thunder Armor Penetration Indicator (GREEN = Pen, YELLOW = Angled, RED = Heavy Armor!)
function evaluate3DPenetration(me) {
  const t3 = state.true3D;
  t3.penState = 'NONE';
  t3.penDistM = 0;
  if (!me || !me.alive) return;
  const yaw = me.turretYaw3d !== undefined ? me.turretYaw3d : t3.aimYaw;
  const pitch = me.turretPitch3d !== undefined ? me.turretPitch3d : t3.aimPitch;
  const [fx, fyUp, fz] = dirFromYawPitch(yaw, pitch);
  const foes = collect3DHostiles(me.team || 'blue');
  let best = null, bestDist = 4200;
  for (const f of foes) {
    const dx = f.x - me.x;
    const dyUp = -(f.y - me.y);
    const dz = (f.z || 0) - (me.z || 0);
    const d = Math.hypot(dx, dyUp, dz) || 1;
    if (d > bestDist) continue;
    const dot = (dx * fx + dyUp * fyUp + dz * fz) / d;
    if (dot > 0.985) {
      bestDist = d;
      best = f;
    }
  }
  if (!best) return;
  const distM = bestDist * PX_TO_M;
  t3.penDistM = Math.round(distM);
  const [efx, , efz] = dirFromYawPitch(best.yaw3d || 0, 0);
  const impactDot = Math.abs((fx * efx + fz * efz)); // 1 = head-on glacis, 0 = broadside flank!
  if (best.entityType === 'plane' || best.entityType === 'helicopter' || impactDot < 0.55 || distM < 900) {
    t3.penState = 'GREEN';
  } else if (impactDot < 0.85 || distM < 2200) {
    t3.penState = 'YELLOW';
  } else {
    t3.penState = 'RED';
  }
}

function trigger3DHitFeedback(victim, wasAliveBefore, attacker, weaponLabel) {
  const { entity: me } = getActive3DPlayer();
  if (!attacker || (attacker !== me && !attacker.isPlayer)) return;
  const killed = wasAliveBefore && !victim.alive;
  state.true3D.hitMarkerTimer = killed ? 0.65 : 0.32;
  state.true3D.hitMarkerCrit = killed || (victim.hp < victim.hpMax * 0.45);
  if (killed) {
    audio.beep(1320, 0.11, 0.06, 'triangle');
    const title = victim.entityType === 'ship'
      ? 'NAVAL TARGET SUNK'
      : (victim.entityType === 'plane' || victim.entityType === 'helicopter' ? 'AIRCRAFT DESTROYED' : 'TARGET DESTROYED');
    state.true3D.killBannerText = title;
    state.true3D.killBannerSub = `${victim.callsign || 'HOSTILE'} [${weaponLabel}]  •  +250 SL  +80 RP`;
    state.true3D.killBannerTimer = 2.6;
  } else {
    audio.beep(980, 0.035, 0.03, 'square');
  }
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
    const dx = f.x - me.x, dyUp = -(f.y - me.y), dz = (f.z || 0) - (me.z || 0);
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

  const pitchDown = clamp(state.true3D.aimPitch - 0.52, -1.38, -0.18);
  const [fx, fyUp, fz] = dirFromYawPitch(state.true3D.aimYaw, pitchDown);
  let lx = originX, ly = originY, lz = originZ;
  const maxX = get3DWorldMaxX();
  for (let step = 1; step <= 110; step++) {
    lx = clamp(originX + fx * step * 48, 0, maxX);
    ly = originY - fyUp * step * 48;
    lz = clamp(originZ + fz * step * 48, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    const sy = get3DSurfaceY2D(lx, lz);
    if (ly >= sy) { ly = sy; break; }
  }

  const foes = collect3DHostiles(entity ? entity.team : 'blue');
  let best = null, bestD = 220;
  for (const f of foes) {
    const d = Math.hypot(f.x - lx, f.y - ly, (f.z || 0) - lz);
    if (d < bestD) { bestD = d; best = f; }
  }
  if (best) { lx = best.x; ly = best.y; lz = best.z || 0; }
  state.true3D.laserTarget = best;
  state.true3D.laserWorldPos = { x: lx, y: ly, z: lz };
  return { originX, originY, originZ, lx, ly, lz, target: best };
}

export function fire3DPrimaryWeapon(owner = null, kind = null) {
  const act = owner ? { entity: owner, kind: kind || owner.entityType } : getActive3DPlayer();
  const me = act.entity;
  if (!me || !me.alive) return false;

  if (state.true3DView === 'REAPER_LASER') {
    if (me.gunCooldown > 0) return false;
    me.gunCooldown = 0.65;
    const lp = state.true3D.laserWorldPos;
    state.shells.push({
      team: me.team || 'blue', owner: me,
      x: lp.x - 160, y: lp.y - 720, z: lp.z,
      vx: 220, vy: 640, vz: 0,
      dmg: 145, splashR: 135, isArtillery: true, isHyper: Boolean(me.isOverpowered), life: 4.5, is3D: true
    });
    audio.playCannon();
    pushEventToast('☄️ 3D REAPER LASER ARTILLERY INBOUND!', 'text-emerald-300 border-emerald-400');
    return true;
  }

  if (me.gunCooldown > 0) return false;
  // Fire along the ACTUAL boresight/turret vector (just like War Thunder!)
  const yaw = (act.kind === 'plane') ? (me.yaw3d ?? state.true3D.aimYaw) : (me.turretYaw3d ?? state.true3D.aimYaw);
  const pitch = (act.kind === 'plane') ? (me.pitch3d ?? state.true3D.aimPitch) : (me.turretPitch3d ?? state.true3D.aimPitch);
  const [fx, fyUp, fz] = dirFromYawPitch(yaw, pitch);

  if (act.kind === 'tank' || act.kind === 'ship') {
    const spd = me.isOverpowered ? 1150 : ((me.def && me.def.shellSpeed) || 840);
    me.gunCooldown = me.isOverpowered ? 0.2 : ((me.def && me.def.gunCooldown) || 0.72);
    me.muzzleFlashTimer = 0.14;
    if (!me.isOverpowered && me.gunAmmo > 0) me.gunAmmo--;
    const salvo = act.kind === 'ship' ? 2 : 1; // Warship fires twin turret broadsides!
    for (let k = 0; k < salvo; k++) {
      const spread = (k - (salvo - 1) * 0.5) * 0.014;
      const [sfx, sfy, sfz] = dirFromYawPitch(yaw + spread, pitch);
      state.shells.push({
        team: me.team || 'blue', owner: me,
        x: me.x + sfx * 38, y: me.y - 24 - sfy * 38, z: (me.z || 0) + sfz * 38,
        vx: (me.vx || 0) * 0.25 + sfx * spd, vy: -sfy * spd, vz: (me.vz || 0) * 0.25 + sfz * spd,
        dmg: me.isOverpowered ? 160 : ((me.def && me.def.gunDmg) || 72),
        splashR: (me.def && me.def.isArtillery) ? 135 : 78,
        isArtillery: Boolean(me.def && me.def.isArtillery),
        isHyper: Boolean(me.isOverpowered), life: 6.5, is3D: true
      });
    }
    state.cam.shake = Math.max(state.cam.shake, 3.2);
    audio.playCannon();
    return true;
  }

  // Aircraft / Helicopter twin wing/nose 3D cannon burst
  if (!me.isOverpowered && me.gunAmmo <= 0) return false;
  me.gunCooldown = me.isOverpowered ? 0.04 : 0.08;
  me.muzzleFlashTimer = 0.08;
  if (!me.isOverpowered && me.gunAmmo > 0) me.gunAmmo--;
  const spd = me.isOverpowered ? 1640 : 1180;
  // Twin symmetrical wing-root cannons (War Thunder tracer convergence!)
  const rx = fz, rz = -fx;
  for (const side of [-10, 10]) {
    state.bullets.push({
      team: me.team || 'blue', owner: me,
      x: me.x + fx * 30 + rx * side,
      y: me.y - fyUp * 30,
      z: (me.z || 0) + fz * 30 + rz * side,
      vx: (me.vx || 0) * 0.4 + fx * spd,
      vy: (me.vy || 0) * 0.4 - fyUp * spd,
      vz: (me.vz || 0) * 0.4 + fz * spd,
      dmg: me.isOverpowered ? 45 : 18,
      isHyper: Boolean(me.isOverpowered), life: 2.1, is3D: true
    });
  }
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
    x: me.x + fx * 30, y: me.y - 12 - fyUp * 30, z: (me.z || 0) + fz * 30,
    vx: fx * 440, vy: -fyUp * 440, vz: fz * 440,
    yaw3d: yaw, pitch3d: pitch,
    angle: Math.atan2(-fyUp, fx),
    speed: 450, maxSpeed: isSub ? 1140 : 960, accel: 480,
    life: isSub ? 18 : 11,
    isHyper: Boolean(me.isOverpowered),
    isPlayerGuided: isSub || isTV,
    suborbitalPhase: isSub ? 'BOOST' : null,
    boostTimer: isSub ? 3.0 : 0,
    speedMode: 'CRUISE', is3D: true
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
    team: me.team || 'blue', owner: me,
    x: me.x, y: me.y + 12, z: me.z || 0,
    vx: me.vx || 0, vy: (me.vy || 0) + 35, vz: me.vz || 0,
    dmg: 250, splashR: 165, isLaserGuided: true,
    laserTarget: state.true3D.laserTarget || me.radarTarget || null,
    life: 12, is3D: true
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
  const spd = 290;
  state.torpedoes.push({
    id: state.nextEntityId++, alive: true,
    team: me.team || 'blue', owner: me,
    x: me.x + fx * 36, y: Math.max(SEA_SURFACE_Y + 8, me.y), z: (me.z || 0) + fz * 36,
    vx: fx * spd, vy: 0, vz: fz * spd, dmg: 240, life: 14, is3D: true
  });
  audio.beep(260, 0.1, 0.05, 'sine');
  pushEventToast('🐟 3D TORPEDO AWAY!', 'text-cyan-300 border-cyan-400');
  return true;
}

export function deploy3DFlares(owner = null) {
  const act = owner ? { entity: owner } : getActive3DPlayer();
  const me = act.entity;
  if (!me || !me.alive) return false;
  if (me.cmAmmo !== undefined && me.cmAmmo <= 0 && !me.isOverpowered) return false;
  if (me.cmAmmo > 0 && !me.isOverpowered) me.cmAmmo--;
  for (let k = 0; k < 4; k++) {
    state.countermeasures.push({
      type: 'flare', team: me.team, owner: me,
      x: me.x + (Math.random() - 0.5) * 18,
      y: me.y + 8,
      z: (me.z || 0) + (Math.random() - 0.5) * 18,
      vx: (me.vx || 0) * 0.3 + (Math.random() - 0.5) * 90,
      vy: 45 + Math.random() * 45,
      vz: (me.vz || 0) * 0.3 + (Math.random() - 0.5) * 90,
      life: 3.2, maxLife: 3.2, alive: true
    });
  }
  for (const m of state.missiles) {
    if (m.team !== me.team && m.target === me && Math.random() < 0.72) m.target = null;
  }
  audio.playFlarePop();
  pushEventToast('✨ FLARES / SMOKE DEPLOYED!', 'text-amber-300 border-amber-400');
  return true;
}

// =========================================================================
// MAIN TRUE 3D MOVEMENT, WAR THUNDER INSTRUCTOR, AI COMBAT & COLLISIONS
// =========================================================================
function apply3DHit(victim, dmg, attacker, hx, hy, label) {
  if (!victim || !victim.alive || victim.spawnGrace > 0) return;
  const wasAlive = victim.alive;
  const hpBefore = victim.hp;
  if (victim.entityType === 'ship') applyShipDamage(victim, dmg, attacker, hx, hy, label);
  else if (victim.entityType === 'tank') applyTankDamage(victim, dmg, attacker, hx, hy, label);
  else if (victim.entityType === 'helicopter') applyHeliDamage(victim, dmg, attacker, hx, hy, label);
  else if (victim.entityType === 'groundTarget') applyGroundTargetDamage(victim, dmg, attacker, hx, hy, label);
  else applyDamage(victim, dmg, attacker, hx, hy, label);
  if (victim.hp < hpBefore || !victim.alive) {
    trigger3DHitFeedback(victim, wasAlive, attacker, label);
  }
}

function updatePlayer3DMovement(dt) {
  const { entity, kind } = getActive3DPlayer();
  if (!entity || !entity.alive) return;

  if (entity.muzzleFlashTimer > 0) entity.muzzleFlashTimer = Math.max(0, entity.muzzleFlashTimer - dt);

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

    if (up) p.throttle = clamp((p.throttle || 82) + 55 * dt, 20, 110);
    if (down) p.throttle = clamp((p.throttle || 82) - 55 * dt, 20, 110);
    if (left) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw - 1.75 * dt);
    if (right) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw + 1.75 * dt);

    // War Thunder Mouse-Aim Instructor: banks wings gracefully into turn & pulls G-load onto White Aim Circle!
    const dyaw = wrapAngle(state.true3D.aimYaw - p.yaw3d);
    const dpitch = state.true3D.aimPitch - p.pitch3d;
    const yawStep = clamp(dyaw * 3.4, -2.5, 2.5) * dt;
    const pitchStep = clamp(dpitch * 3.2, -2.2, 2.2) * dt;
    p.yaw3d = wrapAngle(p.yaw3d + yawStep);
    p.pitch3d = clamp(p.pitch3d + pitchStep, -1.25, 1.25);
    const desiredRoll = clamp(-dyaw * 2.1, -1.08, 1.08);
    p.roll3d = (p.roll3d || 0) + (desiredRoll - (p.roll3d || 0)) * Math.min(1, dt * 6.5);
    p.gLoad = clamp(1.0 + Math.hypot(yawStep, pitchStep) / Math.max(0.008, dt) * 2.6, -2.5, 9.5);

    const maxSpd = p.isOverpowered ? 680 : ((p.def && p.def.maxSpeed) || 420);
    const goalSpd = Math.max(155, maxSpd * ((p.throttle || 82) / 100));
    p.speed = (p.speed || 270) + (goalSpd - (p.speed || 270)) * Math.min(1, 2.6 * dt);
    const [fx, fyUp, fz] = dirFromYawPitch(p.yaw3d, p.pitch3d);
    p.vx = fx * p.speed; p.vy = -fyUp * p.speed; p.vz = fz * p.speed;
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
    h.rotorPhase = (h.rotorPhase || 0) + dt * 34;
    if (left) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw - 1.8 * dt);
    if (right) state.true3D.aimYaw = wrapAngle(state.true3D.aimYaw + 1.8 * dt);
    h.yaw3d = wrapAngle(h.yaw3d + clamp(wrapAngle(state.true3D.aimYaw - h.yaw3d), -2.6 * dt, 2.6 * dt));
    h.turretYaw3d = state.true3D.aimYaw;
    h.turretPitch3d = state.true3D.aimPitch;
    const [fx, fyUp, fz] = dirFromYawPitch(h.yaw3d, state.true3D.aimPitch);
    const spd = ((h.def && h.def.maxSpeed) || 260) * (h.isOverpowered ? 1.35 : 1);
    const fwd = up ? 1 : (down ? -0.65 : 0);
    h.vx += (fx * spd * fwd - (h.vx || 0)) * Math.min(1, 3.8 * dt);
    h.vz += (fz * spd * fwd - (h.vz || 0)) * Math.min(1, 3.8 * dt);
    const climb = up ? (-fyUp * spd * 0.9) : (down ? 90 : 0);
    h.vy += (climb - (h.vy || 0)) * Math.min(1, 4.0 * dt);
    h.x = clamp(h.x + h.vx * dt, 100, maxX - 100);
    h.z = clamp((h.z || 0) + h.vz * dt, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    h.y = clamp(h.y + h.vy * dt, 180, get3DSurfaceY2D(h.x, h.z) - 24);
    h.facing = Math.cos(h.yaw3d) >= 0 ? 1 : -1;
    h.tilt = clamp(fwd * 0.22, -0.26, 0.26);
    if (fireHeld) fire3DPrimaryWeapon(h, 'heli');
  } else if (kind === 'ship' || kind === 'sub') {
    const s = entity;
    if (s.gunCooldown > 0) s.gunCooldown = Math.max(0, s.gunCooldown - dt);
    if (s.mslCooldown > 0) s.mslCooldown = Math.max(0, s.mslCooldown - dt);
    if (left) s.yaw3d = wrapAngle(s.yaw3d - 0.85 * dt);
    if (right) s.yaw3d = wrapAngle(s.yaw3d + 0.85 * dt);
    const maxSpd = ((s.def && s.def.maxSpeed) || 125) * (s.isOverpowered ? 1.4 : 1);
    const thrust = up ? maxSpd : (down ? -maxSpd * 0.55 : 0);
    const [hx, , hz] = dirFromYawPitch(s.yaw3d, 0);
    s.vx += (hx * thrust - (s.vx || 0)) * Math.min(1, 2.2 * dt);
    s.vz += (hz * thrust - (s.vz || 0)) * Math.min(1, 2.2 * dt);
    s.x = clamp(s.x + s.vx * dt, 140, maxX - 140);
    s.z = clamp((s.z || 0) + s.vz * dt, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    if (s.isSubmarine) {
      if (state.keys['KeyQ']) s.depth = clamp((s.depth || 0) - 65 * dt, 0, 260);
      if (state.keys['KeyE']) s.depth = clamp((s.depth || 0) + 65 * dt, 0, 260);
      s.isSubmerged = (s.depth || 0) > 12;
      s.y = SEA_SURFACE_Y + (s.depth || 0);
    } else {
      s.y = SEA_SURFACE_Y;
    }
    // Realistic War Thunder Naval Turret Traverse toward White Aim Circle!
    const dTurY = wrapAngle(state.true3D.aimYaw - (s.turretYaw3d ?? s.yaw3d));
    const goalP = clamp(state.true3D.aimPitch, 0.02, 1.24);
    const dTurP = goalP - (s.turretPitch3d ?? 0.25);
    s.turretYaw3d = wrapAngle((s.turretYaw3d ?? s.yaw3d) + clamp(dTurY, -1.6 * dt, 1.6 * dt));
    s.turretPitch3d = clamp((s.turretPitch3d ?? 0.25) + clamp(dTurP, -1.2 * dt, 1.2 * dt), 0.02, 1.24);
    s.turretElev = s.turretPitch3d;
    s.facing = Math.cos(s.yaw3d) >= 0 ? 1 : -1;
    s.aimYaw3d = state.true3D.aimYaw;
    s.aimPitch3d = goalP;
    evaluate3DPenetration(s);
    if (fireHeld) fire3DPrimaryWeapon(s, 'ship');
  } else if (kind === 'tank') {
    const t = entity;
    if (t.gunCooldown > 0) t.gunCooldown = Math.max(0, t.gunCooldown - dt);
    if (t.mslCooldown > 0) t.mslCooldown = Math.max(0, t.mslCooldown - dt);
    if (left) t.yaw3d = wrapAngle(t.yaw3d - 1.35 * dt);
    if (right) t.yaw3d = wrapAngle(t.yaw3d + 1.35 * dt);
    const maxSpd = ((t.def && t.def.maxSpeed) || 145) * (t.isOverpowered ? 1.45 : 1);
    const drive = up ? maxSpd : (down ? -maxSpd * 0.65 : 0);
    const [hx, , hz] = dirFromYawPitch(t.yaw3d, 0);
    t.vx += (hx * drive - (t.vx || 0)) * Math.min(1, 3.8 * dt);
    t.vz += (hz * drive - (t.vz || 0)) * Math.min(1, 3.8 * dt);
    t.x = clamp(t.x + t.vx * dt, 100, maxX - 100);
    t.z = clamp((t.z || 0) + t.vz * dt, -WORLD_3D_Z_LIMIT, WORLD_3D_Z_LIMIT);
    t.y = get3DSurfaceY2D(t.x, t.z);
    const aheadY = get3DSurfaceY2D(t.x + hx * 20, t.z + hz * 20);
    t.slope = clamp(Math.atan2(aheadY - t.y, 20), -0.45, 0.45);
    // Realistic War Thunder Hydraulic Tank Turret Traverse toward White Aim Circle!
    const dTurY = wrapAngle(state.true3D.aimYaw - (t.turretYaw3d ?? t.yaw3d));
    const goalP = clamp(state.true3D.aimPitch, -0.52, 1.24);
    const dTurP = goalP - (t.turretPitch3d ?? 0.12);
    t.turretYaw3d = wrapAngle((t.turretYaw3d ?? t.yaw3d) + clamp(dTurY, -2.4 * dt, 2.4 * dt));
    t.turretPitch3d = clamp((t.turretPitch3d ?? 0.12) + clamp(dTurP, -1.8 * dt, 1.8 * dt), -0.52, 1.24);
    t.turretElev = t.turretPitch3d;
    t.facing = Math.cos(t.yaw3d) >= 0 ? 1 : -1;
    t.aimYaw3d = state.true3D.aimYaw;
    t.aimPitch3d = goalP;
    evaluate3DPenetration(t);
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

  // Active War Thunder 3D AI Dogfighting Planes!
  for (const p of state.planes) {
    if (!p.alive || p.isPlayer) continue;
    if (p.muzzleFlashTimer > 0) p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - dt);
    const foes = collect3DHostiles(p.team);
    let tgt = null, bestD = Infinity;
    for (const f of foes) {
      const d = Math.hypot(f.x - p.x, f.y - p.y, (f.z || 0) - (p.z || 0));
      if (d < bestD) { bestD = d; tgt = f; }
    }
    if (tgt) {
      const dx = tgt.x - p.x, dyUp = -(tgt.y - p.y), dz = (tgt.z || 0) - (p.z || 0);
      const goalYaw = Math.atan2(-dz, dx);
      const goalPitch = clamp(Math.atan2(dyUp, Math.hypot(dx, dz) || 1), -0.65, 0.65);
      const dy = wrapAngle(goalYaw - p.yaw3d);
      p.yaw3d = wrapAngle(p.yaw3d + clamp(dy, -1.45 * dt, 1.45 * dt));
      p.pitch3d = clamp(p.pitch3d + clamp(goalPitch - p.pitch3d, -1.2 * dt, 1.2 * dt), -0.7, 0.7);
      p.roll3d = clamp(-dy * 1.8, -0.95, 0.95);
      // Fire 3D tracer burst when lined up in dogfight!
      p.ai3dFireCd = (p.ai3dFireCd || 0) - dt;
      if (bestD < 1550 && Math.abs(dy) < 0.22 && p.ai3dFireCd <= 0) {
        p.ai3dFireCd = 0.42 + Math.random() * 0.35;
        p.muzzleFlashTimer = 0.08;
        const [fx, fyUp, fz] = dirFromYawPitch(p.yaw3d, p.pitch3d);
        state.bullets.push({
          team: p.team, owner: p,
          x: p.x + fx * 30, y: p.y - fyUp * 30, z: (p.z || 0) + fz * 30,
          vx: fx * 1020, vy: -fyUp * 1020, vz: fz * 1020,
          dmg: 9, life: 1.8, is3D: true
        });
      }
    }
    const spd = Math.max(210, p.speed || 270);
    const [fx, fyUp, fz] = dirFromYawPitch(p.yaw3d, p.pitch3d);
    p.vx = fx * spd; p.vy = -fyUp * spd; p.vz = fz * spd;
    p.x = clamp(p.x + p.vx * dt, 180, maxX - 180);
    p.z = clamp((p.z || 0) + p.vz * dt, -WORLD_3D_Z_LIMIT + 180, WORLD_3D_Z_LIMIT - 180);
    if (Math.abs(p.z) > WORLD_3D_Z_LIMIT - 260 || p.x < 260 || p.x > maxX - 260) p.yaw3d = wrapAngle(p.yaw3d + 1.5 * dt);
    p.y = clamp(p.y + p.vy * dt, 220, get3DSurfaceY2D(p.x, p.z) - 140);
    // Damaged aircraft emit dark War Thunder smoke trail!
    if (p.hp < p.hpMax * 0.65 && Math.random() < 0.35) {
      state.particles.push({ x: p.x, y: p.y, z: p.z || 0, vx: -p.vx * 0.1, vy: -12, vz: -p.vz * 0.1, size: 9, color: p.hp < p.hpMax * 0.35 ? '#fb923c' : '#475569', life: 0.75, maxLife: 0.75 });
    }
  }

  // Active War Thunder 3D AI Warships firing arching broadsides!
  for (const s of state.ships) {
    if (!s.alive || s.isPlayer) continue;
    const foes = state.ships.filter((o) => o.alive && o.team !== s.team);
    let tgt = foes[0] || null;
    if (foes.length > 1) {
      foes.sort((a, b) => Math.hypot(a.x - s.x, (a.z || 0) - (s.z || 0)) - Math.hypot(b.x - s.x, (b.z || 0) - (s.z || 0)));
      tgt = foes[0];
    }
    const spd = 48;
    const [fx, , fz] = dirFromYawPitch(s.yaw3d, 0);
    s.vx = fx * spd; s.vz = fz * spd;
    s.x = clamp(s.x + s.vx * dt, 240, maxX - 240);
    s.z = clamp((s.z || 0) + s.vz * dt, -WORLD_3D_Z_LIMIT + 260, WORLD_3D_Z_LIMIT - 260);
    if (Math.abs(s.z) > WORLD_3D_Z_LIMIT - 320 || s.x < 320 || s.x > maxX - 320) s.yaw3d = wrapAngle(s.yaw3d + 0.9 * dt);
    s.y = s.isSubmarine && s.isSubmerged ? SEA_SURFACE_Y + (s.depth || 60) : SEA_SURFACE_Y;
    if (tgt && !s.isSubmerged) {
      const dx = tgt.x - s.x, dz = (tgt.z || 0) - (s.z || 0);
      const dist = Math.hypot(dx, dz);
      s.turretYaw3d = Math.atan2(-dz, dx);
      s.ai3dFireCd = (s.ai3dFireCd || 0) - dt;
      if (dist < 2800 && s.ai3dFireCd <= 0) {
        s.ai3dFireCd = 2.6 + Math.random() * 1.6;
        const elev = clamp(Math.asin(clamp((dist * GRAVITY_3D_SHELL) / (780 * 780), 0.08, 0.95)) * 0.5, 0.1, 0.65);
        const [sfx, sfy, sfz] = dirFromYawPitch(s.turretYaw3d + (Math.random() - 0.5) * 0.08, elev);
        state.shells.push({
          team: s.team, owner: s, x: s.x, y: s.y - 26, z: s.z || 0,
          vx: sfx * 780, vy: -sfy * 780, vz: sfz * 780, dmg: 38, splashR: 70, life: 6.2, is3D: true
        });
      }
    }
  }

  // Active War Thunder 3D AI Tanks patrolling ridges & trading cannon fire!
  for (const tk of state.tanks) {
    if (!tk.alive || tk.isPlayer) continue;
    const foes = state.tanks.filter((o) => o.alive && o.team !== tk.team);
    foes.sort((a, b) => Math.hypot(a.x - tk.x, (a.z || 0) - (tk.z || 0)) - Math.hypot(b.x - tk.x, (b.z || 0) - (tk.z || 0)));
    const tgt = foes[0] || null;
    const spd = 45;
    const [fx, , fz] = dirFromYawPitch(tk.yaw3d, 0);
    tk.vx = fx * spd; tk.vz = fz * spd;
    tk.x = clamp(tk.x + tk.vx * dt, 180, maxX - 180);
    tk.z = clamp((tk.z || 0) + tk.vz * dt, -WORLD_3D_Z_LIMIT + 260, WORLD_3D_Z_LIMIT - 260);
    tk.y = get3DSurfaceY2D(tk.x, tk.z);
    if (tgt) {
      const dx = tgt.x - tk.x, dz = (tgt.z || 0) - (tk.z || 0);
      const dist = Math.hypot(dx, dz);
      tk.turretYaw3d = Math.atan2(-dz, dx);
      tk.aimYaw3d = tk.turretYaw3d;
      tk.ai3dFireCd = (tk.ai3dFireCd || 0) - dt;
      if (dist < 2200 && tk.ai3dFireCd <= 0) {
        tk.ai3dFireCd = 2.4 + Math.random() * 1.5;
        const elev = clamp(Math.asin(clamp((dist * GRAVITY_3D_SHELL) / (760 * 760), 0.05, 0.9)) * 0.5, 0.06, 0.55);
        const [sfx, sfy, sfz] = dirFromYawPitch(tk.turretYaw3d + (Math.random() - 0.5) * 0.07, elev);
        state.shells.push({
          team: tk.team, owner: tk, x: tk.x, y: tk.y - 24, z: tk.z || 0,
          vx: sfx * 760, vy: -sfy * 760, vz: sfz * 760, dmg: 35, splashR: 65, life: 5.5, is3D: true
        });
      }
    }
  }

  for (const h of state.helicopters) {
    if (!h.alive || h.isPlayer) continue;
    h.rotorPhase = (h.rotorPhase || 0) + dt * 30;
    h.yaw3d = wrapAngle(h.yaw3d + Math.sin((state.match.timeSec || 0) * 0.5 + h.id) * 0.5 * dt);
    const [fx, , fz] = dirFromYawPitch(h.yaw3d, 0);
    h.x = clamp(h.x + fx * 90 * dt, 180, maxX - 180);
    h.z = clamp((h.z || 0) + fz * 90 * dt, -WORLD_3D_Z_LIMIT + 260, WORLD_3D_Z_LIMIT - 260);
    h.y = clamp(h.y + Math.sin((state.match.timeSec || 0) + h.id) * 18 * dt, 220, get3DSurfaceY2D(h.x, h.z) - 180);
  }

  // Update 3D Countermeasures
  for (let i = state.countermeasures.length - 1; i >= 0; i--) {
    const cm = state.countermeasures[i];
    cm.life -= dt;
    cm.x += (cm.vx || 0) * dt;
    cm.y += (cm.vy || 0) * dt;
    cm.z = (cm.z || 0) + (cm.vz || 0) * dt;
    if (cm.life <= 0) state.countermeasures.splice(i, 1);
  }

  // Update 3D Bullets + Hit Detection
  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const b = state.bullets[i];
    b.life -= dt;
    b.x += (b.vx || 0) * dt; b.y += (b.vy || 0) * dt; b.z = (b.z || 0) + (b.vz || 0) * dt;
    if (b.life <= 0 || b.y >= get3DSurfaceY2D(b.x, b.z)) { state.bullets.splice(i, 1); continue; }
    const foes = collect3DHostiles(b.team);
    let hit = false;
    for (const f of foes) {
      if (Math.hypot(f.x - b.x, f.y - b.y, (f.z || 0) - b.z) < 58) {
        apply3DHit(f, b.dmg || 22, b.owner, b.x, b.y, '3D CANNON');
        hit = true;
        break;
      }
    }
    if (hit) state.bullets.splice(i, 1);
  }

  // Update 3D Shells + Splash
  for (let i = state.shells.length - 1; i >= 0; i--) {
    const sh = state.shells[i];
    sh.life -= dt;
    sh.vy += GRAVITY_3D_SHELL * dt;
    sh.x += (sh.vx || 0) * dt; sh.y += (sh.vy || 0) * dt; sh.z = (sh.z || 0) + (sh.vz || 0) * dt;
    const surfY = get3DSurfaceY2D(sh.x, sh.z);
    const foes = collect3DHostiles(sh.team);
    let detonated = sh.y >= surfY || sh.life <= 0;
    if (!detonated) {
      for (const f of foes) {
        if (Math.hypot(f.x - sh.x, f.y - sh.y, (f.z || 0) - sh.z) < 62) { detonated = true; break; }
      }
    }
    if (detonated) {
      const splash = sh.splashR || 95;
      for (const f of foes) {
        const d = Math.hypot(f.x - sh.x, f.y - sh.y, (f.z || 0) - sh.z);
        if (d < splash) apply3DHit(f, (sh.dmg || 75) * (1 - d / (splash * 1.4)), sh.owner, sh.x, sh.y, '3D SHELL');
      }
      spawnExplosion(sh.x, Math.min(sh.y, surfY), Boolean(sh.isArtillery));
      for (let k = Math.max(0, state.particles.length - 14); k < state.particles.length; k++) {
        if (state.particles[k].z === undefined) state.particles[k].z = sh.z;
      }
      state.shells.splice(i, 1);
    }
  }

  // Update 3D Bombs
  for (let i = state.bombs.length - 1; i >= 0; i--) {
    const bm = state.bombs[i];
    bm.life -= dt;
    bm.vy += GRAVITY_3D_BOMB * dt;
    if (bm.isLaserGuided && bm.laserTarget && bm.laserTarget.alive) {
      bm.vx += clamp((bm.laserTarget.x - bm.x) * 1.8, -140, 140) * dt;
      bm.vz = (bm.vz || 0) + clamp(((bm.laserTarget.z || 0) - (bm.z || 0)) * 1.8, -140, 140) * dt;
    }
    bm.x += (bm.vx || 0) * dt; bm.y += (bm.vy || 0) * dt; bm.z = (bm.z || 0) + (bm.vz || 0) * dt;
    const surfY = get3DSurfaceY2D(bm.x, bm.z);
    if (bm.y >= surfY || bm.life <= 0) {
      const foes = collect3DHostiles(bm.team);
      const splash = bm.splashR || 165;
      for (const f of foes) {
        const d = Math.hypot(f.x - bm.x, f.y - bm.y, (f.z || 0) - bm.z);
        if (d < splash) apply3DHit(f, bm.dmg || 250, bm.owner, bm.x, bm.y, '3D LGB');
      }
      spawnExplosion(bm.x, surfY, true);
      for (let k = Math.max(0, state.particles.length - 18); k < state.particles.length; k++) {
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
    tp.x += (tp.vx || 0) * dt; tp.z = (tp.z || 0) + (tp.vz || 0) * dt;
    const foes = state.ships.filter((s) => s.alive && s.team !== tp.team);
    let hit = false;
    for (const s of foes) {
      if (Math.hypot(s.x - tp.x, (s.z || 0) - tp.z) < 75) {
        apply3DHit(s, tp.dmg || 240, tp.owner, tp.x, tp.y, '3D TORPEDO');
        spawnExplosion(tp.x, SEA_SURFACE_Y, true);
        hit = true;
        break;
      }
    }
    if (hit || tp.life <= 0) state.torpedoes.splice(i, 1);
  }

  // Update 3D Missiles (with smoke trail!)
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
      const dx = m.target.x - m.x, dyUp = -(m.target.y - m.y), dz = (m.target.z || 0) - (m.z || 0);
      const goalYaw = Math.atan2(-dz, dx);
      const goalPitch = Math.atan2(dyUp, Math.hypot(dx, dz) || 1);
      m.yaw3d = wrapAngle((m.yaw3d || 0) + clamp(wrapAngle(goalYaw - (m.yaw3d || 0)), -4.6 * dt, 4.6 * dt));
      m.pitch3d = clamp((m.pitch3d || 0) + clamp(goalPitch - (m.pitch3d || 0), -4.6 * dt, 4.6 * dt), -1.35, 1.35);
    }
    m.speed = Math.min(m.maxSpeed || 960, (m.speed || 460) + (m.accel || 440) * dt);
    const [fx, fyUp, fz] = dirFromYawPitch(m.yaw3d || 0, m.pitch3d || 0);
    m.vx = fx * m.speed; m.vy = -fyUp * m.speed; m.vz = fz * m.speed;
    m.x += m.vx * dt; m.y += m.vy * dt; m.z = (m.z || 0) + m.vz * dt;
    m.angle = Math.atan2(m.vy, m.vx);

    if (Math.random() < 0.45) {
      state.particles.push({ x: m.x, y: m.y, z: m.z || 0, vx: 0, vy: 0, vz: 0, size: 6, color: '#e2e8f0', life: 0.45, maxLife: 0.45 });
    }

    const surfY = get3DSurfaceY2D(m.x, m.z);
    const foes = collect3DHostiles(m.team);
    let det = m.y >= surfY || m.life <= 0;
    if (!det) {
      for (const f of foes) {
        if (Math.hypot(f.x - m.x, f.y - m.y, (f.z || 0) - m.z) < 66) { det = true; break; }
      }
    }
    if (det) {
      const splash = m.type === 'SUBORBITAL_MSL' ? 220 : 105;
      const dmg = m.type === 'SUBORBITAL_MSL' ? 320 : 130;
      for (const f of foes) {
        const d = Math.hypot(f.x - m.x, f.y - m.y, (f.z || 0) - m.z);
        if (d < splash) apply3DHit(f, dmg, m.shooter, m.x, m.y, `3D ${m.type}`);
      }
      spawnExplosion(m.x, Math.min(m.y, surfY), true);
      if (state.activeGuidedMissile === m) state.activeGuidedMissile = null;
      state.missiles.splice(i, 1);
    }
  }

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.life -= dt;
    pt.x += (pt.vx || 0) * dt; pt.y += (pt.vy || 0) * dt; pt.z = (pt.z || 0) + (pt.vz || 0) * dt;
    if (pt.life <= 0) state.particles.splice(i, 1);
  }
}

export function updateTrue3DWorld(dt) {
  ensure3DEntities();
  update3DMouseAim(dt);
  if (state.true3D.hitMarkerTimer > 0) state.true3D.hitMarkerTimer = Math.max(0, state.true3D.hitMarkerTimer - dt);
  if (state.true3D.killBannerTimer > 0) state.true3D.killBannerTimer = Math.max(0, state.true3D.killBannerTimer - dt);

  for (const list of [state.planes, state.ships, state.tanks, state.helicopters, state.drones]) {
    for (const e of list) {
      if (e.spawnGrace > 0) e.spawnGrace = Math.max(0, e.spawnGrace - dt);
    }
  }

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

  const cx = rw * 0.50;
  const cy = rh * 0.56;
  const scaleL = rw * 0.30;
  const scaleW = rw * 0.28;
  const scaleH = rh * 0.28;
  const projCube = (nL, nW, nH) => ({
    sx: cx + nW * scaleW - nL * scaleL * 0.42,
    sy: cy - nL * scaleL * 0.32 + nW * scaleW * 0.18 - nH * scaleH
  });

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

  // Floor tactical grid lines on H = 0 mid-plane
  for (const g of [-0.5, 0.5]) {
    drawEdge([g, -1, 0], [g, 1, 0], 'rgba(16, 185, 129, 0.16)', 1);
    drawEdge([-1, g, 0], [1, g, 0], 'rgba(16, 185, 129, 0.16)', 1);
  }
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    drawEdge([a[0], a[1], -1], [b[0], b[1], -1], 'rgba(16, 185, 129, 0.34)', 1);
    drawEdge([a[0], a[1], 1], [b[0], b[1], 1], 'rgba(16, 185, 129, 0.22)', 1);
    drawEdge([a[0], a[1], -1], [a[0], a[1], 1], 'rgba(16, 185, 129, 0.24)', 1);
  }
  drawEdge([-1, 0, 0], [1, 0, 0], 'rgba(52, 211, 153, 0.48)', 1);
  drawEdge([0, -1, 0], [0, 1, 0], 'rgba(250, 204, 21, 0.45)', 1);
  drawEdge([0, 0, -1], [0, 0, 1], 'rgba(56, 189, 248, 0.48)', 1);

  // Axis Labels: LENGTH (LEN), WIDTH (WID), HEIGHT (HGT)
  const pLen = projCube(1.12, 0, 0), pWid = projCube(0, 1.14, 0), pHgt = projCube(0, 0, 1.16);
  radarCtx.font = 'bold 9px "JetBrains Mono", monospace';
  radarCtx.textAlign = 'center';
  radarCtx.fillStyle = '#4ade80'; radarCtx.fillText('LEN', pLen.sx, pLen.sy);
  radarCtx.fillStyle = '#fde047'; radarCtx.fillText('WID', pWid.sx, pWid.sy);
  radarCtx.fillStyle = '#38bdf8'; radarCtx.fillText('HGT', pHgt.sx, pHgt.sy);

  state.match.radarSweepPhase = (state.match.radarSweepPhase || 0) + dt * 3.0;
  const swA = state.match.radarSweepPhase;
  const pOrig = projCube(0, 0, 0);
  const pSw = projCube(Math.cos(swA), Math.sin(swA), 0);
  radarCtx.strokeStyle = 'rgba(110, 231, 183, 0.72)';
  radarCtx.lineWidth = 1.5;
  radarCtx.beginPath();
  radarCtx.moveTo(pOrig.sx, pOrig.sy); radarCtx.lineTo(pSw.sx, pSw.sy);
  radarCtx.stroke();

  radarCtx.fillStyle = '#ffffff';
  radarCtx.fillRect(pOrig.sx - 2, pOrig.sy - 2, 4, 4);

  const { entity: me } = getActive3DPlayer();
  if (me) {
    const yaw = me.yaw3d || 0;
    const [fx, , fz] = dirFromYawPitch(yaw, 0);
    const rx = fz, rz = -fx;

    const plot3DContacts = (list, col) => {
      for (const o of list) {
        if (o === me || !o.alive || o.abandoned) continue;
        const dx = o.x - me.x, dz = (o.z || 0) - (me.z || 0), dH = -(o.y - me.y);
        const relL = dx * fx + dz * fz, relW = dx * rx + dz * rz;
        if (Math.hypot(relL, relW) > maxRangePx) continue;
        const nL = clamp(relL / maxRangePx, -1, 1);
        const nW = clamp(relW / maxRangePx, -1, 1);
        const nH = clamp(dH / maxAltPx, -1, 1);

        const pBase = projCube(nL, nW, 0);
        const pBlip = projCube(nL, nW, nH);
        radarCtx.strokeStyle = nH >= 0 ? 'rgba(74, 222, 128, 0.72)' : 'rgba(56, 189, 248, 0.72)';
        radarCtx.lineWidth = 1;
        radarCtx.beginPath();
        radarCtx.moveTo(pBase.sx, pBase.sy); radarCtx.lineTo(pBlip.sx, pBlip.sy);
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
        const dx = tgt.x - me.x, dz = (tgt.z || 0) - (me.z || 0);
        const relLKm = (((dx * fx + dz * fz) * PX_TO_M) / 1000).toFixed(1);
        const relWKm = (((dx * rx + dz * rz) * PX_TO_M) / 1000).toFixed(1);
        const relHM = Math.round(-(tgt.y - me.y) * PX_TO_M);
        sttEl.textContent = `3D L:${relLKm}k W:${relWKm}k H:${relHM >= 0 ? '+' : ''}${relHM}m`;
      } else {
        sttEl.textContent = `3D L×W×H • HDG ${Math.round(((wrapAngle(state.true3D.aimYaw) + Math.PI * 2) % (Math.PI * 2)) * (180 / Math.PI))}° [R]`;
      }
    }
  }

  if (rwrCanvas && rwrCtx) {
    const w = rwrCanvas.width, h = rwrCanvas.height;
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
