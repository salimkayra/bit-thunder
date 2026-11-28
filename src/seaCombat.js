// Naval combat damage, scoring, win conditions, Naval Academy, 8v8 Sea Token War, and Sea scenario managers.
import { WORLD_W, WORLD_H, clamp } from './constants.js';
import { SEA_SURFACE_Y, CARRIER_BLUE, SEA_FFA_CALLSIGNS, getShipDef } from './seaConstants.js';
import { audio } from './audio.js';
import { state, resetEntities, pushEventToast, recordKillstreakKill, syncKillstreakAffordability, SEA_TOKEN_COSTS, getStrikeDifficultyConfig } from './state.js';
import { createPlane } from './entities.js';
import { createShip } from './seaEntities.js';
import { spawnExplosion, endMatch } from './combat.js';

const SEA_FFA_PALETTES = ['red', 'emerald', 'purple', 'gold', 'cyan', 'drone'];

export function spawnWaterPlume(x, y = SEA_SURFACE_Y, big = true) {
  const count = big ? 22 : 10;
  const colors = ['#ffffff', '#e0f2fe', '#7dd3fc', '#38bdf8', '#0284c7'];
  for (let i = 0; i < count; i++) {
    state.particles.push({
      x: x + (Math.random() - 0.5) * (big ? 28 : 12),
      y: Math.min(y, SEA_SURFACE_Y),
      vx: (Math.random() - 0.5) * (big ? 130 : 75),
      vy: -(big ? 130 : 70) - Math.random() * (big ? 210 : 110),
      size: (big ? 5 : 3) + Math.random() * (big ? 7 : 3),
      color: colors[Math.floor(Math.random() * colors.length)],
      life: (big ? 0.55 : 0.3) + Math.random() * 0.35,
      maxLife: 0.9
    });
  }
}

export function applyShipDamage(victim, amount, attacker, hitX, hitY, weaponLabel = 'HE SHELL') {
  if (!victim || !victim.alive || victim.spawnGrace > 0) return;

  if (victim.isPlayer && victim.isOverpowered) {
    amount *= 0.25;
    victim.hp -= amount;
  } else {
    victim.hp -= amount;
    const r = Math.random();
    const subHit = amount / victim.hpMax;
    if (r < 0.22) {
      victim.comp.radar = Math.max(0, victim.comp.radar - subHit * 1.25);
      if (victim.comp.radar < 0.22) victim.radarTarget = null;
    } else if (r < 0.50) {
      victim.comp.weapons = Math.max(0, victim.comp.weapons - subHit * 1.15);
    } else if (r < 0.78) {
      victim.comp.engine = Math.max(0, victim.comp.engine - subHit * 1.15);
    } else {
      victim.comp.hull = Math.max(0, victim.comp.hull - subHit * 1.2);
    }
  }

  const sx = hitX !== undefined ? hitX : victim.x;
  const sy = hitY !== undefined ? hitY : victim.y - 14;
  for (let i = 0; i < 6; i++) {
    state.particles.push({
      x: sx,
      y: sy,
      vx: (Math.random() - 0.5) * 150,
      vy: -30 - Math.random() * 110,
      size: 4 + Math.random() * 3,
      color: i % 2 === 0 ? '#fef08a' : '#fb923c',
      life: 0.26,
      maxLife: 0.26
    });
  }

  if (victim.isPlayer && state.gameState === 'PLAYING') {
    state.cam.shake = Math.max(state.cam.shake, 5.0);
  }

  if (victim.hp <= 0) {
    destroyShip(victim, attacker, weaponLabel);
  }
}

export function destroyShip(victim, killer, weaponLabel = 'SUNK') {
  if (!victim || !victim.alive) return;
  victim.alive = false;
  victim.hp = 0;
  spawnExplosion(victim.x, victim.y - 16, true);
  spawnWaterPlume(victim.x, SEA_SURFACE_Y, true);

  for (const s of state.ships) {
    if (s.radarTarget === victim) s.radarTarget = null;
  }
  for (const p of state.planes) {
    if (p.radarTarget === victim) p.radarTarget = null;
  }

  const creditTeam = killer && killer.team !== victim.team ? killer.team : (victim.team === 'blue' ? 'red' : 'blue');

  if (state.gameState === 'PLAYING') {
    if (state.selectedMode === 'sea_academy') {
      handleSeaAcademyKill(victim, killer, weaponLabel);
    } else if (state.selectedMode === 'sea_ffa') {
      if (killer && killer.isPlayer) {
        state.match.blueScore++;
        pushEventToast(`SUNK ${victim.callsign} [${weaponLabel}]!`, 'text-purple-300 border-purple-400');
      } else if (killer && !killer.isPlayer) {
        state.match.redScore++;
        if (victim.isPlayer) {
          pushEventToast(`SUNK BY ${killer.callsign} [${weaponLabel}] — ∞ LIVES!`, 'text-rose-300 border-rose-400');
        }
      }
    } else if (state.selectedMode === 'sea_bomber') {
      if (victim.team === 'red') {
        state.match.blueScore++;
        pushEventToast(`WARSHIP SUNK! ${victim.def.name} [${weaponLabel}]`, 'text-amber-300 border-amber-400');
      }
    } else {
      if (creditTeam === 'blue') state.match.blueScore++;
      else state.match.redScore++;

      if (killer && killer.isPlayer) {
        recordKillstreakKill(killer);
        pushEventToast(`SUNK ${victim.def.name} [${weaponLabel}]!`, 'text-amber-300 border-amber-400');
      } else if (victim.isPlayer) {
        pushEventToast(`WARSHIP SUNK [${weaponLabel}]`, 'text-rose-300 border-rose-400');
      }
    }

    if (victim.isPlayer) {
      state.match.playerDeaths++;
      if (state.selectedMode === 'sea_ffa' || state.selectedMode === 'sea_overpowered') {
        state.match.respawnTimer = 1.6;
      } else {
        state.match.respawnTimer = 2.4;
      }
    }

    checkSeaWinConditions();
  }
}

