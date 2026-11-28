// Ground combat damage, Convoy Strike, Base Bombing, Tank PvP modes, and 4-step Tank Academy.
import { WORLD_W, clamp } from './constants.js';
import {
  GROUND_BASE_Y,
  GROUND_BLUE_BASE,
  GROUND_RED_BASE,
  TANK_FFA_CALLSIGNS
} from './groundConstants.js';
import { audio } from './audio.js';
import { state, resetEntities, pushEventToast } from './state.js';
import { createPlane } from './entities.js';
import { createTank, createGroundTarget } from './groundEntities.js';
import { spawnExplosion, endMatch } from './combat.js';

const TANK_FFA_PALETTES = ['red', 'emerald', 'purple', 'gold', 'cyan', 'drone'];

export function isGroundStrikeMode(mode = state.selectedMode) {
  return mode === 'ground_convoy' || mode === 'ground_base';
}

export function applyTankDamage(victim, amount, attacker, hitX, hitY, weaponLabel = 'HE SHELL') {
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
  const sy = hitY !== undefined ? hitY : victim.y - 16;
  for (let i = 0; i < 6; i++) {
    state.particles.push({
      x: sx,
      y: sy,
      vx: (Math.random() - 0.5) * 140,
      vy: -30 - Math.random() * 100,
      size: 4 + Math.random() * 3,
      color: i % 2 === 0 ? '#fef08a' : '#fb923c',
      life: 0.26,
      maxLife: 0.26
    });
  }

  if (victim.isPlayer && state.gameState === 'PLAYING') {
    state.cam.shake = Math.max(state.cam.shake, 4.8);
  }

  if (victim.hp <= 0) {
    destroyTank(victim, attacker, weaponLabel);
  }
}

export function destroyTank(victim, killer, weaponLabel = 'DESTROYED') {
  if (!victim || !victim.alive) return;
  victim.alive = false;
  victim.hp = 0;
  spawnExplosion(victim.x, victim.y - 14, true);

  for (const t of state.tanks) {
    if (t.radarTarget === victim) t.radarTarget = null;
  }
  for (const p of state.planes) {
    if (p.radarTarget === victim) p.radarTarget = null;
  }

  const creditTeam = killer && killer.team !== victim.team ? killer.team : (victim.team === 'blue' ? 'red' : 'blue');

  if (state.gameState === 'PLAYING') {
    if (state.selectedMode === 'ground_academy') {
      handleGroundAcademyKill(victim, killer, weaponLabel);
    } else if (state.selectedMode === 'ground_ffa') {
      if (killer && killer.isPlayer) {
        state.match.blueScore++;
        pushEventToast(`KNOCKED OUT ${victim.callsign} [${weaponLabel}]!`, 'text-purple-300 border-purple-400');
      } else if (killer && !killer.isPlayer) {
        state.match.redScore++;
        if (victim.isPlayer) {
          pushEventToast(`DESTROYED BY ${killer.callsign} [${weaponLabel}] — ∞ LIVES!`, 'text-rose-300 border-rose-400');
        }
      }
    } else {
      if (creditTeam === 'blue') state.match.blueScore++;
      else state.match.redScore++;

      if (killer && killer.isPlayer) {
        pushEventToast(`TANK DESTROYED! ${victim.def.name} [${weaponLabel}]`, 'text-amber-300 border-amber-400');
      } else if (victim.isPlayer) {
        pushEventToast(`TANK KNOCKED OUT [${weaponLabel}]`, 'text-rose-300 border-rose-400');
      }
    }

    if (victim.isPlayer) {
      state.match.playerDeaths++;
      state.match.respawnTimer = (state.selectedMode === 'ground_ffa' || state.selectedMode === 'ground_overpowered') ? 1.6 : 2.4;
    }

    checkGroundWinConditions();
  }
}

export function applyGroundTargetDamage(target, amount, attacker, hitX, hitY, weaponLabel = 'NAVAL BOMB') {
  if (!target || !target.alive) return;
  target.hp -= amount;
  for (let i = 0; i < 6; i++) {
    state.particles.push({
      x: hitX !== undefined ? hitX : target.x,
      y: hitY !== undefined ? hitY : target.y - 14,
      vx: (Math.random() - 0.5) * 140,
      vy: -30 - Math.random() * 100,
      size: 4 + Math.random() * 3,
      color: i % 2 === 0 ? '#fef08a' : '#fb923c',
      life: 0.25,
      maxLife: 0.25
    });
  }
  if (target.hp <= 0) {
    destroyGroundTarget(target, attacker, weaponLabel);
  }
}

