// Hangar mode/vehicle cards, CRT radar scope, azimuthal RWR scope, and telemetry HUD updates.
import { AIRCRAFT_DEFS, BASE_Y, BASES, PX_TO_M, RADAR_RANGES, hasLineOfSight, wrapAngle } from './constants.js';
import { SHIP_DEFS, SUBMARINE_DEFS, BOMBER_DEFS, SEA_SURFACE_Y } from './seaConstants.js';
import { TANK_DEFS, AA_VEHICLE_DEFS, HIMARS_DEFS, ARTILLERY_DEFS, getGroundTerrainY } from './groundConstants.js';
import { HELI_DEFS } from './heliConstants.js';
import { audio } from './audio.js';
import { SPRITE_CACHE, SHIP_SPRITE_CACHE, TANK_SPRITE_CACHE, HELI_SPRITE_CACHE, disableCanvasSmoothing } from './sprites.js';
import { state, getStrikeDifficultyConfig, updateHullPaperDoll } from './state.js';
import { getRadarMode, A10_WARTHOG_DEF } from './entities.js';
import { evaluateRadarDetection, getRadarConeHalfRad } from './avionics.js';
import { renderShipRadarAndRWR, updateShipHUD } from './seaRenderer.js';
import { isGroundStrikeMode } from './groundCombat.js';
import { renderTankRadarAndRWR, updateTankHUD } from './groundRenderer.js';
import { renderHeliRadarAndRWR, updateHeliHUD } from './helicopters.js';

export const AIR_MODES = [
  { id: 'dogfight', title: '4v4 SQUADRON', color: 'text-amber-300', desc: 'Blue Barn vs Red Barn ticket battle with AI wingmen.' },
  { id: 'ffa', title: 'FREE-FOR-ALL', color: 'text-purple-300', desc: '8-jet every-pilot-for-himself mayhem with infinite lives!' },
  { id: 'overpowered', title: '⚡ OVERPOWERED', color: 'text-yellow-300', desc: 'ONLY YOU are OP: 5x plasma gun, 4x swarm, 6x armor & ∞ lives!' },
  { id: 'duel', title: '1v1 ACE DUEL', color: 'text-rose-300', desc: 'High-stakes BVR radar joust & merge duel vs an Ace.' },
  { id: 'survival', title: 'ENDLESS WAVES', color: 'text-emerald-300', desc: 'Escalating interceptor waves. Land on runway to rearm!' },
  { id: 'air_escort', title: '🛡 JET CONVOY ESCORT', color: 'text-cyan-300', desc: 'Fly fighter escort protecting a rolling Blue supply convoy from Red air raiders!' },
  { id: 'academy', title: 'RADAR ACADEMY', color: 'text-sky-300', desc: 'Practice SARH Radar Locks, IR Seekers & Flares vs Drones.' }
];

export const SEA_MODES = [
  { id: 'sea_bomber', title: '✈ CARRIER BOMBER', color: 'text-orange-300', desc: 'Bomb enemy warships & dodge SAM/CIWS. Land on your Blue Carrier to reload — [C] eject preserved!' },
  { id: 'sea_token_war', title: '🪙 8v8 SEA TOKEN WAR', color: 'text-yellow-300', desc: '8v8 Fleet War! +5 Tokens/Kill • Press [K] to swap ships or spend: 10=Seaplane • 20=Independence X • 25=Sea Hawk!' },
  { id: 'sea_dogfight', title: '4v4 FLEET BATTLE', color: 'text-amber-300', desc: 'Blue Armada vs Red Armada ship PvP with shells, ASM missiles, torpedoes & Emergency C-RAM [T].' },
  { id: 'sea_ffa', title: 'NAVAL FREE-FOR-ALL', color: 'text-purple-300', desc: '8-warship every-captain-for-himself mayhem with infinite lives!' },
  { id: 'sea_overpowered', title: '⚡ SEA OVERPOWERED', color: 'text-yellow-300', desc: 'ONLY YOU are OP: 5x rail-HE, 4x ASM swarm, 4x hyper torpedoes & ∞ lives!' },
  { id: 'sea_duel', title: '1v1 NAVAL DUEL', color: 'text-rose-300', desc: 'High-stakes warship radar & salvo duel vs a Dreadnought.' },
  { id: 'sea_academy', title: 'NAVAL ACADEMY', color: 'text-sky-300', desc: '4-step ship tutorial: Predictive Radar, Explosive Shells, ASM/Torpedoes & C-RAM!' }
];

export const GROUND_MODES = [
  { id: 'ground_convoy', title: '✈ CONVOY STRIKE (LGB)', color: 'text-orange-300', desc: 'Drop Laser-Guided Bombs on a rolling enemy supply convoy while dodging escorts (flares included!).' },
  { id: 'ground_base', title: '✈ BASE BOMBING (LGB)', color: 'text-rose-300', desc: 'Level 5 fortified enemy base targets with Laser-Guided Bombs through SAMs & AAA (flares included!).' },
  { id: 'ground_convoy_defend', title: '🛡 AA CONVOY DEFENSE', color: 'text-cyan-300', desc: 'Command an Anti-Air Tank (ADATS/Shilka) protecting a Blue supply convoy from Red air raids!' },
  { id: 'ground_killstreak', title: '🪙 8v8 TOKEN WAR', color: 'text-yellow-300', desc: '8v8 Armor + AA! +5 Tokens/Kill • Press [K] to swap vehicles or spend: 10=Bomber • 20=A-10 • 25=Heli!' },
  { id: 'ground_artillery', title: '🎯 ARTILLERY >20KM', color: 'text-emerald-300', desc: 'Long-range Paladin/Smerch bombardment >20 km with an MQ-9 Reaper drone [U] to spot & aim!' },
  { id: 'ground_dogfight', title: '4v4 TANK BATTLE', color: 'text-amber-300', desc: 'Blue Platoon vs Red Platoon armored clash across rough hilly terrain.' },
  { id: 'ground_duel', title: '1v1 TANK DUEL', color: 'text-rose-300', desc: 'High-stakes long-range radar fire-control duel vs a Red Ace MBT.' },
  { id: 'ground_ffa', title: 'TANK FREE-FOR-ALL', color: 'text-purple-300', desc: '8-tank rough-terrain mayhem, every commander for themselves, infinite lives!' },
  { id: 'ground_overpowered', title: '⚡ TANK OVERPOWERED', color: 'text-yellow-300', desc: 'ONLY YOU are OP: 5x rail-HE, 4x ATGM swarm, 6x armor & ∞ lives!' },
  { id: 'ground_academy', title: 'TANK ACADEMY', color: 'text-sky-300', desc: '4-step tank tutorial: Predictive Radar Aim, Explosive Shells, ATGMs & Flares!' }
];

export const HELI_MODES = [
  { id: 'heli_dogfight', title: '4v4 HELI SQUADRON', color: 'text-amber-300', desc: 'Blue Gunships vs Red Gunships hover combat — first to 12 kills!' },
  { id: 'heli_duel', title: '1v1 HELI DUEL', color: 'text-rose-300', desc: 'Close-range attack helicopter duel vs a Red Ace gunship (first to 3).' },
  { id: 'heli_ffa', title: 'HELI FREE-FOR-ALL', color: 'text-purple-300', desc: '8-helicopter every-gunship-for-itself mayhem with infinite lives!' },
  { id: 'heli_overpowered', title: '⚡ HELI OVERPOWERED', color: 'text-yellow-300', desc: 'ONLY YOU are OP: 5x chain gun, 4x Hellfire/Stinger swarm, 6x armor & ∞ lives!' },
  { id: 'heli_strike', title: '🎯 HELI GROUND STRIKE', color: 'text-emerald-300', desc: 'Hunt enemy tanks, SAM sites & AAA nests across rough hills with Hellfires!' },
  { id: 'heli_academy', title: 'HELI TUTORIAL', color: 'text-sky-300', desc: '4-step helicopter academy: Hover Flight, Hellfire ATGM, Stinger IR & Flares!' }
];

