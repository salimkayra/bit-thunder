// Ground theater constants, artillery-friendly flatter terrain heightmap (up to 30 km for >20 km artillery), 4 tanks, AA vehicles, and Artillery vehicles.
import { WORLD_W, BASE_Y, clamp } from './constants.js';

export const GROUND_WORLD_W = 24000; // 24,000 px * 1.25 m/px = 30.0 km wide for >20 km artillery & MQ-9 Reaper spotting!
export const GROUND_BASE_Y = BASE_Y;
export const GROUND_RED_BASE_Y = BASE_Y - 24;

export const GROUND_BLUE_BASE = {
  team: 'blue',
  x1: 480,
  x2: 1280,
  y: GROUND_BASE_Y,
  hangarX: 370,
  radarX: 270,
  sockX: 1300,
  dir: 1
};

export const GROUND_RED_BASE = {
  team: 'red',
  x1: 13650,
  x2: 15550,
  y: GROUND_RED_BASE_Y,
  centerX: 14600
};

export const TANK_FFA_CALLSIGNS = [
  'IRON-1', 'PANZER', 'SABOT', 'ANVIL', 'RHINO', 'MAMBA', 'GOLIATH', 'BASTION'
];

export const TANK_PALETTES = {
  blue:    { O: '#091526', B: '#3b82f6', L: '#93c5fd', D: '#1d4ed8', T: '#334155', W: '#94a3b8', Y: '#facc15', R: '#38bdf8' },
  red:     { O: '#24080e', B: '#e11d48', L: '#fda4af', D: '#881337', T: '#334155', W: '#94a3b8', Y: '#fde047', R: '#fb7185' },
  drone:   { O: '#1f160d', B: '#f97316', L: '#fed7aa', D: '#9a3412', T: '#44403c', W: '#a8a29e', Y: '#fef08a', R: '#fb923c' },
  emerald: { O: '#052e16', B: '#10b981', L: '#a7f3d0', D: '#047857', T: '#334155', W: '#94a3b8', Y: '#fef08a', R: '#34d399' },
  purple:  { O: '#2e1065', B: '#a855f7', L: '#e9d5ff', D: '#6b21a8', T: '#334155', W: '#94a3b8', Y: '#facc15', R: '#c084fc' },
  gold:    { O: '#271c04', B: '#eab308', L: '#fef08a', D: '#a16207', T: '#44403c', W: '#f8fafc', Y: '#f97316', R: '#38bdf8' },
  cyan:    { O: '#083344', B: '#06b6d4', L: '#cffafe', D: '#0e7490', T: '#334155', W: '#94a3b8', Y: '#fb7185', R: '#22d3ee' }
};

// Gently rolling, artillery-friendly battlefield terrain heightmap (flatter steppe plains + >20km deep artillery sector)
export const groundTerrainHeights = new Float32Array(GROUND_WORLD_W + 1);

export function buildGroundTerrainProfile() {
  for (let x = 0; x <= GROUND_WORLD_W; x++) {
    let h = GROUND_BASE_Y;
    if (x <= 1500) {
      h = GROUND_BASE_Y;
    } else if (x < 13500) {
      const t = (x - 1500) / (13500 - 1500);
      const env = Math.sin(t * Math.PI);
      const majorRidges = -Math.pow(Math.sin(t * Math.PI * 3.0), 2) * 42 * env;
      const gentleHills = Math.sin(t * Math.PI * 7.0) * 12 * env;
      const roughBumps = Math.sin(t * Math.PI * 19.0) * 4 * env + Math.cos(t * Math.PI * 37.0) * 2 * env;
      const baseRise = t * (GROUND_RED_BASE_Y - GROUND_BASE_Y);
      h = GROUND_BASE_Y + baseRise + majorRidges + gentleHills + roughBumps;
    } else if (x <= 16000) {
      h = GROUND_RED_BASE_Y;
    } else {
      // Deep long-range artillery plateau (20 km .. 30 km!)
      const dt = (x - 16000) / (GROUND_WORLD_W - 16000);
      const env = Math.sin(dt * Math.PI);
      h = GROUND_RED_BASE_Y - Math.pow(Math.sin(dt * Math.PI * 2.5), 2) * 24 * env + Math.sin(dt * Math.PI * 6.0) * 7 * env;
    }

    if ((x > 1500 && x < 13500) || x > 16000) {
      h = Math.round(h);
    }
    groundTerrainHeights[x] = h;
  }
}
buildGroundTerrainProfile();