export function destroyGroundTarget(target, killer, weaponLabel = 'BOMB') {
  if (!target || !target.alive) return;
  target.alive = false;
  target.hp = 0;
  spawnExplosion(target.x, target.y - 16, true);

  for (const p of state.planes) {
    if (p.radarTarget === target) p.radarTarget = null;
  }

  if (state.gameState === 'PLAYING' && target.team === 'red') {
    if (target.isPrimaryObjective) {
      state.match.blueScore++;
      pushEventToast(`OBJECTIVE DESTROYED: ${target.callsign} [${weaponLabel}]!`, 'text-amber-300 border-amber-400');
    } else {
      pushEventToast(`AA DEFENSE KNOCKED OUT: ${target.callsign} [${weaponLabel}]!`, 'text-emerald-300 border-emerald-400');
    }
    checkGroundWinConditions();
  }
}

export function checkGroundWinConditions() {
  if (state.gameState !== 'PLAYING') return;
  if (state.selectedMode === 'ground_dogfight') {
    if (state.match.blueScore >= 12) {
      endMatch(true, `Blue Armored Division captured the ridge (${state.match.blueScore} - ${state.match.redScore})!`);
    } else if (state.match.redScore >= 12) {
      endMatch(false, `Red Armored Division overran the sector (${state.match.redScore} - ${state.match.blueScore}).`);
    }
  } else if (state.selectedMode === 'ground_duel') {
    if (state.match.blueScore >= 3) {
      endMatch(true, `You defeated the Red Ace Tank in 1v1 combat (${state.match.blueScore} - ${state.match.redScore})!`);
    } else if (state.match.redScore >= 3) {
      endMatch(false, `Red Ace Tank won the 1v1 Duel (${state.match.redScore} - ${state.match.blueScore}).`);
    }
  } else if (state.selectedMode === 'ground_base') {
    const remainingPrimary = state.groundTargets.filter((gt) => gt.team === 'red' && gt.isPrimaryObjective && gt.alive).length;
    if (remainingPrimary === 0 && state.match.blueScore > 0) {
      endMatch(true, `Enemy Military Base completely leveled! (${state.match.blueScore} Primary Targets Destroyed!)`);
    }
  }
}

