// True First-Person & Multi-Camera 3D Perspective World & Vehicle Renderer for Bit Thunder.
// Default 3D Camera: First-Person Cockpit / Gunner Optic / Warship Bridge / Submarine Periscope / Missile Nose-Cam!
// Press [O] anytime to toggle 2D <-> 3D, and [J] in 3D to cycle: 1ST PERSON (FPV) -> TAIL CHASE -> 3/4 TACTICAL.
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

// Directional sunlight vector (+X east/right, +Y up, +Z into screen)
const SUN_DIR = (() => {
  const lx = -0.38;
  const ly = 0.78;
  const lz = -0.49;
  const len = Math.hypot(lx, ly, lz);
  return [lx / len, ly / len, lz / len];
})();

const NEAR_CLIP = 16;
const COLOR_CACHE = new Map();

// Active frame camera basis cached for projection helpers & testing
let activeCam = {
  mode: 'FPV',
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
  focusEntity: null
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
// 1. FIRST-PERSON, CHASE & 3/4 TACTICAL 3D CAMERA ENGINE
// =========================================================================
function find3DFocusTarget() {
  if (state.gameState === 'PLAYING') {
    if (state.activeGuidedMissile && state.activeGuidedMissile.life > 0) {
      const m = state.activeGuidedMissile;
      return {
        x: m.x,
        y: m.y,
        dir: Math.cos(m.angle || 0) >= 0 ? 1 : -1,
        kind: m.type === 'SUBORBITAL_MSL' ? 'suborbital' : 'missile',
        entity: m
      };
    }
    if (state.activeDrone && state.activeDrone.alive) {
      return { x: state.activeDrone.x, y: state.activeDrone.y, dir: state.activeDrone.facing || 1, kind: 'drone', entity: state.activeDrone };
    }
    if (state.playerPilot && state.playerPilot.alive) {
      return { x: state.playerPilot.x, y: state.playerPilot.y, dir: 1, kind: 'pilot', entity: state.playerPilot };
    }
    if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
      const p = state.playerPlane;
      return { x: p.x, y: p.y, dir: Math.cos(p.angle || 0) >= 0 ? 1 : -1, kind: 'plane', entity: p };
    }
    if (state.playerHeli && state.playerHeli.alive) {
      return { x: state.playerHeli.x, y: state.playerHeli.y, dir: state.playerHeli.facing || 1, kind: 'heli', entity: state.playerHeli };
    }
    if (state.playerTank && state.playerTank.alive) {
      return { x: state.playerTank.x, y: state.playerTank.y, dir: state.playerTank.facing || 1, kind: 'tank', entity: state.playerTank };
    }
    if (state.playerShip && state.playerShip.alive) {
      return { x: state.playerShip.x, y: state.playerShip.y, dir: state.playerShip.facing || 1, kind: state.playerShip.isSubmarine ? 'sub' : 'ship', entity: state.playerShip };
    }
  }

  // MENU live battle or spectating: ride inside a live combatant!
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
    return { x: fallbackEntity.x, y: fallbackEntity.y, dir, kind, entity: fallbackEntity };
  }
  return { x: state.cam.x, y: state.cam.y, dir: 1, kind: 'cam', entity: null };
}

function buildFirstPersonBasis(focus, dt, screenW, screenH) {
  const e = focus.entity;
  const dir = focus.dir || 1;
  const shake = state.cam.shake || 0;
  const shakeX = shake > 0 ? (Math.random() - 0.5) * shake * 1.4 : 0;
  const shakeY = shake > 0 ? (Math.random() - 0.5) * shake * 1.4 : 0;
  const shakeZ = shake > 0 ? (Math.random() - 0.5) * shake * 1.2 : 0;

  let cx = focus.x;
  let cy = -focus.y + 12;
  let cz = 0;
  let fx = dir;
  let fy = 0;
  let fz = 0;
  let ux = 0;
  let uy = 1;
  let uz = 0;
  let rx = 0;
  let ry = 0;
  let rz = -dir;
  let targetRoll = 0;

  if (focus.kind === 'plane' && e) {
    // True Pilot Seat inside the Aircraft Cockpit — Zero Gimbal Lock at ANY pitch/loop (0..360 deg)!
    const a = e.angle || 0;
    const upright = e.upright || (Math.cos(a) >= 0 ? 1 : -1);
    fx = Math.cos(a);
    fy = -Math.sin(a);
    fz = 0;
    // Perpendicular Up in the flight plane (always exact 90 deg above nose!)
    ux = Math.sin(a) * upright;
    uy = Math.cos(a) * upright;
    uz = 0;
    // Left-handed Right = cross(U, F) = (0, 0, -upright)
    rx = 0;
    ry = 0;
    rz = -upright;
    // Cockpit seat slightly forward & above fuselage centerline
    cx = e.x + fx * 12 + ux * 7;
    cy = -e.y + fy * 12 + uy * 7;
    cz = 0;
    // Subtle authentic cockpit bank when pulling climbs/dives
    targetRoll = e.onGround ? 0 : clamp(-Math.sin(a) * upright * 0.14 + ((e.vy || 0) / 900) * 0.08, -0.24, 0.24);
  } else if ((focus.kind === 'suborbital' || focus.kind === 'missile') && e) {
    // True Missile Nose Seeker Camera!
    const a = e.angle || 0;
    const upright = Math.cos(a) >= 0 ? 1 : -1;
    fx = Math.cos(a);
    fy = -Math.sin(a);
    fz = 0;
    ux = Math.sin(a) * upright;
    uy = Math.cos(a) * upright;
    uz = 0;
    rx = 0;
    ry = 0;
    rz = -upright;
    cx = e.x + fx * 16;
    cy = -e.y + fy * 16;
    cz = 0;
  } else if (focus.kind === 'tank' && e) {
    const facing = e.facing || 1;
    const isHimars = Boolean(e.def && e.def.isHimars);
    if (isHimars) {
      // M142 HIMARS Armored Cab Windshield View!
      const pitch = -(e.slope || 0) * facing + 0.05;
      fx = Math.cos(pitch) * facing;
      fy = Math.sin(pitch);
      fz = 0;
      cx = e.x + facing * 19;
      cy = -(e.y - 24);
      cz = 0;
    } else {
      // Tank / AA / Artillery Turret Gunner Optic looking straight down the cannon!
      const aim = e.aimAngle !== undefined ? e.aimAngle : (facing === 1 ? -0.1 : Math.PI + 0.1);
      fx = Math.cos(aim);
      fy = -Math.sin(aim);
      fz = 0;
      cx = e.x + facing * 8;
      cy = -(e.y - 29);
      cz = 0;
    }
    rx = 0;
    ry = 0;
    rz = -facing;
    // U = cross(F, R)
    ux = fy * rz - fz * ry;
    uy = fz * rx - fx * rz;
    uz = fx * ry - fy * rx;
    const ulen = Math.hypot(ux, uy, uz) || 1;
    ux /= ulen; uy /= ulen; uz /= ulen;
  } else if (focus.kind === 'ship' && e) {
    // Warship Captain's Bridge looking forward over the ship's own 3D bow & main cannon turret!
    const facing = e.facing || 1;
    const lookPitch = clamp((e.turretElev || 0.25) * 0.16 - 0.06, -0.08, 0.22);
    fx = Math.cos(lookPitch) * facing;
    fy = Math.sin(lookPitch);
    fz = 0;
    cx = e.x + facing * 6;
    cy = -(e.y - 46);
    cz = 0;
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ulen = Math.hypot(ux, uy, uz) || 1;
    ux /= ulen; uy /= ulen; uz /= ulen;
  } else if (focus.kind === 'sub' && e) {
    // Submarine Conning Tower (surfaced) or Submerged Periscope/Sonar Optic!
    const facing = e.facing || 1;
    const lookPitch = e.isSubmerged ? -0.02 : -0.04;
    fx = Math.cos(lookPitch) * facing;
    fy = Math.sin(lookPitch);
    fz = 0;
    cx = e.x + facing * (e.isSubmerged ? 28 : 10);
    cy = -(e.y - (e.isSubmerged ? 14 : 30));
    cz = 0;
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ulen = Math.hypot(ux, uy, uz) || 1;
    ux /= ulen; uy /= ulen; uz /= ulen;
  } else if (focus.kind === 'heli' && e) {
    // Attack Helicopter Cockpit looking forward & slightly nose-down across the valley!
    const facing = e.facing || 1;
    const pitch = clamp(-(e.tilt || 0) * facing - 0.09, -0.34, 0.24);
    fx = Math.cos(pitch) * facing;
    fy = Math.sin(pitch);
    fz = 0;
    cx = e.x + facing * 16;
    cy = -(e.y - 4);
    cz = 0;
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ulen = Math.hypot(ux, uy, uz) || 1;
    ux /= ulen; uy /= ulen; uz /= ulen;
    targetRoll = clamp((e.vx || 0) / 1400 * facing, -0.14, 0.14);
  } else if (focus.kind === 'drone' && e) {
    // Drone FLIR / FPV Camera
    const facing = e.facing || 1;
    const pitch = e.type === 'tank_kamikaze' ? -(e.angle || 0) * facing : -0.22;
    fx = Math.cos(pitch) * facing;
    fy = Math.sin(pitch);
    fz = 0;
    cx = e.x + facing * 14;
    cy = -(e.y + 4);
    cz = 0;
    rx = 0; ry = 0; rz = -facing;
    ux = fy * rz; uy = -fx * rz; uz = 0;
    const ulen = Math.hypot(ux, uy, uz) || 1;
    ux /= ulen; uy /= ulen; uz /= ulen;
  } else if (focus.kind === 'pilot' && e) {
    // Parachuting Pilot First-Person View!
    fx = 0.96; fy = -0.28; fz = 0;
    cx = e.x; cy = -(e.y - 10); cz = 0;
    rx = 0; ry = 0; rz = -1;
    ux = -fy; uy = fx; uz = 0;
  }

  // Smooth cockpit roll damping
  const prevRoll = state.cam3D.roll || 0;
  const roll = dt > 0 ? prevRoll + (targetRoll - prevRoll) * Math.min(1, dt * 8) : targetRoll;
  state.cam3D.roll = roll;
  if (Math.abs(roll) > 0.001) {
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const nrX = rx * cr + ux * sr;
    const nrY = ry * cr + uy * sr;
    const nrZ = rz * cr + uz * sr;
    const nuX = ux * cr - rx * sr;
    const nuY = uy * cr - ry * sr;
    const nuZ = uz * cr - rz * sr;
    rx = nrX; ry = nrY; rz = nrZ;
    ux = nuX; uy = nuY; uz = nuZ;
  }

  // Keep state.cam3D synced for seamless switching to CHASE / TACTICAL
  state.cam3D.x = cx;
  state.cam3D.y = cy;
  state.cam3D.z = cz;
  state.cam3D.tx = cx + fx * 400;
  state.cam3D.ty = cy + fy * 400;
  state.cam3D.tz = cz + fz * 400;
  state.cam3D.init = true;

  activeCam = {
    mode: 'FPV',
    cx: cx + shakeX,
    cy: cy + shakeY,
    cz: cz + shakeZ,
    rx, ry, rz,
    ux, uy, uz,
    fx, fy, fz,
    focal: Math.max(440, screenH * 0.84),
    halfW: screenW * 0.5,
    halfH: screenH * 0.5,
    roll,
    focusKind: focus.kind,
    focusEntity: e
  };
  return activeCam;
}