export const COMBINED_MODES = [
  { id: 'combined_8v8', title: '🌐 8v8 ALL-OUT WAR', color: 'text-amber-300', desc: '8v8 mashup across Air, Helicopter, Ground & Sea simultaneously — first to 25 kills!' },
  { id: 'combined_4v4', title: '⚖ 4v4 1-PER-CLASS', color: 'text-cyan-300', desc: 'Strictly 1 Plane + 1 Helicopter + 1 Ground + 1 Ship per team (4v4 balanced squad)!' },
  { id: 'combined_ffa', title: '💥 COMBINED FFA', color: 'text-purple-300', desc: 'Massive free-for-all mashup! Pick ANY plane, heli, tank, or ship — infinite lives!' },
  { id: 'combined_no_sea', title: '🏔 AIR + HELI + GROUND', color: 'text-lime-300', desc: 'Tri-domain land & sky mashup (Planes, Helicopters, Tanks, AA & Artillery — no sea)!' },
  { id: 'combined_academy', title: 'COMBINED TUTORIAL', color: 'text-sky-300', desc: '4-step multi-domain tutorial covering Air, Heli, Armor & Naval cross-domain combat!' }
];

export const ALL_GAME_MODES = [
  ...AIR_MODES.map((m) => ({ ...m, theater: 'AIR' })),
  ...SEA_MODES.map((m) => ({ ...m, theater: 'SEA' })),
  ...GROUND_MODES.map((m) => ({ ...m, theater: 'GROUND' })),
  ...HELI_MODES.map((m) => ({ ...m, theater: 'HELI' })),
  ...COMBINED_MODES.map((m) => ({ ...m, theater: 'COMBINED' }))
];

export function renderModeGrid() {
  const grid = document.getElementById('mode-grid');
  if (!grid) return;
  const modes = state.theater === 'SEA'
    ? SEA_MODES
    : (state.theater === 'GROUND'
      ? GROUND_MODES
      : (state.theater === 'HELI'
        ? HELI_MODES
        : (state.theater === 'COMBINED' ? COMBINED_MODES : AIR_MODES)));
  if (!modes.some((m) => m.id === state.selectedMode)) {
    state.selectedMode = modes[0].id;
  }

  grid.innerHTML = '';
  modes.forEach((m) => {
    const btn = document.createElement('button');
    btn.dataset.mode = m.id;
    btn.className = `mode-pill p-2.5 rounded text-left ${m.id === state.selectedMode ? 'active' : ''}`;
    btn.innerHTML = `
      <div class="font-pixel text-[10px] ${m.color} mb-1">${m.title}</div>
      <div class="text-[11px] text-slate-200 leading-tight">${m.desc}</div>
    `;
    btn.addEventListener('click', () => {
      state.selectedMode = m.id;
      audio.init();
      audio.beep(720, 0.05, 0.04, 'square');
      renderModeGrid();
      renderPlaneCards();
      updateMenuTextForTheater();
    });
    grid.appendChild(btn);
  });
}

export function syncMobileControlsUI() {
  if (typeof document === 'undefined') return;
  const active = Boolean(state.isTouchDevice || state.mobileControlsForced);
  const lbl = document.getElementById('menu-mobile-label');
  if (lbl) lbl.textContent = state.mobileControlsForced ? 'ON' : (state.isTouchDevice ? 'AUTO:ON' : 'AUTO');
  const touchUi = document.getElementById('touch-ui');
  if (touchUi && state.gameState === 'PLAYING') {
    if (active) touchUi.classList.remove('hidden');
    else touchUi.classList.add('hidden');
  }
}

