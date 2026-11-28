// Combined Arms Mashup Theater: Air (Planes) + Helicopter + Ground (Tanks/AA/Artillery) + Sea (Warships/Submarines) on one unified battlefield!
import { WORLD_W, WORLD_H, PX_TO_M, SUN_POS, clamp } from './constants.js';
import { SEA_SURFACE_Y, SEA_FLOOR_Y, CARRIER_BLUE } from './seaConstants.js';
import { GROUND_BASE_Y, GROUND_BLUE_BASE, groundTerrainHeights } from './groundConstants.js';
import { SPRITE_CACHE, SHIP_SPRITE_CACHE, TANK_SPRITE_CACHE, CLOUDS } from './sprites.js';
import { audio } from './audio.js';
import { state, resetEntities, pushEventToast } from './state.js';
import { createPlane } from './entities.js';
import { createShip } from './seaEntities.js';
import { createTank } from './groundEntities.js';
import { createHelicopter, renderHelicopters } from './helicopters.js';
import { renderDrones } from './drones.js';
import { endMatch } from './combat.js';
import { drawAirbase, drawWorldAvionicsReticles } from './renderer.js';
import { drawAircraftCarrier, drawShipBallisticReticle, drawSuborbitalImpactGuide, drawGuidedMissileOverlay } from './seaRenderer.js';
import { drawTankBallisticReticle } from './groundRenderer.js';
import {
  renderSkyBackdrop,
  renderCelestialSun,
  renderAtmosphericMountains,
  renderClouds,
  renderWaterSurface,
  renderTerrainShadingOverlay,
  renderEntityShadowsAndReflections,
  renderDynamicWorldLighting,
  renderScreenPostFX
} from './graphics.js';

export const COMBINED_COAST_X = 11800;
export const COMBINED_WORLD_W = 20000;

export function isCombinedNoSeaMode(mode = state.selectedMode) {
  return mode === 'combined_no_sea';
}

export function getCombinedTeamCategoryCounts(team) {
  return {
    plane: state.planes.filter((p) => p.team === team && p.alive && !p.abandoned).length,
    heli: state.helicopters.filter((h) => h.team === team && h.alive).length,
    ground: state.tanks.filter((t) => t.team === team && t.alive).length,
    sea: state.ships.filter((s) => s.team === team && s.alive).length
  };
}

function spawnPlayerCombinedUnit(team = 'blue', paletteKey = null) {
  let cat = state.selectedCombinedCat || 'plane';
  if (isCombinedNoSeaMode() && cat === 'sea') {
    cat = 'ground';
    state.selectedCombinedCat = 'ground';
  }

  if (cat === 'sea') {
    state.playerShip = createShip({
      defId: state.selectedShipId,
      team,
      paletteKey,
      isPlayer: true,
      callsign: 'CMD-NAVY',
      x: COMBINED_COAST_X + 1600,
      facing: 1
    });
    state.playerShip.x = COMBINED_COAST_X + 1600;
    return state.playerShip;
  }
  if (cat === 'ground') {
    state.playerTank = createTank({
      defId: state.selectedTankId,
      team,
      paletteKey,
      isPlayer: true,
      callsign: 'CMD-ARMOR',
      x: 3400,
      facing: 1
    });
    return state.playerTank;
  }
  if (cat === 'heli') {
    state.playerHeli = createHelicopter({
      defId: state.selectedHeliId,
      team,
      paletteKey,
      isPlayer: true,
      callsign: 'CMD-HELI',
      x: 3600,
      y: GROUND_BASE_Y - 580,
      facing: 1
    });
    return state.playerHeli;
  }
  state.playerPlane = createPlane({
    defId: state.selectedPlaneId,
    team,
    paletteKey,
    isPlayer: true,
    callsign: 'CMD-AIR',
    x: 2800,
    y: GROUND_BASE_Y - 1020,
    angle: 0,
    airborne: true
  });
  return state.playerPlane;
}