function updateAndBuildCamera3D(dt, screenW, screenH) {
  const focus = find3DFocusTarget();
  const camMode = state.cam3DMode || 'FPV';

  // Default 3D Mode is TRUE FIRST-PERSON (inside Cockpit / Bridge / Gunner / Periscope / Nose-Cam)!
  if (camMode === 'FPV') {
    return buildFirstPersonBasis(focus, dt, screenW, screenH);
  }

  const isChase = camMode === 'CHASE';
  const dir = focus.dir || 1;
  const fY3D = -focus.y;

  let goalX, goalY, goalZ, goalTX, goalTY, goalTZ;
  if (focus.kind === 'suborbital' && focus.entity && focus.entity.suborbitalPhase === 'TERMINAL') {
    goalX = focus.x - dir * 160;
    goalY = fY3D + 145;
    goalZ = -320;
    goalTX = focus.x + Math.cos(focus.entity.angle) * 260;
    goalTY = fY3D - 190;
    goalTZ = 0;
  } else if (isChase) {
    // True Behind-Tail 3D Chase Camera (looks forward downrange behind the vehicle!)
    const backDist = focus.kind === 'ship' ? 280 : (focus.kind === 'tank' ? 165 : 190);
    const heightOff = focus.kind === 'ship' ? 92 : (focus.kind === 'tank' ? 62 : 52);
    goalX = focus.x - dir * backDist;
    goalY = fY3D + heightOff;
    goalZ = -36; // slight shoulder offset so targets straight ahead stay visible!
    goalTX = focus.x + dir * 420;
    goalTY = fY3D + (focus.kind === 'ship' ? 8 : 6);
    goalTZ = 0;
  } else {
    // Elevated 3/4 Tactical 3D Camera
    const distZ = focus.kind === 'ship' ? -790 : (focus.kind === 'tank' ? -560 : (focus.kind === 'heli' ? -620 : -700));
    const sideX = -dir * (focus.kind === 'ship' ? 235 : 195);
    const elevY = focus.kind === 'ship' ? 195 : (focus.kind === 'tank' ? 135 : 138);
    goalX = focus.x + sideX;
    goalY = fY3D + elevY;
    goalZ = distZ;
    goalTX = focus.x + dir * (focus.kind === 'ship' ? 210 : 165);
    goalTY = fY3D + (focus.kind === 'ship' ? 25 : (focus.kind === 'tank' ? 28 : 8));
    goalTZ = 0;
  }

  const isSubUnderwater = focus.kind === 'sub' && focus.entity && focus.entity.isSubmerged;
  if (!isSubUnderwater) {
    let surfY2D = Infinity;
    if (state.theater === 'SEA') surfY2D = SEA_SURFACE_Y;
    else if (state.theater === 'GROUND' || state.theater === 'HELI') surfY2D = getGroundTerrainY(clamp(goalX, 0, GROUND_WORLD_W));
    else if (state.theater === 'COMBINED') surfY2D = (!isCombinedNoSeaMode() && goalX >= COMBINED_COAST_X) ? SEA_SURFACE_Y : getGroundTerrainY(clamp(goalX, 0, WORLD_W));
    else surfY2D = Math.min(WATER_Y, getSurfaceY(clamp(goalX, 0, WORLD_W)));
    const minCamY3D = -surfY2D + 38;
    if (goalY < minCamY3D) goalY = minCamY3D;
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
  const cz = c.z;

  let fx = c.tx - cx;
  let fy = c.ty - cy;
  let fz = c.tz - cz;
  const flen = Math.hypot(fx, fy, fz) || 1;
  fx /= flen; fy /= flen; fz /= flen;

  let rx = fz;
  let ry = 0;
  let rz = -fx;
  const rlen = Math.hypot(rx, ry, rz) || 1;
  rx /= rlen; ry /= rlen; rz /= rlen;

  const ux = fy * rz - fz * ry;
  const uy = fz * rx - fx * rz;
  const uz = fx * ry - fy * rx;

  activeCam = {
    mode: camMode,
    cx, cy, cz,
    rx, ry, rz,
    ux, uy, uz,
    fx, fy, fz,
    focal: Math.max(460, screenH * 0.90),
    halfW: screenW * 0.5,
    halfH: screenH * 0.5,
    roll: 0,
    focusKind: focus.kind,
    focusEntity: focus.entity
  };
  return activeCam;
}

export function reset3DCamera() {
  state.cam3D.init = false;
  state.cam3D.roll = 0;
}

export function get3DCameraState() {
  return { ...activeCam };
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
// 2. 3D POLYGON MESH BUILDERS & TRANSFORM HELPERS
// =========================================================================
function makeTransform(wx, wy2d, wz, pitchRad = 0, rollRad = 0, flipX = false, scale = 1) {
  return {
    wx,
    wy: -wy2d,
    wz,
    cp: Math.cos(pitchRad),
    sp: Math.sin(pitchRad),
    cr: Math.cos(rollRad),
    sr: Math.sin(rollRad),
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
  return [tr.wx + x2, tr.wy + y2, tr.wz + z1];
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
  if (avgDepth > 6400) return;

  const a = pts3D[0];
  const b = pts3D[1];
  const c = pts3D[2];
  const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
  const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const nlen = Math.hypot(nx, ny, nz) || 1;
  nx /= nlen; ny /= nlen; nz /= nlen;

  const vcx = activeCam.cx - a[0];
  const vcy = activeCam.cy - a[1];
  const vcz = activeCam.cz - a[2];
  const camDot = nx * vcx + ny * vcy + nz * vcz;
  if (opts.cullBack && camDot < 0) return;
  if (camDot < 0) { nx = -nx; ny = -ny; nz = -nz; }

  const ndotl = nx * SUN_DIR[0] + ny * SUN_DIR[1] + nz * SUN_DIR[2];
  const fogT = opts.noFog ? 0 : clamp((avgDepth - 1400) / 4600, 0, 0.76);
  const fill = opts.rawColor || shadeColor(hexColor, ndotl, fogT, opts.fogRgb || [170, 200, 220], Boolean(opts.unlit), opts.alpha !== undefined ? opts.alpha : 1);

  queue.push({
    pts: proj,
    fill,
    stroke: opts.stroke || null,
    lineWidth: opts.lineWidth || 1,
    depth: avgDepth + (opts.depthBias || 0)
  });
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
  const sideCol = color;
  const darkCol = opts.bottomColor || color;
  pushPoly(queue, [v[3], v[2], v[6], v[7]], topCol, opts);
  pushPoly(queue, [v[0], v[1], v[2], v[3]], sideCol, opts);
  pushPoly(queue, [v[4], v[7], v[6], v[5]], sideCol, opts);
  pushPoly(queue, [v[1], v[5], v[6], v[2]], sideCol, opts);
  pushPoly(queue, [v[0], v[3], v[7], v[4]], sideCol, opts);
  pushPoly(queue, [v[0], v[4], v[5], v[1]], darkCol, opts);
}

function addPyramid3D(queue, tr, basePtsLocal, apexLocal, color, opts = {}) {
  const base = basePtsLocal.map((p) => xformPt(tr, p[0], p[1], p[2]));
  const apex = xformPt(tr, apexLocal[0], apexLocal[1], apexLocal[2]);
  for (let i = 0; i < base.length; i++) {
    const next = base[(i + 1) % base.length];
    pushPoly(queue, [base[i], next, apex], color, opts);
  }
}

function addQuad3D(queue, tr, p0, p1, p2, p3, color, opts = {}) {
  pushPoly(
    queue,
    [xformPt(tr, p0[0], p0[1], p0[2]), xformPt(tr, p1[0], p1[1], p1[2]), xformPt(tr, p2[0], p2[1], p2[2]), xformPt(tr, p3[0], p3[1], p3[2])],
    color,
    opts
  );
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
// 3. 3D ROTATING SKY DOME, TRUE PITCH/ROLL HORIZON, 3D SUN & 360° CLOUDS
// =========================================================================
function isAxialForwardView() {
  return Math.abs(activeCam.fx) >= Math.abs(activeCam.fz);
}

function render3DSkyAndAtmosphere(ctx, screenW, screenH, theme, skyPal, cfg, timeSec, dt) {
  // True 3D Pitch + Roll Horizon Sky Dome (works seamlessly through vertical climbs, steep dives & rolls!)
  const pitchRad = Math.asin(clamp(activeCam.fy, -1, 1));
  const rollRad = Math.atan2(activeCam.ry, activeCam.uy || 0.0001);
  const horOffset = Math.tan(clamp(pitchRad, -1.25, 1.25)) * activeCam.focal;
  const diag = Math.hypot(screenW, screenH) + 80;

  ctx.save();
  ctx.translate(screenW * 0.5, screenH * 0.5);
  ctx.rotate(-rollRad);

  // Sky dome above tilted horizon
  const skyTopY = horOffset - diag;
  const skyGrad = ctx.createLinearGradient(0, skyTopY, 0, horOffset + 12);
  skyGrad.addColorStop(0, skyPal.top);
  skyGrad.addColorStop(0.62, skyPal.mid);
  skyGrad.addColorStop(1, skyPal.hor);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-diag, skyTopY, diag * 2, diag + 14);

  // Ground/ocean nadir backdrop below tilted horizon
  const lowGrad = ctx.createLinearGradient(0, horOffset - 4, 0, horOffset + diag);
  lowGrad.addColorStop(0, skyPal.hor);
  lowGrad.addColorStop(0.14, skyPal.nadir);
  lowGrad.addColorStop(1, '#060c14');
  ctx.fillStyle = lowGrad;
  ctx.fillRect(-diag, horOffset - 4, diag * 2, diag + 10);
  ctx.restore();

  // Projected 3D Sun positioned high in front of the combat sky so it shines in BOTH First-Person & Side 3D!
  const sunWorldX = isAxialForwardView()
    ? (activeCam.cx + (activeCam.fx >= 0 ? 1 : -1) * 3400)
    : SUN_POS.x;
  const sunWorldZ = isAxialForwardView() ? -950 : 2800;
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
    if (cfg.godRays) {
      ctx.strokeStyle = 'rgba(254, 249, 195, 0.12)';
      ctx.lineWidth = 16;
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + timeSec * 0.04;
        ctx.beginPath();
        ctx.moveTo(sun3D.sx + Math.cos(ang) * sunR * 1.2, sun3D.sy + Math.sin(ang) * sunR * 1.2);
        ctx.lineTo(sun3D.sx + Math.cos(ang) * sunR * 4.5, sun3D.sy + Math.sin(ang) * sunR * 4.5);
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath();
    ctx.arc(sun3D.sx, sun3D.sy, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sun3D.sx, sun3D.sy, sunR * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Distant 3D Horizon Mountain Silhouette Bands (adapts automatically to First-Person forward horizon OR side horizon!)
  const baseSurfY2D = theme === 'sea' ? SEA_SURFACE_Y : (theme === 'air' ? BASE_Y : GROUND_BASE_Y);
  const mountainBands = cfg.tier >= 3
    ? [
        { dist: 4200, hAmp: 580, col: theme === 'sea' ? 'rgba(92, 132, 168, 0.36)' : 'rgba(108, 136, 168, 0.44)', rim: 'rgba(248, 250, 252, 0.32)' },
        { dist: 3100, hAmp: 390, col: theme === 'sea' ? 'rgba(54, 88, 122, 0.50)' : 'rgba(66, 86, 110, 0.58)', rim: 'rgba(226, 232, 240, 0.24)' }
      ]
    : [{ dist: 3500, hAmp: 460, col: 'rgba(64, 96, 132, 0.48)', rim: null }];

  const axial = isAxialForwardView();
  const dirX = activeCam.fx >= 0 ? 1 : -1;
  for (const band of mountainBands) {
    const ridgePts = [];
    if (axial) {
      // Mountain ridge stretching across the horizon straight ahead of the cockpit (-Z .. +Z)!
      const wx = activeCam.cx + dirX * band.dist;
      for (let wz = -3800; wz <= 3800; wz += 220) {
        const mh = Math.abs(Math.sin(wz * 0.00062 + band.dist * 0.001 + dirX)) * band.hAmp + Math.abs(Math.sin(wz * 0.00155)) * band.hAmp * 0.35;
        const pTop = projectRaw3D(wx, -baseSurfY2D + mh, wz);
        const pBot = projectRaw3D(wx, -baseSurfY2D - 110, wz);
        if (pTop.visible && pBot.visible) ridgePts.push({ pTop, pBot });
      }
    } else {
      const camX = activeCam.cx;
      for (let dx = -3800; dx <= 3800; dx += 220) {
        const wx = Math.round((camX + dx) / 220) * 220;
        const mh = Math.abs(Math.sin(wx * 0.00058 + band.dist * 0.001)) * band.hAmp + Math.abs(Math.sin(wx * 0.00145)) * band.hAmp * 0.36;
        const pTop = projectRaw3D(wx, -baseSurfY2D + mh, band.dist * 0.8);
        const pBot = projectRaw3D(wx, -baseSurfY2D - 90, band.dist * 0.8);
        if (pTop.visible && pBot.visible) ridgePts.push({ pTop, pBot });
      }
    }
    if (ridgePts.length >= 2) {
      ctx.fillStyle = band.col;
      ctx.beginPath();
      ctx.moveTo(ridgePts[0].pBot.sx, ridgePts[0].pBot.sy);
      for (const r of ridgePts) ctx.lineTo(r.pTop.sx, r.pTop.sy);
      for (let i = ridgePts.length - 1; i >= 0; i--) ctx.lineTo(ridgePts[i].pBot.sx, ridgePts[i].pBot.sy);
      ctx.closePath();
      ctx.fill();
      if (band.rim) {
        ctx.strokeStyle = band.rim;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < ridgePts.length; i++) {
          if (i === 0) ctx.moveTo(ridgePts[i].pTop.sx, ridgePts[i].pTop.sy);
          else ctx.lineTo(ridgePts[i].pTop.sx, ridgePts[i].pTop.sy);
        }
        ctx.stroke();
      }
    }
  }

  // 3D Multi-Depth Volumetric Clouds symmetrically spanning BOTH left & right of your flight corridor!
  const cloudList = [];
  const camX = activeCam.cx;
  for (let i = 0; i < CLOUDS.length; i++) {
    const cl = CLOUDS[i];
    if (dt > 0) {
      cl.x += cl.speed * dt;
      if (cl.x - cl.w > WORLD_W) cl.x = -cl.w;
    }
    const cz = axial
      ? (((i * 541) % 3400) - 1700) // Symmetric left & right clouds rushing past both wingtips!
      : (((i * 397) % 2100) - 220);
    if (Math.abs(cl.x - camX) > 4600) continue;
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
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.fillRect(Math.round(p.sx - rw * 0.9), Math.round(p.sy + rh * 0.2), Math.round(rw * 1.8), Math.round(rh * 0.45));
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
// 4. SYMMETRIC 360° 3D TERRAIN MESH & 3D ANIMATED OCEAN SURFACE
// =========================================================================
function terrainHeight3D(heights, wx, wz, maxX, flatZones = []) {
  const ix = Math.round(clamp(wx, 0, Math.min(maxX, heights.length - 1)));
  let baseY2D = heights[ix];
  if (Math.abs(wz) > 10) {
    let flatMask = 1;
    for (const fz of flatZones) {
      if (wx >= fz.x1 - 120 && wx <= fz.x2 + 120) {
        flatMask = 0.06;
        break;
      }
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
  const axial = isAxialForwardView();
  const dirX = activeCam.fx >= 0 ? 1 : -1;
  const camX = activeCam.cx;
  const xStep = axial ? 160 : 140;

  let minX, endX;
  if (axial) {
    const ahead = 4400;
    const behind = 220;
    minX = Math.max(0, Math.floor((camX + (dirX > 0 ? -behind : -ahead)) / xStep) * xStep);
    endX = Math.min(maxX, Math.ceil((camX + (dirX > 0 ? ahead : behind)) / xStep) * xStep);
  } else {
    minX = Math.max(0, Math.floor((camX - 2400) / xStep) * xStep);
    endX = Math.min(maxX, Math.ceil((camX + 2400) / xStep) * xStep);
  }
  if (minX >= endX) return;

  // Symmetric Z landscape on BOTH left & right sides in First-Person!
  const zRows = axial
    ? [-2200, -1350, -720, -340, -130, 0, 130, 340, 720, 1350, 2200]
    : [2600, 1750, 1120, 640, 300, 90, -90, -280, -520];

  const grassCol = cfg.realistic
    ? (theme === 'ground' ? '#636d44' : '#4a6b38')
    : (theme === 'ground' ? '#65a30d' : (theme === 'heli' ? '#4d7c0f' : '#22c55e'));
  const rockCol = cfg.realistic ? '#6b6254' : '#78716c';
  const concreteCol = '#525b66';
  const shoreCol = cfg.realistic ? '#8a7e68' : '#94a3b8';

  const quads = [];
  for (let zi = 0; zi < zRows.length - 1; zi++) {
    const zA = zRows[zi];
    const zB = zRows[zi + 1];
    for (let wx = minX; wx < endX; wx += xStep) {
      const wx2 = Math.min(endX, wx + xStep);
      const y00 = terrainHeight3D(heights, wx, zA, maxX, flatZones);
      const y10 = terrainHeight3D(heights, wx2, zA, maxX, flatZones);
      const y11 = terrainHeight3D(heights, wx2, zB, maxX, flatZones);
      const y01 = terrainHeight3D(heights, wx, zB, maxX, flatZones);

      let col = grassCol;
      const midY2D = -(y00 + y11) * 0.5;
      if (wx >= redBaseX1 && Math.abs((zA + zB) * 0.5) < 320) col = concreteCol;
      else if (waterY2D !== Infinity && midY2D > waterY2D - 10) col = shoreCol;
      else if (((Math.floor(wx / xStep) + zi * 3) % 7) === 0 && Math.abs(zA) > 260) col = rockCol;

      pushPoly(
        quads,
        [[wx, y00, zA], [wx2, y10, zA], [wx2, y11, zB], [wx, y01, zB]],
        col,
        {
          fogRgb: skyPal.fog,
          stroke: cfg.tier === 1 ? 'rgba(15, 23, 42, 0.25)' : 'rgba(15, 23, 42, 0.08)',
          lineWidth: cfg.tier === 1 ? 1.1 : 0.6
        }
      );
    }
  }
  flushPolyQueue(ctx, quads);

  // Symmetric 3D Pine Trees along BOTH sides of the valley corridor!
  const treeQuads = [];
  const treeLanes = axial
    ? [-920, -480, -210, -105, 105, 210, 480, 920]
    : [-190, 195, 480, 880];
  const pineDark = cfg.realistic ? '#2c4627' : '#166534';
  const pineLit = cfg.realistic ? '#466838' : '#22c55e';
  for (const lz of treeLanes) {
    const tStep = Math.abs(lz) > 450 ? 320 : 220;
    const tStart = Math.max(200, Math.floor(minX / tStep) * tStep);
    const tEnd = Math.min(maxX - 200, Math.ceil(endX / tStep) * tStep);
    for (let tx = tStart; tx <= tEnd; tx += tStep) {
      if (Math.abs(tx - camX) > 2600) continue;
      const hash = ((tx * 37) ^ (Math.abs(lz) * 71)) & 15;
      if (hash > 6) continue;
      let blocked = tx >= redBaseX1 - 80;
      for (const fz of flatZones) {
        if (tx >= fz.x1 - 80 && tx <= fz.x2 + 80 && Math.abs(lz) < 260) blocked = true;
      }
      if (blocked) continue;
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
  const axial = isAxialForwardView();
  const dirX = activeCam.fx >= 0 ? 1 : -1;
  const camX = activeCam.cx;
  const xStep = axial ? 200 : 180;

  let minX, maxX;
  if (axial) {
    const ahead = 4800;
    const behind = 220;
    minX = Math.max(xMinWorld, Math.floor((camX + (dirX > 0 ? -behind : -ahead)) / xStep) * xStep);
    maxX = Math.min(xMaxWorld, Math.ceil((camX + (dirX > 0 ? ahead : behind)) / xStep) * xStep);
  } else {
    minX = Math.max(xMinWorld, Math.floor((camX - 2800) / xStep) * xStep);
    maxX = Math.min(xMaxWorld, Math.ceil((camX + 2800) / xStep) * xStep);
  }
  if (minX >= maxX) return;

  const zRows = axial
    ? [-2600, -1550, -820, -380, -150, 0, 150, 380, 820, 1550, 2600]
    : [3200, 2100, 1280, 700, 320, 90, -110, -320, -560];
  const baseSeaCol = cfg.realistic ? '#123a5c' : (cfg.tier >= 3 ? '#0c4a7a' : '#0369a1');
  const waveY = (wx, wz) => -waterY2D + Math.sin(wx * 0.011 + timeSec * 2.1 + wz * 0.008) * 5.5 + Math.cos(wx * 0.006 - timeSec * 1.3 - wz * 0.011) * 3.5;

  const quads = [];
  for (let zi = 0; zi < zRows.length - 1; zi++) {
    const zA = zRows[zi];
    const zB = zRows[zi + 1];
    for (let wx = minX; wx < maxX; wx += xStep) {
      const wx2 = Math.min(maxX, wx + xStep);
      const y00 = waveY(wx, zA);
      const y10 = waveY(wx2, zA);
      const y11 = waveY(wx2, zB);
      const y01 = waveY(wx, zB);

      const glint = axial
        ? (Math.abs((zA + zB) * 0.5 + 420) < 360 && ((Math.floor(wx / xStep) + zi) % 2 === 0))
        : (Math.abs((wx + wx2) * 0.5 - SUN_POS.x) < 520 && ((Math.floor(wx / xStep) + zi) % 2 === 0));
      const col = (cfg.tier >= 2 && glint)
        ? (cfg.realistic ? '#487696' : '#38bdf8')
        : baseSeaCol;

      pushPoly(
        quads,
        [[wx, y00, zA], [wx2, y10, zA], [wx2, y11, zB], [wx, y01, zB]],
        col,
        {
          fogRgb: skyPal.fog,
          alpha: submerged ? 0.56 : 0.94,
          stroke: cfg.tier === 1 ? 'rgba(125, 211, 252, 0.22)' : 'rgba(186, 230, 253, 0.14)',
          lineWidth: cfg.tier === 1 ? 1 : 0.7
        }
      );
    }
  }
  flushPolyQueue(ctx, quads);

  if (submerged && floorY2D) {
    const bedQuads = [];
    const bedRows = axial ? [-1400, -450, 0, 450, 1400] : [1400, 600, 100, -280];
    for (let zi = 0; zi < bedRows.length - 1; zi++) {
      for (let wx = minX; wx < maxX; wx += xStep * 2) {
        const wx2 = Math.min(maxX, wx + xStep * 2);
        pushPoly(
          bedQuads,
          [[wx, -floorY2D, bedRows[zi]], [wx2, -floorY2D, bedRows[zi]], [wx2, -floorY2D, bedRows[zi + 1]], [wx, -floorY2D, bedRows[zi + 1]]],
          '#0d2838',
          { fogRgb: [4, 24, 46] }
        );
      }
    }
    flushPolyQueue(ctx, bedQuads);
  }
}

// =========================================================================
// 5. 3D STRUCTURES (AIRBASES, CVN-76 CARRIER, GROUND TARGETS)
// =========================================================================
function add3DAirbase(queue, base, skyPal, cfg, timeSec) {
  if (Math.abs((base.x1 + base.x2) * 0.5 - activeCam.cx) > 4600) return;
  const rwLen = base.x2 - base.x1;
  const rwMid = (base.x1 + base.x2) * 0.5;
  const rwTr = makeTransform(rwMid, base.y, 0, 0, 0, false, 1);

  addBox3D(queue, rwTr, 0, 1, 0, rwLen * 0.5, 2.5, 58, cfg.realistic ? '#363d47' : '#334155', {
    topColor: cfg.realistic ? '#464f5c' : '#475569',
    fogRgb: skyPal.fog
  });
  for (let rx = -rwLen * 0.45; rx <= rwLen * 0.45; rx += 56) {
    addQuad3D(queue, rwTr, [rx - 14, 4, -4], [rx + 14, 4, -4], [rx + 14, 4, 4], [rx - 14, 4, 4], '#f8fafc', { unlit: true, fogRgb: skyPal.fog });
  }

  const hTr = makeTransform(base.hangarX, base.y, 118, 0, 0, false, 1);
  const wallCol = cfg.realistic ? (base.team === 'blue' ? '#586675' : '#57534e') : (base.team === 'blue' ? '#1d4ed8' : '#b91c1c');
  const roofCol = cfg.realistic ? '#7c8b99' : (base.team === 'blue' ? '#1e3a8a' : '#7f1d1d');
  addBox3D(queue, hTr, 0, 18, 0, 44, 18, 34, wallCol, { fogRgb: skyPal.fog });
  addQuad3D(queue, hTr, [-48, 36, -38], [48, 36, -38], [48, 52, 0], [-48, 52, 0], roofCol, { fogRgb: skyPal.fog });
  addQuad3D(queue, hTr, [-48, 52, 0], [48, 52, 0], [48, 36, 38], [-48, 36, 38], roofCol, { fogRgb: skyPal.fog });
  addQuad3D(queue, hTr, [-18, 2, -35], [18, 2, -35], [18, 26, -35], [-18, 26, -35], '#090d16', { unlit: true, fogRgb: skyPal.fog });

  const rTr = makeTransform(base.radarX, base.y, 96, 0, 0, false, 1);
  addBox3D(queue, rTr, 0, 22, 0, 4, 22, 4, '#94a3b8', { fogRgb: skyPal.fog });
  const dishAng = timeSec * 2.8;
  const dx = Math.cos(dishAng) * 14;
  const dz = Math.sin(dishAng) * 14;
  addQuad3D(queue, rTr, [-dx, 44, -dz], [dx, 44, dz], [dx, 54, dz], [-dx, 54, -dz], '#e2e8f0', { fogRgb: skyPal.fog });

  if (base.team === 'blue') {
    const cTr = makeTransform(base.hangarX + 58, base.y, 74, 0, 0, false, 1);
    addBox3D(queue, cTr, 0, 5, 0, 5, 5, 4, '#f97316', { fogRgb: skyPal.fog });
    addBox3D(queue, cTr, 2, 13, 0, 4.5, 4, 4, '#f97316', { fogRgb: skyPal.fog });
    addBox3D(queue, cTr, 3, 9, 0, 4.6, 1.2, 4.2, '#ef4444', { fogRgb: skyPal.fog });
  }
}

function add3DCarrier(queue, skyPal, cfg, timeSec) {
  const c = CARRIER_BLUE;
  if (Math.abs(c.x - activeCam.cx) > 4800) return;
  const deckW = c.deckX2 - c.deckX1;
  const midX = (c.deckX1 + c.deckX2) * 0.5;
  const hullH = SEA_SURFACE_Y - c.deckY;
  const tr = makeTransform(midX, SEA_SURFACE_Y, 0, 0, 0, false, 1);

  addBox3D(queue, tr, 0, 4, 0, deckW * 0.46, 6, 48, '#7f1d1d', { fogRgb: skyPal.fog });
  addBox3D(queue, tr, 0, hullH * 0.52, 0, deckW * 0.48, hullH * 0.48, 54, cfg.realistic ? '#5a6673' : '#334155', { fogRgb: skyPal.fog });
  addBox3D(queue, tr, 0, hullH + 3, 0, deckW * 0.52, 4, 68, cfg.realistic ? '#262f38' : '#1e293b', {
    topColor: cfg.realistic ? '#3a4654' : '#475569',
    fogRgb: skyPal.fog
  });
  for (let rx = -deckW * 0.42; rx <= deckW * 0.42; rx += 46) {
    addQuad3D(queue, tr, [rx - 12, hullH + 7.5, -3], [rx + 12, hullH + 7.5, -3], [rx + 12, hullH + 7.5, 3], [rx - 12, hullH + 7.5, 3], '#f8fafc', { unlit: true, fogRgb: skyPal.fog });
  }
  const ixRel = c.islandX - midX;
  addBox3D(queue, tr, ixRel, hullH + 30, 50, 32, 26, 18, cfg.realistic ? '#64748b' : '#475569', { fogRgb: skyPal.fog });
  addBox3D(queue, tr, ixRel, hullH + 46, 50, 26, 6, 15, '#38bdf8', { unlit: true, fogRgb: skyPal.fog });
  addBox3D(queue, tr, ixRel, hullH + 66, 50, 3, 14, 3, '#94a3b8', { fogRgb: skyPal.fog });
  const da = timeSec * 3.0;
  addQuad3D(queue, tr, [ixRel - Math.cos(da) * 14, hullH + 78, 50 - Math.sin(da) * 14], [ixRel + Math.cos(da) * 14, hullH + 78, 50 + Math.sin(da) * 14], [ixRel + Math.cos(da) * 14, hullH + 86, 50 + Math.sin(da) * 14], [ixRel - Math.cos(da) * 14, hullH + 86, 50 - Math.sin(da) * 14], '#e2e8f0', { fogRgb: skyPal.fog });
}

function add3DGroundTarget(queue, gt, skyPal, timeSec) {
  if (Math.abs(gt.x - activeCam.cx) > 4400) return;
  const tr = makeTransform(gt.x, gt.y, 0, gt.moveSpeed > 0 ? -(gt.slope || 0) : 0, 0, (gt.facing || 1) < 0, 1);
  if (gt.kind === 'truck' || gt.kind === 'aaa_truck') {
    const bodyCol = gt.team === 'blue' ? '#1d4ed8' : (gt.kind === 'aaa_truck' ? '#7f1d1d' : '#991b1b');
    addBox3D(queue, tr, -8, 13, 0, 18, 8, 12, bodyCol, { fogRgb: skyPal.fog });
    addBox3D(queue, tr, 15, 11, 0, 8, 7, 11, gt.team === 'blue' ? '#38bdf8' : '#d97706', { fogRgb: skyPal.fog });
    addBox3D(queue, tr, -14, 4, -10, 5, 4, 3, '#0f172a', { fogRgb: skyPal.fog });
    addBox3D(queue, tr, -14, 4, 10, 5, 4, 3, '#0f172a', { fogRgb: skyPal.fog });
    addBox3D(queue, tr, 14, 4, -10, 5, 4, 3, '#0f172a', { fogRgb: skyPal.fog });
    addBox3D(queue, tr, 14, 4, 10, 5, 4, 3, '#0f172a', { fogRgb: skyPal.fog });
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
    addBox3D(queue, tr, 0, (gt.height || 34) + 3, 0, (gt.width || 68) * 0.5, 4, 30, '#475569', { fogRgb: skyPal.fog });
  }
}

// =========================================================================
// 6. FULL 3D MULTI-POLYGON VEHICLE MODELS + OWN-VEHICLE FIRST-PERSON PARTS
// =========================================================================
function add3DPlane(queue, p, skyPal, cfg, timeSec) {
  if (Math.abs(p.x - activeCam.cx) > 4800) return;
  const tier = cfg.tier || 2;
  const spriteKey = p.isDrone ? 'drone' : (p.paletteKey || (p.team === 'red' ? 'red' : 'blue'));
  const pal = resolvePalette(PALETTES, spriteKey, p.team === 'red' ? 'red' : 'blue', 'plane', tier);
  const id = p.def ? p.def.id : 'sabre';
  const isSeahawk = id === 'seahawk_plane';
  const isA10 = id === 'a10';
  const isSeaplane = id === 'seaplane';
  const isBomber = Boolean(p.isBomber || (p.def && p.def.bombCap > 0 && !isA10 && !isSeaplane));

  const pitchUp = -(p.angle || 0);
  const bankRoll = p.onGround ? 0 : clamp(Math.sin(p.angle || 0) * 0.45 + ((p.vy || 0) / 720) * 0.3, -0.78, 0.78);
  const tr = makeTransform(p.x, p.y, 0, pitchUp, bankRoll, false, 1.15);
  const alpha = (isSeahawk && p.stealthActive) ? 0.52 : 1;
  const o = { fogRgb: skyPal.fog, alpha, stroke: cfg.tier === 1 ? 'rgba(15,23,42,0.45)' : null };

  const bodyL = isBomber ? 30 : 25;
  const bodyH = isBomber ? 5.5 : 4.5;
  const bodyW = isSeahawk ? 7.5 : 5.2;
  addBox3D(queue, tr, -2, 0, 0, bodyL, bodyH, bodyW, pal.B, { ...o, topColor: pal.L, bottomColor: pal.D });
  addPyramid3D(
    queue, tr,
    [[bodyL - 2, -bodyH, -bodyW], [bodyL - 2, bodyH, -bodyW], [bodyL - 2, bodyH, bodyW], [bodyL - 2, -bodyH, bodyW]],
    [bodyL + 15, -0.5, 0],
    isSeahawk ? pal.D : pal.L,
    o
  );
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
    addPyramid3D(
      queue, tr,
      [[-bodyL - 2, -3.2, -3.2], [-bodyL - 2, 3.2, -3.2], [-bodyL - 2, 3.2, 3.2], [-bodyL - 2, -3.2, 3.2]],
      [-bodyL - 2 - flameL, 0, 0],
      fCol,
      { unlit: true, fogRgb: skyPal.fog }
    );
  }
}

// Forward Bow Deck + Elevated Main Cannon Turret visible ahead of the Captain's Bridge in First-Person!
function add3DOwnShipBow(queue, s, skyPal, cfg) {
  const tier = cfg.tier || 2;
  const spriteKey = s.paletteKey || (s.team === 'red' ? 'red' : 'blue');
  const pal = resolvePalette(SHIP_PALETTES, spriteKey, s.team === 'red' ? 'red' : 'blue', s.isSubmarine ? 'sub' : 'ship', tier);
  const tr = makeTransform(s.x, s.y, 0, 0, 0, s.facing < 0, 1);
  const o = { fogRgb: skyPal.fog, noFog: true };
  const hl = (s.hullW || 118) * 0.48;
  const hw = 20;
  const hh = 15;

  if (s.isSubmarine) {
    if (!s.isSubmerged) {
      addBox3D(queue, tr, hl * 0.58, 9, 0, hl * 0.42, 6, 11, pal.B, { ...o, topColor: pal.L });
      addPyramid3D(queue, tr, [[hl, 3, -10], [hl, 15, -10], [hl, 15, 10], [hl, 3, 10]], [hl + 22, 9, 0], pal.D, o);
    }
    return;
  }

  // Forward Foredeck + Pointed Bow Prow ahead of bridge
  addBox3D(queue, tr, hl * 0.56, hh * 0.72, 0, hl * 0.36, hh * 0.45, hw, pal.B, { ...o, topColor: pal.D });
  addPyramid3D(queue, tr, [[hl * 0.90, 4, -hw], [hl * 0.90, hh * 1.16, -hw], [hl * 0.90, hh * 1.16, hw], [hl * 0.90, 4, hw]], [hl + 28, hh * 1.05, 0], pal.L, o);
  // Forward Elevated Main Cannon Turret & Gun Barrel!
  const turX = hl * 0.58;
  addBox3D(queue, tr, turX, hh + 5, 0, 9, 5, 8, pal.L, o);
  const elev = s.turretElev || 0.35;
  const bl = 34;
  const bx2 = turX + Math.cos(elev) * bl;
  const by2 = hh + 6 + Math.sin(elev) * bl;
  addQuad3D(queue, tr, [turX, hh + 4.5, -2.4], [bx2, by2 - 1.6, -1.6], [bx2, by2 + 1.6, 1.6], [turX, hh + 7.5, 2.4], '#e2e8f0', o);
}

// Own Tank Gun Barrel extending directly ahead of the First-Person Gunner Optic!
function add3DOwnTankBarrel(queue, t, skyPal) {
  if (t.def && t.def.isHimars) return; // HIMARS uses armored truck cab view
  const facing = t.facing || 1;
  const tr = makeTransform(t.x, t.y, 0, 0, 0, facing < 0, 1);
  const o = { fogRgb: skyPal.fog, noFog: true };
  const elev = t.turretElev !== undefined ? t.turretElev : 0.14;
  const recoil = t.gunCooldown > 0 ? Math.min(6, t.gunCooldown * 18) : 0;
  const bLen = (t.def && t.def.isArtillery ? 44 : 36) - recoil;
  const bx1 = 16;
  const by1 = 22.5;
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
  if (Math.abs(s.x - activeCam.cx) > 5200) return;
  const tier = cfg.tier || 2;
  const spriteKey = s.isDrone ? 'drone' : (s.paletteKey || (s.team === 'red' ? 'red' : 'blue'));
  const pal = resolvePalette(SHIP_PALETTES, spriteKey, s.team === 'red' ? 'red' : 'blue', s.isSubmarine ? 'sub' : 'ship', tier);
  const tr = makeTransform(s.x, s.y, 0, 0, 0, s.facing < 0, 1);
  const o = { fogRgb: skyPal.fog, stroke: cfg.tier === 1 ? 'rgba(15,23,42,0.4)' : null };

  if (s.isSubmarine) {
    const hl = (s.hullW || 110) * 0.44;
    const hr = 11;
    addBox3D(queue, tr, 0, hr, 0, hl, hr * 0.85, hr * 1.15, pal.B, { ...o, topColor: pal.L, bottomColor: pal.D });
    addPyramid3D(queue, tr, [[hl, 2, -hr], [hl, hr * 1.8, -hr], [hl, hr * 1.8, hr], [hl, 2, hr]], [hl + 18, hr, 0], pal.D, o);
    addPyramid3D(queue, tr, [[-hl, 2, -hr], [-hl, hr * 1.8, -hr], [-hl, hr * 1.8, hr], [-hl, 2, hr]], [-hl - 20, hr, 0], pal.D, o);
    addBox3D(queue, tr, 8, hr * 2.2, 0, 11, 9, 4.5, pal.S || pal.D, o);
    addBox3D(queue, tr, 10, hr * 2.3, 0, 5, 1.5, 13, pal.L, o);
    return;
  }

  const hl = (s.hullW || 118) * 0.46;
  const hw = 22;
  const hh = 15;
  const isIndep = s.def && s.def.id === 'independence_x';

  addBox3D(queue, tr, -2, 3, 0, hl * 0.92, 3.5, hw * 0.88, '#7f1d1d', o);
  addBox3D(queue, tr, -2, hh * 0.65, 0, hl * 0.88, hh * 0.52, hw, pal.B, { ...o, topColor: pal.D });
  addPyramid3D(queue, tr, [[hl * 0.86, 3, -hw], [hl * 0.86, hh * 1.18, -hw], [hl * 0.86, hh * 1.18, hw], [hl * 0.86, 3, hw]], [hl + 22, hh * 1.05, 0], pal.L, o);

  addBox3D(queue, tr, isIndep ? 4 : -6, hh + 10, 0, hl * 0.34, 10, hw * 0.68, pal.S || pal.L, o);
  addBox3D(queue, tr, isIndep ? 8 : -2, hh + 23, 0, hl * 0.18, 7, hw * 0.48, pal.L, o);
  addBox3D(queue, tr, (isIndep ? 8 : -2) + hl * 0.14, hh + 24, 0, 4, 2.5, hw * 0.42, '#38bdf8', { ...o, unlit: true });
  addBox3D(queue, tr, -2, hh + 37, 0, 2, 10, 2, '#94a3b8', o);
  const da = timeSec * 3.4 + s.id;
  addQuad3D(queue, tr, [-2 - Math.cos(da) * 9, hh + 45, -Math.sin(da) * 9], [-2 + Math.cos(da) * 9, hh + 45, Math.sin(da) * 9], [-2 + Math.cos(da) * 9, hh + 50, Math.sin(da) * 9], [-2 - Math.cos(da) * 9, hh + 50, -Math.sin(da) * 9], '#e2e8f0', o);

  const turX = hl * 0.48;
  addBox3D(queue, tr, turX, hh + 4, 0, 8, 4.5, 7, pal.D, o);
  const elev = s.turretElev || 0.35;
  const bl = 26;
  const bx2 = turX + Math.cos(elev) * bl;
  const by2 = hh + 5 + Math.sin(elev) * bl;
  addQuad3D(queue, tr, [turX, hh + 4, -2], [bx2, by2 - 1.5, -1.5], [bx2, by2 + 1.5, 1.5], [turX, hh + 7, 2], '#e2e8f0', o);

  if (!s.isSubmerged && Math.abs(s.vx || 0) > 8) {
    const wkLen = clamp(Math.abs(s.vx) * 1.4, 24, 85);
    addQuad3D(queue, tr, [-hl, 2, -hw * 0.6], [-hl - wkLen, 2, -hw * 1.8], [-hl - wkLen, 2, -hw * 1.2], [-hl, 2, -hw * 0.2], '#e0f2fe', { unlit: true, alpha: 0.42, fogRgb: skyPal.fog });
    addQuad3D(queue, tr, [-hl, 2, hw * 0.6], [-hl - wkLen, 2, hw * 1.8], [-hl - wkLen, 2, hw * 1.2], [-hl, 2, hw * 0.2], '#e0f2fe', { unlit: true, alpha: 0.42, fogRgb: skyPal.fog });
  }
}

function add3DTank(queue, t, skyPal, cfg, timeSec) {
  if (Math.abs(t.x - activeCam.cx) > 4600) return;
  const tier = cfg.tier || 2;
  const spriteKey = t.isDrone ? 'drone' : (t.paletteKey || (t.team === 'red' ? 'red' : 'blue'));
  const pal = resolvePalette(TANK_PALETTES, spriteKey, t.team === 'red' ? 'red' : 'blue', 'tank', tier);
  const tr = makeTransform(t.x, t.y, 0, -(t.slope || 0), 0, t.facing < 0, 1.05);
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
    const px = -10, py = 18;
    const dx = Math.cos(podElev) * 24;
    const dy = Math.sin(podElev) * 24;
    addQuad3D(queue, tr, [px - 6, py - 4, -9], [px + dx, py + dy - 4, -9], [px + dx, py + dy + 6, -9], [px - 6, py + 6, -9], pal.L, o);
    addQuad3D(queue, tr, [px - 6, py - 4, 9], [px + dx, py + dy - 4, 9], [px + dx, py + dy + 6, 9], [px - 6, py + 6, 9], pal.L, o);
    addQuad3D(queue, tr, [px - 6, py + 6, -9], [px + dx, py + dy + 6, -9], [px + dx, py + dy + 6, 9], [px - 6, py + 6, 9], pal.B, o);
    addQuad3D(queue, tr, [px + dx, py + dy - 4, -9], [px + dx, py + dy - 4, 9], [px + dx, py + dy + 6, 9], [px + dx, py + dy + 6, -9], '#f97316', { ...o, unlit: true });
    return;
  }

  addBox3D(queue, tr, 0, 5.5, -13, 25, 5.5, 4, pal.T || '#1e293b', o);
  addBox3D(queue, tr, 0, 5.5, 13, 25, 5.5, 4, pal.T || '#1e293b', o);
  addBox3D(queue, tr, 0, 12.5, 0, 24, 5.5, 12, pal.B, { ...o, topColor: pal.L, bottomColor: pal.D });
  addBox3D(queue, tr, isArty ? -6 : 1, 21.5, 0, isArty ? 14 : 12, 5.5, 10, pal.L, { ...o, topColor: pal.B });

  const elev = t.turretElev !== undefined ? t.turretElev : 0.14;
  const bLen = isArty ? 36 : (isAA ? 22 : 28);
  const bx1 = isArty ? 4 : 10;
  const by1 = 22;
  const bx2 = bx1 + Math.cos(elev) * bLen;
  const by2 = by1 + Math.sin(elev) * bLen;
  if (isAA) {
    addQuad3D(queue, tr, [bx1, by1, -4.5], [bx2, by2 - 1, -4.5], [bx2, by2 + 1.5, -3], [bx1, by1 + 2, -3], '#cbd5e1', o);
    addQuad3D(queue, tr, [bx1, by1, 3], [bx2, by2 - 1, 3], [bx2, by2 + 1.5, 4.5], [bx1, by1 + 2, 4.5], '#cbd5e1', o);
    const da = timeSec * 4.5 + t.id;
    addQuad3D(queue, tr, [-4 - Math.cos(da) * 9, 28, -Math.sin(da) * 9], [-4 + Math.cos(da) * 9, 28, Math.sin(da) * 9], [-4 + Math.cos(da) * 9, 34, Math.sin(da) * 9], [-4 - Math.cos(da) * 9, 34, -Math.sin(da) * 9], '#38bdf8', o);
  } else {
    addQuad3D(queue, tr, [bx1, by1 - 1.5, -2], [bx2, by2 - 1.4, -1.4], [bx2, by2 + 1.4, 1.4], [bx1, by1 + 1.5, 2], '#e2e8f0', o);
  }
}

function add3DHeli(queue, h, skyPal, cfg) {
  if (Math.abs(h.x - activeCam.cx) > 4600) return;
  const tier = cfg.tier || 2;
  const spriteKey = h.isDrone ? 'drone' : (h.paletteKey || (h.team === 'red' ? 'red' : 'blue'));
  const pal = resolvePalette(HELI_PALETTES, spriteKey, h.team === 'red' ? 'red' : 'blue', 'heli', tier);
  const isKa52 = h.def && h.def.id === 'ka52';
  const tr = makeTransform(h.x, h.y, 0, -(h.tilt || 0) * h.facing, 0, h.facing < 0, 1.1);
  const o = { fogRgb: skyPal.fog, stroke: cfg.tier === 1 ? 'rgba(15,23,42,0.45)' : null };

  addBox3D(queue, tr, 2, 0, 0, 17, 6.5, 7, pal.B, { ...o, topColor: pal.L, bottomColor: pal.D });
  addPyramid3D(queue, tr, [[19, -5, -6], [19, 5, -6], [19, 5, 6], [19, -5, 6]], [29, -2, 0], pal.C || '#38bdf8', { ...o, unlit: cfg.tier >= 3 });
  addBox3D(queue, tr, 2, -2, -16, 6, 2, 10, pal.D, o);
  addBox3D(queue, tr, 2, -2, 16, 6, 2, 10, pal.D, o);
  addBox3D(queue, tr, 4, -5, -18, 7, 2.2, 2.2, '#f97316', o);
  addBox3D(queue, tr, 4, -5, 18, 7, 2.2, 2.2, '#f97316', o);
  addBox3D(queue, tr, -24, 2, 0, 15, 2.8, 2.5, pal.D, o);
  addQuad3D(queue, tr, [-35, 3, 0], [-42, 14, 0], [-46, 14, 0], [-39, 3, 0], pal.B, o);
  addBox3D(queue, tr, 2, -10, -7, 14, 1.2, 1.2, '#1e293b', o);
  addBox3D(queue, tr, 2, -10, 7, 14, 1.2, 1.2, '#1e293b', o);

  const drawRotor = (ry, phase) => {
    addBox3D(queue, tr, 2, ry - 3, 0, 2, 3, 2, '#94a3b8', o);
    for (let b = 0; b < 2; b++) {
      const ang = phase + b * Math.PI * 0.5;
      const bx = Math.cos(ang) * 34;
      const bz = Math.sin(ang) * 34;
      const px = -Math.sin(ang) * 2.2;
      const pz = Math.cos(ang) * 2.2;
      addQuad3D(queue, tr, [2 - bx - px, ry, -bz - pz], [2 + bx - px, ry, bz - pz], [2 + bx + px, ry, bz + pz], [2 - bx + px, ry, -bz + pz], '#e2e8f0', { unlit: true, alpha: 0.78, fogRgb: skyPal.fog });
    }
  };
  drawRotor(11.5, h.rotorPhase || 0);
  if (isKa52) drawRotor(16.5, -(h.rotorPhase || 0) * 1.15);
}

function add3DDrone(queue, d, skyPal, timeSec) {
  if (Math.abs(d.x - activeCam.cx) > 4600) return;
  const tr = makeTransform(d.x, d.y, 0, -(d.angle || 0), 0, (d.facing || 1) < 0, 1);
  const o = { fogRgb: skyPal.fog };
  if (d.type === 'naval_reaper' || d.type === 'artillery_reaper') {
    addBox3D(queue, tr, 0, 0, 0, 17, 2.8, 3, '#cbd5e1', o);
    addBox3D(queue, tr, 10, 3.2, 0, 6, 2.2, 2.8, '#e2e8f0', o);
    addBox3D(queue, tr, 8, -4.5, 0, 3, 2.5, 2.5, '#0f172a', o);
    addQuad3D(queue, tr, [3, 0, -3], [0, 2, -38], [-5, 2, -38], [-4, 0, -3], '#f1f5f9', o);
    addQuad3D(queue, tr, [3, 0, 3], [0, 2, 38], [-5, 2, 38], [-4, 0, 3], '#f1f5f9', o);
    addQuad3D(queue, tr, [-13, 1, -2], [-18, 9, -9], [-21, 9, -9], [-17, 1, -2], '#94a3b8', o);
    addQuad3D(queue, tr, [-13, 1, 2], [-18, 9, 9], [-21, 9, 9], [-17, 1, 2], '#94a3b8', o);
  } else if (d.type === 'ship_drone') {
    addBox3D(queue, tr, 2, 0, 0, 12, 4.5, 5, '#64748b', o);
    addBox3D(queue, tr, -14, 1.5, 0, 10, 2, 2, '#475569', o);
    const a = (d.rotorPhase || timeSec * 25);
    addQuad3D(queue, tr, [2 - Math.cos(a) * 22, 8, -Math.sin(a) * 22], [2 + Math.cos(a) * 22, 8, Math.sin(a) * 22], [2 + Math.cos(a) * 22, 8, Math.sin(a) * 22 + 2.5], [2 - Math.cos(a) * 22, 8, -Math.sin(a) * 22 + 2.5], '#e2e8f0', { unlit: true, fogRgb: skyPal.fog });
  } else {
    addBox3D(queue, tr, 0, 0, 0, 6, 2.5, 6, '#f97316', o);
    for (const [rx, rz] of [[-9, -9], [9, -9], [9, 9], [-9, 9]]) {
      addBox3D(queue, tr, rx, 2, rz, 4, 1, 4, '#38bdf8', { unlit: true, fogRgb: skyPal.fog });
    }
  }
}

// =========================================================================
// 7. FIRST-PERSON COCKPIT / BRIDGE / GUNNER / PERISCOPE / NOSE-CAM OVERLAYS!
// =========================================================================
function drawFirstPersonCockpit(ctx, screenW, screenH, timeSec) {
  if (activeCam.mode !== 'FPV') return;
  const kind = activeCam.focusKind;
  const e = activeCam.focusEntity;
  if (!e) return;

  const cx = screenW * 0.5;
  const cy = screenH * 0.5;
  ctx.save();

  if (kind === 'plane') {
    // 1. FIGHTER / BOMBER / A-10 / F-35X SEA HAWK COCKPIT CANOPY & HOLOGRAPHIC HUD!
    const isStealth = Boolean(e.stealthActive);
    const hudCol = isStealth ? 'rgba(34, 211, 238, 0.85)' : 'rgba(74, 222, 128, 0.82)';

    // Dark metallic cockpit glare-shield & instrument cowl at bottom edge
    ctx.fillStyle = '#0c121a';
    ctx.beginPath();
    ctx.moveTo(0, screenH);
    ctx.lineTo(0, screenH * 0.86);
    ctx.lineTo(screenW * 0.24, screenH * 0.81);
    ctx.lineTo(screenW * 0.38, screenH * 0.85);
    ctx.lineTo(screenW * 0.62, screenH * 0.85);
    ctx.lineTo(screenW * 0.76, screenH * 0.81);
    ctx.lineTo(screenW, screenH * 0.86);
    ctx.lineTo(screenW, screenH);
    ctx.closePath();
    ctx.fill();

    // Canopy bow arch & angled side window struts
    ctx.strokeStyle = '#182230';
    ctx.lineWidth = Math.max(10, Math.round(screenW * 0.012));
    ctx.beginPath();
    ctx.moveTo(screenW * 0.04, screenH * 0.86);
    ctx.lineTo(screenW * 0.14, screenH * 0.12);
    ctx.lineTo(screenW * 0.86, screenH * 0.12);
    ctx.lineTo(screenW * 0.96, screenH * 0.86);
    ctx.stroke();

    // Thin metallic inner canopy rim highlight
    ctx.strokeStyle = isStealth ? 'rgba(34, 211, 238, 0.45)' : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(screenW * 0.045, screenH * 0.86);
    ctx.lineTo(screenW * 0.145, screenH * 0.125);
    ctx.lineTo(screenW * 0.855, screenH * 0.125);
    ctx.lineTo(screenW * 0.955, screenH * 0.86);
    ctx.stroke();

    // Holographic HUD Combiner Glass Frame (Center)
    const hudW = Math.min(280, screenW * 0.26);
    const hudH = Math.min(220, screenH * 0.34);
    ctx.strokeStyle = isStealth ? 'rgba(34, 211, 238, 0.28)' : 'rgba(74, 222, 128, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - hudW * 0.5, cy - hudH * 0.55, hudW, hudH);

    // Live Rotating / Pitching Artificial Horizon & Pitch Ladder inside Holographic HUD!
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

    // Central Boresight Flight Path Marker & Gunsight Pipper
    ctx.strokeStyle = hudCol;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.moveTo(cx - 18, cy); ctx.lineTo(cx - 8, cy);
    ctx.moveTo(cx + 8, cy); ctx.lineTo(cx + 18, cy);
    ctx.moveTo(cx, cy - 15); ctx.lineTo(cx, cy - 8);
    ctx.stroke();

    // Top HUD Heading Tape & Subtle MFD Glow on Dash
    const hdg = Math.cos(e.angle || 0) >= 0 ? '090 E' : '270 W';
    ctx.fillStyle = hudCol;
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`◄  HDG ${hdg}  •  PITCH ${Math.round(-pitchDeg)}°  ►`, cx, cy - hudH * 0.58);
  } else if (kind === 'heli') {
    // 2. ATTACK HELICOPTER GUNSHIP COCKPIT + SPINNING OVERHEAD ROTOR BLADES!
    // Animated dark translucent main rotor blades sweeping overhead across windshield!
    const sweep = Math.sin((e.rotorPhase || timeSec * 30) * 1.1);
    ctx.fillStyle = 'rgba(15, 23, 36, 0.34)';
    ctx.fillRect(0, screenH * 0.03 + sweep * 8, screenW, 14);
    ctx.fillStyle = 'rgba(15, 23, 36, 0.22)';
    ctx.fillRect(0, screenH * 0.08 - sweep * 6, screenW, 9);

    // Armored Apache/Ka-52 Canopy Pillars & Dash
    ctx.fillStyle = '#0b1117';
    ctx.beginPath();
    ctx.moveTo(0, screenH);
    ctx.lineTo(0, screenH * 0.85);
    ctx.lineTo(screenW * 0.30, screenH * 0.80);
    ctx.lineTo(screenW * 0.70, screenH * 0.80);
    ctx.lineTo(screenW, screenH * 0.85);
    ctx.lineTo(screenW, screenH);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#18212b';
    ctx.lineWidth = Math.max(12, Math.round(screenW * 0.014));
    ctx.beginPath();
    ctx.moveTo(screenW * 0.05, screenH * 0.86);
    ctx.lineTo(screenW * 0.16, screenH * 0.14);
    ctx.lineTo(screenW * 0.84, screenH * 0.14);
    ctx.lineTo(screenW * 0.95, screenH * 0.86);
    ctx.stroke();

    // Gunship IHADSS Green Helmet Sight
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
    ctx.fillText(`IHADSS • ${e.def ? e.def.name : 'GUNSHIP'} • ${e.facing > 0 ? 'EAST' : 'WEST'}`, cx, screenH * 0.84);
  } else if (kind === 'tank') {
    // 3. TANK GUNNER OPTIC (OR M142 HIMARS CAB WINDSHIELD!)
    const isHimars = Boolean(e.def && e.def.isHimars);
    if (isHimars) {
      // M142 HIMARS Armored Cab Windshield Frame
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
      // Tank / AA / Artillery First-Person Gunner Optical Sight + Mil-Dot Stadia!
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
      for (let d = 22; d <= 88; d += 22) {
        ctx.beginPath();
        ctx.moveTo(cx - 12, cy + d); ctx.lineTo(cx + 12, cy + d);
        ctx.moveTo(cx - d, cy - 5); ctx.lineTo(cx - d, cy + 5);
        ctx.moveTo(cx + d, cy - 5); ctx.lineTo(cx + d, cy + 5);
        ctx.stroke();
      }
      const elevDeg = Math.round(((e.turretElev || 0) * 180) / Math.PI);
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#fde047';
      ctx.textAlign = 'center';
      ctx.fillText(`GUNNER OPTIC • ELEV ${elevDeg >= 0 ? '+' : ''}${elevDeg}° • ${e.facing > 0 ? 'EAST' : 'WEST'}`, cx, screenH * 0.90);
    }
  } else if (kind === 'ship') {
    // 4. WARSHIP CAPTAIN'S BRIDGE WINDOWS + NAVAL COMPASS!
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
    ctx.fillText(`BRIDGE • ${e.def ? e.def.name : 'WARSHIP'} • TURRET +${elevDeg}° • HDG ${e.facing > 0 ? '090° E' : '270° W'}`, cx, screenH * 0.94);
  } else if (kind === 'sub') {
    // 5. SUBMARINE FIRST-PERSON PERISCOPE / HYDROPHONE RETICLE!
    const rad = Math.min(screenW, screenH) * 0.42;
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - rad, cy); ctx.lineTo(cx - 18, cy);
    ctx.moveTo(cx + 18, cy); ctx.lineTo(cx + rad, cy);
    ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy - 18);
    ctx.moveTo(cx, cy + 18); ctx.lineTo(cx, cy + rad);
    ctx.stroke();
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#22d3ee';
    ctx.textAlign = 'center';
    ctx.fillText(`PERISCOPE • DEPTH ${Math.round(e.depth || 0)}m • ${e.facing > 0 ? '090° E' : '270° W'}`, cx, cy + rad + 20);
  } else if (kind === 'suborbital' && e.suborbitalPhase === 'TERMINAL') {
    // 6. SUBORBITAL RE-ENTRY PLASMA GLOW FRAMING VIEWPORT EDGES!
    const glow = ctx.createRadialGradient(cx, cy, Math.min(screenW, screenH) * 0.30, cx, cy, Math.max(screenW, screenH) * 0.65);
    glow.addColorStop(0, 'rgba(251, 146, 60, 0)');
    glow.addColorStop(0.75, 'rgba(251, 146, 60, 0.24)');
    glow.addColorStop(1, 'rgba(239, 68, 68, 0.52)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, screenW, screenH);
  } else if (kind === 'drone') {
    // 7. DRONE FIRST-PERSON FLIR / FPV FEED!
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 130, cy - 84, 260, 168);
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#4ade80';
    ctx.textAlign = 'center';
    ctx.fillText('DRONE FIRST-PERSON FLIR OPTIC', cx, cy - 92);
  }

  ctx.restore();
}

// =========================================================================
// 8. 3D SHADOWS, PROJECTILES, VOLUMETRIC FX & 3D TACTICAL RETICLES
// =========================================================================
function draw3DGroundShadows(ctx, surfaceYFn, cfg) {
  if (!cfg.entityShadows) return;
  const drawShadow = (wx, surfY2D, radX, radZ, alpha) => {
    const pC = project3DPoint(wx, surfY2D - 2, 0);
    if (!pC.visible || pC.depth > 3200) return;
    const rx = Math.max(4, radX * pC.scale);
    const ry = Math.max(2, radZ * pC.scale * 0.42);
    ctx.fillStyle = `rgba(2, 6, 23, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    if (typeof ctx.ellipse === 'function') ctx.ellipse(pC.sx, pC.sy, rx, ry, 0, 0, Math.PI * 2);
    else ctx.arc(pC.sx, pC.sy, (rx + ry) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  };

  for (const t of state.tanks) if (t.alive) drawShadow(t.x, t.y, 32, 22, 0.36);
  for (const s of state.ships) if (s.alive && !s.isSubmerged) drawShadow(s.x, SEA_SURFACE_Y, s.hullW * 0.54, 28, 0.32);
  for (const p of state.planes) {
    if (!p.alive) continue;
    const sy = surfaceYFn(p.x);
    const alt = sy - p.y;
    if (alt > 0 && alt < 620) drawShadow(p.x + alt * 0.14, sy, 24 + (1 - alt / 620) * 18, 22, (1 - alt / 620) * 0.32);
  }
  for (const h of state.helicopters) {
    if (!h.alive) continue;
    const sy = surfaceYFn(h.x);
    const alt = sy - h.y;
    if (alt > 0 && alt < 650) drawShadow(h.x + alt * 0.12, sy, 26 + (1 - alt / 650) * 16, 22, (1 - alt / 650) * 0.34);
  }
}

function draw3DProjectilesAndParticles(ctx, cfg, timeSec) {
  const selfEnt = activeCam.mode === 'FPV' ? activeCam.focusEntity : null;

  if (cfg.tier >= 2) {
    ctx.save();
    for (const p of state.planes) {
      if (!p.alive || p.abandoned || p.onGround || p === selfEnt || (p.speed || 0) < 220) continue;
      const len = clamp((p.speed - 180) * 0.38, 26, 140);
      const cos = Math.cos(p.angle || 0);
      const sin = Math.sin(p.angle || 0);
      for (const wz of [-28, 28]) {
        const p1 = project3DPoint(p.x - cos * 16, p.y - sin * 16, wz);
        const p2 = project3DPoint(p.x - cos * (16 + len), p.y - sin * (16 + len), wz);
        if (!p1.visible || !p2.visible) continue;
        ctx.strokeStyle = cfg.realistic ? 'rgba(241, 245, 249, 0.42)' : 'rgba(224, 242, 254, 0.28)';
        ctx.lineWidth = Math.max(1.2, 2.8 * p1.scale);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  for (const b of state.bullets) {
    const p1 = project3DPoint(b.x, b.y, 0);
    const p2 = project3DPoint(b.x - b.vx * 0.025, b.y - b.vy * 0.025, 0);
    if (!p1.visible || !p2.visible) continue;
    ctx.strokeStyle = b.isHyper ? '#38bdf8' : (b.team === 'blue' ? '#fde047' : '#fb7185');
    ctx.lineWidth = Math.max(1.5, (b.isHyper ? 5 : 3) * p1.scale);
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
  }

  for (const sh of state.shells) {
    const p1 = project3DPoint(sh.x, sh.y, 0);
    const p2 = project3DPoint(sh.x - sh.vx * 0.04, sh.y - sh.vy * 0.04, 0);
    if (!p1.visible || !p2.visible) continue;
    ctx.strokeStyle = sh.isHyper ? '#38bdf8' : (sh.isArtillery ? '#ef4444' : '#fb923c');
    ctx.lineWidth = Math.max(2, (sh.isArtillery ? 6 : 4.5) * p1.scale);
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(p1.sx, p1.sy, Math.max(2, 4 * p1.scale), 0, Math.PI * 2);
    ctx.fill();
  }

  for (const t of state.torpedoes) {
    if (!t.alive) continue;
    const p1 = project3DPoint(t.x, t.y, 0);
    const p2 = project3DPoint(t.x - (t.vx || 1) * 0.08, t.y, 0);
    if (!p1.visible || !p2.visible) continue;
    ctx.strokeStyle = t.isHyper ? '#38bdf8' : '#e2e8f0';
    ctx.lineWidth = Math.max(2, 4 * p1.scale);
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
  }

  for (const bm of state.bombs) {
    const p = project3DPoint(bm.x, bm.y, 0);
    if (!p.visible) continue;
    const r = Math.max(2.5, 5.5 * p.scale);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bm.isLaserGuided ? '#4ade80' : '#facc15';
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const m of state.missiles) {
    if (m === selfEnt) continue;
    const isSub = m.type === 'SUBORBITAL_MSL';
    const len = isSub ? 28 : 16;
    const cos = Math.cos(m.angle || 0);
    const sin = Math.sin(m.angle || 0);
    const pHead = project3DPoint(m.x + cos * len * 0.5, m.y + sin * len * 0.5, 0);
    const pTail = project3DPoint(m.x - cos * len * 0.5, m.y - sin * len * 0.5, 0);
    const pExh = project3DPoint(m.x - cos * (len * 1.3), m.y - sin * (len * 1.3), 0);
    if (!pHead.visible || !pTail.visible) continue;
    if (pExh.visible) {
      ctx.strokeStyle = isSub ? '#fb923c' : (m.isHyper ? '#38bdf8' : '#fde047');
      ctx.lineWidth = Math.max(2, (isSub ? 7 : 4) * pTail.scale);
      ctx.beginPath();
      ctx.moveTo(pTail.sx, pTail.sy);
      ctx.lineTo(pExh.sx, pExh.sy);
      ctx.stroke();
    }
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(2, (isSub ? 5.5 : 3.5) * pHead.scale);
    ctx.beginPath();
    ctx.moveTo(pTail.sx, pTail.sy);
    ctx.lineTo(pHead.sx, pHead.sy);
    ctx.stroke();
    if (isSub && m.suborbitalPhase === 'TERMINAL') {
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(pHead.sx, pHead.sy, Math.max(5, 11 * pHead.scale), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  for (const cm of state.countermeasures) {
    const p = project3DPoint(cm.x, cm.y, 0);
    if (!p.visible) continue;
    if (cm.type === 'flare') {
      const r = Math.max(3, 8 * p.scale);
      ctx.fillStyle = makeRadialGrad(ctx, p.sx, p.sy, 1, p.sx, p.sy, r * 2.4, [
        [0, '#ffffff'],
        [0.4, 'rgba(253, 224, 71, 0.85)'],
        [1, 'rgba(251, 146, 60, 0)']
      ], '#fde047');
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r * 2.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (cm.type === 'nixie') {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, Math.max(4, (8 + Math.sin(timeSec * 14) * 3) * p.scale), 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, Math.max(4, (cm.radius || 22) * p.scale * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (const pl of state.pilots) {
    if (!pl.alive || pl === selfEnt) continue;
    const p = project3DPoint(pl.x, pl.y, 0);
    if (!p.visible) continue;
    const sc = Math.max(0.5, p.scale);
    if (pl.chuteOpen && !pl.onGround) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(p.sx, p.sy - 20 * sc, 13 * sc, Math.PI, 0);
      ctx.fill();
    }
    ctx.fillStyle = pl.team === 'blue' ? '#38bdf8' : '#f43f5e';
    ctx.fillRect(p.sx - 3 * sc, p.sy - 9 * sc, 6 * sc, 9 * sc);
  }

  for (const pt of state.particles) {
    const p = project3DPoint(pt.x, pt.y, 0);
    if (!p.visible || p.depth > 5200) continue;
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    if (pt.isShockwave) {
      const rad = Math.max(8, (1 - a) * (pt.maxRadius || 180) * p.scale);
      ctx.save();
      ctx.globalAlpha = a * 0.78;
      ctx.strokeStyle = pt.color || '#fb923c';
      ctx.lineWidth = Math.max(2, 6 * a);
      ctx.beginPath();
      if (typeof ctx.ellipse === 'function') ctx.ellipse(p.sx, p.sy, rad, rad * 0.52, 0, 0, Math.PI * 2);
      else ctx.arc(p.sx, p.sy, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      continue;
    }
    const rad = Math.max(2, pt.size * p.scale * (0.85 + (1 - a) * 0.9));
    ctx.save();
    ctx.globalAlpha = a * 0.85;
    if (cfg.tier >= 2) {
      ctx.fillStyle = makeRadialGrad(ctx, p.sx, p.sy, 0.5, p.sx, p.sy, rad, [
        [0, pt.color],
        [0.55, pt.color],
        [1, 'rgba(15, 23, 42, 0)']
      ], pt.color);
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, rad, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = pt.color;
      ctx.fillRect(p.sx - rad * 0.5, p.sy - rad * 0.5, rad, rad);
    }
    ctx.restore();
  }
}

function draw3DHealthBarsAndLabels(ctx) {
  if (state.gameState !== 'PLAYING') return;
  const selfEnt = activeCam.mode === 'FPV' ? activeCam.focusEntity : null;
  const drawTag = (ent, yOff, nameCol) => {
    if (ent === selfEnt) return;
    const p = project3DPoint(ent.x, ent.y - yOff, 0);
    if (!p.visible || p.depth > 4000) return;
    if (!ent.isPlayer && ent.callsign) {
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = nameCol;
      ctx.fillText(ent.callsign, Math.round(p.sx), Math.round(p.sy - 8));
    }
    if (ent.hpMax > 0 && ent.entityType !== 'plane') {
      const bw = 44;
      const frac = clamp(ent.hp / ent.hpMax, 0, 1);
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
}

function draw3DSurfaceRing(ctx, wx, y2d, rad, strokeCol, lineWidth = 2) {
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const pt = project3DPoint(wx + Math.cos(a) * rad, y2d - 2, Math.sin(a) * rad);
    if (!pt.visible) continue;
    if (!started) { ctx.moveTo(pt.sx, pt.sy); started = true; }
    else ctx.lineTo(pt.sx, pt.sy);
  }
  if (started) ctx.stroke();
}

function draw3DTacticalReticles(ctx, screenW, screenH, surfaceYFn, maxWorldW) {
  if (state.gameState !== 'PLAYING') return;

  for (const m of state.missiles) {
    if (m.type === 'SUBORBITAL_MSL' && m.isPlayerGuided && m.suborbitalPhase === 'TERMINAL' && m.life > 0) {
      const dirX = Math.cos(m.angle);
      const dirY = Math.max(0.15, Math.sin(m.angle));
      let impX = m.x, impY = surfaceYFn(m.x);
      for (let step = 1; step <= 80; step++) {
        const px = clamp(m.x + dirX * step * 60, 0, maxWorldW);
        const py = m.y + dirY * step * 60;
        const sy = surfaceYFn(px);
        impX = px; impY = sy;
        if (py >= sy) break;
      }
      const p2 = project3DPoint(impX, impY, 0);
      if (p2.visible) {
        ctx.save();
        draw3DSurfaceRing(ctx, impX, impY, 28, '#fb923c', 2.5);
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#fde047';
        ctx.textAlign = 'center';
        ctx.fillText('☄️ IMPACT', Math.round(p2.sx), Math.round(p2.sy + 20));
        ctx.restore();
      }
    }
  }

  if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) {
    const pp = state.playerPlane;
    const pNose = project3DPoint(pp.x + Math.cos(pp.angle) * 260, pp.y + Math.sin(pp.angle) * 260, 0);
    if (pNose.visible) {
      if (activeCam.mode !== 'FPV') {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pNose.sx - 8, pNose.sy); ctx.lineTo(pNose.sx + 8, pNose.sy);
        ctx.moveTo(pNose.sx, pNose.sy - 8); ctx.lineTo(pNose.sx, pNose.sy + 8);
        ctx.stroke();
      }
      if (pp.activeWeapon === 'IR' && pp.irAmmo > 0 && !pp.onGround) {
        ctx.strokeStyle = pp.irState === 2 ? '#fb7185' : 'rgba(251, 191, 36, 0.72)';
        ctx.lineWidth = pp.irState === 2 ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.arc(pNose.sx, pNose.sy, 42, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (getRadarMode(pp) === 'ACM' && !pp.onGround && activeCam.mode !== 'FPV') {
      const acmHalf = getRadarConeHalfRad(pp, 'ACM');
      const p0 = project3DPoint(pp.x, pp.y, 0);
      const pA = project3DPoint(pp.x + Math.cos(pp.angle - acmHalf) * 480, pp.y + Math.sin(pp.angle - acmHalf) * 480, 0);
      const pB = project3DPoint(pp.x + Math.cos(pp.angle + acmHalf) * 480, pp.y + Math.sin(pp.angle + acmHalf) * 480, 0);
      if (p0.visible && pA.visible && pB.visible) {
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.4)';
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(pA.sx, pA.sy);
        ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(pB.sx, pB.sy);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (pp.radarTarget && pp.radarTarget.alive) {
      const rt = pp.radarTarget;
      const pRt = project3DPoint(rt.x, rt.y, 0);
      if (pRt.visible) {
        const distKm = ((Math.hypot(rt.x - pp.x, rt.y - pp.y) * PX_TO_M) / 1000).toFixed(1);
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(pRt.sx - 20), Math.round(pRt.sy - 20), 40, 40);
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#6ee7b7';
        ctx.textAlign = 'center';
        ctx.fillText(`STT ${distKm}km`, Math.round(pRt.sx), Math.round(pRt.sy + 32));
      }
    }
    if (!pp.onGround && pp.bombAmmo > 0 && (state.theater === 'SEA' || state.theater === 'GROUND')) {
      const isSea = state.theater === 'SEA';
      const impX = isSea ? computeBombImpactX(pp) : computeGroundBombImpact(pp).x;
      const impY = isSea ? SEA_SURFACE_Y : getGroundTerrainY(impX);
      const laserTgt = !isSea ? findLaserDesignatedGroundTarget(pp) : null;
      draw3DSurfaceRing(ctx, impX, impY, 26, laserTgt ? '#4ade80' : '#fde047', 2.5);
    }
  }

  if (state.playerShip && state.playerShip.alive && !state.playerShip.isSubmarine) {
    const s = state.playerShip;
    const muzzleX = s.x + s.facing * (s.hullW * 0.28);
    const muzzleY = s.y - s.hullH * 0.62;
    const speed = s.isOverpowered ? 1150 : s.def.shellSpeed;
    const vx = s.vx * 0.25 + Math.cos(s.aimAngle) * speed;
    const vy = Math.sin(s.aimAngle) * speed;
    ctx.fillStyle = s.isOverpowered ? 'rgba(56, 189, 248, 0.8)' : 'rgba(253, 224, 71, 0.78)';
    for (let tm = 0.24; tm <= 5.2; tm += 0.24) {
      const px = muzzleX + vx * tm;
      const py = muzzleY + vy * tm + 0.5 * SHELL_GRAVITY * tm * tm;
      if (py >= SEA_SURFACE_Y) break;
      const pt = project3DPoint(px, py, 0);
      if (pt.visible) ctx.fillRect(Math.round(pt.sx - 2), Math.round(pt.sy - 2), 4, 4);
    }
    const splashX = computeBallisticSplashX(muzzleX, muzzleY, s.aimAngle, speed, SHELL_GRAVITY);
    draw3DSurfaceRing(ctx, splashX, SEA_SURFACE_Y, 22, s.isOverpowered ? '#38bdf8' : '#fde047', 2.2);

    if (s.radarTarget && s.radarTarget.alive) {
      const rt = s.radarTarget;
      const pRt = project3DPoint(rt.x, rt.y - 16, 0);
      const fcc = solvePredictiveBallisticAim({
        muzzleX, muzzleY, shooterVx: s.vx, vxCarry: 0.25,
        targetX: rt.x, targetY: rt.y - 12, targetVx: rt.vx || 0, targetVy: rt.vy || 0,
        speed, gravity: SHELL_GRAVITY, minElev: 0.08, maxElev: 1.28,
        currentElevRad: s.turretElev, shooterFacing: s.facing
      });
      if (pRt.visible) {
        const distKm = ((Math.hypot(rt.x - s.x, rt.y - s.y) * PX_TO_M) / 1000).toFixed(1);
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(pRt.sx - 28), Math.round(pRt.sy - 22), 56, 44);
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.fillStyle = fcc.onTarget ? '#4ade80' : '#6ee7b7';
        ctx.textAlign = 'center';
        ctx.fillText(`STT ${distKm}km • ${fcc.cueText}`, Math.round(pRt.sx), Math.round(pRt.sy + 34));
      }
    }
  }

  if (state.playerTank && state.playerTank.alive) {
    const t = state.playerTank;
    const muzzleX = t.x + t.facing * 12;
    const muzzleY = t.y - 24;
    const speed = t.isOverpowered ? 1120 : t.def.shellSpeed;
    const vx = t.vx * 0.2 + Math.cos(t.aimAngle) * speed;
    const vy = Math.sin(t.aimAngle) * speed;
    let impX = muzzleX, impY = muzzleY;
    ctx.fillStyle = t.isOverpowered ? 'rgba(56, 189, 248, 0.8)' : 'rgba(253, 224, 71, 0.78)';
    for (let tm = 0.16; tm <= 5.8; tm += 0.18) {
      const px = clamp(muzzleX + vx * tm, 0, maxWorldW);
      const py = muzzleY + vy * tm + 0.5 * TANK_SHELL_GRAVITY * tm * tm;
      const gy = getGroundTerrainY(px);
      impX = px; impY = Math.min(py, gy);
      if (py >= gy) { impY = gy; break; }
      const pt = project3DPoint(px, py, 0);
      if (pt.visible) ctx.fillRect(Math.round(pt.sx - 2), Math.round(pt.sy - 2), 4, 4);
    }
    draw3DSurfaceRing(ctx, impX, impY, 18, t.isOverpowered ? '#38bdf8' : '#fde047', 2);

    if (t.radarTarget && t.radarTarget.alive) {
      const rt = t.radarTarget;
      const pRt = project3DPoint(rt.x, rt.y - 16, 0);
      if (pRt.visible) {
        const distKm = ((Math.hypot(rt.x - t.x, rt.y - t.y) * PX_TO_M) / 1000).toFixed(1);
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(pRt.sx - 26), Math.round(pRt.sy - 22), 52, 42);
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#4ade80';
        ctx.textAlign = 'center';
        ctx.fillText(`STT ${distKm}km`, Math.round(pRt.sx), Math.round(pRt.sy + 32));
      }
    }
  }

  if (state.playerHeli && state.playerHeli.alive && state.playerHeli.radarTarget && state.playerHeli.radarTarget.alive) {
    const rt = state.playerHeli.radarTarget;
    const pRt = project3DPoint(rt.x, rt.y, 0);
    if (pRt.visible) {
      const distKm = ((Math.hypot(rt.x - state.playerHeli.x, rt.y - state.playerHeli.y) * PX_TO_M) / 1000).toFixed(1);
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(pRt.sx - 24), Math.round(pRt.sy - 24), 48, 48);
      ctx.font = 'bold 11px "JetBrains Mono", monospace';
      ctx.fillStyle = '#4ade80';
      ctx.textAlign = 'center';
      ctx.fillText(`STT ${distKm}km`, Math.round(pRt.sx), Math.round(pRt.sy + 36));
    }
  }

  // Screen-Edge Offscreen Hostile Indicators (shows enemies above, below, or behind your cockpit!)
  const pad = 34;
  const cx = screenW * 0.5;
  const cy = screenH * 0.5;
  const allTargets = [...state.planes, ...state.ships, ...state.tanks, ...state.helicopters];
  for (const e of allTargets) {
    if (!e.alive || e.abandoned || e.isPlayer) continue;
    const p = project3DPoint(e.x, e.y, 0);
    if (p.visible && p.sx >= 14 && p.sx <= screenW - 14 && p.sy >= 14 && p.sy <= screenH - 14) continue;
    const dx = e.x - activeCam.cx;
    const dy = -e.y - activeCam.cy;
    const dz = -activeCam.cz;
    let camX = dx * activeCam.rx + dy * activeCam.ry + dz * activeCam.rz;
    const camY = dx * activeCam.ux + dy * activeCam.uy + dz * activeCam.uz;
    const depth = dx * activeCam.fx + dy * activeCam.fy + dz * activeCam.fz;
    // If enemy is behind cockpit in FPV, show red arrow at bottom/side edge so pilot knows to loop/turn!
    if (depth <= 0 && Math.abs(camX) < 1) camX = (e.x >= activeCam.cx ? 1 : -1) * 120;
    const ang = Math.atan2(depth <= 0 ? Math.abs(camY) + 120 : -camY, camX);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const tx = Math.abs(cos) > 0.001 ? ((cos > 0 ? cx - pad : -cx + pad) / cos) : Infinity;
    const ty = Math.abs(sin) > 0.001 ? ((sin > 0 ? cy - pad : -cy + pad) / sin) : Infinity;
    const k = Math.min(Math.abs(tx), Math.abs(ty));
    const sx = cx + cos * k;
    const sy = cy + sin * k;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    ctx.fillStyle = e.team === 'blue' ? '#38bdf8' : '#fb7185';
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-7, -6);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-7, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

// =========================================================================
// 9. MAIN UNIFIED 3D WORLD RENDERER (FIRST-PERSON DEFAULT + ALL 5 THEATERS!)
// =========================================================================
export function render3DWorld(dt) {
  const ctx = state.skyCtx;
  if (!ctx) return;
  const { screenW, screenH } = state;
  const cfg = getGraphicsConfig();
  const timeSec = state.match.timeSec || 0;
  const theme = getTheaterTheme();
  const skyPal = getSkyPalette3D(theme, cfg.tier || 2);

  // 1. Update First-Person / Chase / 3/4 3D Camera & Orthonormal Basis
  updateAndBuildCamera3D(dt, screenW, screenH);

  // 2. Render 3D Rotating Sky Dome, Pitch/Roll Horizon, Sun, Distant Mountains & 360° Clouds
  render3DSkyAndAtmosphere(ctx, screenW, screenH, theme, skyPal, cfg, timeSec, dt);

  const isSea = state.theater === 'SEA';
  const isGround = state.theater === 'GROUND';
  const isHeli = state.theater === 'HELI';
  const isCombined = state.theater === 'COMBINED';
  const noSeaCombined = isCombined && isCombinedNoSeaMode();
  const maxWorldW = (isGround && (state.selectedMode === 'ground_artillery' || state.artilleryEnabled)) ? GROUND_WORLD_W : WORLD_W;
  const pSubSubmerged = Boolean(
    state.playerShip && state.playerShip.alive && state.playerShip.isSubmarine &&
    state.playerShip.isSubmerged && !state.activeGuidedMissile
  );

  // 3. Render Symmetric 3D Ocean Surface & 3D Terrain Mesh for Active Theater
  if (isSea) {
    render3DOceanMesh(ctx, SEA_SURFACE_Y, SEA_FLOOR_Y, 0, WORLD_W, skyPal, cfg, timeSec, pSubSubmerged);
  } else if (isCombined) {
    if (!noSeaCombined) {
      render3DOceanMesh(ctx, SEA_SURFACE_Y, SEA_FLOOR_Y, COMBINED_COAST_X - 80, WORLD_W + 400, skyPal, cfg, timeSec, pSubSubmerged);
    }
    render3DTerrainMesh(ctx, groundTerrainHeights, noSeaCombined ? WORLD_W : COMBINED_COAST_X, Infinity, 'combined', skyPal, cfg, Infinity, [GROUND_BLUE_BASE]);
  } else if (isGround) {
    render3DTerrainMesh(ctx, groundTerrainHeights, maxWorldW, Infinity, 'ground', skyPal, cfg, GROUND_RED_BASE.x1, [GROUND_BLUE_BASE, GROUND_RED_BASE]);
  } else if (isHeli) {
    render3DTerrainMesh(ctx, groundTerrainHeights, WORLD_W, Infinity, 'heli', skyPal, cfg, Infinity, [GROUND_BLUE_BASE]);
  } else {
    render3DOceanMesh(ctx, WATER_Y, null, 0, WORLD_W, skyPal, cfg, timeSec, false);
    render3DTerrainMesh(ctx, terrainHeights, WORLD_W, WATER_Y, 'air', skyPal, cfg, Infinity, [BASES.blue, BASES.red]);
  }

  const surfaceYFn = (wx) => {
    if (isSea) return SEA_SURFACE_Y;
    if (isCombined) return (!noSeaCombined && wx >= COMBINED_COAST_X) ? SEA_SURFACE_Y : getGroundTerrainY(clamp(wx, 0, WORLD_W));
    if (isGround || isHeli) return getGroundTerrainY(clamp(wx, 0, maxWorldW));
    return Math.min(WATER_Y, getSurfaceY(clamp(wx, 0, WORLD_W)));
  };

  // 4. Cast 3D Ground & Water Contact Shadows
  draw3DGroundShadows(ctx, surfaceYFn, cfg);

  // 5. Build Unified Painter-Sorted 3D Mesh Queue (Skipping Self-Hull in FPV while Showing Own Ship Bow / Tank Barrel!)
  const sceneQueue = [];
  const selfEnt = activeCam.mode === 'FPV' ? activeCam.focusEntity : null;

  if (isSea && state.selectedMode === 'sea_bomber') {
    add3DCarrier(sceneQueue, skyPal, cfg, timeSec);
  } else if (isGround || isHeli || isCombined) {
    add3DAirbase(sceneQueue, GROUND_BLUE_BASE, skyPal, cfg, timeSec);
  } else if (!isSea) {
    add3DAirbase(sceneQueue, BASES.blue, skyPal, cfg, timeSec);
    add3DAirbase(sceneQueue, BASES.red, skyPal, cfg, timeSec);
  }

  for (const gt of state.groundTargets) {
    if (gt.alive) add3DGroundTarget(sceneQueue, gt, skyPal, timeSec);
  }

  const subVisualRangePx = screenW * 0.25;
  for (const s of state.ships) {
    if (!s.alive) continue;
    if (s === selfEnt) {
      add3DOwnShipBow(sceneQueue, s, skyPal, cfg);
      continue;
    }
    if (s.isSubmarine && s.isSubmerged && !s.isPlayer && state.playerShip && s.team !== state.playerShip.team) {
      if (Math.hypot(s.x - state.playerShip.x, s.y - state.playerShip.y) * PX_TO_M > DEEP_SEA_RADAR_MAX_M) continue;
    }
    if (pSubSubmerged && !s.isPlayer && Math.hypot(s.x - state.playerShip.x, s.y - state.playerShip.y) > subVisualRangePx) continue;
    add3DShip(sceneQueue, s, skyPal, cfg, timeSec);
  }

  for (const t of state.tanks) {
    if (!t.alive) continue;
    if (t === selfEnt) {
      add3DOwnTankBarrel(sceneQueue, t, skyPal);
      continue;
    }
    add3DTank(sceneQueue, t, skyPal, cfg, timeSec);
  }

  for (const h of state.helicopters) {
    if (h.alive && h !== selfEnt) add3DHeli(sceneQueue, h, skyPal, cfg);
  }
  for (const d of state.drones) {
    if (d.alive && d !== selfEnt) add3DDrone(sceneQueue, d, skyPal, timeSec);
  }
  for (const p of state.planes) {
    if (p.alive && p !== selfEnt) add3DPlane(sceneQueue, p, skyPal, cfg, timeSec);
  }

  flushPolyQueue(ctx, sceneQueue);

  // 6. Render 3D Contrails, Projectiles, Missiles, Countermeasures & Volumetric Explosions
  draw3DProjectilesAndParticles(ctx, cfg, timeSec);

  // 7. Render 3D Health Bars, Callsigns & Tactical Reticles
  draw3DHealthBarsAndLabels(ctx);
  draw3DTacticalReticles(ctx, screenW, screenH, surfaceYFn, maxWorldW);

  // 8. Render First-Person Cockpit Canopy / Gunner Optic / Warship Bridge / Submarine Periscope / Heli Rotor HUD!
  drawFirstPersonCockpit(ctx, screenW, screenH, timeSec);

  // 9. Cinematic Screen Post-Processing (ULTRA / REALISTIC)
  renderScreenPostFX(ctx, screenW, screenH, timeSec, theme);

  // 10. Submarine Underwater Visibility Overlay (when submerged in 3D!)
  if (state.gameState === 'PLAYING' && pSubSubmerged && state.playerShip) {
    const subSX = screenW * 0.5;
    const subSY = screenH * 0.5;
    const visR = Math.round(Math.min(screenW, screenH) * (activeCam.mode === 'FPV' ? 0.42 : 0.25));
    ctx.save();
    ctx.fillStyle = 'rgba(2, 10, 24, 0.86)';
    ctx.beginPath();
    ctx.rect(0, 0, screenW, screenH);
    ctx.arc(subSX, subSY, visR, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.restore();
  }

  // 11. TV-Guided & Suborbital Missile Seeker Camera Overlay
  drawGuidedMissileOverlay(ctx, screenW, screenH);
}
