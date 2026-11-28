// Unified 2D ULTRA (Combined 2.5D + First-Person) & TRUE 3D Renderer (Full 3D Movement, 3D Aiming & 8 Tactical Views).
// Supports: 1st-Person, 3rd-Person, Bombing View, MQ-9 Reaper Laser Targeting View, Missile View, Periscope View, Tank Cannon View & Deck View!
import {
  WORLD_W,
  BASE_Y,
  WATER_Y,
  PX_TO_M,
  SUN_POS,
  BASES,
  PALETTES,
  terrainHeights,
  getSurfaceY,
  wrapAngle,
  clamp
} from './constants.js';
import {
  SEA_SURFACE_Y,
  SEA_FLOOR_Y,
  CARRIER_BLUE,
  DEEP_SEA_RADAR_MAX_M,
  SHIP_PALETTES
} from './seaConstants.js';
import {
  GROUND_WORLD_W,
  GROUND_BASE_Y,
  GROUND_BLUE_BASE,
  GROUND_RED_BASE,
  groundTerrainHeights,
  getGroundTerrainY,
  TANK_PALETTES
} from './groundConstants.js';
import { HELI_PALETTES } from './heliConstants.js';
import { CLOUDS } from './sprites.js';
import { state, getGraphicsConfig } from './state.js';
import { getRadarMode } from './entities.js';
import { getRadarConeHalfRad } from './avionics.js';
import {
  SHELL_GRAVITY,
  computeBallisticSplashX,
  computeBombImpactX,
  findLaserDesignatedGroundTarget
} from './seaEntities.js';
import { TANK_SHELL_GRAVITY, computeGroundBombImpact } from './groundEntities.js';
import { solvePredictiveBallisticAim } from './ballistics.js';
import { COMBINED_COAST_X, isCombinedNoSeaMode } from './combined.js';
import { drawGuidedMissileOverlay } from './seaRenderer.js';
import { renderScreenPostFX } from './graphics.js';
import { resolvePalette } from './models.js';
import {
  dirFromYawPitch,
  get3DSurfaceY2D,
  compute3DBombImpact,
  compute3DShellImpact,
  update3DReaperLaser
} from './world3d.js';

const SUN_DIR = (() => {
  const lx = -0.38;
  const ly = 0.78;
  const lz = -0.49;
  const len = Math.hypot(lx, ly, lz);
  return [lx / len, ly / len, lz / len];
})();

const NEAR_CLIP = 14;
const COLOR_CACHE = new Map();

let activeCam = {
  mode: 'FPV',
  viewId: 'FPV',
  isTrue3D: false,
  cx: WORLD_W / 2,
  cy: -(BASE_Y - 900),
  cz: 0,
  rx: 0, ry: 0, rz: -1,
  ux: 0, uy: 1, uz: 0,
  fx: 1, fy: 0, fz: 0,
  focal: 660,
  halfW: 640,
  halfH: 360,
  roll: 0,
  focusKind: 'plane',
  focusEntity: null,
  hideSelf: false
};

function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return [148, 163, 184];
  const cached = COLOR_CACHE.get(hex);
  if (cached) return cached;
  let s = hex.trim();
  if (s.startsWith('#')) s = s.slice(1);
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  const num = parseInt(s.slice(0, 6), 16);
  const rgb = Number.isNaN(num) ? [148, 163, 184] : [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  COLOR_CACHE.set(hex, rgb);
  return rgb;
}

function shadeColor(hex, ndotl, fogT, fogRgb, unlit = false, alpha = 1) {
  const [r0, g0, b0] = hexToRgb(hex);
  const lit = unlit ? 1.0 : (0.44 + 0.68 * Math.max(0, ndotl));
  let r = Math.min(255, Math.round(r0 * lit));
  let g = Math.min(255, Math.round(g0 * lit));
  let b = Math.min(255, Math.round(b0 * lit));
  if (fogT > 0.005) {
    const inv = 1 - fogT;
    r = Math.round(r * inv + fogRgb[0] * fogT);
    g = Math.round(g * inv + fogRgb[1] * fogT);
    b = Math.round(b * inv + fogRgb[2] * fogT);
  }
  return alpha < 0.999 ? `rgba(${r},${g},${b},${alpha.toFixed(2)})` : `rgb(${r},${g},${b})`;
}

function makeRadialGrad(ctx, x0, y0, r0, x1, y1, r1, stops, fallback) {
  if (typeof ctx.createRadialGradient === 'function') {
    const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (const [o, c] of stops) g.addColorStop(o, c);
    return g;
  }
  return fallback;
}

function getTheaterTheme() {
  if (state.theater === 'SEA') return 'sea';
  if (state.theater === 'GROUND') return 'ground';
  if (state.theater === 'HELI') return 'heli';
  if (state.theater === 'COMBINED') return 'combined';
  return 'air';
}

function getSkyPalette3D(theme, tier) {
  if (tier >= 4) {
    const map = {
      air:      { top: '#1d3654', mid: '#567fa3', hor: '#c8d6df', fog: [188, 204, 214], nadir: '#242b23' },
      sea:      { top: '#1a324d', mid: '#4e7799', hor: '#c4d2db', fog: [180, 198, 210], nadir: '#091f34' },
      ground:   { top: '#2b4056', mid: '#7891a4', hor: '#d9cbb4', fog: [204, 194, 174], nadir: '#322921' },
      heli:     { top: '#1f3b4a', mid: '#5b8394', hor: '#cad6cc', fog: [186, 200, 192], nadir: '#232e22' },
      combined: { top: '#1c3550', mid: '#5780a0', hor: '#c9d6dc', fog: [188, 203, 212], nadir: '#1d2b2b' }
    };
    return map[theme] || map.air;
  }
  if (tier >= 3) {
    const map = {
      air:      { top: '#0c234d', mid: '#2563a8', hor: '#fde68a', fog: [165, 202, 232], nadir: '#1e3a24' },
      sea:      { top: '#08203e', mid: '#0f5c96', hor: '#bae6fd', fog: [148, 206, 238], nadir: '#062647' },
      ground:   { top: '#162849', mid: '#3a72a8', hor: '#fde68a', fog: [204, 198, 172], nadir: '#362a20' },
      heli:     { top: '#0a2b44', mid: '#1d6f96', hor: '#a7f3d0', fog: [146, 212, 200], nadir: '#1c341f' },
      combined: { top: '#0b2548', mid: '#226ca4', hor: '#bae6fd', fog: [152, 204, 232], nadir: '#1a3235' }
    };
    return map[theme] || map.air;
  }
  const map = {
    air:      { top: '#134e94', mid: '#3b8bd4', hor: '#93d1fa', fog: [147, 209, 250], nadir: '#234424' },
    sea:      { top: '#0c3b6b', mid: '#2576b8', hor: '#7dd3fc', fog: [125, 211, 252], nadir: '#073566' },
    ground:   { top: '#1d4e89', mid: '#5694c4', hor: '#e2d4b7', fog: [212, 198, 174], nadir: '#3b2f26' },
    heli:     { top: '#0f4c6e', mid: '#3b96b8', hor: '#99f6e4', fog: [148, 220, 210], nadir: '#264222' },
    combined: { top: '#12497a', mid: '#3b8ac4', hor: '#93d5fa', fog: [147, 213, 250], nadir: '#1f383a' }
  };
  return map[theme] || map.air;
}

// =========================================================================
// 1. CAMERA BASIS BUILDERS (2D ULTRA + ALL 8 TRUE 3D VIEWS!)
// =========================================================================
function find3DFocusTarget() {
  if (state.gameState === 'PLAYING') {
    if (state.activeGuidedMissile && state.activeGuidedMissile.life > 0) {
      const m = state.activeGuidedMissile;
      return { x: m.x, y: m.y, z: m.z || 0, dir: Math.cos(m.angle || 0) >= 0 ? 1 : -1, kind: m.type === 'SUBORBITAL_MSL' ? 'suborbital' : 'missile', entity: m };
    }
    if (state.activeDrone && state.activeDrone.alive) {
      return { x: state.activeDrone.x, y: state.activeDrone.y, z: state.activeDrone.z || 0, dir: state.activeDrone.facing || 1, kind: 'drone', entity: state.activeDrone };
    }
    if (state.playerPilot && state.playerPilot.alive) {
      return { x: state.playerPilot.x, y: state.playerPilot.y, z: state.playerPilot.z || 0, dir: 1, kind: 'pilot', entity: state.playerPilot };
    }
    if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
      const p = state.playerPlane;
      return { x: p.x, y: p.y, z: p.z || 0, dir: Math.cos(p.angle || 0) >= 0 ? 1 : -1, kind: 'plane', entity: p };
    }
    if (state.playerHeli && state.playerHeli.alive) {
      return { x: state.playerHeli.x, y: state.playerHeli.y, z: state.playerHeli.z || 0, dir: state.playerHeli.facing || 1, kind: 'heli', entity: state.playerHeli };
    }
    if (state.playerTank && state.playerTank.alive) {
      return { x: state.playerTank.x, y: state.playerTank.y, z: state.playerTank.z || 0, dir: state.playerTank.facing || 1, kind: 'tank', entity: state.playerTank };
    }
    if (state.playerShip && state.playerShip.alive) {
      return { x: state.playerShip.x, y: state.playerShip.y, z: state.playerShip.z || 0, dir: state.playerShip.facing || 1, kind: state.playerShip.isSubmarine ? 'sub' : 'ship', entity: state.playerShip };
    }
  }

  const fallbackEntity =
    (state.theater === 'SEA' && state.ships.find((s) => s.alive)) ||
    (state.theater === 'GROUND' && state.tanks.find((t) => t.alive)) ||
    (state.theater === 'HELI' && state.helicopters.find((h) => h.alive)) ||
    state.planes.find((p) => p.alive && !p.abandoned) ||
    state.ships.find((s) => s.alive) ||
    state.tanks.find((t) => t.alive) ||
    state.helicopters.find((h) => h.alive);

  if (fallbackEntity) {
    const kind = fallbackEntity.entityType === 'ship'
      ? (fallbackEntity.isSubmarine ? 'sub' : 'ship')
      : (fallbackEntity.entityType === 'tank'
        ? 'tank'
        : (fallbackEntity.entityType === 'helicopter' ? 'heli' : 'plane'));
    const dir = fallbackEntity.facing !== undefined
      ? fallbackEntity.facing
      : (fallbackEntity.angle !== undefined ? (Math.cos(fallbackEntity.angle) >= 0 ? 1 : -1) : 1);
    return { x: fallbackEntity.x, y: fallbackEntity.y, z: fallbackEntity.z || 0, dir, kind, entity: fallbackEntity };
  }
  return { x: state.cam.x, y: state.cam.y, z: 0, dir: 1, kind: 'cam', entity: null };
}

function makeBasisFromForwardRoll(cx, cy, cz, fx, fy, fz, roll, focal, screenW, screenH, meta = {}) {
  const flen = Math.hypot(fx, fy, fz) || 1;
  fx /= flen; fy /= flen; fz /= flen;
  // Right = normalize(cross(worldUp(0,1,0), F)) = (fz, 0, -fx); handle near-vertical safely!
  let rx = fz;
  let ry = 0;
  let rz = -fx;
  let rlen = Math.hypot(rx, ry, rz);
  if (rlen < 0.001) {
    rx = 0; ry = 0; rz = -1; rlen = 1;
  }
  rx /= rlen; ry /= rlen; rz /= rlen;
  // Up = cross(F, R)
  let ux = fy * rz - fz * ry;
  let uy = fz * rx - fx * rz;
  let uz = fx * ry - fy * rx;
  const ulen = Math.hypot(ux, uy, uz) || 1;
  ux /= ulen; uy /= ulen; uz /= ulen;

  if (Math.abs(roll) > 0.001) {
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const nrX = rx * cr + ux * sr, nrY = ry * cr + uy * sr, nrZ = rz * cr + uz * sr;
    const nuX = ux * cr - rx * sr, nuY = uy * cr - ry * sr, nuZ = uz * cr - rz * sr;
    rx = nrX; ry = nrY; rz = nrZ;
    ux = nuX; uy = nuY; uz = nuZ;
  }

  activeCam = {
    mode: meta.mode || 'FPV',
    viewId: meta.viewId || 'FPV',
    isTrue3D: Boolean(meta.isTrue3D),
    cx, cy, cz,
    rx, ry, rz,
    ux, uy, uz,
    fx, fy, fz,
    focal,
    halfW: screenW * 0.5,
    halfH: screenH * 0.5,
    roll,
    focusKind: meta.focusKind || 'plane',
    focusEntity: meta.focusEntity || null,
    hideSelf: Boolean(meta.hideSelf)
  };
  return activeCam;
}

