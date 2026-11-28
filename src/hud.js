// Hangar aircraft cards, CRT radar scope, azimuthal RWR scope, and telemetry HUD updates.
import { AIRCRAFT_DEFS, BASE_Y, BASES, PX_TO_M, RADAR_RANGES, hasLineOfSight, wrapAngle } from './constants.js';
import { audio } from './audio.js';
import { SPRITE_CACHE, disableCanvasSmoothing } from './sprites.js';
import { state } from './state.js';
import { getRadarMode } from './entities.js';
import { evaluateRadarDetection } from './avionics.js';

export function renderPlaneCards() {
  const grid = document.getElementById('plane-grid');
  grid.innerHTML = '';
  AIRCRAFT_DEFS.forEach((def) => {
    const card = document.createElement('div');
    card.className = `plane-card p-2.5 rounded flex flex-col justify-between ${def.id === state.selectedPlaneId ? 'active' : ''}`;
    card.dataset.plane = def.id;

    const topRow = document.createElement('div');
    topRow.className = 'flex items-center justify-between gap-2 mb-1.5';

    const titleBox = document.createElement('div');
    titleBox.innerHTML = `
      <div class="font-pixel text-[10px] text-white">${def.name}</div>
      <div class="text-[10px] text-amber-300 font-bold">${def.role}</div>
    `;

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 72;
    previewCanvas.height = 30;
    previewCanvas.className = 'shrink-0';
    const pctx = previewCanvas.getContext('2d');
    disableCanvasSmoothing(pctx);
    pctx.drawImage(SPRITE_CACHE[def.id].blue, 0, 0, 72, 30);

    topRow.appendChild(titleBox);
    topRow.appendChild(previewCanvas);

    const stats = document.createElement('div');
    stats.className = 'text-[10px] text-slate-300 space-y-1 border-t border-slate-700/80 pt-1.5';
    const spdPct = Math.round((def.wepSpeed / 560) * 100);
    const turnPct = Math.round((def.turnRate / 3.6) * 100);
    const rdrBadge = def.hasPD
      ? `<span class="text-emerald-300 font-bold">PD ${(def.maxRadarM / 1000).toFixed(1)}km</span>`
      : `<span class="text-sky-300 font-bold">SRC ${(def.maxRadarM / 1000).toFixed(1)}km</span>`;
    stats.innerHTML = `
      <div class="flex justify-between"><span>WEP SPEED</span><span class="text-sky-200 font-bold">${spdPct}%</span></div>
      <div class="flex justify-between"><span>AGILITY</span><span class="text-amber-200 font-bold">${turnPct}%</span></div>
      <div class="flex justify-between"><span>RADAR</span>${rdrBadge}</div>
      <div class="flex justify-between"><span>LOADOUT</span><span class="text-rose-300 font-bold">${def.irMax}xIR • ${def.sarhMax}xSARH</span></div>
    `;

    card.appendChild(topRow);
    card.appendChild(stats);
    card.addEventListener('click', () => {
      state.selectedPlaneId = def.id;
      audio.init();
      audio.beep(660, 0.05, 0.04, 'square');
      renderPlaneCards();
    });
    grid.appendChild(card);
  });

  const activeDef = AIRCRAFT_DEFS.find((d) => d.id === state.selectedPlaneId);
  document.getElementById('selected-avionics-note').textContent = activeDef ? activeDef.avionicsNote : '';
}

