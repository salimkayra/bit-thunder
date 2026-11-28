// Explosions, damage, kill scoring, match win conditions, and Radar Academy lessons.
import { WORLD_W, BASE_Y, clamp } from './constants.js';
import { audio } from './audio.js';
import { state, pushEventToast, recordKillstreakKill } from './state.js';
import { createPlane } from './entities.js';

export function spawnExplosion(x, y, big = true) {
  const count = big ? 28 : 10;
  const palette = ['#ffffff', '#fef08a', '#fb923c', '#ef4444', '#475569'];
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = (big ? 45 : 25) + Math.random() * (big ? 240 : 110);
    state.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - (big ? 25 : 10),
      size: (big ? 6 : 4) + Math.random() * (big ? 8 : 4),
      color: palette[Math.floor(Math.random() * palette.length)],
      life: (big ? 0.45 : 0.22) + Math.random() * (big ? 0.45 : 0.2),
      maxLife: big ? 0.9 : 0.42
    });
  }

  const distToCam = Math.hypot(x - state.cam.x, y - state.cam.y);
  if (distToCam < 1800) {
    state.cam.shake = Math.max(state.cam.shake, (big ? 11 : 4) * (1 - distToCam / 1800));
  }
  if (state.gameState === 'PLAYING' && distToCam < 2200) {
    audio.playExplosion(big);
  }
}

export function applyDamage(victim, amount, attacker, hitX, hitY, weaponLabel = 'GUNS') {
  if (!victim.alive || victim.spawnGrace > 0) return;

  if (victim.isPlayer && victim.isOverpowered) {
    amount *= 0.25;
    victim.hp -= amount;
  } else {
    victim.hp -= amount;

    const r = Math.random();
    const subHit = amount / victim.hpMax;
    if (r < 0.24) {
      victim.comp.radar = Math.max(0, victim.comp.radar - subHit * 1.35);
      if (victim.comp.radar < 0.22) victim.radarTarget = null;
    } else if (r < 0.54) {
      victim.comp.wings = Math.max(0, victim.comp.wings - subHit * 1.15);
    } else if (r < 0.8) {
      victim.comp.engine = Math.max(0, victim.comp.engine - subHit * 1.2);
    } else {
      victim.comp.tail = Math.max(0, victim.comp.tail - subHit * 1.2);
    }
  }

  const sx = hitX !== undefined ? hitX : victim.x;
  const sy = hitY !== undefined ? hitY : victim.y;
  for (let i = 0; i < 5; i++) {
    state.particles.push({
      x: sx,
      y: sy,
      vx: (Math.random() - 0.5) * 140,
      vy: (Math.random() - 0.5) * 140,
      size: 4,
      color: i % 2 === 0 ? '#fef08a' : '#fb923c',
      life: 0.22,
      maxLife: 0.22
    });
  }

  if (victim.isPlayer && state.gameState === 'PLAYING') {
    state.cam.shake = Math.max(state.cam.shake, 4.5);
  }

  if (victim.hp <= 0) {
    destroyPlane(victim, attacker, weaponLabel);
  }
}

