// Naval theater constants, 4 playable pixel warships, and 4 carrier strike bombers.
import { WORLD_W, PALETTES } from './constants.js';

export const SEA_SURFACE_Y = 3160;
export const SEA_FLOOR_Y = 3760;

// Friendly Blue Aircraft Carrier deck geometry (used in Carrier Bomber mode)
export const CARRIER_BLUE = {
  team: 'blue',
  x: 1180,
  deckY: SEA_SURFACE_Y - 30,
  deckX1: 860,
  deckX2: 1500,
  islandX: 1010,
  hangarX: 1020,
  dir: 1
};

export const SEA_FFA_CALLSIGNS = [
  'KRAKEN', 'TRIDENT', 'CORSAIR', 'TYPHOON', 'NEMESIS', 'IRONCLAD', 'VANGUARD', 'LEVIATHAN'
];

export const SHIP_PALETTES = {
  blue:    { O: '#091526', B: '#3b82f6', L: '#93c5fd', D: '#1d4ed8', S: '#64748b', W: '#e2e8f0', Y: '#facc15', R: '#38bdf8' },
  red:     { O: '#24080e', B: '#e11d48', L: '#fda4af', D: '#881337', S: '#64748b', W: '#f1f5f9', Y: '#fde047', R: '#fb7185' },
  drone:   { O: '#1f160d', B: '#f97316', L: '#fed7aa', D: '#9a3412', S: '#78716c', W: '#fef3c7', Y: '#fef08a', R: '#fb923c' },
  emerald: { O: '#052e16', B: '#10b981', L: '#a7f3d0', D: '#047857', S: '#64748b', W: '#ecfdf5', Y: '#fef08a', R: '#34d399' },
  purple:  { O: '#2e1065', B: '#a855f7', L: '#e9d5ff', D: '#6b21a8', S: '#64748b', W: '#faf5ff', Y: '#facc15', R: '#c084fc' },
  gold:    { O: '#271c04', B: '#eab308', L: '#fef08a', D: '#a16207', S: '#78716c', W: '#ffffff', Y: '#f97316', R: '#38bdf8' },
  cyan:    { O: '#083344', B: '#06b6d4', L: '#cffafe', D: '#0e7490', S: '#64748b', W: '#ecfeff', Y: '#fb7185', R: '#22d3ee' }
};