export function updateMenuTextForTheater() {
  const theaterNote = document.getElementById('menu-theater-subtitle');
  const bgNote = document.getElementById('menu-bg-note');
  const vehHeading = document.getElementById('vehicle-section-heading');
  const tipEl = document.getElementById('menu-footer-tip');
  const keyStrip = document.getElementById('menu-key-strip');
  const launchBtn = document.getElementById('btn-launch');
  const logoBadge = document.getElementById('theater-logo-badge');

  const btnAir = document.getElementById('btn-theater-air');
  const btnSea = document.getElementById('btn-theater-sea');
  const btnGround = document.getElementById('btn-theater-ground');
  const btnHeli = document.getElementById('btn-theater-heli');
  const btnCombined = document.getElementById('btn-theater-combined');

  if (btnAir && btnSea) {
    btnAir.className = `btn-retro text-[11px] font-pixel px-2.5 py-2 rounded flex items-center gap-1 ${state.theater === 'AIR' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`;
    btnSea.className = `btn-retro text-[11px] font-pixel px-2.5 py-2 rounded flex items-center gap-1 ${state.theater === 'SEA' ? 'bg-cyan-400 text-slate-950' : 'bg-slate-800 text-slate-300'}`;
    if (btnGround) btnGround.className = `btn-retro text-[11px] font-pixel px-2.5 py-2 rounded flex items-center gap-1.5 ${state.theater === 'GROUND' ? 'bg-lime-400 text-slate-950' : 'bg-slate-800 text-slate-300'}`;
    if (btnHeli) btnHeli.className = `btn-retro text-[11px] font-pixel px-2.5 py-2 rounded flex items-center gap-1.5 ${state.theater === 'HELI' ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-slate-300'}`;
    if (btnCombined) btnCombined.className = `btn-retro text-[11px] font-pixel px-2.5 py-2 rounded flex items-center gap-1 ${state.theater === 'COMBINED' ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'}`;
  }

  // Bespoke pixel-art Theater Logo Badge (Ground Shield/Tank Logo & Helicopter Gunship Logo!)
  if (logoBadge) {
    if (state.theater === 'GROUND') {
      logoBadge.className = 'w-11 h-11 bg-lime-400 border-2 border-white flex items-center justify-center shadow shrink-0';
      logoBadge.innerHTML = `<svg width="32" height="26" viewBox="0 0 24 20" aria-label="Ground Mode Logo"><rect x="7" y="2" width="8" height="5" fill="#0f172a"/><rect x="15" y="3" width="8" height="3" fill="#b45309"/><rect x="3" y="7" width="16" height="5" fill="#1e293b"/><rect x="1" y="12" width="20" height="6" rx="2" fill="#0f172a"/><rect x="4" y="14" width="3" height="2" fill="#facc15"/><rect x="9" y="14" width="3" height="2" fill="#facc15"/><rect x="14" y="14" width="3" height="2" fill="#facc15"/></svg>`;
    } else if (state.theater === 'HELI') {
      logoBadge.className = 'w-11 h-11 bg-emerald-400 border-2 border-white flex items-center justify-center shadow shrink-0';
      logoBadge.innerHTML = `<svg width="34" height="26" viewBox="0 0 26 20" aria-label="Helicopter Mode Logo"><rect x="2" y="2" width="22" height="2" fill="#0f172a"/><rect x="12" y="4" width="2" height="3" fill="#0f172a"/><rect x="1" y="7" width="4" height="5" fill="#0f172a"/><rect x="4" y="8" width="6" height="3" fill="#1e293b"/><rect x="9" y="6" width="12" height="7" fill="#0f172a"/><rect x="15" y="7" width="5" height="3" fill="#38bdf8"/><rect x="9" y="15" width="12" height="2" fill="#0f172a"/><rect x="11" y="13" width="2" height="2" fill="#0f172a"/><rect x="17" y="13" width="2" height="2" fill="#0f172a"/></svg>`;
    } else if (state.theater === 'SEA') {
      logoBadge.className = 'w-11 h-11 bg-cyan-400 border-2 border-white flex items-center justify-center shadow shrink-0';
      logoBadge.innerHTML = '<span class="font-pixel text-slate-950 text-base">⚓</span>';
    } else if (state.theater === 'COMBINED') {
      logoBadge.className = 'w-11 h-11 bg-purple-400 border-2 border-white flex items-center justify-center shadow shrink-0';
      logoBadge.innerHTML = '<span class="font-pixel text-slate-950 text-base">🌐</span>';
    } else {
      logoBadge.className = 'w-11 h-11 bg-amber-400 border-2 border-white flex items-center justify-center shadow shrink-0';
      logoBadge.innerHTML = '<span class="font-pixel text-slate-950 text-sm">BT</span>';
    }
  }

  // Bomber/Strike Difficulty, Artillery & Submarine toggles + Combined Category Picker visibility
  const btnDiff = document.getElementById('btn-toggle-difficulty');
  const lblDiff = document.getElementById('lbl-difficulty-toggle');
  const btnArty = document.getElementById('btn-toggle-artillery');
  const lblArty = document.getElementById('lbl-artillery-toggle');
  const btnSub = document.getElementById('btn-toggle-submarines');
  const lblSub = document.getElementById('lbl-submarines-toggle');
  const catBar = document.getElementById('combined-cat-bar');
  const btnCatSea = document.getElementById('btn-cat-sea');

  if (btnDiff) {
    const showDiff =
      state.selectedMode === 'sea_bomber' ||
      state.selectedMode === 'ground_convoy' ||
      state.selectedMode === 'ground_base' ||
      state.selectedMode === 'heli_strike';
    const diffCfg = getStrikeDifficultyConfig();
    if (showDiff) btnDiff.classList.remove('hidden');
    else btnDiff.classList.add('hidden');
    btnDiff.className = `${showDiff ? '' : 'hidden '}btn-retro text-[10px] font-bold px-2.5 py-1 rounded ${diffCfg.btnClass}`;
    if (lblDiff) lblDiff.textContent = diffCfg.label;
  }

  if (btnArty) {
    if (state.theater === 'GROUND' || state.theater === 'COMBINED') btnArty.classList.remove('hidden');
    else btnArty.classList.add('hidden');
    btnArty.className = `${(state.theater === 'GROUND' || state.theater === 'COMBINED') ? '' : 'hidden '}btn-retro text-[10px] font-bold px-2.5 py-1 rounded ${state.artilleryEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'}`;
    if (lblArty) lblArty.textContent = state.artilleryEnabled ? 'ON' : 'OFF';
  }
  if (btnSub) {
    const showSub = state.theater === 'SEA' || (state.theater === 'COMBINED' && state.selectedMode !== 'combined_no_sea');
    btnSub.className = `${showSub ? '' : 'hidden '}btn-retro text-[10px] font-bold px-2.5 py-1 rounded ${state.submarinesEnabled ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-400'}`;
    if (lblSub) lblSub.textContent = state.submarinesEnabled ? 'ON' : 'OFF';
  }
  if (catBar) {
    if (state.theater === 'COMBINED') {
      catBar.classList.remove('hidden');
      const noSea = state.selectedMode === 'combined_no_sea';
      if (btnCatSea) {
        if (noSea) btnCatSea.classList.add('hidden');
        else btnCatSea.classList.remove('hidden');
      }
      if (noSea && state.selectedCombinedCat === 'sea') state.selectedCombinedCat = 'ground';
      ['plane', 'heli', 'ground', 'sea'].forEach((c) => {
        const b = document.getElementById(`btn-cat-${c}`);
        if (b) {
          const hide = c === 'sea' && noSea;
          b.className = `${hide ? 'hidden ' : ''}btn-retro text-[10px] font-pixel px-2.5 py-1.5 rounded ${state.selectedCombinedCat === c ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'}`;
        }
      });
    } else {
      catBar.classList.add('hidden');
    }
  }
  syncMobileControlsUI();

  if (state.theater === 'COMBINED') {
    if (theaterNote) theaterNote.textContent = 'COMBINED ARMS MASHUP • PLANES + HELICOPTERS + TANKS/AA/ARTY + SHIPS/SUBS';
    if (bgNote) bgNote.textContent = 'Live All-Domain Battle Across Land, Sea & Sky Behind Menu!';
    if (vehHeading) vehHeading.textContent = `2. PICK ANY VEHICLE (${(state.selectedCombinedCat || 'plane').toUpperCase()} CLASS)`;
    if (launchBtn) launchBtn.textContent = 'DEPLOY COMBINED! ▶';
    if (tipEl) tipEl.textContent = 'TIP: Choose ANY plane, helicopter, tank/AA/artillery, or warship/submarine! Try 4v4 (1-per-class), 8v8, FFA, or Air+Heli+Ground Only!';
    if (keyStrip) {
      keyStrip.innerHTML = `<div><span class="text-amber-300 font-bold">[↑↓←→ / WASD]</span> Fly / Hover / Drive / Helm &bull; <span class="text-white font-bold">[SPACE]</span> Primary Fire &bull; <span class="text-emerald-300 font-bold">[R/V]</span> Radar Lock/Mode</div>
        <div><span class="text-orange-300 font-bold">[Q/X]</span> Swap/Fire Missile &bull; <span class="text-cyan-300 font-bold">[U/I]</span> Ship/Tank/MQ-9 Drone &bull; <span class="text-rose-300 font-bold">[T]</span> C-RAM &bull; <span class="text-sky-300 font-bold">[F]</span> Flares</div>`;
    }
  } else if (state.theater === 'HELI') {
    if (theaterNote) theaterNote.textContent = 'HELICOPTER GUNSHIPS • HOVER COMBAT, HELLFIRE ATGMs, STINGER IR & GROUND STRIKE';
    if (bgNote) bgNote.textContent = 'Live AI Gunship Squadron Hovering Over Rough Ridges Behind Menu!';
    if (vehHeading) vehHeading.textContent = '2. SELECT ATTACK HELICOPTER (4 GUNSHIPS UNLOCKED)';
    if (launchBtn) launchBtn.textContent = 'LIFTOFF! ▶';
    if (tipEl) tipEl.textContent = 'TIP: Hover & climb with [↑/↓ W/S], dash with [←/→ A/D], lock targets [R], swap Hellfire ATGM / Stinger IR [Q], fire [X], pop Flares [F]!';
    if (keyStrip) {
      keyStrip.innerHTML = `<div><span class="text-amber-300 font-bold">[↑/↓ W/S]</span> Collective Lift &bull; <span class="text-amber-300 font-bold">[←/→ A/D]</span> Cyclic Dash &bull; <span class="text-white font-bold">[SPACE]</span> Chain Gun &bull; <span class="text-emerald-300 font-bold">[R]</span> Radar Lock</div>
        <div><span class="text-orange-300 font-bold">[Q]</span> Swap Hellfire/Stinger &bull; <span class="text-orange-300 font-bold">[X]</span> Fire Missile &bull; <span class="text-emerald-300 font-bold">[V]</span> Radar Mode &bull; <span class="text-sky-300 font-bold">[F]</span> Flares/Chaff</div>`;
    }
  } else if (state.theater === 'GROUND') {
    const isStrike = isGroundStrikeMode();
    if (theaterNote) theaterNote.textContent = 'GROUND COMBAT • AIR-TO-GROUND STRIKES, ROUGH TERRAIN TANKS, ATGMs & RADAR';
    if (bgNote) bgNote.textContent = 'Live AI Armored Tank Battle Running Across Rough Ridges Behind Menu!';
    if (vehHeading) vehHeading.textContent = isStrike ? '2. SELECT STRIKE BOMBER (ALL UNLOCKED)' : '2. SELECT PIXEL TANK (ALL UNLOCKED)';
    if (launchBtn) launchBtn.textContent = isStrike ? 'LAUNCH STRIKE! ▶' : 'ROLL OUT! ▶';
    if (tipEl) {
      tipEl.textContent = isStrike
        ? 'TIP: Align terrain CCIP Sight & drop Bombs [X/B], pop Flares [F] vs SAMs/Escorts, land on Blue Runway to reload — or [C] eject!'
        : 'TIP: Lock enemy tanks with [R] for predictive speed/direction AIM EL guidance, lob Explosive Shells [SPACE], fire ATGMs [X], pop Flares [F]!';
    }
    if (keyStrip) {
      keyStrip.innerHTML = isStrike
        ? `<div><span class="text-amber-300 font-bold">[↑/↓ W/S]</span> Thrust &bull; <span class="text-amber-300 font-bold">[←/→ A/D]</span> Pitch &bull; <span class="text-white font-bold">[SPACE]</span> Cannon &bull; <span class="text-amber-300 font-bold">[C]</span> Eject!</div>
           <div><span class="text-orange-300 font-bold">[X / B]</span> Drop Bomb &bull; <span class="text-emerald-300 font-bold">[R]</span> Radar Lock &bull; <span class="text-emerald-300 font-bold">[V]</span> Mode &bull; <span class="text-sky-300 font-bold">[F]</span> Flares/Chaff</div>`
        : `<div><span class="text-amber-300 font-bold">[←/→ A/D]</span> Drive Tank &bull; <span class="text-amber-300 font-bold">[↑/↓ W/S]</span> Cannon Elev &bull; <span class="text-white font-bold">[SPACE]</span> HE Shell &bull; <span class="text-amber-300 font-bold">[G]</span> Coax MG</div>
           <div><span class="text-emerald-300 font-bold">[R]</span> Radar FCC Lock &bull; <span class="text-emerald-300 font-bold">[V]</span> Mode &bull; <span class="text-orange-300 font-bold">[X]</span> ATGM (1–2) &bull; <span class="text-sky-300 font-bold">[F]</span> Flares/Smoke</div>`;
    }
  } else if (state.theater === 'SEA') {
    const isBomber = state.selectedMode === 'sea_bomber';
    if (theaterNote) theaterNote.textContent = 'SEA COMBAT • CARRIER BOMBERS, WARSHIPS, TORPEDOES, MISSILES & C-RAM';
    if (bgNote) bgNote.textContent = 'Live AI Naval Armada Battle Running on the Ocean Behind Menu!';
    if (vehHeading) vehHeading.textContent = isBomber ? '2. SELECT CARRIER BOMBER (ALL UNLOCKED)' : '2. SELECT PIXEL WARSHIP (ALL UNLOCKED)';
    if (launchBtn) launchBtn.textContent = isBomber ? 'LAUNCH! ▶' : 'BATTLE STATIONS! ▶';
    if (tipEl) {
      tipEl.textContent = isBomber
        ? 'TIP: Drop bombs [X/B] on enemy ships, pop Flares [F] vs SAMs, land on your Blue Carrier to reload — or [C] eject & swim/rescue!'
        : 'TIP: Lock ships with [R] for predictive AIM EL elevation, fire HE Shells [SPACE], ASM [E], Torpedoes [Z], and manually arm Emergency C-RAM [T] (20 ammo, 4/missile)!';
    }
    if (keyStrip) {
      keyStrip.innerHTML = isBomber
        ? `<div><span class="text-amber-300 font-bold">[↑/↓ W/S]</span> Thrust &bull; <span class="text-amber-300 font-bold">[←/→ A/D]</span> Pitch &bull; <span class="text-amber-300 font-bold">[SPACE]</span> Cannon &bull; <span class="text-amber-300 font-bold">[C]</span> Eject!</div>
           <div><span class="text-orange-300 font-bold">[X / B]</span> Drop Bomb &bull; <span class="text-emerald-300 font-bold">[R]</span> Radar Lock &bull; <span class="text-emerald-300 font-bold">[V]</span> Mode &bull; <span class="text-sky-300 font-bold">[F]</span> Flares/Chaff</div>`
        : `<div><span class="text-amber-300 font-bold">[←/→ A/D]</span> Ship Helm &bull; <span class="text-amber-300 font-bold">[↑/↓ W/S]</span> Cannon Elev &bull; <span class="text-white font-bold">[SPACE]</span> HE Cannon &bull; <span class="text-rose-300 font-bold">[T]</span> Emergency C-RAM</div>
           <div><span class="text-emerald-300 font-bold">[R]</span> Radar FCC &bull; <span class="text-cyan-300 font-bold">[U/I]</span> Seahawk Drone (Scout/Atk/Def) &bull; <span class="text-rose-300 font-bold">[Q/X]</span> ASM/TORP &bull; <span class="text-sky-300 font-bold">[F]</span> Chaff</div>`;
    }
  } else {
    if (theaterNote) theaterNote.textContent = 'CLASSIC 2D PIXEL PLANES × RADAR & HEAT-SEEKING COMBAT';
    if (bgNote) bgNote.textContent = 'Live AI Squadron Dogfight Running in Sky Behind Menu!';
    if (vehHeading) vehHeading.textContent = '2. SELECT PIXEL AIRCRAFT (ALL UNLOCKED)';
    if (launchBtn) launchBtn.textContent = 'SCRAMBLE! ▶';
    if (tipEl) tipEl.textContent = 'TIP: Land gently on your friendly Blue Runway to repair wings/radar & reload missiles — or press [C] to parachute & sprint into the Barn!';
    if (keyStrip) {
      keyStrip.innerHTML = `<div><span class="text-amber-300 font-bold">[↑/↓ or W/S]</span> Thrust &amp; WEP &bull; <span class="text-amber-300 font-bold">[←/→ or A/D]</span> Pitch/Loop &bull; <span class="text-amber-300 font-bold">[SPACE]</span> Cannon &bull; <span class="text-amber-300 font-bold">[C]</span> Eject Parachute!</div>
        <div><span class="text-emerald-300 font-bold">[R]</span> Radar Lock &bull; <span class="text-emerald-300 font-bold">[V]</span> Mode (SRC/ACM/PD/OFF) &bull; <span class="text-rose-300 font-bold">[Q]</span> Swap IR/SARH &bull; <span class="text-rose-300 font-bold">[X]</span> Fire Missile &bull; <span class="text-sky-300 font-bold">[F]</span> Flares/Chaff</div>`;
    }
  }
}

