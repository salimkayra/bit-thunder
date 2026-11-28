// Shared mutable game state, canvas bindings, entity pools, and UI notifications.
import { WORLD_W, BASE_Y } from './constants.js';
import { disableCanvasSmoothing } from './sprites.js';

export const state = {
  skyCanvas: null,
  skyCtx: null,
  radarCanvas: null,
  radarCtx: null,
  rwrCanvas: null,
  rwrCtx: null,

  screenW: 1280,
  screenH: 720,

  gameState: 'MENU', // 'MENU' | 'PLAYING' | 'GAMEOVER'
  isPausedForHelp: false,
  theater: 'AIR', // 'AIR' | 'SEA' | 'GROUND' | 'HELI' | 'COMBINED'
  selectedMode: 'dogfight',
  selectedPlaneId: 'sabre',
  selectedShipId: 'arleigh',
  selectedBomberId: 'intruder',
  selectedTankId: 'abrams',
  selectedHeliId: 'apache',
  selectedCombinedCat: 'plane', // 'plane' | 'heli' | 'ground' | 'sea'
  artilleryEnabled: true,
  submarinesEnabled: true,
  strikeDifficulty: 'NORMAL', // 'EASY' | 'NORMAL' | 'HARD' | 'ACE' for Bomber & Strike missions!
  steerMode: 'KB', // 'KB' | 'MOUSE'
  radarRangeIdx: 1,

  cam: { x: WORLD_W / 2, y: BASE_Y - 950, targetX: WORLD_W / 2, targetY: BASE_Y - 950, shake: 0 },

  planes: [],
  ships: [],
  tanks: [],
  helicopters: [],
  drones: [],
  groundTargets: [],
  pilots: [],
  bullets: [],
  shells: [],
  torpedoes: [],
  bombs: [],
  missiles: [],
  countermeasures: [],
  particles: [],
  nextEntityId: 1,

  match: {
    blueScore: 0,
    redScore: 0,
    playerDeaths: 0,
    wave: 1,
    waveCooldown: 0,
    playerLives: 3,
    respawnTimer: 0,
    radarSweepPhase: 0,
    timeSec: 0,
    alertText: '',
    alertClass: '',
    alertTimer: 0,
    academyStep: 1,
    academyDoneTimer: 0
  },

  killstreak: {
    kills: 0,
    tokens: 0,
    bomberUnlocked: false, // tokens >= 10
    a10Unlocked: false,    // tokens >= 20
    heliUnlocked: false,   // tokens >= 25
    activeStreak: null,    // null | 'bomber' | 'a10' | 'heli' | 'seaplane' | 'independence_x' | 'seahawk_plane'
    savedTank: null,
    savedShip: null
  },

  playerPlane: null,
  playerShip: null,
  playerTank: null,
  playerHeli: null,
  playerPilot: null,
  activeDrone: null,
  activeGuidedMissile: null,
  activeLobbyMatch: null,

  keys: {},
  touchState: {
    up: false,
    down: false,
    ccw: false,
    cw: false,
    gun: false,
    gatling: false
  },
  mouseState: {
    clientX: 1280 * 0.65,
    clientY: 720 * 0.45,
    down: false
  },
  isTouchDevice: false,
  mobileControlsForced: false
};

export const TOKENS_PER_KILL = 5;
export const TOKEN_COSTS = {
  bomber: 10,
  a10: 20,
  heli: 25
};
export const SEA_TOKEN_COSTS = {
  seaplane: 10,
  independence_x: 20,
  seahawk_plane: 25
};