function spawnCombinedAICategory(category, team, slot = 1, paletteKey = null) {
  const isBlue = team === 'blue';
  const isFfa = team.startsWith('cffa_');
  const dir = isBlue ? 1 : -1;

  if (category === 'plane') {
    const ids = ['sabre', 'mig21', 'phantom', 'tomcat', 'a10'];
    const x = isFfa ? (2400 + Math.random() * 12000) : (isBlue ? 2400 + slot * 320 : 14200 - slot * 320);
    return createPlane({
      defId: ids[slot % ids.length],
      team,
      paletteKey,
      callsign: `${team.toUpperCase()}-JET${slot}`,
      x,
      y: GROUND_BASE_Y - 1050 - (slot % 3) * 140,
      angle: isFfa ? (x < 9000 ? 0 : Math.PI) : (isBlue ? 0 : Math.PI),
      airborne: true
    });
  }
  if (category === 'heli') {
    const ids = ['apache', 'ka52', 'viper_heli', 'hind'];
    const x = isFfa ? (2200 + Math.random() * 11500) : (isBlue ? 3200 + slot * 340 : 10600 - slot * 340);
    return createHelicopter({
      defId: ids[slot % ids.length],
      team,
      paletteKey,
      callsign: `${team.toUpperCase()}-HELI${slot}`,
      x,
      y: GROUND_BASE_Y - 540 - (slot % 2) * 140,
      facing: dir
    });
  }
  if (category === 'ground') {
    const pool = state.artilleryEnabled
      ? ['abrams', 't90m', 'leopard', 'bradley', 'adats', 'shilka', 'paladin']
      : ['abrams', 't90m', 'leopard', 'bradley', 'adats', 'shilka'];
    const maxLandX = isCombinedNoSeaMode() ? 13200 : (COMBINED_COAST_X - 700);
    const x = isFfa
      ? (2000 + Math.random() * (maxLandX - 2400))
      : (isBlue ? 2400 + slot * 380 : maxLandX - slot * 380);
    return createTank({
      defId: pool[slot % pool.length],
      team,
      paletteKey,
      callsign: `${team.toUpperCase()}-ARM${slot}`,
      x,
      facing: dir
    });
  }
  // Sea vessel (Warship or Submarine if toggled ON)
  if (isCombinedNoSeaMode()) return null;
  const seaPool = state.submarinesEnabled
    ? ['arleigh', 'kraken', 'viper', 'titan', 'virginia']
    : ['arleigh', 'kraken', 'viper', 'titan'];
  const shipX = isFfa
    ? (COMBINED_COAST_X + 1000 + Math.random() * 4400)
    : (isBlue ? (COMBINED_COAST_X + 1200 + slot * 420) : (15200 - slot * 420));
  const s = createShip({
    defId: seaPool[slot % seaPool.length],
    team,
    paletteKey,
    callsign: `${team.toUpperCase()}-NAV${slot}`,
    x: shipX,
    facing: dir
  });
  return s;
}

export function startCombinedMenuBattle() {
  state.gameState = 'MENU';
  resetEntities();
  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.remove('hidden');
    document.getElementById('flight-hud').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
  }

  for (const cat of ['plane', 'heli', 'ground', 'sea']) {
    spawnCombinedAICategory(cat, 'blue', 1);
    spawnCombinedAICategory(cat, 'red', 1);
  }
  state.cam.x = 8800;
  state.cam.y = GROUND_BASE_Y - 460;
}

