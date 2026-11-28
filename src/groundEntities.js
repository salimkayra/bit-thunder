// Tank entities, ground targets (convoy trucks, base bunkers, SAM/AAA sites), tank radar/RWR, and tank weapons.
import { WORLD_W, PX_TO_M, wrapAngle, clamp } from './constants.js';
import { GROUND_WORLD_W, getGroundTerrainY, getGroundSlope, hasGroundLineOfSight, getTankDef } from './groundConstants.js';
import { audio } from './audio.js';
import { state, pushEventToast } from './state.js';
import { TV_MISSILE_SPEED_MODES, fireSuborbitalMissile } from './seaEntities.js';

export const TANK_SHELL_GRAVITY = 260;

export function getActiveGroundWorldW() {
  return (state.selectedMode === 'ground_artillery' || (state.theater === 'GROUND' && state.artilleryEnabled)) ? GROUND_WORLD_W : WORLD_W;
}

export function createTank({
  defId = 'abrams',
  team = 'blue',
  paletteKey = null,
  isPlayer = false,
  isDrone = false,
  isOverpowered = false,
  callsign = 'IRON-1',
  x = 3200,
  facing = null
}) {
  const def = getTankDef(defId);
  // STRICT PLAYER-ONLY OP GUARANTEE: AI tanks can NEVER be Overpowered!
  const opMode = Boolean(isPlayer && (isOverpowered || state.selectedMode === 'ground_overpowered'));
  const standardEnemyInOp = Boolean(!isPlayer && team !== 'blue' && state.selectedMode === 'ground_overpowered');
  const dir = facing !== null ? facing : (team === 'blue' ? 1 : (x > WORLD_W / 2 ? -1 : 1));
  const clampedX = clamp(x, 320, GROUND_WORLD_W - 320);
  const totalHp = opMode ? def.hpMax * 6 : def.hpMax;
  const atgmCount = opMode ? 99 : (standardEnemyInOp ? Math.min(1, def.atgmMax) : def.atgmMax);
  const elev = def.isAA ? 0.65 : (def.isArtillery ? 0.55 : 0.24);

  const t = {
    id: state.nextEntityId++,
    entityType: 'tank',
    def,
    team,
    paletteKey: paletteKey || (opMode ? 'gold' : null),
    isPlayer,
    isDrone,
    isOverpowered: opMode,
    radarModes: opMode ? ['PD', 'ACM', 'SRC', 'OFF'] : def.radarModes,
    callsign,
    alive: true,
    x: clampedX,
    y: getGroundTerrainY(clampedX),
    vx: 0,
    vy: 0,
    slope: getGroundSlope(clampedX),
    facing: dir,
    throttle: 0,
    turretElev: elev, // 0.04 .. 1.24 rad above horizontal
    aimAngle: dir === 1 ? -elev : wrapAngle(Math.PI + elev),
    hullW: def.hullW,
    hullH: def.hullH,

    hp: totalHp,
    hpMax: totalHp,
    comp: {
      radar: 1.0,
      weapons: 1.0,
      engine: 1.0,
      hull: 1.0
    },

    radarModeIdx: 0,
    radarTarget: null,
    activeWeapon: def.isHimars ? 'SUBORBITAL' : 'ATGM', // HIMARS: 'SUBORBITAL' | 'TV'
    rwrState: 0,
    rwrContacts: [],

    shellAmmo: opMode ? 9999 : def.shellMax,
    mgAmmo: opMode ? 9999 : def.mgMax,
    atgmAmmo: atgmCount,
    suborbitalAmmo: def.isHimars ? (opMode ? 99 : (def.suborbitalMax || 3)) : 0,
    tvMissileAmmo: def.isHimars ? (opMode ? 99 : (def.tvMissileMax || 3)) : 0,
    cmAmmo: opMode ? 99 : def.cmMax,
    attackDroneAmmo: (def.isArtillery || def.isHimars) ? 0 : (opMode ? 99 : 1),
    hasReaper: Boolean(def.hasReaper),
    droneCooldown: 0,

    shellCooldown: 0,
    mgCooldown: 0,
    atgmCooldown: 0,
    suborbitalCooldown: 0,
    tvCooldown: 0,
    cmCooldown: 0,
    smokeTimer: 0,
    dustTimer: 0,
    spawnGrace: 1.8,

    ai: {
      thinkTimer: Math.random() * 0.4,
      target: null,
      desiredDist: 1400 + Math.random() * 1400,
      cmReaction: 0
    }
  };

  state.tanks.push(t);
  return t;
}

