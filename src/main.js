// Main animation loop and bootstrap entrypoint for Bit Thunder v2.
import { clamp } from './constants.js';
import { audio } from './audio.js';
import { compilePlaneSprites, initClouds } from './sprites.js';
import { state, initCanvases, resizeCanvases } from './state.js';
import { startMenuBackgroundBattle, maintainSquadronSpawns } from './scenarios.js';
import { updatePlanes, updatePilots, updateProjectilesAndMissiles } from './physics.js';
import { updateCamera, renderWorld } from './renderer.js';
import { renderPlaneCards, renderRadarAndRWR, updateFlightHUD } from './hud.js';
import { bindInputs } from './input.js';

let lastTimestamp = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
let initialized = false;

export function stepFrame(dt) {
  if (!state.isPausedForHelp) {
    state.match.timeSec += dt;
    maintainSquadronSpawns(dt);
    updatePlanes(dt);
    updatePilots(dt);
    updateProjectilesAndMissiles(dt);
    updateCamera(dt);
    renderWorld(dt);
  } else {
    audio.updateContinuous(false, 0, true, 0, 0, dt, state.match.timeSec);
    renderWorld(0);
  }

  renderRadarAndRWR(state.isPausedForHelp ? 0 : dt);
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
    renderPlaneCards();
    startMenuBackgroundBattle();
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