export function checkSeaWinConditions() {
  if (state.gameState !== 'PLAYING') return;
  if (state.selectedMode === 'sea_dogfight') {
    if (state.match.blueScore >= 12) {
      endMatch(true, `Blue Armada secured naval supremacy (${state.match.blueScore} - ${state.match.redScore})!`);
    } else if (state.match.redScore >= 12) {
      endMatch(false, `Red Armada took control of the seas (${state.match.redScore} - ${state.match.blueScore}).`);
    }
  } else if (state.selectedMode === 'sea_token_war') {
    if (state.match.blueScore >= 30) {
      endMatch(true, `8v8 Sea Token War Victory! (${state.match.blueScore} - ${state.match.redScore} • Kills: ${state.killstreak.kills} • Tokens: ${state.killstreak.tokens})`);
    } else if (state.match.redScore >= 30) {
      endMatch(false, `Red Armada won the 8v8 Sea Token War (${state.match.redScore} - ${state.match.blueScore}).`);
    }
  } else if (state.selectedMode === 'sea_duel') {
    if (state.match.blueScore >= 3) {
      endMatch(true, `You sank the Red Flagship in 1v1 naval combat (${state.match.blueScore} - ${state.match.redScore})!`);
    } else if (state.match.redScore >= 3) {
      endMatch(false, `Red Flagship won the 1v1 Naval Duel (${state.match.redScore} - ${state.match.blueScore}).`);
    }
  }
}

// =========================================================================
// 8v8 SEA TOKEN WAR — FREE WARSHIP SWITCHER & 10 / 20 / 30 TOKEN DEPLOYMENT
// =========================================================================
export function snapSeaCameraTo(targetX, targetY) {
  const halfW = (state.screenW || 1280) / 2;
  const halfH = (state.screenH || 720) / 2;
  const cx = clamp(targetX, halfW, Math.max(halfW, WORLD_W - halfW));
  const cy = clamp(targetY, halfH, Math.max(halfH, WORLD_H - halfH));
  state.cam.targetX = cx;
  state.cam.targetY = cy;
  state.cam.x = cx;
  state.cam.y = cy;
}

export function switchSeaShip(defId) {
  if (state.selectedMode !== 'sea_token_war' || state.gameState !== 'PLAYING') return null;
  const def = getShipDef(defId);
  if (!def) return null;
  const ks = state.killstreak;

  // End any active air sortie or drone camera cleanly
  if (state.playerPlane && state.playerPlane.isPlayer) {
    state.playerPlane.isPlayer = false;
    state.playerPlane.alive = false;
    state.playerPlane = null;
  }
  if (state.activeDrone && state.activeDrone.alive) {
    state.activeDrone.manualControl = false;
    state.activeDrone = null;
  }
  if (state.activeGuidedMissile) state.activeGuidedMissile = null;
  ks.activeStreak = null;

  let spawnX = 3200;
  let spawnFacing = 1;
  const oldShip = (state.playerShip && state.playerShip.alive)
    ? state.playerShip
    : ((ks.savedShip && ks.savedShip.alive) ? ks.savedShip : null);
  if (oldShip) {
    spawnX = oldShip.x;
    spawnFacing = oldShip.facing || 1;
    oldShip.isPlayer = false;
    oldShip.alive = false;
    const idx = state.ships.indexOf(oldShip);
    if (idx >= 0) state.ships.splice(idx, 1);
  }

  if (def.id !== 'independence_x') {
    state.selectedShipId = def.id;
  }
  const nextShip = createShip({
    defId: def.id,
    team: 'blue',
    isPlayer: true,
    callsign: def.id === 'independence_x' ? 'INDEPENDENCE-X' : 'BLUE-1',
    x: spawnX,
    facing: spawnFacing
  });
  state.playerShip = nextShip;
  ks.savedShip = nextShip;
  snapSeaCameraTo(nextShip.x + nextShip.facing * 230, nextShip.isSubmarine ? (nextShip.y - 90) : (SEA_SURFACE_Y - 175));
  pushEventToast(`⚓ DEPLOYED ${def.name} (FREE • ${ks.tokens} TKN)`, 'text-cyan-300 border-cyan-400');
  return nextShip;
}

