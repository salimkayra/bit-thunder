// Aircraft creation and player cockpit mode/weapon toggles.
import { BASES, WORLD_W, BASE_Y, RADAR_RANGES, getDef } from './constants.js';
import { BOMBER_DEFS, CARRIER_BLUE } from './seaConstants.js';
import { audio } from './audio.js';
import { state, pushEventToast } from './state.js';

// Iconic A-10C Warthog (unlocked at 15 kills in 8v8 Ground Killstreak mode & selectable in Combined!)
export const A10_WARTHOG_DEF = {
  id: 'a10',
  name: 'A-10C WARTHOG',
  code: '10',
  role: 'GAU-8 BRRRT CAS STRIKER',
  avionicsNote: '30mm GAU-8 HYPER-BRRRT • 8x LGB BOMBS • 4x IR • TITANIUM TUB ARMOR • 48x FLR',
  radarModes: ['PD', 'ACM', 'SRC', 'OFF'],
  hasPD: true,
  maxRadarM: 14000,
  maxSpeed: 375,
  wepSpeed: 445,
  accel: 215,
  turnRate: 3.65,
  hpMax: 320,
  gunMax: 1350,
  bombMax: 8,
  bombDmg: 250,
  bombSplash: 145,
  asmMax: 2,
  torpMax: 0,
  irMax: 4,
  sarhMax: 0,
  cmMax: 48,
  isJet: true,
  isBomber: true,
  isWarthog: true,
  art: [
    '.OOO....................',
    '.OBBO.......OOO.........',
    '..OBBO.....OOBBO........',
    '..OBBBO...OOBBBO.OOOO...',
    '.OOBBBBBBBBBBBBBCCCGGO..',
    'NNBBBBYYYYBBBBBBBBBBBBYO',
    'NNDDDDDDLLLLLLLLDDDDDDDO',
    '..OOOOOOLLLLLLLOOOOOO...',
    '......OOYYYYYYOO........',
    '.....OOOOOOOOOO.........'
  ]
};

// 10-Token Naval Seaplane: 4x Torpedoes, Dual Cannons, 10x Flares, 2x Missiles! (24x10 pixel art)
export const SEAPLANE_DEF = {
  id: 'seaplane',
  name: 'PBY-X SEAPLANE',
  code: 'SP',
  role: 'TORPEDO & DUAL-CANNON SEAPLANE',
  avionicsNote: '4x MK-48 TORPEDOES • DUAL 20mm CANNONS • 2x ASM MISSILES • 10x FLARES',
  radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
  hasPD: true,
  maxRadarM: 12000,
  maxSpeed: 370,
  wepSpeed: 435,
  accel: 195,
  turnRate: 3.35,
  hpMax: 205,
  gunMax: 600,
  bombMax: 0,
  bombDmg: 0,
  bombSplash: 0,
  asmMax: 2,
  torpMax: 4,
  irMax: 0,
  sarhMax: 0,
  cmMax: 10,
  isJet: false,
  isBomber: true,
  isSeaplane: true,
  isDualCannon: true,
  art: [
    '..OOO...................',
    '..OBBO......OOOOOO......',
    '...OBBO....OLLLLLLO.....',
    '...OBBBO..OCCCCCGGO.....',
    '..OOBBBBBBBCCCCCCCBBBOO.',
    'OOOBBYYYYBBBBBBBBBBBBYYO',
    '..ODDDDDDLLLLLLLDDDDDDO.',
    '....OOOO...O..O...OOOO..',
    '........OOLLLLLLOO......',
    '.......OOOOOOOOOOOO.....'
  ]
};