export function renderRadarAndRWR(dt) {
  if (state.gameState !== 'PLAYING') return;

  const { radarCanvas, radarCtx, rwrCanvas, rwrCtx } = state;
  const rw = radarCanvas.width;
  const rh = radarCanvas.height;
  radarCtx.fillStyle = '#031107';
  radarCtx.fillRect(0, 0, rw, rh);

  const p = state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned ? state.playerPlane : null;
  const mode = p ? getRadarMode(p) : 'OFF';
  const maxRangeM = RADAR_RANGES[state.radarRangeIdx];

  document.getElementById('radar-mode-txt').textContent = mode;

  const ox = rw / 2;
  const oy = rh - 14;
  const maxR = rh - 26;

  radarCtx.strokeStyle = 'rgba(16, 185, 129, 0.25)';
  radarCtx.lineWidth = 1;
  [0.33, 0.66, 1.0].forEach((f) => {
    radarCtx.beginPath();
    radarCtx.arc(ox, oy, maxR * f, -Math.PI + 0.35, -0.35);
    radarCtx.stroke();
  });

  if (!p || mode === 'OFF') {
    radarCtx.fillStyle = '#34d399';
    radarCtx.font = '16px "VT323", monospace';
    radarCtx.textAlign = 'center';
    radarCtx.fillText(p && p.comp.radar < 0.22 ? 'RADAR DAMAGED' : 'RADAR STANDBY [OFF]', ox, rh / 2);
    document.getElementById('radar-stt-strip').firstElementChild.textContent =
      p && p.comp.radar < 0.22 ? 'RADOME OFFLINE' : 'EMCON SILENT [PRESS V]';
    document.getElementById('radar-clutter-flag').textContent = '';
  } else {
    const coneHalf = mode === 'ACM' ? (16 * Math.PI / 180) : (mode === 'PD' ? (52 * Math.PI / 180) : (60 * Math.PI / 180));

    radarCtx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    radarCtx.beginPath();
    radarCtx.moveTo(ox, oy);
    radarCtx.lineTo(ox + Math.sin(-coneHalf) * maxR, oy - Math.cos(-coneHalf) * maxR);
    radarCtx.moveTo(ox, oy);
    radarCtx.lineTo(ox + Math.sin(coneHalf) * maxR, oy - Math.cos(coneHalf) * maxR);
    radarCtx.stroke();

    state.match.radarSweepPhase += dt * (mode === 'ACM' ? 7.5 : 3.2);
    const sweepAz = Math.sin(state.match.radarSweepPhase) * coneHalf;
    radarCtx.strokeStyle = 'rgba(110, 231, 183, 0.85)';
    radarCtx.lineWidth = 1.5;
    radarCtx.beginPath();
    radarCtx.moveTo(ox, oy);
    radarCtx.lineTo(ox + Math.sin(sweepAz) * maxR, oy - Math.cos(sweepAz) * maxR);
    radarCtx.stroke();

    const noseLookingDown = Math.sin(p.angle) > 0.16 || p.y > BASE_Y - 360;
    let clutterActive = false;
    if (mode === 'SRC' && noseLookingDown) {
      clutterActive = true;
      radarCtx.fillStyle = 'rgba(16, 185, 129, 0.35)';
      for (let k = 0; k < 28; k++) {
        const az = (Math.random() * 2 - 1) * coneHalf;
        const rr = (0.35 + Math.random() * 0.62) * maxR;
        radarCtx.fillRect(ox + Math.sin(az) * rr, oy - Math.cos(az) * rr, 2, 2);
      }
    }

    if (mode !== 'PD') {
      radarCtx.fillStyle = '#6ee7b7';
      for (const cm of state.countermeasures) {
        if (cm.type !== 'chaff') continue;
        const dx = cm.x - p.x;
        const dy = cm.y - p.y;
        const distM = Math.hypot(dx, dy) * PX_TO_M;
        if (distM > maxRangeM) continue;
        const relAz = wrapAngle(Math.atan2(dy, dx) - p.angle);
        if (Math.abs(relAz) <= coneHalf) {
          const rr = (distM / maxRangeM) * maxR;
          radarCtx.fillRect(ox + Math.sin(relAz) * rr - 2, oy - Math.cos(relAz) * rr - 2, 4, 4);
        }
      }
    }

    for (const other of state.planes) {
      if (other === p || !other.alive) continue;
      const dx = other.x - p.x;
      const dy = other.y - p.y;
      const distM = Math.hypot(dx, dy) * PX_TO_M;
      if (distM > maxRangeM) continue;

      if (other.team === p.team) {
        const relAz = wrapAngle(Math.atan2(dy, dx) - p.angle);
        if (Math.abs(relAz) <= coneHalf && hasLineOfSight(p.x, p.y, other.x, other.y)) {
          const rr = (distM / maxRangeM) * maxR;
          const bx = ox + Math.sin(relAz) * rr;
          const by = oy - Math.cos(relAz) * rr;
          radarCtx.strokeStyle = '#38bdf8';
          radarCtx.strokeRect(bx - 3, by - 3, 6, 6);
        }
      } else {
        const det = evaluateRadarDetection(p, other);
        if (det.detected) {
          const relAz = wrapAngle(det.losAngle - p.angle);
          const rr = (det.distM / maxRangeM) * maxR;
          const bx = ox + Math.sin(relAz) * rr;
          const by = oy - Math.cos(relAz) * rr;

          radarCtx.fillStyle = '#4ade80';
          radarCtx.fillRect(bx - 3, by - 2, 6, 4);

          if (p.radarTarget === other) {
            radarCtx.strokeStyle = '#fde047';
            radarCtx.lineWidth = 1.5;
            radarCtx.strokeRect(bx - 6, by - 6, 12, 12);
          }
        }
      }
    }

    const sttTextEl = document.getElementById('radar-stt-strip').firstElementChild;
    const clutterEl = document.getElementById('radar-clutter-flag');
    clutterEl.textContent = clutterActive ? 'CLUTTER' : (mode === 'PD' ? 'PD-FLT' : '');

    if (p.radarTarget && p.radarTarget.alive) {
      const t = p.radarTarget;
      const distKm = ((Math.hypot(t.x - p.x, t.y - p.y) * PX_TO_M) / 1000).toFixed(1);
      const altM = Math.max(0, Math.round((BASES.blue.y - 11 - t.y) * PX_TO_M));
      sttTextEl.textContent = `STT ${t.def.code} ${distKm}km ${altM}m`;
    } else {
      sttTextEl.textContent = mode === 'ACM' ? 'ACM AUTO-SCAN...' : 'NO LOCK [PRESS R]';
    }
  }

  // RWR Scope
  const w = rwrCanvas.width;
  const h = rwrCanvas.height;
  const rcx = w / 2;
  const rcy = h / 2;
  rwrCtx.fillStyle = '#031107';
  rwrCtx.fillRect(0, 0, w, h);

  rwrCtx.strokeStyle = 'rgba(16, 185, 129, 0.3)';
  rwrCtx.lineWidth = 1;
  rwrCtx.beginPath();
  rwrCtx.arc(rcx, rcy, 18, 0, Math.PI * 2);
  rwrCtx.arc(rcx, rcy, 38, 0, Math.PI * 2);
  rwrCtx.stroke();

  rwrCtx.strokeStyle = '#34d399';
  rwrCtx.beginPath();
  rwrCtx.moveTo(rcx - 5, rcy);
  rwrCtx.lineTo(rcx + 5, rcy);
  rwrCtx.moveTo(rcx, rcy - 6);
  rwrCtx.lineTo(rcx, rcy + 4);
  rwrCtx.stroke();

  const tag = document.getElementById('rwr-status-tag');
  if (!p || p.rwrState === 0) {
    tag.textContent = 'CLEAR';
    tag.className = 'text-emerald-300';
  } else {
    if (p.rwrState === 3) {
      tag.textContent = 'LAUNCH!';
      tag.className = 'text-rose-400 blink-alert';
    } else if (p.rwrState === 2) {
      tag.textContent = 'LOCK';
      tag.className = 'text-amber-300 blink-alert';
    } else {
      tag.textContent = 'SCAN';
      tag.className = 'text-emerald-300';
    }

    for (const c of p.rwrContacts) {
      const rad = c.distNorm * 38;
      const tx = rcx + Math.sin(c.relBearing) * rad;
      const ty = rcy - Math.cos(c.relBearing) * rad;

      if (c.status === 'MSL') {
        rwrCtx.strokeStyle = '#fb7185';
        rwrCtx.setLineDash([3, 2]);
        rwrCtx.beginPath();
        rwrCtx.moveTo(rcx, rcy);
        rwrCtx.lineTo(tx, ty);
        rwrCtx.stroke();
        rwrCtx.setLineDash([]);
        rwrCtx.fillStyle = '#fb7185';
      } else if (c.status === 'LOCK') {
        rwrCtx.strokeStyle = '#facc15';
        rwrCtx.beginPath();
        rwrCtx.moveTo(rcx, rcy);
        rwrCtx.lineTo(tx, ty);
        rwrCtx.stroke();
        rwrCtx.fillStyle = '#fde047';
      } else {
        rwrCtx.fillStyle = '#4ade80';
      }

      rwrCtx.font = 'bold 9px "JetBrains Mono", monospace';
      rwrCtx.textAlign = 'center';
      rwrCtx.textBaseline = 'middle';
      rwrCtx.fillText(c.code, tx, ty);
    }
  }
}

