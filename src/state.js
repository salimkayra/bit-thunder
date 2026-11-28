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
    bomberUnlocked: false,
    a10Unlocked: false,
    heliUnlocked: false,
    activeStreak: null, // null | 'bomber' | 'a10' | 'heli'
    savedTank: null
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
  state.killstreak.bomberUnlocked = false;
  state.killstreak.a10Unlocked = false;
  state.killstreak.heliUnlocked = false;
  state.killstreak.activeStreak = null;
  state.killstreak.savedTank = null;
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

export function recordKillstreakKill(killer) {
  if (state.selectedMode !== 'ground_killstreak' || !killer || !killer.isPlayer) return;
  const ks = state.killstreak;
  ks.kills++;
  if (ks.kills >= 10 && !ks.bomberUnlocked) {
    ks.bomberUnlocked = true;
    pushEventToast('🔥 10 KILLSTREAK! STRIKE BOMBER UNLOCKED — PRESS [1] OR [K]!', 'text-amber-300 border-amber-400');
  }
  if (ks.kills >= 15 && !ks.a10Unlocked) {
    ks.a10Unlocked = true;
    pushEventToast('⚡ 15 KILLSTREAK! A-10C WARTHOG (BRRRT!) UNLOCKED — PRESS [2] OR [K]!', 'text-orange-300 border-orange-400');
  }
  if (ks.kills >= 20 && !ks.heliUnlocked) {
    ks.heliUnlocked = true;
    pushEventToast('🚁 20 KILLSTREAK! ATTACK HELICOPTER UNLOCKED — PRESS [3] OR [K]!', 'text-emerald-300 border-emerald-400');
  }
}