export function getGroundTerrainY(x) {
  const cx = clamp(x, 0, GROUND_WORLD_W);
  const i = Math.floor(cx);
  const frac = cx - i;
  const h0 = groundTerrainHeights[i];
  const h1 = groundTerrainHeights[Math.min(GROUND_WORLD_W, i + 1)];
  return h0 + (h1 - h0) * frac;
}

export function getGroundSlope(x, span = 22) {
  const y1 = getGroundTerrainY(x - span);
  const y2 = getGroundTerrainY(x + span);
  return Math.atan2(y2 - y1, span * 2);
}

export function hasGroundLineOfSight(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 24) return true;
  const steps = Math.ceil(dist / 26);
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    if (py > getGroundTerrainY(px) - 2) {
      return false;
    }
  }
  return true;
}

// 4 Playable Pixel Tanks (28x12 pixel art, facing right)
export const TANK_DEFS = [
  {
    id: 'abrams',
    name: 'M1A2 ABRAMS',
    code: 'M1',
    role: 'MAIN BATTLE TANK',
    avionicsNote: 'PD RADAR (10.5km) • 120mm HE-MP • 2x TOW ATGM • 18x FLARES',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 10500,
    maxSpeed: 132,
    accel: 125,
    hpMax: 290,
    shellMax: 90,
    shellDmg: 62,
    shellSplash: 70,
    shellSpeed: 780,
    shellBurst: 1,
    shellCooldown: 1.05,
    mgMax: 700,
    mgCooldown: 0.075,
    atgmMax: 2,
    cmMax: 18,
    hullW: 78,
    hullH: 34,
    art: [
      '...........ORRO.............',
      '.........OOLLLLOO...........',
      '.......OOBBBBBBBBO..........',
      '......OOBBBBBBBBBBOO........',
      '.....OOBBBYYBBBBBBBBO.......',
      '...OOBBBBBBBBBBBBBBBBBBOO...',
      '.OOBBBBBBBBBBBBBBBBBBBBBBO..',
      '.ODDDDDDDDDDDDDDDDDDDDDDDO..',
      '.OTTTTTTTTTTTTTTTTTTTTTTTO..',
      '.OTWWTTWWTTWWTTWWTTWWTTWTO..',
      '..OTTTTTTTTTTTTTTTTTTTTTO...',
      '...OOOOOOOOOOOOOOOOOOOOO....'
    ]
  },
  {
    id: 't90m',
    name: 'T-90M PRORYV',
    code: '90',
    role: 'ASSAULT ERA MBT',
    avionicsNote: 'BATTLEFIELD RADAR (9.2km) • 125mm HEAVY HE • 2x KORNET ATGM • 20x FLARES',
    radarModes: ['SRC', 'ACM', 'OFF'],
    hasPD: false,
    maxRadarM: 9200,
    maxSpeed: 122,
    accel: 118,
    hpMax: 330,
    shellMax: 85,
    shellDmg: 72,
    shellSplash: 78,
    shellSpeed: 790,
    shellBurst: 1,
    shellCooldown: 1.2,
    mgMax: 650,
    mgCooldown: 0.08,
    atgmMax: 2,
    cmMax: 20,
    hullW: 76,
    hullH: 34,
    art: [
      '............OO..............',
      '..........ORRRRO............',
      '........OOBBBBBBOO..........',
      '.......OBBYYYYBBBBO.........',
      '......OBBBBBBBBBBBBO........',
      '..OOOBBBBBBBBBBBBBBBBBBOO...',
      '.OBBBBBBBBBBBBBBBBBBBBBBBBO.',
      '.ODDDDDDDDDDDDDDDDDDDDDDDDO.',
      '.OTTTTTTTTTTTTTTTTTTTTTTTTO.',
      '.OTWWTTWWTTWWTTWWTTWWTTWWTO.',
      '..OTTTTTTTTTTTTTTTTTTTTTTO..',
      '...OOOOOOOOOOOOOOOOOOOOOO...'
    ]
  },
  {
    id: 'leopard',
    name: 'LEO-2A7V',
    code: 'L2',
    role: 'LONG-RANGE SNIPER MBT',
    avionicsNote: 'LONG PD RADAR (12.5km) • 120mm L/55 HYPER-HE • 1x SPIKE ATGM • 16x FLARES',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 12500,
    maxSpeed: 138,
    accel: 132,
    hpMax: 275,
    shellMax: 85,
    shellDmg: 78,
    shellSplash: 66,
    shellSpeed: 890,
    shellBurst: 1,
    shellCooldown: 1.15,
    mgMax: 600,
    mgCooldown: 0.08,
    atgmMax: 1,
    cmMax: 16,
    hullW: 80,
    hullH: 34,
    art: [
      '..........ORRO..............',
      '........OOLLLLOOO...........',
      '.......OOBBBBBBBBOO.........',
      '......OOBBYYYYBBBBBO........',
      '.....OOBBBBBBBBBBBBBO.......',
      '..OOBBBBBBBBBBBBBBBBBBBBOO..',
      '.OOBBBBBBBBBBBBBBBBBBBBBBBO.',
      '.ODDDDDDDDDDDDDDDDDDDDDDDDO.',
      '.OTTTTTTTTTTTTTTTTTTTTTTTTO.',
      '.OTWWTTWWTTWWTTWWTTWWTTWWTO.',
      '..OTTTTTTTTTTTTTTTTTTTTTTO..',
      '...OOOOOOOOOOOOOOOOOOOOOO...'
    ]
  },
  {
    id: 'bradley',
    name: 'M3A4 BRADLEY',
    code: 'BR',
    role: 'FAST ATGM RECON IFV',
    avionicsNote: 'RECON PD RADAR (11.2km) • 2x 30mm HE BURST • 2x TOW ATGM • 24x FLARES',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 11200,
    maxSpeed: 174,
    accel: 165,
    hpMax: 220,
    shellMax: 160,
    shellDmg: 30,
    shellSplash: 50,
    shellSpeed: 760,
    shellBurst: 2,
    shellCooldown: 0.56,
    mgMax: 900,
    mgCooldown: 0.06,
    atgmMax: 2,
    cmMax: 24,
    hullW: 70,
    hullH: 34,
    art: [
      '..........OO................',
      '.........ORRO...............',
      '........OBBBBO..............',
      '.......OOBYYBBO.............',
      '....OOOBBBBBBBBOOO..........',
      '..OOBBBBBBBBBBBBBBBBOO......',
      '.OOBBBBBBBBBBBBBBBBBBBBO....',
      '.ODDDDDDDDDDDDDDDDDDDDDDO...',
      '.OTTTTTTTTTTTTTTTTTTTTTTO...',
      '.OTWWTTWWTTWWTTWWTTWWTTTO...',
      '..OTTTTTTTTTTTTTTTTTTTTO....',
      '...OOOOOOOOOOOOOOOOOOOO.....'
    ]
  }
];

