// Keyboard, mouse, touch, and menu/HUD input bindings.
import { audio } from './audio.js';
import { state, resizeCanvases } from './state.js';
import { cyclePlayerRadarMode, cycleRadarRange, toggleSteerMode, swapPlayerWeapon } from './entities.js';
import { lockOrCycleRadarTarget } from './avionics.js';
import { fireMissile, deployCountermeasures, ejectPilot } from './weapons.js';
import {
  cycleShipRadarMode,
  swapShipWeapon,
  toggleShipCRAM,
  lockOrCycleShipTarget,
  fireShipSecondary,
  deployShipCountermeasures,
  dropBomberBomb
} from './seaEntities.js';
import {
  cycleTankRadarMode,
  lockOrCycleTankTarget,
  fireTankATGM,
  deployTankFlares
} from './groundEntities.js';
import { isGroundStrikeMode, activateGroundKillstreak } from './groundCombat.js';
import {
  launchOrToggleShipDrone,
  cycleShipDroneOrder,
  launchTankAttackDrone,
  fireDroneMissile
} from './drones.js';
import {
  cycleHeliRadarMode,
  swapHeliWeapon,
  lockOrCycleHeliTarget,
  fireHeliMissile,
  deployHeliFlares
} from './helicopters.js';
import { setTheater, startActiveMenuBattle, startActiveMission } from './scenarios.js';

export function toggleHelpModal(forceOpen = null) {
  const modal = document.getElementById('help-modal');
  const willOpen = forceOpen !== null ? forceOpen : modal.classList.contains('hidden');
  if (willOpen) {
    modal.classList.remove('hidden');
    state.isPausedForHelp = true;
  } else {
    modal.classList.add('hidden');
    state.isPausedForHelp = false;
  }
}

export function toggleAudioLabel() {
  audio.init();
  const muted = audio.toggleMute();
  document.getElementById('menu-sfx-label').textContent = muted ? 'OFF' : 'ON';
  document.getElementById('btn-hud-sfx').textContent = muted ? 'SFX:OFF' : 'SFX';
}

export function getNormalizedKeyCode(e) {
  if (e.code) return e.code;
  const k = e.key || '';
  const map = {
    ArrowUp: 'ArrowUp', Up: 'ArrowUp', w: 'KeyW', W: 'KeyW',
    ArrowDown: 'ArrowDown', Down: 'ArrowDown', s: 'KeyS', S: 'KeyS',
    ArrowLeft: 'ArrowLeft', Left: 'ArrowLeft', a: 'KeyA', A: 'KeyA',
    ArrowRight: 'ArrowRight', Right: 'ArrowRight', d: 'KeyD', D: 'KeyD',
    ' ': 'Space', Spacebar: 'Space', Enter: 'Enter', Escape: 'Escape', Esc: 'Escape',
    h: 'KeyH', H: 'KeyH', m: 'KeyM', M: 'KeyM', r: 'KeyR', R: 'KeyR',
    v: 'KeyV', V: 'KeyV', q: 'KeyQ', Q: 'KeyQ', x: 'KeyX', X: 'KeyX',
    z: 'KeyZ', Z: 'KeyZ', e: 'KeyE', E: 'KeyE', f: 'KeyF', F: 'KeyF',
    c: 'KeyC', C: 'KeyC', g: 'KeyG', G: 'KeyG', b: 'KeyB', B: 'KeyB', t: 'KeyT', T: 'KeyT',
    u: 'KeyU', U: 'KeyU', i: 'KeyI', I: 'KeyI', k: 'KeyK', K: 'KeyK',
    '1': 'Digit1', '2': 'Digit2', '3': 'Digit3',
    '/': 'Slash', '[': 'BracketLeft', ']': 'BracketRight'
  };
  return map[k] || '';
}

function isHeliModeActive() {
  return Boolean(state.playerHeli && state.playerHeli.alive) || state.theater === 'HELI';
}

function isShipModeActive() {
  return (state.theater === 'SEA' && state.selectedMode !== 'sea_bomber') || (state.theater === 'COMBINED' && state.playerShip && state.playerShip.alive);
}

function isTankModeActive() {
  if (state.selectedMode === 'ground_killstreak' && state.killstreak.activeStreak) return false;
  return (state.theater === 'GROUND' && !isGroundStrikeMode()) || (state.theater === 'COMBINED' && state.playerTank && state.playerTank.alive);
}