// TRUE 3D CAMERA ENGINE — Supports ALL 8 Views: FPV, THIRD, BOMBING, REAPER_LASER, MISSILE, PERISCOPE, TANK_CANNON, DECK!
function buildTrue3DCamera(focus, dt, screenW, screenH) {
  const e = focus.entity;
  const viewId = state.true3DView || 'FPV';
  const shake = state.cam.shake || 0;
  const sx = shake > 0 ? (Math.random() - 0.5) * shake * 1.6 : 0;
  const sy = shake > 0 ? (Math.random() - 0.5) * shake * 1.6 : 0;
  const sz = shake > 0 ? (Math.random() - 0.5) * shake * 1.6 : 0;

  const ex = e ? e.x : focus.x;
  const ey2d = e ? e.y : focus.y;
  const ez = e ? (e.z || 0) : 0;
  const aimYaw = state.true3D.aimYaw || (e ? (e.yaw3d || 0) : 0);
  const aimPitch = state.true3D.aimPitch || 0;
  const [afx, afyUp, afz] = dirFromYawPitch(aimYaw, aimPitch);
  const [hfx, , hfz] = dirFromYawPitch(e ? (e.yaw3d || aimYaw) : aimYaw, 0);

  let cx = ex, cy = -ey2d + 14, cz = ez;
  let fx = afx, fy = afyUp, fz = afz;
  let roll = 0;
  let focal = Math.max(460, screenH * 0.86);
  let hideSelf = true;
  let camMode = 'FPV';

  if (viewId === 'THIRD') {
    // True 3rd-Person Over-the-Shoulder 3D Chase Camera behind the 3D-oriented vehicle!
    camMode = 'THIRD';
    hideSelf = false;
    const dist = focus.kind === 'ship' ? 245 : (focus.kind === 'tank' ? 145 : (focus.kind === 'heli' ? 165 : 175));
    const lift = focus.kind === 'ship' ? 88 : (focus.kind === 'tank' ? 58 : 48);
    const goalX = ex - afx * dist;
    const goalY = -ey2d - afyUp * dist * 0.55 + lift;
    const goalZ = ez - afz * dist;
    const c = state.cam3D;
    const k = (!c.init || dt <= 0) ? 1 : Math.min(1, dt * 7.5);
    c.x = c.init ? c.x + (goalX - c.x) * k : goalX;
    c.y = c.init ? c.y + (goalY - c.y) * k : goalY;
    c.z = c.init ? c.z + (goalZ - c.z) * k : goalZ;
    c.init = true;
    cx = c.x; cy = c.y; cz = c.z;
    // Look smoothly ahead along the 3D aim ray
    const tx = ex + afx * 380;
    const ty = -ey2d + afyUp * 380 + 10;
    const tz = ez + afz * 380;
    fx = tx - cx; fy = ty - cy; fz = tz - cz;
    roll = e && focus.kind === 'plane' ? (e.roll3d || 0) * 0.35 : 0;
  } else if (viewId === 'BOMBING') {
    // Dedicated 3D Optical Bomb-Bay Downward CCIP View!
    camMode = 'BOMBING';
    hideSelf = true;
    focal = Math.max(520, screenH * 0.96);
    const imp = compute3DBombImpact(e || { x: ex, y: ey2d, z: ez, vx: hfx * 280, vy: 0, vz: hfz * 280 });
    cx = ex;
    cy = -(ey2d + 8);
    cz = ez;
    fx = imp.x - cx;
    fy = -imp.y - cy;
    fz = imp.z - cz;
    if (Math.hypot(fx, fy, fz) < 20) { fx = hfx * 0.35; fy = -0.94; fz = hfz * 0.35; }
  } else if (viewId === 'REAPER_LASER') {
    // High-Altitude MQ-9 Reaper FLIR / MTS-B Laser Targeting Pod Camera!
    camMode = 'REAPER_LASER';
    hideSelf = false;
    focal = Math.max(580, screenH * 1.15);
    const laser = update3DReaperLaser();
    cx = laser.originX;
    cy = -laser.originY;
    cz = laser.originZ;
    fx = laser.lx - cx;
    fy = -laser.ly - cy;
    fz = laser.lz - cz;
    if (Math.hypot(fx, fy, fz) < 25) { fx = 0.25; fy = -0.95; fz = 0; }
  } else if (viewId === 'MISSILE') {
    // True 3D Missile Seeker / Chase Cam riding active player missile (or nose seeker preview)!
    camMode = 'MISSILE';
    const m = state.activeGuidedMissile && state.activeGuidedMissile.life > 0
      ? state.activeGuidedMissile
      : state.missiles.find((msl) => msl.shooter === e || msl.team === (e ? e.team : 'blue'));
    if (m) {
      hideSelf = false;
      const [mfx, mfyUp, mfz] = dirFromYawPitch(m.yaw3d !== undefined ? m.yaw3d : aimYaw, m.pitch3d !== undefined ? m.pitch3d : aimPitch);
      cx = m.x - mfx * 24;
      cy = -m.y - mfyUp * 24 + 8;
      cz = (m.z || 0) - mfz * 24;
      fx = mfx; fy = mfyUp; fz = mfz;
    } else {
      hideSelf = true;
      cx = ex + afx * 22;
      cy = -ey2d + afyUp * 22;
      cz = ez + afz * 22;
      fx = afx; fy = afyUp; fz = afz;
    }
    focal = Math.max(520, screenH * 0.98);
  } else if (viewId === 'PERISCOPE') {
    // Authentic 3D Submarine Periscope View right at ocean wave-crest height with 360° mouse bearing!
    camMode = 'PERISCOPE';
    hideSelf = true;
    focal = Math.max(600, screenH * 1.24);
    const surfY = state.theater === 'SEA' ? SEA_SURFACE_Y : get3DSurfaceY2D(ex, ez);
    cx = ex;
    cy = -(surfY - 22);
    cz = ez;
    const [pfx, pfyUp, pfz] = dirFromYawPitch(aimYaw, clamp(aimPitch, -0.22, 0.45));
    fx = pfx; fy = pfyUp; fz = pfz;
  } else if (viewId === 'TANK_CANNON') {
    // Zoomed Coaxial 3D Tank Cannon Sight aligned directly down the 3D barrel (aimYaw, aimPitch)!
    camMode = 'TANK_CANNON';
    hideSelf = true;
    focal = Math.max(640, screenH * 1.38);
    cx = ex + afx * 10;
    cy = -(ey2d - 28);
    cz = ez + afz * 10;
    const [tfx, tfyUp, tfz] = dirFromYawPitch(aimYaw, clamp(aimPitch, -0.52, 1.24));
    fx = tfx; fy = tfyUp; fz = tfz;
  } else if (viewId === 'DECK') {
    // Open-Air 3D Warship / Aircraft Carrier Flight Deck View looking across the armored deck & guns!
    camMode = 'DECK';
    hideSelf = true;
    focal = Math.max(480, screenH * 0.88);
    if (state.theater === 'SEA' && state.selectedMode === 'sea_bomber') {
      cx = CARRIER_BLUE.deckX1 + 65;
      cy = -(CARRIER_BLUE.deckY - 26);
      cz = 14;
      fx = afx; fy = clamp(afyUp, -0.25, 0.55); fz = afz;
    } else {
      const deckY = focus.kind === 'ship' ? (ey2d - 24) : (get3DSurfaceY2D(ex, ez) - 24);
      cx = ex - hfx * 14;
      cy = -deckY;
      cz = ez - hfz * 14;
      fx = afx; fy = clamp(afyUp, -0.22, 0.65); fz = afz;
    }
  } else {
    // Default True 3D 1ST PERSON Cockpit / Gunner / Bridge View!
    camMode = 'FPV';
    hideSelf = true;
    if (focus.kind === 'plane' && e) {
      const [pfx, pfyUp, pfz] = dirFromYawPitch(e.yaw3d || 0, e.pitch3d || 0);
      cx = ex + pfx * 12;
      cy = -ey2d + pfyUp * 12 + 7;
      cz = ez + pfz * 12;
      fx = pfx; fy = pfyUp; fz = pfz;
      roll = (e.roll3d || 0) * 0.65;
    } else if (focus.kind === 'ship' || focus.kind === 'sub') {
      cx = ex + hfx * 6;
      cy = -(ey2d - (focus.kind === 'sub' ? 28 : 44));
      cz = ez + hfz * 6;
      fx = afx; fy = clamp(afyUp, -0.25, 0.65); fz = afz;
    } else if (focus.kind === 'tank') {
      cx = ex + afx * 8;
      cy = -(ey2d - 29);
      cz = ez + afz * 8;
      fx = afx; fy = clamp(afyUp, -0.52, 1.24); fz = afz;
    } else {
      cx = ex + afx * 12;
      cy = -(ey2d - 6);
      cz = ez + afz * 12;
      fx = afx; fy = afyUp; fz = afz;
    }
  }

  state.cam3D.x = cx; state.cam3D.y = cy; state.cam3D.z = cz;
  return makeBasisFromForwardRoll(cx + sx, cy + sy, cz + sz, fx, fy, fz, roll, focal, screenW, screenH, {
    mode: camMode,
    viewId,
    isTrue3D: true,
    focusKind: focus.kind,
    focusEntity: e,
    hideSelf
  });
}

// 2D ULTRA FIRST-PERSON CAMERA (Gimbal-Lock-Free on the 2D Combat Plane!)
function build2DUltraFirstPersonBasis(focus, dt, screenW, screenH) {
  const e = focus.entity;
  const dir = focus.dir || 1;
  const shake = state.cam.shake || 0;
  const shakeX = shake > 0 ? (Math.random() - 0.5) * shake * 1.4 : 0;
  const shakeY = shake > 0 ? (Math.random() - 0.5) * shake * 1.4 : 0;
  const shakeZ = shake > 0 ? (Math.random() - 0.5) * shake * 1.2 : 0;

  let cx = focus.x, cy = -focus.y + 12, cz = 0;
  let fx = dir, fy = 0, fz = 0;
  let ux = 0, uy = 1, uz = 0;
  let rx = 0, ry = 0, rz = -dir;
  let targetRoll = 0;

  if (focus.kind === 'plane' && e) {
    const a = e.angle || 0;
    const upright = e.upright || (Math.cos(a) >= 0 ? 1 : -1);
    fx = Math.cos(a); fy = -Math.sin(a); fz = 0;
    ux = Math.sin(a) * upright; uy = Math.cos(a) * upright; uz = 0;
    rx = 0; ry = 0; rz = -upright;
    cx = e.x + fx * 12 + ux * 7;
    cy = -e.y + fy * 12 + uy * 7;
    targetRoll = e.onGround ? 0 : clamp(-Math.sin(a) * upright * 0.14 + ((e.vy || 0) / 900) * 0.08, -0.24, 0.24);
  } else if ((focus.kind === 'suborbital' || focus.kind === 'missile') && e) {
    const a = e.angle || 0;
    const upright = Math.cos(a) >= 0 ? 1 : -1;
    fx = Math.cos(a); fy = -Math.sin(a); fz = 0;
    ux = Math.sin(a) * upright; uy = Math.cos(a) * upright; uz = 0;
    rx = 0; ry = 0; rz = -upright;
    cx = e.x + fx * 16; cy = -e.y + fy * 16;
  } else if (focus.kind === 'tank' && e) {
    const facing = e.facing || 1;
    if (e.def && e.def.isHimars) {
      const pitch = -(e.slope || 0) * facing + 0.05;
      fx = Math.cos(pitch) * facing; fy = Math.sin(pitch);
      cx = e.x + facing * 19; cy = -(e.y - 24);
    } else {
      const aim = e.aimAngle !== undefined ? e.aimAngle : (facing === 1 ? -0.1 : Math.PI + 0.1);
      fx = Math.cos(aim); fy = -Math.sin(aim);
      cx = e.x + facing * 8; cy = -(e.y - 29);
    }
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
  } else if (focus.kind === 'ship' && e) {
    const facing = e.facing || 1;
    const lookPitch = clamp((e.turretElev || 0.25) * 0.16 - 0.06, -0.08, 0.22);
    fx = Math.cos(lookPitch) * facing; fy = Math.sin(lookPitch);
    cx = e.x + facing * 6; cy = -(e.y - 46);
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
  } else if (focus.kind === 'sub' && e) {
    const facing = e.facing || 1;
    const lookPitch = e.isSubmerged ? -0.02 : -0.04;
    fx = Math.cos(lookPitch) * facing; fy = Math.sin(lookPitch);
    cx = e.x + facing * (e.isSubmerged ? 28 : 10); cy = -(e.y - (e.isSubmerged ? 14 : 30));
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
  } else if (focus.kind === 'heli' && e) {
    const facing = e.facing || 1;
    const pitch = clamp(-(e.tilt || 0) * facing - 0.09, -0.34, 0.24);
    fx = Math.cos(pitch) * facing; fy = Math.sin(pitch);
    cx = e.x + facing * 16; cy = -(e.y - 4);
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
  } else if (focus.kind === 'drone' && e) {
    const facing = e.facing || 1;
    const pitch = e.type === 'tank_kamikaze' ? -(e.angle || 0) * facing : -0.22;
    fx = Math.cos(pitch) * facing; fy = Math.sin(pitch);
    cx = e.x + facing * 14; cy = -(e.y + 4);
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
  }

  const prevRoll = state.cam3D.roll || 0;
  const roll = dt > 0 ? prevRoll + (targetRoll - prevRoll) * Math.min(1, dt * 8) : targetRoll;
  state.cam3D.roll = roll;
  if (Math.abs(roll) > 0.001) {
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const nrX = rx * cr + ux * sr, nrY = ry * cr + uy * sr, nrZ = rz * cr + uz * sr;
    const nuX = ux * cr - rx * sr, nuY = uy * cr - ry * sr, nuZ = uz * cr - rz * sr;
    rx = nrX; ry = nrY; rz = nrZ; ux = nuX; uy = nuY; uz = nuZ;
  }

  state.cam3D.x = cx; state.cam3D.y = cy; state.cam3D.z = cz; state.cam3D.init = true;
  activeCam = {
    mode: 'FPV',
    viewId: 'FPV',
    isTrue3D: false,
    cx: cx + shakeX, cy: cy + shakeY, cz: cz + shakeZ,
    rx, ry, rz, ux, uy, uz, fx, fy, fz,
    focal: Math.max(440, screenH * 0.84),
    halfW: screenW * 0.5,
    halfH: screenH * 0.5,
    roll,
    focusKind: focus.kind,
    focusEntity: e,
    hideSelf: true
  };
  return activeCam;
}

function updateAndBuildCamera3D(dt, screenW, screenH) {
  const focus = find3DFocusTarget();
  if (state.viewMode === '3D') {
    return buildTrue3DCamera(focus, dt, screenW, screenH);
  }

  // 2D_ULTRA Mode: Combines First-Person + Tail Chase + 3/4 Tactical on the 2D Combat Plane!
  const camMode = state.cam3DMode || 'FPV';
  if (camMode === 'FPV') {
    return build2DUltraFirstPersonBasis(focus, dt, screenW, screenH);
  }

  const isChase = camMode === 'CHASE';
  const dir = focus.dir || 1;
  const fY3D = -focus.y;
  let goalX, goalY, goalZ, goalTX, goalTY, goalTZ;
  if (focus.kind === 'suborbital' && focus.entity && focus.entity.suborbitalPhase === 'TERMINAL') {
    goalX = focus.x - dir * 160; goalY = fY3D + 145; goalZ = -320;
    goalTX = focus.x + Math.cos(focus.entity.angle) * 260; goalTY = fY3D - 190; goalTZ = 0;
  } else if (isChase) {
    const backDist = focus.kind === 'ship' ? 280 : (focus.kind === 'tank' ? 165 : 190);
    const heightOff = focus.kind === 'ship' ? 92 : (focus.kind === 'tank' ? 62 : 52);
    goalX = focus.x - dir * backDist; goalY = fY3D + heightOff; goalZ = -36;
    goalTX = focus.x + dir * 420; goalTY = fY3D + 8; goalTZ = 0;
  } else {
    const distZ = focus.kind === 'ship' ? -790 : (focus.kind === 'tank' ? -560 : (focus.kind === 'heli' ? -620 : -700));
    const sideX = -dir * (focus.kind === 'ship' ? 235 : 195);
    const elevY = focus.kind === 'ship' ? 195 : (focus.kind === 'tank' ? 135 : 138);
    goalX = focus.x + sideX; goalY = fY3D + elevY; goalZ = distZ;
    goalTX = focus.x + dir * (focus.kind === 'ship' ? 210 : 165); goalTY = fY3D + 18; goalTZ = 0;
  }

  const c = state.cam3D;
  const lerpK = (!c.init || dt <= 0) ? 1 : Math.min(1, dt * 6.4);
  c.x = c.init ? c.x + (goalX - c.x) * lerpK : goalX;
  c.y = c.init ? c.y + (goalY - c.y) * lerpK : goalY;
  c.z = c.init ? c.z + (goalZ - c.z) * lerpK : goalZ;
  c.tx = c.init ? c.tx + (goalTX - c.tx) * lerpK : goalTX;
  c.ty = c.init ? c.ty + (goalTY - c.ty) * lerpK : goalTY;
  c.tz = c.init ? c.tz + (goalTZ - c.tz) * lerpK : goalTZ;
  c.init = true;

  const shake = state.cam.shake || 0;
  const cx = c.x + (shake > 0 ? (Math.random() - 0.5) * shake * 2.2 : 0);
  const cy = c.y + (shake > 0 ? (Math.random() - 0.5) * shake * 2.2 : 0);
  return makeBasisFromForwardRoll(cx, cy, c.z, c.tx - cx, c.ty - cy, c.tz - c.z, 0, Math.max(460, screenH * 0.90), screenW, screenH, {
    mode: camMode,
    viewId: camMode,
    isTrue3D: false,
    focusKind: focus.kind,
    focusEntity: focus.entity,
    hideSelf: false
  });
}

export function reset3DCamera() {
  state.cam3D.init = false;
  state.cam3D.roll = 0;
}