export function createGroundTarget({
  kind = 'truck',
  team = 'red',
  callsign = 'CONVOY',
  x = 9000,
  hp = 120,
  width = 58,
  height = 28,
  moveSpeed = 0,
  facing = -1,
  isPrimaryObjective = true,
  hasAA = false,
  hasSAM = false
}) {
  const clampedX = clamp(x, 400, GROUND_WORLD_W - 300);
  const gt = {
    id: state.nextEntityId++,
    entityType: 'groundTarget',
    kind, // 'truck' | 'aaa_truck' | 'hq' | 'depot' | 'bunker' | 'radar_site' | 'sam_site' | 'aaa_gun'
    def: { code: kind === 'sam_site' ? 'SA' : (kind === 'aaa_gun' || kind === 'aaa_truck' ? 'AA' : (kind === 'truck' ? 'TR' : 'HQ')), name: callsign },
    team,
    callsign,
    alive: true,
    x: clampedX,
    y: getGroundTerrainY(clampedX),
    vx: moveSpeed * facing,
    vy: 0,
    slope: getGroundSlope(clampedX),
    facing,
    moveSpeed,
    width,
    height,
    hp,
    hpMax: hp,
    isPrimaryObjective,
    hasAA,
    hasSAM,
    aaCooldown: 0.6 + Math.random() * 1.0,
    samCooldown: 3.5 + Math.random() * 2.5,
    radarTarget: null
  };
  state.groundTargets.push(gt);
  return gt;
}

export function getTankRadarMode(t) {
  if (!t) return 'OFF';
  if (t.comp.radar < 0.22 && !t.isOverpowered) return 'OFF';
  const modes = t.radarModes || t.def.radarModes;
  return modes[t.radarModeIdx] || 'SRC';
}

export function cycleTankRadarMode() {
  const t = state.playerTank;
  if (!t || !t.alive) return;
  const modes = t.radarModes || t.def.radarModes;
  t.radarModeIdx = (t.radarModeIdx + 1) % modes.length;
  const mode = getTankRadarMode(t);
  if (mode === 'OFF') t.radarTarget = null;
  audio.beep(880, 0.05, 0.04, 'square');
  pushEventToast(`TANK RADAR: ${mode}`, 'text-emerald-300 border-emerald-400');
}

export function evaluateTankRadarDetection(scanner, target) {
  if (!scanner || !scanner.alive || !target || !target.alive) {
    return { detected: false, reason: 'DEAD' };
  }
  if (target.stealthActive) {
    return { detected: false, reason: 'STEALTH' };
  }
  const mode = getTankRadarMode(scanner);
  if (mode === 'OFF') return { detected: false, reason: 'OFF' };

  const dx = target.x - scanner.x;
  const dy = (target.y - 16) - (scanner.y - 24);
  const distPx = Math.hypot(dx, dy);
  const distM = distPx * PX_TO_M;

  if (scanner.isOverpowered) {
    const opMaxM = mode === 'ACM' ? 7500 : 16500;
    if (distM > opMaxM) return { detected: false, reason: 'RANGE' };
    return { detected: true, distM, losAngle: Math.atan2(dy, dx), relX: dx };
  }

  const maxM = (mode === 'ACM' ? Math.min(4800, scanner.def.maxRadarM) : scanner.def.maxRadarM) * (0.45 + 0.55 * scanner.comp.radar);
  // Artillery beyond 20 km requires MQ-9 Reaper drone nearby to spot/designate targets > 16 km!
  if (scanner.def.isArtillery && distM > 16000) {
    const reaperSpot = state.drones.some((d) => d.alive && d.team === scanner.team && d.type === 'mq9_reaper' && Math.hypot(d.x - target.x, d.y - target.y) * PX_TO_M < 9000);
    if (!reaperSpot) return { detected: false, reason: 'NEED_REAPER' };
  }
  if (distM > maxM) return { detected: false, reason: 'RANGE' };

  if (mode === 'ACM') {
    if (Math.sign(dx || scanner.facing) !== scanner.facing && Math.abs(dx) > 120) {
      return { detected: false, reason: 'SECTOR' };
    }
    if (!hasGroundLineOfSight(scanner.x, scanner.y - 240, target.x, target.y - 240)) {
      return { detected: false, reason: 'TERRAIN' };
    }
  }

  return { detected: true, distM, losAngle: Math.atan2(dy, dx), relX: dx };
}