export function renderPlaneCards() {
  const grid = document.getElementById('plane-grid');
  grid.innerHTML = '';

  const isCombined = state.theater === 'COMBINED';
  const isSeaShips = (state.theater === 'SEA' && state.selectedMode !== 'sea_bomber') || (isCombined && state.selectedCombinedCat === 'sea');
  const isGroundTanks = (state.theater === 'GROUND' && !isGroundStrikeMode()) || (isCombined && state.selectedCombinedCat === 'ground');
  const isHelis = state.theater === 'HELI' || (isCombined && state.selectedCombinedCat === 'heli');
  const isBomberPick = (state.theater === 'SEA' && state.selectedMode === 'sea_bomber') || (state.theater === 'GROUND' && isGroundStrikeMode());
  let groundPool = TANK_DEFS;
  if (isGroundTanks) {
    if (state.selectedMode === 'ground_convoy_defend') {
      groundPool = AA_VEHICLE_DEFS;
    } else if (state.selectedMode === 'ground_artillery') {
      groundPool = [...ARTILLERY_DEFS, ...HIMARS_DEFS];
    } else if (state.selectedMode === 'ground_killstreak') {
      groundPool = state.artilleryEnabled ? [...TANK_DEFS, ...AA_VEHICLE_DEFS, ...HIMARS_DEFS, ...ARTILLERY_DEFS] : [...TANK_DEFS, ...AA_VEHICLE_DEFS, ...HIMARS_DEFS];
    } else {
      groundPool = state.artilleryEnabled ? [...TANK_DEFS, ...AA_VEHICLE_DEFS, ...HIMARS_DEFS, ...ARTILLERY_DEFS] : [...TANK_DEFS, ...AA_VEHICLE_DEFS, ...HIMARS_DEFS];
    }
    if (!groundPool.some((d) => d.id === state.selectedTankId)) {
      state.selectedTankId = groundPool[0].id;
    }
  }
  const seaPool = state.submarinesEnabled ? [...SHIP_DEFS, ...SUBMARINE_DEFS] : SHIP_DEFS;
  if (isSeaShips && !seaPool.some((d) => d.id === state.selectedShipId)) {
    state.selectedShipId = seaPool[0].id;
  }
  const airPool = isCombined ? [...AIRCRAFT_DEFS, ...BOMBER_DEFS, A10_WARTHOG_DEF] : AIRCRAFT_DEFS;
  const defs = isHelis ? HELI_DEFS : (isSeaShips ? seaPool : (isGroundTanks ? groundPool : (isBomberPick ? BOMBER_DEFS : airPool)));
  const selectedId = isHelis
    ? state.selectedHeliId
    : (isSeaShips
      ? state.selectedShipId
      : (isGroundTanks ? state.selectedTankId : (isBomberPick ? state.selectedBomberId : state.selectedPlaneId)));

  defs.forEach((def) => {
    const card = document.createElement('div');
    card.className = `plane-card p-2.5 rounded flex flex-col justify-between ${def.id === selectedId ? 'active' : ''}`;
    card.dataset.plane = def.id;

    const topRow = document.createElement('div');
    topRow.className = 'flex items-center justify-between gap-2 mb-1.5';

    const titleBox = document.createElement('div');
    titleBox.innerHTML = `
      <div class="font-pixel text-[10px] text-white">${def.name}</div>
      <div class="text-[10px] text-amber-300 font-bold">${def.role}</div>
    `;

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = isSeaShips ? 88 : (isGroundTanks ? 78 : 72);
    previewCanvas.height = isSeaShips ? 34 : (isGroundTanks ? 32 : 30);
    previewCanvas.className = 'shrink-0';
    const pctx = previewCanvas.getContext('2d');
    disableCanvasSmoothing(pctx);
    const cache = isHelis ? HELI_SPRITE_CACHE : (isSeaShips ? SHIP_SPRITE_CACHE : (isGroundTanks ? TANK_SPRITE_CACHE : SPRITE_CACHE));
    if (cache[def.id] && cache[def.id].blue) {
      pctx.drawImage(cache[def.id].blue, 0, 0, previewCanvas.width, previewCanvas.height);
    }

    topRow.appendChild(titleBox);
    topRow.appendChild(previewCanvas);

    const stats = document.createElement('div');
    stats.className = 'text-[10px] text-slate-300 space-y-1 border-t border-slate-700/80 pt-1.5';
    const rdrBadge = def.hasPD
      ? `<span class="text-emerald-300 font-bold">PD ${(def.maxRadarM / 1000).toFixed(1)}km</span>`
      : `<span class="text-sky-300 font-bold">SRC ${(def.maxRadarM / 1000).toFixed(1)}km</span>`;

    if (isHelis) {
      stats.innerHTML = `
        <div class="flex justify-between"><span>ARMOR / SPD</span><span class="text-sky-200 font-bold">${def.hpMax} HP • ${Math.round(def.maxSpeed * 0.9)}km/h</span></div>
        <div class="flex justify-between"><span>CHAIN GUN</span><span class="text-amber-200 font-bold">${def.gunMax}x (${def.gunDmg} DMG)</span></div>
        <div class="flex justify-between"><span>RADAR</span>${rdrBadge}</div>
        <div class="flex justify-between"><span>LOADOUT</span><span class="text-orange-300 font-bold">${def.atgmMax}xATGM • ${def.irMax}xIR</span></div>
      `;
    } else if (isSeaShips) {
      const spdKts = Math.round(def.maxSpeed * 0.32);
      const gunLbl = def.isSubmarine
        ? `${def.tvMissileMax || 4}x TV-GUIDED`
        : (def.shellBurst > 1 ? `${def.shellBurst}x HE SALVO` : `${def.shellDmg} DMG HE`);
      const armLbl = def.isSubmarine
        ? `${def.suborbitalMax || 2}xSUBORB • ${def.torpMax}xTORP`
        : `${def.asmMax}xASM • ${def.torpMax}xTORP • ${def.suborbitalMax || 4}xSUB`;
      stats.innerHTML = `
        <div class="flex justify-between"><span>HULL / SPEED</span><span class="text-sky-200 font-bold">${def.hpMax} HP • ${spdKts}kt</span></div>
        <div class="flex justify-between"><span>${def.isSubmarine ? 'TV MISSILE' : 'HE CANNON'}</span><span class="text-amber-200 font-bold">${gunLbl}</span></div>
        <div class="flex justify-between"><span>RADAR</span>${rdrBadge}</div>
        <div class="flex justify-between"><span>ARMAMENT</span><span class="text-rose-300 font-bold">${armLbl}</span></div>
      `;
    } else if (isGroundTanks) {
      const spdKmh = Math.round(def.maxSpeed * 0.48);
      const gunLbl = def.isHimars
        ? `2x GMLRS HE (${def.shellMax})`
        : (def.shellBurst > 1 ? `${def.shellBurst}x 30mm HE` : `${def.shellDmg} DMG HE`);
      const loadLbl = def.isHimars
        ? `${def.suborbitalMax}xSUBORB • ${def.tvMissileMax}xTV-MSL`
        : `${def.atgmMax}xATGM • ${def.cmMax}xFLR`;
      stats.innerHTML = `
        <div class="flex justify-between"><span>ARMOR / SPD</span><span class="text-sky-200 font-bold">${def.hpMax} HP • ${spdKmh}km/h</span></div>
        <div class="flex justify-between"><span>${def.isHimars ? 'ROCKET POD' : 'HE CANNON'}</span><span class="text-amber-200 font-bold">${gunLbl}</span></div>
        <div class="flex justify-between"><span>RADAR FCC</span>${rdrBadge}</div>
        <div class="flex justify-between"><span>LOADOUT</span><span class="text-orange-300 font-bold">${loadLbl}</span></div>
      `;
    } else if (isBomberPick) {
      const spdPct = Math.round((def.wepSpeed / 560) * 100);
      stats.innerHTML = `
        <div class="flex justify-between"><span>WEP SPEED</span><span class="text-sky-200 font-bold">${spdPct}%</span></div>
        <div class="flex justify-between"><span>BOMBS</span><span class="text-orange-300 font-bold">${def.bombMax}x HEAVY HE</span></div>
        <div class="flex justify-between"><span>RADAR</span>${rdrBadge}</div>
        <div class="flex justify-between"><span>DEFENSE</span><span class="text-cyan-300 font-bold">${def.cmMax}x FLARES</span></div>
      `;
    } else {
      const spdPct = Math.round((def.wepSpeed / 560) * 100);
      const turnPct = Math.round((def.turnRate / 3.6) * 100);
      stats.innerHTML = `
        <div class="flex justify-between"><span>WEP SPEED</span><span class="text-sky-200 font-bold">${spdPct}%</span></div>
        <div class="flex justify-between"><span>AGILITY</span><span class="text-amber-200 font-bold">${turnPct}%</span></div>
        <div class="flex justify-between"><span>RADAR</span>${rdrBadge}</div>
        <div class="flex justify-between"><span>LOADOUT</span><span class="text-rose-300 font-bold">${def.irMax}xIR • ${def.sarhMax}xSARH</span></div>
      `;
    }

    card.appendChild(topRow);
    card.appendChild(stats);
    card.addEventListener('click', () => {
      if (isHelis) state.selectedHeliId = def.id;
      else if (isSeaShips) state.selectedShipId = def.id;
      else if (isGroundTanks) state.selectedTankId = def.id;
      else if (isBomberPick) state.selectedBomberId = def.id;
      else state.selectedPlaneId = def.id;
      audio.init();
      audio.beep(660, 0.05, 0.04, 'square');
      renderPlaneCards();
    });
    grid.appendChild(card);
  });

  const activeDef = defs.find((d) => d.id === selectedId);
  document.getElementById('selected-avionics-note').textContent = activeDef ? activeDef.avionicsNote : '';
}

