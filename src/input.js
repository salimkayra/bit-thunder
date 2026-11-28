// Keyboard, mouse, touch, and menu/HUD input bindings.
import { audio } from './audio.js';
import { state, resizeCanvases, TOKEN_COSTS, SEA_TOKEN_COSTS, setStrikeDifficulty, setGraphicsQuality, setViewMode, cycle3DCameraMode, setTrue3DView, cycleTrue3DView } from './state.js';
import { apply3DMouseDelta, toggle3DSniperZoom, adjust3DZoom, deploy3DFlares, fire3DPrimaryWeapon, fire3DMissile, drop3DBomb, fire3DTorpedo, lock3DTarget } from './world3d.js';
import { BOMBER_DEFS, SHIP_DEFS, SUBMARINE_DEFS } from './seaConstants.js';
import { TANK_DEFS, AA_VEHICLE_DEFS, HIMARS_DEFS, ARTILLERY_DEFS } from './groundConstants.js';
import { HELI_DEFS } from './heliConstants.js';
import { cyclePlayerRadarMode, cycleRadarRange, toggleSteerMode, swapPlayerWeapon, togglePlaneStealth } from './entities.js';
import { lockOrCycleRadarTarget } from './avionics.js';
import { fireMissile, deployCountermeasures, ejectPilot } from './weapons.js';
import {
  cycleShipRadarMode,
  swapShipWeapon,
  toggleShipCRAM,
  lockOrCycleShipTarget,
  fireShipSecondary,
  fireSuborbitalMissile,
  deployShipCountermeasures,
  dropBomberBomb,
  cycleTVMissileSpeed
} from './seaEntities.js';
import {
  cycleTankRadarMode,
  swapTankWeapon,
  lockOrCycleTankTarget,
  fireTankATGM,
  fireTankSecondary,
  deployTankFlares
} from './groundEntities.js';
import { isGroundStrikeMode, activateGroundKillstreak, switchGroundVehicle } from './groundCombat.js';
import { activateSeaTokenVehicle, switchSeaShip } from './seaCombat.js';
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