export function lockOrCycleTankTarget(t) {
  if (!t || !t.alive) return;
  if (getTankRadarMode(t) === 'OFF') {
    t.radarModeIdx = 0;
  }

  const candidates = [];
  for (const other of state.tanks) {
    if (other === t || other.team === t.team || !other.alive) continue;
    const res = evaluateTankRadarDetection(t, other);
    if (res.detected) {
      candidates.push({ target: other, score: res.distM });
    }
  }
  for (const gt of state.groundTargets) {
    if (!gt.alive || gt.team === t.team) continue;
    const res = evaluateTankRadarDetection(t, gt);
    if (res.detected) {
      candidates.push({ target: gt, score: res.distM * 1.1 });
    }
  }
  // Anti-Air vehicles (and Combined Arms tanks!) can lock hostile aircraft, helicopters & ships!
  if (t.def.isAA || state.theater === 'COMBINED' || state.selectedMode === 'ground_convoy_defend' || state.selectedMode === 'ground_killstreak') {
    for (const pl of state.planes) {
      if (!pl.alive || pl.abandoned || pl.team === t.team) continue;
      const res = evaluateTankRadarDetection(t, pl);
      if (res.detected) candidates.push({ target: pl, score: res.distM * (t.def.isAA ? 0.55 : 0.95) });
    }
    for (const hl of state.helicopters) {
      if (!hl.alive || hl.team === t.team) continue;
      const res = evaluateTankRadarDetection(t, hl);
      if (res.detected) candidates.push({ target: hl, score: res.distM * (t.def.isAA ? 0.55 : 0.9) });
    }
  }
  if (state.theater === 'COMBINED') {
    for (const sh of state.ships) {
      if (!sh.alive || sh.team === t.team) continue;
      const res = evaluateTankRadarDetection(t, sh);
      if (res.detected) candidates.push({ target: sh, score: res.distM });
    }
  }
  candidates.sort((a, b) => a.score - b.score);

  if (candidates.length === 0) {
    t.radarTarget = null;
    if (t.isPlayer) {
      audio.beep(260, 0.08, 0.04, 'sawtooth');
      pushEventToast('NO TANK CONTACT IN RADAR LOS (CREST RIDGE!)', 'text-slate-300 border-slate-500');
    }
    return;
  }

  const curIdx = candidates.findIndex((c) => c.target === t.radarTarget);
  const nextIdx = (curIdx + 1) % candidates.length;
  t.radarTarget = candidates[nextIdx].target;
  if (t.isPlayer) {
    audio.beep(1180, 0.08, 0.05, 'square');
  }
}

