// Helicopter entities, hover/cyclic flight physics, weapons, AI, 6 Helicopter modes, 4-step Heli Academy, and renderer/HUD.
import { WORLD_W, WORLD_H, PX_TO_M, SUN_POS, RADAR_RANGES, wrapAngle, clamp } from './constants.js';
import { GROUND_BASE_Y, GROUND_BLUE_BASE, getGroundTerrainY, groundTerrainHeights } from './groundConstants.js';
import { HELI_DEFS, HELI_FFA_CALLSIGNS, getHeliDef } from './heliConstants.js';
import { HELI_SPRITE_CACHE, CLOUDS } from './sprites.js';
import { audio } from './audio.js';
import { state, resetEntities, pushEventToast, recordKillstreakKill, getStrikeDifficultyConfig, updateHullPaperDoll } from './state.js';
import { spawnExplosion, endMatch } from './combat.js';
import { createTank, createGroundTarget } from './groundEntities.js';
import { registerHeliStreakFactory } from './groundCombat.js';
import { drawAirbase } from './renderer.js';
import {
  renderSkyBackdrop,
  renderCelestialSun,
  renderAtmosphericMountains,
  renderClouds,
  renderTerrainShadingOverlay,
  renderEntityShadowsAndReflections,
  renderDynamicWorldLighting,
  renderScreenPostFX
} from './graphics.js';

const HELI_FFA_PALETTES = ['red', 'emerald', 'purple', 'gold', 'cyan', 'drone'];

export function createHelicopter({
  defId = 'apache',
  team = 'blue',
  paletteKey = null,
  isPlayer = false,
  isDrone = false,
  isOverpowered = false,
  callsign = 'APACHE-1',
  x = 2800,
  y = null,
  facing = null
}) {
  const def = getHeliDef(defId);
  // STRICT PLAYER-ONLY OP GUARANTEE: AI helicopters can NEVER be Overpowered!
  const opMode = Boolean(isPlayer && (isOverpowered || state.selectedMode === 'heli_overpowered'));
  const standardEnemyInOp = Boolean(!isPlayer && team !== 'blue' && state.selectedMode === 'heli_overpowered');
  const dir = facing !== null ? facing : (team === 'blue' ? 1 : (x > WORLD_W / 2 ? -1 : 1));
  const clampedX = clamp(x, 300, WORLD_W - 300);
  const floorY = getGroundTerrainY(clampedX);
  const spawnY = y !== null ? Math.min(y, floorY - 90) : (floorY - 480);
  const totalHp = opMode ? def.hpMax * 6 : def.hpMax;

  const h = {
    id: state.nextEntityId++,
    entityType: 'helicopter',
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
    y: spawnY,
    vx: 0,
    vy: 0,
    facing: dir,
    tilt: 0, // visual nose pitch tilt (-0.28 .. 0.28 rad)
    aimAngle: dir === 1 ? 0.08 : Math.PI - 0.08,
    rotorPhase: Math.random() * 10,
    hullW: def.hullW,
    hullH: def.hullH,

    hp: totalHp,
    hpMax: totalHp,
    comp: {
      radar: 1.0,
      rotors: 1.0,
      engine: 1.0,
      tail: 1.0
    },

    radarModeIdx: 0,
    radarTarget: null,
    activeWeapon: 'ATGM', // 'ATGM' | 'IR'
    rwrState: 0,
    rwrContacts: [],

    gunAmmo: opMode ? 9999 : def.gunMax,
    atgmAmmo: opMode ? 99 : (standardEnemyInOp ? Math.min(2, def.atgmMax) : def.atgmMax),
    irAmmo: opMode ? 99 : (standardEnemyInOp ? Math.min(1, def.irMax) : def.irMax),
    cmAmmo: opMode ? 99 : def.cmMax,

    gunCooldown: 0,
    mslCooldown: 0,
    cmCooldown: 0,
    smokeTimer: 0,
    spawnGrace: 1.8,

    ai: {
      thinkTimer: Math.random() * 0.4,
      target: null,
      desiredAlt: 260 + Math.random() * 320,
      flareReaction: 0
    }
  };

  state.helicopters.push(h);
  return h;
}

// Register Helicopter factory for the 20-killstreak reward in Ground 8v8 Killstreak War!
registerHeliStreakFactory(createHelicopter);

export function getHeliRadarMode(h) {
  if (!h) return 'OFF';
  if (h.comp.radar < 0.22 && !h.isOverpowered) return 'OFF';
  const modes = h.radarModes || h.def.radarModes;
  return modes[h.radarModeIdx] || 'SRC';
}

export function cycleHeliRadarMode() {
  const h = state.playerHeli;
  if (!h || !h.alive) return;
  const modes = h.radarModes || h.def.radarModes;
  h.radarModeIdx = (h.radarModeIdx + 1) % modes.length;
  const mode = getHeliRadarMode(h);
  if (mode === 'OFF') h.radarTarget = null;
  audio.beep(880, 0.05, 0.04, 'square');
  pushEventToast(`HELI RADAR: ${mode}`, 'text-emerald-300 border-emerald-400');
}

export function swapHeliWeapon() {
  const h = state.playerHeli;
  if (!h || !h.alive) return;
  h.activeWeapon = h.activeWeapon === 'ATGM' ? 'IR' : 'ATGM';
  audio.beep(580, 0.05, 0.04, 'triangle');
}

export function evaluateHeliRadarDetection(scanner, target) {
  if (!scanner || !scanner.alive || !target || !target.alive) return { detected: false, reason: 'DEAD' };
  if (target.stealthActive) return { detected: false, reason: 'STEALTH' };
  const mode = getHeliRadarMode(scanner);
  if (mode === 'OFF') return { detected: false, reason: 'OFF' };
  const dx = target.x - scanner.x;
  const dy = target.y - scanner.y;
  const distM = Math.hypot(dx, dy) * PX_TO_M;
  const maxM = scanner.isOverpowered ? 16500 : ((mode === 'ACM' ? 5200 : scanner.def.maxRadarM) * (0.45 + 0.55 * scanner.comp.radar));
  if (distM > maxM) return { detected: false, reason: 'RANGE' };
  if (mode === 'ACM' && Math.sign(dx || scanner.facing) !== scanner.facing && Math.abs(dx) > 120) {
    return { detected: false, reason: 'SECTOR' };
  }
  return { detected: true, distM, losAngle: Math.atan2(dy, dx), relX: dx };
}

export function lockOrCycleHeliTarget(h = state.playerHeli) {
  if (!h || !h.alive) return;
  if (getHeliRadarMode(h) === 'OFF') h.radarModeIdx = 0;

  const candidates = [];
  const consider = (list, weight = 1.0) => {
    for (const o of list) {
      if (o === h || !o.alive || o.abandoned || o.team === h.team || o.isSubmerged) continue;
      const res = evaluateHeliRadarDetection(h, o);
      if (res.detected) candidates.push({ target: o, score: res.distM * weight });
    }
  };
  consider(state.helicopters, 0.9);
  consider(state.planes, 0.95);
  consider(state.tanks, 1.0);
  consider(state.groundTargets, 1.05);
  consider(state.ships, 1.05);
  candidates.sort((a, b) => a.score - b.score);

  if (candidates.length === 0) {
    h.radarTarget = null;
    if (h.isPlayer) {
      audio.beep(260, 0.08, 0.04, 'sawtooth');
      pushEventToast('NO RADAR CONTACTS IN HELI RANGE', 'text-slate-300 border-slate-500');
    }
    return;
  }
  const curIdx = candidates.findIndex((c) => c.target === h.radarTarget);
  h.radarTarget = candidates[(curIdx + 1) % candidates.length].target;
  if (h.isPlayer) audio.beep(1180, 0.08, 0.05, 'square');
}