// 30-Token Stealth Naval Fighter: Sea Hawk Plane (8x Fire-and-Forget Missiles + Radar Stealth Mode + Heavy Cannon!)
export const SEAHAWK_PLANE_DEF = {
  id: 'seahawk_plane',
  name: 'F-35X SEA HAWK',
  code: 'SH',
  role: 'STEALTH FIRE-AND-FORGET STRIKER',
  avionicsNote: '8x FIRE-AND-FORGET MSL • STEALTH MODE [T] (RADAR INVISIBLE) • HEAVY 25mm CANNON',
  radarModes: ['PD', 'ACM', 'SRC', 'OFF'],
  hasPD: true,
  maxRadarM: 16500,
  maxSpeed: 475,
  wepSpeed: 570,
  accel: 255,
  turnRate: 3.75,
  hpMax: 240,
  gunMax: 800,
  bombMax: 0,
  bombDmg: 0,
  bombSplash: 0,
  asmMax: 8,
  torpMax: 0,
  irMax: 0,
  sarhMax: 0,
  cmMax: 32,
  isJet: true,
  isBomber: true,
  isStealthPlane: true,
  isFireAndForget: true,
  hasHeavyCannon: true,
  art: [
    '..OO.OO.................',
    '...OBOOBO...............',
    '...OBBOBBO...OOOOOO.....',
    '....OBBBBBBOOGGGGGGO....',
    '..OOBBBBBBBBBGCCCCGGBOO.',
    'NNODDDDDDLLLLLLLLLLDDYYO',
    'NNOBBBBBBBBBBBBBBBBBBBBO',
    '...OOOOOOLLLLLLLLOOOO...',
    '.......OODDDDDDOO.......',
    '......OOOOOOOOOOOO......'
  ]
};

function resolveAirDef(id) {
  if (id === 'a10') return A10_WARTHOG_DEF;
  if (id === 'seaplane') return SEAPLANE_DEF;
  if (id === 'seahawk_plane') return SEAHAWK_PLANE_DEF;
  const bomber = BOMBER_DEFS.find((d) => d.id === id);
  return bomber || getDef(id);
}

