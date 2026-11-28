// Keyboard, mouse, touch, and menu/HUD input bindings.
import { audio } from './audio.js';
import { state, resizeCanvases } from './state.js';
import { cyclePlayerRadarMode, cycleRadarRange, toggleSteerMode, swapPlayerWeapon } from './entities.js';
import { lockOrCycleRadarTarget } from './avionics.js';
import { fireMissile, deployCountermeasures, ejectPilot } from './weapons.js';
import { startMenuBackgroundBattle, startMission } from './scenarios.js';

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
    c: 'KeyC', C: 'KeyC', '/': 'Slash', '[': 'BracketLeft', ']': 'BracketRight'
  };
  return map[k] || '';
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
      startMenuBackgroundBattle();
    }
    return;
  }

  if (state.gameState !== 'PLAYING' || state.isPausedForHelp) return;

  if (code === 'KeyM') toggleSteerMode();
  else if (code === 'KeyR') lockOrCycleRadarTarget(state.playerPlane);
  else if (code === 'KeyV') cyclePlayerRadarMode();
  else if (code === 'Slash' || code === 'BracketLeft' || code === 'BracketRight') cycleRadarRange();
  else if (code === 'KeyQ') swapPlayerWeapon();
  else if (code === 'KeyX') fireMissile(state.playerPlane, null);
  else if (code === 'KeyZ') fireMissile(state.playerPlane, 'IR');
  else if (code === 'KeyE') fireMissile(state.playerPlane, 'SARH');
  else if (code === 'KeyF') deployCountermeasures(state.playerPlane);
  else if (code === 'KeyC') ejectPilot(state.playerPlane);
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
    state.touchState.up = state.touchState.down = state.touchState.ccw = state.touchState.cw = state.touchState.gun = false;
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
    startMenuBackgroundBattle();
  });

  document.getElementById('btn-launch').addEventListener('click', startMission);
  document.getElementById('btn-rematch').addEventListener('click', startMission);
  document.getElementById('btn-gameover-menu').addEventListener('click', startMenuBackgroundBattle);

  document.getElementById('btn-radar-mode').addEventListener('click', cyclePlayerRadarMode);
  document.getElementById('btn-radar-range').addEventListener('click', cycleRadarRange);
  document.getElementById('btn-radar-lock').addEventListener('click', () => lockOrCycleRadarTarget(state.playerPlane));

  document.querySelectorAll('#mode-grid .mode-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#mode-grid .mode-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.selectedMode = btn.dataset.mode;
      audio.init();
      audio.beep(720, 0.05, 0.04, 'square');
    });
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
  bindTapButton('t-lock', () => lockOrCycleRadarTarget(state.playerPlane));
  bindTapButton('t-swap', swapPlayerWeapon);
  bindTapButton('t-flare', () => deployCountermeasures(state.playerPlane));
  bindTapButton('t-eject', () => ejectPilot(state.playerPlane));
  bindTapButton('t-msl', () => fireMissile(state.playerPlane, null));

  window.addEventListener('touchstart', () => {
    state.isTouchDevice = true;
    if (state.gameState === 'PLAYING') {
      document.getElementById('touch-ui').classList.remove('hidden');
    }
  }, { once: true, passive: true });
}