export function destroyPlane(victim, killer, weaponLabel = 'CRASH') {
  if (!victim.alive) return;
  victim.alive = false;
  victim.hp = 0;
  spawnExplosion(victim.x, victim.y, true);

  for (const p of state.planes) {
    if (p.radarTarget === victim) p.radarTarget = null;
    if (p.irLockedTarget === victim) p.irLockedTarget = null;
  }

  const creditTeam = killer && killer.team !== victim.team ? killer.team : (victim.team === 'blue' ? 'red' : 'blue');

  if (state.gameState === 'PLAYING') {
    if (state.selectedMode === 'academy') {
      handleAcademyKill(victim, killer, weaponLabel);
    } else if (state.selectedMode === 'ffa') {
      if (!victim.abandoned || killer) {
        if (killer && killer.isPlayer) {
          state.match.blueScore++;
          pushEventToast(`FFA SPLASH ${victim.callsign} [${weaponLabel}]!`, 'text-purple-300 border-purple-400');
        } else if (killer && !killer.isPlayer) {
          state.match.redScore++;
          if (victim.isPlayer && !victim.abandoned) {
            pushEventToast(`SPLASHED BY ${killer.callsign} [${weaponLabel}] — ∞ LIVES!`, 'text-rose-300 border-rose-400');
          }
        }
      }
    } else if (!victim.abandoned || killer) {
      if (creditTeam === 'blue') state.match.blueScore++;
      else state.match.redScore++;

      if (killer && killer.isPlayer) {
        recordKillstreakKill(killer);
        pushEventToast(`SPLASH ${victim.def.name} [${weaponLabel}]!`, 'text-amber-300 border-amber-400');
      } else if (victim.isPlayer && !victim.abandoned) {
        pushEventToast(`AIRCRAFT DESTROYED [${weaponLabel}]`, 'text-rose-300 border-rose-400');
      }
    }

    if (victim.isPlayer && !victim.abandoned) {
      state.match.playerDeaths++;
      if (state.selectedMode === 'survival' || state.selectedMode === 'air_escort' || state.selectedMode === 'sea_bomber' || state.selectedMode === 'ground_convoy' || state.selectedMode === 'ground_base') {
        state.match.playerLives--;
        if (state.match.playerLives <= 0) {
          let msg = `Shot down during Wave ${state.match.wave}! Total Bandits Splashed: ${state.match.blueScore}.`;
          if (state.selectedMode === 'air_escort') {
            msg = `Escort shot down during Raider Wave ${state.match.wave}! Enemy Raiders Splashed: ${state.match.blueScore}.`;
          } else if (state.selectedMode === 'sea_bomber') {
            msg = `Shot down during Fleet Wave ${state.match.wave}! Enemy Warships Sunk: ${state.match.blueScore}.`;
          } else if (state.selectedMode === 'ground_convoy') {
            msg = `Shot down during Convoy Wave ${state.match.wave}! Supply Trucks Destroyed: ${state.match.blueScore}.`;
          } else if (state.selectedMode === 'ground_base') {
            msg = `Shot down over the Enemy Base! Primary Base Targets Destroyed: ${state.match.blueScore}/5.`;
          }
          endMatch(false, msg);
          return;
        } else {
          pushEventToast(`SPARE AIRCRAFT READY (${state.match.playerLives} LEFT)`, 'text-sky-300 border-sky-400');
          state.match.respawnTimer = 2.4;
        }
      } else if (state.selectedMode === 'ffa' || state.selectedMode === 'overpowered') {
        state.match.respawnTimer = 1.6;
      } else {
        state.match.respawnTimer = 2.4;
      }
    }

    checkMatchWinConditions();
  }
}

export function checkMatchWinConditions() {
  if (state.gameState !== 'PLAYING') return;
  if (state.selectedMode === 'dogfight') {
    if (state.match.blueScore >= 15) {
      endMatch(true, `Blue Squadron achieved air supremacy (${state.match.blueScore} - ${state.match.redScore})!`);
    } else if (state.match.redScore >= 15) {
      endMatch(false, `Red Squadron captured the skies (${state.match.redScore} - ${state.match.blueScore}).`);
    }
  } else if (state.selectedMode === 'duel') {
    if (state.match.blueScore >= 3) {
      endMatch(true, `You defeated the Red Ace in 1v1 combat (${state.match.blueScore} - ${state.match.redScore})!`);
    } else if (state.match.redScore >= 3) {
      endMatch(false, `Crimson-1 won the Ace Duel (${state.match.redScore} - ${state.match.blueScore}).`);
    }
  }
}

export function endMatch(victory, subtitle) {
  state.gameState = 'GAMEOVER';
  audio.updateContinuous(false, 0, true, 0, 0, 0.016, state.match.timeSec);
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('gameover-modal');
  const titleEl = document.getElementById('gameover-title');
  const subEl = document.getElementById('gameover-sub');
  if (titleEl) {
    titleEl.textContent = victory ? 'MISSION VICTORY!' : 'MISSION DEFEATED';
    titleEl.className = `font-pixel text-lg ${victory ? 'text-amber-300' : 'text-rose-400'}`;
  }
  if (subEl) subEl.textContent = subtitle;
  if (modal) modal.classList.remove('hidden');
}

