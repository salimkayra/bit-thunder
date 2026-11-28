// Scenario setup, background battle, survival waves, and reinforcement spawn managers.
import { WORLD_W, BASE_Y, BASES, FFA_CALLSIGNS, FFA_PALETTES, clamp } from './constants.js';
import { audio } from './audio.js';
import { state, resetEntities, pushEventToast } from './state.js';
import { createPlane } from './entities.js';
import { createGroundTarget } from './groundEntities.js';
import { setupAcademyStep } from './combat.js';
import { startSeaMenuBattle, startSeaMission } from './seaCombat.js';
import { startGroundMenuBattle, startGroundMission, spawnDefendAirWave } from './groundCombat.js';
import { startHeliMenuBattle, startHeliMission } from './helicopters.js';
import { startCombinedMenuBattle, startCombinedMission } from './combined.js';
import { renderModeGrid, renderPlaneCards, updateMenuTextForTheater, syncHUDLabelsForMode } from './hud.js';

export function setTheater(nextTheater) {
  const valid = ['AIR', 'SEA', 'GROUND', 'HELI', 'COMBINED'];
  const normalized = valid.includes(nextTheater) ? nextTheater : 'AIR';
  state.theater = normalized;
  const defaults = {
    AIR: 'dogfight',
    SEA: 'sea_bomber',
    GROUND: 'ground_convoy',
    HELI: 'heli_dogfight',
    COMBINED: 'combined_8v8'
  };
  state.selectedMode = defaults[normalized];
  renderModeGrid();
  renderPlaneCards();
  updateMenuTextForTheater();
  startActiveMenuBattle();
}

export function startActiveMenuBattle() {
  if (state.theater === 'SEA') {
    startSeaMenuBattle();
  } else if (state.theater === 'GROUND') {
    startGroundMenuBattle();
  } else if (state.theater === 'HELI') {
    startHeliMenuBattle();
  } else if (state.theater === 'COMBINED') {
    startCombinedMenuBattle();
  } else {
    startMenuBackgroundBattle();
  }
}

export function startActiveMission() {
  syncHUDLabelsForMode();
  if (state.theater === 'SEA') {
    startSeaMission();
  } else if (state.theater === 'GROUND') {
    startGroundMission();
  } else if (state.theater === 'HELI') {
    startHeliMission();
  } else if (state.theater === 'COMBINED') {
    startCombinedMission();
  } else {
    startMission();
  }
}

export function spawnFFACombatant(slotIdx = 0) {
  const ids = ['sabre', 'mig21', 'phantom', 'tomcat'];
  const defId = ids[Math.floor(Math.random() * ids.length)];
  const pal = FFA_PALETTES[slotIdx % FFA_PALETTES.length];
  const cs = `${FFA_CALLSIGNS[slotIdx % FFA_CALLSIGNS.length]}-${(slotIdx % 9) + 1}`;
  const spawnX = 2000 + Math.random() * (WORLD_W - 4000);
  const spawnY = BASE_Y - 1650 + Math.random() * 820;
  return createPlane({
    defId,
    team: `ffa_${state.nextEntityId}`,
    paletteKey: pal,
    callsign: cs,
    x: spawnX,
    y: spawnY,
    angle: spawnX < WORLD_W / 2 ? 0 : Math.PI,
    airborne: true
  });
}

export function startMenuBackgroundBattle() {
  state.gameState = 'MENU';
  resetEntities();
  if (typeof document !== 'undefined') {
    document.getElementById('menu-overlay').classList.remove('hidden');
    document.getElementById('flight-hud').classList.add('hidden');
    document.getElementById('gameover-modal').classList.add('hidden');
  }

  const ids = ['sabre', 'mig21', 'phantom', 'tomcat'];
  for (let i = 0; i < 4; i++) {
    createPlane({
      defId: ids[i % 4],
      team: 'blue',
      callsign: `BLUE-${i + 1}`,
      x: WORLD_W / 2 - 1900 + i * 280,
      y: BASE_Y - 1250 + (i % 2) * 280,
      angle: 0,
      airborne: true
    });
    createPlane({
      defId: ids[(i + 1) % 4],
      team: 'red',
      callsign: `RED-${i + 1}`,
      x: WORLD_W / 2 + 1900 - i * 280,
      y: BASE_Y - 1220 + ((i + 1) % 2) * 280,
      angle: Math.PI,
      airborne: true
    });
  }
  state.cam.x = WORLD_W / 2;
  state.cam.y = BASE_Y - 1050;
}