export const STRIKE_DIFFICULTY_ORDER = ['EASY', 'NORMAL', 'HARD', 'ACE'];
export const STRIKE_DIFFICULTIES = {
  EASY: {
    id: 'EASY',
    label: 'EASY',
    btnClass: 'bg-emerald-600 text-white',
    enemyHpMult: 0.72,
    aaRateMult: 0.55,
    samCdMult: 1.55,
    aaDmgMult: 0.6,
    extraEscorts: 0,
    extraTargets: -1,
    playerLives: 5
  },
  NORMAL: {
    id: 'NORMAL',
    label: 'NORMAL',
    btnClass: 'bg-sky-600 text-white',
    enemyHpMult: 1.0,
    aaRateMult: 1.0,
    samCdMult: 1.0,
    aaDmgMult: 1.0,
    extraEscorts: 0,
    extraTargets: 0,
    playerLives: 3
  },
  HARD: {
    id: 'HARD',
    label: 'HARD',
    btnClass: 'bg-amber-500 text-slate-950',
    enemyHpMult: 1.25,
    aaRateMult: 1.45,
    samCdMult: 0.7,
    aaDmgMult: 1.35,
    extraEscorts: 1,
    extraTargets: 1,
    playerLives: 3
  },
  ACE: {
    id: 'ACE',
    label: 'ACE',
    btnClass: 'bg-rose-600 text-white',
    enemyHpMult: 1.5,
    aaRateMult: 1.85,
    samCdMult: 0.48,
    aaDmgMult: 1.7,
    extraEscorts: 2,
    extraTargets: 2,
    playerLives: 2
  }
};

export function getStrikeDifficultyConfig(diffId = state.strikeDifficulty) {
  const key = String(diffId || 'NORMAL').toUpperCase();
  return STRIKE_DIFFICULTIES[key] || STRIKE_DIFFICULTIES.NORMAL;
}

export function setStrikeDifficulty(diffId = null) {
  if (diffId && STRIKE_DIFFICULTIES[String(diffId).toUpperCase()]) {
    state.strikeDifficulty = String(diffId).toUpperCase();
  } else {
    const idx = STRIKE_DIFFICULTY_ORDER.indexOf(state.strikeDifficulty || 'NORMAL');
    state.strikeDifficulty = STRIKE_DIFFICULTY_ORDER[(idx + 1) % STRIKE_DIFFICULTY_ORDER.length];
  }
  return getStrikeDifficultyConfig();
}

export function detectMobileDevice() {
  if (typeof window === 'undefined' && typeof navigator === 'undefined') return false;
  const hasTouch =
    (typeof window !== 'undefined' && ('ontouchstart' in window || (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches))) ||
    (typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 || /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || '')));
  return Boolean(hasTouch);
}

export function initCanvases() {
  state.skyCanvas = document.getElementById('sky-canvas');
  state.skyCtx = state.skyCanvas.getContext('2d');
  state.radarCanvas = document.getElementById('radar-canvas');
  state.radarCtx = state.radarCanvas.getContext('2d');
  state.rwrCanvas = document.getElementById('rwr-canvas');
  state.rwrCtx = state.rwrCanvas.getContext('2d');
  state.isTouchDevice = detectMobileDevice();
  resizeCanvases();
  state.mouseState.clientX = state.screenW * 0.65;
  state.mouseState.clientY = state.screenH * 0.45;
}

export function resizeCanvases() {
  if (typeof window === 'undefined' || !state.skyCanvas) return;
  const vv = window.visualViewport;
  state.screenW = Math.max(320, Math.round(vv ? vv.width : (window.innerWidth || document.documentElement.clientWidth)));
  state.screenH = Math.max(240, Math.round(vv ? vv.height : (window.innerHeight || document.documentElement.clientHeight)));
  state.skyCanvas.width = state.screenW;
  state.skyCanvas.height = state.screenH;
  disableCanvasSmoothing(state.skyCtx);
  disableCanvasSmoothing(state.radarCtx);
  disableCanvasSmoothing(state.rwrCtx);
}