export function get3DCameraState() {
  const { focusEntity, ...snap } = activeCam;
  return { ...snap, hasFocus: Boolean(focusEntity) };
}

function projectRaw3D(wx, wy, wz) {
  const dx = wx - activeCam.cx;
  const dy = wy - activeCam.cy;
  const dz = wz - activeCam.cz;
  const depth = dx * activeCam.fx + dy * activeCam.fy + dz * activeCam.fz;
  if (depth <= NEAR_CLIP) return { sx: 0, sy: 0, depth, scale: 0, visible: false };
  const camX = dx * activeCam.rx + dy * activeCam.ry + dz * activeCam.rz;
  const camY = dx * activeCam.ux + dy * activeCam.uy + dz * activeCam.uz;
  const scale = activeCam.focal / depth;
  return {
    sx: activeCam.halfW + camX * scale,
    sy: activeCam.halfH - camY * scale,
    depth,
    scale,
    visible: true
  };
}

export function project3DPoint(x, y2d, z = 0) {
  return projectRaw3D(x, -y2d, z);
}

// =========================================================================
// 2. FULL 3D YAW/PITCH/ROLL MESH TRANSFORMS & PAINTER'S RASTERIZER
// =========================================================================
function makeTransform(wx, wy2d, wz, pitchRad = 0, rollRad = 0, flipX = false, scale = 1, yawRad = 0) {
  return {
    wx,
    wy: -wy2d,
    wz,
    cp: Math.cos(pitchRad),
    sp: Math.sin(pitchRad),
    cr: Math.cos(rollRad),
    sr: Math.sin(rollRad),
    cy: Math.cos(yawRad),
    sy: Math.sin(yawRad),
    flip: flipX ? -1 : 1,
    scale
  };
}

function xformPt(tr, lx, ly, lz) {
  const sx = lx * tr.scale;
  const sy = ly * tr.scale;
  const sz = lz * tr.scale;
  const y1 = sy * tr.cr - sz * tr.sr;
  const z1 = sy * tr.sr + sz * tr.cr;
  const x1 = sx * tr.flip;
  const x2 = x1 * tr.cp - y1 * tr.sp;
  const y2 = x1 * tr.sp + y1 * tr.cp;
  const x3 = x2 * tr.cy + z1 * tr.sy;
  const z3 = -x2 * tr.sy + z1 * tr.cy;
  return [tr.wx + x3, tr.wy + y2, tr.wz + z3];
}

function pushPoly(queue, pts3D, hexColor, opts = {}) {
  const proj = [];
  let sumDepth = 0;
  for (let i = 0; i < pts3D.length; i++) {
    const p = projectRaw3D(pts3D[i][0], pts3D[i][1], pts3D[i][2]);
    if (!p.visible) return;
    proj.push(p);
    sumDepth += p.depth;
  }
  const avgDepth = sumDepth / pts3D.length;
  if (avgDepth > 6600) return;

  const a = pts3D[0], b = pts3D[1], c = pts3D[2];
  const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
  const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const nlen = Math.hypot(nx, ny, nz) || 1;
  nx /= nlen; ny /= nlen; nz /= nlen;

  const vcx = activeCam.cx - a[0], vcy = activeCam.cy - a[1], vcz = activeCam.cz - a[2];
  const camDot = nx * vcx + ny * vcy + nz * vcz;
  if (opts.cullBack && camDot < 0) return;
  if (camDot < 0) { nx = -nx; ny = -ny; nz = -nz; }

  const ndotl = nx * SUN_DIR[0] + ny * SUN_DIR[1] + nz * SUN_DIR[2];
  const fogT = opts.noFog ? 0 : clamp((avgDepth - 1400) / 4800, 0, 0.76);
  const fill = opts.rawColor || shadeColor(hexColor, ndotl, fogT, opts.fogRgb || [170, 200, 220], Boolean(opts.unlit), opts.alpha !== undefined ? opts.alpha : 1);

  queue.push({ pts: proj, fill, stroke: opts.stroke || null, lineWidth: opts.lineWidth || 1, depth: avgDepth + (opts.depthBias || 0) });
}

function addBox3D(queue, tr, cx, cy, cz, hx, hy, hz, color, opts = {}) {
  const v = [
    xformPt(tr, cx - hx, cy - hy, cz - hz),
    xformPt(tr, cx + hx, cy - hy, cz - hz),
    xformPt(tr, cx + hx, cy + hy, cz - hz),
    xformPt(tr, cx - hx, cy + hy, cz - hz),
    xformPt(tr, cx - hx, cy - hy, cz + hz),
    xformPt(tr, cx + hx, cy - hy, cz + hz),
    xformPt(tr, cx + hx, cy + hy, cz + hz),
    xformPt(tr, cx - hx, cy + hy, cz + hz)
  ];
  const topCol = opts.topColor || color;
  const darkCol = opts.bottomColor || color;
  pushPoly(queue, [v[3], v[2], v[6], v[7]], topCol, opts);
  pushPoly(queue, [v[0], v[1], v[2], v[3]], color, opts);
  pushPoly(queue, [v[4], v[7], v[6], v[5]], color, opts);
  pushPoly(queue, [v[1], v[5], v[6], v[2]], color, opts);
  pushPoly(queue, [v[0], v[3], v[7], v[4]], color, opts);
  pushPoly(queue, [v[0], v[4], v[5], v[1]], darkCol, opts);
}

function addPyramid3D(queue, tr, basePtsLocal, apexLocal, color, opts = {}) {
  const base = basePtsLocal.map((p) => xformPt(tr, p[0], p[1], p[2]));
  const apex = xformPt(tr, apexLocal[0], apexLocal[1], apexLocal[2]);
  for (let i = 0; i < base.length; i++) {
    pushPoly(queue, [base[i], base[(i + 1) % base.length], apex], color, opts);
  }
}

function addQuad3D(queue, tr, p0, p1, p2, p3, color, opts = {}) {
  pushPoly(queue, [xformPt(tr, p0[0], p0[1], p0[2]), xformPt(tr, p1[0], p1[1], p1[2]), xformPt(tr, p2[0], p2[1], p2[2]), xformPt(tr, p3[0], p3[1], p3[2])], color, opts);
}

function flushPolyQueue(ctx, queue) {
  queue.sort((a, b) => b.depth - a.depth);
  for (let i = 0; i < queue.length; i++) {
    const f = queue[i];
    const pts = f.pts;
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].sx, pts[k].sy);
    ctx.closePath();
    ctx.fillStyle = f.fill;
    ctx.fill();
    if (f.stroke) {
      ctx.strokeStyle = f.stroke;
      ctx.lineWidth = f.lineWidth;
      ctx.stroke();
    }
  }
}

// =========================================================================
// 3. 360° SKY DOME, SUN, DISTANT HORIZON MOUNTAINS & CLOUDS
// =========================================================================
function isAxialForwardView() {
  return activeCam.isTrue3D || Math.abs(activeCam.fx) >= Math.abs(activeCam.fz);
}