// Anti-Air Armored Vehicles (28x12 pixel art, facing right)
export const AA_VEHICLE_DEFS = [
  {
    id: 'adats',
    name: 'M247 ADATS',
    code: 'AD',
    role: 'ANTI-AIR SAM/FLAK TANK',
    vehicleClass: 'aa',
    isAA: true,
    avionicsNote: 'AIR-SEARCH PD (16km) • TWIN 35mm PROX-FLAK • 8x SAM/ATGM • 22x FLARES',
    radarModes: ['PD', 'ACM', 'SRC', 'OFF'],
    hasPD: true,
    maxRadarM: 16000,
    maxSpeed: 144,
    accel: 140,
    hpMax: 250,
    shellMax: 240,
    shellDmg: 26,
    shellSplash: 56,
    shellSpeed: 1080,
    shellBurst: 2,
    shellCooldown: 0.24,
    mgMax: 950,
    mgCooldown: 0.05,
    atgmMax: 8,
    cmMax: 22,
    hullW: 74,
    hullH: 34,
    art: [
      '.........ORRRRRO............',
      '...........OO...............',
      '.......OOWWWWWOO............',
      '......OOBBBBBBBBO...........',
      '.....OOBBYYYYBBBBO..........',
      '..OOOBBBBBBBBBBBBBBBBOO.....',
      '.OOBBBBBBBBBBBBBBBBBBBBO....',
      '.ODDDDDDDDDDDDDDDDDDDDDDO...',
      '.OTTTTTTTTTTTTTTTTTTTTTTO...',
      '.OTWWTTWWTTWWTTWWTTWWTTTO...',
      '..OTTTTTTTTTTTTTTTTTTTTO....',
      '...OOOOOOOOOOOOOOOOOOOO.....'
    ]
  },
  {
    id: 'shilka',
    name: 'ZSU-23 SHILKA',
    code: 'AA',
    role: 'QUAD RADAR FLAK SPAA',
    vehicleClass: 'aa',
    isAA: true,
    avionicsNote: 'TRACKING PD (14km) • QUAD 23mm HYPER-FLAK • 4x STRELA SAM • 24x FLARES',
    radarModes: ['PD', 'ACM', 'SRC', 'OFF'],
    hasPD: true,
    maxRadarM: 14000,
    maxSpeed: 152,
    accel: 148,
    hpMax: 225,
    shellMax: 320,
    shellDmg: 18,
    shellSplash: 48,
    shellSpeed: 1120,
    shellBurst: 3,
    shellCooldown: 0.18,
    mgMax: 1200,
    mgCooldown: 0.04,
    atgmMax: 4,
    cmMax: 24,
    hullW: 72,
    hullH: 34,
    art: [
      '..........ORRO..............',
      '........OORRRROO............',
      '.......OOBBBBBBOO...........',
      '......OOBBYYBBBBBO..........',
      '....OOOBBBBBBBBBBBBOO.......',
      '..OOBBBBBBBBBBBBBBBBBBOO....',
      '.OOBBBBBBBBBBBBBBBBBBBBBO...',
      '.ODDDDDDDDDDDDDDDDDDDDDDDO..',
      '.OTTTTTTTTTTTTTTTTTTTTTTTO..',
      '.OTWWTTWWTTWWTTWWTTWWTTWTO..',
      '..OTTTTTTTTTTTTTTTTTTTTTO...',
      '...OOOOOOOOOOOOOOOOOOOOO....'
    ]
  }
];

