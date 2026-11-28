// Naval ship entities, ship radar/RWR avionics, naval weapons, and bomber bomb ballistics.
import { WORLD_W, PX_TO_M, wrapAngle, clamp } from './constants.js';
import { SEA_SURFACE_Y, DEEP_SEA_RADAR_MAX_M, SUBMERGED_VISIBILITY_RATIO, getShipDef } from './seaConstants.js';
import { audio } from './audio.js';
import { state, pushEventToast } from './state.js';

export const SHELL_GRAVITY = 240;
export const BOMB_GRAVITY = 290;
export const CRAM_AMMO_MAX = 20;
export const CRAM_COST_PER_INTERCEPT = 4;
export const SUBORBITAL_BOOST_SEC = 3.0;
export const SUBORBITAL_MIN_DIVE_ANGLE = 0.24; // ~14° below +X horizon (always flying downward!)
export const SUBORBITAL_MAX_DIVE_ANGLE = Math.PI - 0.24; // ~14° below -X horizon (always flying downward!)

export const TV_MISSILE_SPEED_MODES = [
  { id: 'PRECISION', label: 'PRECISION (SLOW)', speed: 460, maxSpeed: 540, turnRate: 6.4 },
  { id: 'CRUISE',    label: 'CRUISE (MED)',     speed: 780, maxSpeed: 1080, turnRate: 4.8 },
  { id: 'HYPER',     label: 'SUPERSONIC (FAST)', speed: 1180, maxSpeed: 1480, turnRate: 3.8 }
];

export function cycleTVMissileSpeed(m = state.activeGuidedMissile, explicitIdx = null) {
  if (!m || m.life <= 0) return null;
  const isTV = m.type === 'TV_MSL';
  const isSuborbitalTerminal = m.type === 'SUBORBITAL_MSL' && m.suborbitalPhase === 'TERMINAL';
  if (!isTV && !isSuborbitalTerminal) return null;
  const curIdx = Number.isInteger(m.speedModeIdx) ? m.speedModeIdx : 1;
  const nextIdx = (explicitIdx !== null && explicitIdx >= 0 && explicitIdx < TV_MISSILE_SPEED_MODES.length)
    ? explicitIdx
    : (curIdx + 1) % TV_MISSILE_SPEED_MODES.length;
  const mode = TV_MISSILE_SPEED_MODES[nextIdx];
  m.speedModeIdx = nextIdx;
  m.speedMode = mode.id;
  m.speed = mode.speed;
  m.maxSpeed = mode.maxSpeed;
  m.turnRate = isSuborbitalTerminal ? Math.max(2.6, mode.turnRate * 0.65) : mode.turnRate;
  if (state.gameState === 'PLAYING') {
    audio.beep(nextIdx === 0 ? 520 : (nextIdx === 1 ? 820 : 1240), 0.06, 0.045, 'square');
    const tag = isSuborbitalTerminal ? '☄️ SUBORBITAL RE-ENTRY SPEED' : '📺 TV-GUIDED SPEED';
    pushEventToast(`${tag}: ${mode.label} (${mode.maxSpeed} MAX) — [Q / SPC / 1-3]`, 'text-emerald-300 border-emerald-400');
  }
  return mode;
}

export function createShip({
  defId = 'arleigh',
  team = 'blue',
  paletteKey = null,
  isPlayer = false,
  isDrone = false,
  isOverpowered = false,
  callsign = 'AEGIS-1',
  x = 2400,
  facing = null
}) {
  const def = getShipDef(defId);
  // STRICT PLAYER-ONLY OP GUARANTEE: AI warships can NEVER be Overpowered!
  const opMode = Boolean(isPlayer && (isOverpowered || state.selectedMode === 'sea_overpowered'));
  const standardEnemyInOp = Boolean(!isPlayer && team !== 'blue' && state.selectedMode === 'sea_overpowered');
  const dir = facing !== null ? facing : (team === 'blue' ? 1 : (x > WORLD_W / 2 ? -1 : 1));
  const totalHp = opMode ? def.hpMax * 6 : def.hpMax;
  const asmCount = opMode ? 99 : (standardEnemyInOp ? Math.min(2, def.asmMax) : def.asmMax);
  const torpCount = opMode ? 99 : (standardEnemyInOp ? Math.min(2, def.torpMax) : def.torpMax);

  const elev = 0.42;
  const s = {
    id: state.nextEntityId++,
    entityType: 'ship',
    def,
    team,
    paletteKey: paletteKey || (opMode ? 'gold' : null),
    isPlayer,
    isDrone,
    isOverpowered: opMode,
    radarModes: opMode ? ['PD', 'ACM', 'SRC', 'OFF'] : def.radarModes,
    callsign,
    alive: true,
    x: clamp(x, 220, WORLD_W - 220),
    y: SEA_SURFACE_Y,
    depth: 0, // 0 = surface, >25 = submerged underwater (submarines only!)
    maxDepth: def.isSubmarine ? 360 : 0,
    isSubmarine: Boolean(def.isSubmarine),
    isSubmerged: false,
    visibilityRatio: 1.0,
    hasDeepSeaRadar: true, // Deep Sea Radar / Active Sonar (strictly 2 km max range vs submerged subs)
    vx: 0,
    vy: 0,
    facing: dir,
    throttle: 0, // -0.5 .. 1.0 (or 1.35 in OP)
    turretElev: elev, // 0.08 .. 1.32 rad above horizon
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
    activeWeapon: def.isSubmarine ? 'TV' : 'ASM', // 'ASM' | 'TORP' | 'TV'
    rwrState: 0, // 0 clear, 1 scan, 2 lock, 3 inbound missile/torpedo
    rwrContacts: [],
    torpWarning: false,

    shellAmmo: opMode ? 9999 : def.shellMax,
    gatlingAmmo: opMode ? 9999 : def.gatlingMax,
    cramAmmo: def.isSubmarine ? 0 : (opMode ? 99 : CRAM_AMMO_MAX),
    cramMax: CRAM_AMMO_MAX,
    cramActive: false, // Strictly manual emergency activation by captain [T]!
    asmAmmo: asmCount,
    tvMissileAmmo: def.isSubmarine ? (opMode ? 99 : (def.tvMissileMax || 4)) : 0,
    suborbitalAmmo: opMode ? 99 : (def.suborbitalMax !== undefined ? def.suborbitalMax : (def.isSubmarine ? 2 : 4)),
    torpAmmo: torpCount,
    cmAmmo: opMode ? 99 : def.cmMax,

    shellCooldown: 0,
    gatlingCooldown: 0,
    ciwsCooldown: 0,
    cramCooldown: 0,
    asmCooldown: 0,
    suborbitalCooldown: 0,
    torpCooldown: 0,
    cmCooldown: 0,
    samCooldown: 1.6 + Math.random() * 1.4,
    smokeTimer: 0,
    wakeTimer: 0,
    spawnGrace: 1.8,

    ai: {
      thinkTimer: Math.random() * 0.4,
      target: null,
      desiredDist: 1600 + Math.random() * 1600,
      cmReaction: 0
    }
  };

  state.ships.push(s);
  return s;
}

