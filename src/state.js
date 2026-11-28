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
  graphicsQuality: 'HIGH', // 'CLASSIC' (1) | 'HIGH' (2) | 'ULTRA' (3) | 'REALISTIC' (4)
  viewMode: '2D', // '2D' | '2D_ULTRA' (combined 2.5D + 1st-person on 2D plane) | '3D' (War Thunder-style True 3D!)
  cam3DMode: 'FPV', // Used in 2D_ULTRA: 'FPV' | 'CHASE' | 'TACTICAL'
  true3DView: 'THIRD', // Used in TRUE 3D (War Thunder default 3rd-Person!): 'THIRD' | 'FPV' | 'BOMBING' | 'REAPER_LASER' | 'MISSILE' | 'PERISCOPE' | 'TANK_CANNON' | 'DECK'
  steerMode: 'KB', // 'KB' | 'MOUSE'
  radarRangeIdx: 1,

  cam: { x: WORLD_W / 2, y: BASE_Y - 950, targetX: WORLD_W / 2, targetY: BASE_Y - 950, shake: 0 },
  cam3D: { x: WORLD_W / 2, y: -(BASE_Y - 950), z: -760, tx: WORLD_W / 2, ty: -(BASE_Y - 950), tz: 0, roll: 0, init: false },
  true3D: {
    aimYaw: 0,
    aimPitch: 0,
    zoom: 1.0,
    targetZoom: 1.0,
    sniperZoom: false,
    mouseDeltaX: 0,
    mouseDeltaY: 0,
    lastClientX: null,
    lastClientY: null,
    pointerLocked: false,
    laserTarget: null,
    laserWorldPos: { x: WORLD_W / 2, y: BASE_Y, z: 0 },
    hitMarkerTimer: 0,
    hitMarkerCrit: false,
    killBannerText: '',
    killBannerSub: '',
    killBannerTimer: 0,
    penState: 'NONE', // 'NONE' | 'GREEN' | 'YELLOW' | 'RED' (War Thunder Armor Pen Indicator!)
    penDistM: 0,
    initialized: false
  },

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

export const GRAPHICS_QUALITY_ORDER = ['CLASSIC', 'HIGH', 'ULTRA', 'REALISTIC'];
export const GRAPHICS_PRESETS = {
  CLASSIC: {
    id: 'CLASSIC',
    tier: 1,
    label: 'CLASSIC',
    shortLabel: '1:CLASSIC',
    description: 'Crisp retro pixel-art visuals • Maximum FPS',
    maxDpr: 1,
    smoothCanvas: false,
    atmosphericSky: false,
    volumetricClouds: false,
    parallaxLayers: 1,
    waterReflections: false,
    underwaterCaustics: false,
    terrainShading: false,
    entityShadows: false,
    godRays: false,
    dynamicBloom: false,
    atmosphereMotes: false,
    vignette: false,
    realistic: false,
    btnMenuClass: 'btn-retro bg-slate-800 text-slate-200 text-xs font-bold px-2.5 py-2 rounded',
    btnHudClass: 'pixel-panel hover:bg-slate-800 text-[10px] text-slate-200 font-bold px-2 py-1 rounded cursor-pointer'
  },
  HIGH: {
    id: 'HIGH',
    tier: 2,
    label: 'HIGH',
    shortLabel: '2:HIGH',
    description: 'Enhanced lighting, soft clouds, dual mountains, water shimmer & dynamic shadows',
    maxDpr: 1.5,
    smoothCanvas: true,
    atmosphericSky: true,
    volumetricClouds: true,
    parallaxLayers: 2,
    waterReflections: true,
    underwaterCaustics: false,
    terrainShading: true,
    entityShadows: true,
    godRays: false,
    dynamicBloom: true,
    atmosphereMotes: false,
    vignette: false,
    realistic: false,
    btnMenuClass: 'btn-retro bg-teal-700 text-white text-xs font-bold px-2.5 py-2 rounded',
    btnHudClass: 'pixel-panel hover:bg-teal-900/70 border-teal-400 text-[10px] text-teal-200 font-bold px-2 py-1 rounded cursor-pointer'
  },
  ULTRA: {
    id: 'ULTRA',
    tier: 3,
    label: 'ULTRA ★',
    shortLabel: '3:ULTRA',
    description: 'Cinematic realism: HiDPI 2x, sun god-rays, cirrus skies, water caustics, hull reflections & bloom',
    maxDpr: 2.0,
    smoothCanvas: true,
    atmosphericSky: true,
    volumetricClouds: true,
    parallaxLayers: 3,
    waterReflections: true,
    underwaterCaustics: true,
    terrainShading: true,
    entityShadows: true,
    godRays: true,
    dynamicBloom: true,
    atmosphereMotes: true,
    vignette: true,
    realistic: false,
    btnMenuClass: 'btn-retro bg-amber-400 text-slate-950 text-xs font-extrabold px-2.5 py-2 rounded',
    btnHudClass: 'pixel-panel hover:bg-amber-900/70 border-amber-400 text-[10px] text-amber-300 font-bold px-2 py-1 rounded cursor-pointer'
  },
  REALISTIC: {
    id: 'REALISTIC',
    tier: 4,
    label: 'REALISTIC ✦',
    shortLabel: '4:REAL',
    description: 'Photorealistic Military Sim: real-world camo/steel liveries, natural terrain & pines, smooth ocean swells, volumetric smoke & contrails',
    maxDpr: 2.0,
    smoothCanvas: true,
    atmosphericSky: true,
    volumetricClouds: true,
    parallaxLayers: 4,
    waterReflections: true,
    underwaterCaustics: true,
    terrainShading: true,
    entityShadows: true,
    godRays: true,
    dynamicBloom: true,
    atmosphereMotes: true,
    vignette: true,
    realistic: true,
    btnMenuClass: 'btn-retro bg-gradient-to-r from-emerald-400 to-cyan-300 text-slate-950 text-xs font-extrabold px-2.5 py-2 rounded',
    btnHudClass: 'pixel-panel hover:bg-emerald-900/70 border-emerald-300 text-[10px] text-emerald-300 font-extrabold px-2 py-1 rounded cursor-pointer'
  }
};

