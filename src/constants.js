// World scale, terrain heightmap, aircraft definitions, palettes, and math helpers.

// Scale: 1 world pixel = 1.25 meters -> 16000 px = 20,000 meters (20.0 km) wide x 4.75 km tall!
export const WORLD_W = 16000;
export const WORLD_H = 3800;
export const BASE_Y = 3380;
export const PX_TO_M = 1.25;
export const LAKE_X1 = 6600;
export const LAKE_X2 = 9400;
export const WATER_Y = 3470;
export const SUN_POS = { x: 8000, y: 360 };
export const RADAR_RANGES = [4000, 8000, 16000]; // meters

export const BASES = {
  blue: { team: 'blue', x1: 480, x2: 1280, y: BASE_Y, hangarX: 370, radarX: 270, sockX: 1300, dir: 1 },
  red:  { team: 'red',  x1: 14720, x2: 15520, y: BASE_Y, hangarX: 15630, radarX: 15730, sockX: 14700, dir: -1 }
};

export const FFA_CALLSIGNS = ['ROGUE', 'MERC', 'REAPER', 'SHADOW', 'COBRA', 'APEX', 'HAVOC', 'TALON'];
export const FFA_PALETTES = ['red', 'emerald', 'purple', 'gold', 'cyan', 'drone'];

// Precompute crisp symmetrical terrain heightmap with mountain ridges, canyons & spire island
export const terrainHeights = new Float32Array(WORLD_W + 1);

export function buildTerrainProfile() {
  for (let x = 0; x <= WORLD_W; x++) {
    let h = BASE_Y;
    if (x < 220) {
      h = BASE_Y + (220 - x) * 0.85;
    } else if (x <= 1380) {
      h = BASE_Y;
    } else if (x < LAKE_X1) {
      const t = (x - 1380) / (LAKE_X1 - 1380);
      const env = Math.sin(t * Math.PI);
      const ridge = -Math.pow(Math.sin(t * Math.PI * 2.5), 2) * 540 * env;
      const valleys = Math.sin(t * Math.PI * 6.0) * 120 * env + Math.sin(t * Math.PI * 13.0) * 40 * env;
      const lakeSlope = Math.pow(t, 4) * (WATER_Y - BASE_Y);
      h = BASE_Y + ridge + valleys + lakeSlope;
    } else if (x <= LAKE_X2) {
      const lt = (x - LAKE_X1) / (LAKE_X2 - LAKE_X1);
      const basin = Math.sin(lt * Math.PI) * 110;
      const islandDist = Math.abs(lt - 0.5) / 0.11;
      const islandLift = islandDist < 1 ? Math.pow(Math.cos(islandDist * Math.PI * 0.5), 1.6) * 410 : 0;
      h = WATER_Y + basin - islandLift;
    } else if (x < 14620) {
      const t = (14620 - x) / (14620 - LAKE_X2);
      const env = Math.sin(t * Math.PI);
      const ridge = -Math.pow(Math.sin(t * Math.PI * 2.5), 2) * 540 * env;
      const valleys = Math.sin(t * Math.PI * 6.0) * 120 * env + Math.sin(t * Math.PI * 13.0) * 40 * env;
      const lakeSlope = Math.pow(t, 4) * (WATER_Y - BASE_Y);
      h = BASE_Y + ridge + valleys + lakeSlope;
    } else if (x <= 15780) {
      h = BASE_Y;
    } else {
      h = BASE_Y + (x - 15780) * 0.85;
    }
    if ((x > 1380 && x < 14620) || x < 220 || x > 15780) {
      h = Math.round(h / 3) * 3;
    }
    terrainHeights[x] = h;
  }
}
buildTerrainProfile();

export function getGroundY(x) {
  const cx = Math.max(0, Math.min(WORLD_W, x));
  const i = Math.floor(cx);
  const frac = cx - i;
  const h0 = terrainHeights[i];
  const h1 = terrainHeights[Math.min(WORLD_W, i + 1)];
  return h0 + (h1 - h0) * frac;
}

export function getSurfaceY(x) {
  return Math.min(getGroundY(x), WATER_Y);
}

export function isWaterAt(x) {
  return getGroundY(x) > WATER_Y;
}

// Raycast against terrain heightmap so hills block radar locks and SARH beams
export function hasLineOfSight(x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 24) return true;
  const steps = Math.ceil(dist / 28);
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    if (py > getGroundY(px) - 2) {
      return false;
    }
  }
  return true;
}