export function getShipRadarMode(s) {
  if (!s) return 'OFF';
  if (s.comp.radar < 0.22 && !s.isOverpowered) return 'OFF';
  const modes = s.radarModes || s.def.radarModes;
  return modes[s.radarModeIdx] || 'SRC';
}

export function cycleShipRadarMode() {
  const s = state.playerShip;
  if (!s || !s.alive) return;
  const modes = s.radarModes || s.def.radarModes;
  s.radarModeIdx = (s.radarModeIdx + 1) % modes.length;
  const mode = getShipRadarMode(s);
  if (mode === 'OFF') s.radarTarget = null;
  audio.beep(880, 0.05, 0.04, 'square');
  pushEventToast(`NAVAL RADAR: ${mode}`, 'text-emerald-300 border-emerald-400');
}

export function swapShipWeapon() {
  const s = state.playerShip;
  if (!s || !s.alive) return;
  if (s.isSubmarine) {
    const order = ['TV', 'TORP', 'SUBORBITAL'];
    const idx = order.indexOf(s.activeWeapon);
    s.activeWeapon = order[(idx + 1) % order.length];
  } else {
    const order = ['ASM', 'TORP', 'SUBORBITAL'];
    const idx = order.indexOf(s.activeWeapon);
    s.activeWeapon = order[(idx + 1) % order.length];
  }
  audio.beep(580, 0.05, 0.04, 'triangle');
}

export function toggleShipCRAM(s = state.playerShip) {
  if (!s || !s.alive) return false;
  if (!s.cramActive) {
    if (!s.isOverpowered && s.cramAmmo < CRAM_COST_PER_INTERCEPT) {
      if (s.isPlayer) {
        audio.beep(200, 0.1, 0.05, 'sawtooth');
        pushEventToast('EMERGENCY C-RAM DEPLETED (0/20 AMMO)!', 'text-rose-300 border-rose-400');
      }
      return false;
    }
    s.cramActive = true;
    if (s.isPlayer) {
      audio.beep(1320, 0.07, 0.05, 'square');
      pushEventToast(`⚡ EMERGENCY C-RAM ARMED (${s.cramAmmo} AMMO • 4/MISSILE) — [T] TO DISARM`, 'text-amber-300 border-amber-400');
    }
    return true;
  }
  s.cramActive = false;
  if (s.isPlayer) {
    audio.beep(540, 0.06, 0.04, 'triangle');
    pushEventToast(`EMERGENCY C-RAM STANDBY (${s.cramAmmo} AMMO CONSERVED)`, 'text-slate-300 border-slate-500');
  }
  return false;
}

export function computeBallisticSplashX(startX, startY, angle, speed, gravity = SHELL_GRAVITY) {
  const vx = Math.cos(angle) * speed;
  const vy = Math.sin(angle) * speed;
  const dy = SEA_SURFACE_Y - startY;
  // 0.5 * g * t^2 + vy * t - dy = 0
  const disc = vy * vy + 2 * gravity * dy;
  if (disc < 0) return startX;
  const t = (-vy + Math.sqrt(disc)) / gravity;
  return startX + vx * Math.max(0, t);
}

export function solveBallisticElevation(distX, speed, gravity = SHELL_GRAVITY) {
  // sin(2 * theta) = (g * R) / v^2
  const absR = Math.abs(distX);
  const ratio = clamp((gravity * absR) / (speed * speed), 0.04, 0.99);
  return clamp(0.5 * Math.asin(ratio), 0.08, 0.78);
}

export function computeBombImpactX(p) {
  const startY = p.y + 8;
  const dy = Math.max(0, SEA_SURFACE_Y - startY);
  const vx = p.vx * 0.96;
  const vy = Math.max(p.vy, 25);
  const disc = vy * vy + 2 * BOMB_GRAVITY * dy;
  const t = (-vy + Math.sqrt(Math.max(0, disc))) / BOMB_GRAVITY;
  return p.x + vx * Math.max(0, t);
}