export function updateHeliRWR(h) {
  h.rwrContacts = [];
  h.rwrState = 0;
  if (!h.alive) return;

  for (const enemy of state.helicopters) {
    if (enemy === h || enemy.team === h.team || !enemy.alive) continue;
    if (getHeliRadarMode(enemy) === 'OFF') continue;
    const distM = Math.hypot(enemy.x - h.x, enemy.y - h.y) * PX_TO_M;
    if (distM > enemy.def.maxRadarM * 1.15) continue;
    const isLock = enemy.radarTarget === h;
    const relBearing = wrapAngle(Math.atan2(enemy.y - h.y, enemy.x - h.x) - (h.facing === 1 ? 0 : Math.PI));
    h.rwrContacts.push({ relBearing, distNorm: clamp(distM / 12000, 0.2, 0.92), code: enemy.def.code, status: isLock ? 'LOCK' : 'SCAN' });
    h.rwrState = Math.max(h.rwrState, isLock ? 2 : 1);
  }
  for (const m of state.missiles) {
    if (m.team === h.team || m.target !== h || m.lostLock) continue;
    const distPx = Math.hypot(m.x - h.x, m.y - h.y);
    const relBearing = wrapAngle(Math.atan2(m.y - h.y, m.x - h.x) - (h.facing === 1 ? 0 : Math.PI));
    h.rwrContacts.push({ relBearing, distNorm: clamp((distPx * PX_TO_M) / 5000, 0.16, 0.9), code: 'M', status: 'MSL' });
    h.rwrState = 3;
  }
}

export function fireHeliGun(h, overrideAngle = null) {
  if (!h || !h.alive || h.gunAmmo <= 0 || h.gunCooldown > 0) return false;
  const isOp = Boolean(h.isPlayer && h.isOverpowered);
  h.gunCooldown = isOp ? 0.032 : h.def.gunCooldown;
  if (!isOp) h.gunAmmo--;
  else h.gunAmmo = 9999;

  let ang = overrideAngle !== null ? overrideAngle : h.aimAngle;
  if (overrideAngle === null && h.radarTarget && h.radarTarget.alive && Math.hypot(h.radarTarget.x - h.x, h.radarTarget.y - h.y) < 1600) {
    ang = Math.atan2((h.radarTarget.y - 10) - (h.y + 8), h.radarTarget.x - h.x);
  }
  const muzzleX = h.x + h.facing * 20;
  const muzzleY = h.y + 10;
  const count = isOp ? 5 : 1;
  for (let k = 0; k < count; k++) {
    const spread = (k - (count - 1) / 2) * 0.035 + (Math.random() - 0.5) * 0.025;
    const spd = isOp ? 1480 : 1060;
    state.bullets.push({
      team: h.team,
      owner: h,
      x: muzzleX,
      y: muzzleY,
      vx: h.vx * 0.25 + Math.cos(ang + spread) * spd,
      vy: h.vy * 0.25 + Math.sin(ang + spread) * spd,
      life: 1.6,
      dmg: isOp ? 46 : h.def.gunDmg,
      isHyper: isOp
    });
  }
  if (state.gameState === 'PLAYING' && (h.isPlayer || Math.hypot(h.x - state.cam.x, h.y - state.cam.y) < 1200)) {
    audio.playCannon();
  }
  return true;
}

export function fireHeliMissile(h, forcedType = null) {
  if (!h || !h.alive || h.mslCooldown > 0) return false;
  const isOp = Boolean(h.isPlayer && h.isOverpowered);
  const type = forcedType || h.activeWeapon;

  const airTargets = [
    ...state.helicopters.filter((o) => o !== h && o.alive && o.team !== h.team),
    ...state.planes.filter((p) => p.alive && !p.abandoned && p.team !== h.team)
  ];
  const groundTargets = [
    ...state.tanks.filter((t) => t.alive && t.team !== h.team),
    ...state.groundTargets.filter((g) => g.alive && g.team !== h.team),
    ...state.ships.filter((s) => s.alive && s.team !== h.team && !s.isSubmerged)
  ];
  const allTargets = (type === 'IR' ? [...airTargets, ...groundTargets] : [...groundTargets, ...airTargets])
    .sort((a, b) => Math.hypot(a.x - h.x, a.y - h.y) - Math.hypot(b.x - h.x, b.y - h.y));

  if (isOp) {
    if (allTargets.length === 0) {
      pushEventToast('NO HOSTILES IN SECTOR!', 'text-amber-300 border-amber-400');
      return false;
    }
    h.atgmAmmo = 99;
    h.irAmmo = 99;
    h.mslCooldown = 0.22;
    for (let k = 0; k < 4; k++) {
      const assigned = allTargets[k % allTargets.length];
      const ang = Math.atan2(assigned.y - h.y, assigned.x - h.x);
      state.missiles.push({
        id: state.nextEntityId++,
        type: assigned.entityType === 'tank' || assigned.entityType === 'groundTarget' ? 'ATGM' : (assigned.entityType === 'ship' ? 'ASM' : 'IR'),
        isHyper: true,
        activeRadar: true,
        team: h.team,
        shooter: h,
        target: assigned,
        x: h.x + h.facing * 16,
        y: h.y + 8 + (k - 1.5) * 5,
        vx: Math.cos(ang) * 420,
        vy: Math.sin(ang) * 420,
        angle: ang,
        speed: 520,
        maxSpeed: 1320,
        accel: 820,
        turnRate: 8.5,
        loftTimer: 0.1,
        vlsTimer: 0.08,
        life: 12.0,
        lostLock: false,
        smokeAcc: 0
      });
    }
    audio.playMissileLaunch(true);
    pushEventToast('⚡ 4x HYPER HELLFIRE/STINGER SWARM LAUNCHED! ⚡', 'text-yellow-300 border-yellow-400');
    return true;
  }

  const ammoKey = type === 'IR' ? 'irAmmo' : 'atgmAmmo';
  if ((h[ammoKey] || 0) <= 0) {
    if (h.isPlayer) {
      audio.beep(210, 0.09, 0.04, 'sawtooth');
      pushEventToast(`OUT OF ${type === 'IR' ? 'STINGER IR' : 'HELLFIRE ATGM'} MISSILES!`, 'text-rose-300 border-rose-400');
    }
    return false;
  }

  const target = (h.radarTarget && h.radarTarget.alive) ? h.radarTarget : (allTargets[0] || null);
  if (!target && h.isPlayer) {
    audio.beep(240, 0.09, 0.04, 'sawtooth');
    pushEventToast('LOCK TARGET WITH [R] TO LAUNCH MISSILE!', 'text-amber-300 border-amber-400');
    return false;
  }

  h[ammoKey]--;
  h.mslCooldown = 0.6;
  const mslType = target.entityType === 'ship'
    ? 'ASM'
    : (target.entityType === 'tank' || target.entityType === 'groundTarget' ? 'ATGM' : 'IR');
  const ang = Math.atan2((target.y - 10) - (h.y + 8), target.x - h.x);
  state.missiles.push({
    id: state.nextEntityId++,
    type: mslType,
    isHyper: false,
    team: h.team,
    shooter: h,
    target,
    x: h.x + h.facing * 18,
    y: h.y + 8,
    vx: Math.cos(ang) * 280,
    vy: Math.sin(ang) * 280,
    angle: ang,
    speed: 420,
    maxSpeed: mslType === 'IR' ? 880 : 780,
    accel: 460,
    turnRate: 5.2,
    loftTimer: 0.14,
    vlsTimer: 0.1,
    life: 11.0,
    lostLock: false,
    smokeAcc: 0
  });

  if (state.gameState === 'PLAYING' && (h.isPlayer || Math.hypot(h.x - state.cam.x, h.y - state.cam.y) < 1600)) {
    audio.playMissileLaunch(mslType !== 'IR');
  }
  if (h.isPlayer) {
    pushEventToast(
      mslType === 'IR' ? `STINGER IR AWAY! (${h.irAmmo} LEFT)` : `HELLFIRE ATGM AWAY! (${h.atgmAmmo} LEFT)`,
      'text-orange-300 border-orange-400'
    );
  }
  return true;
}