export function spawnSurvivalWave(waveNum) {
  state.match.wave = waveNum;
  const count = Math.min(6, 1 + waveNum);
  const pool = waveNum === 1 ? ['sabre', 'mig21'] : ['mig21', 'phantom', 'tomcat', 'sabre'];
  const anchorX = Math.min(WORLD_W - 1600, Math.max(7600, (state.playerPlane ? state.playerPlane.x : 2200) + 5200));
  for (let i = 0; i < count; i++) {
    createPlane({
      defId: pool[(waveNum + i) % pool.length],
      team: 'red',
      callsign: `WAVE${waveNum}-${i + 1}`,
      x: anchorX + (i % 2) * 280,
      y: BASE_Y - 1500 + i * 185,
      angle: Math.PI,
      airborne: true
    });
  }
  pushEventToast(`WAVE ${waveNum} INBOUND (${count} INTERCEPTORS)!`, 'text-emerald-300 border-emerald-400');
}

export function startMission() {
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

  if (state.selectedMode === 'dogfight') {
    state.playerPlane = createPlane({
      defId: state.selectedPlaneId,
      team: 'blue',
      isPlayer: true,
      callsign: 'VIPER-1',
      x: 2400,
      y: BASE_Y - 900,
      angle: -0.06,
      airborne: true
    });
    const wingIds = ['sabre', 'phantom', 'tomcat'];
    for (let i = 0; i < 3; i++) {
      createPlane({
        defId: wingIds[i],
        team: 'blue',
        callsign: `BLUE-${i + 2}`,
        x: 1850 + i * 240,
        y: BASE_Y - 1180 + i * 160,
        angle: 0,
        airborne: true
      });
    }
    const redIds = ['mig21', 'phantom', 'tomcat', 'sabre'];
    for (let i = 0; i < 4; i++) {
      createPlane({
        defId: redIds[i],
        team: 'red',
        callsign: `BANDIT-${i + 1}`,
        x: WORLD_W - 1850 - i * 240,
        y: BASE_Y - 1200 + (i % 3) * 170,
        angle: Math.PI,
        airborne: true
      });
    }
    pushEventToast('SCRAMBLE! 20KM AIRSPACE — FIRST TO 15 SPLASHES WINS!', 'text-amber-300 border-amber-400');
  } else if (state.selectedMode === 'ffa') {
    state.playerPlane = createPlane({
      defId: state.selectedPlaneId,
      team: 'blue',
      paletteKey: 'blue',
      isPlayer: true,
      callsign: 'VIPER-1',
      x: WORLD_W / 2 - 1400,
      y: BASE_Y - 1180,
      angle: 0,
      airborne: true
    });
    for (let i = 0; i < 7; i++) {
      spawnFFACombatant(i);
    }
    pushEventToast('FREE-FOR-ALL! EVERY JET FOR ITSELF — INFINITE LIVES!', 'text-purple-300 border-purple-400');
  } else if (state.selectedMode === 'overpowered') {
    state.playerPlane = createPlane({
      defId: state.selectedPlaneId,
      team: 'blue',
      paletteKey: 'gold',
      isPlayer: true,
      isOverpowered: true,
      callsign: 'OMEGA-1',
      x: 3400,
      y: BASE_Y - 1150,
      angle: 0,
      airborne: true
    });
    createPlane({
      defId: 'sabre',
      team: 'blue',
      callsign: 'ESCORT-2',
      x: 2900,
      y: BASE_Y - 1020,
      angle: 0,
      airborne: true
    });
    createPlane({
      defId: 'phantom',
      team: 'blue',
      callsign: 'ESCORT-3',
      x: 2700,
      y: BASE_Y - 1280,
      angle: 0,
      airborne: true
    });
    const redPool = ['sabre', 'mig21', 'phantom', 'sabre', 'mig21', 'tomcat'];
    for (let i = 0; i < 6; i++) {
      createPlane({
        defId: redPool[i % redPool.length],
        team: 'red',
        callsign: `BOGEY-${i + 1}`,
        x: 6800 + i * 950,
        y: BASE_Y - 1500 + (i % 3) * 230,
        angle: Math.PI,
        airborne: true
      });
    }
    pushEventToast('⚡ ONLY YOU ARE OP! 5x PLASMA + 4x SWARM + 6x ARMOR! ⚡', 'text-yellow-300 border-yellow-400');
  } else if (state.selectedMode === 'duel') {
    state.playerPlane = createPlane({
      defId: state.selectedPlaneId,
      team: 'blue',
      isPlayer: true,
      callsign: 'VIPER-1',
      x: WORLD_W / 2 - 3200,
      y: BASE_Y - 1150,
      angle: 0,
      airborne: true
    });
    createPlane({
      defId: 'tomcat',
      team: 'red',
      callsign: 'CRIMSON-1',
      x: WORLD_W / 2 + 3200,
      y: BASE_Y - 1150,
      angle: Math.PI,
      airborne: true
    });
    pushEventToast('1v1 ACE DUEL — 8KM BVR MERGE INBOUND! (FIRST TO 3)', 'text-rose-300 border-rose-400');
  } else if (state.selectedMode === 'survival') {
    state.playerPlane = createPlane({
      defId: state.selectedPlaneId,
      team: 'blue',
      isPlayer: true,
      callsign: 'DEFENDER-1',
      x: 2200,
      y: BASE_Y - 920,
      angle: -0.06,
      airborne: true
    });
    createPlane({
      defId: 'tomcat',
      team: 'blue',
      callsign: 'WINGMAN-2',
      x: 1900,
      y: BASE_Y - 1100,
      angle: 0,
      airborne: true
    });
    spawnSurvivalWave(1);
  } else if (state.selectedMode === 'air_escort') {
    state.playerPlane = createPlane({
      defId: state.selectedPlaneId,
      team: 'blue',
      isPlayer: true,
      callsign: 'ESCORT-1',
      x: 3400,
      y: BASE_Y - 940,
      angle: 0,
      airborne: true
    });
    createPlane({
      defId: 'tomcat',
      team: 'blue',
      callsign: 'ESCORT-2',
      x: 2900,
      y: BASE_Y - 1140,
      angle: 0,
      airborne: true
    });
    // Friendly Blue rolling supply convoy to escort across the valley!
    for (let i = 0; i < 5; i++) {
      createGroundTarget({
        kind: 'truck',
        team: 'blue',
        callsign: `BLUE-CONVOY-${i + 1}`,
        x: 2400 + i * 260,
        hp: 160,
        width: 56,
        height: 26,
        moveSpeed: 38,
        facing: 1,
        isPrimaryObjective: true
      });
    }
    spawnDefendAirWave(1);
    pushEventToast('JET ESCORT! PROTECT THE BLUE SUPPLY CONVOY FROM RED AIR RAIDERS!', 'text-sky-300 border-sky-400');
  } else if (state.selectedMode === 'academy') {
    state.playerPlane = createPlane({
      defId: state.selectedPlaneId,
      team: 'blue',
      isPlayer: true,
      callsign: 'CADET-1',
      x: 2800,
      y: BASE_Y - 980,
      angle: 0,
      airborne: true
    });
    setupAcademyStep(1);
  }

  if (state.playerPlane) {
    state.cam.x = state.playerPlane.x;
    state.cam.y = state.playerPlane.y;
  }
}