export function evaluateShipRadarDetection(scanner, target) {
  if (!scanner || !scanner.alive || !target || !target.alive) {
    return { detected: false, reason: 'DEAD' };
  }
  if (target.stealthActive) {
    return { detected: false, reason: 'STEALTH' };
  }
  const mode = getShipRadarMode(scanner);
  if (mode === 'OFF') return { detected: false, reason: 'OFF' };

  const dx = target.x - scanner.x;
  const dy = target.y - (scanner.y - 26);
  const distPx = Math.hypot(dx, dy);
  const distM = distPx * PX_TO_M;

  // SUBMERGED SUBMARINE STEALTH RULE:
  // Underwater submarines can ONLY be detected by Deep Sea Radar, which has a strict 2 km (2000m) max range!
  if (target.isSubmarine && target.isSubmerged) {
    if (!scanner.hasDeepSeaRadar || distM > DEEP_SEA_RADAR_MAX_M) {
      return { detected: false, reason: 'SUBMERGED_DEEP_SONAR_2KM' };
    }
    return { detected: true, viaDeepSeaRadar: true, distM, losAngle: Math.atan2(dy, dx), relX: dx };
  }

  if (scanner.isOverpowered) {
    const opMaxM = mode === 'ACM' ? 9500 : 18500;
    if (distM > opMaxM) return { detected: false, reason: 'RANGE' };
    return { detected: true, distM, losAngle: Math.atan2(dy, dx), relX: dx };
  }

  const maxM = (mode === 'ACM' ? Math.min(5500, scanner.def.maxRadarM) : scanner.def.maxRadarM) * (0.45 + 0.55 * scanner.comp.radar);
  if (distM > maxM) return { detected: false, reason: 'RANGE' };

  if (mode === 'ACM') {
    // Tight forward-facing sector toward ship facing direction
    if (Math.sign(dx || scanner.facing) !== scanner.facing && Math.abs(dx) > 120) {
      return { detected: false, reason: 'SECTOR' };
    }
  }

  // Non-PD ship radar suffers sea-skimming clutter against very distant low targets (>10km)
  if (mode === 'SRC' && distM > 10500 && target.def && target.def.id === 'viper') {
    return { detected: false, reason: 'STEALTH' };
  }

  return { detected: true, distM, losAngle: Math.atan2(dy, dx), relX: dx };
}

export function lockOrCycleShipTarget(s) {
  if (!s || !s.alive) return;
  if (getShipRadarMode(s) === 'OFF') {
    s.radarModeIdx = 0;
  }

  const candidates = [];
  for (const other of state.ships) {
    if (other === s || other.team === s.team || !other.alive) continue;
    const res = evaluateShipRadarDetection(s, other);
    if (res.detected) {
      candidates.push({ target: other, score: res.distM });
    }
  }
  for (const pl of state.planes) {
    if (!pl.alive || pl.abandoned || pl.team === s.team) continue;
    const res = evaluateShipRadarDetection(s, pl);
    if (res.detected) {
      candidates.push({ target: pl, score: res.distM * 0.9 });
    }
  }
  candidates.sort((a, b) => a.score - b.score);

  if (candidates.length === 0) {
    s.radarTarget = null;
    if (s.isPlayer) {
      audio.beep(260, 0.08, 0.04, 'sawtooth');
      pushEventToast('NO NAVAL CONTACT IN RADAR RANGE', 'text-slate-300 border-slate-500');
    }
    return;
  }

  const curIdx = candidates.findIndex((c) => c.target === s.radarTarget);
  const nextIdx = (curIdx + 1) % candidates.length;
  s.radarTarget = candidates[nextIdx].target;
  if (s.isPlayer) {
    audio.beep(1180, 0.08, 0.05, 'square');
  }
}

export function updateShipRWR(s) {
  s.rwrContacts = [];
  s.rwrState = 0;
  s.torpWarning = false;
  if (!s.alive) return;

  for (const enemy of state.ships) {
    if (enemy === s || enemy.team === s.team || !enemy.alive) continue;
    if (getShipRadarMode(enemy) === 'OFF') continue;
    const dx = enemy.x - s.x;
    const distM = Math.abs(dx) * PX_TO_M;
    if (distM > enemy.def.maxRadarM * 1.15) continue;
    const isLock = enemy.radarTarget === s;
    const bearingWorld = Math.atan2(enemy.y - s.y, dx);
    // Map world bearing to ship-relative azimuth (0 = right/ahead)
    const relBearing = wrapAngle(bearingWorld - (s.facing === 1 ? 0 : Math.PI));
    s.rwrContacts.push({
      relBearing,
      distNorm: clamp(distM / 14000, 0.22, 0.92),
      code: enemy.def.code,
      status: isLock ? 'LOCK' : 'SCAN'
    });
    s.rwrState = Math.max(s.rwrState, isLock ? 2 : 1);
  }

  for (const m of state.missiles) {
    if (m.team === s.team) continue;
    if (m.target === s && !m.lostLock) {
      const distPx = Math.hypot(m.x - s.x, m.y - s.y);
      const bearingWorld = Math.atan2(m.y - s.y, m.x - s.x);
      const relBearing = wrapAngle(bearingWorld - (s.facing === 1 ? 0 : Math.PI));
      s.rwrContacts.push({
        relBearing,
        distNorm: clamp((distPx * PX_TO_M) / 7000, 0.18, 0.9),
        code: 'M',
        status: 'MSL'
      });
      s.rwrState = 3;
    }
  }

  for (const t of state.torpedoes) {
    if (t.team === s.team || !t.alive) continue;
    const distPx = Math.hypot(t.x - s.x, t.y - s.y);
    if (distPx < 2400 && (t.target === s || Math.sign(t.vx) === Math.sign(s.x - t.x))) {
      const bearingWorld = Math.atan2(t.y - s.y, t.x - s.x);
      const relBearing = wrapAngle(bearingWorld - (s.facing === 1 ? 0 : Math.PI));
      s.rwrContacts.push({
        relBearing,
        distNorm: clamp((distPx * PX_TO_M) / 3000, 0.18, 0.9),
        code: 'T',
        status: 'MSL'
      });
      s.rwrState = 3;
      s.torpWarning = true;
    }
  }
}