function render3DSkyAndAtmosphere(ctx, screenW, screenH, theme, skyPal, cfg, timeSec, dt) {
  const pitchRad = Math.asin(clamp(activeCam.fy, -1, 1));
  const rollRad = Math.atan2(activeCam.ry, activeCam.uy || 0.0001);
  const horOffset = Math.tan(clamp(pitchRad, -1.25, 1.25)) * activeCam.focal;
  const diag = Math.hypot(screenW, screenH) + 80;

  ctx.save();
  ctx.translate(screenW * 0.5, screenH * 0.5);
  ctx.rotate(-rollRad);

  const skyTopY = horOffset - diag;
  const skyGrad = ctx.createLinearGradient(0, skyTopY, 0, horOffset + 12);
  skyGrad.addColorStop(0, skyPal.top);
  skyGrad.addColorStop(0.62, skyPal.mid);
  skyGrad.addColorStop(1, skyPal.hor);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-diag, skyTopY, diag * 2, diag + 14);

  const lowGrad = ctx.createLinearGradient(0, horOffset - 4, 0, horOffset + diag);
  lowGrad.addColorStop(0, skyPal.hor);
  lowGrad.addColorStop(0.14, skyPal.nadir);
  lowGrad.addColorStop(1, '#060c14');
  ctx.fillStyle = lowGrad;
  ctx.fillRect(-diag, horOffset - 4, diag * 2, diag + 10);
  ctx.restore();

  // Sun orb in 3D sky
  const sunWorldX = activeCam.isTrue3D ? (activeCam.cx + 2800) : (isAxialForwardView() ? activeCam.cx + (activeCam.fx >= 0 ? 1 : -1) * 3400 : SUN_POS.x);
  const sunWorldZ = activeCam.isTrue3D ? (activeCam.cz - 1800) : (isAxialForwardView() ? -950 : 2800);
  const sun3D = projectRaw3D(sunWorldX, -SUN_POS.y + 420, sunWorldZ);
  if (sun3D.visible && sun3D.sx > -260 && sun3D.sx < screenW + 260 && sun3D.sy > -260 && sun3D.sy < screenH + 260) {
    ctx.save();
    const sunR = clamp(32 * (activeCam.focal / 680), 22, 46);
    if (cfg.tier >= 2) {
      const haloR = cfg.tier >= 3 ? sunR * 5.2 : sunR * 3.2;
      ctx.fillStyle = makeRadialGrad(ctx, sun3D.sx, sun3D.sy, sunR * 0.3, sun3D.sx, sun3D.sy, haloR, [
        [0, 'rgba(255, 252, 232, 0.85)'],
        [0.24, 'rgba(254, 240, 138, 0.36)'],
        [0.65, 'rgba(251, 191, 36, 0.12)'],
        [1, 'rgba(251, 191, 36, 0)']
      ], 'rgba(254, 240, 138, 0.25)');
      ctx.beginPath();
      ctx.arc(sun3D.sx, sun3D.sy, haloR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.arc(sun3D.sx, sun3D.sy, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 360-Degree Distant Horizon Mountain Ring around the camera!
  const baseSurfY2D = theme === 'sea' ? SEA_SURFACE_Y : (theme === 'air' ? BASE_Y : GROUND_BASE_Y);
  const ringR = 4200;
  const ridgePts = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const wx = activeCam.cx + Math.cos(a) * ringR;
    const wz = activeCam.cz + Math.sin(a) * ringR;
    const mh = Math.abs(Math.sin(a * 7)) * 420 + Math.abs(Math.cos(a * 15)) * 180;
    const pTop = projectRaw3D(wx, -baseSurfY2D + mh, wz);
    const pBot = projectRaw3D(wx, -baseSurfY2D - 100, wz);
    if (pTop.visible && pBot.visible) ridgePts.push({ pTop, pBot, a });
  }
  if (ridgePts.length >= 2) {
    ctx.fillStyle = theme === 'sea' ? 'rgba(66, 102, 136, 0.44)' : 'rgba(72, 94, 118, 0.52)';
    for (let i = 0; i < ridgePts.length - 1; i++) {
      if (Math.abs(ridgePts[i + 1].pTop.sx - ridgePts[i].pTop.sx) > screenW * 0.65) continue;
      ctx.beginPath();
      ctx.moveTo(ridgePts[i].pBot.sx, ridgePts[i].pBot.sy);
      ctx.lineTo(ridgePts[i].pTop.sx, ridgePts[i].pTop.sy);
      ctx.lineTo(ridgePts[i + 1].pTop.sx, ridgePts[i + 1].pTop.sy);
      ctx.lineTo(ridgePts[i + 1].pBot.sx, ridgePts[i + 1].pBot.sy);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 3D Multi-Depth Volumetric Clouds
  const cloudList = [];
  for (let i = 0; i < CLOUDS.length; i++) {
    const cl = CLOUDS[i];
    if (dt > 0) {
      cl.x += cl.speed * dt;
      if (cl.x - cl.w > WORLD_W) cl.x = -cl.w;
    }
    const cz = (((i * 541) % 3600) - 1800);
    if (Math.hypot(cl.x - activeCam.cx, cz - activeCam.cz) > 4800) continue;
    const p = projectRaw3D(cl.x, -cl.y, cz);
    if (!p.visible || p.depth > 5200 || p.sx < -280 || p.sx > screenW + 280) continue;
    cloudList.push({ cl, p });
  }
  cloudList.sort((a, b) => b.p.depth - a.p.depth);
  for (const { cl, p } of cloudList) {
    const rw = Math.max(14, cl.w * p.scale * 0.62);
    const rh = Math.max(7, cl.h * p.scale * 0.56);
    const alpha = clamp(1 - (p.depth - 1600) / 3800, 0.22, 0.86);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (cfg.tier === 1) {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
      ctx.fillRect(Math.round(p.sx - rw), Math.round(p.sy - rh), Math.round(rw * 2), Math.round(rh * 1.6));
    } else {
      const puffs = cfg.realistic ? 5 : 3;
      for (let k = 0; k < puffs; k++) {
        const ox = ((k - (puffs - 1) / 2) / Math.max(1, puffs * 0.5)) * rw * 0.72;
        const oy = -Math.cos((k - (puffs - 1) / 2) * 0.9) * rh * 0.35;
        const rad = rw * (0.46 + (k === Math.floor(puffs / 2) ? 0.22 : 0.08));
        ctx.fillStyle = makeRadialGrad(ctx, p.sx + ox, p.sy + oy - rad * 0.2, rad * 0.1, p.sx + ox, p.sy + oy, rad, [
          [0, 'rgba(255, 255, 255, 0.92)'],
          [0.55, 'rgba(226, 232, 240, 0.55)'],
          [1, 'rgba(148, 163, 184, 0)']
        ], 'rgba(241, 245, 249, 0.7)');
        ctx.beginPath();
        ctx.arc(p.sx + ox, p.sy + oy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

// =========================================================================
// 4. 360° 3D TERRAIN MESH & 3D OCEAN SURFACE (AROUND CAMERA IN FULL X & Z!)
// =========================================================================
function terrainHeight3D(heights, wx, wz, maxX, flatZones = []) {
  const ix = Math.round(clamp(wx, 0, Math.min(maxX, heights.length - 1)));
  let baseY2D = heights[ix];
  if (Math.abs(wz) > 10) {
    let flatMask = 1;
    for (const fz of flatZones) {
      if (wx >= fz.x1 - 120 && wx <= fz.x2 + 120) { flatMask = 0.06; break; }
    }
    const zBlend = clamp(Math.abs(wz) / 340, 0, 1) * flatMask;
    const undul =
      Math.sin(wx * 0.0028 + wz * 0.0042) * 58 +
      Math.cos(wx * 0.0061 - wz * 0.0031) * 28 +
      (Math.abs(wz) > 420 ? Math.max(0, Math.sin(wx * 0.0017 + Math.abs(wz) * 0.0022)) * (Math.abs(wz) - 420) * 0.17 : 0);
    baseY2D -= undul * zBlend;
  }
  return -baseY2D;
}

function render3DTerrainMesh(ctx, heights, maxX, waterY2D, theme, skyPal, cfg, redBaseX1 = Infinity, flatZones = []) {
  const camX = activeCam.cx;
  const camZ = activeCam.cz;
  const step = activeCam.isTrue3D ? 220 : 160;
  const spanX = activeCam.isTrue3D ? 2600 : 3200;
  const minX = Math.max(0, Math.floor((camX - spanX) / step) * step);
  const endX = Math.min(maxX, Math.ceil((camX + spanX) / step) * step);
  if (minX >= endX) return;

  const zRows = activeCam.isTrue3D
    ? (() => {
        const arr = [];
        const z0 = Math.floor((camZ - 2200) / 260) * 260;
        for (let z = z0; z <= camZ + 2200; z += 260) arr.push(z);
        return arr;
      })()
    : (isAxialForwardView()
      ? [-2200, -1350, -720, -340, -130, 0, 130, 340, 720, 1350, 2200]
      : [2600, 1750, 1120, 640, 300, 90, -90, -280, -520]);

  const grassCol = cfg.realistic
    ? (theme === 'ground' ? '#636d44' : '#4a6b38')
    : (theme === 'ground' ? '#65a30d' : (theme === 'heli' ? '#4d7c0f' : '#22c55e'));
  const rockCol = cfg.realistic ? '#6b6254' : '#78716c';
  const concreteCol = '#525b66';
  const shoreCol = cfg.realistic ? '#8a7e68' : '#94a3b8';

  const quads = [];
  for (let zi = 0; zi < zRows.length - 1; zi++) {
    const zA = zRows[zi], zB = zRows[zi + 1];
    for (let wx = minX; wx < endX; wx += step) {
      const wx2 = Math.min(endX, wx + step);
      const y00 = terrainHeight3D(heights, wx, zA, maxX, flatZones);
      const y10 = terrainHeight3D(heights, wx2, zA, maxX, flatZones);
      const y11 = terrainHeight3D(heights, wx2, zB, maxX, flatZones);
      const y01 = terrainHeight3D(heights, wx, zB, maxX, flatZones);
      let col = grassCol;
      const midY2D = -(y00 + y11) * 0.5;
      if (wx >= redBaseX1 && Math.abs((zA + zB) * 0.5) < 320) col = concreteCol;
      else if (waterY2D !== Infinity && midY2D > waterY2D - 10) col = shoreCol;
      else if (((Math.floor(wx / step) + zi * 3) % 7) === 0 && Math.abs(zA) > 260) col = rockCol;

      pushPoly(quads, [[wx, y00, zA], [wx2, y10, zA], [wx2, y11, zB], [wx, y01, zB]], col, {
        fogRgb: skyPal.fog,
        stroke: cfg.tier === 1 ? 'rgba(15, 23, 42, 0.25)' : 'rgba(15, 23, 42, 0.08)',
        lineWidth: cfg.tier === 1 ? 1.1 : 0.6
      });
    }
  }
  flushPolyQueue(ctx, quads);

  // 3D Conifer Pine Trees around the battlefield
  const treeQuads = [];
  const pineDark = cfg.realistic ? '#2c4627' : '#166534';
  const pineLit = cfg.realistic ? '#466838' : '#22c55e';
  const tStep = 300;
  const tStartX = Math.max(200, Math.floor((camX - 1800) / tStep) * tStep);
  const tEndX = Math.min(maxX - 200, Math.ceil((camX + 1800) / tStep) * tStep);
  const tStartZ = Math.floor((camZ - 1200) / tStep) * tStep;
  const tEndZ = Math.ceil((camZ + 1200) / tStep) * tStep;
  for (let lz = tStartZ; lz <= tEndZ; lz += tStep) {
    if (Math.abs(lz) < 85) continue;
    for (let tx = tStartX; tx <= tEndX; tx += tStep) {
      const hash = ((tx * 37) ^ (Math.abs(lz) * 71)) & 15;
      if (hash > 5) continue;
      const tyUp = terrainHeight3D(heights, tx, lz, maxX, flatZones);
      if (waterY2D !== Infinity && -tyUp > waterY2D - 14) continue;
      const th = 22 + (hash % 3) * 8;
      const tr = makeTransform(tx, -tyUp, lz, 0, 0, false, 1);
      addBox3D(treeQuads, tr, 0, 4, 0, 2.2, 4, 2.2, '#4a3525', { fogRgb: skyPal.fog });
      addPyramid3D(treeQuads, tr, [[-9, 7, -9], [9, 7, -9], [9, 7, 9], [-9, 7, 9]], [0, 7 + th * 0.68, 0], pineDark, { fogRgb: skyPal.fog });
      addPyramid3D(treeQuads, tr, [[-6, 7 + th * 0.4, -6], [6, 7 + th * 0.4, -6], [6, 7 + th * 0.4, 6], [-6, 7 + th * 0.4, 6]], [0, 7 + th, 0], pineLit, { fogRgb: skyPal.fog });
    }
  }
  flushPolyQueue(ctx, treeQuads);
}

function render3DOceanMesh(ctx, waterY2D, floorY2D, xMinWorld, xMaxWorld, skyPal, cfg, timeSec, submerged = false) {
  const camX = activeCam.cx;
  const camZ = activeCam.cz;
  const step = activeCam.isTrue3D ? 240 : 200;
  const span = activeCam.isTrue3D ? 2800 : 3400;
  const minX = Math.max(xMinWorld, Math.floor((camX - span) / step) * step);
  const maxX = Math.min(xMaxWorld, Math.ceil((camX + span) / step) * step);
  if (minX >= maxX) return;

  const zRows = activeCam.isTrue3D
    ? (() => {
        const arr = [];
        const z0 = Math.floor((camZ - 2400) / 280) * 280;
        for (let z = z0; z <= camZ + 2400; z += 280) arr.push(z);
        return arr;
      })()
    : (isAxialForwardView()
      ? [-2600, -1550, -820, -380, -150, 0, 150, 380, 820, 1550, 2600]
      : [3200, 2100, 1280, 700, 320, 90, -110, -320, -560]);

  const baseSeaCol = cfg.realistic ? '#123a5c' : (cfg.tier >= 3 ? '#0c4a7a' : '#0369a1');
  const waveY = (wx, wz) => -waterY2D + Math.sin(wx * 0.011 + timeSec * 2.1 + wz * 0.008) * 5.5 + Math.cos(wx * 0.006 - timeSec * 1.3 - wz * 0.011) * 3.5;

  const quads = [];
  for (let zi = 0; zi < zRows.length - 1; zi++) {
    const zA = zRows[zi], zB = zRows[zi + 1];
    for (let wx = minX; wx < maxX; wx += step) {
      const wx2 = Math.min(maxX, wx + step);
      const y00 = waveY(wx, zA), y10 = waveY(wx2, zA), y11 = waveY(wx2, zB), y01 = waveY(wx, zB);
      const glint = ((Math.floor(wx / step) + zi) % 4 === 0);
      const col = (cfg.tier >= 2 && glint) ? (cfg.realistic ? '#2c5878' : '#1e78b0') : baseSeaCol;
      pushPoly(quads, [[wx, y00, zA], [wx2, y10, zA], [wx2, y11, zB], [wx, y01, zB]], col, {
        fogRgb: skyPal.fog,
        alpha: submerged ? 0.56 : 0.94,
        stroke: cfg.tier === 1 ? 'rgba(125, 211, 252, 0.22)' : 'rgba(186, 230, 253, 0.14)',
        lineWidth: cfg.tier === 1 ? 1 : 0.7
      });
    }
  }
  flushPolyQueue(ctx, quads);

  if (submerged && floorY2D) {
    const bedQuads = [];
    for (let zi = 0; zi < zRows.length - 1; zi += 2) {
      for (let wx = minX; wx < maxX; wx += step * 2) {
        const wx2 = Math.min(maxX, wx + step * 2);
        const zB = zRows[Math.min(zRows.length - 1, zi + 2)];
        pushPoly(bedQuads, [[wx, -floorY2D, zRows[zi]], [wx2, -floorY2D, zRows[zi]], [wx2, -floorY2D, zB], [wx, -floorY2D, zB]], '#0d2838', { fogRgb: [4, 24, 46] });
      }
    }
    flushPolyQueue(ctx, bedQuads);
  }
}

// =========================================================================
// 5. 3D STRUCTURES & FULL 3D-ORIENTED VEHICLE MODELS
// =========================================================================
function add3DAirbase(queue, base, skyPal, cfg, timeSec) {
  if (Math.hypot((base.x1 + base.x2) * 0.5 - activeCam.cx, activeCam.cz) > 4800) return;
  const rwLen = base.x2 - base.x1;
  const rwMid = (base.x1 + base.x2) * 0.5;
  const rwTr = makeTransform(rwMid, base.y, 0, 0, 0, false, 1);
  addBox3D(queue, rwTr, 0, 1, 0, rwLen * 0.5, 2.5, 58, cfg.realistic ? '#363d47' : '#334155', { topColor: cfg.realistic ? '#464f5c' : '#475569', fogRgb: skyPal.fog });
  for (let rx = -rwLen * 0.45; rx <= rwLen * 0.45; rx += 56) {
    addQuad3D(queue, rwTr, [rx - 14, 4, -4], [rx + 14, 4, -4], [rx + 14, 4, 4], [rx - 14, 4, 4], '#f8fafc', { unlit: true, fogRgb: skyPal.fog });
  }
  const hTr = makeTransform(base.hangarX, base.y, 118, 0, 0, false, 1);
  const wallCol = cfg.realistic ? (base.team === 'blue' ? '#586675' : '#57534e') : (base.team === 'blue' ? '#1d4ed8' : '#b91c1c');
  const roofCol = cfg.realistic ? '#7c8b99' : (base.team === 'blue' ? '#1e3a8a' : '#7f1d1d');
  addBox3D(queue, hTr, 0, 18, 0, 44, 18, 34, wallCol, { fogRgb: skyPal.fog });
  addQuad3D(queue, hTr, [-48, 36, -38], [48, 36, -38], [48, 52, 0], [-48, 52, 0], roofCol, { fogRgb: skyPal.fog });
  addQuad3D(queue, hTr, [-48, 52, 0], [48, 52, 0], [48, 36, 38], [-48, 36, 38], roofCol, { fogRgb: skyPal.fog });
  const rTr = makeTransform(base.radarX, base.y, 96, 0, 0, false, 1);
  addBox3D(queue, rTr, 0, 22, 0, 4, 22, 4, '#94a3b8', { fogRgb: skyPal.fog });
  const da = timeSec * 2.8;
  addQuad3D(queue, rTr, [-Math.cos(da) * 14, 44, -Math.sin(da) * 14], [Math.cos(da) * 14, 44, Math.sin(da) * 14], [Math.cos(da) * 14, 54, Math.sin(da) * 14], [-Math.cos(da) * 14, 54, -Math.sin(da) * 14], '#e2e8f0', { fogRgb: skyPal.fog });
}

function add3DCarrier(queue, skyPal, cfg, timeSec) {
  const c = CARRIER_BLUE;
  if (Math.hypot(c.x - activeCam.cx, activeCam.cz) > 5200) return;
  const deckW = c.deckX2 - c.deckX1;
  const midX = (c.deckX1 + c.deckX2) * 0.5;
  const hullH = SEA_SURFACE_Y - c.deckY;
  const tr = makeTransform(midX, SEA_SURFACE_Y, 0, 0, 0, false, 1);
  addBox3D(queue, tr, 0, 4, 0, deckW * 0.46, 6, 48, '#7f1d1d', { fogRgb: skyPal.fog });
  addBox3D(queue, tr, 0, hullH * 0.52, 0, deckW * 0.48, hullH * 0.48, 54, cfg.realistic ? '#5a6673' : '#334155', { fogRgb: skyPal.fog });
  addBox3D(queue, tr, 0, hullH + 3, 0, deckW * 0.52, 4, 68, cfg.realistic ? '#262f38' : '#1e293b', { topColor: cfg.realistic ? '#3a4654' : '#475569', fogRgb: skyPal.fog });
  for (let rx = -deckW * 0.42; rx <= deckW * 0.42; rx += 46) {
    addQuad3D(queue, tr, [rx - 12, hullH + 7.5, -3], [rx + 12, hullH + 7.5, -3], [rx + 12, hullH + 7.5, 3], [rx - 12, hullH + 7.5, 3], '#f8fafc', { unlit: true, fogRgb: skyPal.fog });
  }
  const ixRel = c.islandX - midX;
  addBox3D(queue, tr, ixRel, hullH + 30, 50, 32, 26, 18, cfg.realistic ? '#64748b' : '#475569', { fogRgb: skyPal.fog });
  addBox3D(queue, tr, ixRel, hullH + 46, 50, 26, 6, 15, '#38bdf8', { unlit: true, fogRgb: skyPal.fog });
  const da = timeSec * 3.0;
  addQuad3D(queue, tr, [ixRel - Math.cos(da) * 14, hullH + 78, 50 - Math.sin(da) * 14], [ixRel + Math.cos(da) * 14, hullH + 78, 50 + Math.sin(da) * 14], [ixRel + Math.cos(da) * 14, hullH + 86, 50 + Math.sin(da) * 14], [ixRel - Math.cos(da) * 14, hullH + 86, 50 - Math.sin(da) * 14], '#e2e8f0', { fogRgb: skyPal.fog });
}

function add3DGroundTarget(queue, gt, skyPal, timeSec) {
  const gz = activeCam.isTrue3D ? (gt.z || 0) : 0;
  if (Math.hypot(gt.x - activeCam.cx, gz - activeCam.cz) > 4800) return;
  const tr = makeTransform(gt.x, gt.y, gz, gt.moveSpeed > 0 ? -(gt.slope || 0) : 0, 0, (gt.facing || 1) < 0, 1, activeCam.isTrue3D ? (gt.yaw3d || 0) : 0);
  if (gt.kind === 'truck' || gt.kind === 'aaa_truck') {
    const bodyCol = gt.team === 'blue' ? '#1d4ed8' : (gt.kind === 'aaa_truck' ? '#7f1d1d' : '#991b1b');
    addBox3D(queue, tr, -8, 13, 0, 18, 8, 12, bodyCol, { fogRgb: skyPal.fog });
    addBox3D(queue, tr, 15, 11, 0, 8, 7, 11, gt.team === 'blue' ? '#38bdf8' : '#d97706', { fogRgb: skyPal.fog });
  } else if (gt.kind === 'sam_site') {
    addBox3D(queue, tr, 0, 7, 0, 26, 7, 18, '#334155', { fogRgb: skyPal.fog });
    addBox3D(queue, tr, 0, 19, 0, 14, 6, 12, '#b91c1c', { fogRgb: skyPal.fog });
    addBox3D(queue, tr, -10, 30, -5, 14, 3, 3, '#f8fafc', { fogRgb: skyPal.fog });
    addBox3D(queue, tr, -10, 30, 5, 14, 3, 3, '#f8fafc', { fogRgb: skyPal.fog });
  } else if (gt.kind === 'radar_site') {
    addBox3D(queue, tr, 0, 11, 0, 22, 11, 18, '#475569', { fogRgb: skyPal.fog });
    addBox3D(queue, tr, 0, 32, 0, 4, 12, 4, '#cbd5e1', { fogRgb: skyPal.fog });
    const a = timeSec * 3.2;
    addQuad3D(queue, tr, [-Math.cos(a) * 16, 44, -Math.sin(a) * 16], [Math.cos(a) * 16, 44, Math.sin(a) * 16], [Math.cos(a) * 16, 54, Math.sin(a) * 16], [-Math.cos(a) * 16, 54, -Math.sin(a) * 16], '#f8fafc', { fogRgb: skyPal.fog });
  } else {
    const col = gt.kind === 'hq' ? '#7f1d1d' : (gt.kind === 'depot' ? '#9a3412' : '#64748b');
    addBox3D(queue, tr, 0, 18, 0, (gt.width || 68) * 0.46, (gt.height || 34) * 0.5, 28, col, { fogRgb: skyPal.fog });
  }
}

function add3DPlane(queue, p, skyPal, cfg, timeSec) {
  const pz = activeCam.isTrue3D ? (p.z || 0) : 0;
  if (Math.hypot(p.x - activeCam.cx, pz - activeCam.cz) > 5200) return;
  const tier = cfg.tier || 2;
  const spriteKey = p.isDrone ? 'drone' : (p.paletteKey || (p.team === 'red' ? 'red' : 'blue'));
  const pal = resolvePalette(PALETTES, spriteKey, p.team === 'red' ? 'red' : 'blue', 'plane', tier);
  const id = p.def ? p.def.id : 'sabre';
  const isSeahawk = id === 'seahawk_plane';
  const isA10 = id === 'a10';
  const isSeaplane = id === 'seaplane';
  const isBomber = Boolean(p.isBomber || (p.def && p.def.bombCap > 0 && !isA10 && !isSeaplane));

  const yaw = activeCam.isTrue3D ? (p.yaw3d || 0) : 0;
  const pitchUp = activeCam.isTrue3D ? (p.pitch3d || 0) : -(p.angle || 0);
  const bankRoll = activeCam.isTrue3D ? (p.roll3d || 0) : (p.onGround ? 0 : clamp(Math.sin(p.angle || 0) * 0.45, -0.78, 0.78));
  const tr = makeTransform(p.x, p.y, pz, pitchUp, bankRoll, false, 1.15, yaw);
  const alpha = (isSeahawk && p.stealthActive) ? 0.52 : 1;
  const o = { fogRgb: skyPal.fog, alpha, stroke: cfg.tier === 1 ? 'rgba(15,23,42,0.45)' : null };

  const bodyL = isBomber ? 30 : 25;
  const bodyH = isBomber ? 5.5 : 4.5;
  const bodyW = isSeahawk ? 7.5 : 5.2;
  addBox3D(queue, tr, -2, 0, 0, bodyL, bodyH, bodyW, pal.B, { ...o, topColor: pal.L, bottomColor: pal.D });
  addPyramid3D(queue, tr, [[bodyL - 2, -bodyH, -bodyW], [bodyL - 2, bodyH, -bodyW], [bodyL - 2, bodyH, bodyW], [bodyL - 2, -bodyH, bodyW]], [bodyL + 15, -0.5, 0], isSeahawk ? pal.D : pal.L, o);
  addBox3D(queue, tr, 9, bodyH + 2.6, 0, 7.5, 2.8, 3.2, pal.C || '#38bdf8', { ...o, topColor: pal.G || '#e0f2fe', unlit: cfg.tier >= 3 });

  const span = isA10 ? 44 : (isBomber ? 46 : (isSeaplane ? 42 : 36));
  const rootFront = isSeahawk ? 10 : 8;
  const rootBack = isA10 ? -6 : -14;
  const tipFront = isA10 ? 6 : (isSeaplane ? 5 : -8);
  const tipBack = isA10 ? -5 : (isSeaplane ? -6 : -18);
  const dih = isA10 ? 2.5 : -1.5;
  addQuad3D(queue, tr, [rootFront, 0, -bodyW], [tipFront, dih, -span], [tipBack, dih, -span], [rootBack, 0, -bodyW], pal.L, o);
  addQuad3D(queue, tr, [rootFront, 0, bodyW], [tipFront, dih, span], [tipBack, dih, span], [rootBack, 0, bodyW], pal.L, o);
  addBox3D(queue, tr, (tipFront + tipBack) * 0.5, dih - 1.5, -span, 6, 1.4, 1.4, pal.Y || '#facc15', o);
  addBox3D(queue, tr, (tipFront + tipBack) * 0.5, dih - 1.5, span, 6, 1.4, 1.4, pal.Y || '#facc15', o);
  addQuad3D(queue, tr, [-bodyL + 8, 0, -3], [-bodyL - 2, 0, -15], [-bodyL - 7, 0, -15], [-bodyL + 1, 0, -3], pal.D, o);
  addQuad3D(queue, tr, [-bodyL + 8, 0, 3], [-bodyL - 2, 0, 15], [-bodyL - 7, 0, 15], [-bodyL + 1, 0, 3], pal.D, o);

  if (isSeahawk) {
    addQuad3D(queue, tr, [-bodyL + 8, bodyH, -4], [-bodyL - 5, bodyH + 13, -12], [-bodyL - 9, bodyH + 11, -12], [-bodyL + 1, bodyH, -4], pal.D, o);
    addQuad3D(queue, tr, [-bodyL + 8, bodyH, 4], [-bodyL - 5, bodyH + 13, 12], [-bodyL - 9, bodyH + 11, 12], [-bodyL + 1, bodyH, 4], pal.D, o);
  } else if (isA10) {
    addBox3D(queue, tr, -14, bodyH + 3.5, -9, 9, 3.5, 3.5, pal.D, o);
    addBox3D(queue, tr, -14, bodyH + 3.5, 9, 9, 3.5, 3.5, pal.D, o);
    addQuad3D(queue, tr, [-bodyL + 4, 0, -14], [-bodyL - 4, 12, -14], [-bodyL - 8, 12, -14], [-bodyL - 1, 0, -14], pal.B, o);
    addQuad3D(queue, tr, [-bodyL + 4, 0, 14], [-bodyL - 4, 12, 14], [-bodyL - 8, 12, 14], [-bodyL - 1, 0, 14], pal.B, o);
  } else {
    addQuad3D(queue, tr, [-bodyL + 11, bodyH, 0], [-bodyL - 3, bodyH + 14, 0], [-bodyL - 8, bodyH + 14, 0], [-bodyL + 1, bodyH, 0], pal.D, o);
  }
  if (isSeaplane) {
    addBox3D(queue, tr, 2, -bodyH - 7, -14, 15, 2.8, 3.5, '#e2e8f0', o);
    addBox3D(queue, tr, 2, -bodyH - 7, 14, 15, 2.8, 3.5, '#e2e8f0', o);
  }
  if (!p.onGround && (p.throttle || 0) > 65) {
    const flameL = (p.throttle > 100 ? 22 : 12) + Math.sin(timeSec * 42 + p.id) * 3;
    const fCol = p.isOverpowered ? '#38bdf8' : (p.throttle > 100 ? '#fb923c' : '#fde047');
    addPyramid3D(queue, tr, [[-bodyL - 2, -3.2, -3.2], [-bodyL - 2, 3.2, -3.2], [-bodyL - 2, 3.2, 3.2], [-bodyL - 2, -3.2, 3.2]], [-bodyL - 2 - flameL, 0, 0], fCol, { unlit: true, fogRgb: skyPal.fog });
  }
}

// Forward Bow Deck + Rotating 3D Turret visible ahead of Bridge OR Deck View!
function add3DOwnShipBow(queue, s, skyPal, cfg) {
  const tier = cfg.tier || 2;
  const spriteKey = s.paletteKey || (s.team === 'red' ? 'red' : 'blue');
  const pal = resolvePalette(SHIP_PALETTES, spriteKey, s.team === 'red' ? 'red' : 'blue', s.isSubmarine ? 'sub' : 'ship', tier);
  const sz = activeCam.isTrue3D ? (s.z || 0) : 0;
  const yaw = activeCam.isTrue3D ? (s.yaw3d || 0) : 0;
  const flip = activeCam.isTrue3D ? false : (s.facing < 0);
  const tr = makeTransform(s.x, s.y, sz, 0, 0, flip, 1, yaw);
  const o = { fogRgb: skyPal.fog, noFog: true };
  const hl = (s.hullW || 118) * 0.48;
  const hw = 22;
  const hh = 15;

  if (s.isSubmarine) {
    if (!s.isSubmerged) {
      addBox3D(queue, tr, hl * 0.58, 9, 0, hl * 0.42, 6, 11, pal.B, { ...o, topColor: pal.L });
      addPyramid3D(queue, tr, [[hl, 3, -10], [hl, 15, -10], [hl, 15, 10], [hl, 3, 10]], [hl + 22, 9, 0], pal.D, o);
    }
    return;
  }

  // Armored Foredeck, Railings, VLS Missile Cells & Pointed Bow Prow
  addBox3D(queue, tr, hl * 0.52, hh * 0.72, 0, hl * 0.42, hh * 0.45, hw, pal.B, { ...o, topColor: pal.D });
  addPyramid3D(queue, tr, [[hl * 0.92, 4, -hw], [hl * 0.92, hh * 1.16, -hw], [hl * 0.92, hh * 1.16, hw], [hl * 0.92, 4, hw]], [hl + 30, hh * 1.05, 0], pal.L, o);
  // White Deck Markings + Side Safety Railings (Extra detailed for DECK VIEW!)
  addQuad3D(queue, tr, [12, hh + 0.6, -2.5], [hl * 0.9, hh + 0.6, -2.5], [hl * 0.9, hh + 0.6, 2.5], [12, hh + 0.6, 2.5], '#f8fafc', { ...o, unlit: true });
  addBox3D(queue, tr, hl * 0.48, hh + 2.5, -hw + 1, hl * 0.40, 1.2, 0.8, '#cbd5e1', o);
  addBox3D(queue, tr, hl * 0.48, hh + 2.5, hw - 1, hl * 0.40, 1.2, 0.8, '#cbd5e1', o);
  // 8-Cell VLS Vertical Launch Hatch Grid on Foredeck
  addBox3D(queue, tr, hl * 0.30, hh + 1.2, 0, 10, 1.4, 10, '#334155', o);

  // Independently Aiming 3D Main Cannon Turret!
  const turYaw = activeCam.isTrue3D ? (s.aimYaw3d || yaw) : yaw;
  const turTr = makeTransform(
    s.x + Math.cos(yaw) * (hl * 0.58),
    s.y,
    sz - Math.sin(yaw) * (hl * 0.58),
    0, 0, flip, 1, turYaw
  );
  addBox3D(queue, turTr, 0, hh + 5, 0, 9, 5, 8, pal.L, o);
  const elev = s.turretElev || 0.35;
  const bl = 34;
  addQuad3D(queue, turTr, [0, hh + 4.5, -2.4], [Math.cos(elev) * bl, hh + 6 + Math.sin(elev) * bl - 1.6, -1.6], [Math.cos(elev) * bl, hh + 6 + Math.sin(elev) * bl + 1.6, 1.6], [0, hh + 7.5, 2.4], '#e2e8f0', o);
}

// Own Tank Gun Barrel aligned directly with true 3D Turret Azimuth & Elevation!
function add3DOwnTankBarrel(queue, t, skyPal) {
  if (t.def && t.def.isHimars && activeCam.viewId !== 'TANK_CANNON') return;
  const tz = activeCam.isTrue3D ? (t.z || 0) : 0;
  const yaw = activeCam.isTrue3D ? (t.aimYaw3d || t.yaw3d || 0) : 0;
  const flip = activeCam.isTrue3D ? false : (t.facing < 0);
  const tr = makeTransform(t.x, t.y, tz, 0, 0, flip, 1, yaw);
  const o = { fogRgb: skyPal.fog, noFog: true };
  const elev = t.turretElev !== undefined ? t.turretElev : 0.14;
  const recoil = t.gunCooldown > 0 ? Math.min(6, t.gunCooldown * 18) : 0;
  const bLen = (t.def && t.def.isArtillery ? 44 : 38) - recoil;
  const bx1 = 14, by1 = 22.5;
  const bx2 = bx1 + Math.cos(elev) * bLen;
  const by2 = by1 + Math.sin(elev) * bLen;
  if (t.def && t.def.isAA) {
    addQuad3D(queue, tr, [bx1, by1, -6], [bx2, by2 - 1.2, -5], [bx2, by2 + 1.2, -3.5], [bx1, by1 + 2, -4], '#cbd5e1', o);
    addQuad3D(queue, tr, [bx1, by1, 4], [bx2, by2 - 1.2, 3.5], [bx2, by2 + 1.2, 5], [bx1, by1 + 2, 6], '#cbd5e1', o);
  } else {
    addQuad3D(queue, tr, [bx1, by1 - 1.6, -2.2], [bx2, by2 - 1.3, -1.5], [bx2, by2 + 1.3, 1.5], [bx1, by1 + 1.6, 2.2], '#94a3b8', o);
    addQuad3D(queue, tr, [bx1, by1 + 1.6, -2.2], [bx2, by2 + 1.3, -1.5], [bx2, by2 + 1.3, 1.5], [bx1, by1 + 1.6, 2.2], '#e2e8f0', o);
  }
}

function add3DShip(queue, s, skyPal, cfg, timeSec) {
  const sz = activeCam.isTrue3D ? (s.z || 0) : 0;
  if (Math.hypot(s.x - activeCam.cx, sz - activeCam.cz) > 5400) return;
  const tier = cfg.tier || 2;
  const spriteKey = s.isDrone ? 'drone' : (s.paletteKey || (s.team === 'red' ? 'red' : 'blue'));
  const pal = resolvePalette(SHIP_PALETTES, spriteKey, s.team === 'red' ? 'red' : 'blue', s.isSubmarine ? 'sub' : 'ship', tier);
  const yaw = activeCam.isTrue3D ? (s.yaw3d || 0) : 0;
  const flip = activeCam.isTrue3D ? false : (s.facing < 0);
  const tr = makeTransform(s.x, s.y, sz, 0, 0, flip, 1, yaw);
  const o = { fogRgb: skyPal.fog, stroke: cfg.tier === 1 ? 'rgba(15,23,42,0.4)' : null };

  if (s.isSubmarine) {
    const hl = (s.hullW || 110) * 0.44, hr = 11;
    addBox3D(queue, tr, 0, hr, 0, hl, hr * 0.85, hr * 1.15, pal.B, { ...o, topColor: pal.L, bottomColor: pal.D });
    addPyramid3D(queue, tr, [[hl, 2, -hr], [hl, hr * 1.8, -hr], [hl, hr * 1.8, hr], [hl, 2, hr]], [hl + 18, hr, 0], pal.D, o);
    addPyramid3D(queue, tr, [[-hl, 2, -hr], [-hl, hr * 1.8, -hr], [-hl, hr * 1.8, hr], [-hl, 2, hr]], [-hl - 20, hr, 0], pal.D, o);
    addBox3D(queue, tr, 8, hr * 2.2, 0, 11, 9, 4.5, pal.S || pal.D, o);
    addBox3D(queue, tr, 10, hr * 2.3, 0, 5, 1.5, 13, pal.L, o);
    return;
  }

  const hl = (s.hullW || 118) * 0.46, hw = 22, hh = 15;
  addBox3D(queue, tr, -2, 3, 0, hl * 0.92, 3.5, hw * 0.88, '#7f1d1d', o);
  addBox3D(queue, tr, -2, hh * 0.65, 0, hl * 0.88, hh * 0.52, hw, pal.B, { ...o, topColor: pal.D });
  addPyramid3D(queue, tr, [[hl * 0.86, 3, -hw], [hl * 0.86, hh * 1.18, -hw], [hl * 0.86, hh * 1.18, hw], [hl * 0.86, 3, hw]], [hl + 22, hh * 1.05, 0], pal.L, o);
  addBox3D(queue, tr, -4, hh + 10, 0, hl * 0.34, 10, hw * 0.68, pal.S || pal.L, o);
  addBox3D(queue, tr, -1, hh + 23, 0, hl * 0.18, 7, hw * 0.48, pal.L, o);
  addBox3D(queue, tr, hl * 0.14, hh + 24, 0, 4, 2.5, hw * 0.42, '#38bdf8', { ...o, unlit: true });
  const da = timeSec * 3.4 + s.id;
  addQuad3D(queue, tr, [-2 - Math.cos(da) * 9, hh + 45, -Math.sin(da) * 9], [-2 + Math.cos(da) * 9, hh + 45, Math.sin(da) * 9], [-2 + Math.cos(da) * 9, hh + 50, Math.sin(da) * 9], [-2 - Math.cos(da) * 9, hh + 50, -Math.sin(da) * 9], '#e2e8f0', o);
  const turX = hl * 0.48, elev = s.turretElev || 0.35, bl = 26;
  addBox3D(queue, tr, turX, hh + 4, 0, 8, 4.5, 7, pal.D, o);
  addQuad3D(queue, tr, [turX, hh + 4, -2], [turX + Math.cos(elev) * bl, hh + 5 + Math.sin(elev) * bl - 1.5, -1.5], [turX + Math.cos(elev) * bl, hh + 5 + Math.sin(elev) * bl + 1.5, 1.5], [turX, hh + 7, 2], '#e2e8f0', o);
}

function add3DTank(queue, t, skyPal, cfg, timeSec) {
  const tz = activeCam.isTrue3D ? (t.z || 0) : 0;
  if (Math.hypot(t.x - activeCam.cx, tz - activeCam.cz) > 4800) return;
  const tier = cfg.tier || 2;
  const spriteKey = t.isDrone ? 'drone' : (t.paletteKey || (t.team === 'red' ? 'red' : 'blue'));
  const pal = resolvePalette(TANK_PALETTES, spriteKey, t.team === 'red' ? 'red' : 'blue', 'tank', tier);
  const yaw = activeCam.isTrue3D ? (t.yaw3d || 0) : 0;
  const flip = activeCam.isTrue3D ? false : (t.facing < 0);
  const tr = makeTransform(t.x, t.y, tz, -(t.slope || 0), 0, flip, 1.05, yaw);
  const o = { fogRgb: skyPal.fog, stroke: cfg.tier === 1 ? 'rgba(15,23,42,0.45)' : null };

  const isHimars = Boolean(t.def && t.def.isHimars);
  const isAA = Boolean(t.def && t.def.isAA);
  const isArty = Boolean(t.def && t.def.isArtillery);

  if (isHimars) {
    for (const wx of [-20, -6, 16]) {
      addBox3D(queue, tr, wx, 5.5, -13, 5.5, 5.5, 3, '#181c22', o);
      addBox3D(queue, tr, wx, 5.5, 13, 5.5, 5.5, 3, '#181c22', o);
    }
    addBox3D(queue, tr, -2, 11, 0, 26, 4, 12, pal.D, o);
    addBox3D(queue, tr, 15, 20, 0, 10, 8, 12, pal.B, { ...o, topColor: pal.L });
    addBox3D(queue, tr, 25, 21, 0, 1.2, 4, 9.5, '#38bdf8', { ...o, unlit: true });
    const podElev = clamp(t.turretElev || 0.58, 0.25, 1.05);
    const px = -10, py = 18, dx = Math.cos(podElev) * 24, dy = Math.sin(podElev) * 24;
    addQuad3D(queue, tr, [px - 6, py - 4, -9], [px + dx, py + dy - 4, -9], [px + dx, py + dy + 6, -9], [px - 6, py + 6, -9], pal.L, o);
    addQuad3D(queue, tr, [px - 6, py - 4, 9], [px + dx, py + dy - 4, 9], [px + dx, py + dy + 6, 9], [px - 6, py + 6, 9], pal.L, o);
    addQuad3D(queue, tr, [px + dx, py + dy - 4, -9], [px + dx, py + dy - 4, 9], [px + dx, py + dy + 6, 9], [px + dx, py + dy + 6, -9], '#f97316', { ...o, unlit: true });
    return;
  }

  addBox3D(queue, tr, 0, 5.5, -13, 25, 5.5, 4, pal.T || '#1e293b', o);
  addBox3D(queue, tr, 0, 5.5, 13, 25, 5.5, 4, pal.T || '#1e293b', o);
  addBox3D(queue, tr, 0, 12.5, 0, 24, 5.5, 12, pal.B, { ...o, topColor: pal.L, bottomColor: pal.D });

  // Independently rotating 3D Turret in True 3D!
  const turYaw = activeCam.isTrue3D ? (t.aimYaw3d !== undefined ? t.aimYaw3d : yaw) : yaw;
  const turTr = makeTransform(t.x, t.y, tz, 0, 0, flip, 1.05, turYaw);
  addBox3D(queue, turTr, isArty ? -6 : 1, 21.5, 0, isArty ? 14 : 12, 5.5, 10, pal.L, { ...o, topColor: pal.B });
  const elev = t.turretElev !== undefined ? t.turretElev : 0.14;
  const bLen = isArty ? 36 : (isAA ? 22 : 28);
  const bx1 = isArty ? 4 : 10, by1 = 22;
  const bx2 = bx1 + Math.cos(elev) * bLen, by2 = by1 + Math.sin(elev) * bLen;
  if (isAA) {
    addQuad3D(queue, turTr, [bx1, by1, -4.5], [bx2, by2 - 1, -4.5], [bx2, by2 + 1.5, -3], [bx1, by1 + 2, -3], '#cbd5e1', o);
    addQuad3D(queue, turTr, [bx1, by1, 3], [bx2, by2 - 1, 3], [bx2, by2 + 1.5, 4.5], [bx1, by1 + 2, 4.5], '#cbd5e1', o);
    const da = timeSec * 4.5 + t.id;
    addQuad3D(queue, turTr, [-4 - Math.cos(da) * 9, 28, -Math.sin(da) * 9], [-4 + Math.cos(da) * 9, 28, Math.sin(da) * 9], [-4 + Math.cos(da) * 9, 34, Math.sin(da) * 9], [-4 - Math.cos(da) * 9, 34, -Math.sin(da) * 9], '#38bdf8', o);
  } else {
    addQuad3D(queue, turTr, [bx1, by1 - 1.5, -2], [bx2, by2 - 1.4, -1.4], [bx2, by2 + 1.4, 1.4], [bx1, by1 + 1.5, 2], '#e2e8f0', o);
  }
}

function add3DHeli(queue, h, skyPal, cfg) {
  const hz = activeCam.isTrue3D ? (h.z || 0) : 0;
  if (Math.hypot(h.x - activeCam.cx, hz - activeCam.cz) > 4800) return;
  const tier = cfg.tier || 2;
  const spriteKey = h.isDrone ? 'drone' : (h.paletteKey || (h.team === 'red' ? 'red' : 'blue'));
  const pal = resolvePalette(HELI_PALETTES, spriteKey, h.team === 'red' ? 'red' : 'blue', 'heli', tier);
  const isKa52 = h.def && h.def.id === 'ka52';
  const yaw = activeCam.isTrue3D ? (h.yaw3d || 0) : 0;
  const flip = activeCam.isTrue3D ? false : (h.facing < 0);
  const tr = makeTransform(h.x, h.y, hz, -(h.tilt || 0) * (flip ? -1 : 1), 0, flip, 1.1, yaw);
  const o = { fogRgb: skyPal.fog, stroke: cfg.tier === 1 ? 'rgba(15,23,42,0.45)' : null };

  addBox3D(queue, tr, 2, 0, 0, 17, 6.5, 7, pal.B, { ...o, topColor: pal.L, bottomColor: pal.D });
  addPyramid3D(queue, tr, [[19, -5, -6], [19, 5, -6], [19, 5, 6], [19, -5, 6]], [29, -2, 0], pal.C || '#38bdf8', { ...o, unlit: cfg.tier >= 3 });
  addBox3D(queue, tr, 2, -2, -16, 6, 2, 10, pal.D, o);
  addBox3D(queue, tr, 2, -2, 16, 6, 2, 10, pal.D, o);
  addBox3D(queue, tr, -24, 2, 0, 15, 2.8, 2.5, pal.D, o);
  addQuad3D(queue, tr, [-35, 3, 0], [-42, 14, 0], [-46, 14, 0], [-39, 3, 0], pal.B, o);

  const drawRotor = (ry, phase) => {
    for (let b = 0; b < 2; b++) {
      const ang = phase + b * Math.PI * 0.5;
      const bx = Math.cos(ang) * 34, bz = Math.sin(ang) * 34;
      const px = -Math.sin(ang) * 2.2, pz = Math.cos(ang) * 2.2;
      addQuad3D(queue, tr, [2 - bx - px, ry, -bz - pz], [2 + bx - px, ry, bz - pz], [2 + bx + px, ry, bz + pz], [2 - bx + px, ry, -bz + pz], '#e2e8f0', { unlit: true, alpha: 0.78, fogRgb: skyPal.fog });
    }
  };
  drawRotor(11.5, h.rotorPhase || 0);
  if (isKa52) drawRotor(16.5, -(h.rotorPhase || 0) * 1.15);
}

function add3DDrone(queue, d, skyPal, timeSec) {
  const dz = activeCam.isTrue3D ? (d.z || 0) : 0;
  if (Math.hypot(d.x - activeCam.cx, dz - activeCam.cz) > 4800) return;
  const yaw = activeCam.isTrue3D ? (d.yaw3d || 0) : 0;
  const flip = activeCam.isTrue3D ? false : ((d.facing || 1) < 0);
  const tr = makeTransform(d.x, d.y, dz, -(d.angle || 0), 0, flip, 1, yaw);
  const o = { fogRgb: skyPal.fog };
  if (d.type === 'naval_reaper' || d.type === 'artillery_reaper') {
    addBox3D(queue, tr, 0, 0, 0, 17, 2.8, 3, '#cbd5e1', o);
    addBox3D(queue, tr, 10, 3.2, 0, 6, 2.2, 2.8, '#e2e8f0', o);
    addQuad3D(queue, tr, [3, 0, -3], [0, 2, -38], [-5, 2, -38], [-4, 0, -3], '#f1f5f9', o);
    addQuad3D(queue, tr, [3, 0, 3], [0, 2, 38], [-5, 2, 38], [-4, 0, 3], '#f1f5f9', o);
  } else if (d.type === 'ship_drone') {
    addBox3D(queue, tr, 2, 0, 0, 12, 4.5, 5, '#64748b', o);
    const a = (d.rotorPhase || timeSec * 25);
    addQuad3D(queue, tr, [2 - Math.cos(a) * 22, 8, -Math.sin(a) * 22], [2 + Math.cos(a) * 22, 8, Math.sin(a) * 22], [2 + Math.cos(a) * 22, 8, Math.sin(a) * 22 + 2.5], [2 - Math.cos(a) * 22, 8, -Math.sin(a) * 22 + 2.5], '#e2e8f0', { unlit: true, fogRgb: skyPal.fog });
  } else {
    addBox3D(queue, tr, 0, 0, 0, 6, 2.5, 6, '#f97316', o);
  }
}

// =========================================================================
// 6. DEDICATED COCKPIT & ALL 6 SPECIALIZED TACTICAL 3D VIEW OVERLAYS!
// =========================================================================
function drawViewHUDAndCockpit(ctx, screenW, screenH, timeSec) {
  const vid = activeCam.viewId;
  const kind = activeCam.focusKind;
  const e = activeCam.focusEntity;
  const cx = screenW * 0.5;
  const cy = screenH * 0.5;
  const hdgDeg = Math.round((((activeCam.isTrue3D ? state.true3D.aimYaw : (e && e.facing < 0 ? Math.PI : 0)) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) * (180 / Math.PI));

  ctx.save();

  // --- SPECIALIZED VIEW 1: 3D BOMBING VIEW (OPTICAL CCIP BOMBSIGHT) ---
  if (vid === 'BOMBING') {
    const imp = compute3DBombImpact(e || { x: activeCam.cx, y: -activeCam.cy, z: activeCam.cz, vx: 260, vy: 0, vz: 0 });
    const pImp = project3DPoint(imp.x, imp.y, imp.z);
    const altM = Math.max(0, Math.round((imp.y - (e ? e.y : -activeCam.cy)) * PX_TO_M));

    // Dark Bomb-Bay Optical Housing Bezel
    ctx.strokeStyle = 'rgba(10, 16, 24, 0.88)';
    ctx.lineWidth = Math.max(24, screenW * 0.035);
    ctx.strokeRect(0, 0, screenW, screenH);

    // Optical Drift Lines & Blast Radius Rings
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.82)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - 140, cy); ctx.lineTo(cx - 18, cy);
    ctx.moveTo(cx + 18, cy); ctx.lineTo(cx + 140, cy);
    ctx.moveTo(cx, cy - 110); ctx.lineTo(cx, cy - 18);
    ctx.moveTo(cx, cy + 18); ctx.lineTo(cx, cy + 110);
    ctx.stroke();

    const rx = pImp.visible ? pImp.sx : cx;
    const ry = pImp.visible ? pImp.sy : cy;
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(rx, ry, 28, 0, Math.PI * 2);
    ctx.arc(rx, ry, 58, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    ctx.fillText(`💣 3D BOMBING VIEW • CCIP ALT ${altM}m • TTI ${imp.tti.toFixed(1)}s • [B / X] DROP BOMB`, cx, screenH * 0.89);
    ctx.restore();
    return;
  }

  // --- SPECIALIZED VIEW 2: MQ-9 REAPER LASER TARGETING POD VIEW ---
  if (vid === 'REAPER_LASER') {
    const lp = state.true3D.laserWorldPos;
    const lt = state.true3D.laserTarget;
    const pSpot = project3DPoint(lp.x, lp.y, lp.z);

    // Subtle FLIR thermal green tint & MTS-B camera framing corners
    ctx.fillStyle = 'rgba(4, 38, 22, 0.14)';
    ctx.fillRect(0, 0, screenW, screenH);

    // Pulsing 3D Laser Designator Beam from top-center Reaper Pod straight onto the 3D Target!
    if (pSpot.visible) {
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.88)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 5]);
      ctx.beginPath();
      ctx.moveTo(cx, 18);
      ctx.lineTo(pSpot.sx, pSpot.sy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Laser Designation Diamond + Pulsing Ring
      const pulse = 18 + Math.sin(timeSec * 12) * 4;
      ctx.strokeStyle = lt ? '#ef4444' : '#4ade80';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(pSpot.sx - pulse, pSpot.sy - pulse, pulse * 2, pulse * 2);
    }

    // Optical FLIR Crosshair Brackets
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.78)';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 170, cy - 110, 340, 220);
    ctx.beginPath();
    ctx.moveTo(cx - 32, cy); ctx.lineTo(cx - 8, cy);
    ctx.moveTo(cx + 8, cy); ctx.lineTo(cx + 32, cy);
    ctx.moveTo(cx, cy - 32); ctx.lineTo(cx, cy - 8);
    ctx.moveTo(cx, cy + 8); ctx.lineTo(cx, cy + 32);
    ctx.stroke();

    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#4ade80';
    ctx.textAlign = 'center';
    const tgtTag = lt ? `LASER LOCK: ${lt.callsign || 'HOSTILE'}` : 'LASER DESIGNATING GROUND';
    ctx.fillText(`🛰 MQ-9 REAPER LASER TARGETING • ${tgtTag} • [SPACE] ARTILLERY • [X] HELLFIRE`, cx, screenH * 0.89);
    ctx.restore();
    return;
  }

  // --- SPECIALIZED VIEW 3: 3D MISSILE VIEW ---
  if (vid === 'MISSILE') {
    const activeM = state.activeGuidedMissile && state.activeGuidedMissile.life > 0
      ? state.activeGuidedMissile
      : state.missiles.find((m) => m.team === (e ? e.team : 'blue'));
    ctx.strokeStyle = activeM && activeM.type === 'SUBORBITAL_MSL' ? 'rgba(251, 146, 60, 0.92)' : 'rgba(56, 189, 248, 0.88)';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(cx - 150, cy - 95, 300, 190);
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.moveTo(cx - 42, cy); ctx.lineTo(cx + 42, cy);
    ctx.moveTo(cx, cy - 42); ctx.lineTo(cx, cy + 42);
    ctx.stroke();
    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    const mTag = activeM ? `${activeM.type} IN FLIGHT (${Math.round(activeM.speed || 500)} m/s)` : 'MISSILE SEEKER READY — PRESS [X / B / E] TO LAUNCH';
    ctx.fillText(`🚀 3D MISSILE VIEW • ${mTag}`, cx, screenH * 0.89);
    ctx.restore();
    return;
  }

  // --- SPECIALIZED VIEW 4: 3D SUBMARINE PERISCOPE VIEW ---
  if (vid === 'PERISCOPE') {
    const rad = Math.min(screenW, screenH) * 0.43;
    // Authentic dark optical periscope circular vignette mask
    ctx.fillStyle = 'rgba(2, 10, 18, 0.86)';
    ctx.beginPath();
    ctx.rect(0, 0, screenW, screenH);
    ctx.arc(cx, cy, rad, 0, Math.PI * 2, true);
    ctx.fill();

    // Graduated Green/Cyan Optical Reticle & Stadimeter Bars
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.moveTo(cx - rad, cy); ctx.lineTo(cx - 16, cy);
    ctx.moveTo(cx + 16, cy); ctx.lineTo(cx + rad, cy);
    ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy - 16);
    ctx.moveTo(cx, cy + 16); ctx.lineTo(cx, cy + rad);
    ctx.stroke();
    for (let t = -3; t <= 3; t++) {
      if (t === 0) continue;
      ctx.beginPath();
      ctx.moveTo(cx + t * 34, cy - 9); ctx.lineTo(cx + t * 34, cy + 9);
      ctx.moveTo(cx - 9, cy + t * 28); ctx.lineTo(cx + 9, cy + t * 28);
      ctx.stroke();
    }
    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#22d3ee';
    ctx.textAlign = 'center';
    const dep = e && e.depth ? Math.round(e.depth) : 0;
    ctx.fillText(`🔭 3D PERISCOPE VIEW • BRG ${String(hdgDeg).padStart(3, '0')}° • DEPTH ${dep}m • [Z] TORPEDO • [B] SUBORBITAL`, cx, cy + rad + 22);
    ctx.restore();
    return;
  }

  // --- SPECIALIZED VIEW 5: 3D TANK CANNON SIGHT VIEW ---
  if (vid === 'TANK_CANNON') {
    const imp = compute3DShellImpact(
      e ? e.x : activeCam.cx,
      e ? (e.y - 24) : -activeCam.cy,
      e ? (e.z || 0) : activeCam.cz,
      state.true3D.aimYaw,
      clamp(state.true3D.aimPitch, -0.52, 1.24),
      e && e.def && e.def.shellSpeed ? e.def.shellSpeed : 820
    );
    ctx.strokeStyle = 'rgba(12, 18, 24, 0.88)';
    ctx.lineWidth = Math.max(26, screenW * 0.04);
    ctx.strokeRect(0, 0, screenW, screenH);

    // Coaxial Gunner Mil-Dot Ballistic Tree
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.88)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(cx - 125, cy); ctx.lineTo(cx - 12, cy);
    ctx.moveTo(cx + 12, cy); ctx.lineTo(cx + 125, cy);
    ctx.moveTo(cx, cy - 85); ctx.lineTo(cx, cy - 12);
    ctx.moveTo(cx, cy + 12); ctx.lineTo(cx, cy + 115);
    ctx.stroke();
    for (let d = 24; d <= 96; d += 24) {
      ctx.beginPath();
      ctx.moveTo(cx - (18 - d * 0.1), cy + d);
      ctx.lineTo(cx + (18 - d * 0.1), cy + d);
      ctx.stroke();
    }
    const elevDeg = Math.round((clamp(state.true3D.aimPitch, -0.52, 1.24) * 180) / Math.PI);
    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    ctx.fillText(`🎯 3D TANK CANNON VIEW • AZ ${String(hdgDeg).padStart(3, '0')}° • ELEV ${elevDeg >= 0 ? '+' : ''}${elevDeg}° • LRF ${Math.round(imp.distM)}m`, cx, screenH * 0.89);
    ctx.restore();
    return;
  }

  // --- SPECIALIZED VIEW 6: 3D WARSHIP / CARRIER DECK VIEW ---
  if (vid === 'DECK') {
    // Open-air armored bridge-wing / flight-deck railing silhouette at bottom corners
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, screenH * 0.88); ctx.lineTo(screenW * 0.28, screenH * 0.88);
    ctx.moveTo(screenW * 0.72, screenH * 0.88); ctx.lineTo(screenW, screenH * 0.88);
    ctx.stroke();
    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'center';
    const elevDeg = Math.round((clamp(state.true3D.aimPitch, -0.2, 1.24) * 180) / Math.PI);
    ctx.fillText(`⚓ 3D DECK VIEW • BRG ${String(hdgDeg).padStart(3, '0')}° • ELEV ${elevDeg >= 0 ? '+' : ''}${elevDeg}° • [SPACE] SALVO • [B] SUBORBITAL`, cx, screenH * 0.93);
    ctx.restore();
    return;
  }

  // --- 3RD PERSON VIEW (TRUE 3D FLOATING MOUSE AIM RETICLE!) ---
  if (vid === 'THIRD') {
    const [afx, afyUp, afz] = dirFromYawPitch(state.true3D.aimYaw, state.true3D.aimPitch);
    const ex = e ? e.x : activeCam.cx;
    const ey = e ? e.y : -activeCam.cy;
    const ez = e ? (e.z || 0) : activeCam.cz;
    const pAim = project3DPoint(ex + afx * 420, ey - afyUp * 420, ez + afz * 420);
    const ax = pAim.visible ? pAim.sx : cx;
    const ay = pAim.visible ? pAim.sy : cy;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ax, ay, 16, 0, Math.PI * 2);
    ctx.moveTo(ax - 24, ay); ctx.lineTo(ax - 8, ay);
    ctx.moveTo(ax + 8, ay); ctx.lineTo(ax + 24, ay);
    ctx.moveTo(ax, ay - 24); ctx.lineTo(ax, ay - 8);
    ctx.moveTo(ax, ay + 8); ctx.lineTo(ax, ay + 24);
    ctx.stroke();
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'center';
    ctx.fillText(`3RD PERSON 3D • HDG ${String(hdgDeg).padStart(3, '0')}° • PITCH ${Math.round((state.true3D.aimPitch * 180) / Math.PI)}°`, cx, screenH * 0.94);
    ctx.restore();
    return;
  }

  // --- DEFAULT FIRST-PERSON (FPV) COCKPIT / BRIDGE / GUNNER / PERISCOPE ---
  if (activeCam.mode !== 'FPV' || !e) {
    ctx.restore();
    return;
  }

  if (kind === 'plane') {
    const isStealth = Boolean(e.stealthActive);
    const hudCol = isStealth ? 'rgba(34, 211, 238, 0.85)' : 'rgba(74, 222, 128, 0.82)';
    ctx.fillStyle = '#0c121a';
    ctx.beginPath();
    ctx.moveTo(0, screenH); ctx.lineTo(0, screenH * 0.86);
    ctx.lineTo(screenW * 0.24, screenH * 0.81); ctx.lineTo(screenW * 0.38, screenH * 0.85);
    ctx.lineTo(screenW * 0.62, screenH * 0.85); ctx.lineTo(screenW * 0.76, screenH * 0.81);
    ctx.lineTo(screenW, screenH * 0.86); ctx.lineTo(screenW, screenH);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#182230';
    ctx.lineWidth = Math.max(10, Math.round(screenW * 0.012));
    ctx.beginPath();
    ctx.moveTo(screenW * 0.04, screenH * 0.86);
    ctx.lineTo(screenW * 0.14, screenH * 0.12);
    ctx.lineTo(screenW * 0.86, screenH * 0.12);
    ctx.lineTo(screenW * 0.96, screenH * 0.86);
    ctx.stroke();

    const hudW = Math.min(280, screenW * 0.26);
    const hudH = Math.min(220, screenH * 0.34);
    ctx.strokeStyle = isStealth ? 'rgba(34, 211, 238, 0.28)' : 'rgba(74, 222, 128, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - hudW * 0.5, cy - hudH * 0.55, hudW, hudH);

    const pitchDeg = -Math.asin(clamp(activeCam.fy, -1, 1)) * (180 / Math.PI);
    const pxPerDeg = 4.2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - hudW * 0.48, cy - hudH * 0.52, hudW * 0.96, hudH * 0.94);
    if (typeof ctx.clip === 'function') ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-(activeCam.roll || 0));
    ctx.strokeStyle = hudCol;
    ctx.fillStyle = hudCol;
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    for (let deg = -60; deg <= 60; deg += 15) {
      const ly = (deg - pitchDeg) * pxPerDeg;
      if (Math.abs(ly) > hudH * 0.65) continue;
      const halfBar = deg === 0 ? 64 : 34;
      ctx.lineWidth = deg === 0 ? 2 : 1.4;
      if (deg > 0) ctx.setLineDash([4, 3]);
      else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(-halfBar, ly); ctx.lineTo(-14, ly);
      ctx.moveTo(14, ly); ctx.lineTo(halfBar, ly);
      ctx.stroke();
      if (deg !== 0) ctx.fillText(`${Math.abs(deg)}`, -halfBar - 4, ly + 3);
    }
    ctx.setLineDash([]);
    ctx.restore();

    ctx.strokeStyle = hudCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.moveTo(cx - 18, cy); ctx.lineTo(cx - 8, cy);
    ctx.moveTo(cx + 8, cy); ctx.lineTo(cx + 18, cy);
    ctx.moveTo(cx, cy - 15); ctx.lineTo(cx, cy - 8);
    ctx.stroke();

    const hdgText = activeCam.isTrue3D ? `${String(hdgDeg).padStart(3, '0')}°` : (Math.cos(e.angle || 0) >= 0 ? '090 E' : '270 W');
    ctx.fillStyle = hudCol;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`◄  HDG ${hdgText}  •  PITCH ${Math.round(-pitchDeg)}°  ►`, cx, cy - hudH * 0.58);
  } else if (kind === 'heli') {
    const sweep = Math.sin((e.rotorPhase || timeSec * 30) * 1.1);
    ctx.fillStyle = 'rgba(15, 23, 36, 0.34)';
    ctx.fillRect(0, screenH * 0.03 + sweep * 8, screenW, 14);
    ctx.fillStyle = '#0b1117';
    ctx.fillRect(0, screenH * 0.85, screenW, screenH * 0.15);
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - 24, cy); ctx.lineTo(cx - 6, cy);
    ctx.moveTo(cx + 6, cy); ctx.lineTo(cx + 24, cy);
    ctx.moveTo(cx, cy - 24); ctx.lineTo(cx, cy - 6);
    ctx.moveTo(cx, cy + 6); ctx.lineTo(cx, cy + 24);
    ctx.stroke();
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(74, 222, 128, 0.85)';
    ctx.textAlign = 'center';
    ctx.fillText(`IHADSS • ${e.def ? e.def.name : 'GUNSHIP'} • HDG ${String(hdgDeg).padStart(3, '0')}°`, cx, screenH * 0.89);
  } else if (kind === 'tank') {
    if (e.def && e.def.isHimars) {
      ctx.fillStyle = '#141920';
      ctx.fillRect(0, screenH * 0.85, screenW, screenH * 0.15);
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 14;
      ctx.strokeRect(screenW * 0.04, screenH * 0.07, screenW * 0.92, screenH * 0.79);
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#fde047';
      ctx.textAlign = 'center';
      ctx.fillText(`M142 HIMARS CAB • SUBORBITAL [B]: ${e.suborbitalAmmo ?? 0} • TV-GUIDED [E]: ${e.tvAmmo ?? 0}`, cx, screenH * 0.90);
    } else {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.lineWidth = Math.max(26, screenW * 0.04);
      ctx.strokeRect(0, 0, screenW, screenH);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.82)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 110, cy); ctx.lineTo(cx - 14, cy);
      ctx.moveTo(cx + 14, cy); ctx.lineTo(cx + 110, cy);
      ctx.moveTo(cx, cy - 75); ctx.lineTo(cx, cy - 14);
      ctx.moveTo(cx, cy + 14); ctx.lineTo(cx, cy + 95);
      ctx.stroke();
      const elevDeg = Math.round(((e.turretElev || 0) * 180) / Math.PI);
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#fde047';
      ctx.textAlign = 'center';
      ctx.fillText(`GUNNER OPTIC • ELEV ${elevDeg >= 0 ? '+' : ''}${elevDeg}° • HDG ${String(hdgDeg).padStart(3, '0')}°`, cx, screenH * 0.90);
    }
  } else if (kind === 'ship') {
    ctx.strokeStyle = '#18222e';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(0, screenH * 0.11); ctx.lineTo(screenW, screenH * 0.11);
    ctx.moveTo(screenW * 0.24, screenH * 0.11); ctx.lineTo(screenW * 0.20, screenH * 0.90);
    ctx.moveTo(screenW * 0.76, screenH * 0.11); ctx.lineTo(screenW * 0.80, screenH * 0.90);
    ctx.stroke();
    ctx.fillStyle = '#0e1621';
    ctx.fillRect(0, screenH * 0.89, screenW, screenH * 0.11);
    const elevDeg = Math.round(((e.turretElev || 0.3) * 180) / Math.PI);
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'center';
    ctx.fillText(`BRIDGE • ${e.def ? e.def.name : 'WARSHIP'} • TURRET +${elevDeg}° • HDG ${String(hdgDeg).padStart(3, '0')}°`, cx, screenH * 0.94);
  } else if (kind === 'sub') {
    const rad = Math.min(screenW, screenH) * 0.42;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.moveTo(cx - rad, cy); ctx.lineTo(cx - 18, cy);
    ctx.moveTo(cx + 18, cy); ctx.lineTo(cx + rad, cy);
    ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy - 18);
    ctx.moveTo(cx, cy + 18); ctx.lineTo(cx, cy + rad);
    ctx.stroke();
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#22d3ee';
    ctx.textAlign = 'center';
    ctx.fillText(`PERISCOPE • DEPTH ${Math.round(e.depth || 0)}m • HDG ${String(hdgDeg).padStart(3, '0')}°`, cx, cy + rad + 20);
  }
  ctx.restore();
}