export function createPlane({
  defId,
  team,
  paletteKey = null,
  isPlayer = false,
  isDrone = false,
  isOverpowered = false,
  callsign = 'VIPER-1',
  x,
  y,
  angle,
  airborne = true
}) {
  const def = resolveAirDef(defId);
  // STRICT PLAYER-ONLY OP GUARANTEE: AI aircraft can NEVER be Overpowered!
  const opMode = Boolean(isPlayer && (isOverpowered || state.selectedMode === 'overpowered'));
  const standardEnemyInOp = Boolean(!isPlayer && team !== 'blue' && state.selectedMode === 'overpowered');

  const isSeaBomber = Boolean(def.isBomber);
  const useCarrierBase = isSeaBomber && state.theater === 'SEA';
  const base = useCarrierBase
    ? { team: 'blue', x1: CARRIER_BLUE.deckX1, x2: CARRIER_BLUE.deckX2, y: CARRIER_BLUE.deckY, dir: 1 }
    : (BASES[team] || (x !== undefined && x > WORLD_W / 2 ? BASES.red : BASES.blue));
  const spawnX = x !== undefined ? x : (airborne ? base.x1 + 420 * base.dir : (team === 'blue' ? base.x1 + 95 : base.x2 - 95));
  const spawnY = y !== undefined ? y : (airborne ? BASE_Y - 880 : base.y - 11);
  const spawnAngle = angle !== undefined ? angle : (base.dir === 1 ? 0 : Math.PI);
  const initSpeed = airborne ? def.maxSpeed * (opMode ? 1.05 : 0.78) : 0;

  const sarhCount = opMode
    ? 99
    : (standardEnemyInOp ? 0 : ((isPlayer && state.selectedMode === 'academy') ? Math.max(2, def.sarhMax) : def.sarhMax));
  const irCount = opMode ? 99 : (standardEnemyInOp ? Math.min(1, def.irMax) : def.irMax);
  const bombCount = def.bombMax || 0;
  const asmCount = (isSeaBomber && state.theater === 'SEA')
    ? (def.asmMax !== undefined ? def.asmMax : 2)
    : (def.asmMax || 0);
  const torpCount = (isSeaBomber && state.theater === 'SEA')
    ? (def.torpMax !== undefined ? def.torpMax : 2)
    : (def.torpMax || 0);
  const totalHp = opMode ? def.hpMax * 6 : def.hpMax;

  const initWeapon = def.isFireAndForget
    ? 'ASM'
    : (def.isSeaplane ? 'TORP' : (isSeaBomber ? (bombCount > 0 ? 'BOMB' : (asmCount > 0 ? 'ASM' : 'TORP')) : 'IR'));

  const p = {
    id: state.nextEntityId++,
    entityType: 'plane',
    def,
    team,
    paletteKey: paletteKey || (opMode ? 'gold' : null),
    isPlayer,
    isDrone,
    isBomber: isSeaBomber,
    isStealthPlane: Boolean(def.isStealthPlane),
    stealthActive: Boolean(def.isStealthPlane), // Sea Hawk starts in active Radar Stealth Mode ([T] toggle)!
    isOverpowered: opMode,
    radarModes: opMode ? ['PD', 'ACM', 'SRC', 'OFF'] : def.radarModes,
    callsign,
    alive: true,
    abandoned: false,
    x: spawnX,
    y: spawnY,
    vx: Math.cos(spawnAngle) * initSpeed,
    vy: Math.sin(spawnAngle) * initSpeed,
    speed: initSpeed,
    angle: spawnAngle,
    upright: Math.cos(spawnAngle) >= 0 ? 1 : -1,
    throttle: airborne ? (opMode ? 115 : 85) : 0,
    onGround: !airborne,
    gLoad: 1.0,
    stalling: false,

    hp: totalHp,
    hpMax: totalHp,
    comp: {
      radar: 1.0,
      wings: 1.0,
      engine: 1.0,
      tail: 1.0
    },

    radarModeIdx: 0,
    radarTarget: null,
    activeWeapon: initWeapon,
    irLockedTarget: null,
    irSunGlare: false,
    irState: 0,
    rwrState: 0,
    rwrContacts: [],

    gunAmmo: opMode ? 9999 : def.gunMax,
    bombAmmo: bombCount,
    bombCap: bombCount,
    asmAmmo: asmCount,
    asmCap: asmCount,
    torpAmmo: torpCount,
    torpCap: torpCount,
    irAmmo: irCount,
    sarhAmmo: sarhCount,
    sarhCap: sarhCount,
    cmAmmo: opMode ? 99 : def.cmMax,
    ammoRegenTimer: 0,

    gunCooldown: 0,
    bombCooldown: 0,
    mslCooldown: 0,
    cmCooldown: 0,
    repairTimer: 0,
    smokeTimer: 0,
    spawnGrace: 2.0,

    ai: {
      thinkTimer: Math.random() * 0.4,
      target: null,
      evadeTimer: 0,
      flareReaction: 0,
      preferClimb: 0,
      aggression: (state.selectedMode === 'duel' || state.selectedMode === 'ffa') ? 1.0 : 0.78
    }
  };

  state.planes.push(p);
  return p;
}

export function getRadarMode(p) {
  if (p.comp.radar < 0.22 && !p.isOverpowered) return 'OFF';
  const modes = p.radarModes || p.def.radarModes;
  return modes[p.radarModeIdx] || 'SRC';
}

export function cyclePlayerRadarMode() {
  const p = state.playerPlane;
  if (!p || !p.alive || p.abandoned) return;
  const modes = p.radarModes || p.def.radarModes;
  p.radarModeIdx = (p.radarModeIdx + 1) % modes.length;
  const mode = getRadarMode(p);
  if (mode === 'OFF') p.radarTarget = null;
  audio.beep(880, 0.05, 0.04, 'square');
  pushEventToast(`RADAR MODE: ${mode}`, 'text-emerald-300 border-emerald-400');
}