export function deployHeliFlares(h = state.playerHeli) {
  if (!h || !h.alive || h.cmAmmo <= 0 || h.cmCooldown > 0) return;
  const isOp = Boolean(h.isPlayer && h.isOverpowered);
  if (isOp) { h.cmAmmo = 99; h.cmCooldown = 0.16; }
  else { h.cmAmmo--; h.cmCooldown = 0.35; }

  for (let b = 0; b < (isOp ? 5 : 2); b++) {
    state.countermeasures.push({
      type: 'flare',
      team: h.team,
      owner: h,
      x: h.x - h.facing * 14 + (b - 0.5) * 14,
      y: h.y + 6,
      vx: -h.facing * 85 + (Math.random() - 0.5) * 40,
      vy: 30 + Math.random() * 40,
      life: 3.4,
      maxLife: 3.4,
      alive: true
    });
    state.countermeasures.push({
      type: 'chaff',
      team: h.team,
      owner: h,
      x: h.x - h.facing * 18,
      y: h.y,
      vx: -h.facing * 35,
      vy: 14,
      radius: isOp ? 42 : 28,
      life: 4.5,
      maxLife: 4.5,
      alive: true
    });
  }
  if (isOp) {
    for (const m of state.missiles) {
      if (m.team !== h.team && m.target === h) m.lostLock = true;
    }
  }
  if (state.gameState === 'PLAYING' && (h.isPlayer || Math.hypot(h.x - state.cam.x, h.y - state.cam.y) < 1200)) {
    audio.playFlarePop();
  }
}

export function applyHeliDamage(victim, amount, attacker, hitX, hitY, weaponLabel = 'GUNS') {
  if (!victim || !victim.alive || victim.spawnGrace > 0) return;
  if (victim.isPlayer && victim.isOverpowered) {
    victim.hp -= amount * 0.25;
  } else {
    victim.hp -= amount;
    const sub = amount / victim.hpMax;
    const r = Math.random();
    if (r < 0.25) victim.comp.radar = Math.max(0, victim.comp.radar - sub * 1.2);
    else if (r < 0.55) victim.comp.rotors = Math.max(0, victim.comp.rotors - sub * 1.1);
    else if (r < 0.8) victim.comp.engine = Math.max(0, victim.comp.engine - sub * 1.1);
    else victim.comp.tail = Math.max(0, victim.comp.tail - sub * 1.1);
  }

  for (let i = 0; i < 5; i++) {
    state.particles.push({
      x: hitX !== undefined ? hitX : victim.x,
      y: hitY !== undefined ? hitY : victim.y,
      vx: (Math.random() - 0.5) * 140,
      vy: (Math.random() - 0.5) * 140,
      size: 4,
      color: i % 2 === 0 ? '#fef08a' : '#fb923c',
      life: 0.24,
      maxLife: 0.24
    });
  }
  if (victim.isPlayer && state.gameState === 'PLAYING') state.cam.shake = Math.max(state.cam.shake, 4.5);
  if (victim.hp <= 0) destroyHelicopter(victim, attacker, weaponLabel);
}

export function destroyHelicopter(victim, killer, weaponLabel = 'SHOT DOWN') {
  if (!victim || !victim.alive) return;
  victim.alive = false;
  victim.hp = 0;
  spawnExplosion(victim.x, victim.y, true);

  for (const h of state.helicopters) if (h.radarTarget === victim) h.radarTarget = null;
  for (const p of state.planes) if (p.radarTarget === victim) p.radarTarget = null;
  for (const t of state.tanks) if (t.radarTarget === victim) t.radarTarget = null;

  const creditTeam = killer && killer.team !== victim.team ? killer.team : (victim.team === 'blue' ? 'red' : 'blue');
  if (state.gameState === 'PLAYING') {
    if (state.selectedMode === 'heli_academy') {
      handleHeliAcademyKill(victim, killer, weaponLabel);
    } else if (state.selectedMode === 'heli_ffa' || state.selectedMode === 'combined_ffa') {
      if (killer && killer.isPlayer) {
        state.match.blueScore++;
        pushEventToast(`HELI SPLASH ${victim.callsign} [${weaponLabel}]!`, 'text-purple-300 border-purple-400');
      } else if (killer && !killer.isPlayer) {
        state.match.redScore++;
      }
    } else {
      if (creditTeam === 'blue') state.match.blueScore++;
      else state.match.redScore++;
      if (killer && killer.isPlayer) {
        recordKillstreakKill(killer);
        pushEventToast(`HELI DESTROYED! ${victim.def.name} [${weaponLabel}]`, 'text-amber-300 border-amber-400');
      }
    }

    if (victim.isPlayer) {
      state.match.playerDeaths++;
      if (state.selectedMode === 'heli_strike') {
        state.match.playerLives--;
        if (state.match.playerLives <= 0) {
          endMatch(false, `Gunship lost during Ground Strike! Enemy Units Destroyed: ${state.match.blueScore}.`);
          return;
        }
      }
      state.match.respawnTimer = (state.selectedMode === 'heli_ffa' || state.selectedMode === 'heli_overpowered') ? 1.5 : 2.2;
    }
    checkHeliWinConditions();
  }
}

export function checkHeliWinConditions() {
  if (state.gameState !== 'PLAYING') return;
  if (state.selectedMode === 'heli_dogfight') {
    if (state.match.blueScore >= 12) endMatch(true, `Blue Gunship Squadron won the sky (${state.match.blueScore} - ${state.match.redScore})!`);
    else if (state.match.redScore >= 12) endMatch(false, `Red Gunships captured the airspace (${state.match.redScore} - ${state.match.blueScore}).`);
  } else if (state.selectedMode === 'heli_duel') {
    if (state.match.blueScore >= 3) endMatch(true, `You defeated the Red Ace Gunship (${state.match.blueScore} - ${state.match.redScore})!`);
    else if (state.match.redScore >= 3) endMatch(false, `Red Ace Gunship won the 1v1 Duel (${state.match.redScore} - ${state.match.blueScore}).`);
  }
}

// =========================================================================
// HELICOPTER ACADEMY — 4-LESSON INTERACTIVE GUNSHIP TUTORIAL
// =========================================================================
export function setupHeliAcademyStep(step) {
  state.match.academyStep = step;
  state.helicopters = state.helicopters.filter((h) => h.isPlayer && h.alive);
  state.tanks = [];
  state.missiles = [];
  state.bullets = [];

  const ph = state.playerHeli;
  if (!ph || !ph.alive) return;
  ph.hp = ph.hpMax;
  ph.atgmAmmo = Math.max(ph.atgmAmmo, 6);
  ph.irAmmo = Math.max(ph.irAmmo, 4);
  ph.cmAmmo = Math.max(ph.cmAmmo, 24);

  const banner = typeof document !== 'undefined' ? document.getElementById('academy-banner') : null;
  if (banner) banner.classList.remove('hidden');

  if (step === 1) {
    if (banner) banner.innerHTML = `<b class="text-amber-300">HELI LESSON 1/4 — HOVER &amp; RADAR LOCK:</b> Use <b>↑/↓ (W/S)</b> Collective &amp; <b>←/→ (A/D)</b> Cyclic to hover, then press <b class="text-emerald-300">[R]</b> to lock the Orange Target Helicopter!`;
    createHelicopter({ defId: 'viper_heli', team: 'red', paletteKey: 'drone', isDrone: true, callsign: 'DRONE-H1', x: clamp(ph.x + 1500, 1800, WORLD_W - 1800), y: GROUND_BASE_Y - 520, facing: -1 });
  } else if (step === 2) {
    if (banner) banner.innerHTML = `<b class="text-amber-300">HELI LESSON 2/4 — HELLFIRE ATGM GROUND STRIKE:</b> Lock the Enemy Drone Tank below with <b class="text-emerald-300">[R]</b> and fire a <b>Hellfire ATGM [X]</b>!`;
    const dt = createTank({ defId: 'bradley', team: 'red', paletteKey: 'drone', isDrone: true, callsign: 'DRONE-TANK', x: clamp(ph.x + 1350, 1800, WORLD_W - 1800), facing: -1 });
    dt.hp = 120;
    dt.hpMax = 120;
  } else if (step === 3) {
    if (banner) banner.innerHTML = `<b class="text-amber-300">HELI LESSON 3/4 — AIR-TO-AIR STINGER IR &amp; CHAIN GUN:</b> Press <b class="text-amber-300">[Q]</b> to swap to <b>STINGER IR</b>, lock the Drone Heli with <b class="text-emerald-300">[R]</b>, and splash it with <b class="text-orange-300">[X]</b> or <b>[SPACE]</b>!`;
    const dh = createHelicopter({ defId: 'ka52', team: 'red', paletteKey: 'drone', isDrone: true, callsign: 'DRONE-H2', x: clamp(ph.x + 1550, 1800, WORLD_W - 1800), y: GROUND_BASE_Y - 560, facing: -1 });
    dh.hp = 110;
    dh.hpMax = 110;
  } else if (step === 4) {
    if (banner) banner.innerHTML = `<b class="text-amber-300">HELI LESSON 4/4 — FLARES &amp; GUNSHIP DUEL:</b> A Red Hind is hunting you! Pop <b class="text-sky-300">Flares [F]</b> to spoof missiles and win the gunship duel!`;
    const agg = createHelicopter({ defId: 'hind', team: 'red', isDrone: false, callsign: 'AGGRESSOR-H', x: clamp(ph.x + 1900, 1800, WORLD_W - 1800), y: GROUND_BASE_Y - 560, facing: -1 });
    agg.hp = 175;
    agg.hpMax = 175;
  }
}