// =========================================================================
// TANK ACADEMY — 4-LESSON INTERACTIVE ARMORED COMBAT TUTORIAL
// =========================================================================
export function setupGroundAcademyStep(step) {
  state.match.academyStep = step;
  state.tanks = state.tanks.filter((t) => t.isPlayer && t.alive);
  state.missiles = [];
  state.shells = [];
  state.bullets = [];

  const pt = state.playerTank;
  if (!pt || !pt.alive) return;
  pt.hp = pt.hpMax;
  pt.comp.radar = 1;
  pt.comp.weapons = 1;
  pt.comp.engine = 1;
  pt.comp.hull = 1;
  pt.shellAmmo = Math.max(pt.shellAmmo, 50);
  pt.atgmAmmo = Math.max(pt.atgmAmmo, 2);
  pt.cmAmmo = Math.max(pt.cmAmmo, 16);

  const banner = typeof document !== 'undefined' ? document.getElementById('academy-banner') : null;
  if (banner) banner.classList.remove('hidden');

  if (step === 1) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">TANK LESSON 1/4 — RADAR &amp; FIRE-CONTROL AIM:</b> Press <b class="text-emerald-300">[R]</b> to lock the Orange Target Tank ahead! Notice the radar calculates predicted speed &amp; exact cannon elevation (<b>AIM EL XX°</b>)!`;
    }
    createTank({
      defId: 'bradley',
      team: 'red',
      paletteKey: 'drone',
      isDrone: true,
      callsign: 'DRONE-T1',
      x: clamp(pt.x + 1500, 2200, WORLD_W - 2200),
      facing: -1
    });
  } else if (step === 2) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">TANK LESSON 2/4 — LONG-RANGE EXPLOSIVE SHELLS:</b> Lock target with <b class="text-emerald-300">[R]</b>, match the radar's recommended elevation with <b class="text-amber-300">[↑/↓ W/S]</b> (or Mouse <b class="text-sky-300">[M]</b>), and destroy the tank with <b class="text-white">[SPACE]</b>!`;
    }
    const d = createTank({
      defId: 'bradley',
      team: 'red',
      paletteKey: 'drone',
      isDrone: true,
      callsign: 'DRONE-HE',
      x: clamp(pt.x + 1750, 2200, WORLD_W - 2200),
      facing: -1
    });
    d.hp = 110;
    d.hpMax = 110;
  } else if (step === 3) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">TANK LESSON 3/4 — ANTI-TANK GUIDED MISSILE (ATGM):</b> Lock the target with <b class="text-emerald-300">[R]</b> and fire an <b>ATGM</b> with <b class="text-orange-300">[X]</b> (or <b class="text-orange-300">[E]</b>) to loft over rough hills and smash its armor!`;
    }
    const d = createTank({
      defId: 'abrams',
      team: 'red',
      paletteKey: 'drone',
      isDrone: true,
      callsign: 'DRONE-ATGM',
      x: clamp(pt.x + 1900, 2200, WORLD_W - 2200),
      facing: -1
    });
    d.hp = 150;
    d.hpMax = 150;
  } else if (step === 4) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">TANK LESSON 4/4 — FLARES / SMOKE &amp; ARMORED DUEL:</b> An Aggressor MBT is locking you &amp; firing an ATGM! Press <b class="text-sky-300">[F]</b> to pop IR Flares/Smoke to decoy its missile, use rough ridges for cover, and destroy the Aggressor!`;
    }
    const d = createTank({
      defId: 't90m',
      team: 'red',
      isDrone: false,
      callsign: 'AGGRESSOR-T',
      x: clamp(pt.x + 2100, 2200, WORLD_W - 2200),
      facing: -1
    });
    d.hp = 210;
    d.hpMax = 210;
  }
}