// 4 Playable Pixel Warships (36x14 pixel art, facing right)
export const SHIP_DEFS = [
  {
    id: 'arleigh',
    name: 'DDG-51 ARLEIGH',
    code: 'DD',
    role: 'AEGIS MISSILE DESTROYER',
    avionicsNote: 'AN/SPY-1D PD (14km) • 127mm HE • 20mm CIWS • 6x ASM • 4x TORP',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 14000,
    maxSpeed: 122,
    accel: 78,
    hpMax: 260,
    shellMax: 140,
    shellDmg: 42,
    shellSplash: 58,
    shellSpeed: 760,
    shellBurst: 1,
    shellCooldown: 0.95,
    gatlingMax: 900,
    gatlingCooldown: 0.06,
    asmMax: 6,
    torpMax: 4,
    cmMax: 24,
    hullW: 112,
    hullH: 36,
    art: [
      '...............OO...................',
      '..............ORRO..................',
      '.............OSSSSO.................',
      '...........OOSSSSSSOO...............',
      '..........OSSSSWWSSSSO..............',
      '......OO..OSSSSSSSSSSO..OO..........',
      '.....OSSSOOSSSSSSSSSSOOSSSO.........',
      '..OOOOSSSOOSSSSSSSSSSOOSSSOOOOOO....',
      '.OBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBOO..',
      '.OBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBO.',
      '..OLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLO.',
      '..ODDDDDDDDDDDDDDDDDDDDDDDDDDDDDDO..',
      '...ODDDDDDDDDDDDDDDDDDDDDDDDDDDDO...',
      '....OOOOOOOOOOOOOOOOOOOOOOOOOOOO....'
    ]
  },
  {
    id: 'kraken',
    name: 'CGN-90 KRAKEN',
    code: 'CG',
    role: 'NEXT-GEN RAIL-HE CRUISER',
    avionicsNote: 'LONG-RANGE PD (16km) • 155mm HYPER-HE • 30mm CIWS • 6x ASM • 2x TORP',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 16000,
    maxSpeed: 108,
    accel: 68,
    hpMax: 340,
    shellMax: 120,
    shellDmg: 68,
    shellSplash: 82,
    shellSpeed: 900,
    shellBurst: 1,
    shellCooldown: 1.25,
    gatlingMax: 1000,
    gatlingCooldown: 0.055,
    asmMax: 6,
    torpMax: 2,
    cmMax: 28,
    hullW: 124,
    hullH: 40,
    art: [
      '..............OOOO..................',
      '.............ORRRRO.................',
      '............OSSSSSSO................',
      '..........OOSSSSSSSSOO..............',
      '.........OSSSSWWWWSSSSO.............',
      '.....OOO.OSSSSSSSSSSSSO.OOO.........',
      '....OYYSOOSSSSSSSSSSSSOOSSYO........',
      '.OOOOSSSOOSSSSSSSSSSSSOOSSSOOOOOO...',
      'OBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBOO.',
      'OBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBO',
      '.OLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLO',
      '..ODDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDO.',
      '...ODDDDDDDDDDDDDDDDDDDDDDDDDDDDDO..',
      '....OOOOOOOOOOOOOOOOOOOOOOOOOOOOO...'
    ]
  },
  {
    id: 'viper',
    name: 'FFG-77 VIPER',
    code: 'FF',
    role: 'STEALTH TORPEDO CORVETTE',
    avionicsNote: 'LOW-RCS RADAR (11km) • 76mm RAPID HE • CIWS • 4x ASM • 8x TORP',
    radarModes: ['SRC', 'ACM', 'OFF'],
    hasPD: false,
    maxRadarM: 11000,
    maxSpeed: 156,
    accel: 104,
    hpMax: 210,
    shellMax: 180,
    shellDmg: 28,
    shellSplash: 46,
    shellSpeed: 740,
    shellBurst: 1,
    shellCooldown: 0.62,
    gatlingMax: 800,
    gatlingCooldown: 0.065,
    asmMax: 4,
    torpMax: 8,
    cmMax: 32,
    hullW: 98,
    hullH: 32,
    art: [
      '....................................',
      '................OO..................',
      '...............ORRO.................',
      '..............OSSSSO................',
      '............OOSSSSSSOO..............',
      '...........OSSSSWWSSSSO.............',
      '........OOOSSSSSSSSSSSSOOO..........',
      '....OOOOSSSSSSSSSSSSSSSSSSOOOO......',
      '..OBBBBBBBBBBBBBBBBBBBBBBBBBBBBOO...',
      '.OBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBO.',
      '..OLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLO.',
      '...ODDDDDDDDDDDDDDDDDDDDDDDDDDDDDO..',
      '....ODDDDDDDDDDDDDDDDDDDDDDDDDDDO...',
      '.....OOOOOOOOOOOOOOOOOOOOOOOOOOO....'
    ]
  },
  {
    id: 'titan',
    name: 'BBG-01 TITAN',
    code: 'BB',
    role: 'ARSENAL DREADNOUGHT',
    avionicsNote: 'PHASED PD (15km) • 3x 406mm HE SALVO • QUAD CIWS • 8x ASM • 4x TORP',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 15000,
    maxSpeed: 88,
    accel: 54,
    hpMax: 460,
    shellMax: 180,
    shellDmg: 48,
    shellSplash: 74,
    shellSpeed: 800,
    shellBurst: 3,
    shellCooldown: 1.75,
    gatlingMax: 1200,
    gatlingCooldown: 0.045,
    asmMax: 8,
    torpMax: 4,
    cmMax: 36,
    hullW: 138,
    hullH: 44,
    art: [
      '.............OOOOOO.................',
      '............ORRRRRRO................',
      '...........OSSSSSSSSO...............',
      '.........OOSSSSSSSSSSOO.............',
      '........OSSSSWWWWWWSSSSO............',
      '...OOOO.OSSSSSSSSSSSSSSO.OOOO.......',
      '..OYYSSOOSSSSSSSSSSSSSSOOSSYYO......',
      'OOOSSSOOOSSSSSSSSSSSSSSOOOSSSOOOOO..',
      'OBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBOO',
      'OBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBO',
      'OLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLO',
      '.ODDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDO.',
      '..ODDDDDDDDDDDDDDDDDDDDDDDDDDDDDDO..',
      '...OOOOOOOOOOOOOOOOOOOOOOOOOOOOOO...'
    ]
  }
];