export function setupCombinedAcademyStep(step) {
  state.match.academyStep = step;
  state.missiles = [];
  state.bullets = [];
  state.shells = [];
  state.planes = state.planes.filter((p) => p.isPlayer && p.alive);
  state.helicopters = state.helicopters.filter((h) => h.isPlayer && h.alive);
  state.tanks = state.tanks.filter((t) => t.isPlayer && t.alive);
  state.ships = state.ships.filter((s) => s.isPlayer && s.alive);

  const banner = typeof document !== 'undefined' ? document.getElementById('academy-banner') : null;
  if (banner) banner.classList.remove('hidden');

  if (step === 1) {
    if (banner) banner.innerHTML = `<b class="text-amber-300">COMBINED TUTORIAL 1/4 — MULTI-DOMAIN RADAR LOCK:</b> Press <b class="text-emerald-300">[R]</b> to lock an enemy vehicle across Air, Heli, Ground, or Sea!`;
    createTank({ defId: 'bradley', team: 'red', paletteKey: 'drone', isDrone: true, callsign: 'DRONE-ARMOR', x: 5400, facing: -1 });
    createHelicopter({ defId: 'viper_heli', team: 'red', paletteKey: 'drone', isDrone: true, callsign: 'DRONE-HELI', x: 5800, y: GROUND_BASE_Y - 520, facing: -1 });
  } else if (step === 2) {
    if (banner) banner.innerHTML = `<b class="text-amber-300">COMBINED TUTORIAL 2/4 — DESTROY HOSTILE ARMOR:</b> Eliminate the Orange Enemy Tank using your main cannon <b>[SPACE]</b> or missiles <b>[X]</b>!`;
    const t = createTank({ defId: 'bradley', team: 'red', paletteKey: 'drone', isDrone: true, callsign: 'DRONE-T2', x: 5600, facing: -1 });
    t.hp = 110; t.hpMax = 110;
  } else if (step === 3) {
    if (banner) banner.innerHTML = `<b class="text-amber-300">COMBINED TUTORIAL 3/4 — ANTI-AIR ENGAGEMENT:</b> Shoot down the Red Attack Helicopter hovering over the ridge!`;
    const h = createHelicopter({ defId: 'ka52', team: 'red', paletteKey: 'drone', isDrone: true, callsign: 'DRONE-H3', x: 6000, y: GROUND_BASE_Y - 540, facing: -1 });
    h.hp = 110; h.hpMax = 110;
  } else if (step === 4) {
    if (banner) banner.innerHTML = `<b class="text-amber-300">COMBINED TUTORIAL 4/4 — COMBINED ARMS FINALE:</b> Eliminate the Red Jet &amp; Red Warship to graduate from Combined Arms Command!`;
    const s = createShip({ defId: 'viper', team: 'red', paletteKey: 'drone', isDrone: true, callsign: 'DRONE-SHIP', x: COMBINED_COAST_X + 1800, facing: -1 });
    s.hp = 130; s.hpMax = 130;
  }
}

