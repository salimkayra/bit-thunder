// Main animation loop and bootstrap entrypoint for Bit Thunder v2 (Air & Sea Theaters).
import { clamp } from './constants.js';
import { audio } from './audio.js';
import { compilePlaneSprites, initClouds } from './sprites.js';
import { state, initCanvases, resizeCanvases } from './state.js';
import { startActiveMenuBattle, maintainSquadronSpawns } from './scenarios.js';
import { maintainSeaSpawns } from './seaCombat.js';
import { maintainGroundSpawns } from './groundCombat.js';
import { updatePlanes, updatePilots, updateProjectilesAndMissiles } from './physics.js';
import { updateShips, updateSeaProjectiles } from './seaPhysics.js';
import { updateTanks, updateGroundTargets, updateGroundProjectiles } from './groundPhysics.js';
import { updateDrones } from './drones.js';
import { maintainHeliSpawns, updateHelicopters, updateHeliCamera, renderHeliWorld } from './helicopters.js';
import { maintainCombinedSpawns, updateCombinedCamera, renderCombinedWorld } from './combined.js';
import { updateCamera, renderWorld } from './renderer.js';
import { updateSeaCamera, renderSeaWorld } from './seaRenderer.js';
import { updateGroundCamera, renderGroundWorld } from './groundRenderer.js';
import { render3DWorld } from './renderer3d.js';
import { updateTrue3DWorld, render3DRadarAndRWR } from './world3d.js';
import { renderModeGrid, updateMenuTextForTheater, renderPlaneCards, renderRadarAndRWR, updateFlightHUD } from './hud.js';
import { bindInputs } from './input.js';

let lastTimestamp = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
let initialized = false;

function renderActiveWorld(dt) {
  if (state.viewMode === '2D_ULTRA' || state.viewMode === '3D') {
    render3DWorld(dt);
    return;
  }
  if (state.theater === 'SEA') renderSeaWorld(dt);
  else if (state.theater === 'GROUND') renderGroundWorld(dt);
  else if (state.theater === 'HELI') renderHeliWorld(dt);
  else if (state.theater === 'COMBINED') renderCombinedWorld(dt);
  else renderWorld(dt);
}

export function stepFrame(dt) {
  if (!state.isPausedForHelp) {
    state.match.timeSec += dt;
    if (state.viewMode === '3D') {
      // TRUE 3D MODE: Maintain theater spawns + full 3D movement, 3D mouse aiming, 3D ballistics & 3D LxWxH Radar!
      if (state.theater === 'SEA') maintainSeaSpawns(dt);
      else if (state.theater === 'COMBINED') maintainCombinedSpawns(dt);
      else if (state.theater === 'HELI') maintainHeliSpawns(dt);
      else if (state.theater === 'GROUND') maintainGroundSpawns(dt);
      else maintainSquadronSpawns(dt);
      updateTrue3DWorld(dt);
      render3DWorld(dt);
    } else if (state.theater === 'SEA') {
      maintainSeaSpawns(dt);
      updateShips(dt);
      updateDrones(dt);
      updatePlanes(dt);
      updatePilots(dt);
      updateProjectilesAndMissiles(dt);
      updateSeaProjectiles(dt);
      updateSeaCamera(dt);
      renderActiveWorld(dt);
    } else if (state.theater === 'COMBINED') {
      maintainCombinedSpawns(dt);
      updatePlanes(dt);
      updateHelicopters(dt);
      updateTanks(dt);
      updateShips(dt);
      updateDrones(dt);
      updateGroundTargets(dt);
      updatePilots(dt);
      updateProjectilesAndMissiles(dt);
      updateGroundProjectiles(dt);
      updateSeaProjectiles(dt);
      updateCombinedCamera(dt);
      renderActiveWorld(dt);
    } else if (state.theater === 'HELI') {
      maintainHeliSpawns(dt);
      updateHelicopters(dt);
      updateTanks(dt);
      updateGroundTargets(dt);
      updateProjectilesAndMissiles(dt);
      updateGroundProjectiles(dt);
      updateHeliCamera(dt);
      renderActiveWorld(dt);
    } else if (state.theater === 'GROUND') {
      maintainGroundSpawns(dt);
      updateTanks(dt);
      updateHelicopters(dt);
      updateDrones(dt);
      updateGroundTargets(dt);
      updatePlanes(dt);
      updatePilots(dt);
      updateProjectilesAndMissiles(dt);
      updateGroundProjectiles(dt);
      updateGroundCamera(dt);
      renderActiveWorld(dt);
    } else {
      maintainSquadronSpawns(dt);
      if (state.selectedMode === 'air_escort') {
        updateGroundTargets(dt);
        updateGroundProjectiles(dt);
      }
      updatePlanes(dt);
      updatePilots(dt);
      updateProjectilesAndMissiles(dt);
      updateCamera(dt);
      renderActiveWorld(dt);
    }
  } else {
    audio.updateContinuous(false, 0, true, 0, 0, dt, state.match.timeSec);
    renderActiveWorld(0);
  }

  if (state.viewMode === '3D') {
    render3DRadarAndRWR(state.isPausedForHelp ? 0 : dt);
  } else {
    renderRadarAndRWR(state.isPausedForHelp ? 0 : dt);
  }
  updateFlightHUD(state.isPausedForHelp ? 0 : dt);
}

export function gameLoop(now) {
  const curNow = now || (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const rawDt = (curNow - lastTimestamp) / 1000;
  lastTimestamp = curNow;
  const dt = clamp(rawDt || 0.016, 0.001, 0.05);

  stepFrame(dt);
  requestAnimationFrame(gameLoop);
}

export function initGame() {
  if (initialized) return;
  initialized = true;
  try {
    initCanvases();
    compilePlaneSprites();
    initClouds();
    bindInputs();
    resizeCanvases();
    renderModeGrid();
    updateMenuTextForTheater();
    renderPlaneCards();
    startActiveMenuBattle();
    lastTimestamp = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    requestAnimationFrame(gameLoop);
  } catch (err) {
    console.error('BIT THUNDER startup error:', err);
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('load', initGame);
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    initGame();
  }
}