export function updateTankRWR(t) {
  t.rwrContacts = [];
  t.rwrState = 0;
  if (!t.alive) return;

  for (const enemy of state.tanks) {
    if (enemy === t || enemy.team === t.team || !enemy.alive) continue;
    if (getTankRadarMode(enemy) === 'OFF') continue;
    const dx = enemy.x - t.x;
    const distM = Math.abs(dx) * PX_TO_M;
    if (distM > enemy.def.maxRadarM * 1.15) continue;
    const isLock = enemy.radarTarget === t;
    const bearingWorld = Math.atan2(enemy.y - t.y, dx);
    const relBearing = wrapAngle(bearingWorld - (t.facing === 1 ? 0 : Math.PI));
    t.rwrContacts.push({
      relBearing,
      distNorm: clamp(distM / 12000, 0.22, 0.92),
      code: enemy.def.code,
      status: isLock ? 'LOCK' : 'SCAN'
    });
    t.rwrState = Math.max(t.rwrState, isLock ? 2 : 1);
  }

  for (const m of state.missiles) {
    if (m.team === t.team) continue;
    if (m.target === t && !m.lostLock) {
      const distPx = Math.hypot(m.x - t.x, m.y - t.y);
      const bearingWorld = Math.atan2(m.y - t.y, m.x - t.x);
      const relBearing = wrapAngle(bearingWorld - (t.facing === 1 ? 0 : Math.PI));
      t.rwrContacts.push({
        relBearing,
        distNorm: clamp((distPx * PX_TO_M) / 5000, 0.18, 0.9),
        code: 'AT',
        status: 'MSL'
      });
      t.rwrState = 3;
    }
  }
}

// =========================================================================
// TANK WEAPONS: EXPLOSIVE HE CANNON, COAXIAL MG, ANTI-TANK MISSILES, FLARES
// =========================================================================
export function fireTankCannon(t) {
  if (!t || !t.alive || t.shellAmmo <= 0 || t.shellCooldown > 0) return false;
  const isOp = Boolean(t.isPlayer && t.isOverpowered);
  const burst = isOp ? 5 : t.def.shellBurst;
  const cdScale = isOp ? 0.35 : (1.5 - 0.5 * t.comp.weapons);
  t.shellCooldown = t.def.shellCooldown * cdScale;
  if (!isOp) t.shellAmmo = Math.max(0, t.shellAmmo - burst);
  else t.shellAmmo = 9999;

  const muzzleX = t.x + t.facing * 12;
  const muzzleY = t.y - 24;
  const speed = isOp ? Math.max(1120, t.def.shellSpeed) : t.def.shellSpeed;

  for (let i = 0; i < burst; i++) {
    const spread = burst > 1 ? ((i - (burst - 1) / 2) * 0.022) : 0;
    const jitter = (Math.random() - 0.5) * 0.01;
    const ang = t.aimAngle + spread + jitter;
    state.shells.push({
      team: t.team,
      owner: t,
      isTankShell: true,
      isFlak: Boolean(t.def.isAA),
      isArtillery: Boolean(t.def.isArtillery),
      x: muzzleX + Math.cos(ang) * 20,
      y: muzzleY + Math.sin(ang) * 20,
      vx: t.vx * 0.2 + Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      dmg: isOp ? Math.max(155, t.def.shellDmg) : t.def.shellDmg,
      splash: isOp ? Math.max(125, t.def.shellSplash) : t.def.shellSplash,
      isHyper: isOp,
      life: t.def.isArtillery ? 34.0 : 14.0
    });
  }

  for (let k = 0; k < (isOp ? 12 : 7); k++) {
    state.particles.push({
      x: muzzleX + Math.cos(t.aimAngle) * 18,
      y: muzzleY + Math.sin(t.aimAngle) * 18,
      vx: Math.cos(t.aimAngle) * (80 + Math.random() * 120) + (Math.random() - 0.5) * 45,
      vy: Math.sin(t.aimAngle) * (80 + Math.random() * 120) - Math.random() * 30,
      size: 4 + Math.random() * 4,
      color: isOp ? (k % 2 === 0 ? '#38bdf8' : '#fef08a') : (k % 2 === 0 ? '#fb923c' : '#cbd5e1'),
      life: 0.24 + Math.random() * 0.18,
      maxLife: 0.42
    });
  }

  if (state.gameState === 'PLAYING' && (t.isPlayer || Math.hypot(t.x - state.cam.x, t.y - state.cam.y) < 2000)) {
    audio.playNavalCannon(t.def.shellDmg >= 55 || isOp);
    if (t.isPlayer) state.cam.shake = Math.max(state.cam.shake, isOp ? 5.5 : 3.0);
  }
  return true;
}