export function startCombinedMission() {
  audio.init();
  audio.beep(880, 0.09, 0.06, 'square');
  resetEntities();
  state.gameState = 'PLAYING';

  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
    document.getElementById('flight-hud').classList.remove('hidden');
    document.getElementById('academy-banner').classList.add('hidden');
    if (state.isTouchDevice || state.mobileControlsForced) {
      document.getElementById('touch-ui').classList.remove('hidden');
    }
  }

  const playerUnit = spawnPlayerCombinedUnit('blue', 'blue');

  if (state.selectedMode === 'combined_4v4') {
    // STRICT 4v4 ONE-OF-EACH-CATEGORY PER TEAM! (1 Plane + 1 Heli + 1 Ground + 1 Sea per team)
    const allCats = ['plane', 'heli', 'ground', 'sea'];
    const pCat = state.selectedCombinedCat || 'plane';
    for (const cat of allCats) {
      if (cat !== pCat) spawnCombinedAICategory(cat, 'blue', 1);
      spawnCombinedAICategory(cat, 'red', 1);
    }
    pushEventToast('4v4 BALANCED COMBINED ARMS — STRICTLY 1 PLANE + 1 HELI + 1 TANK + 1 SHIP PER TEAM!', 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'combined_8v8') {
    // 8v8 ALL-OUT WAR (2 of each of the 4 categories per team = 8v8!)
    const allCats = ['plane', 'heli', 'ground', 'sea'];
    const pCat = state.selectedCombinedCat || 'plane';
    for (const cat of allCats) {
      const blueCount = cat === pCat ? 1 : 2;
      for (let i = 1; i <= blueCount; i++) spawnCombinedAICategory(cat, 'blue', i);
      for (let i = 1; i <= 2; i++) spawnCombinedAICategory(cat, 'red', i);
    }
    pushEventToast('8v8 COMBINED ARMS MASHUP — AIR + HELI + GROUND + SEA ALL-OUT WAR!', 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'combined_no_sea') {
    // AIR + HELI + GROUND ONLY (Zero ocean / ships!)
    const landCats = ['plane', 'heli', 'ground'];
    const pCat = state.selectedCombinedCat === 'sea' ? 'ground' : (state.selectedCombinedCat || 'plane');
    for (const cat of landCats) {
      const blueCount = cat === pCat ? 1 : 2;
      for (let i = 1; i <= blueCount; i++) spawnCombinedAICategory(cat, 'blue', i);
      for (let i = 1; i <= 2; i++) spawnCombinedAICategory(cat, 'red', i);
    }
    pushEventToast('TRI-DOMAIN BATTLE — AIR + HELICOPTER + GROUND ONLY (NO SEA)!', 'text-lime-300 border-lime-400');
  } else if (state.selectedMode === 'combined_ffa') {
    // BIG ALL-DOMAIN FREE-FOR-ALL MASHUP (Every vehicle for themselves, ∞ lives!)
    const ffaCats = ['plane', 'plane', 'heli', 'heli', 'ground', 'ground', 'sea', 'sea'];
    const pals = ['red', 'emerald', 'purple', 'gold', 'cyan', 'drone'];
    for (let i = 0; i < ffaCats.length; i++) {
      spawnCombinedAICategory(ffaCats[i], `cffa_${state.nextEntityId}`, i + 1, pals[i % pals.length]);
    }
    pushEventToast('COMBINED FREE-FOR-ALL — PLANES, HELIS, TANKS & WARSHIPS MASHUP • ∞ LIVES!', 'text-purple-300 border-purple-400');
  } else if (state.selectedMode === 'combined_academy') {
    setupCombinedAcademyStep(1);
  }

  if (playerUnit) {
    state.cam.x = playerUnit.x;
    state.cam.y = playerUnit.y - 120;
  }
}

export function maintainCombinedSpawns(dt) {
  if (state.gameState === 'MENU') {
    for (const team of ['blue', 'red']) {
      const counts = getCombinedTeamCategoryCounts(team);
      for (const cat of ['plane', 'heli', 'ground', 'sea']) {
        if (counts[cat] < 1) spawnCombinedAICategory(cat, team, 1);
      }
    }
    return;
  }
  if (state.gameState !== 'PLAYING') return;

  // Player respawn in their selected category
  const pAlive =
    (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) ||
    (state.playerHeli && state.playerHeli.alive) ||
    (state.playerTank && state.playerTank.alive) ||
    (state.playerShip && state.playerShip.alive) ||
    (state.playerPilot && state.playerPilot.alive);

  if (!pAlive) {
    state.match.respawnTimer -= dt;
    if (state.match.respawnTimer <= 0) {
      spawnPlayerCombinedUnit('blue', 'blue');
      pushEventToast('REINFORCEMENT DEPLOYED TO COMBINED ARMS THEATER!', 'text-sky-300 border-sky-400');
    }
  }

  if (state.selectedMode === 'combined_4v4') {
    for (const team of ['blue', 'red']) {
      const c = getCombinedTeamCategoryCounts(team);
      for (const cat of ['plane', 'heli', 'ground', 'sea']) {
        if (c[cat] < 1) spawnCombinedAICategory(cat, team, 1);
      }
    }
    if (state.match.blueScore >= 16) endMatch(true, `Blue Combined 4v4 Squad won (${state.match.blueScore} - ${state.match.redScore})!`);
    else if (state.match.redScore >= 16) endMatch(false, `Red Combined 4v4 Squad won (${state.match.redScore} - ${state.match.blueScore}).`);
  } else if (state.selectedMode === 'combined_8v8') {
    for (const team of ['blue', 'red']) {
      const c = getCombinedTeamCategoryCounts(team);
      for (const cat of ['plane', 'heli', 'ground', 'sea']) {
        if (c[cat] < 2) spawnCombinedAICategory(cat, team, c[cat] + 1);
      }
    }
    if (state.match.blueScore >= 25) endMatch(true, `Blue 8v8 Combined Arms Victory (${state.match.blueScore} - ${state.match.redScore})!`);
    else if (state.match.redScore >= 25) endMatch(false, `Red 8v8 Combined Arms Victory (${state.match.redScore} - ${state.match.blueScore}).`);
  } else if (state.selectedMode === 'combined_no_sea') {
    for (const team of ['blue', 'red']) {
      const c = getCombinedTeamCategoryCounts(team);
      for (const cat of ['plane', 'heli', 'ground']) {
        if (c[cat] < 2) spawnCombinedAICategory(cat, team, c[cat] + 1);
      }
    }
    if (state.match.blueScore >= 20) endMatch(true, `Blue Air+Heli+Ground Victory (${state.match.blueScore} - ${state.match.redScore})!`);
    else if (state.match.redScore >= 20) endMatch(false, `Red Air+Heli+Ground Victory (${state.match.redScore} - ${state.match.blueScore}).`);
  } else if (state.selectedMode === 'combined_ffa') {
    const aiTotal =
      state.planes.filter((p) => !p.isPlayer && p.alive).length +
      state.helicopters.filter((h) => !h.isPlayer && h.alive).length +
      state.tanks.filter((t) => !t.isPlayer && t.alive).length +
      state.ships.filter((s) => !s.isPlayer && s.alive).length;
    if (aiTotal < 8) {
      const cats = ['plane', 'heli', 'ground', 'sea'];
      const pals = ['red', 'emerald', 'purple', 'gold', 'cyan', 'drone'];
      const idx = Math.floor(Math.random() * 4);
      spawnCombinedAICategory(cats[idx], `cffa_${state.nextEntityId}`, idx + 1, pals[Math.floor(Math.random() * pals.length)]);
    }
  } else if (state.selectedMode === 'combined_academy') {
    const pObj = state.playerPlane || state.playerHeli || state.playerTank || state.playerShip;
    if (state.match.academyStep === 1 && pObj && pObj.radarTarget && pObj.radarTarget.alive) {
      state.match.academyDoneTimer += dt;
      if (state.match.academyDoneTimer > 0.65) {
        state.match.academyDoneTimer = 0;
        audio.playRepairChime();
        setupCombinedAcademyStep(2);
      }
    } else if (state.match.academyStep === 2 && state.tanks.filter((t) => t.team === 'red' && t.alive).length === 0) {
      audio.playRepairChime();
      setupCombinedAcademyStep(3);
    } else if (state.match.academyStep === 3 && state.helicopters.filter((h) => h.team === 'red' && h.alive).length === 0) {
      audio.playRepairChime();
      setupCombinedAcademyStep(4);
    } else if (state.match.academyStep === 4 && state.ships.filter((s) => s.team === 'red' && s.alive).length === 0) {
      endMatch(true, 'Congratulations! You graduated from Combined Arms Command Academy!');
    }
  }
}

export function updateCombinedCamera(dt) {
  const focus = state.activeGuidedMissile && state.activeGuidedMissile.life > 0
    ? state.activeGuidedMissile
    : (state.activeDrone && state.activeDrone.alive
      ? state.activeDrone
      : (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned
        ? state.playerPlane
        : (state.playerHeli && state.playerHeli.alive
          ? state.playerHeli
          : (state.playerTank && state.playerTank.alive
            ? state.playerTank
            : (state.playerShip && state.playerShip.alive
              ? state.playerShip
              : (state.planes[0] || state.helicopters[0] || state.tanks[0] || state.ships[0] || { x: 8000, y: GROUND_BASE_Y - 500 }))))));

  if (focus === state.activeGuidedMissile && focus && focus.type === 'SUBORBITAL_MSL') {
    state.cam.targetX = focus.x + Math.cos(focus.angle) * 140;
    state.cam.targetY = focus.suborbitalPhase === 'TERMINAL' ? (focus.y + 135) : (focus.y - 35);
  } else {
    state.cam.targetX = focus.x + (focus.facing || 1) * 160;
    state.cam.targetY = focus.y - 80;
  }
  const halfW = state.screenW / 2;
  const halfH = state.screenH / 2;
  const limitW = isCombinedNoSeaMode() ? WORLD_W : WORLD_W;
  state.cam.targetX = clamp(state.cam.targetX, halfW, Math.max(halfW, limitW - halfW));
  state.cam.targetY = clamp(state.cam.targetY, halfH, Math.max(halfH, WORLD_H - halfH));
  state.cam.x += (state.cam.targetX - state.cam.x) * Math.min(1, 6.2 * dt);
  state.cam.y += (state.cam.targetY - state.cam.y) * Math.min(1, 6.2 * dt);
  if (state.cam.shake > 0) state.cam.shake = Math.max(0, state.cam.shake - 28 * dt);
}

export function renderCombinedWorld(dt) {
  const skyCtx = state.skyCtx;
  const { screenW, screenH, cam } = state;
  const noSea = isCombinedNoSeaMode();

  const viewX = Math.round(cam.x - screenW / 2 + (cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0));
  const viewY = Math.round(cam.y - screenH / 2 + (cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0));

  renderSkyBackdrop(skyCtx, screenW, screenH, 'combined', viewY);

  skyCtx.save();
  skyCtx.translate(-viewX, -viewY);

  // Sun, Parallax Mountains & Clouds (CLASSIC / HIGH / ULTRA)
  renderCelestialSun(skyCtx, viewX, viewY, screenW, screenH, state.match.timeSec);
  renderAtmosphericMountains(skyCtx, viewX, viewY, screenW, GROUND_BASE_Y, { isSea: false, warmCanyon: false });
  renderClouds(skyCtx, CLOUDS, viewX, screenW, dt);

  // Ocean Sector (x >= COMBINED_COAST_X) when sea is active!
  if (!noSea) {
    renderWaterSurface(skyCtx, viewX, screenW, SEA_SURFACE_Y, SEA_FLOOR_Y, state.match.timeSec, {
      xStart: COMBINED_COAST_X - 80,
      width: WORLD_W - COMBINED_COAST_X + 400
    });
  }

  // Rough Land Sector (0 .. COMBINED_COAST_X, or full WORLD_W in combined_no_sea)
  const landMaxX = noSea ? WORLD_W : COMBINED_COAST_X;
  const startX = Math.max(0, Math.floor(viewX / 8) * 8 - 16);
  const endX = Math.min(landMaxX, Math.ceil((viewX + screenW) / 8) * 8 + 16);
  if (startX < endX) {
    skyCtx.fillStyle = '#3b2f26';
    skyCtx.beginPath();
    skyCtx.moveTo(startX, WORLD_H);
    for (let x = startX; x <= endX; x += 8) skyCtx.lineTo(x, groundTerrainHeights[x]);
    skyCtx.lineTo(endX, WORLD_H);
    skyCtx.closePath();
    skyCtx.fill();
    for (let x = startX; x < endX; x += 8) {
      const ty = groundTerrainHeights[x];
      skyCtx.fillStyle = '#65a30d';
      skyCtx.fillRect(x, ty, 9, 9);
      skyCtx.fillStyle = '#84cc16';
      skyCtx.fillRect(x, ty, 9, 3);
    }
    renderTerrainShadingOverlay(skyCtx, groundTerrainHeights, startX, endX, Infinity, 'combined');
  }

  drawAirbase(GROUND_BLUE_BASE);

  const combinedSurfYShadow = (wx) => (!noSea && wx >= COMBINED_COAST_X) ? SEA_SURFACE_Y : groundTerrainHeights[Math.round(clamp(wx, 0, groundTerrainHeights.length - 1))];
  renderEntityShadowsAndReflections(skyCtx, {
    planes: state.planes,
    ships: state.ships,
    tanks: state.tanks,
    helicopters: state.helicopters,
    groundTargets: state.groundTargets,
    surfaceYFn: combinedSurfYShadow,
    waterY: noSea ? null : SEA_SURFACE_Y,
    timeSec: state.match.timeSec
  });

  // Ships & Submarines
  for (const s of state.ships) {
    if (!s.alive) continue;
    const key = s.isDrone ? 'drone' : (s.paletteKey || (SHIP_SPRITE_CACHE[s.def.id][s.team] ? s.team : 'red'));
    const sp = SHIP_SPRITE_CACHE[s.def.id] && SHIP_SPRITE_CACHE[s.def.id][key];
    skyCtx.save();
    skyCtx.translate(Math.round(s.x), Math.round(s.y - s.hullH * 0.36));
    skyCtx.scale(s.facing, 1);
    if (sp) skyCtx.drawImage(sp, -Math.round(s.hullW * 0.5), -Math.round(s.hullH * 0.5), s.hullW, s.hullH);
    skyCtx.restore();
  }

  // Tanks, AA & Artillery
  for (const t of state.tanks) {
    if (!t.alive) continue;
    const key = t.isDrone ? 'drone' : (t.paletteKey || (TANK_SPRITE_CACHE[t.def.id][t.team] ? t.team : 'red'));
    const sp = TANK_SPRITE_CACHE[t.def.id] && TANK_SPRITE_CACHE[t.def.id][key];
    skyCtx.save();
    skyCtx.translate(Math.round(t.x), Math.round(t.y - t.hullH * 0.44));
    skyCtx.rotate(t.slope || 0);
    skyCtx.scale(t.facing, 1);
    if (sp) skyCtx.drawImage(sp, -Math.round(t.hullW * 0.5), -Math.round(t.hullH * 0.5), t.hullW, t.hullH);
    skyCtx.restore();
  }

  // Aircraft
  for (const p of state.planes) {
    if (!p.alive) continue;
    const key = p.paletteKey || (SPRITE_CACHE[p.def.id] && SPRITE_CACHE[p.def.id][p.team] ? p.team : 'red');
    const sp = SPRITE_CACHE[p.def.id] && SPRITE_CACHE[p.def.id][key];
    skyCtx.save();
    skyCtx.translate(Math.round(p.x), Math.round(p.y));
    skyCtx.rotate(p.angle);
    skyCtx.scale(1, p.upright);
    if (sp) skyCtx.drawImage(sp, -Math.round(sp.width * 1.4), -Math.round(sp.height * 1.5), sp.width * 3, sp.height * 3);
    skyCtx.restore();
  }

  // Helicopters & Drones
  renderHelicopters(skyCtx);
  renderDrones(skyCtx);

  // Projectiles, Missiles, Shells, Torpedoes & Particles (including Artillery Shockwaves!)
  for (const pt of state.particles) {
    const a = clamp(pt.life / pt.maxLife, 0, 1);
    if (pt.isShockwave) {
      const rad = Math.max(8, Math.round((1 - a) * (pt.maxRadius || 180)));
      skyCtx.save();
      skyCtx.globalAlpha = a * 0.9;
      skyCtx.strokeStyle = pt.color || '#fb923c';
      skyCtx.lineWidth = Math.max(2, Math.round(6 * a));
      skyCtx.beginPath();
      skyCtx.arc(Math.round(pt.x), Math.round(pt.y), rad, 0, Math.PI * 2);
      skyCtx.stroke();
      skyCtx.restore();
      continue;
    }
    skyCtx.globalAlpha = a;
    skyCtx.fillStyle = pt.color;
    skyCtx.fillRect(Math.round(pt.x - pt.size / 2), Math.round(pt.y - pt.size / 2), Math.max(2, Math.round(pt.size)), Math.max(2, Math.round(pt.size)));
  }
  skyCtx.globalAlpha = 1;
  for (const sh of state.shells) {
    skyCtx.fillStyle = '#fb923c';
    skyCtx.fillRect(Math.round(sh.x - 3), Math.round(sh.y - 3), 6, 6);
  }
  for (const b of state.bullets) {
    skyCtx.strokeStyle = b.team === 'blue' ? '#fde047' : '#fb7185';
    skyCtx.lineWidth = 2.5;
    skyCtx.beginPath();
    skyCtx.moveTo(b.x, b.y);
    skyCtx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022);
    skyCtx.stroke();
  }
  const combinedSurfY = (wx) => (!noSea && wx >= COMBINED_COAST_X) ? SEA_SURFACE_Y : groundTerrainHeights[Math.round(clamp(wx, 0, groundTerrainHeights.length - 1))];
  for (const m of state.missiles) {
    skyCtx.save();
    skyCtx.translate(Math.round(m.x), Math.round(m.y));
    skyCtx.rotate(m.angle);
    if (m.type === 'SUBORBITAL_MSL') {
      const isBoost = m.suborbitalPhase === 'BOOST';
      skyCtx.fillStyle = isBoost ? '#f97316' : '#fde047';
      skyCtx.fillRect(isBoost ? -28 : -20, -3, isBoost ? 14 : 8, 6);
      skyCtx.fillStyle = '#f8fafc';
      skyCtx.fillRect(-14, -3, 24, 6);
      skyCtx.fillStyle = isBoost ? '#ef4444' : '#fb923c';
      skyCtx.fillRect(9, -3, 7, 6);
    } else {
      skyCtx.fillStyle = '#f8fafc';
      skyCtx.fillRect(-8, -2, 16, 4);
      skyCtx.fillStyle = m.type === 'TV_MSL' ? '#22d3ee' : '#ef4444';
      skyCtx.fillRect(5, -2, 4, 4);
    }
    skyCtx.restore();
    if (m.type === 'SUBORBITAL_MSL' && m.isPlayerGuided) {
      drawSuborbitalImpactGuide(skyCtx, m, combinedSurfY, WORLD_W);
    }
  }

  renderDynamicWorldLighting(skyCtx, viewX, viewY, screenW, screenH);

  // Active Player Tactical Reticle
  if (state.gameState === 'PLAYING') {
    if (state.playerTank && state.playerTank.alive) drawTankBallisticReticle(skyCtx, state.playerTank, viewX, viewY);
    else if (state.playerShip && state.playerShip.alive && !state.playerShip.isSubmarine) drawShipBallisticReticle(skyCtx, state.playerShip, viewX, viewY);
    else if (state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) drawWorldAvionicsReticles(state.playerPlane, viewX, viewY);
  }

  skyCtx.restore();
  renderScreenPostFX(skyCtx, screenW, screenH, state.match.timeSec, 'combined');
  drawGuidedMissileOverlay(skyCtx, screenW, screenH);
  void CARRIER_BLUE;
  void drawAircraftCarrier;
  void PX_TO_M;
}