export function cycleRadarRange() {
  state.radarRangeIdx = (state.radarRangeIdx + 1) % RADAR_RANGES.length;
  if (typeof document !== 'undefined') {
    const el = document.getElementById('radar-range-txt');
    if (el) el.textContent = `${RADAR_RANGES[state.radarRangeIdx] / 1000}km`;
  }
  audio.beep(740, 0.04, 0.035, 'square');
}

export function toggleSteerMode() {
  state.steerMode = state.steerMode === 'KB' ? 'MOUSE' : 'KB';
  if (typeof document !== 'undefined') {
    const menuEl = document.getElementById('menu-steer-label');
    const hudEl = document.getElementById('btn-hud-steer');
    if (menuEl) menuEl.textContent = state.steerMode === 'KB' ? 'CLASSIC KB' : 'MOUSE-AIM';
    if (hudEl) hudEl.textContent = state.steerMode === 'KB' ? 'KB [M]' : 'MOUSE [M]';
  }
  audio.init();
  audio.beep(620, 0.05, 0.04, 'square');
  if (state.gameState === 'PLAYING') {
    pushEventToast(`STEERING: ${state.steerMode === 'KB' ? 'CLASSIC KEYBOARD' : 'MOUSE-AIM'}`, 'text-sky-300 border-sky-400');
  }
}

export function togglePlaneStealth(p = state.playerPlane) {
  if (!p || !p.alive || !p.isStealthPlane) return false;
  p.stealthActive = !p.stealthActive;
  if (p.stealthActive) {
    // Break any active enemy radar locks the instant stealth mode engages!
    for (const s of state.ships) { if (s.radarTarget === p) s.radarTarget = null; }
    for (const o of state.planes) { if (o.radarTarget === p) o.radarTarget = null; }
    for (const t of state.tanks) { if (t.radarTarget === p) t.radarTarget = null; }
  }
  if (p.isPlayer) {
    audio.beep(p.stealthActive ? 1180 : 480, 0.07, 0.05, 'triangle');
    pushEventToast(
      p.stealthActive
        ? '👻 SEA HAWK STEALTH MODE: ACTIVE — UNDETECTABLE BY RADAR! ([T] TOGGLE)'
        : 'SEA HAWK STEALTH MODE: OFF ([T] RE-ENGAGE)',
      p.stealthActive ? 'text-cyan-300 border-cyan-400' : 'text-slate-300 border-slate-500'
    );
  }
  return p.stealthActive;
}

export function swapPlayerWeapon() {
  const p = state.playerPlane;
  if (!p || !p.alive || p.abandoned) return;
  if (p.isBomber) {
    const cycle = [];
    if (p.bombCap > 0) cycle.push('BOMB');
    if (state.theater === 'SEA' || state.theater === 'COMBINED' || p.def.isFireAndForget || p.def.isSeaplane) {
      if (p.asmCap > 0) cycle.push('ASM');
      if (p.torpCap > 0) cycle.push('TORP');
    }
    if (p.def.irMax > 0) cycle.push('IR');
    if (cycle.length === 0) return;
    const idx = cycle.indexOf(p.activeWeapon);
    p.activeWeapon = cycle[(idx + 1) % cycle.length];
    audio.beep(580, 0.05, 0.04, 'triangle');
    const lbl = p.activeWeapon === 'BOMB'
      ? (state.theater === 'GROUND' ? 'LASER-GUIDED BOMBS' : 'HE BOMBS')
      : (p.activeWeapon === 'ASM'
        ? (p.def.isFireAndForget ? 'FIRE-AND-FORGET MISSILES' : 'ASM-84 ANTI-SHIP MISSILE')
        : (p.activeWeapon === 'TORP' ? 'AIR-DROPPED MK-48 TORPEDO' : 'AIM-9P IR'));
    pushEventToast(`ORDNANCE: ${lbl}`, 'text-amber-300 border-amber-400');
    return;
  }
  p.activeWeapon = p.activeWeapon === 'IR' ? 'SARH' : 'IR';
  audio.beep(580, 0.05, 0.04, 'triangle');
}