// =========================================================================
// SHIP WEAPON SYSTEMS: NEXT-GEN HE CANNON, CIWS GATLING, ASM MISSILES, TORPEDOES
// =========================================================================
export function fireShipCannon(s) {
  if (!s || !s.alive || s.shellAmmo <= 0 || s.shellCooldown > 0) return false;

  const isOp = Boolean(s.isPlayer && s.isOverpowered);
  const burst = isOp ? 5 : s.def.shellBurst;
  const cdScale = isOp ? 0.35 : (1.5 - 0.5 * s.comp.weapons);
  s.shellCooldown = s.def.shellCooldown * cdScale;
  if (!isOp) s.shellAmmo = Math.max(0, s.shellAmmo - burst);
  else s.shellAmmo = 9999;

  const muzzleX = s.x + s.facing * (s.hullW * 0.28);
  const muzzleY = s.y - s.hullH * 0.62;
  const speed = isOp ? 1150 : s.def.shellSpeed;

  for (let i = 0; i < burst; i++) {
    const spread = burst > 1 ? ((i - (burst - 1) / 2) * 0.024) : 0;
    const jitter = (Math.random() - 0.5) * 0.012;
    const ang = s.aimAngle + spread + jitter;
    state.shells.push({
      team: s.team,
      owner: s,
      isArtillery: Boolean(s.def.isNavalArtillery),
      x: muzzleX + Math.cos(ang) * 18,
      y: muzzleY + Math.sin(ang) * 18,
      vx: s.vx * 0.25 + Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      dmg: isOp ? Math.max(140, s.def.shellDmg) : s.def.shellDmg,
      splash: isOp ? Math.max(128, s.def.shellSplash) : s.def.shellSplash,
      isHyper: isOp,
      life: s.def.isNavalArtillery ? 24.0 : 14.0
    });
  }

  for (let k = 0; k < (isOp ? 14 : 8); k++) {
    state.particles.push({
      x: muzzleX + Math.cos(s.aimAngle) * 16,
      y: muzzleY + Math.sin(s.aimAngle) * 16,
      vx: Math.cos(s.aimAngle) * (90 + Math.random() * 140) + (Math.random() - 0.5) * 60,
      vy: Math.sin(s.aimAngle) * (90 + Math.random() * 140) - Math.random() * 40,
      size: 5 + Math.random() * 4,
      color: isOp ? (k % 2 === 0 ? '#38bdf8' : '#fef08a') : (k % 2 === 0 ? '#fb923c' : '#e2e8f0'),
      life: 0.25 + Math.random() * 0.2,
      maxLife: 0.45
    });
  }

  if (state.gameState === 'PLAYING' && (s.isPlayer || Math.hypot(s.x - state.cam.x, s.y - state.cam.y) < 2200)) {
    audio.playNavalCannon(burst >= 2 || s.def.shellDmg >= 55 || isOp);
    if (s.isPlayer) state.cam.shake = Math.max(state.cam.shake, isOp ? 6 : 3.2);
  }
  return true;
}

export function fireShipGatling(s, overrideAngle = null) {
  if (!s || !s.alive || s.gatlingAmmo <= 0 || s.gatlingCooldown > 0) return false;
  const isOp = Boolean(s.isPlayer && s.isOverpowered);
  s.gatlingCooldown = isOp ? 0.025 : s.def.gatlingCooldown;
  if (!isOp) s.gatlingAmmo--;
  else s.gatlingAmmo = 9999;

  const muzzleX = s.x - s.facing * (s.hullW * 0.14);
  const muzzleY = s.y - s.hullH * 0.82;
  const baseAng = overrideAngle !== null ? overrideAngle : s.aimAngle;
  const streamCount = isOp ? 3 : 1;

  for (let k = 0; k < streamCount; k++) {
    const spread = (Math.random() - 0.5) * 0.055 + (k - (streamCount - 1) / 2) * 0.03;
    const ang = baseAng + spread;
    const bulletSpeed = isOp ? 1480 : 1080;
    state.bullets.push({
      team: s.team,
      owner: s,
      x: muzzleX,
      y: muzzleY,
      vx: s.vx * 0.2 + Math.cos(ang) * bulletSpeed,
      vy: Math.sin(ang) * bulletSpeed,
      life: 1.55,
      dmg: isOp ? 26 : 9,
      isHyper: isOp,
      isCiws: true
    });
  }

  state.particles.push({
    x: muzzleX,
    y: muzzleY,
    vx: 0,
    vy: -12,
    size: 5,
    color: isOp ? '#38bdf8' : '#fef08a',
    life: 0.05,
    maxLife: 0.05
  });

  if (state.gameState === 'PLAYING' && (s.isPlayer || Math.hypot(s.x - state.cam.x, s.y - state.cam.y) < 1200)) {
    audio.playCannon();
  }
  return true;
}