export function resetEntities() {
  state.planes = [];
  state.ships = [];
  state.tanks = [];
  state.helicopters = [];
  state.drones = [];
  state.groundTargets = [];
  state.pilots = [];
  state.bullets = [];
  state.shells = [];
  state.torpedoes = [];
  state.bombs = [];
  state.missiles = [];
  state.countermeasures = [];
  state.particles = [];
  state.playerPlane = null;
  state.playerShip = null;
  state.playerTank = null;
  state.playerHeli = null;
  state.playerPilot = null;
  state.activeDrone = null;
  state.activeGuidedMissile = null;
  state.killstreak.kills = 0;
  state.killstreak.tokens = 0;
  state.killstreak.bomberUnlocked = false;
  state.killstreak.a10Unlocked = false;
  state.killstreak.heliUnlocked = false;
  state.killstreak.activeStreak = null;
  state.killstreak.savedTank = null;
  state.killstreak.savedShip = null;
  state.match.blueScore = 0;
  state.match.redScore = 0;
  state.match.playerDeaths = 0;
  state.match.wave = 1;
  state.match.waveCooldown = 0;
  state.match.playerLives = 3;
  state.match.respawnTimer = 0;
  state.match.alertTimer = 0;
  state.match.academyStep = 1;
  state.match.academyDoneTimer = 0;
}

export function pushEventToast(text, colorClass = 'text-amber-300 border-amber-400') {
  if (state.gameState !== 'PLAYING' || typeof document === 'undefined') return;
  const feed = document.getElementById('event-feed');
  if (!feed) return;
  const div = document.createElement('div');
  div.className = `kill-toast bg-slate-950/90 border-2 ${colorClass} px-3 py-1 rounded font-pixel text-[10px] sm:text-xs shadow-lg`;
  div.textContent = text;
  feed.appendChild(div);
  setTimeout(() => {
    if (div.parentNode) div.parentNode.removeChild(div);
  }, 2200);
}

export function triggerAlertBanner(text, styleClass, duration = 1.6) {
  state.match.alertText = text;
  state.match.alertClass = styleClass;
  state.match.alertTimer = duration;
}

export function getDamageColor(val) {
  return val >= 0.75 ? '#4ade80' : val >= 0.45 ? '#facc15' : val >= 0.22 ? '#fb923c' : '#ef4444';
}

const DOLL_SVG_IDS = {
  plane: 'doll-svg-plane',
  ship: 'doll-svg-ship',
  tank: 'doll-svg-tank',
  heli: 'doll-svg-heli'
};

const DOLL_PART_IDS = {
  plane: ['doll-radar', 'doll-wings', 'doll-engine', 'doll-tail'],
  ship: ['doll-ship-radar', 'doll-ship-weapons', 'doll-ship-engine', 'doll-ship-hull'],
  tank: ['doll-tank-radar', 'doll-tank-weapons', 'doll-tank-engine', 'doll-tank-hull'],
  heli: ['doll-heli-radar', 'doll-heli-rotors', 'doll-heli-engine', 'doll-heli-tail']
};

export function updateHullPaperDoll(kind, parts, name, hpPct, noteText = null, noteClass = null) {
  if (typeof document === 'undefined') return;
  const activeKind = DOLL_SVG_IDS[kind] ? kind : 'plane';

  for (const [k, svgId] of Object.entries(DOLL_SVG_IDS)) {
    const svg = document.getElementById(svgId);
    if (!svg) continue;
    if (k === activeKind) svg.classList.remove('hidden');
    else svg.classList.add('hidden');
  }

  const partIds = DOLL_PART_IDS[activeKind];
  const values = [parts.c1, parts.c2, parts.c3, parts.c4];
  for (let i = 0; i < partIds.length; i++) {
    const el = document.getElementById(partIds[i]);
    if (el) el.setAttribute('fill', getDamageColor(values[i] !== undefined ? values[i] : 1));
  }

  const nameEl = document.getElementById('doll-name');
  if (nameEl && name !== undefined) nameEl.textContent = name;
  const hpEl = document.getElementById('doll-hp');
  if (hpEl && hpPct !== undefined) hpEl.textContent = `${hpPct}%`;
  const noteEl = document.getElementById('doll-note');
  if (noteEl && noteText !== null) {
    noteEl.textContent = noteText;
    if (noteClass) noteEl.className = noteClass;
  }
}