export function maintainSquadronSpawns(dt) {
  if (state.gameState === 'MENU') {
    const blueAlive = state.planes.filter((p) => p.team === 'blue' && p.alive && !p.abandoned).length;
    const redAlive = state.planes.filter((p) => p.team === 'red' && p.alive && !p.abandoned).length;
    const ids = ['sabre', 'mig21', 'phantom', 'tomcat'];
    if (blueAlive < 4) {
      createPlane({
        defId: ids[Math.floor(Math.random() * 4)],
        team: 'blue',
        callsign: 'BLUE-AI',
        x: 2400,
        y: BASE_Y - 1350 + Math.random() * 550,
        angle: 0,
        airborne: true
      });
    }
    if (redAlive < 4) {
      createPlane({
        defId: ids[Math.floor(Math.random() * 4)],
        team: 'red',
        callsign: 'RED-AI',
        x: WORLD_W - 2400,
        y: BASE_Y - 1350 + Math.random() * 550,
        angle: Math.PI,
        airborne: true
      });
    }
    return;
  }

  if (state.gameState !== 'PLAYING') return;

  const playerPilotActive = state.playerPilot && state.playerPilot.alive;
  const playerJetActive = state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned;

  if (!playerJetActive && !playerPilotActive) {
    state.match.respawnTimer -= dt;
    if (state.match.respawnTimer <= 0) {
      const startAirborne = state.selectedMode === 'duel' || state.selectedMode === 'academy' || state.selectedMode === 'ffa' || state.selectedMode === 'overpowered';
      const respawnX = state.selectedMode === 'ffa'
        ? (3200 + Math.random() * (WORLD_W - 6400))
        : (state.selectedMode === 'overpowered' ? 3400 : (state.selectedMode === 'duel' ? WORLD_W / 2 - 3200 : 2800));

      state.playerPlane = createPlane({
        defId: state.selectedPlaneId,
        team: 'blue',
        isPlayer: true,
        isOverpowered: state.selectedMode === 'overpowered',
        callsign: state.selectedMode === 'overpowered' ? 'OMEGA-1' : 'VIPER-1',
        x: startAirborne ? respawnX : BASES.blue.x1 + 95,
        y: startAirborne ? BASE_Y - 1120 : BASES.blue.y - 11,
        angle: respawnX > WORLD_W / 2 ? Math.PI : 0,
        airborne: startAirborne
      });
      if (!startAirborne) {
        state.playerPlane.throttle = 100;
        pushEventToast('NEW JET ON RUNWAY — THROTTLE UP & PULL UP!', 'text-sky-300 border-sky-400');
      } else if (state.selectedMode === 'ffa' || state.selectedMode === 'overpowered') {
        pushEventToast('∞ LIVES — AIRBORNE REINFORCEMENT SCRAMBLED!', 'text-amber-300 border-amber-400');
      }
      if (state.selectedMode === 'academy') {
        setupAcademyStep(state.match.academyStep);
      }
    }
  }

  if (state.selectedMode === 'ffa') {
    const aiCount = state.planes.filter((p) => !p.isPlayer && p.alive && !p.abandoned).length;
    if (aiCount < 7) {
      spawnFFACombatant(Math.floor(Math.random() * 16));
    }
  } else if (state.selectedMode === 'overpowered') {
    const blueEscorts = state.planes.filter((p) => p.team === 'blue' && !p.isPlayer && p.alive && !p.abandoned).length;
    if (blueEscorts < 2) {
      createPlane({
        defId: blueEscorts === 0 ? 'sabre' : 'phantom',
        team: 'blue',
        callsign: `ESCORT-${blueEscorts + 2}`,
        x: BASES.blue.x2 + 500,
        y: BASE_Y - 1100 - Math.random() * 250,
        angle: 0,
        airborne: true
      });
    }
    const redActive = state.planes.filter((p) => p.team === 'red' && p.alive && !p.abandoned).length;
    const ids = ['sabre', 'mig21', 'phantom', 'sabre'];
    if (redActive < 6) {
      const px = state.playerPlane ? state.playerPlane.x : 4000;
      const spawnEast = px < WORLD_W * 0.65;
      createPlane({
        defId: ids[Math.floor(Math.random() * ids.length)],
        team: 'red',
        callsign: `BOGEY-${Math.floor(Math.random() * 90) + 10}`,
        x: spawnEast ? clamp(px + 3600 + Math.random() * 2400, 2600, WORLD_W - 1400) : clamp(px - 3600 - Math.random() * 2400, 1400, WORLD_W - 2600),
        y: BASE_Y - 1550 + Math.random() * 700,
        angle: spawnEast ? Math.PI : 0,
        airborne: true
      });
    }
  } else if (state.selectedMode === 'dogfight') {
    const blueAI = state.planes.filter((p) => p.team === 'blue' && !p.isPlayer && p.alive && !p.abandoned).length;
    const redAI = state.planes.filter((p) => p.team === 'red' && p.alive && !p.abandoned).length;
    const ids = ['sabre', 'mig21', 'phantom', 'tomcat'];
    if (blueAI < 3) {
      createPlane({
        defId: ids[Math.floor(Math.random() * 4)],
        team: 'blue',
        callsign: `BLUE-${blueAI + 2}`,
        x: BASES.blue.x2 + 400,
        y: BASE_Y - 1050 - Math.random() * 350,
        angle: 0,
        airborne: true
      });
    }
    if (redAI < 4) {
      createPlane({
        defId: ids[Math.floor(Math.random() * 4)],
        team: 'red',
        callsign: `BANDIT-${redAI + 1}`,
        x: BASES.red.x1 - 400,
        y: BASE_Y - 1050 - Math.random() * 350,
        angle: Math.PI,
        airborne: true
      });
    }
  } else if (state.selectedMode === 'duel') {
    const redActive = state.planes.filter((p) => p.team === 'red' && p.alive && !p.abandoned).length;
    if (redActive < 1) {
      createPlane({
        defId: 'tomcat',
        team: 'red',
        callsign: 'CRIMSON-1',
        x: WORLD_W / 2 + 3200,
        y: BASE_Y - 1150,
        angle: Math.PI,
        airborne: true
      });
    }
  } else if (state.selectedMode === 'survival') {
    const redActive = state.planes.filter((p) => p.team === 'red' && p.alive && !p.abandoned).length;
    if (redActive === 0) {
      state.match.waveCooldown += dt;
      if (state.match.waveCooldown >= 2.6) {
        state.match.waveCooldown = 0;
        const wingAlive = state.planes.some((p) => p.team === 'blue' && !p.isPlayer && p.alive && !p.abandoned);
        if (!wingAlive) {
          createPlane({
            defId: 'tomcat',
            team: 'blue',
            callsign: 'WINGMAN-2',
            x: 1400,
            y: BASE_Y - 1050,
            angle: 0,
            airborne: true
          });
        }
        spawnSurvivalWave(state.match.wave + 1);
      }
    }
  } else if (state.selectedMode === 'air_escort') {
    const redActive = state.planes.filter((p) => p.team === 'red' && p.alive && !p.abandoned).length;
    if (redActive === 0) {
      state.match.waveCooldown += dt;
      if (state.match.waveCooldown >= 2.8) {
        state.match.waveCooldown = 0;
        spawnDefendAirWave(state.match.wave + 1);
      }
    }
  } else if (state.selectedMode === 'academy') {
    if (state.match.academyStep === 1 && state.playerPlane && state.playerPlane.radarTarget && state.playerPlane.radarTarget.alive) {
      state.match.academyDoneTimer += dt;
      if (state.match.academyDoneTimer > 0.65) {
        state.match.academyDoneTimer = 0;
        audio.playRepairChime();
        pushEventToast('RADAR STT LOCK CONFIRMED!', 'text-emerald-300 border-emerald-400');
        setupAcademyStep(2);
      }
    }
  }
}
