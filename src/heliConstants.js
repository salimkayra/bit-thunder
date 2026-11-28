// Helicopter theater constants, 4 playable pixel gunships (28x12), and Helicopter palettes.
export const HELI_FFA_CALLSIGNS = [
  'APACHE', 'COBRA', 'HAVOC', 'HOKUM', 'VALKYRIE', 'VENOM', 'HORNET', 'MANTIS'
];

export const HELI_PALETTES = {
  blue:    { O: '#091526', B: '#3b82f6', L: '#93c5fd', D: '#1d4ed8', C: '#fde047', G: '#ffffff', S: '#64748b', R: '#38bdf8' },
  red:     { O: '#24080e', B: '#e11d48', L: '#fda4af', D: '#881337', C: '#67e8f9', G: '#ffffff', S: '#64748b', R: '#fb7185' },
  drone:   { O: '#1f160d', B: '#f97316', L: '#fed7aa', D: '#9a3412', C: '#38bdf8', G: '#ffffff', S: '#78716c', R: '#fb923c' },
  emerald: { O: '#052e16', B: '#10b981', L: '#a7f3d0', D: '#047857', C: '#fde047', G: '#ffffff', S: '#64748b', R: '#34d399' },
  purple:  { O: '#2e1065', B: '#a855f7', L: '#e9d5ff', D: '#6b21a8', C: '#67e8f9', G: '#ffffff', S: '#64748b', R: '#c084fc' },
  gold:    { O: '#271c04', B: '#eab308', L: '#fef9c3', D: '#a16207', C: '#38bdf8', G: '#ffffff', S: '#78716c', R: '#38bdf8' },
  cyan:    { O: '#083344', B: '#06b6d4', L: '#cffafe', D: '#0e7490', C: '#fde047', G: '#ffffff', S: '#64748b', R: '#22d3ee' }
};

// 4 Playable Pixel Attack Helicopters (28x12 pixel art, facing right; spinning rotors rendered live!)
export const HELI_DEFS = [
  {
    id: 'apache',
    name: 'AH-64D APACHE',
    code: '64',
    role: 'LONGBOW ANTI-ARMOR GUNSHIP',
    avionicsNote: 'LONGBOW PD RADAR (11km) • 30mm CHAIN GUN • 8x HELLFIRE ATGM • 4x STINGER IR • 28x FLR',
    radarModes: ['PD', 'ACM', 'SRC', 'OFF'],
    hasPD: true,
    maxRadarM: 11000,
    maxSpeed: 310,
    climbSpeed: 245,
    accel: 340,
    hpMax: 185,
    gunMax: 650,
    gunDmg: 15,
    gunCooldown: 0.075,
    atgmMax: 8,
    irMax: 4,
    cmMax: 28,
    hullW: 82,
    hullH: 34,
    art: [
      '.............OORROO.........',
      '...............OO...........',
      '..OO........OOBBBBOO........',
      '.OBBO......OBBBBBCCGO.......',
      '.OBBBO....OBBBBBBCCCGO......',
      '..OBBBBBBBBBBBBBBBCCBBBOO...',
      '...ODDDDDDDDDDDDDDDDDDDDDO..',
      '..........OOSSSSSSSSOO......',
      '..........OODDDDDDDDO.......',
      '.........OO..OO..OO.........',
      '........OSSSSSSSSSSO........',
      '.........OOOOOOOOOO.........'
    ]
  },
  {
    id: 'ka52',
    name: 'KA-52 ALLIGATOR',
    code: '52',
    role: 'COAXIAL RECON GUNSHIP',
    avionicsNote: 'ARBALET PD (12km) • 30mm AUTOCANNON • 6x VIKHR ATGM • 4x IGLA IR • 32x FLR',
    radarModes: ['PD', 'ACM', 'SRC', 'OFF'],
    hasPD: true,
    maxRadarM: 12000,
    maxSpeed: 345,
    climbSpeed: 270,
    accel: 390,
    hpMax: 170,
    gunMax: 580,
    gunDmg: 16,
    gunCooldown: 0.08,
    atgmMax: 6,
    irMax: 4,
    cmMax: 32,
    hullW: 82,
    hullH: 34,
    art: [
      '..............OORRO.........',
      '...............OO...........',
      '.OOO........OOBBBBOO........',
      '.OBBO......OBBBBBBCCGO......',
      '..OBBO....OBBBBBBBCCCGO.....',
      '..OBBBBBBBBBBBBBBBBBBCCBOO..',
      '...ODDDDDDDDDDDDDDDDDDDDDO..',
      '...........OSSSSSSSSO.......',
      '...........ODDDDDDDDO.......',
      '............OO...OO.........',
      '...........OO.....OO........',
      '............................'
    ]
  },
  {
    id: 'viper_heli',
    name: 'AH-1Z VIPER',
    code: '1Z',
    role: 'AGILE MARINE ATTACK HELI',
    avionicsNote: 'TARGETING RADAR (10km) • 20mm ROTARY • 4x HELLFIRE • 6x SIDEWINDER IR • 30x FLR',
    radarModes: ['SRC', 'ACM', 'PD', 'OFF'],
    hasPD: true,
    maxRadarM: 10000,
    maxSpeed: 360,
    climbSpeed: 285,
    accel: 420,
    hpMax: 155,
    gunMax: 780,
    gunDmg: 12,
    gunCooldown: 0.055,
    atgmMax: 4,
    irMax: 6,
    cmMax: 30,
    hullW: 80,
    hullH: 32,
    art: [
      '...............OO...........',
      '..............ORRO..........',
      '.OO..........OOBBBOO........',
      '.OBBO.......OBBBBBCCGO......',
      '..OBBBBBBBBBBBBBBBCCCGO.....',
      '...ODDDDDDDDDDDDDDDDBBBBOO..',
      '...........OOSSSSSSSOO......',
      '...........OODDDDDDDO.......',
      '..........OO..OO..OO........',
      '.........OSSSSSSSSSSO.......',
      '..........OOOOOOOOOO........',
      '............................'
    ]
  },
  {
    id: 'hind',
    name: 'MI-24P HIND',
    code: '24',
    role: 'ARMORED FLYING TANK',
    avionicsNote: 'ARMORED HULL (245 HP) • TWIN 30mm HEAVY • 6x SHTURM ATGM • 2x R-60 IR • 28x FLR',
    radarModes: ['SRC', 'ACM', 'OFF'],
    hasPD: false,
    maxRadarM: 9500,
    maxSpeed: 325,
    climbSpeed: 225,
    accel: 315,
    hpMax: 245,
    gunMax: 600,
    gunDmg: 20,
    gunCooldown: 0.085,
    atgmMax: 6,
    irMax: 2,
    cmMax: 28,
    hullW: 86,
    hullH: 36,
    art: [
      '.............OORRO..........',
      '..............OO............',
      '.OOO.......OOBBBBBBO........',
      '.OBBO.....OBBBBBBBBCCGO.....',
      '..OBBO...OBBBBBBBBBBCCGO....',
      '..OBBBBBBBBBBBBBBBBBBBCCBO..',
      '..ODDDDDDDDDDDDDDDDDDDDDDDO.',
      '........OOOSSSSSSSSSSOOO....',
      '........OOODDDDDDDDDDOOO....',
      '...........OO.....OO........',
      '..........OO.......OO.......',
      '............................'
    ]
  }
];

export function getHeliDef(id) {
  return HELI_DEFS.find((d) => d.id === id) || HELI_DEFS[0];
}