export function fireTankMG(t, overrideAngle = null) {
  if (!t || !t.alive || t.mgAmmo <= 0 || t.mgCooldown > 0) return false;
  const isOp = Boolean(t.isPlayer && t.isOverpowered);
  t.mgCooldown = isOp ? 0.03 : t.def.mgCooldown;
  if (!isOp) t.mgAmmo--;
  else t.mgAmmo = 9999;

  const muzzleX = t.x + t.facing * 8;
  const muzzleY = t.y - 26;
  const ang = (overrideAngle !== null ? overrideAngle : t.aimAngle) + (Math.random() - 0.5) * 0.04;
  const spd = isOp ? 1350 : 980;
  state.bullets.push({
    team: t.team,
    owner: t,
    x: muzzleX,
    y: muzzleY,
    vx: t.vx * 0.15 + Math.cos(ang) * spd,
    vy: Math.sin(ang) * spd,
    life: 1.3,
    dmg: isOp ? 24 : 8,
    isHyper: isOp
  });

  if (state.gameState === 'PLAYING' && (t.isPlayer || Math.hypot(t.x - state.cam.x, t.y - state.cam.y) < 1200)) {
    audio.playCannon();
  }
  return true;
}

export function fireTankATGM(t) {
  if (!t || !t.alive || t.atgmCooldown > 0) return false;
  const isOp = Boolean(t.isPlayer && t.isOverpowered);

  if (isOp) {
    const hostiles = state.tanks
      .filter((o) => o !== t && o.team !== t.team && o.alive)
      .sort((a, b) => Math.abs(a.x - t.x) - Math.abs(b.x - t.x));
    const pool = hostiles.length > 0 ? hostiles : (t.radarTarget && t.radarTarget.alive ? [t.radarTarget] : []);
    if (pool.length === 0) {
      pushEventToast('NO HOSTILE TANKS IN SECTOR!', 'text-emerald-300 border-emerald-400');
      return false;
    }

    t.atgmAmmo = 99;
    t.atgmCooldown = 0.26;
    for (let k = 0; k < 4; k++) {
      const assigned = pool[k % pool.length];
      state.missiles.push({
        id: state.nextEntityId++,
        type: 'ATGM',
        isHyper: true,
        team: t.team,
        shooter: t,
        target: assigned,
        x: t.x + (k - 1.5) * 10,
        y: t.y - 30,
        vx: t.facing * 120,
        vy: -240,
        angle: -Math.PI / 2 + t.facing * 0.25,
        speed: 420,
        maxSpeed: 1220,
        accel: 780,
        turnRate: 7.5,
        loftTimer: 0.3 + k * 0.04,
        life: 14.0,
        lostLock: false,
        smokeAcc: 0
      });
    }
    audio.playMissileLaunch(true);
    pushEventToast('⚡ 4x HYPER ATGM SWARM LAUNCHED! ⚡', 'text-yellow-300 border-yellow-400');
    return true;
  }

  if (t.atgmAmmo <= 0) {
    if (t.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast('OUT OF ANTI-TANK MISSILES!', 'text-rose-300 border-rose-400');
    }
    return false;
  }

  let target = (t.radarTarget && t.radarTarget.alive) ? t.radarTarget : null;
  if (!target && t.def.isAA) {
    const airPool = [
      ...state.planes.filter((p) => p.alive && !p.abandoned && p.team !== t.team),
      ...state.helicopters.filter((h) => h.alive && h.team !== t.team)
    ].sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y));
    target = airPool[0] || null;
  }
  if (!target) {
    target = state.tanks
      .filter((o) => o !== t && o.team !== t.team && o.alive && Math.sign(o.x - t.x) === t.facing)
      .sort((a, b) => Math.abs(a.x - t.x) - Math.abs(b.x - t.x))[0] || null;
  }

  if (!target && t.isPlayer) {
    audio.beep(240, 0.09, 0.04, 'sawtooth');
    pushEventToast(
      t.def.isAA ? 'LOCK ENEMY AIRCRAFT OR TANK [R] TO LAUNCH SAM/ATGM!' : 'LOCK ENEMY TANK [R] OR FACE TARGET TO LAUNCH ATGM!',
      'text-amber-300 border-amber-400'
    );
    return false;
  }

  const isAirTarget = Boolean(target && (target.entityType === 'plane' || target.entityType === 'helicopter'));
  t.atgmAmmo--;
  t.atgmCooldown = t.def.isAA ? 0.55 : 0.9;
  const launchAng = isAirTarget
    ? Math.atan2(target.y - (t.y - 28), target.x - t.x)
    : (t.facing === 1 ? -0.65 : wrapAngle(Math.PI + 0.65));
  state.missiles.push({
    id: state.nextEntityId++,
    type: isAirTarget ? 'SAM' : 'ATGM',
    isHyper: false,
    team: t.team,
    shooter: t,
    target,
    x: t.x + t.facing * 14,
    y: t.y - 28,
    vx: Math.cos(launchAng) * (isAirTarget ? 320 : 240),
    vy: Math.sin(launchAng) * (isAirTarget ? 320 : 240),
    angle: launchAng,
    speed: isAirTarget ? 460 : 310,
    maxSpeed: isAirTarget ? 940 : 740,
    accel: isAirTarget ? 540 : 420,
    turnRate: isAirTarget ? 5.6 : 4.8,
    loftTimer: isAirTarget ? 0 : 0.36,
    life: 13.0,
    lostLock: false,
    smokeAcc: 0
  });

  if (state.gameState === 'PLAYING' && (t.isPlayer || Math.hypot(t.x - state.cam.x, t.y - state.cam.y) < 1800)) {
    audio.playMissileLaunch(isAirTarget);
  }
  if (t.isPlayer) {
    pushEventToast(
      isAirTarget ? `ADATS SAM AWAY! (${t.atgmAmmo} LEFT)` : `ATGM AWAY! (${t.atgmAmmo} LEFT)`,
      'text-orange-300 border-orange-400'
    );
  }
  return true;
}

