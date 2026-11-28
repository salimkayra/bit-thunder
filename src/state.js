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
  theater: 'AIR', // 'AIR' | 'SEA' | 'GROUND'
  selectedMode: 'dogfight',
  selectedPlaneId: 'sabre',
  selectedShipId: 'arleigh',
  selectedBomberId: 'intruder',
  selectedTankId: 'abrams',
  steerMode: 'KB', // 'KB' | 'MOUSE'
  radarRangeIdx: 1,

  cam: { x: WORLD_W / 2, y: BASE_Y - 950, targetX: WORLD_W / 2, targetY: BASE_Y - 950, shake: 0 },

  planes: [],
  ships: [],
  tanks: [],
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

  playerPlane: null,
  playerShip: null,
  playerTank: null,
  playerPilot: null,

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
  isTouchDevice: false
};

export function initCanvases() {
  state.skyCanvas = document.getElementById('sky-canvas');
  state.skyCtx = state.skyCanvas.getContext('2d');
  state.radarCanvas = document.getElementById('radar-canvas');
  state.radarCtx = state.radarCanvas.getContext('2d');
  state.rwrCanvas = document.getElementById('rwr-canvas');
  state.rwrCtx = state.rwrCanvas.getContext('2d');
  state.isTouchDevice =
    (typeof window !== 'undefined' && 'ontouchstart' in window) ||
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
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
  state.playerPilot = null;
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