// Angle normalization helper (-PI .. +PI)
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export const AIRCRAFT_DEFS = [
  {
    id: 'sabre',
    name: 'F-86B SABRE',
    code: '86',
    role: 'AGILE SWEPT DOGFIGHTER',
    avionicsNote: 'AN/APG-30 (5.6km SRC/ACM) • 500x .50CAL • 4x AIM-9P IR',
    radarModes: ['SRC', 'ACM', 'OFF'],
    hasPD: false,
    maxRadarM: 5600,
    maxSpeed: 395,
    wepSpeed: 465,
    accel: 195,
    turnRate: 3.45,
    hpMax: 100,
    gunMax: 500,
    irMax: 4,
    sarhMax: 0,
    cmMax: 24,
    isJet: true,
    art: [
      '..OOOO..................',
      '..OBBBO.................',
      '...OBBBO....OOOOO.......',
      '...OBBBBO..OCCCCGO......',
      '..OOBBBBBBBBBCCCBBBOOOO.',
      'OOOBBYYYYBBBBBBBBBBBBYYO',
      'NNDDDDDLLLLDDDDDDDDDDDDO',
      '...OOOOOOLLLOOOOOOOOOOO.',
      '.......OOLLOO...........',
      '......OOOOOO............'
    ]
  },
  {
    id: 'mig21',
    name: 'MiG-21P FISHBED',
    code: '21',
    role: 'SUPERSONIC DELTA + PD',
    avionicsNote: 'RP-22 PULSE-DOPPLER (8.8km PD) • 2x IR • 2x SARH',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 8800,
    maxSpeed: 440,
    wepSpeed: 540,
    accel: 235,
    turnRate: 3.0,
    hpMax: 95,
    gunMax: 320,
    irMax: 2,
    sarhMax: 2,
    cmMax: 24,
    isJet: true,
    art: [
      '.OOOOO..................',
      '..OBBBO.................',
      '..OBBBBO.....OOOO.......',
      '...OBBBBO...OCCCGO...OO.',
      '..OOBBBBBBBBBCCCBBBBYYYO',
      'NNBBBBYYYYBBBBBBBBBBBBO.',
      'NNDDDDDLLLLLLLDDDDDDDDO.',
      '..OOOOOOLLLLLLOOOOOOOO..',
      '.....OOOOLLLLOO.........',
      '....OOOOOOOOO...........'
    ]
  },
  {
    id: 'phantom',
    name: 'F-4E PHANTOM II',
    code: 'F4',
    role: 'HEAVY TWIN-JET BVR ACE',
    avionicsNote: 'HIGH-POWER RADAR (12.5km) • 4x AIM-9P • 4x AIM-7B',
    radarModes: ['SRC', 'ACM', 'OFF'],
    hasPD: false,
    maxRadarM: 12500,
    maxSpeed: 430,
    wepSpeed: 525,
    accel: 220,
    turnRate: 2.6,
    hpMax: 135,
    gunMax: 480,
    irMax: 4,
    sarhMax: 4,
    cmMax: 36,
    isJet: true,
    art: [
      '.OOOO...................',
      '.OBBBO..................',
      '..OBBBO....OOOOOOO......',
      '..OBBBBO..OCCCCCGO......',
      '.OOBBBBBBBBCCCCBBBBBOOO.',
      'NNBBBBYYYYBBBBBBBBBBBBYO',
      'NNDDDDDDLLLLLLLDDDDDDDO.',
      '..OOOOOOLLLLLLLOOOOOO...',
      '......OOOLLLLOOO........',
      '.....OOOOOOOOO..........'
    ]
  },
  {
    id: 'tomcat',
    name: 'F-14T TOMCAT',
    code: '14',
    role: 'FLEET SUPERIORITY ACE',
    avionicsNote: 'AWG-9 LONG-RANGE PD (15.5km) • 4x AIM-9P • 4x AIM-7B',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 15500,
    maxSpeed: 445,
    wepSpeed: 545,
    accel: 230,
    turnRate: 3.2,
    hpMax: 120,
    gunMax: 450,
    irMax: 4,
    sarhMax: 4,
    cmMax: 32,
    isJet: true,
    art: [
      '.OOO..OOO...............',
      '..OBO..OBO..............',
      '..OBBO.OBBO..OOOOOO.....',
      '...OBBBBBBO.OCCCGCO.....',
      '.OOBBBBBBBBBBCCCCBBBBOO.',
      'NNBBBBYYYYYBBBBBBBBBBBYO',
      'NNDDDDDDLLLLLLLLDDDDDDDO',
      '..OOOOOOOLLLLLLOOOOOOO..',
      '.......OOLLLLOO.........',
      '......OOOOOOOO..........'
    ]
  }
];

export const PALETTES = {
  blue: {
    O: '#0b1324',
    B: '#38bdf8',
    L: '#bae6fd',
    D: '#0369a1',
    C: '#fde047',
    G: '#ffffff',
    Y: '#facc15',
    N: '#475569'
  },
  red: {
    O: '#1f090d',
    B: '#f43f5e',
    L: '#fda4af',
    D: '#9f1239',
    C: '#67e8f9',
    G: '#ffffff',
    Y: '#fde047',
    N: '#475569'
  },
  drone: {
    O: '#1e1b18',
    B: '#fb923c',
    L: '#fed7aa',
    D: '#c2410c',
    C: '#38bdf8',
    G: '#ffffff',
    Y: '#fef08a',
    N: '#475569'
  },
  emerald: {
    O: '#052e16',
    B: '#10b981',
    L: '#a7f3d0',
    D: '#047857',
    C: '#fde047',
    G: '#ffffff',
    Y: '#fef08a',
    N: '#475569'
  },
  purple: {
    O: '#2e1065',
    B: '#a855f7',
    L: '#e9d5ff',
    D: '#6b21a8',
    C: '#67e8f9',
    G: '#ffffff',
    Y: '#facc15',
    N: '#475569'
  },
  gold: {
    O: '#271c04',
    B: '#facc15',
    L: '#fef9c3',
    D: '#ca8a04',
    C: '#38bdf8',
    G: '#ffffff',
    Y: '#f97316',
    N: '#475569'
  },
  cyan: {
    O: '#083344',
    B: '#06b6d4',
    L: '#cffafe',
    D: '#0e7490',
    C: '#fde047',
    G: '#ffffff',
    Y: '#fb7185',
    N: '#475569'
  }
};

export function getDef(id) {
  return AIRCRAFT_DEFS.find((d) => d.id === id) || AIRCRAFT_DEFS[0];
}