export function setupAcademyStep(step) {
  state.match.academyStep = step;
  state.planes = state.planes.filter((p) => p.isPlayer && p.alive);
  state.missiles = [];
  state.bullets = [];

  const pp = state.playerPlane;
  if (!pp || !pp.alive) return;
  pp.irAmmo = Math.max(pp.irAmmo, 4);
  pp.sarhAmmo = Math.max(pp.sarhAmmo, 2);
  pp.sarhCap = Math.max(pp.sarhCap, 2);
  pp.cmAmmo = Math.max(pp.cmAmmo, 24);

  const banner = typeof document !== 'undefined' ? document.getElementById('academy-banner') : null;
  if (banner) banner.classList.remove('hidden');

  if (step === 1) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">LESSON 1/4 — RADAR STT LOCK:</b> Point nose toward the Orange Drone ahead and press <b class="text-emerald-300">[R]</b> to acquire a Single-Target Track (STT) Radar Lock! (Try <b class="text-emerald-300">[V]</b> to inspect radar modes.)`;
    }
    const d = createPlane({
      defId: 'sabre',
      team: 'red',
      isDrone: true,
      callsign: 'DRONE-1',
      x: clamp(pp.x + 1600, 2000, WORLD_W - 2000),
      y: BASE_Y - 950,
      angle: 0,
      airborne: true
    });
    d.throttle = 72;
  } else if (step === 2) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">LESSON 2/4 — SARH RADAR MISSILE (FOX-1):</b> Keep <b class="text-emerald-300">STT Radar Lock [R]</b> on the Drone, press <b class="text-rose-300">[Q]</b> to select <b>SARH AIM-7</b>, and fire with <b class="text-rose-300">[X]</b> (or direct-fire <b class="text-rose-300">[E]</b>). Keep target inside your radar cone until impact!`;
    }
    pp.activeWeapon = 'SARH';
    const d = createPlane({
      defId: 'phantom',
      team: 'red',
      isDrone: true,
      callsign: 'DRONE-BVR',
      x: clamp(pp.x + (pp.x < WORLD_W / 2 ? 2600 : -2600), 2000, WORLD_W - 2000),
      y: BASE_Y - 1050,
      angle: pp.x < WORLD_W / 2 ? Math.PI : 0,
      airborne: true
    });
    d.throttle = 75;
  } else if (step === 3) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">LESSON 3/4 — IR HEATSEEKER (FOX-2):</b> Press <b class="text-amber-300">[Q]</b> to select <b>IR AIM-9</b>. Fly behind the afterburning Drone's tailpipe, listen for the high-pitched warble lock tone, and fire with <b class="text-rose-300">[X]</b>!`;
    }
    pp.activeWeapon = 'IR';
    const dir = Math.cos(pp.angle) >= 0 ? 1 : -1;
    const d = createPlane({
      defId: 'mig21',
      team: 'red',
      isDrone: true,
      callsign: 'DRONE-IR',
      x: clamp(pp.x + dir * 1050, 2000, WORLD_W - 2000),
      y: clamp(pp.y - 60, 700, BASE_Y - 600),
      angle: dir === 1 ? 0 : Math.PI,
      airborne: true
    });
    d.throttle = 108;
  } else if (step === 4) {
    if (banner) {
      banner.innerHTML = `<b class="text-amber-300">LESSON 4/4 — MISSILE EVASION &amp; FLARES:</b> An Aggressor Drone is locking you &amp; firing! Watch your top-left <b>RWR Scope</b>, turn hard &amp; press <b class="text-sky-300">[F]</b> to pop Flares/Chaff to defeat the missile, then splash the drone!`;
    }
    const dir = Math.cos(pp.angle) >= 0 ? 1 : -1;
    const d = createPlane({
      defId: 'mig21',
      team: 'red',
      isDrone: false,
      callsign: 'AGGRESSOR',
      x: clamp(pp.x + dir * 1850, 1800, WORLD_W - 1800),
      y: BASE_Y - 1000,
      angle: dir === 1 ? Math.PI : 0,
      airborne: true
    });
    d.gunAmmo = 0;
    d.irAmmo = 2;
    d.sarhAmmo = 1;
  }
}

export function handleAcademyKill(victim, killer, weaponLabel) {
  if (victim.team !== 'red') return;
  if (state.match.academyStep === 1) {
    pushEventToast('LOCK DRONE WITH RADAR [R] BEFORE DESTROYING IT!', 'text-amber-300 border-amber-400');
    setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'academy') setupAcademyStep(1); }, 1000);
  } else if (state.match.academyStep === 2) {
    if (weaponLabel === 'AIM-7B SARH') {
      pushEventToast('EXCELLENT BVR FOX-1 SPLASH!', 'text-emerald-300 border-emerald-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'academy') setupAcademyStep(3); }, 1200);
    } else {
      pushEventToast('USE SARH AIM-7 [Q + X] FOR THIS LESSON!', 'text-amber-300 border-amber-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'academy') setupAcademyStep(2); }, 1000);
    }
  } else if (state.match.academyStep === 3) {
    if (weaponLabel === 'AIM-9P IR') {
      pushEventToast('GREAT FOX-2 HEATSEEKER KILL!', 'text-amber-300 border-amber-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'academy') setupAcademyStep(4); }, 1200);
    } else {
      pushEventToast('USE IR AIM-9 [Q + X] FOR THIS LESSON!', 'text-amber-300 border-amber-400');
      setTimeout(() => { if (state.gameState === 'PLAYING' && state.selectedMode === 'academy') setupAcademyStep(3); }, 1000);
    }
  } else if (state.match.academyStep === 4) {
    endMatch(true, 'Congratulations! You mastered Multi-Mode Radar, SARH FOX-1, IR FOX-2 & Countermeasures!');
  }
}