export function renderTokenMenuUI(statusMsg = '') {
  if (typeof document === 'undefined') return;
  const ks = state.killstreak;
  const isSea = state.selectedMode === 'sea_token_war';
  const balEl = document.getElementById('token-balance-display');
  const sec1Title = document.getElementById('token-section1-title');
  const sec2Title = document.getElementById('token-section2-title');
  const c1Title = document.getElementById('token-card1-title');
  const c1Cost = document.getElementById('token-card1-cost');
  const c1Desc = document.getElementById('token-card1-desc');
  const c2Title = document.getElementById('token-card2-title');
  const c2Cost = document.getElementById('token-card2-cost');
  const c2Desc = document.getElementById('token-card2-desc');
  const c3Title = document.getElementById('token-card3-title');
  const c3Cost = document.getElementById('token-card3-cost');
  const c3Desc = document.getElementById('token-card3-desc');
  const groundGrid = document.getElementById('token-ground-grid');
  const bomberSel = document.getElementById('token-bomber-select');
  const heliSel = document.getElementById('token-heli-select');
  const btnBomber = document.getElementById('btn-token-spawn-bomber');
  const btnA10 = document.getElementById('btn-token-spawn-a10');
  const btnHeli = document.getElementById('btn-token-spawn-heli');
  const btnReturn = document.getElementById('btn-token-return-tank');
  const statusEl = document.getElementById('token-menu-status');

  if (balEl) balEl.textContent = `🪙 ${ks.tokens} TKN`;
  if (statusEl) statusEl.textContent = statusMsg;

  if (isSea) {
    if (sec1Title) sec1Title.textContent = '1. SWITCH WARSHIP / SUBMARINE (FREE • 0 TOKENS)';
    if (sec2Title) sec2Title.textContent = '2. SPEND TOKENS FOR ELITE NAVAL UNITS';
    if (c1Title) c1Title.textContent = '✈ SEAPLANE';
    if (c1Cost) c1Cost.textContent = `${SEA_TOKEN_COSTS.seaplane} TKN`;
    if (c1Desc) c1Desc.textContent = '4x MK-48 Torpedoes • Dual Cannons • 2x Missiles • 10x Flares!';
    if (c2Title) c2Title.textContent = '🚢 INDEPENDENCE X';
    if (c2Cost) c2Cost.textContent = `${SEA_TOKEN_COSTS.independence_x} TKN`;
    if (c2Desc) c2Desc.textContent = 'Explosive Artillery Cannon • 10x Missiles • 8x Torpedoes • 3-Mode MQ-9 Reaper (Attack / Defend 5km / Artillery Call)!';
    if (c3Title) c3Title.textContent = '👻 SEA HAWK PLANE';
    if (c3Cost) c3Cost.textContent = `${SEA_TOKEN_COSTS.seahawk_plane} TKN`;
    if (c3Desc) c3Desc.textContent = '8x Fire-and-Forget Missiles • Radar Stealth Mode [T] • Heavy 25mm Cannon!';
    if (bomberSel) bomberSel.classList.add('hidden');
    if (heliSel) heliSel.classList.add('hidden');
    if (btnReturn) btnReturn.textContent = '⚓ RETURN TO WARSHIP (FREE)';
  } else {
    if (sec1Title) sec1Title.textContent = '1. SWITCH GROUND VEHICLE (FREE • 0 TOKENS)';
    if (sec2Title) sec2Title.textContent = '2. SPEND TOKENS FOR AIR SUPPORT';
    if (c1Title) c1Title.textContent = '✈ BOMBER';
    if (c1Cost) c1Cost.textContent = `${TOKEN_COSTS.bomber} TKN`;
    if (c1Desc) c1Desc.textContent = 'Heavy Laser-Guided Bombs (LGBs) + Flares.';
    if (c2Title) c2Title.textContent = '⚡ A-10C';
    if (c2Cost) c2Cost.textContent = `${TOKEN_COSTS.a10} TKN`;
    if (c2Desc) c2Desc.textContent = 'A-10C Warthog: GAU-8 30mm BRRRT + 8x LGBs + 4x IR!';
    if (c3Title) c3Title.textContent = '🚁 HELI';
    if (c3Cost) c3Cost.textContent = `${TOKEN_COSTS.heli} TKN`;
    if (c3Desc) c3Desc.textContent = 'Hover Gunship: Chain Gun + Hellfire ATGMs + Stingers.';
    if (bomberSel) bomberSel.classList.remove('hidden');
    if (heliSel) heliSel.classList.remove('hidden');
    if (btnReturn) btnReturn.textContent = '🛡 RETURN TO GROUND TANK (FREE)';
  }

  if (bomberSel && !isSea) {
    if (bomberSel.children.length === 0) {
      BOMBER_DEFS.forEach((b) => {
        const opt = document.createElement('option');
        opt.value = b.id;
        opt.textContent = b.name;
        bomberSel.appendChild(opt);
      });
    }
    bomberSel.value = state.selectedBomberId || BOMBER_DEFS[0].id;
  }

  if (heliSel && !isSea) {
    if (heliSel.children.length === 0) {
      HELI_DEFS.forEach((h) => {
        const opt = document.createElement('option');
        opt.value = h.id;
        opt.textContent = h.name;
        heliSel.appendChild(opt);
      });
    }
    heliSel.value = state.selectedHeliId || HELI_DEFS[0].id;
  }

  if (groundGrid) {
    groundGrid.innerHTML = '';
    if (isSea) {
      const pool = state.submarinesEnabled ? [...SHIP_DEFS, ...SUBMARINE_DEFS] : SHIP_DEFS;
      const activeShipId = (state.playerShip && state.playerShip.alive) ? state.playerShip.def.id : null;
      pool.forEach((def) => {
        const isCurrent = def.id === activeShipId;
        const btn = document.createElement('button');
        btn.className = `btn-retro text-left px-2 py-1.5 rounded border ${isCurrent ? 'bg-cyan-400 text-slate-950 border-white' : 'bg-slate-950/90 text-white border-slate-700 hover:border-cyan-400'}`;
        const tag = def.isSubmarine ? 'SUB' : 'SHIP';
        btn.innerHTML = `
          <div class="font-pixel text-[9px] truncate">${def.name}</div>
          <div class="text-[9px] ${isCurrent ? 'text-slate-900 font-bold' : 'text-cyan-300'}">${tag} • ${isCurrent ? 'ACTIVE' : 'FREE'}</div>
        `;
        btn.addEventListener('click', () => {
          audio.init();
          audio.beep(660, 0.06, 0.04, 'square');
          switchSeaShip(def.id);
          toggleTokenMenuModal(false);
        });
        groundGrid.appendChild(btn);
      });
    } else {
      const pool = state.artilleryEnabled
        ? [...TANK_DEFS, ...AA_VEHICLE_DEFS, ...HIMARS_DEFS, ...ARTILLERY_DEFS]
        : [...TANK_DEFS, ...AA_VEHICLE_DEFS, ...HIMARS_DEFS];
      const activeGroundId = (!ks.activeStreak && state.playerTank && state.playerTank.alive)
        ? state.playerTank.def.id
        : null;

      pool.forEach((def) => {
        const isCurrent = def.id === activeGroundId;
        const btn = document.createElement('button');
        btn.className = `btn-retro text-left px-2 py-1.5 rounded border ${isCurrent ? 'bg-sky-500 text-slate-950 border-white' : 'bg-slate-950/90 text-white border-slate-700 hover:border-sky-400'}`;
        const tag = def.isHimars ? 'HIMARS' : (def.isArtillery ? 'ARTY' : (def.isAA ? 'AA' : 'TANK'));
        btn.innerHTML = `
          <div class="font-pixel text-[9px] truncate">${def.name}</div>
          <div class="text-[9px] ${isCurrent ? 'text-slate-900 font-bold' : 'text-sky-300'}">${tag} • ${isCurrent ? 'ACTIVE' : 'FREE'}</div>
        `;
        btn.addEventListener('click', () => {
          audio.init();
          audio.beep(660, 0.06, 0.04, 'square');
          switchGroundVehicle(def.id);
          toggleTokenMenuModal(false);
        });
        groundGrid.appendChild(btn);
      });
    }
  }

  const cost1 = isSea ? SEA_TOKEN_COSTS.seaplane : TOKEN_COSTS.bomber;
  const cost2 = isSea ? SEA_TOKEN_COSTS.independence_x : TOKEN_COSTS.a10;
  const cost3 = isSea ? SEA_TOKEN_COSTS.seahawk_plane : TOKEN_COSTS.heli;
  const can1 = ks.tokens >= cost1;
  const can2 = ks.tokens >= cost2;
  const can3 = ks.tokens >= cost3;

  if (btnBomber) {
    btnBomber.textContent = can1
      ? (isSea ? `SPAWN SEAPLANE (${cost1}) [1]` : `SPAWN BOMBER (${cost1}) [1]`)
      : `NEED ${cost1 - ks.tokens} MORE TKN`;
    btnBomber.className = `btn-retro w-full font-pixel text-[9px] py-2 rounded ${can1 ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-400'}`;
  }
  if (btnA10) {
    btnA10.textContent = can2
      ? (isSea ? `SPAWN INDEPENDENCE X (${cost2}) [2]` : `SPAWN A-10 (${cost2}) [2]`)
      : `NEED ${cost2 - ks.tokens} MORE TKN`;
    btnA10.className = `btn-retro w-full font-pixel text-[9px] py-2 rounded ${can2 ? 'bg-orange-400 text-slate-950' : 'bg-slate-800 text-slate-400'}`;
  }
  if (btnHeli) {
    btnHeli.textContent = can3
      ? (isSea ? `SPAWN SEA HAWK (${cost3}) [3]` : `SPAWN HELI (${cost3}) [3]`)
      : `NEED ${cost3 - ks.tokens} MORE TKN`;
    btnHeli.className = `btn-retro w-full font-pixel text-[9px] py-2 rounded ${can3 ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-slate-400'}`;
  }
  if (btnReturn) {
    const showReturn = isSea
      ? Boolean(state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned)
      : Boolean(ks.activeStreak);
    if (showReturn) btnReturn.classList.remove('hidden');
    else btnReturn.classList.add('hidden');
  }
}