export function activateSeaTokenVehicle(tier = null) {
  if (state.selectedMode !== 'sea_token_war' || state.gameState !== 'PLAYING') return false;
  const ks = state.killstreak;

  // Return to warship (FREE)
  if (tier === 'ship' || (ks.activeStreak && tier === null)) {
    if (state.playerPlane && state.playerPlane.isPlayer) {
      state.playerPlane.isPlayer = false;
      state.playerPlane.alive = false;
      state.playerPlane = null;
    }
    if (state.activeDrone && state.activeDrone.alive) {
      state.activeDrone.manualControl = false;
      state.activeDrone = null;
    }
    ks.activeStreak = null;
    if (ks.savedShip && ks.savedShip.alive) {
      ks.savedShip.isPlayer = true;
      state.playerShip = ks.savedShip;
    } else {
      state.playerShip = createShip({
        defId: state.selectedShipId || 'arleigh',
        team: 'blue',
        isPlayer: true,
        callsign: 'BLUE-1',
        x: 3200,
        facing: 1
      });
      ks.savedShip = state.playerShip;
    }
    snapSeaCameraTo(state.playerShip.x + state.playerShip.facing * 230, SEA_SURFACE_Y - 175);
    pushEventToast(`⚓ RETURNED TO ${state.playerShip.def.name} (${ks.tokens} TKN)`, 'text-cyan-300 border-cyan-400');
    return true;
  }

  let chosen = tier;
  if (!chosen) {
    if (ks.tokens >= SEA_TOKEN_COSTS.seahawk_plane) chosen = 'seahawk_plane';
    else if (ks.tokens >= SEA_TOKEN_COSTS.independence_x) chosen = 'independence_x';
    else if (ks.tokens >= SEA_TOKEN_COSTS.seaplane) chosen = 'seaplane';
  }
  if (!chosen || SEA_TOKEN_COSTS[chosen] === undefined) {
    pushEventToast(`TOKENS: ${ks.tokens} TKN (+5/KILL) • 10=SEAPLANE • 20=INDEPENDENCE X • 25=SEA HAWK [K]`, 'text-slate-300 border-slate-500');
    return false;
  }

  const cost = SEA_TOKEN_COSTS[chosen];
  if (ks.tokens < cost) {
    const label = chosen === 'seahawk_plane' ? 'SEA HAWK PLANE' : (chosen === 'independence_x' ? 'INDEPENDENCE X' : 'SEAPLANE');
    pushEventToast(`NEED ${cost} TOKENS FOR ${label}! (YOU HAVE ${ks.tokens} TKN • +5/KILL)`, 'text-amber-300 border-amber-400');
    return false;
  }

  // Deduct tokens & update flags
  ks.tokens -= cost;
  syncKillstreakAffordability();

  if (state.activeDrone && state.activeDrone.alive) {
    state.activeDrone.manualControl = false;
    state.activeDrone = null;
  }
  if (state.activeGuidedMissile) state.activeGuidedMissile = null;

  if (chosen === 'independence_x') {
    if (state.playerPlane && state.playerPlane.isPlayer) {
      state.playerPlane.isPlayer = false;
      state.playerPlane.alive = false;
      state.playerPlane = null;
    }
    let spawnX = 3400;
    let spawnFacing = 1;
    const oldShip = (state.playerShip && state.playerShip.alive)
      ? state.playerShip
      : ((ks.savedShip && ks.savedShip.alive) ? ks.savedShip : null);
    if (oldShip) {
      spawnX = oldShip.x;
      spawnFacing = oldShip.facing || 1;
      oldShip.isPlayer = false;
      oldShip.alive = false;
      const idx = state.ships.indexOf(oldShip);
      if (idx >= 0) state.ships.splice(idx, 1);
    }
    ks.activeStreak = 'independence_x';
    state.playerShip = createShip({
      defId: 'independence_x',
      team: 'blue',
      isPlayer: true,
      callsign: 'INDEPENDENCE-X',
      x: spawnX,
      facing: spawnFacing
    });
    ks.savedShip = state.playerShip;
    snapSeaCameraTo(state.playerShip.x + state.playerShip.facing * 230, SEA_SURFACE_Y - 175);
    pushEventToast(`🚢 SPENT ${cost} TKN → LCS-X INDEPENDENCE X DEPLOYED! ARTILLERY + 10x ASM + 8x TORP + MQ-9 REAPER [U/I] (${ks.tokens} TKN LEFT)`, 'text-emerald-300 border-emerald-400');
    return true;
  }

  // Save current ship while airborne in Seaplane (10) or Sea Hawk Plane (30)!
  if (state.playerShip && state.playerShip.alive) {
    ks.savedShip = state.playerShip;
    state.playerShip.isPlayer = false;
    state.playerShip = null;
  }
  if (state.playerPlane && state.playerPlane.isPlayer) {
    state.playerPlane.alive = false;
    state.playerPlane = null;
  }

  ks.activeStreak = chosen;
  const isHawk = chosen === 'seahawk_plane';
  state.playerPlane = createPlane({
    defId: chosen,
    team: 'blue',
    isPlayer: true,
    callsign: isHawk ? 'SEA-HAWK-1' : 'SEAPLANE-1',
    x: CARRIER_BLUE.x + (isHawk ? 540 : 480),
    y: SEA_SURFACE_Y - (isHawk ? 760 : 560),
    angle: 0,
    airborne: true
  });
  snapSeaCameraTo(state.playerPlane.x + 145, state.playerPlane.y + 35);
  pushEventToast(
    isHawk
      ? `👻 SPENT ${cost} TKN → F-35X SEA HAWK AIRBORNE! 8x FIRE-AND-FORGET + STEALTH [T] + 25mm CANNON (${ks.tokens} TKN LEFT)`
      : `✈ SPENT ${cost} TKN → PBY-X SEAPLANE AIRBORNE! 4x TORP + DUAL CANNONS + 2x ASM + 10x FLARES (${ks.tokens} TKN LEFT)`,
    isHawk ? 'text-cyan-300 border-cyan-400' : 'text-amber-300 border-amber-400'
  );
  return true;
}