export function handleHeliAcademyKill(victim, killer, weaponLabel) {
  if (victim.team !== 'red') return;
  if (state.match.academyStep === 1) {
    pushEventToast('LOCK TARGET WITH [R] BEFORE DESTROYING IT!', 'text-amber-300 border-amber-400');
    setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'heli_academy') setupHeliAcademyStep(1); }, 1000);
  } else if (state.match.academyStep === 3) {
    pushEventToast('AIR-TO-AIR HELI SPLASH!', 'text-emerald-300 border-emerald-400');
    setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'heli_academy') setupHeliAcademyStep(4); }, 1100);
  } else if (state.match.academyStep === 4) {
    endMatch(true, 'Congratulations! You graduated from Helicopter Academy — Hover Flight, Hellfire ATGMs, Stinger IR & Flares!');
  }
}

// =========================================================================
// HELICOPTER PHYSICS & AI
// =========================================================================
function updateHeliAI(h, dt) {
  if (h.isDrone) {
    const floorY = getGroundTerrainY(h.x);
    if (h.x > WORLD_W - 2200) h.facing = -1;
    else if (h.x < 2200) h.facing = 1;
    h.vx += (h.facing * 95 - h.vx) * Math.min(1, 2.0 * dt);
    h.vy += ((floorY - 460 - h.y) * 1.4 - h.vy) * Math.min(1, 3.0 * dt);
    return;
  }

  const ai = h.ai;
  ai.thinkTimer -= dt;
  const inbound = state.missiles.find((m) => m.team !== h.team && m.target === h && !m.lostLock && Math.hypot(m.x - h.x, m.y - h.y) < 1050);
  if (inbound) {
    ai.flareReaction -= dt;
    if (ai.flareReaction <= 0 && h.cmAmmo > 0) {
      ai.flareReaction = 1.0 + Math.random() * 0.8;
      deployHeliFlares(h);
    }
  }

  if (ai.thinkTimer <= 0 || !ai.target || !ai.target.alive) {
    ai.thinkTimer = 0.45 + Math.random() * 0.4;
    const foes = [
      ...state.helicopters.filter((o) => o !== h && o.alive && o.team !== h.team),
      ...state.tanks.filter((t) => t.alive && t.team !== h.team),
      ...state.planes.filter((p) => p.alive && !p.abandoned && p.team !== h.team),
      ...state.ships.filter((s) => s.alive && s.team !== h.team && !s.isSubmerged)
    ].sort((a, b) => Math.hypot(a.x - h.x, a.y - h.y) - Math.hypot(b.x - h.x, b.y - h.y));
    ai.target = foes[0] || null;
    if (ai.target) h.radarTarget = ai.target;
  }

  const floorY = getGroundTerrainY(h.x);
  if (ai.target && ai.target.alive) {
    const t = ai.target;
    const dx = t.x - h.x;
    const dist = Math.hypot(dx, t.y - h.y);
    h.facing = dx >= 0 ? 1 : -1;
    const desiredXDist = 920;
    const targetVx = Math.abs(dx) > desiredXDist + 220 ? h.facing * h.def.maxSpeed * 0.78 : (Math.abs(dx) < desiredXDist - 280 ? -h.facing * h.def.maxSpeed * 0.42 : 0);
    const targetY = Math.min(floorY - 190, Math.max(420, (t.y || floorY) - ai.desiredAlt));
    h.vx += (targetVx - h.vx) * Math.min(1, 2.8 * dt);
    h.vy += (clamp((targetY - h.y) * 1.8, -h.def.climbSpeed, h.def.climbSpeed) - h.vy) * Math.min(1, 3.2 * dt);

    h.aimAngle = Math.atan2((t.y - 10) - (h.y + 8), dx);
    if (dist < 1350 && h.gunCooldown <= 0 && Math.random() < 0.16) {
      fireHeliGun(h, h.aimAngle + (Math.random() - 0.5) * 0.1);
    }
    if (dist > 650 && dist < 3800 && h.mslCooldown <= 0 && Math.random() < 0.015) {
      fireHeliMissile(h, t.entityType === 'helicopter' || t.entityType === 'plane' ? 'IR' : 'ATGM');
    }
  } else {
    h.vx += (h.facing * 120 - h.vx) * Math.min(1, 2.0 * dt);
    h.vy += ((floorY - 420 - h.y) * 1.4 - h.vy) * Math.min(1, 2.5 * dt);
  }
}

export function updateHelicopters(dt) {
  for (let i = state.helicopters.length - 1; i >= 0; i--) {
    const h = state.helicopters[i];
    if (!h.alive) {
      state.helicopters.splice(i, 1);
      continue;
    }

    if (h.spawnGrace > 0) h.spawnGrace = Math.max(0, h.spawnGrace - dt);
    if (h.gunCooldown > 0) h.gunCooldown -= dt;
    if (h.mslCooldown > 0) h.mslCooldown -= dt;
    if (h.cmCooldown > 0) h.cmCooldown -= dt;
    h.rotorPhase += dt * (h.isOverpowered ? 44 : 30);

    if (h.isPlayer && state.gameState === 'PLAYING') {
      if (h.isOverpowered) {
        h.gunAmmo = 9999; h.atgmAmmo = 99; h.irAmmo = 99; h.cmAmmo = 99;
        h.hp = Math.min(h.hpMax, h.hp + 70 * dt);
        h.comp.radar = h.comp.rotors = h.comp.engine = h.comp.tail = 1;
      }

      const up = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
      const down = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;
      const left = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
      const right = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
      const spdMult = h.isOverpowered ? 1.4 : (0.5 + 0.5 * h.comp.engine);

      let targetVx = 0;
      let targetVy = 0;
      if (right) { h.facing = 1; targetVx = h.def.maxSpeed * spdMult; }
      else if (left) { h.facing = -1; targetVx = -h.def.maxSpeed * spdMult; }
      if (up) targetVy = -h.def.climbSpeed * spdMult;
      else if (down) targetVy = h.def.climbSpeed * spdMult;

      h.vx += (targetVx - h.vx) * Math.min(1, 3.6 * dt);
      h.vy += (targetVy - h.vy) * Math.min(1, 4.2 * dt);

      if (state.steerMode === 'MOUSE') {
        const wmx = state.cam.x - state.screenW / 2 + state.mouseState.clientX;
        const wmy = state.cam.y - state.screenH / 2 + state.mouseState.clientY;
        if (Math.abs(wmx - h.x) > 16) h.facing = wmx >= h.x ? 1 : -1;
        h.aimAngle = Math.atan2(wmy - (h.y + 8), wmx - h.x);
      } else {
        h.aimAngle = h.facing === 1 ? (down ? 0.34 : (up ? -0.18 : 0.1)) : (down ? Math.PI - 0.34 : (up ? Math.PI + 0.18 : Math.PI - 0.1));
      }

      if (state.keys['Space'] || state.touchState.gun || (state.steerMode === 'MOUSE' && state.mouseState.down)) {
        fireHeliGun(h);
      }
    } else {
      updateHeliAI(h, dt);
    }

    const maxW = state.theater === 'COMBINED' ? 20000 : WORLD_W;
    h.x = clamp(h.x + h.vx * dt, 120, maxW - 120);
    const floorY = getGroundTerrainY(h.x) - 22;
    h.y = clamp(h.y + h.vy * dt, 160, floorY);
    if (h.y >= floorY && h.vy > 0) h.vy = 0;
    h.tilt = clamp((h.vx / Math.max(120, h.def.maxSpeed)) * 0.24, -0.26, 0.26);

    // Maintain radar lock & RWR
    const rMode = getHeliRadarMode(h);
    if (rMode === 'OFF') h.radarTarget = null;
    else if (h.radarTarget && (!h.radarTarget.alive || !evaluateHeliRadarDetection(h, h.radarTarget).detected)) {
      h.radarTarget = null;
    }
    if (h.isPlayer) updateHeliRWR(h);
  }
}