export function fireShipMissile(s) {
  if (!s || !s.alive || s.asmCooldown > 0) return false;
  const isOp = Boolean(s.isPlayer && s.isOverpowered);

  if (isOp) {
    const hostiles = state.ships
      .filter((o) => o !== s && o.team !== s.team && o.alive)
      .sort((a, b) => Math.abs(a.x - s.x) - Math.abs(b.x - s.x));
    const targetPool = hostiles.length > 0 ? hostiles : (s.radarTarget && s.radarTarget.alive ? [s.radarTarget] : []);
    if (targetPool.length === 0) {
      pushEventToast('NO HOSTILE WARSHIPS IN OCEAN!', 'text-emerald-300 border-emerald-400');
      return false;
    }

    s.asmAmmo = 99;
    s.asmCooldown = 0.28;
    for (let k = 0; k < 4; k++) {
      const assigned = targetPool[k % targetPool.length];
      state.missiles.push({
        id: state.nextEntityId++,
        type: 'ASM',
        isHyper: true,
        activeRadar: true,
        team: s.team,
        shooter: s,
        target: assigned,
        x: s.x + (k - 1.5) * 14,
        y: s.y - s.hullH * 0.7,
        vx: (k - 1.5) * 35,
        vy: -320,
        angle: -Math.PI / 2,
        speed: 440,
        maxSpeed: 1380,
        accel: 860,
        turnRate: 7.5,
        vlsTimer: 0.28 + k * 0.04,
        life: 16.0,
        lostLock: false,
        smokeAcc: 0
      });
    }
    audio.playMissileLaunch(true);
    pushEventToast('⚡ 4x HYPER ASM-84X SWARM LAUNCHED! ⚡', 'text-yellow-300 border-yellow-400');
    return true;
  }

  if (s.asmAmmo <= 0) {
    if (s.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast('OUT OF ANTI-SHIP MISSILES!', 'text-rose-300 border-rose-400');
    }
    return false;
  }
  if (!s.radarTarget || !s.radarTarget.alive) {
    if (s.isPlayer) {
      audio.beep(240, 0.09, 0.04, 'sawtooth');
      pushEventToast('LOCK TARGET WITH RADAR [R] BEFORE FIRING ASM!', 'text-emerald-300 border-emerald-400');
    }
    return false;
  }

  s.asmAmmo--;
  s.asmCooldown = 0.85;
  state.missiles.push({
    id: state.nextEntityId++,
    type: 'ASM',
    isHyper: false,
    activeRadar: true,
    team: s.team,
    shooter: s,
    target: s.radarTarget,
    x: s.x + s.facing * 12,
    y: s.y - s.hullH * 0.72,
    vx: s.vx * 0.2,
    vy: -280,
    angle: -Math.PI / 2,
    speed: 340,
    maxSpeed: 880,
    accel: 460,
    turnRate: 4.5,
    vlsTimer: 0.42,
    life: 16.0,
    lostLock: false,
    smokeAcc: 0
  });

  if (state.gameState === 'PLAYING' && (s.isPlayer || Math.hypot(s.x - state.cam.x, s.y - state.cam.y) < 2200)) {
    audio.playMissileLaunch(true);
  }
  if (s.isPlayer) {
    pushEventToast('VLS AWAY! ASM-84 HARPOON LAUNCHED!', 'text-emerald-300 border-emerald-400');
  }
  return true;
}

export function fireShipTorpedo(s) {
  if (!s || !s.alive || s.torpCooldown > 0) return false;
  const isOp = Boolean(s.isPlayer && s.isOverpowered);

  if (!isOp && s.torpAmmo <= 0) {
    if (s.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast('OUT OF MK-48 TORPEDOES!', 'text-rose-300 border-rose-400');
    }
    return false;
  }

  const targetDir = (s.radarTarget && s.radarTarget.alive)
    ? (s.radarTarget.x >= s.x ? 1 : -1)
    : s.facing;

  const count = isOp ? 4 : 1;
  if (isOp) {
    s.torpAmmo = 99;
    s.torpCooldown = 0.35;
  } else {
    s.torpAmmo--;
    s.torpCooldown = 1.1;
  }

  for (let k = 0; k < count; k++) {
    const depthOffset = 22 + k * 14;
    const launchY = s.isSubmarine ? Math.max(SEA_SURFACE_Y + 18, s.y + 4) : (SEA_SURFACE_Y + depthOffset);
    const subBoost = Boolean(s.isSubmarine);
    const torpSpeed = isOp ? 620 : (subBoost ? 430 : 245);
    state.torpedoes.push({
      id: state.nextEntityId++,
      team: s.team,
      shooter: s,
      target: (s.radarTarget && s.radarTarget.entityType === 'ship' && s.radarTarget.alive) ? s.radarTarget : null,
      isSubTorp: subBoost,
      x: s.x + targetDir * (s.hullW * 0.35 + k * 12),
      y: launchY,
      vx: targetDir * (torpSpeed - 10),
      vy: 0,
      speed: torpSpeed,
      dmg: isOp ? 300 : (subBoost ? 175 : 145),
      isHyper: isOp,
      life: isOp ? 24.0 : 22.0,
      alive: true,
      decoyed: false,
      bubbleAcc: 0
    });
  }

  if (state.gameState === 'PLAYING' && (s.isPlayer || Math.hypot(s.x - state.cam.x, s.y - state.cam.y) < 1800)) {
    audio.playTorpedoLaunch();
  }
  if (s.isPlayer) {
    pushEventToast(
      isOp ? '⚡ 4x SUPERCAVITATING HYPER-TORPEDOES IN WATER! ⚡' : 'TORPEDO IN THE WATER! [MK-48 ACOUSTIC]',
      'text-sky-300 border-sky-400'
    );
  }
  return true;
}