// =========================================================================
// NAVAL ACADEMY — 4-LESSON INTERACTIVE WARSHIP TUTORIAL
// =========================================================================
export function setupSeaAcademyStep(step) {
  state.match.academyStep = step;
  state.ships = state.ships.filter((s) => s.isPlayer && s.alive);
  state.missiles = [];
  state.shells = [];
  state.torpedoes = [];
  state.bullets = [];

  const ps = state.playerShip;
  if (!ps || !ps.alive) return;
  ps.hp = ps.hpMax;
  ps.comp.radar = 1;
  ps.comp.weapons = 1;
  ps.comp.engine = 1;
  ps.comp.hull = 1;
  ps.shellAmmo = Math.max(ps.shellAmmo, 60);
  ps.gatlingAmmo = Math.max(ps.gatlingAmmo, 400);
  ps.cramAmmo = 20;
  ps.cramActive = false;
  ps.asmAmmo = Math.max(ps.asmAmmo, 4);
  ps.torpAmmo = Math.max(ps.torpAmmo, 4);
  ps.cmAmmo = Math.max(ps.cmAmmo, 20);

  const banner = typeof document !== 'undefined' ? document.getElementById('academy-banner') : null;
  if (banner) banner.classList.remove('hidden');

  if (step === 1) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">NAVAL LESSON 1/4 — SURFACE RADAR LOCK:</b> Press <b class="text-emerald-300">[R]</b> to acquire an STT Radar Lock on the Orange Target Ship ahead! (Use <b class="text-emerald-300">[V]</b> to cycle SRC/ACM/PD/OFF and <b class="text-emerald-300">[ / ]</b> for range.)`;
    }
    createShip({
      defId: 'viper',
      team: 'red',
      paletteKey: 'drone',
      isDrone: true,
      callsign: 'TARGET-1',
      x: clamp(ps.x + 2200, 2200, WORLD_W - 2200),
      facing: -1
    });
  } else if (step === 2) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">NAVAL LESSON 2/4 — NEXT-GEN EXPLOSIVE CANNON:</b> Adjust turret elevation with <b class="text-amber-300">[↑/↓ or W/S]</b> (or toggle Mouse-Aim <b class="text-sky-300">[M]</b>) to line up the dotted ballistic arc, and sink the Target with <b class="text-white">[SPACE]</b>!`;
    }
    const d = createShip({
      defId: 'viper',
      team: 'red',
      paletteKey: 'drone',
      isDrone: true,
      callsign: 'TARGET-HE',
      x: clamp(ps.x + 1700, 2000, WORLD_W - 2000),
      facing: -1
    });
    d.hp = 120;
    d.hpMax = 120;
  } else if (step === 3) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">NAVAL LESSON 3/4 — ASM MISSILES &amp; TORPEDOES:</b> Lock Target with <b class="text-emerald-300">[R]</b>, press <b class="text-rose-300">[Q]</b> to swap between <b>ASM-84 Missile</b> &amp; <b>MK-48 Torpedo</b>, and fire with <b class="text-rose-300">[X]</b> (or <b class="text-rose-300">[E]</b> ASM / <b class="text-sky-300">[Z]</b> Torpedo)!`;
    }
    ps.activeWeapon = 'ASM';
    const d = createShip({
      defId: 'arleigh',
      team: 'red',
      paletteKey: 'drone',
      isDrone: true,
      callsign: 'TARGET-ASM',
      x: clamp(ps.x + 2300, 2200, WORLD_W - 2200),
      facing: -1
    });
    d.hp = 140;
    d.hpMax = 140;
  } else if (step === 4) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">NAVAL LESSON 4/4 — EMERGENCY C-RAM &amp; CHAFF/DECOYS:</b> An Aggressor Warship is firing missiles &amp; torpedoes! Press <b class="text-amber-300">[T]</b> to manually arm <b>Emergency C-RAM</b> (20 ammo • 4/missile), press <b class="text-sky-300">[F]</b> for Chaff/Nixie Decoys, and sink the Aggressor!`;
    }
    const d = createShip({
      defId: 'arleigh',
      team: 'red',
      isDrone: false,
      callsign: 'AGGRESSOR-DD',
      x: clamp(ps.x + 2400, 2200, WORLD_W - 2200),
      facing: -1
    });
    d.hp = 200;
    d.hpMax = 200;
  }
}