// =========================================================================
// HELICOPTER MODES & SPAWNERS
// =========================================================================
function spawnHeliStrikeWave(waveNum) {
  state.match.wave = waveNum;
  const diff = getStrikeDifficultyConfig();
  const tankCount = clamp(3 + waveNum + diff.extraTargets, 2, 8);
  const pool = ['bradley', 't90m', 'abrams', 'leopard'];
  for (let i = 0; i < tankCount; i++) {
    const tk = createTank({ defId: pool[(waveNum + i) % pool.length], team: 'red', callsign: `ARMOR-${waveNum}-${i + 1}`, x: 6400 + i * 680, facing: -1 });
    tk.hp = Math.round(tk.hp * diff.enemyHpMult);
    tk.hpMax = tk.hp;
  }
  createGroundTarget({ kind: 'sam_site', team: 'red', callsign: `SAM-${waveNum}`, x: 8600, hp: Math.round(130 * diff.enemyHpMult), width: 56, height: 30, isPrimaryObjective: false, hasSAM: true });
  createGroundTarget({ kind: 'aaa_gun', team: 'red', callsign: `AAA-${waveNum}`, x: 7400, hp: Math.round(110 * diff.enemyHpMult), width: 46, height: 26, isPrimaryObjective: false, hasAA: true });
  if (diff.id === 'HARD' || diff.id === 'ACE') {
    createGroundTarget({ kind: 'sam_site', team: 'red', callsign: `SAM-${waveNum}B`, x: 9800, hp: Math.round(145 * diff.enemyHpMult), width: 56, height: 30, isPrimaryObjective: false, hasSAM: true });
  }
  pushEventToast(`HELI GROUND STRIKE WAVE ${waveNum} [${diff.label}]: ${tankCount} ENEMY TANKS + SAM/AAA!`, 'text-amber-300 border-amber-400');
}

function spawnHeliFFACombatant(slotIdx = 0) {
  const ids = ['apache', 'ka52', 'viper_heli', 'hind'];
  const x = 2200 + Math.random() * (WORLD_W - 4400);
  return createHelicopter({
    defId: ids[Math.floor(Math.random() * ids.length)],
    team: `hffa_${state.nextEntityId}`,
    paletteKey: HELI_FFA_PALETTES[slotIdx % HELI_FFA_PALETTES.length],
    callsign: `${HELI_FFA_CALLSIGNS[slotIdx % HELI_FFA_CALLSIGNS.length]}-${(slotIdx % 9) + 1}`,
    x,
    y: GROUND_BASE_Y - 500 - Math.random() * 400
  });
}

export function startHeliMenuBattle() {
  state.gameState = 'MENU';
  resetEntities();
  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.remove('hidden');
    document.getElementById('flight-hud').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
  }
  const ids = ['apache', 'ka52', 'viper_heli', 'hind'];
  for (let i = 0; i < 4; i++) {
    createHelicopter({ defId: ids[i], team: 'blue', callsign: `BLUE-H${i + 1}`, x: 5200 + i * 380, y: GROUND_BASE_Y - 560 - (i % 2) * 140, facing: 1 });
    createHelicopter({ defId: ids[(i + 1) % 4], team: 'red', callsign: `RED-H${i + 1}`, x: 9600 - i * 380, y: GROUND_BASE_Y - 560 - (i % 2) * 140, facing: -1 });
  }
  state.cam.x = 7400;
  state.cam.y = GROUND_BASE_Y - 520;
}

export function startHeliMission() {
  audio.init();
  audio.beep(880, 0.09, 0.06, 'square');
  resetEntities();
  state.gameState = 'PLAYING';

  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
    document.getElementById('flight-hud').classList.remove('hidden');
    document.getElementById('academy-banner').classList.add('hidden');
    if (state.isTouchDevice || state.mobileControlsForced) {
      document.getElementById('touch-ui').classList.remove('hidden');
    }
  }

  if (state.selectedMode === 'heli_dogfight') {
    state.playerHeli = createHelicopter({ defId: state.selectedHeliId, team: 'blue', isPlayer: true, callsign: 'APACHE-1', x: 3000, y: GROUND_BASE_Y - 560, facing: 1 });
    const blueIds = ['ka52', 'viper_heli', 'hind'];
    for (let i = 0; i < 3; i++) createHelicopter({ defId: blueIds[i], team: 'blue', callsign: `BLUE-H${i + 2}`, x: 2200 + i * 320, y: GROUND_BASE_Y - 620, facing: 1 });
    const redIds = ['apache', 'ka52', 'viper_heli', 'hind'];
    for (let i = 0; i < 4; i++) createHelicopter({ defId: redIds[i], team: 'red', callsign: `RED-H${i + 1}`, x: 11200 - i * 340, y: GROUND_BASE_Y - 620, facing: -1 });
    pushEventToast('4v4 HELICOPTER SQUADRON — FIRST TO 12 KILLS WINS!', 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'heli_duel') {
    state.playerHeli = createHelicopter({ defId: state.selectedHeliId, team: 'blue', isPlayer: true, callsign: 'APACHE-1', x: 5200, y: GROUND_BASE_Y - 560, facing: 1 });
    createHelicopter({ defId: 'ka52', team: 'red', callsign: 'RED-VIPER', x: 8800, y: GROUND_BASE_Y - 560, facing: -1 });
    pushEventToast('1v1 HELI DUEL — FIRST TO 3 SPLASHES!', 'text-rose-300 border-rose-400');
  } else if (state.selectedMode === 'heli_ffa') {
    state.playerHeli = createHelicopter({ defId: state.selectedHeliId, team: 'blue', paletteKey: 'blue', isPlayer: true, callsign: 'APACHE-1', x: 6400, y: GROUND_BASE_Y - 560, facing: 1 });
    for (let i = 0; i < 7; i++) spawnHeliFFACombatant(i);
    pushEventToast('HELI FREE-FOR-ALL — 8 GUNSHIPS, INFINITE LIVES!', 'text-purple-300 border-purple-400');
  } else if (state.selectedMode === 'heli_overpowered') {
    state.playerHeli = createHelicopter({ defId: state.selectedHeliId, team: 'blue', paletteKey: 'gold', isPlayer: true, isOverpowered: true, callsign: 'OMEGA-HELI', x: 3600, y: GROUND_BASE_Y - 580, facing: 1 });
    createHelicopter({ defId: 'apache', team: 'blue', callsign: 'WING-H2', x: 2800, y: GROUND_BASE_Y - 560, facing: 1 });
    const redPool = ['viper_heli', 'ka52', 'hind', 'apache', 'ka52', 'hind'];
    for (let i = 0; i < 6; i++) createHelicopter({ defId: redPool[i], team: 'red', callsign: `HOSTILE-H${i + 1}`, x: 6800 + i * 950, y: GROUND_BASE_Y - 580, facing: -1 });
    pushEventToast('⚡ ONLY YOU ARE OP! 5x CHAIN GUN + 4x SWARM + 6x ARMOR! ⚡', 'text-yellow-300 border-yellow-400');
  } else if (state.selectedMode === 'heli_strike') {
    const diff = getStrikeDifficultyConfig();
    state.match.playerLives = diff.playerLives;
    state.playerHeli = createHelicopter({ defId: state.selectedHeliId, team: 'blue', isPlayer: true, callsign: 'GUNSHIP-1', x: 2400, y: GROUND_BASE_Y - 540, facing: 1 });
    spawnHeliStrikeWave(1);
  } else if (state.selectedMode === 'heli_academy') {
    state.playerHeli = createHelicopter({ defId: state.selectedHeliId, team: 'blue', isPlayer: true, callsign: 'CADET-H1', x: 3800, y: GROUND_BASE_Y - 520, facing: 1 });
    setupHeliAcademyStep(1);
  }

  if (state.playerHeli) {
    state.cam.x = state.playerHeli.x;
    state.cam.y = state.playerHeli.y;
  }
}