export function fireSubmarineTVMissile(s) {
  if (!s || !s.alive || !s.isSubmarine || s.asmCooldown > 0) return false;
  // STRICT SURFACE-ONLY LAUNCH RULE for Submarine TV-Guided Missiles!
  if (s.isSubmerged || s.depth > 25) {
    if (s.isPlayer) {
      audio.beep(200, 0.1, 0.05, 'sawtooth');
      pushEventToast('SURFACE SUBMARINE [↑/W] TO LAUNCH TV-GUIDED MISSILE!', 'text-amber-300 border-amber-400');
    }
    return false;
  }
  const isOp = Boolean(s.isPlayer && s.isOverpowered);
  if (!isOp && (s.tvMissileAmmo || 0) <= 0) {
    if (s.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast('OUT OF TV-GUIDED CRUISE MISSILES!', 'text-rose-300 border-rose-400');
    }
    return false;
  }

  if (!isOp) s.tvMissileAmmo--;
  else s.tvMissileAmmo = 99;
  s.asmCooldown = 1.0;

  const initAng = s.facing === 1 ? -0.45 : wrapAngle(Math.PI + 0.45);
  const initMode = TV_MISSILE_SPEED_MODES[1]; // CRUISE (MED) default — switchable to PRECISION or SUPERSONIC mid-flight!
  const m = {
    id: state.nextEntityId++,
    type: 'TV_MSL',
    isHyper: isOp,
    isPlayerGuided: Boolean(s.isPlayer),
    speedModeIdx: 1,
    speedMode: initMode.id,
    team: s.team,
    shooter: s,
    target: s.radarTarget && s.radarTarget.alive ? s.radarTarget : null,
    x: s.x + s.facing * 16,
    y: SEA_SURFACE_Y - 26,
    vx: Math.cos(initAng) * initMode.speed,
    vy: Math.sin(initAng) * initMode.speed,
    angle: initAng,
    speed: initMode.speed,
    maxSpeed: initMode.maxSpeed,
    accel: 560,
    turnRate: initMode.turnRate,
    dmg: isOp ? 360 : 235,
    splash: isOp ? 150 : 105,
    life: 16.0,
    lostLock: false,
    smokeAcc: 0
  };
  state.missiles.push(m);
  if (s.isPlayer) {
    state.activeGuidedMissile = m;
    audio.playMissileLaunch(true);
    pushEventToast(`📺 TV-GUIDED MISSILE LAUNCHED (${initMode.label}) — ↑↓←→ STEER • [Q/SPC/1-3] CHANGE SPEED! (${s.tvMissileAmmo} LEFT)`, 'text-emerald-300 border-emerald-400');
  }
  return true;
}