export function handleSeaAcademyKill(victim, killer, weaponLabel) {
  if (victim.team !== 'red') return;
  if (state.match.academyStep === 1) {
    pushEventToast('LOCK TARGET WITH RADAR [R] BEFORE SINKING IT!', 'text-amber-300 border-amber-400');
    setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'sea_academy') setupSeaAcademyStep(1); }, 1000);
  } else if (state.match.academyStep === 2) {
    if (weaponLabel === 'HE SHELL' || weaponLabel === 'HYPER RAIL-HE') {
      pushEventToast('DIRECT EXPLOSIVE SHELL HIT — GREAT GUNNERY!', 'text-emerald-300 border-emerald-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'sea_academy') setupSeaAcademyStep(3); }, 1200);
    } else {
      pushEventToast('USE EXPLOSIVE SHELLS [SPACE] FOR THIS LESSON!', 'text-amber-300 border-amber-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'sea_academy') setupSeaAcademyStep(2); }, 1000);
    }
  } else if (state.match.academyStep === 3) {
    if (weaponLabel === 'ASM-84 HARPOON' || weaponLabel === 'MK-48 TORPEDO') {
      pushEventToast(`EXCELLENT ${weaponLabel} SINKING!`, 'text-emerald-300 border-emerald-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'sea_academy') setupSeaAcademyStep(4); }, 1200);
    } else {
      pushEventToast('SINK WITH ASM MISSILE [E] OR TORPEDO [Z]!', 'text-amber-300 border-amber-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'sea_academy') setupSeaAcademyStep(3); }, 1000);
    }
  } else if (state.match.academyStep === 4) {
    endMatch(true, 'Congratulations! You graduated from the Naval Academy — Radar, Heavy HE Shells, ASM Missiles, Torpedoes & CIWS!');
  }
}

// =========================================================================
// SEA MODE SETUP & SPAWN MANAGERS
// =========================================================================
export function spawnSeaFFAShip(slotIdx = 0) {
  const ids = ['arleigh', 'kraken', 'viper', 'titan'];
  const defId = ids[Math.floor(Math.random() * ids.length)];
  const pal = SEA_FFA_PALETTES[slotIdx % SEA_FFA_PALETTES.length];
  const cs = `${SEA_FFA_CALLSIGNS[slotIdx % SEA_FFA_CALLSIGNS.length]}-${(slotIdx % 9) + 1}`;
  const spawnX = 1600 + Math.random() * (WORLD_W - 3200);
  return createShip({
    defId,
    team: `sffa_${state.nextEntityId}`,
    paletteKey: pal,
    callsign: cs,
    x: spawnX,
    facing: spawnX < WORLD_W / 2 ? 1 : -1
  });
}

export function spawnSeaBomberWave(waveNum) {
  state.match.wave = waveNum;
  const diff = getStrikeDifficultyConfig();
  const count = clamp(2 + waveNum + diff.extraTargets, 2, 8);
  const pool = waveNum === 1 && diff.id === 'EASY' ? ['viper', 'arleigh'] : ['arleigh', 'kraken', 'viper', 'titan'];
  for (let i = 0; i < count; i++) {
    const s = createShip({
      defId: pool[(waveNum + i) % pool.length],
      team: 'red',
      callsign: `FLEET${waveNum}-${i + 1}`,
      x: clamp(5600 + i * 1450 + (Math.random() - 0.5) * 350, 4200, WORLD_W - 900),
      facing: -1
    });
    s.hp = Math.round(s.hp * diff.enemyHpMult);
    s.hpMax = s.hp;
  }
  pushEventToast(`ENEMY TASK FORCE WAVE ${waveNum} [${diff.label}] (${count} WARSHIPS) SPOTTED!`, 'text-rose-300 border-rose-400');
}

export function startSeaMenuBattle() {
  state.gameState = 'MENU';
  resetEntities();
  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.remove('hidden');
    document.getElementById('flight-hud').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
  }

  const ids = ['arleigh', 'kraken', 'viper', 'titan'];
  for (let i = 0; i < 4; i++) {
    createShip({
      defId: ids[i],
      team: 'blue',
      callsign: `BLUE-DD${i + 1}`,
      x: WORLD_W / 2 - 2200 + i * 380,
      facing: 1
    });
    createShip({
      defId: ids[(i + 1) % 4],
      team: 'red',
      callsign: `RED-DD${i + 1}`,
      x: WORLD_W / 2 + 2200 - i * 380,
      facing: -1
    });
  }
  state.cam.x = WORLD_W / 2;
  state.cam.y = SEA_SURFACE_Y - 190;
}

export function startSeaMission() {
  audio.init();
  audio.beep(880, 0.09, 0.06, 'square');
  resetEntities();
  state.gameState = 'PLAYING';

  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
    document.getElementById('flight-hud').classList.remove('hidden');
    document.getElementById('academy-banner').classList.add('hidden');
    const tokModal = document.getElementById('token-menu-modal');
    if (tokModal) tokModal.classList.add('hidden');
    if (state.isTouchDevice || state.mobileControlsForced) {
      document.getElementById('touch-ui').classList.remove('hidden');
    }
  }

  if (state.selectedMode === 'sea_bomber') {
    const diff = getStrikeDifficultyConfig();
    state.match.playerLives = diff.playerLives;
    state.playerPlane = createPlane({
      defId: state.selectedBomberId,
      team: 'blue',
      isPlayer: true,
      callsign: 'STRIKE-1',
      x: CARRIER_BLUE.x + 420,
      y: SEA_SURFACE_Y - 620,
      angle: -0.05,
      airborne: true
    });
    spawnSeaBomberWave(1);
    pushEventToast(`CARRIER STRIKE [${diff.label}]! BOMB ENEMY FLEET — LAND ON BLUE CARRIER TO REARM!`, 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'sea_token_war') {
    state.playerShip = createShip({
      defId: state.selectedShipId,
      team: 'blue',
      isPlayer: true,
      callsign: 'BLUE-1',
      x: 3200,
      facing: 1
    });
    state.killstreak.savedShip = state.playerShip;
    const bluePool = state.submarinesEnabled
      ? ['arleigh', 'kraken', 'viper', 'titan', 'virginia', 'arleigh', 'kraken']
      : ['arleigh', 'kraken', 'viper', 'titan', 'arleigh', 'kraken', 'viper'];
    for (let i = 0; i < 7; i++) {
      createShip({
        defId: bluePool[i % bluePool.length],
        team: 'blue',
        callsign: `BLUE-${i + 2}`,
        x: 1500 + i * 320,
        facing: 1
      });
    }
    const redPool = state.submarinesEnabled
      ? ['arleigh', 'kraken', 'viper', 'titan', 'virginia', 'ohio', 'arleigh', 'titan']
      : ['arleigh', 'kraken', 'viper', 'titan', 'arleigh', 'kraken', 'viper', 'titan'];
    for (let i = 0; i < 8; i++) {
      createShip({
        defId: redPool[i % redPool.length],
        team: 'red',
        callsign: `RED-${i + 1}`,
        x: WORLD_W - 1500 - i * 340,
        facing: -1
      });
    }
    pushEventToast('🪙 8v8 SEA TOKEN WAR! +5 TOKENS/KILL • [K] MENU: 10=SEAPLANE • 20=INDEPENDENCE X • 25=SEA HAWK!', 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'sea_dogfight') {
    state.playerShip = createShip({
      defId: state.selectedShipId,
      team: 'blue',
      isPlayer: true,
      callsign: 'BLUE-1',
      x: 3400,
      facing: 1
    });
    const blueIds = state.submarinesEnabled ? ['arleigh', 'kraken', 'virginia'] : ['arleigh', 'kraken', 'titan'];
    for (let i = 0; i < 3; i++) {
      createShip({
        defId: blueIds[i],
        team: 'blue',
        callsign: `BLUE-${i + 2}`,
        x: 2000 + i * 440,
        facing: 1
      });
    }
    const redIds = state.submarinesEnabled ? ['arleigh', 'kraken', 'virginia', 'titan'] : ['arleigh', 'kraken', 'viper', 'titan'];
    for (let i = 0; i < 4; i++) {
      createShip({
        defId: redIds[i],
        team: 'red',
        callsign: `RED-${i + 1}`,
        x: WORLD_W - 2200 - i * 480,
        facing: -1
      });
    }
    pushEventToast('4v4 FLEET BATTLE — FIRST ARMADA TO 12 SINKINGS WINS!', 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'sea_duel') {
    state.playerShip = createShip({
      defId: state.selectedShipId,
      team: 'blue',
      isPlayer: true,
      callsign: 'BLUE-1',
      x: WORLD_W / 2 - 2200,
      facing: 1
    });
    createShip({
      defId: 'titan',
      team: 'red',
      callsign: 'CRIMSON-BB',
      x: WORLD_W / 2 + 2200,
      facing: -1
    });
    pushEventToast('1v1 DREADNOUGHT DUEL — FIRST TO 3 SINKINGS WINS!', 'text-rose-300 border-rose-400');
  } else if (state.selectedMode === 'sea_ffa') {
    state.playerShip = createShip({
      defId: state.selectedShipId,
      team: 'blue',
      paletteKey: 'blue',
      isPlayer: true,
      callsign: 'VIPER-SEA',
      x: WORLD_W / 2 - 1200,
      facing: 1
    });
    for (let i = 0; i < 7; i++) {
      spawnSeaFFAShip(i);
    }
    pushEventToast('NAVAL FREE-FOR-ALL — 8 WARSHIPS, INFINITE LIVES!', 'text-purple-300 border-purple-400');
  } else if (state.selectedMode === 'sea_overpowered') {
    state.playerShip = createShip({
      defId: state.selectedShipId,
      team: 'blue',
      paletteKey: 'gold',
      isPlayer: true,
      isOverpowered: true,
      callsign: 'TITAN-OMEGA',
      x: 3400,
      facing: 1
    });
    createShip({ defId: 'arleigh', team: 'blue', callsign: 'ESCORT-2', x: 2400, facing: 1 });
    createShip({ defId: 'viper', team: 'blue', callsign: 'ESCORT-3', x: 2900, facing: 1 });
    const redPool = ['viper', 'arleigh', 'kraken', 'arleigh', 'viper', 'titan'];
    for (let i = 0; i < 6; i++) {
      createShip({
        defId: redPool[i % redPool.length],
        team: 'red',
        callsign: `HOSTILE-${i + 1}`,
        x: 6400 + i * 1250,
        facing: -1
      });
    }
    pushEventToast('⚡ ONLY YOU ARE OP! 5x RAIL-HE + 4x ASM SWARM + 4x HYPER TORPS! ⚡', 'text-yellow-300 border-yellow-400');
  } else if (state.selectedMode === 'sea_academy') {
    state.playerShip = createShip({
      defId: state.selectedShipId,
      team: 'blue',
      isPlayer: true,
      callsign: 'CADET-SEA',
      x: 3600,
      facing: 1
    });
    setupSeaAcademyStep(1);
  }

  if (state.playerShip) {
    state.cam.x = state.playerShip.x;
    state.cam.y = SEA_SURFACE_Y - 170;
  } else if (state.playerPlane) {
    state.cam.x = state.playerPlane.x;
    state.cam.y = state.playerPlane.y;
  }
}

export function maintainSeaSpawns(dt) {
  if (state.gameState === 'MENU') {
    const blueAlive = state.ships.filter((s) => s.team === 'blue' && s.alive).length;
    const redAlive = state.ships.filter((s) => s.team === 'red' && s.alive).length;
    const ids = ['arleigh', 'kraken', 'viper', 'titan'];
    if (blueAlive < 4) {
      createShip({ defId: ids[Math.floor(Math.random() * 4)], team: 'blue', callsign: 'BLUE-AI', x: 2600 + Math.random() * 1400, facing: 1 });
    }
    if (redAlive < 4) {
      createShip({ defId: ids[Math.floor(Math.random() * 4)], team: 'red', callsign: 'RED-AI', x: WORLD_W - 2600 - Math.random() * 1400, facing: -1 });
    }
    return;
  }

  if (state.gameState !== 'PLAYING') return;

  // Carrier Bomber Mode management
  if (state.selectedMode === 'sea_bomber') {
    const pilotActive = state.playerPilot && state.playerPilot.alive;
    const bomberActive = state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned;
    if (!bomberActive && !pilotActive) {
      state.match.respawnTimer -= dt;
      if (state.match.respawnTimer <= 0) {
        state.playerPlane = createPlane({
          defId: state.selectedBomberId,
          team: 'blue',
          isPlayer: true,
          callsign: 'STRIKE-1',
          x: CARRIER_BLUE.deckX1 + 95,
          y: CARRIER_BLUE.deckY - 11,
          angle: 0,
          airborne: false
        });
        state.playerPlane.throttle = 100;
        pushEventToast('FRESH BOMBER ON CARRIER DECK — THROTTLE UP & LAUNCH!', 'text-sky-300 border-sky-400');
      }
    }

    const redShips = state.ships.filter((s) => s.team === 'red' && s.alive).length;
    if (redShips === 0) {
      state.match.waveCooldown += dt;
      if (state.match.waveCooldown >= 2.6) {
        state.match.waveCooldown = 0;
        spawnSeaBomberWave(state.match.wave + 1);
      }
    }
    return;
  }

  // Ship PvP, 8v8 Sea Token War & Naval Academy player respawn
  const usingSeaTokenAir = Boolean(
    state.selectedMode === 'sea_token_war' &&
    (state.killstreak.activeStreak === 'seaplane' || state.killstreak.activeStreak === 'seahawk_plane') &&
    state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned
  );
  if (
    state.selectedMode === 'sea_token_war' &&
    (state.killstreak.activeStreak === 'seaplane' || state.killstreak.activeStreak === 'seahawk_plane') &&
    !usingSeaTokenAir
  ) {
    state.killstreak.activeStreak = null;
    if (state.killstreak.savedShip && state.killstreak.savedShip.alive) {
      state.killstreak.savedShip.isPlayer = true;
      state.playerShip = state.killstreak.savedShip;
      snapSeaCameraTo(state.playerShip.x + state.playerShip.facing * 230, SEA_SURFACE_Y - 175);
      pushEventToast(`AIR SORTIE ENDED — BACK ABOARD ${state.playerShip.def.name}!`, 'text-cyan-300 border-cyan-400');
    }
  }
  const playerShipActive = usingSeaTokenAir || (state.playerShip && state.playerShip.alive);
  if (!playerShipActive) {
    state.match.respawnTimer -= dt;
    if (state.match.respawnTimer <= 0) {
      const respawnX = state.selectedMode === 'sea_ffa'
        ? (2200 + Math.random() * (WORLD_W - 4400))
        : (state.selectedMode === 'sea_duel' ? WORLD_W / 2 - 2200 : 3200);
      state.playerShip = createShip({
        defId: state.selectedShipId,
        team: 'blue',
        paletteKey: state.selectedMode === 'sea_overpowered' ? 'gold' : 'blue',
        isPlayer: true,
        isOverpowered: state.selectedMode === 'sea_overpowered',
        callsign: state.selectedMode === 'sea_overpowered' ? 'TITAN-OMEGA' : 'BLUE-1',
        x: respawnX,
        facing: respawnX > WORLD_W / 2 ? -1 : 1
      });
      if (state.selectedMode === 'sea_ffa' || state.selectedMode === 'sea_overpowered') {
        pushEventToast('∞ LIVES — FRESH WARSHIP DEPLOYED!', 'text-amber-300 border-amber-400');
      }
      if (state.selectedMode === 'sea_academy') {
        setupSeaAcademyStep(state.match.academyStep);
      }
    }
  }

  if (state.selectedMode === 'sea_ffa') {
    const aiCount = state.ships.filter((s) => !s.isPlayer && s.alive).length;
    if (aiCount < 7) {
      spawnSeaFFAShip(Math.floor(Math.random() * 16));
    }
  } else if (state.selectedMode === 'sea_overpowered') {
    const blueEscorts = state.ships.filter((s) => s.team === 'blue' && !s.isPlayer && s.alive).length;
    if (blueEscorts < 2) {
      createShip({ defId: blueEscorts === 0 ? 'arleigh' : 'viper', team: 'blue', callsign: `ESCORT-${blueEscorts + 2}`, x: 2200 + blueEscorts * 480, facing: 1 });
    }
    const redActive = state.ships.filter((s) => s.team === 'red' && s.alive).length;
    const ids = ['viper', 'arleigh', 'kraken', 'titan'];
    if (redActive < 6) {
      const px = state.playerShip ? state.playerShip.x : 4000;
      const spawnEast = px < WORLD_W * 0.65;
      createShip({
        defId: ids[Math.floor(Math.random() * ids.length)],
        team: 'red',
        callsign: `HOSTILE-${Math.floor(Math.random() * 90) + 10}`,
        x: spawnEast ? clamp(px + 2800 + Math.random() * 2400, 2600, WORLD_W - 1000) : clamp(px - 2800 - Math.random() * 2400, 1000, WORLD_W - 2600),
        facing: spawnEast ? -1 : 1
      });
    }
  } else if (state.selectedMode === 'sea_token_war') {
    const blueAI = state.ships.filter((s) => s.team === 'blue' && !s.isPlayer && s.alive).length;
    const redAI = state.ships.filter((s) => s.team === 'red' && s.alive).length;
    const pool = state.submarinesEnabled ? ['arleigh', 'kraken', 'viper', 'titan', 'virginia'] : ['arleigh', 'kraken', 'viper', 'titan'];
    if (blueAI < 7) {
      createShip({ defId: pool[Math.floor(Math.random() * pool.length)], team: 'blue', callsign: `BLUE-${blueAI + 2}`, x: 1400 + Math.random() * 1800, facing: 1 });
    }
    if (redAI < 8) {
      createShip({ defId: pool[Math.floor(Math.random() * pool.length)], team: 'red', callsign: `RED-${redAI + 1}`, x: WORLD_W - 1400 - Math.random() * 1800, facing: -1 });
    }
  } else if (state.selectedMode === 'sea_dogfight') {
    const blueAI = state.ships.filter((s) => s.team === 'blue' && !s.isPlayer && s.alive).length;
    const redAI = state.ships.filter((s) => s.team === 'red' && s.alive).length;
    const ids = ['arleigh', 'kraken', 'viper', 'titan'];
    if (blueAI < 3) {
      createShip({ defId: ids[Math.floor(Math.random() * 4)], team: 'blue', callsign: `BLUE-${blueAI + 2}`, x: 1400 + Math.random() * 1400, facing: 1 });
    }
    if (redAI < 4) {
      createShip({ defId: ids[Math.floor(Math.random() * 4)], team: 'red', callsign: `RED-${redAI + 1}`, x: WORLD_W - 1400 - Math.random() * 1400, facing: -1 });
    }
  } else if (state.selectedMode === 'sea_duel') {
    const redActive = state.ships.filter((s) => s.team === 'red' && s.alive).length;
    if (redActive < 1) {
      createShip({ defId: 'titan', team: 'red', callsign: 'CRIMSON-BB', x: WORLD_W / 2 + 2200, facing: -1 });
    }
  } else if (state.selectedMode === 'sea_academy') {
    if (state.match.academyStep === 1 && state.playerShip && state.playerShip.radarTarget && state.playerShip.radarTarget.alive) {
      state.match.academyDoneTimer += dt;
      if (state.match.academyDoneTimer > 0.65) {
        state.match.academyDoneTimer = 0;
        audio.playRepairChime();
        pushEventToast('NAVAL RADAR STT LOCK CONFIRMED!', 'text-emerald-300 border-emerald-400');
        setupSeaAcademyStep(2);
      }
    }
  }
}