export function maintainHeliSpawns(dt) {
  if (state.gameState === 'MENU') {
    const blue = state.helicopters.filter((h) => h.team === 'blue' && h.alive).length;
    const red = state.helicopters.filter((h) => h.team === 'red' && h.alive).length;
    const ids = ['apache', 'ka52', 'viper_heli', 'hind'];
    if (blue < 4) createHelicopter({ defId: ids[Math.floor(Math.random() * 4)], team: 'blue', callsign: 'BLUE-H', x: 3400, y: GROUND_BASE_Y - 580, facing: 1 });
    if (red < 4) createHelicopter({ defId: ids[Math.floor(Math.random() * 4)], team: 'red', callsign: 'RED-H', x: 10800, y: GROUND_BASE_Y - 580, facing: -1 });
    return;
  }
  if (state.gameState !== 'PLAYING') return;

  if (!state.playerHeli || !state.playerHeli.alive) {
    state.match.respawnTimer -= dt;
    if (state.match.respawnTimer <= 0) {
      state.playerHeli = createHelicopter({
        defId: state.selectedHeliId,
        team: 'blue',
        paletteKey: state.selectedMode === 'heli_overpowered' ? 'gold' : 'blue',
        isPlayer: true,
        isOverpowered: state.selectedMode === 'heli_overpowered',
        callsign: state.selectedMode === 'heli_overpowered' ? 'OMEGA-HELI' : 'APACHE-1',
        x: state.selectedMode === 'heli_ffa' ? (2600 + Math.random() * (WORLD_W - 5200)) : 3200,
        y: GROUND_BASE_Y - 560,
        facing: 1
      });
      if (state.selectedMode === 'heli_academy') setupHeliAcademyStep(state.match.academyStep);
    }
  }

  if (state.selectedMode === 'heli_ffa') {
    if (state.helicopters.filter((h) => !h.isPlayer && h.alive).length < 7) spawnHeliFFACombatant(Math.floor(Math.random() * 16));
  } else if (state.selectedMode === 'heli_overpowered') {
    if (state.helicopters.filter((h) => h.team === 'red' && h.alive).length < 6) {
      createHelicopter({ defId: HELI_DEFS[Math.floor(Math.random() * 4)].id, team: 'red', callsign: 'HOSTILE-H', x: 8200 + Math.random() * 3400, y: GROUND_BASE_Y - 580, facing: -1 });
    }
  } else if (state.selectedMode === 'heli_dogfight') {
    const b = state.helicopters.filter((h) => h.team === 'blue' && !h.isPlayer && h.alive).length;
    const r = state.helicopters.filter((h) => h.team === 'red' && h.alive).length;
    if (b < 3) createHelicopter({ defId: HELI_DEFS[b % 4].id, team: 'blue', callsign: `BLUE-H${b + 2}`, x: 2400, y: GROUND_BASE_Y - 580, facing: 1 });
    if (r < 4) createHelicopter({ defId: HELI_DEFS[r % 4].id, team: 'red', callsign: `RED-H${r + 1}`, x: 11200, y: GROUND_BASE_Y - 580, facing: -1 });
  } else if (state.selectedMode === 'heli_duel') {
    if (state.helicopters.filter((h) => h.team === 'red' && h.alive).length < 1) {
      createHelicopter({ defId: 'ka52', team: 'red', callsign: 'RED-VIPER', x: 8800, y: GROUND_BASE_Y - 560, facing: -1 });
    }
  } else if (state.selectedMode === 'heli_strike') {
    if (state.tanks.filter((t) => t.team === 'red' && t.alive).length === 0) {
      state.match.waveCooldown += dt;
      if (state.match.waveCooldown >= 2.6) {
        state.match.waveCooldown = 0;
        spawnHeliStrikeWave(state.match.wave + 1);
      }
    }
  } else if (state.selectedMode === 'heli_academy') {
    if (state.match.academyStep === 1 && state.playerHeli && state.playerHeli.radarTarget && state.playerHeli.radarTarget.alive) {
      state.match.academyDoneTimer += dt;
      if (state.match.academyDoneTimer > 0.65) {
        state.match.academyDoneTimer = 0;
        audio.playRepairChime();
        pushEventToast('HELI RADAR LOCK CONFIRMED!', 'text-emerald-300 border-emerald-400');
        setupHeliAcademyStep(2);
      }
    } else if (state.match.academyStep === 2 && state.tanks.filter((t) => t.team === 'red' && t.alive).length === 0) {
      audio.playRepairChime();
      pushEventToast('DRONE TANK DESTROYED WITH HELLFIRE!', 'text-emerald-300 border-emerald-400');
      setupHeliAcademyStep(3);
    }
  }
}

// =========================================================================
// HELICOPTER RENDERER, CRT RADAR & HUD
// =========================================================================
export function renderHelicopters(skyCtx) {
  for (const h of state.helicopters) {
    if (!h.alive) continue;
    const spriteKey = h.isDrone ? 'drone' : (h.paletteKey || (HELI_SPRITE_CACHE[h.def.id] && HELI_SPRITE_CACHE[h.def.id][h.team] ? h.team : 'red'));
    const sprite = HELI_SPRITE_CACHE[h.def.id] && HELI_SPRITE_CACHE[h.def.id][spriteKey];

    skyCtx.save();
    skyCtx.translate(Math.round(h.x), Math.round(h.y));
    skyCtx.rotate(h.tilt);
    skyCtx.scale(h.facing, 1);

    // Animated spinning main rotor blade blur!
    const mainSpan = Math.round(32 + Math.abs(Math.cos(h.rotorPhase)) * 34);
    skyCtx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    skyCtx.fillRect(-mainSpan, -Math.round(h.hullH * 0.52) - 4, mainSpan * 2, 3);
    // Spinning tail rotor
    const tailR = Math.round(5 + Math.abs(Math.sin(h.rotorPhase * 1.6)) * 5);
    skyCtx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    skyCtx.fillRect(-Math.round(h.hullW * 0.45), -tailR - 2, 2, tailR * 2);

    if (sprite) {
      skyCtx.drawImage(sprite, -Math.round(h.hullW * 0.5), -Math.round(h.hullH * 0.5), h.hullW, h.hullH);
    }
    skyCtx.restore();

    if (state.gameState === 'PLAYING' && Math.abs(h.x - state.cam.x) * PX_TO_M < 3800) {
      const hpFrac = clamp(h.hp / h.hpMax, 0, 1);
      const bx = Math.round(h.x - 24);
      const by = Math.round(h.y - h.hullH * 0.65 - 14);
      skyCtx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      skyCtx.fillRect(bx - 1, by - 1, 50, 6);
      skyCtx.fillStyle = h.team === 'blue' ? '#38bdf8' : (hpFrac > 0.45 ? '#fb7185' : '#facc15');
      skyCtx.fillRect(bx, by, Math.round(48 * hpFrac), 4);
      if (!h.isPlayer) {
        skyCtx.font = 'bold 10px "JetBrains Mono", monospace';
        skyCtx.textAlign = 'center';
        skyCtx.fillStyle = h.team === 'blue' ? '#7dd3fc' : (h.isDrone ? '#fdba74' : '#fda4af');
        skyCtx.fillText(h.callsign, Math.round(h.x), by - 4);
      }
    }
  }
}