export function getGraphicsConfig(qualityId = state.graphicsQuality) {
  const key = String(qualityId || 'HIGH').toUpperCase();
  return GRAPHICS_PRESETS[key] || GRAPHICS_PRESETS.HIGH;
}

export function applyGraphicsCanvasStyle() {
  const cfg = getGraphicsConfig();
  if (state.skyCanvas && state.skyCanvas.classList) {
    if (cfg.smoothCanvas) state.skyCanvas.classList.add('gfx-smooth');
    else state.skyCanvas.classList.remove('gfx-smooth');
  }
  if (state.skyCtx) {
    state.skyCtx.imageSmoothingEnabled = Boolean(cfg.smoothCanvas);
    state.skyCtx.webkitImageSmoothingEnabled = Boolean(cfg.smoothCanvas);
  }
  if (typeof document !== 'undefined') {
    if (document.body && document.body.classList) {
      document.body.classList.remove('gfx-tier-1', 'gfx-tier-2', 'gfx-tier-3', 'gfx-tier-4');
      document.body.classList.add(`gfx-tier-${cfg.tier}`);
    }
    const menuBtn = document.getElementById('btn-menu-graphics');
    const menuLbl = document.getElementById('menu-gfx-label');
    const hudBtn = document.getElementById('btn-hud-graphics');
    if (menuLbl) menuLbl.textContent = cfg.label;
    if (menuBtn) {
      menuBtn.className = cfg.btnMenuClass;
      menuBtn.title = `Graphics Tier ${cfg.tier}/4 (${cfg.label}): ${cfg.description} [Click or press P]`;
    }
    if (hudBtn) {
      hudBtn.textContent = `GFX:${cfg.shortLabel}`;
      hudBtn.className = cfg.btnHudClass;
      hudBtn.title = `Graphics Tier ${cfg.tier}/4 (${cfg.label}): ${cfg.description} [Click or press P]`;
    }
  }
}