export function fireSuborbitalMissile(shooter) {
  if (!shooter || !shooter.alive || (shooter.suborbitalCooldown || 0) > 0) return false;
  if (shooter.isPlayer && state.activeGuidedMissile && state.activeGuidedMissile.life > 0 && state.activeGuidedMissile.shooter === shooter) {
    return false;
  }
  const isOp = Boolean(shooter.isPlayer && shooter.isOverpowered);
  if (!isOp && (shooter.suborbitalAmmo || 0) <= 0) {
    if (shooter.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast('OUT OF SUBORBITAL BALLISTIC MISSILES!', 'text-rose-300 border-rose-400');
    }
    return false;
  }

  if (!isOp) shooter.suborbitalAmmo--;
  else shooter.suborbitalAmmo = 99;
  shooter.suborbitalCooldown = 1.4;

  const target = (shooter.radarTarget && shooter.radarTarget.alive) ? shooter.radarTarget : null;
  const launchDir = target
    ? (Math.sign(target.x - shooter.x) || shooter.facing || 1)
    : (shooter.facing || 1);
  const launchAng = -Math.PI / 2 + launchDir * 0.22;
  const initMode = TV_MISSILE_SPEED_MODES[1];
  const launchX = shooter.x + launchDir * 10;
  const launchY = shooter.isSubmarine ? (shooter.y - 16) : (shooter.y - (shooter.hullH || 34) * 0.78);

  const m = {
    id: state.nextEntityId++,
    type: 'SUBORBITAL_MSL',
    suborbitalPhase: 'BOOST',
    boostTimer: SUBORBITAL_BOOST_SEC,
    boostDuration: SUBORBITAL_BOOST_SEC,
    controlReady: false,
    launchDir,
    wasSubmerged: Boolean(shooter.isSubmarine && shooter.isSubmerged),
    breachedSurface: !Boolean(shooter.isSubmarine && shooter.isSubmerged),
    isHyper: isOp,
    isPlayerGuided: Boolean(shooter.isPlayer),
    speedModeIdx: 1,
    speedMode: initMode.id,
    team: shooter.team,
    shooter,
    target,
    x: launchX,
    y: launchY,
    vx: Math.cos(launchAng) * 620,
    vy: Math.sin(launchAng) * 620,
    angle: launchAng,
    speed: 620,
    boostMaxSpeed: 980,
    maxSpeed: 980,
    accel: 420,
    turnRate: 3.4,
    dmg: isOp ? 520 : 340,
    splash: isOp ? 280 : 210,
    life: 24.0,
    lostLock: false,
    smokeAcc: 0
  };
  state.missiles.push(m);

  for (let k = 0; k < 16; k++) {
    state.particles.push({
      x: launchX + (Math.random() - 0.5) * 18,
      y: launchY + (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * 90,
      vy: -40 - Math.random() * 120,
      size: 5 + Math.random() * 6,
      color: k % 2 === 0 ? '#fb923c' : '#fef08a',
      life: 0.45 + Math.random() * 0.3,
      maxLife: 0.75
    });
  }

  if (shooter.isPlayer) {
    state.activeGuidedMissile = m;
    audio.playMissileLaunch(true);
    pushEventToast(
      `🚀 SUBORBITAL MISSILE LAUNCHED! 3.0s BOOST → RE-ENTRY CONTROL (${shooter.suborbitalAmmo} LEFT)`,
      'text-amber-300 border-amber-400'
    );
  }
  return true;
}

export function fireShipSecondary(s, forcedType = null) {
  if (!s || !s.alive) return false;
  if (forcedType === 'SUBORBITAL') return fireSuborbitalMissile(s);
  if (s.isSubmarine) {
    const type = forcedType === 'ASM' ? 'TV' : (forcedType || s.activeWeapon);
    if (type === 'SUBORBITAL') return fireSuborbitalMissile(s);
    if (type === 'TORP') return fireShipTorpedo(s);
    return fireSubmarineTVMissile(s);
  }
  const type = forcedType || s.activeWeapon;
  if (type === 'SUBORBITAL') return fireSuborbitalMissile(s);
  if (type === 'TORP') return fireShipTorpedo(s);
  return fireShipMissile(s);
}

export { DEEP_SEA_RADAR_MAX_M, SUBMERGED_VISIBILITY_RATIO };

export function deployShipCountermeasures(s) {
  if (!s || !s.alive || s.cmAmmo <= 0 || s.cmCooldown > 0) return;
  const isOp = Boolean(s.isPlayer && s.isOverpowered);
  const burst = isOp ? 4 : 1;

  if (isOp) {
    s.cmAmmo = 99;
    s.cmCooldown = 0.18;
  } else {
    s.cmAmmo--;
    s.cmCooldown = 0.45;
  }

  for (let b = 0; b < burst; b++) {
    // Aerial naval chaff cloud above ship
    state.countermeasures.push({
      type: 'chaff',
      team: s.team,
      owner: s,
      x: s.x + (b - (burst - 1) / 2) * 34 + (Math.random() - 0.5) * 24,
      y: s.y - 68 - Math.random() * 45,
      vx: (Math.random() - 0.5) * 30,
      vy: 8,
      radius: isOp ? 46 : 32,
      life: 5.0,
      maxLife: 5.0,
      alive: true
    });

    // Underwater Nixie Acoustic Decoy against torpedoes
    state.countermeasures.push({
      type: 'nixie',
      team: s.team,
      owner: s,
      x: s.x - s.facing * (45 + b * 24),
      y: SEA_SURFACE_Y + 34 + b * 8,
      vx: -s.facing * 45,
      vy: 0,
      radius: isOp ? 48 : 34,
      life: 6.0,
      maxLife: 6.0,
      alive: true
    });
  }

  if (isOp) {
    for (const m of state.missiles) {
      if (m.team !== s.team && m.target === s) m.lostLock = true;
    }
    for (const t of state.torpedoes) {
      if (t.team !== s.team && Math.abs(t.x - s.x) < 1600) {
        t.decoyed = true;
        t.target = null;
      }
    }
  }

  // Chaff breaks non-PD radar locks
  for (const enemy of state.ships) {
    if (enemy.team === s.team || !enemy.alive) continue;
    if (enemy.radarTarget === s) {
      const emode = getShipRadarMode(enemy);
      if (Math.random() < (emode === 'PD' ? 0.16 : 0.65)) {
        enemy.radarTarget = null;
      }
    }
  }

  if (state.gameState === 'PLAYING' && (s.isPlayer || Math.hypot(s.x - state.cam.x, s.y - state.cam.y) < 1500)) {
    audio.playFlarePop();
  }
  if (s.isPlayer) {
    pushEventToast('CHAFF & ACOUSTIC TORPEDO DECOY DEPLOYED!', 'text-sky-300 border-sky-400');
  }
}

// =========================================================================
// CARRIER BOMBER ORDNANCE: LGB / NAVAL BOMBS, ANTI-SHIP MISSILES & AIR TORPEDOES
// =========================================================================
export function findLaserDesignatedGroundTarget(p) {
  if (!p) return null;
  if (p.radarTarget && p.radarTarget.alive && p.radarTarget.team !== p.team && (p.radarTarget.entityType === 'groundTarget' || p.radarTarget.entityType === 'tank')) {
    return p.radarTarget;
  }
  const approxX = p.x + p.vx * 1.4;
  let best = null;
  let bestDist = 1100;
  for (const gt of state.groundTargets) {
    if (!gt.alive || gt.team === p.team) continue;
    const d = Math.abs(gt.x - approxX);
    if (d < bestDist) {
      bestDist = d;
      best = gt;
    }
  }
  if (!best) {
    for (const t of state.tanks) {
      if (!t.alive || t.team === p.team) continue;
      const d = Math.abs(t.x - approxX);
      if (d < bestDist) {
        bestDist = d;
        best = t;
      }
    }
  }
  return best;
}

export function dropBomberBomb(p) {
  if (!p || !p.alive || p.abandoned || p.onGround || p.bombCooldown > 0) return false;
  if (p.bombAmmo <= 0) {
    if (p.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast(
        state.theater === 'GROUND'
          ? 'OUT OF LASER-GUIDED BOMBS! LAND ON BLUE RUNWAY TO RELOAD!'
          : 'OUT OF BOMBS! LAND ON BLUE CARRIER TO RELOAD!',
        'text-amber-300 border-amber-400'
      );
    }
    return false;
  }

  const isLgb = state.theater === 'GROUND' || state.selectedMode === 'ground_convoy' || state.selectedMode === 'ground_base' || state.theater === 'COMBINED';
  const laserTarget = isLgb ? findLaserDesignatedGroundTarget(p) : null;

  p.bombAmmo--;
  p.bombCooldown = 0.42;
  state.bombs.push({
    id: state.nextEntityId++,
    team: p.team,
    owner: p,
    x: p.x,
    y: p.y + 8,
    vx: p.vx * 0.96,
    vy: Math.max(p.vy, 25),
    dmg: p.def.bombDmg || 155,
    splash: p.def.bombSplash || 95,
    isLaserGuided: isLgb,
    laserTarget,
    life: 16.0
  });

  if (state.gameState === 'PLAYING' && p.isPlayer) {
    audio.playBombDrop();
    if (p.bombAmmo === 0) {
      pushEventToast(
        state.theater === 'GROUND'
          ? 'LGB BAY EMPTY — RTB TO BLUE RUNWAY FOR RELOAD!'
          : 'BOMB BAY EMPTY — RTB TO BLUE CARRIER FOR RELOAD!',
        'text-amber-300 border-amber-400'
      );
    } else if (isLgb) {
      pushEventToast(
        laserTarget ? `LGB AWAY — LASER TRACKING ${laserTarget.callsign}! (${p.bombAmmo} LEFT)` : `LGB AWAY! (${p.bombAmmo} LEFT)`,
        'text-emerald-300 border-emerald-400'
      );
    } else {
      pushEventToast(`BOMB AWAY! (${p.bombAmmo} LEFT)`, 'text-orange-300 border-orange-400');
    }
  }
  return true;
}

export function fireBomberASM(p) {
  if (!p || !p.alive || p.abandoned || p.onGround || p.mslCooldown > 0) return false;
  const isFaf = Boolean(p.def && p.def.isFireAndForget);
  if ((p.asmAmmo || 0) <= 0) {
    if (p.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast(
        isFaf ? 'OUT OF FIRE-AND-FORGET MISSILES!' : 'OUT OF ANTI-SHIP MISSILES — LAND ON CARRIER TO REARM!',
        'text-rose-300 border-rose-400'
      );
    }
    return false;
  }

  let target = (p.radarTarget && p.radarTarget.alive && p.radarTarget.team !== p.team) ? p.radarTarget : null;
  if (!target) {
    const dir = Math.cos(p.angle) >= 0 ? 1 : -1;
    const pool = [
      ...state.ships.filter((s) => s.alive && s.team !== p.team && !s.isSubmerged),
      ...(isFaf ? state.planes.filter((o) => o !== p && o.alive && !o.abandoned && o.team !== p.team && !o.stealthActive) : []),
      ...(isFaf ? state.helicopters.filter((h) => h.alive && h.team !== p.team) : [])
    ];
    target = pool
      .filter((o) => Math.sign(o.x - p.x) === dir || Math.abs(o.x - p.x) < 1600)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0] ||
      pool.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0] ||
      null;
  }

  if (!target) {
    if (p.isPlayer) {
      audio.beep(240, 0.09, 0.04, 'sawtooth');
      pushEventToast(isFaf ? 'NO HOSTILE TARGET IN SECTOR!' : 'NO ENEMY SHIP DETECTED FOR ASM-84!', 'text-amber-300 border-amber-400');
    }
    return false;
  }

  p.asmAmmo--;
  p.mslCooldown = isFaf ? 0.35 : 0.65;
  state.missiles.push({
    id: state.nextEntityId++,
    type: 'ASM',
    isHyper: Boolean(p.isOverpowered),
    isFireAndForget: isFaf,
    activeRadar: true,
    team: p.team,
    shooter: p,
    target,
    x: p.x + Math.cos(p.angle) * 20,
    y: p.y + 10,
    vx: p.vx + Math.cos(p.angle) * (isFaf ? 260 : 180),
    vy: isFaf ? (p.vy + Math.sin(p.angle) * 260) : Math.max(40, p.vy + 40),
    angle: p.angle,
    speed: Math.max(p.speed + (isFaf ? 260 : 180), isFaf ? 640 : 520),
    maxSpeed: isFaf ? 1140 : 900,
    accel: isFaf ? 660 : 460,
    turnRate: isFaf ? 6.5 : 4.8,
    dmg: isFaf ? 185 : 130,
    vlsTimer: isFaf ? 0.06 : 0.16,
    life: 16.0,
    lostLock: false,
    smokeAcc: 0
  });

  if (state.gameState === 'PLAYING' && p.isPlayer) {
    audio.playMissileLaunch(true);
    pushEventToast(
      isFaf
        ? `👻 FIRE-AND-FORGET MISSILE AWAY AT ${target.callsign || 'HOSTILE'}! (${p.asmAmmo} LEFT)`
        : `ASM-84 HARPOON LAUNCHED AT ${target.callsign}! (${p.asmAmmo} LEFT)`,
      isFaf ? 'text-cyan-300 border-cyan-400' : 'text-emerald-300 border-emerald-400'
    );
  }
  return true;
}