export function updateHeliCamera(dt) {
  if (state.gameState === 'MENU') {
    const focus = state.helicopters.find((h) => h.alive) || { x: 7400, y: GROUND_BASE_Y - 520, vx: 0 };
    state.cam.targetX = focus.x + focus.vx * 0.35;
    state.cam.targetY = focus.y + 40;
  } else if (state.playerHeli && state.playerHeli.alive) {
    state.cam.targetX = state.playerHeli.x + state.playerHeli.facing * 170;
    state.cam.targetY = state.playerHeli.y + 50;
  }
  const halfW = state.screenW / 2;
  const halfH = state.screenH / 2;
  state.cam.targetX = clamp(state.cam.targetX, halfW, Math.max(halfW, WORLD_W - halfW));
  state.cam.targetY = clamp(state.cam.targetY, halfH, Math.max(halfH, WORLD_H - halfH));
  state.cam.x += (state.cam.targetX - state.cam.x) * Math.min(1, 6.2 * dt);
  state.cam.y += (state.cam.targetY - state.cam.y) * Math.min(1, 6.2 * dt);
  if (state.cam.shake > 0) state.cam.shake = Math.max(0, state.cam.shake - 28 * dt);
}

export function renderHeliWorld(dt) {
  const skyCtx = state.skyCtx;
  const { screenW, screenH, cam } = state;

  const viewX = Math.round(cam.x - screenW / 2 + (cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0));
  const viewY = Math.round(cam.y - screenH / 2 + (cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0));

  renderSkyBackdrop(skyCtx, screenW, screenH, 'heli', viewY);

  skyCtx.save();
  skyCtx.translate(-viewX, -viewY);

  // Sun, Layered Mountains & Clouds (CLASSIC / HIGH / ULTRA)
  renderCelestialSun(skyCtx, viewX, viewY, screenW, screenH, state.match.timeSec);
  renderAtmosphericMountains(skyCtx, viewX, viewY, screenW, GROUND_BASE_Y, { isSea: false, warmCanyon: false });
  renderClouds(skyCtx, CLOUDS, viewX, screenW, dt);

  // Rough Terrain
  const startX = Math.max(0, Math.floor(viewX / 8) * 8 - 16);
  const endX = Math.min(WORLD_W, Math.ceil((viewX + screenW) / 8) * 8 + 16);
  skyCtx.fillStyle = '#3b2f26';
  skyCtx.beginPath();
  skyCtx.moveTo(startX, WORLD_H);
  for (let x = startX; x <= endX; x += 8) skyCtx.lineTo(x, groundTerrainHeights[x]);
  skyCtx.lineTo(endX, WORLD_H);
  skyCtx.closePath();
  skyCtx.fill();
  for (let x = startX; x < endX; x += 8) {
    const ty = groundTerrainHeights[x];
    skyCtx.fillStyle = '#4d7c0f';
    skyCtx.fillRect(x, ty, 9, 9);
    skyCtx.fillStyle = '#84cc16';
    skyCtx.fillRect(x, ty, 9, 3);
  }
  renderTerrainShadingOverlay(skyCtx, groundTerrainHeights, startX, endX, Infinity, 'heli');
  drawAirbase(GROUND_BLUE_BASE);
  renderEntityShadowsAndReflections(skyCtx, {
    tanks: state.tanks,
    helicopters: state.helicopters,
    groundTargets: state.groundTargets,
    surfaceYFn: getGroundTerrainY,
    timeSec: state.match.timeSec
  });

  // Enemy ground tanks & AA targets (for Heli Ground Strike & Academy!)
  for (const t of state.tanks) {
    if (!t.alive) continue;
    skyCtx.fillStyle = t.team === 'blue' ? '#38bdf8' : '#e11d48';
    skyCtx.fillRect(Math.round(t.x - 30), Math.round(t.y - 24), 60, 22);
    skyCtx.fillStyle = '#1e293b';
    skyCtx.fillRect(Math.round(t.x - 32), Math.round(t.y - 8), 64, 8);
  }
  for (const gt of state.groundTargets) {
    if (!gt.alive) continue;
    skyCtx.fillStyle = '#b91c1c';
    skyCtx.fillRect(Math.round(gt.x - 22), Math.round(gt.y - 24), 44, 24);
  }

  // Countermeasures, particles, bullets, missiles & helicopters
  for (const cm of state.countermeasures) {
    skyCtx.fillStyle = cm.type === 'flare' ? '#fde047' : 'rgba(226, 232, 240, 0.55)';
    skyCtx.fillRect(Math.round(cm.x - 4), Math.round(cm.y - 4), 8, 8);
  }
  for (const pt of state.particles) {
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    skyCtx.globalAlpha = a;
    skyCtx.fillStyle = pt.color;
    skyCtx.fillRect(Math.round(pt.x - pt.size / 2), Math.round(pt.y - pt.size / 2), Math.max(2, Math.round(pt.size)), Math.max(2, Math.round(pt.size)));
  }
  skyCtx.globalAlpha = 1;
  for (const b of state.bullets) {
    skyCtx.strokeStyle = b.isHyper ? '#38bdf8' : (b.team === 'blue' ? '#fde047' : '#fb7185');
    skyCtx.lineWidth = b.isHyper ? 4 : 2.5;
    skyCtx.beginPath();
    skyCtx.moveTo(b.x, b.y);
    skyCtx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022);
    skyCtx.stroke();
  }
  for (const m of state.missiles) {
    skyCtx.save();
    skyCtx.translate(Math.round(m.x), Math.round(m.y));
    skyCtx.rotate(m.angle);
    skyCtx.fillStyle = '#f8fafc';
    skyCtx.fillRect(-8, -2, 16, 4);
    skyCtx.fillStyle = '#f97316';
    skyCtx.fillRect(5, -2, 4, 4);
    skyCtx.restore();
  }

  renderHelicopters(skyCtx);
  renderDynamicWorldLighting(skyCtx, viewX, viewY, screenW, screenH);

  // Player STT target box
  if (state.gameState === 'PLAYING' && state.playerHeli && state.playerHeli.alive && state.playerHeli.radarTarget && state.playerHeli.radarTarget.alive) {
    const rt = state.playerHeli.radarTarget;
    const distKm = ((Math.hypot(rt.x - state.playerHeli.x, rt.y - state.playerHeli.y) * PX_TO_M) / 1000).toFixed(1);
    skyCtx.strokeStyle = '#4ade80';
    skyCtx.lineWidth = 2;
    skyCtx.strokeRect(Math.round(rt.x - 28), Math.round(rt.y - 28), 56, 56);
    skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
    skyCtx.fillStyle = '#4ade80';
    skyCtx.textAlign = 'center';
    skyCtx.fillText(`STT ${distKm}km`, Math.round(rt.x), Math.round(rt.y + 40));
  }
  skyCtx.restore();
  renderScreenPostFX(skyCtx, screenW, screenH, state.match.timeSec, 'heli');
}