export function setGraphicsQuality(qualityId = null, announce = false) {
  if (qualityId && GRAPHICS_PRESETS[String(qualityId).toUpperCase()]) {
    state.graphicsQuality = String(qualityId).toUpperCase();
  } else {
    const idx = GRAPHICS_QUALITY_ORDER.indexOf(state.graphicsQuality || 'HIGH');
    state.graphicsQuality = GRAPHICS_QUALITY_ORDER[(idx + 1) % GRAPHICS_QUALITY_ORDER.length];
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('bit_thunder_gfx', state.graphicsQuality);
    }
  } catch (_) {}
  resizeCanvases();
  applyGraphicsCanvasStyle();
  const cfg = getGraphicsConfig();
  if (announce && state.gameState === 'PLAYING') {
    const col = cfg.id === 'REALISTIC'
      ? 'text-emerald-300 border-emerald-300'
      : (cfg.id === 'ULTRA'
        ? 'text-amber-300 border-amber-400'
        : (cfg.id === 'HIGH' ? 'text-teal-300 border-teal-400' : 'text-slate-200 border-slate-400'));
    pushEventToast(`✨ GRAPHICS TIER ${cfg.tier}/4: ${cfg.label} — ${cfg.description}`, col);
  }
  return cfg;
}

export const VIEW_MODE_ORDER = ['2D', '2D_ULTRA', '3D'];
export const CAM_3D_MODES = ['FPV', 'CHASE', 'TACTICAL'];
export const TRUE_3D_VIEWS = ['THIRD', 'FPV', 'BOMBING', 'REAPER_LASER', 'MISSILE', 'PERISCOPE', 'TANK_CANNON', 'DECK'];

const TRUE_3D_VIEW_META = {
  FPV:          { btnId: 'btn-3dv-fpv',       short: '1ST',    label: '1ST PERSON COCKPIT / BRIDGE',  activeCls: 'bg-fuchsia-500 text-white' },
  THIRD:        { btnId: 'btn-3dv-third',     short: '3RD',    label: '3RD PERSON 3D CHASE',          activeCls: 'bg-indigo-500 text-white' },
  BOMBING:      { btnId: 'btn-3dv-bomb',      short: 'BOMB',   label: '3D BOMBING BAY CCIP VIEW',     activeCls: 'bg-amber-400 text-slate-950' },
  REAPER_LASER: { btnId: 'btn-3dv-reaper',    short: 'REAPER', label: 'MQ-9 REAPER LASER TARGETING',  activeCls: 'bg-emerald-400 text-slate-950' },
  MISSILE:      { btnId: 'btn-3dv-missile',   short: 'MSL',    label: '3D MISSILE SEEKER VIEW',       activeCls: 'bg-orange-400 text-slate-950' },
  PERISCOPE:    { btnId: 'btn-3dv-periscope', short: 'SCOPE',  label: '3D SUBMARINE PERISCOPE VIEW',  activeCls: 'bg-cyan-400 text-slate-950' },
  TANK_CANNON:  { btnId: 'btn-3dv-cannon',    short: 'CANNON', label: '3D TANK CANNON SIGHT VIEW',    activeCls: 'bg-lime-400 text-slate-950' },
  DECK:         { btnId: 'btn-3dv-deck',      short: 'DECK',   label: '3D WARSHIP / CARRIER DECK VIEW', activeCls: 'bg-sky-400 text-slate-950' }
};