export function handleKeyDown(e) {
  audio.init();
  const code = getNormalizedKeyCode(e);
  if (!code) return;
  state.keys[code] = true;

  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    if (state.gameState === 'PLAYING' && typeof e.preventDefault === 'function') e.preventDefault();
  }

  // Prevent OS key auto-repeat from rapidly double-toggling modal/cockpit switches
  if (e.repeat) return;

  if (code === 'KeyH') {
    toggleHelpModal();
    return;
  }
  if (code === 'Escape') {
    if (state.isPausedForHelp) {
      toggleHelpModal(false);
    } else if (state.gameState === 'PLAYING' || state.gameState === 'GAMEOVER') {
      audio.updateContinuous(false, 0, true, 0, 0, 0.016, state.match.timeSec);
      startActiveMenuBattle();
    }
    return;
  }

  if (state.gameState !== 'PLAYING' || state.isPausedForHelp) return;

  if (code === 'KeyM') {
    toggleSteerMode();
  } else if (code === 'Slash' || code === 'BracketLeft' || code === 'BracketRight') {
    cycleRadarRange();
  } else if (state.selectedMode === 'ground_killstreak' && (code === 'KeyK' || code === 'Digit1' || code === 'Digit2' || code === 'Digit3')) {
    const tier = code === 'Digit1' ? 'bomber' : (code === 'Digit2' ? 'a10' : (code === 'Digit3' ? 'heli' : null));
    activateGroundKillstreak(tier);
  } else if (isHeliModeActive()) {
    if (code === 'KeyR') lockOrCycleHeliTarget(state.playerHeli);
    else if (code === 'KeyV') cycleHeliRadarMode();
    else if (code === 'KeyQ') swapHeliWeapon();
    else if (code === 'KeyX') fireHeliMissile(state.playerHeli, null);
    else if (code === 'KeyE') fireHeliMissile(state.playerHeli, 'ATGM');
    else if (code === 'KeyZ') fireHeliMissile(state.playerHeli, 'IR');
    else if (code === 'KeyF') deployHeliFlares(state.playerHeli);
  } else if (isShipModeActive()) {
    if (code === 'KeyU') launchOrToggleShipDrone(state.playerShip);
    else if (code === 'KeyI') cycleShipDroneOrder(state.playerShip);
    else if (state.activeDrone && state.activeDrone.alive && state.activeDrone.manualControl && (code === 'KeyX' || code === 'KeyE')) {
      fireDroneMissile(state.activeDrone);
    } else if (code === 'KeyR') lockOrCycleShipTarget(state.playerShip);
    else if (code === 'KeyV') cycleShipRadarMode();
    else if (code === 'KeyQ') swapShipWeapon();
    else if (code === 'KeyX') fireShipSecondary(state.playerShip, null);
    else if (code === 'KeyE') fireShipSecondary(state.playerShip, 'ASM');
    else if (code === 'KeyZ') fireShipSecondary(state.playerShip, 'TORP');
    else if (code === 'KeyF') deployShipCountermeasures(state.playerShip);
    else if (code === 'KeyT') toggleShipCRAM(state.playerShip);
  } else if (isTankModeActive()) {
    if (code === 'KeyU') launchTankAttackDrone(state.playerTank);
    else if (code === 'KeyR') lockOrCycleTankTarget(state.playerTank);
    else if (code === 'KeyV') cycleTankRadarMode();
    else if (code === 'KeyX' || code === 'KeyE' || code === 'KeyZ') fireTankATGM(state.playerTank);
    else if (code === 'KeyF') deployTankFlares(state.playerTank);
  } else {
    const isBomberMode = state.selectedMode === 'sea_bomber' || isGroundStrikeMode();
    if (code === 'KeyR') lockOrCycleRadarTarget(state.playerPlane);
    else if (code === 'KeyV') cyclePlayerRadarMode();
    else if (code === 'KeyQ') swapPlayerWeapon();
    else if (code === 'KeyX') fireMissile(state.playerPlane, null);
    else if (code === 'KeyB') dropBomberBomb(state.playerPlane);
    else if (code === 'KeyZ') fireMissile(state.playerPlane, state.selectedMode === 'sea_bomber' ? 'TORP' : (isBomberMode ? 'BOMB' : 'IR'));
    else if (code === 'KeyE') fireMissile(state.playerPlane, state.selectedMode === 'sea_bomber' ? 'ASM' : 'SARH');
    else if (code === 'KeyF') deployCountermeasures(state.playerPlane);
    else if (code === 'KeyC') ejectPilot(state.playerPlane);
  }
}