export function toggleTokenMenuModal(forceOpen = null) {
  if (typeof document === 'undefined') return false;
  const modal = document.getElementById('token-menu-modal');
  if (!modal) return false;
  const isTokenMode = state.selectedMode === 'ground_killstreak' || state.selectedMode === 'sea_token_war';
  if (forceOpen !== false && (!isTokenMode || state.gameState !== 'PLAYING')) {
    modal.classList.add('hidden');
    return false;
  }
  const willOpen = forceOpen !== null ? forceOpen : modal.classList.contains('hidden');
  if (willOpen) {
    modal.classList.remove('hidden');
    state.isPausedForHelp = true;
    renderTokenMenuUI();
    return true;
  }
  modal.classList.add('hidden');
  const helpModal = document.getElementById('help-modal');
  if (!helpModal || helpModal.classList.contains('hidden')) {
    state.isPausedForHelp = false;
  }
  return false;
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
    u: 'KeyU', U: 'KeyU', i: 'KeyI', I: 'KeyI', k: 'KeyK', K: 'KeyK', p: 'KeyP', P: 'KeyP',
    o: 'KeyO', O: 'KeyO', j: 'KeyJ', J: 'KeyJ', y: 'KeyY', Y: 'KeyY',
    '1': 'Digit1', '2': 'Digit2', '3': 'Digit3',
    Shift: 'ShiftLeft',
    '/': 'Slash', '[': 'BracketLeft', ']': 'BracketRight'
  };
  return map[k] || '';
}