// Long-Range Artillery Vehicles (>20km Range + MQ-9 Reaper Scout Drone!) (28x12 pixel art)
export const ARTILLERY_DEFS = [
  {
    id: 'paladin',
    name: 'M109 PALADIN',
    code: 'AR',
    role: '28KM SPG + MQ-9 REAPER',
    vehicleClass: 'artillery',
    isArtillery: true,
    hasReaper: true,
    avionicsNote: 'MQ-9 REAPER >20KM SPOTTER • 155mm EXCALIBUR HE (28km) • 1x ATGM • 16x FLR',
    radarModes: ['PD', 'SRC', 'ACM', 'OFF'],
    hasPD: true,
    maxRadarM: 30000,
    maxSpeed: 108,
    accel: 96,
    hpMax: 240,
    shellMax: 75,
    shellDmg: 165,
    shellSplash: 210,
    shellSpeed: 2400,
    shellBurst: 1,
    shellCooldown: 1.75,
    mgMax: 400,
    mgCooldown: 0.09,
    atgmMax: 1,
    cmMax: 16,
    hullW: 80,
    hullH: 36,
    art: [
      '......ORRO..................',
      '....OOLLLLOO................',
      '...OOBBBBBBBBO..............',
      '..OOBBBYYBBBBBBO............',
      '..OOBBBBBBBBBBBBOO..........',
      '..OOBBBBBBBBBBBBBBBBBBBOO...',
      '.OOBBBBBBBBBBBBBBBBBBBBBBO..',
      '.ODDDDDDDDDDDDDDDDDDDDDDDO..',
      '.OTTTTTTTTTTTTTTTTTTTTTTTO..',
      '.OTWWTTWWTTWWTTWWTTWWTTWTO..',
      '..OTTTTTTTTTTTTTTTTTTTTTO...',
      '...OOOOOOOOOOOOOOOOOOOOO....'
    ]
  },
  {
    id: 'smerch',
    name: 'BM-30 SMERCH',
    code: 'ML',
    role: '30KM ROCKET ARTILLERY',
    vehicleClass: 'artillery',
    isArtillery: true,
    hasReaper: true,
    avionicsNote: 'MQ-9 REAPER >20KM SPOTTER • 3x 300mm HE SALVO (30km) • 1x ATGM • 16x FLR',
    radarModes: ['PD', 'SRC', 'ACM', 'OFF'],
    hasPD: true,
    maxRadarM: 30000,
    maxSpeed: 118,
    accel: 105,
    hpMax: 215,
    shellMax: 90,
    shellDmg: 95,
    shellSplash: 185,
    shellSpeed: 2460,
    shellBurst: 3,
    shellCooldown: 2.35,
    mgMax: 350,
    mgCooldown: 0.1,
    atgmMax: 1,
    cmMax: 16,
    hullW: 82,
    hullH: 36,
    art: [
      '....OOWWWWWWOO..............',
      '...OORRRRRRRROO.............',
      '..OOWWWWWWWWWOO.............',
      '..OOBBBBBBBBBBO.....OOOO....',
      '..OOBBBBBBBBBBBBOO.OBYYBO...',
      '..OOBBBBBBBBBBBBBBBBBBBBOO..',
      '.OOBBBBBBBBBBBBBBBBBBBBBBO..',
      '.ODDDDDDDDDDDDDDDDDDDDDDDO..',
      '.OTTTTTTTTTTTTTTTTTTTTTTTO..',
      '.OTWWTTWWTTWWTTWWTTWWTTWTO..',
      '..OTTTTTTTTTTTTTTTTTTTTTO...',
      '...OOOOOOOOOOOOOOOOOOOOO....'
    ]
  }
];