export function swapTankWeapon(t = state.playerTank) {
  if (!t || !t.alive || !t.def.isHimars) return false;
  t.activeWeapon = t.activeWeapon === 'SUBORBITAL' ? 'TV' : 'SUBORBITAL';
  audio.beep(580, 0.05, 0.04, 'triangle');
  pushEventToast(
    t.activeWeapon === 'SUBORBITAL'
      ? `🚀 HIMARS ACTIVE: SUBORBITAL MISSILE (${t.suborbitalAmmo} LEFT) [X / B]`
      : `📺 HIMARS ACTIVE: TV-GUIDED MISSILE (${t.tvMissileAmmo} LEFT) [X / E]`,
    t.activeWeapon === 'SUBORBITAL' ? 'text-amber-300 border-amber-400' : 'text-emerald-300 border-emerald-400'
  );
  return true;
}

export function fireHimarsTVMissile(t) {
  if (!t || !t.alive || !t.def.isHimars || (t.tvCooldown || 0) > 0) return false;
  if (t.isPlayer && state.activeGuidedMissile && state.activeGuidedMissile.life > 0 && state.activeGuidedMissile.shooter === t) {
    return false;
  }
  const isOp = Boolean(t.isPlayer && t.isOverpowered);
  if (!isOp && (t.tvMissileAmmo || 0) <= 0) {
    if (t.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast('OUT OF HIMARS TV-GUIDED MISSILES!', 'text-rose-300 border-rose-400');
    }
    return false;
  }

  if (!isOp) t.tvMissileAmmo--;
  else t.tvMissileAmmo = 99;
  t.tvCooldown = 1.0;

  const initAng = t.facing === 1 ? -0.52 : wrapAngle(Math.PI + 0.52);
  const initMode = TV_MISSILE_SPEED_MODES[1];
  const m = {
    id: state.nextEntityId++,
    type: 'TV_MSL',
    isHyper: isOp,
    isPlayerGuided: Boolean(t.isPlayer),
    speedModeIdx: 1,
    speedMode: initMode.id,
    team: t.team,
    shooter: t,
    target: t.radarTarget && t.radarTarget.alive ? t.radarTarget : null,
    x: t.x + t.facing * 12,
    y: t.y - 34,
    vx: Math.cos(initAng) * initMode.speed,
    vy: Math.sin(initAng) * initMode.speed,
    angle: initAng,
    speed: initMode.speed,
    maxSpeed: initMode.maxSpeed,
    accel: 560,
    turnRate: initMode.turnRate,
    dmg: isOp ? 380 : 245,
    splash: isOp ? 165 : 115,
    life: 18.0,
    lostLock: false,
    smokeAcc: 0
  };
  state.missiles.push(m);
  if (t.isPlayer) {
    state.activeGuidedMissile = m;
    audio.playMissileLaunch(true);
    pushEventToast(
      `📺 HIMARS TV-GUIDED MISSILE LAUNCHED (${initMode.label}) — ↑↓←→ STEER • [Q/SPC/1-3] SPEED (${t.tvMissileAmmo} LEFT)`,
      'text-emerald-300 border-emerald-400'
    );
  }
  return true;
}