let lastHudVehicleKind = null;

export function syncHUDLabelsForMode() {
  if (typeof document === 'undefined') return;
  const setTxt = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  const keybar = document.getElementById('bottom-keybar');

  const activeHeli = Boolean(state.playerHeli && state.playerHeli.alive) || state.theater === 'HELI';
  const activeAirPlane = Boolean(state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned);
  const activeGroundTank = (state.theater === 'GROUND' && !isGroundStrikeMode() && !activeAirPlane && !activeHeli)
    || (state.theater === 'COMBINED' && state.playerTank && state.playerTank.alive);
  const activeShip = (state.theater === 'SEA' && state.selectedMode !== 'sea_bomber' && !activeAirPlane)
    || (state.theater === 'COMBINED' && state.playerShip && state.playerShip.alive);

  if (activeHeli) {
    lastHudVehicleKind = 'heli';
    setTxt('lbl-thr', 'COLL');
    setTxt('lbl-ias', 'SPEED');
    setTxt('lbl-alt', 'ALT');
    setTxt('lbl-g', 'FLIGHT');
    setTxt('lbl-gun', 'CHAIN GUN');
    setTxt('lbl-cm', 'FLARES [F]');
    if (keybar) {
      keybar.innerHTML = `
        <span><b class="text-amber-300">↑↓/WS</b> HOVER/CLIMB</span>
        <span><b class="text-amber-300">←→/AD</b> CYCLIC</span>
        <span><b class="text-white">SPC</b> CHAIN GUN</span>
        <span><b class="text-emerald-300">R/V</b> RADAR</span>
        <span><b class="text-orange-300">Q/X</b> HELLFIRE/STINGER</span>
        <span><b class="text-sky-300">F</b> FLARES</span>
        ${state.selectedMode === 'ground_killstreak' ? '<span><b class="text-yellow-300">K</b> VEHICLE MENU</span>' : ''}
      `;
    }
  } else if (activeGroundTank) {
    lastHudVehicleKind = 'tank';
    const isHimars = Boolean(state.playerTank && state.playerTank.def && state.playerTank.def.isHimars);
    setTxt('lbl-thr', 'DRIVE');
    setTxt('lbl-ias', 'SPEED');
    setTxt('lbl-alt', 'TURRET');
    setTxt('lbl-g', 'SLOPE');
    setTxt('lbl-gun', isHimars ? 'GMLRS HE' : 'HE SHELL');
    setTxt('lbl-cm', 'FLARES [F]');
    if (keybar) {
      keybar.innerHTML = isHimars
        ? `
          <span><b class="text-amber-300">←→/AD</b> DRIVE</span>
          <span><b class="text-white">SPC</b> GMLRS</span>
          <span><b class="text-amber-300">B</b> SUBORBITAL (3)</span>
          <span><b class="text-emerald-300">E</b> TV-MSL (3)</span>
          <span><b class="text-orange-300">Q/X</b> SWAP/FIRE</span>
          <span><b class="text-emerald-300">R/V</b> RADAR</span>
          <span><b class="text-sky-300">F</b> FLARES</span>
          ${state.selectedMode === 'ground_killstreak' ? '<span><b class="text-yellow-300">K</b> VEHICLE MENU</span>' : ''}
        `
        : `
          <span><b class="text-amber-300">←→/AD</b> DRIVE</span>
          <span><b class="text-amber-300">↑↓/WS</b> ELEV</span>
          <span><b class="text-white">SPC</b> HE SHELL</span>
          <span><b class="text-amber-300">G</b> COAX MG</span>
          <span><b class="text-emerald-300">R</b> RADAR FCC</span>
          <span><b class="text-emerald-300">V</b> MODE</span>
          <span><b class="text-orange-300">X</b> ATGM</span>
          <span><b class="text-sky-300">F</b> FLARES/SMOKE</span>
          ${state.selectedMode === 'ground_killstreak' ? '<span><b class="text-yellow-300">K</b> VEHICLE MENU</span>' : ''}
        `;
    }
  } else if (activeShip) {
    lastHudVehicleKind = 'ship';
    const isSub = Boolean(state.playerShip && state.playerShip.isSubmarine);
    setTxt('lbl-thr', 'HELM');
    setTxt('lbl-ias', 'SPEED');
    setTxt('lbl-alt', isSub ? 'DEPTH' : 'TURRET');
    setTxt('lbl-g', isSub ? 'VISION' : 'C-RAM [T]');
    setTxt('lbl-gun', isSub ? 'SUBORB [B]' : 'HE SHELL');
    setTxt('lbl-cm', 'CHF/DEC [F]');
    if (keybar) {
      keybar.innerHTML = isSub
        ? `
          <span><b class="text-amber-300">←→/AD</b> HELM</span>
          <span><b class="text-cyan-300">↑↓/WS</b> SURF/DIVE</span>
          <span><b class="text-sky-300">SPC/Z</b> TORP</span>
          <span><b class="text-emerald-300">E</b> TV-MSL</span>
          <span><b class="text-amber-300">B</b> SUBORBITAL (2)</span>
          <span><b class="text-rose-300">Q/X</b> SWAP/FIRE</span>
          <span><b class="text-emerald-300">R/V</b> SONAR</span>
          <span><b class="text-sky-300">F</b> DECOY</span>
          ${state.selectedMode === 'sea_token_war' ? '<span><b class="text-yellow-300">K</b> FLEET MENU</span>' : ''}
        `
        : `
          <span><b class="text-amber-300">←→/AD</b> HELM</span>
          <span><b class="text-amber-300">↑↓/WS</b> ELEV</span>
          <span><b class="text-white">SPC</b> HE CANNON</span>
          <span><b class="text-amber-300">G</b> GATLING</span>
          <span><b class="text-rose-300">T</b> C-RAM (20)</span>
          <span><b class="text-amber-300">B</b> SUBORBITAL (4)</span>
          <span><b class="text-cyan-300">U/I</b> SEAHAWK</span>
          <span><b class="text-emerald-300">R</b> LOCK</span>
          <span><b class="text-rose-300">Q/X</b> ASM/TORP/SUB</span>
          <span><b class="text-sky-300">F</b> CHAFF/DEC</span>
          ${state.selectedMode === 'sea_token_war' ? '<span><b class="text-yellow-300">K</b> FLEET MENU</span>' : ''}
        `;
    }
  } else if ((state.theater === 'SEA' && (state.selectedMode === 'sea_bomber' || activeAirPlane)) || (state.theater === 'GROUND' && (isGroundStrikeMode() || activeAirPlane))) {
    lastHudVehicleKind = 'bomber';
    const isStealth = Boolean(state.playerPlane && state.playerPlane.isStealthPlane);
    setTxt('lbl-thr', 'THR');
    setTxt('lbl-ias', 'IAS');
    setTxt('lbl-alt', 'ALT');
    setTxt('lbl-g', isStealth ? 'STEALTH [T]' : 'G-LOAD');
    setTxt('lbl-gun', 'GUN');
    setTxt('lbl-cm', 'FLR/CHF [F]');
    if (keybar) {
      keybar.innerHTML = isStealth
        ? `
          <span><b class="text-amber-300">↑↓/WS</b> THR/WEP</span>
          <span><b class="text-amber-300">←→/AD</b> PITCH</span>
          <span><b class="text-white">SPC</b> 25mm CANNON</span>
          <span><b class="text-cyan-300">X / E</b> FIRE-AND-FORGET (8)</span>
          <span><b class="text-cyan-300">T</b> STEALTH MODE</span>
          <span><b class="text-sky-300">F</b> FLARES</span>
          <span><b class="text-yellow-300">K</b> FLEET MENU</span>
        `
        : `
          <span><b class="text-amber-300">↑↓/WS</b> THR/WEP</span>
          <span><b class="text-amber-300">←→/AD</b> PITCH</span>
          <span><b class="text-white">SPC</b> ${state.playerPlane && state.playerPlane.def.isDualCannon ? 'DUAL CANNONS' : 'GUN'}</span>
          <span><b class="text-orange-300">Q / X</b> ${state.playerPlane && state.playerPlane.def.isSeaplane ? 'TORP / ASM' : 'BOMB / MSL'}</span>
          <span><b class="text-emerald-300">R</b> LOCK</span>
          <span><b class="text-sky-300">F</b> FLARES</span>
          ${(state.selectedMode === 'ground_killstreak' || state.selectedMode === 'sea_token_war') ? '<span><b class="text-yellow-300">K</b> VEHICLE MENU</span>' : '<span><b class="text-amber-300">C</b> EJECT</span>'}
        `;
    }
  } else {
    lastHudVehicleKind = 'plane';
    setTxt('lbl-thr', 'THR');
    setTxt('lbl-ias', 'IAS');
    setTxt('lbl-alt', 'ALT');
    setTxt('lbl-g', 'G-LOAD');
    setTxt('lbl-gun', 'GUN');
    setTxt('lbl-cm', 'FLR/CHF [F]');
    if (keybar) {
      keybar.innerHTML = `
        <span><b class="text-amber-300">↑↓/WS</b> THR/WEP</span>
        <span><b class="text-amber-300">←→/AD</b> PITCH</span>
        <span><b class="text-white">SPC</b> GUN</span>
        <span><b class="text-emerald-300">R</b> LOCK</span>
        <span><b class="text-emerald-300">V</b> RADAR</span>
        <span><b class="text-rose-300">Q</b> IR/SARH</span>
        <span><b class="text-rose-300">X</b> FIRE MSL</span>
        <span><b class="text-sky-300">F</b> FLARE/CHAFF</span>
        <span><b class="text-amber-300">C</b> EJECT</span>
      `;
    }
  }
}