// =========================================================================
// 7. 3D PROJECTILES, 3D AIMING RETICLES, LEAD PIPPERS & SURFACE RINGS
// =========================================================================
function draw3DSurfaceRing(ctx, wx, y2d, wz, rad, strokeCol, lineWidth = 2) {
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const pt = project3DPoint(wx + Math.cos(a) * rad, y2d - 2, wz + Math.sin(a) * rad);
    if (!pt.visible) continue;
    if (!started) { ctx.moveTo(pt.sx, pt.sy); started = true; }
    else ctx.lineTo(pt.sx, pt.sy);
  }
  if (started) ctx.stroke();
}

function draw3DProjectilesAndParticles(ctx, cfg, timeSec) {
  const selfEnt = activeCam.hideSelf ? activeCam.focusEntity : null;
  const getZ = (o) => (activeCam.isTrue3D ? (o.z || 0) : 0);

  for (const b of state.bullets) {
    const bz = getZ(b);
    const p1 = project3DPoint(b.x, b.y, bz);
    const p2 = project3DPoint(b.x - (b.vx || 0) * 0.025, b.y - (b.vy || 0) * 0.025, bz - (b.vz || 0) * 0.025);
    if (!p1.visible || !p2.visible) continue;
    ctx.strokeStyle = b.isHyper ? '#38bdf8' : (b.team === 'blue' ? '#fde047' : '#fb7185');
    ctx.lineWidth = Math.max(1.5, (b.isHyper ? 5 : 3) * p1.scale);
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy); ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
  }

  for (const sh of state.shells) {
    const sz = getZ(sh);
    const p1 = project3DPoint(sh.x, sh.y, sz);
    const p2 = project3DPoint(sh.x - (sh.vx || 0) * 0.04, sh.y - (sh.vy || 0) * 0.04, sz - (sh.vz || 0) * 0.04);
    if (!p1.visible || !p2.visible) continue;
    ctx.strokeStyle = sh.isHyper ? '#38bdf8' : (sh.isArtillery ? '#ef4444' : '#fb923c');
    ctx.lineWidth = Math.max(2, (sh.isArtillery ? 6 : 4.5) * p1.scale);
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy); ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
  }

  for (const t of state.torpedoes) {
    if (!t.alive) continue;
    const tz = getZ(t);
    const p1 = project3DPoint(t.x, t.y, tz);
    const p2 = project3DPoint(t.x - (t.vx || 1) * 0.08, t.y, tz - (t.vz || 0) * 0.08);
    if (!p1.visible || !p2.visible) continue;
    ctx.strokeStyle = t.isHyper ? '#38bdf8' : '#e2e8f0';
    ctx.lineWidth = Math.max(2, 4 * p1.scale);
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy); ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
  }

  for (const bm of state.bombs) {
    const p = project3DPoint(bm.x, bm.y, getZ(bm));
    if (!p.visible) continue;
    const r = Math.max(2.5, 5.5 * p.scale);
    ctx.fillStyle = bm.isLaserGuided ? '#4ade80' : '#facc15';
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const m of state.missiles) {
    if (m === selfEnt) continue;
    const mz = getZ(m);
    const isSub = m.type === 'SUBORBITAL_MSL';
    const [mfx, mfyUp, mfz] = activeCam.isTrue3D && m.yaw3d !== undefined
      ? dirFromYawPitch(m.yaw3d, m.pitch3d || 0)
      : [Math.cos(m.angle || 0), -Math.sin(m.angle || 0), 0];
    const len = isSub ? 28 : 16;
    const pHead = project3DPoint(m.x + mfx * len * 0.5, m.y - mfyUp * len * 0.5, mz + mfz * len * 0.5);
    const pTail = project3DPoint(m.x - mfx * len * 0.5, m.y + mfyUp * len * 0.5, mz - mfz * len * 0.5);
    if (!pHead.visible || !pTail.visible) continue;
    ctx.strokeStyle = isSub ? '#fb923c' : '#f8fafc';
    ctx.lineWidth = Math.max(2, (isSub ? 5.5 : 3.5) * pHead.scale);
    ctx.beginPath();
    ctx.moveTo(pTail.sx, pTail.sy); ctx.lineTo(pHead.sx, pHead.sy);
    ctx.stroke();
  }

  for (const pt of state.particles) {
    const p = project3DPoint(pt.x, pt.y, getZ(pt));
    if (!p.visible || p.depth > 5400) continue;
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    const rad = Math.max(2, pt.size * p.scale * (0.85 + (1 - a) * 0.9));
    ctx.save();
    ctx.globalAlpha = a * 0.85;
    if (cfg.tier >= 2) {
      ctx.fillStyle = makeRadialGrad(ctx, p.sx, p.sy, 0.5, p.sx, p.sy, rad, [[0, pt.color], [0.55, pt.color], [1, 'rgba(15, 23, 42, 0)']], pt.color);
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, rad, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = pt.color;
      ctx.fillRect(p.sx - rad * 0.5, p.sy - rad * 0.5, rad, rad);
    }
    ctx.restore();
  }
  void timeSec;
}