export function fireTankSecondary(t, forcedType = null) {
  if (!t || !t.alive) return false;
  if (t.def.isHimars) {
    const type = forcedType || t.activeWeapon || 'SUBORBITAL';
    if (type === 'TV') return fireHimarsTVMissile(t);
    return fireSuborbitalMissile(t);
  }
  return fireTankATGM(t);
}

export { fireSuborbitalMissile };

export function deployTankFlares(t) {
  if (!t || !t.alive || t.cmAmmo <= 0 || t.cmCooldown > 0) return;
  const isOp = Boolean(t.isPlayer && t.isOverpowered);
  const burst = isOp ? 5 : 2;
  if (isOp) {
    t.cmAmmo = 99;
    t.cmCooldown = 0.18;
  } else {
    t.cmAmmo--;
    t.cmCooldown = 0.45;
  }

  for (let b = 0; b < burst; b++) {
    const spread = (b - (burst - 1) / 2) * 0.55;
    const ang = -Math.PI / 2 + spread;
    state.countermeasures.push({
      type: 'flare',
      team: t.team,
      owner: t,
      x: t.x + (b - (burst - 1) / 2) * 18,
      y: t.y - 30,
      vx: Math.cos(ang) * 115 + (Math.random() - 0.5) * 35,
      vy: Math.sin(ang) * 140 - 40,
      life: 3.4,
      maxLife: 3.4,
      alive: true
    });
    state.countermeasures.push({
      type: 'chaff',
      team: t.team,
      owner: t,
      x: t.x + (b - (burst - 1) / 2) * 26,
      y: t.y - 42,
      vx: (Math.random() - 0.5) * 25,
      vy: -6,
      radius: isOp ? 44 : 30,
      life: 4.5,
      maxLife: 4.5,
      alive: true
    });
  }

  if (isOp) {
    for (const m of state.missiles) {
      if (m.team !== t.team && m.target === t) m.lostLock = true;
    }
  }

  for (const enemy of state.tanks) {
    if (enemy.team === t.team || !enemy.alive) continue;
    if (enemy.radarTarget === t) {
      const emode = getTankRadarMode(enemy);
      if (Math.random() < (emode === 'PD' ? 0.18 : 0.65)) {
        enemy.radarTarget = null;
      }
    }
  }

  if (state.gameState === 'PLAYING' && (t.isPlayer || Math.hypot(t.x - state.cam.x, t.y - state.cam.y) < 1400)) {
    audio.playFlarePop();
  }
  if (t.isPlayer) {
    pushEventToast('IR FLARES & THERMAL SMOKE DEPLOYED!', 'text-sky-300 border-sky-400');
  }
}

export function computeGroundBombImpact(p) {
  let x = p.x;
  let y = p.y + 8;
  const vx = p.vx * 0.96;
  let vy = Math.max(p.vy, 25);
  const dt = 0.04;
  for (let s = 0; s < 160; s++) {
    vy += 290 * dt;
    x = clamp(x + vx * dt, 0, WORLD_W);
    y += vy * dt;
    const gy = getGroundTerrainY(x);
    if (y >= gy) {
      return { x, y: gy };
    }
  }
  return { x, y: getGroundTerrainY(x) };
}