export function renderHeliRadarAndRWR(dt) {
  if (state.gameState !== 'PLAYING' || !state.playerHeli) return;
  const { radarCanvas, radarCtx, rwrCanvas, rwrCtx } = state;
  const h = state.playerHeli.alive ? state.playerHeli : null;
  const mode = h ? getHeliRadarMode(h) : 'OFF';
  const maxRangeM = RADAR_RANGES[state.radarRangeIdx];

  const rw = radarCanvas.width;
  const rh = radarCanvas.height;
  radarCtx.fillStyle = '#031107';
  radarCtx.fillRect(0, 0, rw, rh);
  document.getElementById('radar-mode-txt').textContent = mode;

  const ox = rw / 2;
  const oy = rh / 2;
  const maxR = Math.min(rw, rh) / 2 - 12;
  radarCtx.strokeStyle = 'rgba(16, 185, 129, 0.28)';
  [0.33, 0.66, 1.0].forEach((f) => {
    radarCtx.beginPath();
    radarCtx.arc(ox, oy, maxR * f, 0, Math.PI * 2);
    radarCtx.stroke();
  });

  if (h && mode !== 'OFF') {
    state.match.radarSweepPhase += dt * 3.8;
    radarCtx.strokeStyle = 'rgba(110, 231, 183, 0.85)';
    radarCtx.beginPath();
    radarCtx.moveTo(ox, oy);
    radarCtx.lineTo(ox + Math.cos(state.match.radarSweepPhase) * maxR, oy + Math.sin(state.match.radarSweepPhase) * maxR);
    radarCtx.stroke();

    const plot = (list, col) => {
      for (const o of list) {
        if (o === h || !o.alive) continue;
        const dxM = (o.x - h.x) * PX_TO_M;
        const dyM = (o.y - h.y) * PX_TO_M;
        if (Math.hypot(dxM, dyM) > maxRangeM) continue;
        const bx = ox + clamp(dxM / maxRangeM, -1, 1) * maxR;
        const by = oy + clamp(dyM / maxRangeM, -1, 1) * maxR;
        radarCtx.fillStyle = o.team === h.team ? '#38bdf8' : col;
        radarCtx.fillRect(bx - 3, by - 3, 6, 5);
        if (h.radarTarget === o) {
          radarCtx.strokeStyle = '#fde047';
          radarCtx.strokeRect(bx - 6, by - 6, 12, 12);
        }
      }
    };
    plot(state.helicopters, '#4ade80');
    plot(state.planes, '#4ade80');
    plot(state.tanks, '#facc15');
    plot(state.ships, '#fb923c');

    const stt = document.getElementById('radar-stt-strip').firstElementChild;
    stt.textContent = h.radarTarget && h.radarTarget.alive
      ? `STT ${h.radarTarget.def ? h.radarTarget.def.code : 'TGT'} ${((Math.hypot(h.radarTarget.x - h.x, h.radarTarget.y - h.y) * PX_TO_M) / 1000).toFixed(1)}km`
      : 'NO LOCK [PRESS R]';
    document.getElementById('radar-clutter-flag').textContent = mode === 'PD' ? 'LONGBOW' : '';
  }

  rwrCtx.fillStyle = '#031107';
  rwrCtx.fillRect(0, 0, rwrCanvas.width, rwrCanvas.height);
  const tag = document.getElementById('rwr-status-tag');
  if (tag) {
    tag.textContent = !h || h.rwrState === 0 ? 'CLEAR' : (h.rwrState === 3 ? 'LAUNCH!' : (h.rwrState === 2 ? 'LOCK' : 'SCAN'));
    tag.className = h && h.rwrState === 3 ? 'text-rose-400 blink-alert' : 'text-emerald-300';
  }
}

export function updateHeliHUD(dt) {
  if (state.gameState !== 'PLAYING' || !state.playerHeli) return;
  const h = state.playerHeli;
  if (h.alive) {
    document.getElementById('hud-thr').textContent = `${Math.round((Math.hypot(h.vx, h.vy) / Math.max(1, h.def.maxSpeed)) * 100)}%`;
    document.getElementById('hud-ias').textContent = `${Math.round(Math.hypot(h.vx, h.vy) * 0.9)} km/h`;
    document.getElementById('hud-alt').textContent = `${Math.max(0, Math.round((getGroundTerrainY(h.x) - h.y) * PX_TO_M))} m`;
    document.getElementById('hud-g').textContent = 'HOVER';
    document.getElementById('hud-gun').textContent = h.gunAmmo;
    document.getElementById('hud-ir').textContent = h.atgmAmmo;
    document.getElementById('hud-sarh').textContent = h.irAmmo;
    document.getElementById('hud-cm').textContent = h.cmAmmo;

    const rowIr = document.getElementById('row-ir');
    const rowSarh = document.getElementById('row-sarh');
    const pill = document.getElementById('hud-weapon-pill');
    const atgmSel = h.activeWeapon === 'ATGM';
    rowIr.className = atgmSel ? 'flex justify-between gap-2 px-1 rounded bg-orange-500/25 border border-orange-400/60' : 'flex justify-between gap-2 px-1 rounded';
    rowSarh.className = !atgmSel ? 'flex justify-between gap-2 px-1 rounded bg-amber-500/25 border border-amber-400/60' : 'flex justify-between gap-2 px-1 rounded';
    rowIr.firstElementChild.textContent = atgmSel ? '►HELLFIRE' : 'HELLFIRE';
    rowSarh.firstElementChild.textContent = !atgmSel ? '►STINGER IR' : 'STINGER IR';
    pill.textContent = h.isOverpowered
      ? '⚡ OP GUNSHIP: 5x CHAIN GUN + 4x SWARM [SPACE / X] ⚡'
      : `HELI ACTIVE: ${atgmSel ? 'HELLFIRE ATGM' : 'STINGER IR'} [Q swap • R lock • X fire • F flares]`;
    const hpPct = Math.max(0, Math.round((h.hp / h.hpMax) * 100));
    let noteText = 'ROTORS NOMINAL';
    let noteClass = 'text-emerald-300';
    if (h.comp.radar < 0.22) {
      noteText = 'FLIR/RADAR HIT!';
      noteClass = 'text-rose-400 font-bold';
    } else if (h.comp.rotors < 0.6) {
      noteText = 'ROTOR DAMAGED';
      noteClass = 'text-amber-300';
    } else if (h.comp.engine < 0.6) {
      noteText = 'TURBINE HIT';
      noteClass = 'text-amber-300';
    } else if (h.comp.tail < 0.6) {
      noteText = 'TAIL ROTOR HIT';
      noteClass = 'text-amber-300';
    }
    updateHullPaperDoll(
      'heli',
      { c1: h.comp.radar, c2: h.comp.rotors, c3: h.comp.engine, c4: h.comp.tail },
      h.def.name,
      hpPct,
      noteText,
      noteClass
    );
  }

  const leftEl = document.getElementById('hud-score-left');
  const modeEl = document.getElementById('hud-mode-label');
  const rightEl = document.getElementById('hud-score-right');
  if (state.selectedMode === 'heli_dogfight') {
    leftEl.textContent = `BLUE: ${state.match.blueScore}/12`; modeEl.textContent = '4v4 HELI'; rightEl.textContent = `RED: ${state.match.redScore}/12`;
  } else if (state.selectedMode === 'heli_duel') {
    leftEl.textContent = `YOU: ${state.match.blueScore}/3`; modeEl.textContent = '1v1 HELI'; rightEl.textContent = `RED: ${state.match.redScore}/3`;
  } else if (state.selectedMode === 'heli_ffa') {
    leftEl.textContent = `YOU: ${state.match.blueScore}`; modeEl.textContent = 'HELI FFA • ∞'; rightEl.textContent = `AI: ${state.match.redScore}`;
  } else if (state.selectedMode === 'heli_overpowered') {
    leftEl.textContent = `KILLS: ${state.match.blueScore}`; modeEl.textContent = '⚡ HELI OP ⚡'; rightEl.textContent = 'ONLY YOU OP';
  } else if (state.selectedMode === 'heli_strike') {
    leftEl.textContent = `DESTROYED: ${state.match.blueScore}`; modeEl.textContent = `STRIKE W${state.match.wave}`; rightEl.textContent = `HELIS: ${state.match.playerLives}`;
  } else if (state.selectedMode === 'ground_killstreak') {
    leftEl.textContent = `BLUE: ${state.match.blueScore}/30`; modeEl.textContent = `8v8 • 🪙 ${state.killstreak.tokens} TKN [K]`; rightEl.textContent = `RED: ${state.match.redScore}/30`;
  } else if (state.selectedMode === 'heli_academy') {
    leftEl.textContent = `STEP ${state.match.academyStep}/4`; modeEl.textContent = 'HELI ACADEMY'; rightEl.textContent = 'TUTORIAL';
  }

  audio.updateContinuous(h.alive && !state.isPausedForHelp, 60, false, 0, h.alive ? h.rwrState : 0, dt, state.match.timeSec);
}