function draw3DHealthBarsAndReticles(ctx, screenW, screenH) {
  if (state.gameState !== 'PLAYING') return;
  const selfEnt = activeCam.hideSelf ? activeCam.focusEntity : null;
  const getZ = (o) => (activeCam.isTrue3D ? (o.z || 0) : 0);

  const drawTag = (ent, yOff, nameCol) => {
    if (ent === selfEnt) return;
    const p = project3DPoint(ent.x, ent.y - yOff, getZ(ent));
    if (!p.visible || p.depth > 4200) return;
    if (!ent.isPlayer && ent.callsign) {
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = nameCol;
      ctx.fillText(ent.callsign, Math.round(p.sx), Math.round(p.sy - 8));
    }
    if (ent.hpMax > 0 && ent.entityType !== 'plane') {
      const bw = 44, frac = clamp(ent.hp / ent.hpMax, 0, 1);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.fillRect(Math.round(p.sx - bw / 2 - 1), Math.round(p.sy - 4), bw + 2, 6);
      ctx.fillStyle = ent.team === 'blue' ? '#38bdf8' : (frac > 0.45 ? '#fb7185' : '#facc15');
      ctx.fillRect(Math.round(p.sx - bw / 2), Math.round(p.sy - 3), Math.round(bw * frac), 4);
    }
  };
  for (const p of state.planes) if (p.alive && !p.abandoned) drawTag(p, 26, p.team === 'blue' ? '#7dd3fc' : '#fda4af');
  for (const s of state.ships) if (s.alive) drawTag(s, (s.hullH || 30) + 18, s.team === 'blue' ? '#7dd3fc' : '#fda4af');
  for (const t of state.tanks) if (t.alive) drawTag(t, (t.hullH || 26) + 16, t.team === 'blue' ? '#7dd3fc' : '#fda4af');
  for (const h of state.helicopters) if (h.alive) drawTag(h, 28, h.team === 'blue' ? '#7dd3fc' : '#fda4af');
  for (const gt of state.groundTargets) if (gt.alive) drawTag(gt, (gt.height || 30) + 14, gt.isPrimaryObjective ? '#fef08a' : '#fda4af');

  // True 3D Ballistic Arc + 3D Predictive Lead Pipper on Locked Target!
  const me = activeCam.focusEntity;
  if (me && me.alive) {
    if (activeCam.isTrue3D && (activeCam.focusKind === 'tank' || activeCam.focusKind === 'ship' || activeCam.viewId === 'TANK_CANNON' || activeCam.viewId === 'DECK')) {
      const spd = (me.def && me.def.shellSpeed) || 820;
      const [fx, fyUp, fz] = dirFromYawPitch(state.true3D.aimYaw, clamp(state.true3D.aimPitch, -0.52, 1.24));
      ctx.fillStyle = 'rgba(253, 224, 71, 0.8)';
      let lastX = me.x, lastY = me.y - 24, lastZ = getZ(me);
      for (let tm = 0.2; tm <= 4.6; tm += 0.22) {
        const px = me.x + fx * spd * tm;
        const py = (me.y - 24) - fyUp * spd * tm + 0.5 * 225 * tm * tm;
        const pz = getZ(me) + fz * spd * tm;
        const sy = get3DSurfaceY2D(px, pz);
        lastX = px; lastY = Math.min(py, sy); lastZ = pz;
        if (py >= sy) { lastY = sy; break; }
        const pt = project3DPoint(px, py, pz);
        if (pt.visible) ctx.fillRect(Math.round(pt.sx - 2), Math.round(pt.sy - 2), 4, 4);
      }
      draw3DSurfaceRing(ctx, lastX, lastY, lastZ, 22, '#fde047', 2);
    }

    if (me.radarTarget && me.radarTarget.alive) {
      const rt = me.radarTarget;
      const rtz = getZ(rt);
      const pRt = project3DPoint(rt.x, rt.y, rtz);
      if (pRt.visible) {
        const distKm = ((Math.hypot(rt.x - me.x, rt.y - me.y, rtz - getZ(me)) * PX_TO_M) / 1000).toFixed(1);
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(pRt.sx - 22), Math.round(pRt.sy - 22), 44, 44);
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#6ee7b7';
        ctx.textAlign = 'center';
        ctx.fillText(`STT ${distKm}km`, Math.round(pRt.sx), Math.round(pRt.sy + 34));

        // 3D Predictive Lead Pipper!
        const tLead = Math.hypot(rt.x - me.x, rt.y - me.y, rtz - getZ(me)) / 1050;
        const pLead = project3DPoint(rt.x + (rt.vx || 0) * tLead, rt.y + (rt.vy || 0) * tLead, rtz + (rt.vz || 0) * tLead);
        if (pLead.visible) {
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(pLead.sx, pLead.sy, 9, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }
  void screenW; void screenH; void SHELL_GRAVITY; void TANK_SHELL_GRAVITY;
  void computeBallisticSplashX; void computeBombImpactX; void findLaserDesignatedGroundTarget;
  void computeGroundBombImpact; void solvePredictiveBallisticAim; void getRadarMode; void getRadarConeHalfRad;
}

// =========================================================================
// 8. MAIN UNIFIED 3D & 2D ULTRA WORLD RENDERER
// =========================================================================
export function render3DWorld(dt) {
  const ctx = state.skyCtx;
  if (!ctx) return;
  const { screenW, screenH } = state;
  const cfg = getGraphicsConfig();
  const timeSec = state.match.timeSec || 0;
  const theme = getTheaterTheme();
  const skyPal = getSkyPalette3D(theme, cfg.tier || 2);

  updateAndBuildCamera3D(dt, screenW, screenH);
  render3DSkyAndAtmosphere(ctx, screenW, screenH, theme, skyPal, cfg, timeSec, dt);

  const isSea = state.theater === 'SEA';
  const isGround = state.theater === 'GROUND';
  const isHeli = state.theater === 'HELI';
  const isCombined = state.theater === 'COMBINED';
  const noSeaCombined = isCombined && isCombinedNoSeaMode();
  const maxWorldW = (isGround && (state.selectedMode === 'ground_artillery' || state.artilleryEnabled)) ? GROUND_WORLD_W : WORLD_W;
  const pSubSubmerged = Boolean(
    state.playerShip && state.playerShip.alive && state.playerShip.isSubmarine &&
    state.playerShip.isSubmerged && !state.activeGuidedMissile && activeCam.viewId !== 'PERISCOPE'
  );

  if (isSea) {
    render3DOceanMesh(ctx, SEA_SURFACE_Y, SEA_FLOOR_Y, 0, WORLD_W, skyPal, cfg, timeSec, pSubSubmerged);
  } else if (isCombined) {
    if (!noSeaCombined) render3DOceanMesh(ctx, SEA_SURFACE_Y, SEA_FLOOR_Y, COMBINED_COAST_X - 80, WORLD_W + 400, skyPal, cfg, timeSec, pSubSubmerged);
    render3DTerrainMesh(ctx, groundTerrainHeights, noSeaCombined ? WORLD_W : COMBINED_COAST_X, Infinity, 'combined', skyPal, cfg, Infinity, [GROUND_BLUE_BASE]);
  } else if (isGround) {
    render3DTerrainMesh(ctx, groundTerrainHeights, maxWorldW, Infinity, 'ground', skyPal, cfg, GROUND_RED_BASE.x1, [GROUND_BLUE_BASE, GROUND_RED_BASE]);
  } else if (isHeli) {
    render3DTerrainMesh(ctx, groundTerrainHeights, WORLD_W, Infinity, 'heli', skyPal, cfg, Infinity, [GROUND_BLUE_BASE]);
  } else {
    render3DOceanMesh(ctx, WATER_Y, null, 0, WORLD_W, skyPal, cfg, timeSec, false);
    render3DTerrainMesh(ctx, terrainHeights, WORLD_W, WATER_Y, 'air', skyPal, cfg, Infinity, [BASES.blue, BASES.red]);
  }

  const sceneQueue = [];
  const selfEnt = activeCam.hideSelf ? activeCam.focusEntity : null;

  if (isSea && (state.selectedMode === 'sea_bomber' || activeCam.viewId === 'DECK')) {
    add3DCarrier(sceneQueue, skyPal, cfg, timeSec);
  } else if (isGround || isHeli || isCombined) {
    add3DAirbase(sceneQueue, GROUND_BLUE_BASE, skyPal, cfg, timeSec);
  } else if (!isSea) {
    add3DAirbase(sceneQueue, BASES.blue, skyPal, cfg, timeSec);
    add3DAirbase(sceneQueue, BASES.red, skyPal, cfg, timeSec);
  }

  for (const gt of state.groundTargets) if (gt.alive) add3DGroundTarget(sceneQueue, gt, skyPal, timeSec);

  for (const s of state.ships) {
    if (!s.alive) continue;
    if (s === selfEnt) {
      if (activeCam.viewId === 'FPV' || activeCam.viewId === 'DECK') add3DOwnShipBow(sceneQueue, s, skyPal, cfg);
      continue;
    }
    if (s.isSubmarine && s.isSubmerged && !s.isPlayer && state.playerShip && s.team !== state.playerShip.team) {
      if (Math.hypot(s.x - state.playerShip.x, s.y - state.playerShip.y) * PX_TO_M > DEEP_SEA_RADAR_MAX_M) continue;
    }
    add3DShip(sceneQueue, s, skyPal, cfg, timeSec);
  }
  for (const t of state.tanks) {
    if (!t.alive) continue;
    if (t === selfEnt) {
      if (activeCam.viewId === 'FPV' || activeCam.viewId === 'TANK_CANNON') add3DOwnTankBarrel(sceneQueue, t, skyPal);
      continue;
    }
    add3DTank(sceneQueue, t, skyPal, cfg, timeSec);
  }
  for (const h of state.helicopters) if (h.alive && h !== selfEnt) add3DHeli(sceneQueue, h, skyPal, cfg);
  for (const d of state.drones) if (d.alive && d !== selfEnt) add3DDrone(sceneQueue, d, skyPal, timeSec);
  for (const p of state.planes) if (p.alive && p !== selfEnt) add3DPlane(sceneQueue, p, skyPal, cfg, timeSec);

  flushPolyQueue(ctx, sceneQueue);
  draw3DProjectilesAndParticles(ctx, cfg, timeSec);
  draw3DHealthBarsAndReticles(ctx, screenW, screenH);
  drawViewHUDAndCockpit(ctx, screenW, screenH, timeSec);
  renderScreenPostFX(ctx, screenW, screenH, timeSec, theme);
  drawGuidedMissileOverlay(ctx, screenW, screenH);
  void getSurfaceY; void getGroundTerrainY; void wrapAngle;
}