export function applyViewModeUI() {
  const vm = state.viewMode || '2D';
  const isUltra2D = vm === '2D_ULTRA';
  const isTrue3D = vm === '3D';
  const camTag = isTrue3D
    ? (TRUE_3D_VIEW_META[state.true3DView] ? TRUE_3D_VIEW_META[state.true3DView].short : '1ST')
    : (state.cam3DMode === 'FPV' ? '1ST' : (state.cam3DMode === 'CHASE' ? 'CHASE' : '3/4'));

  if (typeof document !== 'undefined') {
    if (document.body && document.body.classList) {
      document.body.classList.remove('view-mode-2d-ultra', 'view-mode-3d', 'view-3d-fpv');
      if (isUltra2D) document.body.classList.add('view-mode-2d-ultra');
      if (isTrue3D) document.body.classList.add('view-mode-3d');
      if ((isUltra2D && state.cam3DMode === 'FPV') || (isTrue3D && state.true3DView === 'FPV')) {
        document.body.classList.add('view-3d-fpv');
      }
    }
    const menuBtn = document.getElementById('btn-menu-view');
    const menuLbl = document.getElementById('menu-view-label');
    const hudBtn = document.getElementById('btn-hud-view');
    const cam3dBtn = document.getElementById('btn-hud-cam3d');
    const viewsBar = document.getElementById('hud-3d-views-bar');

    if (menuLbl) menuLbl.textContent = isTrue3D ? '3D FULL ✦' : (isUltra2D ? '2D ULTRA ◆' : '2D');
    if (menuBtn) {
      menuBtn.className = isTrue3D
        ? 'btn-retro bg-gradient-to-r from-cyan-400 to-fuchsia-500 text-slate-950 text-xs font-extrabold px-2.5 py-2 rounded'
        : (isUltra2D
          ? 'btn-retro bg-gradient-to-r from-indigo-500 to-purple-500 text-white text-xs font-extrabold px-2.5 py-2 rounded'
          : 'btn-retro bg-indigo-700 text-white text-xs font-bold px-2.5 py-2 rounded');
      menuBtn.title = isTrue3D
        ? 'TRUE 3D Mode: Full 3D movement, Mouse 3D aiming, 3D L×W×H Radar & Tactical Views [O cycle • J 1st/3rd • Y views]'
        : (isUltra2D
          ? '2D ULTRA Mode: Combined 2.5D + First-Person Perspective on 2D Plane [O for True 3D • J camera]'
          : 'Classic 2D Mode [Click or press O for 2D ULTRA / TRUE 3D]');
    }
    if (hudBtn) {
      hudBtn.textContent = isTrue3D ? '3D FULL [O]' : (isUltra2D ? '2D ULTRA [O]' : '2D [O]');
      hudBtn.className = isTrue3D
        ? 'pixel-panel hover:bg-cyan-900/70 border-cyan-300 text-[10px] text-cyan-200 font-extrabold px-2 py-1 rounded cursor-pointer'
        : (isUltra2D
          ? 'pixel-panel hover:bg-purple-900/70 border-purple-400 text-[10px] text-purple-200 font-extrabold px-2 py-1 rounded cursor-pointer'
          : 'pixel-panel hover:bg-indigo-900/70 border-indigo-400 text-[10px] text-indigo-200 font-bold px-2 py-1 rounded cursor-pointer');
    }
    if (cam3dBtn) {
      cam3dBtn.textContent = isTrue3D ? `CAM:${camTag} [J]` : `2D+:${camTag} [J]`;
      if (isUltra2D || isTrue3D) cam3dBtn.classList.remove('hidden');
      else cam3dBtn.classList.add('hidden');
    }
    if (viewsBar) {
      if (isTrue3D) viewsBar.classList.remove('hidden');
      else viewsBar.classList.add('hidden');
      for (const [vid, meta] of Object.entries(TRUE_3D_VIEW_META)) {
        const b = document.getElementById(meta.btnId);
        if (!b) continue;
        const active = state.true3DView === vid;
        b.className = active
          ? `${meta.activeCls} text-[9px] font-extrabold px-1.5 py-0.5 rounded cursor-pointer ring-1 ring-white`
          : 'bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-[9px] font-bold px-1.5 py-0.5 rounded cursor-pointer';
      }
    }
  }
}

export function setViewMode(mode = null, announce = false) {
  const prev = state.viewMode;
  if (mode && VIEW_MODE_ORDER.includes(String(mode).toUpperCase())) {
    state.viewMode = String(mode).toUpperCase();
  } else {
    const idx = VIEW_MODE_ORDER.indexOf(state.viewMode || '2D');
    state.viewMode = VIEW_MODE_ORDER[(idx + 1) % VIEW_MODE_ORDER.length];
  }
  if (state.viewMode !== prev) {
    state.cam3D.init = false;
    if (state.viewMode === '3D') state.true3D.initialized = false;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('bit_thunder_view_mode', state.viewMode);
    }
  } catch (_) {}
  applyViewModeUI();
  if (announce && state.gameState === 'PLAYING') {
    if (state.viewMode === '3D') {
      pushEventToast('🧊 TRUE 3D MODE: FULL 3D MOVEMENT + MOUSE 3D AIM + L×W×H RADAR • [J] 1ST/3RD • [Y] VIEWS', 'text-cyan-300 border-cyan-400');
    } else if (state.viewMode === '2D_ULTRA') {
      pushEventToast('✨ 2D ULTRA MODE: COMBINED 1ST-PERSON + 3/4 + CHASE • [J] CAMERA • [O] TRUE 3D', 'text-purple-300 border-purple-400');
    } else {
      pushEventToast('📐 CLASSIC 2D MODE — PRESS [O] FOR 2D ULTRA OR TRUE 3D', 'text-indigo-300 border-indigo-400');
    }
  }
  return state.viewMode;
}