export function renderRadarAndRWR(dt) {
  if (state.gameState !== 'PLAYING') return;
  if (state.playerHeli && state.playerHeli.alive) {
    renderHeliRadarAndRWR(dt);
    return;
  }
  const seaPlaneActive = state.theater === 'SEA' && state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned;
  if ((state.theater === 'SEA' && state.selectedMode !== 'sea_bomber' && !seaPlaneActive) || (state.theater === 'COMBINED' && state.playerShip && state.playerShip.alive)) {
    renderShipRadarAndRWR(dt);
    return;
  }
  if ((state.theater === 'GROUND' && !isGroundStrikeMode() && !(state.selectedMode === 'ground_killstreak' && state.killstreak.activeStreak)) || (state.theater === 'COMBINED' && state.playerTank && state.playerTank.alive)) {
    renderTankRadarAndRWR(dt);
    return;
  }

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
    const coneHalf = getRadarConeHalfRad(p, mode);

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

    // Also plot surface warships on airborne radar in Sea Bomber mode!
    if (state.theater === 'SEA') {
      for (const ship of state.ships) {
        if (!ship.alive || ship.team === p.team) continue;
        const det = evaluateRadarDetection(p, ship);
        if (det.detected && det.distM <= maxRangeM) {
          const relAz = wrapAngle(det.losAngle - p.angle);
          const rr = (det.distM / maxRangeM) * maxR;
          const bx = ox + Math.sin(relAz) * rr;
          const by = oy - Math.cos(relAz) * rr;
          radarCtx.fillStyle = '#fb923c';
          radarCtx.fillRect(bx - 4, by - 2, 8, 4);
          if (p.radarTarget === ship) {
            radarCtx.strokeStyle = '#fde047';
            radarCtx.lineWidth = 1.5;
            radarCtx.strokeRect(bx - 6, by - 6, 12, 12);
          }
        }
      }
    }

    // Also plot ground targets on airborne radar in Ground Strike modes!
    if (state.theater === 'GROUND' || state.theater === 'COMBINED') {
      for (const gt of state.groundTargets) {
        if (!gt.alive || gt.team === p.team) continue;
        const det = evaluateRadarDetection(p, gt);
        if (det.detected && det.distM <= maxRangeM) {
          const relAz = wrapAngle(det.losAngle - p.angle);
          const rr = (det.distM / maxRangeM) * maxR;
          const bx = ox + Math.sin(relAz) * rr;
          const by = oy - Math.cos(relAz) * rr;
          radarCtx.fillStyle = gt.isPrimaryObjective ? '#facc15' : '#fb7185';
          radarCtx.fillRect(bx - 3, by - 2, 6, 4);
          if (p.radarTarget === gt) {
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
  const tokBtn = document.getElementById('btn-hud-tokens');
  const isTokenMode = state.selectedMode === 'ground_killstreak' || state.selectedMode === 'sea_token_war';
  if (tokBtn) {
    if (isTokenMode) {
      tokBtn.classList.remove('hidden');
      tokBtn.textContent = `🪙 ${state.killstreak.tokens} TKN [K]`;
    } else {
      tokBtn.classList.add('hidden');
    }
  }
  if (state.playerHeli && state.playerHeli.alive) {
    if (lastHudVehicleKind !== 'heli') syncHUDLabelsForMode();
    updateHeliHUD(dt);
    return;
  }
  const seaPlaneActive = state.theater === 'SEA' && state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned;
  if ((state.theater === 'SEA' && state.selectedMode !== 'sea_bomber' && !seaPlaneActive) || (state.theater === 'COMBINED' && state.playerShip && state.playerShip.alive)) {
    if (lastHudVehicleKind !== 'ship') syncHUDLabelsForMode();
    updateShipHUD(dt);
    return;
  }
  if ((state.theater === 'GROUND' && !isGroundStrikeMode() && !(state.selectedMode === 'ground_killstreak' && state.killstreak.activeStreak)) || (state.theater === 'COMBINED' && state.playerTank && state.playerTank.alive)) {
    if (lastHudVehicleKind !== 'tank') syncHUDLabelsForMode();
    updateTankHUD(dt);
    return;
  }
  if (lastHudVehicleKind !== 'bomber' && lastHudVehicleKind !== 'plane') syncHUDLabelsForMode();

  const p = state.playerPlane;
  const activeJet = p && p.alive && !p.abandoned;

  const thrEl = document.getElementById('hud-thr');
  if (activeJet) {
    const thr = Math.round(p.throttle);
    thrEl.textContent = thr > 100 ? `WEP ${thr}%` : `${thr}%`;
    thrEl.className = thr > 100 ? 'font-extrabold text-orange-400' : 'font-extrabold text-white';

    const iasKmh = Math.round(p.speed * 2.1);
    document.getElementById('hud-ias').textContent = `${iasKmh} km/h`;

    const refY = state.theater === 'SEA' ? SEA_SURFACE_Y : (state.theater === 'GROUND' ? getGroundTerrainY(p.x) : (BASES.blue.y - 11));
    const altM = Math.max(0, Math.round((refY - p.y) * PX_TO_M));
    document.getElementById('hud-alt').textContent = `${altM} m`;

    const gEl = document.getElementById('hud-g');
    if (p.isStealthPlane) {
      gEl.textContent = p.stealthActive ? 'ACTIVE' : 'OFF';
      gEl.className = p.stealthActive ? 'font-extrabold text-cyan-300' : 'font-bold text-slate-400';
    } else {
      gEl.textContent = `${p.gLoad.toFixed(1)} G`;
      gEl.className = Math.abs(p.gLoad) > 6.5 ? 'font-bold text-rose-400' : 'font-bold text-emerald-300';
    }

    document.getElementById('hud-gun').textContent = p.gunAmmo;
    document.getElementById('hud-ir').textContent = p.def.isFireAndForget
      ? (p.asmAmmo || 0)
      : (p.def.isSeaplane ? (p.torpAmmo || 0) : (p.isBomber ? p.bombAmmo : p.irAmmo));
    document.getElementById('hud-sarh').textContent = p.def.isFireAndForget
      ? (p.stealthActive ? 'ON' : 'OFF')
      : (p.def.isSeaplane
        ? (p.asmAmmo || 0)
        : (p.isBomber ? (state.theater === 'SEA' ? `${p.asmAmmo || 0}/${p.torpAmmo || 0}` : p.irAmmo) : p.sarhAmmo));
    document.getElementById('hud-cm').textContent = p.cmAmmo;

    const rowIr = document.getElementById('row-ir');
    const rowSarh = document.getElementById('row-sarh');
    const pill = document.getElementById('hud-weapon-pill');

    if (p.def.isFireAndForget) {
      rowIr.className = 'flex justify-between gap-2 px-1 rounded bg-cyan-500/25 border border-cyan-400/60';
      rowSarh.className = 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = '►FAF MSL';
      rowSarh.firstElementChild.textContent = 'STEALTH [T]';
      pill.textContent = p.stealthActive
        ? '👻 F-35X SEA HAWK: STEALTH ON (RADAR INVISIBLE) • 8x FIRE-AND-FORGET [X] • 25mm CANNON [SPC]'
        : 'F-35X SEA HAWK: STEALTH OFF [T] • FIRE-AND-FORGET [X] • 25mm CANNON [SPC]';
      pill.className = 'bg-slate-950/85 border border-cyan-400 px-3 py-0.5 rounded text-[11px] font-bold text-cyan-300';
    } else if (p.def.isSeaplane) {
      const torpSel = p.activeWeapon === 'TORP';
      rowIr.className = torpSel ? 'flex justify-between gap-2 px-1 rounded bg-sky-500/25 border border-sky-400/60' : 'flex justify-between gap-2 px-1 rounded';
      rowSarh.className = !torpSel ? 'flex justify-between gap-2 px-1 rounded bg-emerald-500/25 border border-emerald-400/60' : 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = torpSel ? '►TORP [Z]' : 'TORP [Z]';
      rowSarh.firstElementChild.textContent = !torpSel ? '►ASM [E]' : 'ASM [E]';
      pill.textContent = '✈ PBY-X SEAPLANE: DUAL CANNONS [SPC] • 4x TORPEDOES [Z] • 2x ASM [E] • 10x FLARES [F]';
      pill.className = 'bg-slate-950/80 border border-sky-400/60 px-3 py-0.5 rounded text-[11px] font-bold text-sky-300';
    } else if (p.isBomber) {
      const bombSelected = p.activeWeapon === 'BOMB';
      const isSeaB = state.theater === 'SEA';
      rowIr.className = bombSelected ? 'flex justify-between gap-2 px-1 rounded bg-orange-500/25 border border-orange-400/60' : 'flex justify-between gap-2 px-1 rounded';
      rowSarh.className = !bombSelected ? 'flex justify-between gap-2 px-1 rounded bg-emerald-500/25 border border-emerald-400/60' : 'flex justify-between gap-2 px-1 rounded';
      rowIr.firstElementChild.textContent = bombSelected
        ? (state.theater === 'GROUND' ? '►LGB BOMBS' : '►HE BOMBS')
        : (state.theater === 'GROUND' ? 'LGB BOMBS' : 'HE BOMBS');
      rowSarh.firstElementChild.textContent = isSeaB
        ? (p.activeWeapon === 'ASM' ? '►ASM/TORP' : (p.activeWeapon === 'TORP' ? 'ASM/►TORP' : 'ASM/TORP'))
        : (!bombSelected ? '►IR AIM-9' : 'IR AIM-9');
      const outAll = p.bombAmmo <= 0 && (!isSeaB || ((p.asmAmmo || 0) <= 0 && (p.torpAmmo || 0) <= 0));
      pill.textContent = outAll
        ? (state.theater === 'GROUND' ? 'LGB BAY EMPTY — LAND ON BLUE RUNWAY TO RELOAD!' : 'ORDNANCE EMPTY — LAND ON BLUE CARRIER TO RELOAD!')
        : (state.theater === 'GROUND'
          ? 'LASER-GUIDED BOMBS: LOCK/POINT TARGET & PRESS [X/B] — LGB GUIDES ONTO TARGET!'
          : `CARRIER BOMBER: [Q] SWAP (ACTIVE: ${p.activeWeapon}) • [B] BOMB • [E] ASM-84 • [Z] TORPEDO`);
      pill.className = outAll
        ? 'bg-amber-950/90 border border-amber-400 px-3 py-0.5 rounded text-[11px] font-bold text-amber-200'
        : 'bg-slate-950/80 border border-orange-400/60 px-3 py-0.5 rounded text-[11px] font-bold text-orange-300';
    } else if (p.activeWeapon === 'IR') {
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

    const hpPct = Math.max(0, Math.round((p.hp / p.hpMax) * 100));
    let noteText = 'ALL SYSTEMS OK';
    let noteClass = 'text-emerald-300';
    if (p.comp.radar < 0.22) {
      noteText = 'RADAR OFFLINE!';
      noteClass = 'text-rose-400 font-bold';
    } else if (p.comp.engine < 0.6) {
      noteText = 'ENGINE THRUST LOSS';
      noteClass = 'text-amber-300';
    } else if (p.comp.wings < 0.6) {
      noteText = 'WING LIFT REDUCED';
      noteClass = 'text-amber-300';
    } else if (p.comp.tail < 0.6) {
      noteText = 'TAIL DAMAGED';
      noteClass = 'text-amber-300';
    } else if (hpPct < 100) {
      noteText = 'LAND TO REPAIR';
      noteClass = 'text-sky-300';
    }
    updateHullPaperDoll(
      'plane',
      { c1: p.comp.radar, c2: p.comp.wings, c3: p.comp.engine, c4: p.comp.tail },
      p.def.name,
      hpPct,
      noteText,
      noteClass
    );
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
  } else if (state.selectedMode === 'air_escort') {
    const convoyLeft = state.groundTargets.filter((g) => g.team === 'blue' && g.alive).length;
    leftEl.textContent = `RAIDERS: ${state.match.blueScore}`;
    modeEl.textContent = `ESCORT W${state.match.wave}`;
    rightEl.textContent = `CONVOY: ${convoyLeft}/5`;
  } else if (state.selectedMode === 'sea_bomber') {
    leftEl.textContent = `SUNK: ${state.match.blueScore}`;
    modeEl.textContent = `WAVE ${state.match.wave} • ${state.strikeDifficulty}`;
    rightEl.textContent = `BOMBERS: ${state.match.playerLives}`;
  } else if (state.selectedMode === 'ground_convoy') {
    leftEl.textContent = `TRUCKS: ${state.match.blueScore}`;
    modeEl.textContent = `CONVOY W${state.match.wave} • ${state.strikeDifficulty}`;
    rightEl.textContent = `JETS: ${state.match.playerLives}`;
  } else if (state.selectedMode === 'ground_base') {
    leftEl.textContent = `TARGETS: ${state.match.blueScore}/5`;
    modeEl.textContent = `BASE • ${state.strikeDifficulty}`;
    rightEl.textContent = `JETS: ${state.match.playerLives}`;
  } else if (state.selectedMode === 'ground_killstreak' || state.selectedMode === 'sea_token_war') {
    leftEl.textContent = `BLUE: ${state.match.blueScore}/30`;
    modeEl.textContent = `8v8 • 🪙 ${state.killstreak.tokens} TKN [K]`;
    rightEl.textContent = `RED: ${state.match.redScore}/30`;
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
    alertEl.textContent = state.selectedMode === 'sea_bomber'
      ? 'ON BLUE CARRIER DECK — REARMING / HOLD ↑ + → TO LAUNCH!'
      : 'ON BLUE RUNWAY — HOLD ↑ + ←/→ TO TAKE OFF';
    alertEl.className = 'font-pixel text-[10px] sm:text-xs px-3.5 py-1.5 rounded border-2 shadow-lg text-center bg-sky-950/90 border-sky-400 text-sky-200';
  } else if (state.playerPilot && state.playerPilot.alive && state.playerPilot.onGround) {
    alertEl.textContent = state.selectedMode === 'sea_bomber'
      ? 'SWIMMING TO BLUE CARRIER — PRESS [ENTER] FOR SAR RESCUE!'
      : 'RUNNING TO HANGAR BARN — PRESS [ENTER] FOR QUICK FERRY!';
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
