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
import { renderModeGrid, renderPlaneCards, updateMenuTextForTheater, syncMobileControlsUI, ALL_GAME_MODES } from './hud.js';
import {
  MAX_LOBBY_PLAYERS,
  getActiveLobby,
  createLobby,
  joinLobbyByCode,
  addLobbyMember,
  removeLobbyMember,
  toggleMemberTeam,
  setLobbyTeamMode,
  setLobbyMode,
  setLobbyVisibility,
  getPublicLobbies,
  fetchPublicLobbiesFromServer,
  quickPlayMatchmaking,
  buildInviteShareLink,
  syncLobbyToServer,
  launchLobbyMatch
} from './multiplayer.js';

export function toggleMobileControls() {
  state.mobileControlsForced = !state.mobileControlsForced;
  syncMobileControlsUI();
  audio.init();
  audio.beep(720, 0.05, 0.04, 'square');
}

export function renderLobbyModalUI(statusMsg = '') {
  if (typeof document === 'undefined') return;
  const lobby = getActiveLobby() || createLobby({ hostName: 'CAPTAIN-1', modeId: state.selectedMode });
  const codeEl = document.getElementById('lobby-code-display');
  const visBadge = document.getElementById('lobby-visibility-badge');
  const linkEl = document.getElementById('lobby-invite-link');
  const slotEl = document.getElementById('lobby-slot-count');
  const rosterEl = document.getElementById('lobby-roster-list');
  const publicListEl = document.getElementById('lobby-public-list');
  const modeSel = document.getElementById('lobby-mode-select');
  const btnPublic = document.getElementById('btn-lobby-public');
  const btnPrivate = document.getElementById('btn-lobby-private');
  const btnTeams = document.getElementById('btn-lobby-teams');
  const btnFfa = document.getElementById('btn-lobby-ffa');
  const msgEl = document.getElementById('lobby-status-msg');

  const isPublic = lobby.visibility !== 'PRIVATE';
  if (codeEl) codeEl.textContent = lobby.code;
  if (visBadge) {
    visBadge.textContent = isPublic ? '🌐 PUBLIC' : '🔒 PRIVATE';
    visBadge.className = isPublic
      ? 'text-[9px] font-pixel px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950'
      : 'text-[9px] font-pixel px-1.5 py-0.5 rounded bg-amber-500 text-slate-950';
  }
  if (linkEl) linkEl.textContent = buildInviteShareLink(lobby);
  if (slotEl) slotEl.textContent = `${lobby.players.length} / ${MAX_LOBBY_PLAYERS} PLAYERS`;
  if (msgEl) msgEl.textContent = statusMsg;

  if (btnPublic && btnPrivate) {
    btnPublic.className = `btn-retro text-[10px] font-pixel px-2.5 py-1.5 rounded ${isPublic ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`;
    btnPrivate.className = `btn-retro text-[10px] font-pixel px-2.5 py-1.5 rounded ${!isPublic ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`;
  }

  if (btnTeams && btnFfa) {
    btnTeams.className = `btn-retro text-[10px] font-pixel px-2.5 py-1.5 rounded ${lobby.teamMode === 'TEAMS' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`;
    btnFfa.className = `btn-retro text-[10px] font-pixel px-2.5 py-1.5 rounded ${lobby.teamMode === 'FFA' ? 'bg-purple-500 text-white' : 'bg-slate-800 text-slate-300'}`;
  }

  if (modeSel) {
    if (modeSel.children.length === 0) {
      ALL_GAME_MODES.forEach((m) => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `[${m.theater}] ${m.title}`;
        modeSel.appendChild(opt);
      });
    }
    modeSel.value = lobby.modeId;
  }

  if (publicListEl) {
    publicListEl.innerHTML = '';
    const pubLobbies = getPublicLobbies({ joinableOnly: false });
    if (pubLobbies.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'col-span-full text-slate-400 text-[10px] bg-slate-950/70 border border-slate-800 rounded px-2.5 py-1.5';
      empty.textContent = 'No open Public lobbies listed yet — switch your party to PUBLIC or click ⚡ QUICK PLAY to drop into a random public match!';
      publicListEl.appendChild(empty);
    } else {
      pubLobbies.forEach((pl) => {
        const row = document.createElement('div');
        const isCurrent = pl.code === lobby.code;
        row.className = `bg-slate-950/90 border ${isCurrent ? 'border-emerald-400' : 'border-slate-700'} rounded px-2 py-1.5 flex items-center justify-between gap-2`;
        const isFull = pl.players.length >= MAX_LOBBY_PLAYERS;
        row.innerHTML = `
          <div class="truncate">
            <span class="font-pixel text-[9px] text-amber-300">${pl.code}</span>
            <span class="text-emerald-300 ml-1">[${pl.theater}]</span>
            <span class="text-slate-300 ml-1">${pl.modeId}</span>
            <span class="text-slate-400 ml-1">(${pl.players.length}/${MAX_LOBBY_PLAYERS})</span>
          </div>
          ${isCurrent
            ? '<span class="text-[9px] font-pixel text-emerald-300 shrink-0">ACTIVE</span>'
            : `<button data-join-pub="${pl.code}" ${isFull ? 'disabled' : ''} class="${isFull ? 'bg-slate-800 text-slate-500' : 'bg-sky-600 text-white cursor-pointer'} text-[9px] font-pixel px-2 py-0.5 rounded shrink-0">${isFull ? 'FULL' : 'JOIN'}</button>`}
        `;
        row.addEventListener('click', (ev) => {
          const target = ev.target;
          if (!target || !target.dataset || !target.dataset.joinPub) return;
          const nameInput = document.getElementById('lobby-name-input');
          const res = joinLobbyByCode(target.dataset.joinPub, nameInput ? nameInput.value : 'WINGMAN');
          renderLobbyModalUI(res.ok ? `JOINED PUBLIC LOBBY ${res.lobby.code}!` : res.error);
        });
        publicListEl.appendChild(row);
      });
    }
  }

  if (rosterEl) {
    rosterEl.innerHTML = '';
    lobby.players.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'bg-slate-950/90 border border-slate-700 rounded px-2.5 py-1.5 flex items-center justify-between gap-2';
      const badgeCol = p.team === 'blue' ? 'bg-sky-600 text-white' : (p.team === 'red' ? 'bg-rose-600 text-white' : 'bg-purple-600 text-white');
      row.innerHTML = `
        <div class="truncate">
          <span class="font-bold text-white">${p.name}</span>
          ${p.isHost ? '<span class="text-[9px] text-amber-300 ml-1">HOST</span>' : (p.isBot ? '<span class="text-[9px] text-slate-400 ml-1">BOT</span>' : '')}
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button data-swap="${p.id}" class="${badgeCol} text-[9px] font-pixel px-2 py-0.5 rounded cursor-pointer">${p.team.toUpperCase()}</button>
          ${!p.isHost ? `<button data-kick="${p.id}" class="bg-slate-800 text-rose-300 text-[10px] font-bold px-1.5 py-0.5 rounded cursor-pointer">×</button>` : ''}
        </div>
      `;
      row.addEventListener('click', (ev) => {
        const target = ev.target;
        if (!target || !target.dataset) return;
        if (target.dataset.swap) {
          toggleMemberTeam(lobby, target.dataset.swap);
          renderLobbyModalUI('TEAM UPDATED!');
        } else if (target.dataset.kick) {
          removeLobbyMember(lobby, target.dataset.kick);
          renderLobbyModalUI('PLAYER REMOVED');
        }
      });
      rosterEl.appendChild(row);
    });
  }
}