// M142 HIMARS Tactical Missile Truck (3x Suborbital Ballistic Missiles + 3x TV-Guided Missiles!) (28x12 pixel art)
export const HIMARS_DEFS = [
  {
    id: 'himars',
    name: 'M142 HIMARS',
    code: 'HM',
    role: 'SUBORBITAL & TV ROCKET TRUCK',
    vehicleClass: 'himars',
    isHimars: true,
    avionicsNote: 'PD RADAR (18km) • 3x SUBORBITAL MSL [B] • 3x TV-GUIDED MSL [E] • GMLRS HE [SPC] • 20x FLR',
    radarModes: ['PD', 'SRC', 'ACM', 'OFF'],
    hasPD: true,
    maxRadarM: 18000,
    maxSpeed: 168,
    accel: 155,
    hpMax: 235,
    shellMax: 24,
    shellDmg: 58,
    shellSplash: 115,
    shellSpeed: 1080,
    shellBurst: 2,
    shellCooldown: 1.9,
    mgMax: 450,
    mgCooldown: 0.08,
    atgmMax: 0,
    suborbitalMax: 3,
    tvMissileMax: 3,
    cmMax: 20,
    hullW: 82,
    hullH: 36,
    art: [
      '.......OOOOOO...............',
      '.....OORRRRRROO.............',
      '....OOYYYYYYYYOO............',
      '...OOBBBBBBBBBBOO...OOOOO...',
      '..OOBBBBBBBBBBBBO..OBBLLBO..',
      '..OOBBBBBBBBBBBBOOOBBWWBBO..',
      '.OOBBBBBBBBBBBBBBBBBBBBBBBO.',
      '.ODDDDDDDDDDDDDDDDDDDDDDDDO.',
      '..OOTTTTOOOOTTTTOOOOTTTTOO..',
      '..OTWWWWTOOTWWWWTOOTWWWWTO..',
      '...OTTTTO...OTTTTO..OTTTTO..',
      '....OOOO.....OOOO....OOOO...'
    ]
  }
];

export const ALL_GROUND_DEFS = [...TANK_DEFS, ...AA_VEHICLE_DEFS, ...HIMARS_DEFS, ...ARTILLERY_DEFS];

export function getTankDef(id) {
  return ALL_GROUND_DEFS.find((d) => d.id === id) || TANK_DEFS[0];
}