export function dropBomberTorpedo(p) {
  if (!p || !p.alive || p.abandoned || p.onGround || p.mslCooldown > 0) return false;
  if ((p.torpAmmo || 0) <= 0) {
    if (p.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast('OUT OF AIR-DROPPED TORPEDOES — LAND ON CARRIER TO REARM!', 'text-rose-300 border-rose-400');
    }
    return false;
  }

  const targetDir = Math.cos(p.angle) >= 0 ? 1 : -1;
  const targetShip = (p.radarTarget && p.radarTarget.entityType === 'ship' && p.radarTarget.alive)
    ? p.radarTarget
    : state.ships
      .filter((s) => s.alive && s.team !== p.team)
      .sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0] || null;

  p.torpAmmo--;
  p.mslCooldown = 0.65;
  state.torpedoes.push({
    id: state.nextEntityId++,
    team: p.team,
    shooter: p,
    target: targetShip,
    inAir: true,
    x: p.x,
    y: p.y + 10,
    vx: p.vx * 0.72 + targetDir * 60,
    vy: Math.max(p.vy, 35),
    speed: 265,
    dmg: 220,
    isHyper: Boolean(p.isOverpowered),
    life: 24.0,
    alive: true,
    decoyed: false,
    bubbleAcc: 0
  });

  if (state.gameState === 'PLAYING' && p.isPlayer) {
    audio.playTorpedoLaunch();
    pushEventToast(`AIR-DROPPED MK-48 TORPEDO RELEASED! (${p.torpAmmo} LEFT)`, 'text-sky-300 border-sky-400');
  }
  return true;
}