function isHeliModeActive() {
  return Boolean(state.playerHeli && state.playerHeli.alive) || state.theater === 'HELI';
}

function isShipModeActive() {
  if (state.theater === 'SEA' && state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned) return false;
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
  if (code === 'KeyP') {
    const cfg = setGraphicsQuality(null, true);
    if (state.gameState === 'MENU') renderPlaneCards();
    audio.beep(cfg.tier >= 3 ? 1040 : (cfg.tier === 2 ? 780 : 520), 0.06, 0.04, 'triangle');
    return;
  }
  if (code === 'KeyO') {
    const mode = setViewMode(null, true);
    audio.beep(mode === '3D' ? 1120 : (mode === '2D_ULTRA' ? 880 : 620), 0.07, 0.05, 'triangle');
    return;
  }
  if (code === 'KeyJ' && (state.viewMode === '2D_ULTRA' || state.viewMode === '3D')) {
    const camMode = cycle3DCameraMode(true);
    audio.beep(camMode === 'FPV' ? 1040 : (camMode === 'THIRD' || camMode === 'CHASE' ? 860 : 720), 0.06, 0.04, 'square');
    return;
  }
  if (code === 'KeyY' && state.viewMode === '3D') {
    cycleTrue3DView(true);
    audio.beep(940, 0.06, 0.04, 'triangle');
    return;
  }
  if (code === 'KeyK' && (state.selectedMode === 'ground_killstreak' || state.selectedMode === 'sea_token_war') && state.gameState === 'PLAYING') {
    toggleTokenMenuModal();
    return;
  }
  if (code === 'Escape') {
    const tokModal = document.getElementById('token-menu-modal');
    if (tokModal && !tokModal.classList.contains('hidden')) {
      toggleTokenMenuModal(false);
    } else if (state.isPausedForHelp) {
      toggleHelpModal(false);
    } else if (state.gameState === 'PLAYING' || state.gameState === 'GAMEOVER') {
      audio.updateContinuous(false, 0, true, 0, 0, 0.016, state.match.timeSec);
      startActiveMenuBattle();
    }
    return;
  }

  if (state.gameState !== 'PLAYING' || state.isPausedForHelp) return;

  // TRUE 3D MODE (War Thunder Style) Weapon, Sniper Zoom, Flares, Lock & Tactical Actions
  if (state.viewMode === '3D') {
    if (code === 'ShiftLeft' || code === 'ShiftRight') { toggle3DSniperZoom(true); return; }
    if (code === 'KeyF') { deploy3DFlares(); return; }
    if (code === 'KeyR') { lock3DTarget(); return; }
    if (code === 'Space') { fire3DPrimaryWeapon(); return; }
    if (code === 'KeyX') { fire3DMissile(null, null); return; }
    if (code === 'KeyE') {
      const isSeaOrHimars = state.theater === 'SEA' || Boolean(state.playerTank && state.playerTank.def && state.playerTank.def.isHimars);
      fire3DMissile(null, isSeaOrHimars ? 'TV_MSL' : 'SARH');
      return;
    }
    if (code === 'KeyB') {
      const isSubCapable = state.theater === 'SEA' || Boolean(state.playerTank && state.playerTank.def && state.playerTank.def.isHimars);
      if (isSubCapable && state.true3DView !== 'BOMBING') fire3DMissile(null, 'SUBORBITAL_MSL');
      else drop3DBomb();
      return;
    }
    if (code === 'KeyZ') {
      if (state.theater === 'SEA' || state.true3DView === 'PERISCOPE') fire3DTorpedo();
      else fire3DMissile(null, 'IR');
      return;
    }
  }

  // Live TV-Guided Missile Speed Selector ([Q], [Space], [1]=Slow Precision, [2]=Cruise, [3]=Supersonic!)
  if (state.activeGuidedMissile && state.activeGuidedMissile.life > 0) {
    if (code === 'KeyQ' || code === 'Space') {
      cycleTVMissileSpeed(state.activeGuidedMissile);
      return;
    }
    if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') {
      const idx = code === 'Digit1' ? 0 : (code === 'Digit2' ? 1 : 2);
      cycleTVMissileSpeed(state.activeGuidedMissile, idx);
      return;
    }
  }

  if (code === 'KeyM') {
    toggleSteerMode();
  } else if (code === 'Slash' || code === 'BracketLeft' || code === 'BracketRight') {
    cycleRadarRange();
  } else if (state.selectedMode === 'ground_killstreak' && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3')) {
    const tier = code === 'Digit1' ? 'bomber' : (code === 'Digit2' ? 'a10' : 'heli');
    activateGroundKillstreak(tier);
  } else if (state.selectedMode === 'sea_token_war' && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3')) {
    const tier = code === 'Digit1' ? 'seaplane' : (code === 'Digit2' ? 'independence_x' : 'seahawk_plane');
    activateSeaTokenVehicle(tier);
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
    else if (code === 'KeyB') fireSuborbitalMissile(state.playerShip);
    else if (code === 'KeyF') deployShipCountermeasures(state.playerShip);
    else if (code === 'KeyT') toggleShipCRAM(state.playerShip);
  } else if (isTankModeActive()) {
    if (code === 'KeyU') launchTankAttackDrone(state.playerTank);
    else if (code === 'KeyR') lockOrCycleTankTarget(state.playerTank);
    else if (code === 'KeyV') cycleTankRadarMode();
    else if (code === 'KeyQ') swapTankWeapon(state.playerTank);
    else if (code === 'KeyB' && state.playerTank && state.playerTank.def && state.playerTank.def.isHimars) fireSuborbitalMissile(state.playerTank);
    else if (code === 'KeyE') {
      if (state.playerTank && state.playerTank.def && state.playerTank.def.isHimars) fireTankSecondary(state.playerTank, 'TV');
      else fireTankATGM(state.playerTank);
    } else if (code === 'KeyX' || code === 'KeyZ') fireTankSecondary(state.playerTank, null);
    else if (code === 'KeyF') deployTankFlares(state.playerTank);
  } else {
    const isBomberMode = state.selectedMode === 'sea_bomber' || isGroundStrikeMode() || Boolean(state.playerPlane && state.playerPlane.isBomber);
    const isFafPlane = Boolean(state.playerPlane && state.playerPlane.def && state.playerPlane.def.isFireAndForget);
    const isSeaplane = Boolean(state.playerPlane && state.playerPlane.def && state.playerPlane.def.isSeaplane);
    if (code === 'KeyR') lockOrCycleRadarTarget(state.playerPlane);
    else if (code === 'KeyV') cyclePlayerRadarMode();
    else if (code === 'KeyQ') swapPlayerWeapon();
    else if (code === 'KeyX') fireMissile(state.playerPlane, null);
    else if (code === 'KeyB') dropBomberBomb(state.playerPlane);
    else if (code === 'KeyZ') fireMissile(state.playerPlane, isFafPlane ? 'ASM' : ((state.selectedMode === 'sea_bomber' || isSeaplane) ? 'TORP' : (isBomberMode ? 'BOMB' : 'IR')));
    else if (code === 'KeyE') fireMissile(state.playerPlane, (state.selectedMode === 'sea_bomber' || isFafPlane || isSeaplane) ? 'ASM' : 'SARH');
    else if (code === 'KeyT' && state.playerPlane && state.playerPlane.isStealthPlane) togglePlaneStealth(state.playerPlane);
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
    state.true3D.lastClientX = null;
    state.true3D.lastClientY = null;
    state.touchState.up = state.touchState.down = state.touchState.ccw = state.touchState.cw = state.touchState.gun = state.touchState.gatling = false;
  });

  window.addEventListener('mousemove', (e) => {
    state.mouseState.clientX = e.clientX;
    state.mouseState.clientY = e.clientY;
    if (state.viewMode === '3D' && state.gameState === 'PLAYING') {
      const locked = typeof document !== 'undefined' && document.pointerLockElement === state.skyCanvas;
      state.true3D.pointerLocked = locked;
      let dx = 0;
      let dy = 0;
      if (locked && (e.movementX || e.movementY)) {
        dx = e.movementX || 0;
        dy = e.movementY || 0;
      } else if (state.true3D.lastClientX !== null && state.true3D.lastClientY !== null) {
        dx = e.clientX - state.true3D.lastClientX;
        dy = e.clientY - state.true3D.lastClientY;
        if (Math.abs(dx) > 220 || Math.abs(dy) > 220) { dx = 0; dy = 0; }
      }
      state.true3D.lastClientX = e.clientX;
      state.true3D.lastClientY = e.clientY;
      if (dx || dy) apply3DMouseDelta(dx, dy);
    } else {
      state.true3D.lastClientX = e.clientX;
      state.true3D.lastClientY = e.clientY;
    }
  });
  window.addEventListener('wheel', (e) => {
    if (state.viewMode === '3D' && state.gameState === 'PLAYING') {
      adjust3DZoom(e.deltaY < 0 ? 0.35 : -0.35);
      if (typeof e.preventDefault === 'function') e.preventDefault();
    }
  }, { passive: false });
  state.skyCanvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) state.mouseState.down = true;
    else if (e.button === 2 && state.viewMode === '3D' && state.gameState === 'PLAYING') {
      fire3DMissile(null, null);
    }
  });
  state.skyCanvas.addEventListener('contextmenu', (e) => {
    if (state.viewMode === '3D' && state.gameState === 'PLAYING') e.preventDefault();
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

  // Bomber/Strike Difficulty, Artillery & Submarine Toggles + Combined Category Tabs
  const btnDiff = document.getElementById('btn-toggle-difficulty');
  if (btnDiff) {
    btnDiff.addEventListener('click', () => {
      setStrikeDifficulty();
      audio.init();
      audio.beep(760, 0.05, 0.04, 'square');
      updateMenuTextForTheater();
    });
  }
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

  // Mobile Controls & 3-Tier Graphics Quality Toggle Buttons
  const btnMenuMobile = document.getElementById('btn-menu-mobile');
  const btnHudMobile = document.getElementById('btn-hud-mobile');
  if (btnMenuMobile) btnMenuMobile.addEventListener('click', toggleMobileControls);
  if (btnHudMobile) btnHudMobile.addEventListener('click', toggleMobileControls);

  const cycleGfx = () => {
    audio.init();
    const cfg = setGraphicsQuality(null, true);
    if (state.gameState === 'MENU') renderPlaneCards();
    audio.beep(cfg.tier === 3 ? 1040 : (cfg.tier === 2 ? 780 : 520), 0.06, 0.04, 'triangle');
  };
  const btnMenuGfx = document.getElementById('btn-menu-graphics');
  const btnHudGfx = document.getElementById('btn-hud-graphics');
  if (btnMenuGfx) btnMenuGfx.addEventListener('click', cycleGfx);
  if (btnHudGfx) btnHudGfx.addEventListener('click', cycleGfx);

  const toggle2D3D = () => {
    audio.init();
    const mode = setViewMode(null, true);
    audio.beep(mode === '3D' ? 1120 : (mode === '2D_ULTRA' ? 880 : 620), 0.07, 0.05, 'triangle');
  };
  const btnMenuView = document.getElementById('btn-menu-view');
  const btnHudView = document.getElementById('btn-hud-view');
  const btnHudCam3D = document.getElementById('btn-hud-cam3d');
  if (btnMenuView) btnMenuView.addEventListener('click', toggle2D3D);
  if (btnHudView) btnHudView.addEventListener('click', toggle2D3D);
  if (btnHudCam3D) {
    btnHudCam3D.addEventListener('click', () => {
      audio.init();
      const camMode = cycle3DCameraMode(true);
      audio.beep(camMode === 'FPV' ? 1040 : (camMode === 'THIRD' || camMode === 'CHASE' ? 860 : 720), 0.06, 0.04, 'square');
    });
  }

  // True 3D Tactical View Bar buttons (1ST / 3RD / BOMB / REAPER / MISSILE / SCOPE / CANNON / DECK)
  const viewBtnMap = [
    ['btn-3dv-fpv', 'FPV'],
    ['btn-3dv-third', 'THIRD'],
    ['btn-3dv-bomb', 'BOMBING'],
    ['btn-3dv-reaper', 'REAPER_LASER'],
    ['btn-3dv-missile', 'MISSILE'],
    ['btn-3dv-periscope', 'PERISCOPE'],
    ['btn-3dv-cannon', 'TANK_CANNON'],
    ['btn-3dv-deck', 'DECK']
  ];
  for (const [btnId, viewId] of viewBtnMap) {
    const b = document.getElementById(btnId);
    if (b) {
      b.addEventListener('click', () => {
        audio.init();
        setTrue3DView(viewId, true);
        audio.beep(920, 0.05, 0.04, 'triangle');
      });
    }
  }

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

  // 8v8 Token Warfare Vehicle Switcher & Token Deployment Menu Bindings
  const btnHudTokens = document.getElementById('btn-hud-tokens');
  const btnCloseTokenMenu = document.getElementById('btn-close-token-menu');
  const btnTokenResume = document.getElementById('btn-token-resume');
  const btnTokenBomber = document.getElementById('btn-token-spawn-bomber');
  const btnTokenA10 = document.getElementById('btn-token-spawn-a10');
  const btnTokenHeli = document.getElementById('btn-token-spawn-heli');
  const btnTokenReturnTank = document.getElementById('btn-token-return-tank');

  if (btnHudTokens) btnHudTokens.addEventListener('click', () => toggleTokenMenuModal());
  if (btnCloseTokenMenu) btnCloseTokenMenu.addEventListener('click', () => toggleTokenMenuModal(false));
  if (btnTokenResume) btnTokenResume.addEventListener('click', () => toggleTokenMenuModal(false));
  if (btnTokenBomber) {
    btnTokenBomber.addEventListener('click', () => {
      if (state.selectedMode === 'sea_token_war') {
        if (activateSeaTokenVehicle('seaplane')) toggleTokenMenuModal(false);
        else renderTokenMenuUI(`NEED ${SEA_TOKEN_COSTS.seaplane} TOKENS FOR SEAPLANE (HAVE ${state.killstreak.tokens} TKN • +5/KILL)`);
        return;
      }
      const sel = document.getElementById('token-bomber-select');
      const pick = sel ? sel.value : 'intruder';
      if (activateGroundKillstreak('bomber', pick)) {
        state.selectedBomberId = pick;
        toggleTokenMenuModal(false);
      } else {
        renderTokenMenuUI(`NEED ${TOKEN_COSTS.bomber} TOKENS FOR BOMBER (HAVE ${state.killstreak.tokens} TKN • +5/KILL)`);
      }
    });
  }
  if (btnTokenA10) {
    btnTokenA10.addEventListener('click', () => {
      if (state.selectedMode === 'sea_token_war') {
        if (activateSeaTokenVehicle('independence_x')) toggleTokenMenuModal(false);
        else renderTokenMenuUI(`NEED ${SEA_TOKEN_COSTS.independence_x} TOKENS FOR INDEPENDENCE X (HAVE ${state.killstreak.tokens} TKN • +5/KILL)`);
        return;
      }
      if (activateGroundKillstreak('a10')) {
        toggleTokenMenuModal(false);
      } else {
        renderTokenMenuUI(`NEED ${TOKEN_COSTS.a10} TOKENS FOR A-10C WARTHOG (HAVE ${state.killstreak.tokens} TKN • +5/KILL)`);
      }
    });
  }
  if (btnTokenHeli) {
    btnTokenHeli.addEventListener('click', () => {
      if (state.selectedMode === 'sea_token_war') {
        if (activateSeaTokenVehicle('seahawk_plane')) toggleTokenMenuModal(false);
        else renderTokenMenuUI(`NEED ${SEA_TOKEN_COSTS.seahawk_plane} TOKENS FOR SEA HAWK PLANE (HAVE ${state.killstreak.tokens} TKN • +5/KILL)`);
        return;
      }
      const sel = document.getElementById('token-heli-select');
      const pick = sel ? sel.value : 'apache';
      if (activateGroundKillstreak('heli', pick)) {
        state.selectedHeliId = pick;
        toggleTokenMenuModal(false);
      } else {
        renderTokenMenuUI(`NEED ${TOKEN_COSTS.heli} TOKENS FOR HELICOPTER (HAVE ${state.killstreak.tokens} TKN • +5/KILL)`);
      }
    });
  }
  if (btnTokenReturnTank) {
    btnTokenReturnTank.addEventListener('click', () => {
      if (state.selectedMode === 'sea_token_war') activateSeaTokenVehicle('ship');
      else activateGroundKillstreak('tank');
      toggleTokenMenuModal(false);
    });
  }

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
    if (state.viewMode === '3D') lock3DTarget();
    else if (isHeliModeActive()) lockOrCycleHeliTarget(state.playerHeli);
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
  bindTapButton('t-swap', () => {
    if (state.activeGuidedMissile && state.activeGuidedMissile.life > 0) {
      cycleTVMissileSpeed(state.activeGuidedMissile);
      return;
    }
    if (isHeliModeActive()) swapHeliWeapon();
    else if (isShipModeActive()) swapShipWeapon();
    else if (isTankModeActive()) swapTankWeapon(state.playerTank);
    else swapPlayerWeapon();
  });
  bindTapButton('t-flare', () => (isHeliModeActive() ? deployHeliFlares(state.playerHeli) : (isShipModeActive() ? deployShipCountermeasures(state.playerShip) : (isTankModeActive() ? deployTankFlares(state.playerTank) : deployCountermeasures(state.playerPlane)))));
  bindTapButton('t-eject', () => ejectPilot(state.playerPlane));
  bindTapButton('t-msl', () => (isHeliModeActive() ? fireHeliMissile(state.playerHeli, null) : (isShipModeActive() ? fireShipSecondary(state.playerShip, null) : (isTankModeActive() ? fireTankSecondary(state.playerTank, null) : fireMissile(state.playerPlane, null)))));
  bindTapButton('t-cram', () => {
    if (isShipModeActive()) toggleShipCRAM(state.playerShip);
    else if (state.playerPlane && state.playerPlane.isStealthPlane) togglePlaneStealth(state.playerPlane);
  });
  bindTapButton('t-drone', () => { if (isShipModeActive()) launchOrToggleShipDrone(state.playerShip); else if (isTankModeActive()) launchTankAttackDrone(state.playerTank); });
  bindTapButton('t-order', () => { if (isShipModeActive()) cycleShipDroneOrder(state.playerShip); });
  bindTapButton('t-streak', () => { if (state.selectedMode === 'ground_killstreak' || state.selectedMode === 'sea_token_war') toggleTokenMenuModal(); });

  window.addEventListener('touchstart', () => {
    state.isTouchDevice = true;
    if (state.gameState === 'PLAYING') {
      document.getElementById('touch-ui').classList.remove('hidden');
    }
  }, { once: true, passive: true });
}
