// Server-ready Multiplayer Party & Lobby System (up to 8 players, Invite Codes, Custom Teams vs FFA, All Modes).
import { state, pushEventToast } from './state.js';
import { ALL_GAME_MODES } from './hud.js';

export const MAX_LOBBY_PLAYERS = 8;

const localLobbies = new Map();
let activeLobby = null;
let nextPlayerUid = 1;

function randomInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'BT-';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function getActiveLobby() {
  return activeLobby;
}

export function getAllLobbyModes() {
  return ALL_GAME_MODES;
}

export function createLobby({
  hostName = 'CAPTAIN-1',
  modeId = 'combined_8v8',
  teamMode = 'TEAMS',
  serverUrl = ''
} = {}) {
  const modeInfo = ALL_GAME_MODES.find((m) => m.id === modeId) || ALL_GAME_MODES[0];
  const code = randomInviteCode();
  const hostId = `p_${nextPlayerUid++}`;
  const normalizedTeamMode = teamMode === 'FFA' ? 'FFA' : 'TEAMS';

  const lobby = {
    code,
    serverUrl: serverUrl || '',
    modeId: modeInfo.id,
    theater: modeInfo.theater,
    teamMode: normalizedTeamMode, // 'TEAMS' | 'FFA'
    maxPlayers: MAX_LOBBY_PLAYERS,
    artilleryEnabled: state.artilleryEnabled,
    submarinesEnabled: state.submarinesEnabled,
    status: 'WAITING', // 'WAITING' | 'IN_MATCH'
    players: [
      {
        id: hostId,
        name: String(hostName || 'CAPTAIN-1').slice(0, 16),
        team: normalizedTeamMode === 'FFA' ? 'ffa' : 'blue',
        isHost: true,
        isBot: false,
        ready: true
      }
    ]
  };

  localLobbies.set(code, lobby);
  activeLobby = lobby;
  return lobby;
}

export function joinLobbyByCode(code, playerName = 'WINGMAN') {
  const cleanCode = String(code || '').trim().toUpperCase();
  const lobby = localLobbies.get(cleanCode);
  if (!lobby) {
    return { ok: false, error: `PARTY CODE "${cleanCode}" NOT FOUND` };
  }
  const added = addLobbyMember(lobby, playerName, false);
  if (!added.ok) return added;
  activeLobby = lobby;
  return { ok: true, lobby, player: added.player };
}

export function addLobbyMember(lobby = activeLobby, name = 'ALLY', isBot = false) {
  if (!lobby) return { ok: false, error: 'NO ACTIVE LOBBY' };
  if (lobby.players.length >= MAX_LOBBY_PLAYERS) {
    return { ok: false, error: `LOBBY FULL (MAX ${MAX_LOBBY_PLAYERS} PLAYERS)` };
  }
  const blueCount = lobby.players.filter((p) => p.team === 'blue').length;
  const redCount = lobby.players.filter((p) => p.team === 'red').length;
  const team = lobby.teamMode === 'FFA' ? 'ffa' : (blueCount <= redCount ? 'blue' : 'red');

  const player = {
    id: `p_${nextPlayerUid++}`,
    name: String(name || `PILOT-${lobby.players.length + 1}`).slice(0, 16),
    team,
    isHost: false,
    isBot: Boolean(isBot),
    ready: Boolean(isBot)
  };
  lobby.players.push(player);
  return { ok: true, player, lobby };
}

export function removeLobbyMember(lobby = activeLobby, playerId) {
  if (!lobby) return false;
  const idx = lobby.players.findIndex((p) => p.id === playerId && !p.isHost);
  if (idx < 0) return false;
  lobby.players.splice(idx, 1);
  return true;
}

export function toggleMemberTeam(lobby = activeLobby, playerId) {
  if (!lobby || lobby.teamMode === 'FFA') return false;
  const p = lobby.players.find((m) => m.id === playerId);
  if (!p) return false;
  p.team = p.team === 'blue' ? 'red' : 'blue';
  return true;
}

export function setLobbyTeamMode(lobby = activeLobby, teamMode = 'TEAMS') {
  if (!lobby) return false;
  lobby.teamMode = teamMode === 'FFA' ? 'FFA' : 'TEAMS';
  if (lobby.teamMode === 'FFA') {
    lobby.players.forEach((p) => { p.team = 'ffa'; });
  } else {
    lobby.players.forEach((p, idx) => { p.team = idx % 2 === 0 ? 'blue' : 'red'; });
  }
  return true;
}

export function setLobbyMode(lobby = activeLobby, modeId) {
  if (!lobby) return false;
  const info = ALL_GAME_MODES.find((m) => m.id === modeId);
  if (!info) return false;
  lobby.modeId = info.id;
  lobby.theater = info.theater;
  return true;
}

export function toggleMemberReady(lobby = activeLobby, playerId) {
  if (!lobby) return false;
  const p = lobby.players.find((m) => m.id === playerId);
  if (!p) return false;
  p.ready = !p.ready;
  return p.ready;
}

export function buildInviteShareLink(lobby = activeLobby) {
  if (!lobby) return '';
  const base = (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null')
    ? `${window.location.origin}${window.location.pathname}`
    : (lobby.serverUrl || 'https://your-domain.example/');
  return `${base}?lobby=${encodeURIComponent(lobby.code)}`;
}

// Optional live HTTP sync when hosted on a server & domain (speaks JSON to /api/lobbies in scripts/serve.py!)
export async function syncLobbyToServer(lobby = activeLobby) {
  if (!lobby || typeof fetch !== 'function') return { synced: false };
  try {
    const resp = await fetch('/api/lobbies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lobby)
    });
    if (!resp.ok) return { synced: false, status: resp.status };
    const data = await resp.json();
    return { synced: true, data };
  } catch {
    return { synced: false };
  }
}

export function launchLobbyMatch(lobby = activeLobby, startMissionCallback = null) {
  if (!lobby) return false;
  lobby.status = 'IN_MATCH';
  state.activeLobbyMatch = {
    code: lobby.code,
    teamMode: lobby.teamMode,
    modeId: lobby.modeId,
    theater: lobby.theater,
    players: lobby.players.map((p) => ({ ...p }))
  };
  state.theater = lobby.theater;
  state.selectedMode = lobby.modeId;
  state.artilleryEnabled = lobby.artilleryEnabled;
  state.submarinesEnabled = lobby.submarinesEnabled;
  if (typeof startMissionCallback === 'function') {
    startMissionCallback();
  }
  pushEventToast(
    `LOBBY ${lobby.code} LAUNCHED (${lobby.players.length}/${MAX_LOBBY_PLAYERS} • ${lobby.teamMode})!`,
    'text-emerald-300 border-emerald-400'
  );
  return true;
}