export function syncKillstreakAffordability() {
  const ks = state.killstreak;
  if (state.selectedMode === 'sea_token_war') {
    ks.bomberUnlocked = ks.tokens >= SEA_TOKEN_COSTS.seaplane;
    ks.a10Unlocked = ks.tokens >= SEA_TOKEN_COSTS.independence_x;
    ks.heliUnlocked = ks.tokens >= SEA_TOKEN_COSTS.seahawk_plane;
  } else {
    ks.bomberUnlocked = ks.tokens >= TOKEN_COSTS.bomber;
    ks.a10Unlocked = ks.tokens >= TOKEN_COSTS.a10;
    ks.heliUnlocked = ks.tokens >= TOKEN_COSTS.heli;
  }
}

export function recordKillstreakKill(killer) {
  const isTokenMode = state.selectedMode === 'ground_killstreak' || state.selectedMode === 'sea_token_war';
  if (!isTokenMode || !killer || !killer.isPlayer) return;
  const ks = state.killstreak;
  const prevTokens = ks.tokens;
  ks.kills++;
  ks.tokens += TOKENS_PER_KILL;
  syncKillstreakAffordability();

  if (state.selectedMode === 'sea_token_war') {
    if (prevTokens < SEA_TOKEN_COSTS.seahawk_plane && ks.tokens >= SEA_TOKEN_COSTS.seahawk_plane) {
      pushEventToast(`🪙 +${TOKENS_PER_KILL} TOKENS (${ks.tokens} TKN) — SEA HAWK PLANE (${SEA_TOKEN_COSTS.seahawk_plane}) READY! PRESS [K] MENU`, 'text-cyan-300 border-cyan-400');
    } else if (prevTokens < SEA_TOKEN_COSTS.independence_x && ks.tokens >= SEA_TOKEN_COSTS.independence_x) {
      pushEventToast(`🪙 +${TOKENS_PER_KILL} TOKENS (${ks.tokens} TKN) — INDEPENDENCE X (20) READY! PRESS [K] MENU`, 'text-emerald-300 border-emerald-400');
    } else if (prevTokens < SEA_TOKEN_COSTS.seaplane && ks.tokens >= SEA_TOKEN_COSTS.seaplane) {
      pushEventToast(`🪙 +${TOKENS_PER_KILL} TOKENS (${ks.tokens} TKN) — SEAPLANE (10) READY! PRESS [K] MENU`, 'text-amber-300 border-amber-400');
    } else {
      pushEventToast(`🪙 +${TOKENS_PER_KILL} TOKENS (${ks.tokens} TKN • PRESS [K] FOR FLEET MENU)`, 'text-yellow-300 border-yellow-400');
    }
    return;
  }

  if (prevTokens < TOKEN_COSTS.heli && ks.tokens >= TOKEN_COSTS.heli) {
    pushEventToast(`🪙 +${TOKENS_PER_KILL} TOKENS (${ks.tokens} TKN) — HELICOPTER (25) READY! PRESS [K] MENU`, 'text-emerald-300 border-emerald-400');
  } else if (prevTokens < TOKEN_COSTS.a10 && ks.tokens >= TOKEN_COSTS.a10) {
    pushEventToast(`🪙 +${TOKENS_PER_KILL} TOKENS (${ks.tokens} TKN) — A-10 WARTHOG (20) READY! PRESS [K] MENU`, 'text-orange-300 border-orange-400');
  } else if (prevTokens < TOKEN_COSTS.bomber && ks.tokens >= TOKEN_COSTS.bomber) {
    pushEventToast(`🪙 +${TOKENS_PER_KILL} TOKENS (${ks.tokens} TKN) — STRIKE BOMBER (10) READY! PRESS [K] MENU`, 'text-amber-300 border-amber-400');
  } else {
    pushEventToast(`🪙 +${TOKENS_PER_KILL} TOKENS (${ks.tokens} TKN • PRESS [K] FOR VEHICLE MENU)`, 'text-yellow-300 border-yellow-400');
  }
}