export function setTrue3DView(viewId, announce = false) {
  const key = String(viewId || 'FPV').toUpperCase();
  if (!TRUE_3D_VIEWS.includes(key)) return state.true3DView;
  state.true3DView = key;
  state.cam3D.init = false;
  applyViewModeUI();
  if (announce && state.gameState === 'PLAYING' && state.viewMode === '3D') {
    const meta = TRUE_3D_VIEW_META[key];
    pushEventToast(`🎥 3D VIEW: ${meta ? meta.label : key}`, 'text-cyan-300 border-cyan-400');
  }
  return state.true3DView;
}

export function cycleTrue3DView(announce = false) {
  const idx = TRUE_3D_VIEWS.indexOf(state.true3DView || 'FPV');
  const next = TRUE_3D_VIEWS[(idx + 1) % TRUE_3D_VIEWS.length];
  return setTrue3DView(next, announce);
}

export function cycle3DCameraMode(announce = false) {
  if (state.viewMode === '3D') {
    const next = state.true3DView === 'FPV' ? 'THIRD' : 'FPV';
    return setTrue3DView(next, announce);
  }
  const idx = CAM_3D_MODES.indexOf(state.cam3DMode || 'FPV');
  state.cam3DMode = CAM_3D_MODES[(idx + 1) % CAM_3D_MODES.length];
  state.cam3D.init = false;
  applyViewModeUI();
  if (announce && state.gameState === 'PLAYING' && state.viewMode === '2D_ULTRA') {
    const label = state.cam3DMode === 'FPV'
      ? '2D ULTRA FIRST-PERSON COCKPIT'
      : (state.cam3DMode === 'CHASE' ? '2D ULTRA TAIL CHASE' : '2D ULTRA 3/4 PERSPECTIVE');
    pushEventToast(`🎥 ${label} ACTIVE [J]`, 'text-purple-300 border-purple-400');
  }
  return state.cam3DMode;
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
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const savedGfx = window.localStorage.getItem('bit_thunder_gfx');
      if (savedGfx && GRAPHICS_PRESETS[savedGfx.toUpperCase()]) {
        state.graphicsQuality = savedGfx.toUpperCase();
      }
      const savedView = window.localStorage.getItem('bit_thunder_view_mode');
      if (savedView && VIEW_MODE_ORDER.includes(savedView.toUpperCase())) {
        state.viewMode = savedView.toUpperCase();
      }
    }
  } catch (_) {}
  resizeCanvases();
  applyGraphicsCanvasStyle();
  applyViewModeUI();
  state.mouseState.clientX = state.screenW * 0.65;
  state.mouseState.clientY = state.screenH * 0.45;
}

export function resizeCanvases() {
  if (typeof window === 'undefined' || !state.skyCanvas) return;
  const vv = window.visualViewport;
  state.screenW = Math.max(320, Math.round(vv ? vv.width : (window.innerWidth || document.documentElement.clientWidth)));
  state.screenH = Math.max(240, Math.round(vv ? vv.height : (window.innerHeight || document.documentElement.clientHeight)));
  const cfg = getGraphicsConfig();
  const rawDpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
  const dpr = Math.max(1, Math.min(rawDpr, cfg.maxDpr || 1));
  state.skyCanvas.width = Math.round(state.screenW * dpr);
  state.skyCanvas.height = Math.round(state.screenH * dpr);
  if (state.skyCtx && typeof state.skyCtx.setTransform === 'function') {
    state.skyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (cfg.smoothCanvas && state.skyCtx) {
    state.skyCtx.imageSmoothingEnabled = true;
    state.skyCtx.webkitImageSmoothingEnabled = true;
  } else {
    disableCanvasSmoothing(state.skyCtx);
  }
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
  state.cam3D.init = false;
  state.true3D.initialized = false;
  state.true3D.aimYaw = 0;
  state.true3D.aimPitch = 0;
  state.true3D.zoom = 1.0;
  state.true3D.targetZoom = 1.0;
  state.true3D.sniperZoom = false;
  state.true3D.hitMarkerTimer = 0;
  state.true3D.killBannerTimer = 0;
  state.true3D.penState = 'NONE';
  state.true3D.laserTarget = null;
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