export async function runQuickPlayMatch() {
  audio.init();
  audio.beep(880, 0.08, 0.05, 'square');
  const nameInput = document.getElementById('lobby-name-input');
  const playerName = (nameInput && nameInput.value) ? nameInput.value : 'CAPTAIN-1';
  const current = getActiveLobby();
  const res = await quickPlayMatchmaking({
    playerName,
    excludeCode: current ? current.code : null,
    autoCreatePublic: true
  });
  if (!res.ok || !res.lobby) {
    renderLobbyModalUI(res.error || 'NO PUBLIC LOBBIES AVAILABLE');
    return false;
  }
  toggleLobbyModal(false);
  launchLobbyMatch(res.lobby, () => {
    renderModeGrid();
    renderPlaneCards();
    updateMenuTextForTheater();
    startActiveMission();
  });
  return true;
}

export function toggleLobbyModal(forceOpen = null) {
  const modal = document.getElementById('lobby-modal');
  if (!modal) return;
  const willOpen = forceOpen !== null ? forceOpen : modal.classList.contains('hidden');
  if (willOpen) {
    modal.classList.remove('hidden');
    if (!getActiveLobby()) createLobby({ hostName: 'CAPTAIN-1', modeId: state.selectedMode, visibility: 'PUBLIC' });
    renderLobbyModalUI();
    fetchPublicLobbiesFromServer().then((r) => {
      if (r.synced && !modal.classList.contains('hidden')) renderLobbyModalUI();
    });
  } else {
    modal.classList.add('hidden');
  }
}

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
  const btnHeli = document.getElementById('btn-theater-heli');
  const btnCombined = document.getElementById('btn-theater-combined');
  if (btnAir) btnAir.addEventListener('click', () => { audio.init(); audio.beep(780, 0.06, 0.05, 'square'); setTheater('AIR'); });
  if (btnSea) btnSea.addEventListener('click', () => { audio.init(); audio.beep(520, 0.08, 0.05, 'triangle'); setTheater('SEA'); });
  if (btnGround) btnGround.addEventListener('click', () => { audio.init(); audio.beep(420, 0.08, 0.05, 'sawtooth'); setTheater('GROUND'); });
  if (btnHeli) btnHeli.addEventListener('click', () => { audio.init(); audio.beep(640, 0.08, 0.05, 'triangle'); setTheater('HELI'); });
  if (btnCombined) btnCombined.addEventListener('click', () => { audio.init(); audio.beep(880, 0.08, 0.05, 'square'); setTheater('COMBINED'); });

  // Artillery & Submarine Toggles + Combined Category Tabs
  const btnArty = document.getElementById('btn-toggle-artillery');
  if (btnArty) {
    btnArty.addEventListener('click', () => {
      state.artilleryEnabled = !state.artilleryEnabled;
      audio.init(); audio.beep(660, 0.05, 0.04, 'square');
      updateMenuTextForTheater();
      renderPlaneCards();
    });
  }
  const btnSub = document.getElementById('btn-toggle-submarines');
  if (btnSub) {
    btnSub.addEventListener('click', () => {
      state.submarinesEnabled = !state.submarinesEnabled;
      audio.init(); audio.beep(560, 0.05, 0.04, 'triangle');
      updateMenuTextForTheater();
      renderPlaneCards();
    });
  }
  ['plane', 'heli', 'ground', 'sea'].forEach((cat) => {
    const el = document.getElementById(`btn-cat-${cat}`);
    if (el) {
      el.addEventListener('click', () => {
        state.selectedCombinedCat = cat;
        audio.init(); audio.beep(720, 0.05, 0.04, 'square');
        updateMenuTextForTheater();
        renderPlaneCards();
      });
    }
  });

  // Mobile Controls Toggle Buttons
  const btnMenuMobile = document.getElementById('btn-menu-mobile');
  const btnHudMobile = document.getElementById('btn-hud-mobile');
  if (btnMenuMobile) btnMenuMobile.addEventListener('click', toggleMobileControls);
  if (btnHudMobile) btnHudMobile.addEventListener('click', toggleMobileControls);

  // 8-Player Multiplayer Party Lobby & Quick Play Bindings
  const btnMenuQuickPlay = document.getElementById('btn-menu-quickplay');
  const btnMp = document.getElementById('btn-menu-multiplayer');
  const btnCloseLobby = document.getElementById('btn-close-lobby');
  const btnLobbyNew = document.getElementById('btn-lobby-new');
  const btnLobbySync = document.getElementById('btn-lobby-sync');
  const btnLobbyJoin = document.getElementById('btn-lobby-join');
  const btnLobbyAdd = document.getElementById('btn-lobby-add');
  const btnLobbyPublic = document.getElementById('btn-lobby-public');
  const btnLobbyPrivate = document.getElementById('btn-lobby-private');
  const btnLobbyQuickPlay = document.getElementById('btn-lobby-quickplay');
  const btnLobbyTeams = document.getElementById('btn-lobby-teams');
  const btnLobbyFfa = document.getElementById('btn-lobby-ffa');
  const btnLobbyLaunch = document.getElementById('btn-lobby-launch');
  const lobbyModeSel = document.getElementById('lobby-mode-select');

  if (btnMenuQuickPlay) btnMenuQuickPlay.addEventListener('click', () => { runQuickPlayMatch(); });
  if (btnLobbyQuickPlay) btnLobbyQuickPlay.addEventListener('click', () => { runQuickPlayMatch(); });
  if (btnMp) btnMp.addEventListener('click', () => toggleLobbyModal(true));
  if (btnCloseLobby) btnCloseLobby.addEventListener('click', () => toggleLobbyModal(false));
  if (btnLobbyNew) {
    btnLobbyNew.addEventListener('click', () => {
      const nameInput = document.getElementById('lobby-name-input');
      const prev = getActiveLobby();
      const vis = prev ? prev.visibility : 'PUBLIC';
      createLobby({ hostName: nameInput ? nameInput.value : 'CAPTAIN-1', modeId: state.selectedMode, visibility: vis });
      renderLobbyModalUI(`NEW ${vis} PARTY CREATED! SHARE YOUR INVITE CODE.`);
    });
  }
  if (btnLobbySync) {
    btnLobbySync.addEventListener('click', async () => {
      const res = await syncLobbyToServer();
      renderLobbyModalUI(res.synced ? 'PARTY SYNCED WITH SERVER (/api/lobbies)!' : 'LOCAL PARTY MODE ACTIVE (DEPLOY TO SERVER FOR ONLINE SYNC)');
    });
  }
  if (btnLobbyPublic) {
    btnLobbyPublic.addEventListener('click', () => {
      const lobby = getActiveLobby() || createLobby({ modeId: state.selectedMode, visibility: 'PUBLIC' });
      setLobbyVisibility(lobby, 'PUBLIC');
      syncLobbyToServer(lobby).catch(() => {});
      renderLobbyModalUI('LOBBY SET TO 🌐 PUBLIC — OPEN TO QUICK PLAY & BROWSER!');
    });
  }
  if (btnLobbyPrivate) {
    btnLobbyPrivate.addEventListener('click', () => {
      const lobby = getActiveLobby() || createLobby({ modeId: state.selectedMode, visibility: 'PRIVATE' });
      setLobbyVisibility(lobby, 'PRIVATE');
      syncLobbyToServer(lobby).catch(() => {});
      renderLobbyModalUI('LOBBY SET TO 🔒 PRIVATE — INVITE CODE ONLY (HIDDEN FROM QUICK PLAY)');
    });
  }
  if (btnLobbyJoin) {
    btnLobbyJoin.addEventListener('click', () => {
      const codeInput = document.getElementById('lobby-join-input');
      const nameInput = document.getElementById('lobby-name-input');
      const res = joinLobbyByCode(codeInput ? codeInput.value : '', nameInput ? nameInput.value : 'WINGMAN');
      renderLobbyModalUI(res.ok ? `JOINED PARTY ${res.lobby.code}!` : res.error);
    });
  }
  if (btnLobbyAdd) {
    btnLobbyAdd.addEventListener('click', () => {
      const lobby = getActiveLobby() || createLobby();
      const res = addLobbyMember(lobby, `ALLY-${lobby.players.length + 1}`, true);
      renderLobbyModalUI(res.ok ? `ADDED ${res.player.name} (${lobby.players.length}/${MAX_LOBBY_PLAYERS})` : res.error);
    });
  }
  if (btnLobbyTeams) {
    btnLobbyTeams.addEventListener('click', () => {
      setLobbyTeamMode(getActiveLobby(), 'TEAMS');
      renderLobbyModalUI('CUSTOM TEAMS ENABLED — CLICK ANY BADGE TO SWAP BLUE/RED');
    });
  }
  if (btnLobbyFfa) {
    btnLobbyFfa.addEventListener('click', () => {
      setLobbyTeamMode(getActiveLobby(), 'FFA');
      renderLobbyModalUI('FREE-FOR-ALL ENABLED FOR ALL LOBBY PLAYERS!');
    });
  }
  if (lobbyModeSel) {
    lobbyModeSel.addEventListener('change', () => {
      setLobbyMode(getActiveLobby(), lobbyModeSel.value);
      renderLobbyModalUI(`MODE SET TO ${lobbyModeSel.value.toUpperCase()}`);
    });
  }
  if (btnLobbyLaunch) {
    btnLobbyLaunch.addEventListener('click', () => {
      toggleLobbyModal(false);
      launchLobbyMatch(getActiveLobby(), () => {
        renderModeGrid();
        renderPlaneCards();
        updateMenuTextForTheater();
        startActiveMission();
      });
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
    if (isHeliModeActive()) cycleHeliRadarMode();
    else if (isShipModeActive()) cycleShipRadarMode();
    else if (isTankModeActive()) cycleTankRadarMode();
    else cyclePlayerRadarMode();
  });
  document.getElementById('btn-radar-range').addEventListener('click', cycleRadarRange);
  document.getElementById('btn-radar-lock').addEventListener('click', () => {
    if (isHeliModeActive()) lockOrCycleHeliTarget(state.playerHeli);
    else if (isShipModeActive()) lockOrCycleShipTarget(state.playerShip);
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
  bindTapButton('t-lock', () => (isHeliModeActive() ? lockOrCycleHeliTarget(state.playerHeli) : (isShipModeActive() ? lockOrCycleShipTarget(state.playerShip) : (isTankModeActive() ? lockOrCycleTankTarget(state.playerTank) : lockOrCycleRadarTarget(state.playerPlane)))));
  bindTapButton('t-swap', () => (isHeliModeActive() ? swapHeliWeapon() : (isShipModeActive() ? swapShipWeapon() : swapPlayerWeapon())));
  bindTapButton('t-flare', () => (isHeliModeActive() ? deployHeliFlares(state.playerHeli) : (isShipModeActive() ? deployShipCountermeasures(state.playerShip) : (isTankModeActive() ? deployTankFlares(state.playerTank) : deployCountermeasures(state.playerPlane)))));
  bindTapButton('t-eject', () => ejectPilot(state.playerPlane));
  bindTapButton('t-msl', () => (isHeliModeActive() ? fireHeliMissile(state.playerHeli, null) : (isShipModeActive() ? fireShipSecondary(state.playerShip, null) : (isTankModeActive() ? fireTankATGM(state.playerTank) : fireMissile(state.playerPlane, null)))));
  bindTapButton('t-cram', () => { if (isShipModeActive()) toggleShipCRAM(state.playerShip); });
  bindTapButton('t-drone', () => { if (isShipModeActive()) launchOrToggleShipDrone(state.playerShip); else if (isTankModeActive()) launchTankAttackDrone(state.playerTank); });
  bindTapButton('t-order', () => { if (isShipModeActive()) cycleShipDroneOrder(state.playerShip); });
  bindTapButton('t-streak', () => { if (state.selectedMode === 'ground_killstreak') activateGroundKillstreak(null); });

  window.addEventListener('touchstart', () => {
    state.isTouchDevice = true;
    if (state.gameState === 'PLAYING') {
      document.getElementById('touch-ui').classList.remove('hidden');
    }
  }, { once: true, passive: true });
}