export function updateFlightHUD(dt) {
  if (state.gameState !== 'PLAYING') return;

  const p = state.playerPlane;
  const activeJet = p && p.alive && !p.abandoned;

  const thrEl = document.getElementById('hud-thr');
  if (activeJet) {
    const thr = Math.round(p.throttle);
    thrEl.textContent = thr > 100 ? `WEP ${thr}%` : `${thr}%`;
    thrEl.className = thr > 100 ? 'font-extrabold text-orange-400' : 'font-extrabold text-white';

    const iasKmh = Math.round(p.speed * 2.1);
    document.getElementById('hud-ias').textContent = `${iasKmh} km/h`;

    const altM = Math.max(0, Math.round((BASES.blue.y - 11 - p.y) * PX_TO_M));
    document.getElementById('hud-alt').textContent = `${altM} m`;

    const gEl = document.getElementById('hud-g');
    gEl.textContent = `${p.gLoad.toFixed(1)} G`;
    gEl.className = Math.abs(p.gLoad) > 6.5 ? 'font-bold text-rose-400' : 'font-bold text-emerald-300';

    document.getElementById('hud-gun').textContent = p.gunAmmo;
    document.getElementById('hud-ir').textContent = p.irAmmo;
    document.getElementById('hud-sarh').textContent = p.sarhAmmo;
    document.getElementById('hud-cm').textContent = p.cmAmmo;

    const rowIr = document.getElementById('row-ir');
    const rowSarh = document.getElementById('row-sarh');
    const pill = document.getElementById('hud-weapon-pill');

    if (p.activeWeapon === 'IR') {
      rowIr.className = 'flex justify-between gap-2 px-1 rounded bg-amber-500/25 border border-amber-400/60';
      rowSarh.className = 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = p.isOverpowered ? '►4x AIM-9X' : '►IR AIM-9';
      rowSarh.firstElementChild.textContent = p.isOverpowered ? '4x AIM-54X' : 'SARH AIM-7';
      pill.textContent = p.isOverpowered
        ? '⚡ HYPER AIM-9X SWARM (4x MULTI-LOCK SALVO) [PRESS X] ⚡'
        : (p.irSunGlare
          ? 'IR SEEKER: SUN GLARE HAZARD! [Q swap • X fire]'
          : (p.irState === 2 ? 'AIM-9P IR: SOLID HEAT LOCK! [PRESS X TO FIRE]' : 'ACTIVE: AIM-9P IR HEATSEEKER [Q swap • X fire]'));
      pill.className = p.irState === 2 || p.isOverpowered
        ? 'bg-rose-950/90 border border-rose-400 px-3 py-0.5 rounded text-[11px] font-bold text-rose-200'
        : 'bg-slate-950/80 border border-amber-400/60 px-3 py-0.5 rounded text-[11px] font-bold text-amber-300';
    } else {
      rowIr.className = 'flex justify-between gap-2 px-1 rounded';
      rowSarh.className = 'flex justify-between gap-2 px-1 rounded bg-emerald-500/25 border border-emerald-400/60';
      rowIr.firstElementChild.textContent = p.isOverpowered ? '4x AIM-9X' : 'IR AIM-9';
      rowSarh.firstElementChild.textContent = p.isOverpowered ? '►4x AIM-54X' : '►SARH AIM-7';
      pill.textContent = p.isOverpowered
        ? '⚡ HYPER AIM-54X ACTIVE RADAR (4x MULTI-TARGET) [PRESS X] ⚡'
        : (p.radarTarget
          ? 'AIM-7B SARH: STT RADAR LOCKED — READY! [PRESS X]'
          : 'ACTIVE: AIM-7B SARH [LOCK TARGET WITH R FIRST]');
      pill.className = 'bg-slate-950/80 border border-emerald-400/60 px-3 py-0.5 rounded text-[11px] font-bold text-emerald-300';
    }

    const colorFor = (val) => (val >= 0.75 ? '#4ade80' : val >= 0.45 ? '#facc15' : val >= 0.22 ? '#fb923c' : '#ef4444');
    document.getElementById('doll-radar').setAttribute('fill', colorFor(p.comp.radar));
    document.getElementById('doll-wings').setAttribute('fill', colorFor(p.comp.wings));
    document.getElementById('doll-engine').setAttribute('fill', colorFor(p.comp.engine));
    document.getElementById('doll-tail').setAttribute('fill', colorFor(p.comp.tail));
    document.getElementById('doll-name').textContent = p.def.name;
    const hpPct = Math.max(0, Math.round((p.hp / p.hpMax) * 100));
    document.getElementById('doll-hp').textContent = `${hpPct}%`;

    const noteEl = document.getElementById('doll-note');
    if (p.comp.radar < 0.22) {
      noteEl.textContent = 'RADAR OFFLINE!';
      noteEl.className = 'text-rose-400 font-bold';
    } else if (p.comp.engine < 0.6) {
      noteEl.textContent = 'ENGINE THRUST LOSS';
      noteEl.className = 'text-amber-300';
    } else if (p.comp.wings < 0.6) {
      noteEl.textContent = 'WING LIFT REDUCED';
      noteEl.className = 'text-amber-300';
    } else if (hpPct < 100) {
      noteEl.textContent = 'LAND TO REPAIR';
      noteEl.className = 'text-sky-300';
    } else {
      noteEl.textContent = 'ALL SYSTEMS OK';
      noteEl.className = 'text-emerald-300';
    }
  } else if (state.playerPilot && state.playerPilot.alive) {
    thrEl.textContent = 'CHUTE';
    document.getElementById('doll-note').textContent = state.playerPilot.onGround ? 'SPRINTING TO BARN!' : 'PARACHUTING...';
    document.getElementById('doll-note').className = 'text-amber-300 font-bold';
  }

  const leftEl = document.getElementById('hud-score-left');
  const modeEl = document.getElementById('hud-mode-label');
  const rightEl = document.getElementById('hud-score-right');

  if (state.selectedMode === 'dogfight') {
    leftEl.textContent = `BLUE: ${state.match.blueScore}/15`;
    modeEl.textContent = '4v4 SQUADRON';
    rightEl.textContent = `RED: ${state.match.redScore}/15`;
  } else if (state.selectedMode === 'ffa') {
    leftEl.textContent = `YOU: ${state.match.blueScore}`;
    modeEl.textContent = 'FFA • ∞ LIVES';
    rightEl.textContent = `AI KILLS: ${state.match.redScore}`;
  } else if (state.selectedMode === 'overpowered') {
    leftEl.textContent = `SPLASHES: ${state.match.blueScore}`;
    modeEl.textContent = '⚡ OVERPOWERED ⚡';
    rightEl.textContent = 'ONLY YOU OP • ∞';
  } else if (state.selectedMode === 'duel') {
    leftEl.textContent = `YOU: ${state.match.blueScore}/3`;
    modeEl.textContent = '1v1 ACE DUEL';
    rightEl.textContent = `ACE: ${state.match.redScore}/3`;
  } else if (state.selectedMode === 'survival') {
    leftEl.textContent = `KILLS: ${state.match.blueScore}`;
    modeEl.textContent = `WAVE ${state.match.wave}`;
    rightEl.textContent = `JETS: ${state.match.playerLives}`;
  } else {
    leftEl.textContent = `STEP ${state.match.academyStep}/4`;
    modeEl.textContent = 'RADAR ACADEMY';
    rightEl.textContent = 'TRAINING';
  }

  const alertEl = document.getElementById('hud-alert-banner');
  const inboundMsl = activeJet && state.missiles.some((m) => m.team !== p.team && m.target === p && !m.lostLock);

  if (inboundMsl) {
    alertEl.textContent = '⚠ MISSILE INBOUND! BREAK & POP FLARES/CHAFF [F]! ⚠';
    alertEl.className = 'font-pixel text-[10px] sm:text-xs px-3.5 py-1.5 rounded border-2 shadow-lg text-center bg-rose-950/95 border-rose-400 text-rose-200 blink-alert';
  } else if (activeJet && p.stalling && !p.onGround) {
    alertEl.textContent = 'STALL WARNING — LOWER NOSE & INCREASE THRUST!';
    alertEl.className = 'font-pixel text-[10px] sm:text-xs px-3.5 py-1.5 rounded border-2 shadow-lg text-center bg-amber-950/95 border-amber-400 text-amber-200 blink-alert';
  } else if (activeJet && p.onGround) {
    alertEl.textContent = 'ON BLUE RUNWAY — HOLD ↑ + ←/→ TO TAKE OFF';
    alertEl.className = 'font-pixel text-[10px] sm:text-xs px-3.5 py-1.5 rounded border-2 shadow-lg text-center bg-sky-950/90 border-sky-400 text-sky-200';
  } else if (state.playerPilot && state.playerPilot.alive && state.playerPilot.onGround) {
    alertEl.textContent = 'RUNNING TO HANGAR BARN — PRESS [ENTER] FOR QUICK FERRY!';
    alertEl.className = 'font-pixel text-[10px] sm:text-xs px-3.5 py-1.5 rounded border-2 shadow-lg text-center bg-emerald-950/90 border-emerald-400 text-emerald-200';
  } else {
    alertEl.classList.add('hidden');
  }

  audio.updateContinuous(
    activeJet && !state.isPausedForHelp,
    activeJet ? p.throttle : 0,
    activeJet ? p.def.isJet : true,
    activeJet ? p.irState : 0,
    activeJet ? p.rwrState : 0,
    dt,
    state.match.timeSec
  );
}