export function bindInputs() {
  const unlockSafariAudio = () => audio.init();

  window.addEventListener('resize', resizeCanvases);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resizeCanvases);
  }

  window.addEventListener('pointerdown', unlockSafariAudio, { passive: true });
  window.addEventListener('mousedown', unlockSafariAudio, { passive: true });
  window.addEventListener('touchstart', unlockSafariAudio, { passive: true });

  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', (e) => {
    const code = getNormalizedKeyCode(e);
    if (code) state.keys[code] = false;
  });

  window.addEventListener('blur', () => {
    for (const k in state.keys) state.keys[k] = false;
    state.mouseState.down = false;
    state.touchState.up = state.touchState.down = state.touchState.ccw = state.touchState.cw = state.touchState.gun = state.touchState.gatling = false;
  });

  window.addEventListener('mousemove', (e) => {
    state.mouseState.clientX = e.clientX;
    state.mouseState.clientY = e.clientY;
  });
  state.skyCanvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) state.mouseState.down = true;
  });
  window.addEventListener('mouseup', () => {
    state.mouseState.down = false;
  });

  const btnAir = document.getElementById('btn-theater-air');
  const btnSea = document.getElementById('btn-theater-sea');
  const btnGround = document.getElementById('btn-theater-ground');
  if (btnAir) {
    btnAir.addEventListener('click', () => {
      audio.init();
      audio.beep(780, 0.06, 0.05, 'square');
      setTheater('AIR');
    });
  }
  if (btnSea) {
    btnSea.addEventListener('click', () => {
      audio.init();
      audio.beep(520, 0.08, 0.05, 'triangle');
      setTheater('SEA');
    });
  }
  if (btnGround) {
    btnGround.addEventListener('click', () => {
      audio.init();
      audio.beep(420, 0.08, 0.05, 'sawtooth');
      setTheater('GROUND');
    });
  }

  document.getElementById('btn-menu-audio').addEventListener('click', toggleAudioLabel);
  document.getElementById('btn-hud-sfx').addEventListener('click', toggleAudioLabel);
  document.getElementById('btn-menu-mouse').addEventListener('click', toggleSteerMode);
  document.getElementById('btn-hud-steer').addEventListener('click', toggleSteerMode);
  document.getElementById('btn-menu-help').addEventListener('click', () => toggleHelpModal(true));
  document.getElementById('btn-hud-help').addEventListener('click', () => toggleHelpModal(true));
  document.getElementById('btn-close-help').addEventListener('click', () => toggleHelpModal(false));
  document.getElementById('btn-help-ok').addEventListener('click', () => toggleHelpModal(false));

  document.getElementById('btn-hud-menu').addEventListener('click', () => {
    audio.updateContinuous(false, 0, true, 0, 0, 0.016, state.match.timeSec);
    startActiveMenuBattle();
  });

  document.getElementById('btn-launch').addEventListener('click', startActiveMission);
  document.getElementById('btn-rematch').addEventListener('click', startActiveMission);
  document.getElementById('btn-gameover-menu').addEventListener('click', startActiveMenuBattle);

  document.getElementById('btn-radar-mode').addEventListener('click', () => {
    if (isShipModeActive()) cycleShipRadarMode();
    else if (isTankModeActive()) cycleTankRadarMode();
    else cyclePlayerRadarMode();
  });
  document.getElementById('btn-radar-range').addEventListener('click', cycleRadarRange);
  document.getElementById('btn-radar-lock').addEventListener('click', () => {
    if (isShipModeActive()) lockOrCycleShipTarget(state.playerShip);
    else if (isTankModeActive()) lockOrCycleTankTarget(state.playerTank);
    else lockOrCycleRadarTarget(state.playerPlane);
  });

  function bindHoldButton(id, prop) {
    const el = document.getElementById(id);
    if (!el) return;
    const start = (ev) => {
      ev.preventDefault();
      unlockSafariAudio();
      state.isTouchDevice = true;
      state.touchState[prop] = true;
    };
    const end = (ev) => {
      ev.preventDefault();
      state.touchState[prop] = false;
    };
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', end, { passive: false });
    el.addEventListener('mousedown', start);
    el.addEventListener('mouseup', end);
    el.addEventListener('mouseleave', end);
  }

  bindHoldButton('t-up', 'up');
  bindHoldButton('t-down', 'down');
  bindHoldButton('t-ccw', 'ccw');
  bindHoldButton('t-cw', 'cw');
  bindHoldButton('t-gun', 'gun');
  bindHoldButton('t-ciws', 'gatling');

  const bindTapButton = (id, fn) => {
    const el = document.getElementById(id);
    if (!el) return;
    let lastTouchTime = 0;
    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      lastTouchTime = Date.now();
      unlockSafariAudio();
      fn();
    }, { passive: false });
    el.addEventListener('click', (e) => {
      e.preventDefault();
      if (Date.now() - lastTouchTime < 450) return;
      unlockSafariAudio();
      fn();
    });
  };
  bindTapButton('t-lock', () => (isShipModeActive() ? lockOrCycleShipTarget(state.playerShip) : (isTankModeActive() ? lockOrCycleTankTarget(state.playerTank) : lockOrCycleRadarTarget(state.playerPlane))));
  bindTapButton('t-swap', () => (isShipModeActive() ? swapShipWeapon() : swapPlayerWeapon()));
  bindTapButton('t-flare', () => (isShipModeActive() ? deployShipCountermeasures(state.playerShip) : (isTankModeActive() ? deployTankFlares(state.playerTank) : deployCountermeasures(state.playerPlane))));
  bindTapButton('t-eject', () => ejectPilot(state.playerPlane));
  bindTapButton('t-msl', () => (isShipModeActive() ? fireShipSecondary(state.playerShip, null) : (isTankModeActive() ? fireTankATGM(state.playerTank) : fireMissile(state.playerPlane, null))));
  bindTapButton('t-cram', () => { if (isShipModeActive()) toggleShipCRAM(state.playerShip); });

  window.addEventListener('touchstart', () => {
    state.isTouchDevice = true;
    if (state.gameState === 'PLAYING') {
      document.getElementById('touch-ui').classList.remove('hidden');
    }
  }, { once: true, passive: true });
}