export function handleGroundAcademyKill(victim, killer, weaponLabel) {
  if (victim.team !== 'red') return;
  if (state.match.academyStep === 1) {
    pushEventToast('LOCK TARGET WITH RADAR [R] BEFORE DESTROYING IT!', 'text-amber-300 border-amber-400');
    setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'ground_academy') setupGroundAcademyStep(1); }, 1000);
  } else if (state.match.academyStep === 2) {
    if (weaponLabel === 'HE SHELL' || weaponLabel === 'HYPER RAIL-HE') {
      pushEventToast('DIRECT EXPLOSIVE SHELL HIT — GREAT GUNNERY!', 'text-emerald-300 border-emerald-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'ground_academy') setupGroundAcademyStep(3); }, 1200);
    } else {
      pushEventToast('USE EXPLOSIVE CANNON [SPACE] FOR THIS LESSON!', 'text-amber-300 border-amber-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'ground_academy') setupGroundAcademyStep(2); }, 1000);
    }
  } else if (state.match.academyStep === 3) {
    if (weaponLabel === 'ATGM' || weaponLabel === 'HYPER ATGM') {
      pushEventToast('DIRECT ATGM ARMOR KILL!', 'text-emerald-300 border-emerald-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'ground_academy') setupGroundAcademyStep(4); }, 1200);
    } else {
      pushEventToast('USE ANTI-TANK MISSILE [X] FOR THIS LESSON!', 'text-amber-300 border-amber-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'ground_academy') setupGroundAcademyStep(3); }, 1000);
    }
  } else if (state.match.academyStep === 4) {
    endMatch(true, 'Congratulations! You graduated from Tank Academy — Radar Fire-Control, Explosive Shells, ATGMs & Flares!');
  }
}

// =========================================================================
// CONVOY STRIKE, BASE BOMBING, AND TANK MODE SPAWN MANAGERS
// =========================================================================
export function spawnConvoyWave(waveNum) {
  state.match.wave = waveNum;
  const truckCount = Math.min(7, 4 + waveNum);
  const startX = 6400;
  for (let i = 0; i < truckCount; i++) {
    createGroundTarget({
      kind: 'truck',
      team: 'red',
      callsign: `SUPPLY-${i + 1}`,
      x: startX + i * 320,
      hp: 110,
      width: 56,
      height: 26,
      moveSpeed: 54,
      facing: 1,
      isPrimaryObjective: true
    });
  }
  // Convoy Escort AAA Gun Trucks
  createGroundTarget({
    kind: 'aaa_truck',
    team: 'red',
    callsign: 'ESCORT-AA1',
    x: startX - 240,
    hp: 120,
    width: 54,
    height: 28,
    moveSpeed: 54,
    facing: 1,
    isPrimaryObjective: false,
    hasAA: true
  });
  createGroundTarget({
    kind: 'aaa_truck',
    team: 'red',
    callsign: 'ESCORT-AA2',
    x: startX + truckCount * 320,
    hp: 120,
    width: 54,
    height: 28,
    moveSpeed: 54,
    facing: 1,
    isPrimaryObjective: false,
    hasAA: true
  });

  // Airborne Fighter Escorts attacking the player bomber!
  const escortCount = Math.min(3, 1 + Math.floor((waveNum + 1) / 2));
  for (let e = 0; e < escortCount; e++) {
    const f = createPlane({
      defId: e % 2 === 0 ? 'sabre' : 'mig21',
      team: 'red',
      callsign: `ESCORT-${e + 1}`,
      x: startX + 900 + e * 550,
      y: GROUND_BASE_Y - 1150 - e * 140,
      angle: Math.PI,
      airborne: true
    });
    f.sarhAmmo = 0;
    f.irAmmo = 2;
  }

  pushEventToast(`CONVOY WAVE ${waveNum}: ${truckCount} SUPPLY TRUCKS + FIGHTER ESCORTS!`, 'text-amber-300 border-amber-400');
}

export function spawnEnemyBaseTargets() {
  const bx = GROUND_RED_BASE.x1;
  // 5 Primary Base Bombing Structures
  createGroundTarget({ kind: 'bunker', team: 'red', callsign: 'WEST BUNKER', x: bx + 220, hp: 180, width: 78, height: 34, isPrimaryObjective: true });
  createGroundTarget({ kind: 'depot', team: 'red', callsign: 'FUEL DEPOT', x: bx + 540, hp: 160, width: 84, height: 38, isPrimaryObjective: true });
  createGroundTarget({ kind: 'hq', team: 'red', callsign: 'COMMAND HQ', x: bx + 920, hp: 240, width: 96, height: 48, isPrimaryObjective: true });
  createGroundTarget({ kind: 'radar_site', team: 'red', callsign: 'AIRBASE RADAR', x: bx + 1280, hp: 160, width: 70, height: 46, isPrimaryObjective: true });
  createGroundTarget({ kind: 'bunker', team: 'red', callsign: 'EAST HANGAR', x: bx + 1620, hp: 190, width: 88, height: 40, isPrimaryObjective: true });

  // Anti-Air Defense Net: SAM Missile Launchers + Anti-Air Flak Guns!
  createGroundTarget({ kind: 'aaa_gun', team: 'red', callsign: 'AAA-WEST', x: bx - 140, hp: 110, width: 46, height: 26, isPrimaryObjective: false, hasAA: true });
  createGroundTarget({ kind: 'sam_site', team: 'red', callsign: 'SAM-ALPHA', x: bx + 380, hp: 130, width: 56, height: 30, isPrimaryObjective: false, hasSAM: true });
  createGroundTarget({ kind: 'aaa_gun', team: 'red', callsign: 'AAA-CENTER', x: bx + 740, hp: 110, width: 46, height: 26, isPrimaryObjective: false, hasAA: true });
  createGroundTarget({ kind: 'sam_site', team: 'red', callsign: 'SAM-BRAVO', x: bx + 1120, hp: 130, width: 56, height: 30, isPrimaryObjective: false, hasSAM: true });
  createGroundTarget({ kind: 'aaa_gun', team: 'red', callsign: 'AAA-EAST', x: bx + 1460, hp: 110, width: 46, height: 26, isPrimaryObjective: false, hasAA: true });
}

export function spawnTankFFACombatant(slotIdx = 0) {
  const ids = ['abrams', 't90m', 'leopard', 'bradley'];
  const defId = ids[Math.floor(Math.random() * ids.length)];
  const pal = TANK_FFA_PALETTES[slotIdx % TANK_FFA_PALETTES.length];
  const cs = `${TANK_FFA_CALLSIGNS[slotIdx % TANK_FFA_CALLSIGNS.length]}-${(slotIdx % 9) + 1}`;
  const spawnX = 2000 + Math.random() * (WORLD_W - 4400);
  return createTank({
    defId,
    team: `tffa_${state.nextEntityId}`,
    paletteKey: pal,
    callsign: cs,
    x: spawnX,
    facing: spawnX < WORLD_W / 2 ? 1 : -1
  });
}

export function startGroundMenuBattle() {
  state.gameState = 'MENU';
  resetEntities();
  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.remove('hidden');
    document.getElementById('flight-hud').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
  }

  const ids = ['abrams', 't90m', 'leopard', 'bradley'];
  for (let i = 0; i < 4; i++) {
    createTank({ defId: ids[i], team: 'blue', callsign: `BLUE-T${i + 1}`, x: 5200 + i * 320, facing: 1 });
    createTank({ defId: ids[(i + 1) % 4], team: 'red', callsign: `RED-T${i + 1}`, x: 9600 - i * 320, facing: -1 });
  }
  state.cam.x = 7400;
  state.cam.y = GROUND_BASE_Y - 260;
}

export function startGroundMission() {
  audio.init();
  audio.beep(880, 0.09, 0.06, 'square');
  resetEntities();
  state.gameState = 'PLAYING';

  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
    document.getElementById('flight-hud').classList.remove('hidden');
    document.getElementById('academy-banner').classList.add('hidden');
    if (state.isTouchDevice) {
      document.getElementById('touch-ui').classList.remove('hidden');
    }
  }

  if (state.selectedMode === 'ground_convoy') {
    state.playerPlane = createPlane({
      defId: state.selectedBomberId,
      team: 'blue',
      isPlayer: true,
      callsign: 'HAWK-1',
      x: 2000,
      y: GROUND_BASE_Y - 820,
      angle: -0.04,
      airborne: true
    });
    spawnConvoyWave(1);
    pushEventToast('CONVOY STRIKE! BOMB RED SUPPLY TRUCKS — WATCH FOR ESCORTS & POP FLARES [F]!', 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'ground_base') {
    state.playerPlane = createPlane({
      defId: state.selectedBomberId,
      team: 'blue',
      isPlayer: true,
      callsign: 'EAGLE-1',
      x: 2200,
      y: GROUND_BASE_Y - 920,
      angle: -0.04,
      airborne: true
    });
    spawnEnemyBaseTargets();
    pushEventToast('BASE BOMBING! DESTROY 5 RED BASE STRUCTURES — DODGE SAM MISSILES & AAA GUNS [F]!', 'text-rose-300 border-rose-400');
  } else if (state.selectedMode === 'ground_dogfight') {
    state.playerTank = createTank({ defId: state.selectedTankId, team: 'blue', isPlayer: true, callsign: 'ARMOR-1', x: 3400, facing: 1 });
    const blueIds = ['abrams', 'leopard', 'bradley'];
    for (let i = 0; i < 3; i++) {
      createTank({ defId: blueIds[i], team: 'blue', callsign: `BLUE-T${i + 2}`, x: 2200 + i * 360, facing: 1 });
    }
    const redIds = ['t90m', 'abrams', 'leopard', 'bradley'];
    for (let i = 0; i < 4; i++) {
      createTank({ defId: redIds[i], team: 'red', callsign: `RED-T${i + 1}`, x: 11200 - i * 380, facing: -1 });
    }
    pushEventToast('4v4 TANK BATTLE — ROUGH TERRAIN, RADAR FIRE-CONTROL, FIRST TO 12 KILLS!', 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'ground_duel') {
    state.playerTank = createTank({ defId: state.selectedTankId, team: 'blue', isPlayer: true, callsign: 'ARMOR-1', x: 5200, facing: 1 });
    createTank({ defId: 't90m', team: 'red', callsign: 'IRON-ACE', x: 8800, facing: -1 });
    pushEventToast('1v1 TANK DUEL — LOCK WITH [R] FOR PREDICTIVE ELEVATION! (FIRST TO 3)', 'text-rose-300 border-rose-400');
  } else if (state.selectedMode === 'ground_ffa') {
    state.playerTank = createTank({ defId: state.selectedTankId, team: 'blue', paletteKey: 'blue', isPlayer: true, callsign: 'ARMOR-1', x: 6400, facing: 1 });
    for (let i = 0; i < 7; i++) {
      spawnTankFFACombatant(i);
    }
    pushEventToast('TANK FREE-FOR-ALL — 8 TANKS ON ROUGH TERRAIN, INFINITE LIVES!', 'text-purple-300 border-purple-400');
  } else if (state.selectedMode === 'ground_overpowered') {
    state.playerTank = createTank({
      defId: state.selectedTankId,
      team: 'blue',
      paletteKey: 'gold',
      isPlayer: true,
      isOverpowered: true,
      callsign: 'OMEGA-MBT',
      x: 3600,
      facing: 1
    });
    createTank({ defId: 'abrams', team: 'blue', callsign: 'ESCORT-T2', x: 2600, facing: 1 });
    createTank({ defId: 'bradley', team: 'blue', callsign: 'ESCORT-T3', x: 3000, facing: 1 });
    const redPool = ['bradley', 't90m', 'abrams', 'leopard', 't90m', 'bradley'];
    for (let i = 0; i < 6; i++) {
      createTank({ defId: redPool[i % redPool.length], team: 'red', callsign: `HOSTILE-T${i + 1}`, x: 6200 + i * 1050, facing: -1 });
    }
    pushEventToast('⚡ ONLY YOU ARE OP! 5x RAIL-HE + 4x ATGM SWARM + 6x ARMOR! ⚡', 'text-yellow-300 border-yellow-400');
  } else if (state.selectedMode === 'ground_academy') {
    state.playerTank = createTank({ defId: state.selectedTankId, team: 'blue', isPlayer: true, callsign: 'CADET-T1', x: 4200, facing: 1 });
    setupGroundAcademyStep(1);
  }

  if (state.playerTank) {
    state.cam.x = state.playerTank.x;
    state.cam.y = state.playerTank.y - 160;
  } else if (state.playerPlane) {
    state.cam.x = state.playerPlane.x;
    state.cam.y = state.playerPlane.y;
  }
}

export function maintainGroundSpawns(dt) {
  if (state.gameState === 'MENU') {
    const blueAlive = state.tanks.filter((t) => t.team === 'blue' && t.alive).length;
    const redAlive = state.tanks.filter((t) => t.team === 'red' && t.alive).length;
    const ids = ['abrams', 't90m', 'leopard', 'bradley'];
    if (blueAlive < 4) createTank({ defId: ids[Math.floor(Math.random() * 4)], team: 'blue', callsign: 'BLUE-T', x: 3400 + Math.random() * 1400, facing: 1 });
    if (redAlive < 4) createTank({ defId: ids[Math.floor(Math.random() * 4)], team: 'red', callsign: 'RED-T', x: 10200 + Math.random() * 1400, facing: -1 });
    return;
  }

  if (state.gameState !== 'PLAYING') return;

  // Ground Strike modes (Convoy Strike & Base Bombing)
  if (isGroundStrikeMode()) {
    const pilotActive = state.playerPilot && state.playerPilot.alive;
    const jetActive = state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned;
    if (!jetActive && !pilotActive) {
      state.match.respawnTimer -= dt;
      if (state.match.respawnTimer <= 0) {
        state.playerPlane = createPlane({
          defId: state.selectedBomberId,
          team: 'blue',
          isPlayer: true,
          callsign: state.selectedMode === 'ground_convoy' ? 'HAWK-1' : 'EAGLE-1',
          x: GROUND_BLUE_BASE.x1 + 95,
          y: GROUND_BLUE_BASE.y - 11,
          angle: 0,
          airborne: false
        });
        state.playerPlane.throttle = 100;
        pushEventToast('FRESH STRIKE AIRCRAFT ON RUNWAY — THROTTLE UP & TAKE OFF!', 'text-sky-300 border-sky-400');
      }
    }

    if (state.selectedMode === 'ground_convoy') {
      const trucksLeft = state.groundTargets.filter((gt) => gt.team === 'red' && gt.isPrimaryObjective && gt.alive).length;
      if (trucksLeft === 0) {
        state.match.waveCooldown += dt;
        if (state.match.waveCooldown >= 2.6) {
          state.match.waveCooldown = 0;
          state.groundTargets = [];
          spawnConvoyWave(state.match.wave + 1);
        }
      }
    }
    return;
  }

  // Tank PvP & Tank Academy player respawn
  const tankActive = state.playerTank && state.playerTank.alive;
  if (!tankActive) {
    state.match.respawnTimer -= dt;
    if (state.match.respawnTimer <= 0) {
      const respawnX = state.selectedMode === 'ground_ffa'
        ? (2400 + Math.random() * (WORLD_W - 4800))
        : (state.selectedMode === 'ground_duel' ? 5200 : 3400);
      state.playerTank = createTank({
        defId: state.selectedTankId,
        team: 'blue',
        paletteKey: state.selectedMode === 'ground_overpowered' ? 'gold' : 'blue',
        isPlayer: true,
        isOverpowered: state.selectedMode === 'ground_overpowered',
        callsign: state.selectedMode === 'ground_overpowered' ? 'OMEGA-MBT' : 'ARMOR-1',
        x: respawnX,
        facing: respawnX > WORLD_W / 2 ? -1 : 1
      });
      if (state.selectedMode === 'ground_ffa' || state.selectedMode === 'ground_overpowered') {
        pushEventToast('∞ LIVES — FRESH TANK DEPLOYED!', 'text-amber-300 border-amber-400');
      }
      if (state.selectedMode === 'ground_academy') {
        setupGroundAcademyStep(state.match.academyStep);
      }
    }
  }

  if (state.selectedMode === 'ground_ffa') {
    const aiCount = state.tanks.filter((t) => !t.isPlayer && t.alive).length;
    if (aiCount < 7) spawnTankFFACombatant(Math.floor(Math.random() * 16));
  } else if (state.selectedMode === 'ground_overpowered') {
    const blueEscorts = state.tanks.filter((t) => t.team === 'blue' && !t.isPlayer && t.alive).length;
    if (blueEscorts < 2) {
      createTank({ defId: blueEscorts === 0 ? 'abrams' : 'bradley', team: 'blue', callsign: `ESCORT-T${blueEscorts + 2}`, x: 2400 + blueEscorts * 420, facing: 1 });
    }
    const redActive = state.tanks.filter((t) => t.team === 'red' && t.alive).length;
    const ids = ['bradley', 't90m', 'abrams', 'leopard'];
    if (redActive < 6) {
      const px = state.playerTank ? state.playerTank.x : 4000;
      const spawnEast = px < WORLD_W * 0.65;
      createTank({
        defId: ids[Math.floor(Math.random() * ids.length)],
        team: 'red',
        callsign: `HOSTILE-T${Math.floor(Math.random() * 90) + 10}`,
        x: spawnEast ? clamp(px + 2400 + Math.random() * 2000, 2600, 13000) : clamp(px - 2400 - Math.random() * 2000, 2000, 12600),
        facing: spawnEast ? -1 : 1
      });
    }
  } else if (state.selectedMode === 'ground_dogfight') {
    const blueAI = state.tanks.filter((t) => t.team === 'blue' && !t.isPlayer && t.alive).length;
    const redAI = state.tanks.filter((t) => t.team === 'red' && t.alive).length;
    const ids = ['abrams', 't90m', 'leopard', 'bradley'];
    if (blueAI < 3) createTank({ defId: ids[Math.floor(Math.random() * 4)], team: 'blue', callsign: `BLUE-T${blueAI + 2}`, x: 2000 + Math.random() * 1400, facing: 1 });
    if (redAI < 4) createTank({ defId: ids[Math.floor(Math.random() * 4)], team: 'red', callsign: `RED-T${redAI + 1}`, x: 11000 + Math.random() * 1400, facing: -1 });
  } else if (state.selectedMode === 'ground_duel') {
    const redActive = state.tanks.filter((t) => t.team === 'red' && t.alive).length;
    if (redActive < 1) createTank({ defId: 't90m', team: 'red', callsign: 'IRON-ACE', x: 8800, facing: -1 });
  } else if (state.selectedMode === 'ground_academy') {
    if (state.match.academyStep === 1 && state.playerTank && state.playerTank.radarTarget && state.playerTank.radarTarget.alive) {
      state.match.academyDoneTimer += dt;
      if (state.match.academyDoneTimer > 0.65) {
        state.match.academyDoneTimer = 0;
        audio.playRepairChime();
        pushEventToast('TANK RADAR LOCK & FIRE-CONTROL SOLUTION CONFIRMED!', 'text-emerald-300 border-emerald-400');
        setupGroundAcademyStep(2);
      }
    }
  }
}