// 4 Playable Carrier Strike Bombers for Sea Bomber Mode (24x10 pixel art, compatible with PALETTES)
export const BOMBER_DEFS = [
  {
    id: 'intruder',
    name: 'A-6B INTRUDER',
    code: 'A6',
    role: 'HEAVY CARRIER BOMBER',
    avionicsNote: 'SEA-SEARCH RADAR (11km) • 10x 1000lb BOMBS • 24x FLARES • 350x GUN',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 11000,
    maxSpeed: 375,
    wepSpeed: 440,
    accel: 185,
    turnRate: 2.75,
    hpMax: 150,
    gunMax: 350,
    bombMax: 10,
    bombDmg: 155,
    bombSplash: 95,
    irMax: 0,
    sarhMax: 0,
    cmMax: 24,
    isJet: true,
    isBomber: true,
    art: [
      '.OOOO...................',
      '.OBBBO..................',
      '..OBBBO.....OOOOOO......',
      '..OBBBBO...OCCCCCCGO....',
      '.OOBBBBBBBBCCCCCCCCBOOO.',
      'NNBBBBYYYYBBBBBBBBBBBBYO',
      'NNDDDDDDLLLLLLLDDDDDDDO.',
      '..OOOOOOLLLLLLLOOOOOO...',
      '......OOYYYYYYOO........',
      '.....OOOOOOOOOO.........'
    ]
  },
  {
    id: 'dauntless',
    name: 'SBD-X DIVE BOMBER',
    code: 'SB',
    role: 'PRECISION DIVE BOMBER',
    avionicsNote: 'SURFACE RADAR (8km) • 8x ARMOR-PIERCING BOMBS • HIGH AGILITY • 28x FLARES',
    radarModes: ['SRC', 'ACM', 'OFF'],
    hasPD: false,
    maxRadarM: 8000,
    maxSpeed: 355,
    wepSpeed: 415,
    accel: 180,
    turnRate: 3.35,
    hpMax: 130,
    gunMax: 420,
    bombMax: 8,
    bombDmg: 180,
    bombSplash: 82,
    irMax: 0,
    sarhMax: 0,
    cmMax: 28,
    isJet: false,
    isBomber: true,
    art: [
      '..OOOO..................',
      '..OBBBO.................',
      '...OBBBO....OOOOOOO.....',
      '...OBBBBO..OCCCGCCGO....',
      '..OOBBBBBBBBCCCCCCBBBOO.',
      'OOOBBYYYYBBBBBBBBBBBBYYO',
      '..ODDDDDLLLLLLLDDDDDDDO.',
      '...OOOOOOLLLLLOOOOOOOO..',
      '.......OOYYYYOO.........',
      '......OOOOOOOO..........'
    ]
  },
  {
    id: 'corsair',
    name: 'A-7E CORSAIR II',
    code: 'A7',
    role: 'FAST STRIKE BOMBER',
    avionicsNote: 'DOPPLER RADAR (12km) • 8x GLIDE BOMBS • FAST WEP • 30x FLARES',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 12000,
    maxSpeed: 420,
    wepSpeed: 505,
    accel: 215,
    turnRate: 3.05,
    hpMax: 125,
    gunMax: 400,
    bombMax: 8,
    bombDmg: 145,
    bombSplash: 90,
    irMax: 0,
    sarhMax: 0,
    cmMax: 30,
    isJet: true,
    isBomber: true,
    art: [
      '.OOOO...................',
      '..OBBBO.................',
      '..OBBBBO....OOOOO.......',
      '...OBBBBO..OCCCCGO......',
      '..OOBBBBBBBBCCCCBBBBBOO.',
      'NNBBBBYYYYBBBBBBBBBBBBYO',
      'NNDDDDDLLLLLLLDDDDDDDDO.',
      '..OOOOOOLLLLLLOOOOOOOO..',
      '......OOYYYYOO..........',
      '.....OOOOOOOO...........'
    ]
  },
  {
    id: 'hornet',
    name: 'F/A-18B STRIKE',
    code: '18',
    role: 'SUPERSONIC CARRIER STRIKE',
    avionicsNote: 'APG-73 PD (14km) • 6x SMART BOMBS • 2x IR • 36x FLARES',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 14000,
    maxSpeed: 435,
    wepSpeed: 530,
    accel: 225,
    turnRate: 3.25,
    hpMax: 135,
    gunMax: 460,
    bombMax: 6,
    bombDmg: 190,
    bombSplash: 102,
    irMax: 2,
    sarhMax: 0,
    cmMax: 36,
    isJet: true,
    isBomber: true,
    art: [
      '.OOO..OOO...............',
      '..OBO..OBO..............',
      '..OBBO.OBBO..OOOOOO.....',
      '...OBBBBBBO.OCCCGCO.....',
      '.OOBBBBBBBBBBCCCCBBBBOO.',
      'NNBBBBYYYYYBBBBBBBBBBBYO',
      'NNDDDDDDLLLLLLLLDDDDDDDO',
      '..OOOOOOOLLLLLLOOOOOOO..',
      '.......OOYYYYOO.........',
      '......OOOOOOOO..........'
    ]
  }
];

export function getShipDef(id) {
  return SHIP_DEFS.find((d) => d.id === id) || SHIP_DEFS[0];
}

export function getBomberDef(id) {
  return BOMBER_DEFS.find((d) => d.id === id) || BOMBER_DEFS[0];
}

export function isSeaTheaterValid(theater) {
  return theater === 'SEA';
}

export { WORLD_W, PALETTES };
