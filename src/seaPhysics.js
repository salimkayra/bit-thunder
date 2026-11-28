// Naval ship AI, ship physics & helm controls, CIWS point defense, shells, bombs, torpedoes, and naval missiles.
import { WORLD_W, wrapAngle, clamp } from './constants.js';
import { SEA_SURFACE_Y, SEA_FLOOR_Y, SUBMERGED_VISIBILITY_RATIO } from './seaConstants.js';
import { audio } from './audio.js';
import { state, pushEventToast, getStrikeDifficultyConfig } from './state.js';
import {
  SHELL_GRAVITY,
  BOMB_GRAVITY,
  CRAM_COST_PER_INTERCEPT,
  getShipRadarMode,
  evaluateShipRadarDetection,
  updateShipRWR,
  solveBallisticElevation,
  fireShipCannon,
  fireShipGatling,
  fireShipMissile,
  fireShipTorpedo,
  deployShipCountermeasures
} from './seaEntities.js';
import { spawnExplosion, applyDamage } from './combat.js';
import { spawnWaterPlume, applyShipDamage } from './seaCombat.js';
import { spawnArtilleryExplosion } from './groundPhysics.js';

function fireNavalSAM(ship, targetPlane) {
  if (!ship || !ship.alive || !targetPlane || !targetPlane.alive) return;
  const diff = state.selectedMode === 'sea_bomber' ? getStrikeDifficultyConfig() : { samCdMult: 1.0, aaRateMult: 1.0 };
  ship.samCooldown = (6.8 + Math.random() * 3.2) * diff.samCdMult;
  const ang = Math.atan2(targetPlane.y - (ship.y - 34), targetPlane.x - ship.x);
  state.missiles.push({
    id: state.nextEntityId++,
    type: 'SAM',
    team: ship.team,
    shooter: ship,
    target: targetPlane,
    x: ship.x,
    y: ship.y - ship.hullH * 0.85,
    vx: Math.cos(ang) * 230,
    vy: Math.sin(ang) * 230,
    angle: ang,
    speed: Math.round(410 * (0.9 + 0.1 * diff.aaRateMult)),
    maxSpeed: Math.round(690 * (0.9 + 0.1 * diff.aaRateMult)),
    accel: 320,
    turnRate: 2.35 * (0.85 + 0.15 * diff.aaRateMult),
    life: 8.5,
    lostLock: false,
    smokeAcc: 0
  });
  if (state.gameState === 'PLAYING' && Math.hypot(ship.x - state.cam.x, ship.y - state.cam.y) < 2400) {
    audio.playMissileLaunch(true);
  }
}

export function runEmergencyCRAM(ship, dt) {
  if (ship.cramCooldown > 0) ship.cramCooldown -= dt;
  if (!ship.alive || !ship.cramActive || ship.cramCooldown > 0) return false;

  if (!ship.isOverpowered && ship.cramAmmo < CRAM_COST_PER_INTERCEPT) {
    ship.cramActive = false;
    return false;
  }

  let threatIdx = -1;
  let bestDist = 1050;
  for (let i = 0; i < state.missiles.length; i++) {
    const m = state.missiles[i];
    if (m.team === ship.team || m.lostLock) continue;
    const d = Math.hypot(m.x - ship.x, m.y - (ship.y - 24));
    if (d < bestDist) {
      bestDist = d;
      threatIdx = i;
    }
  }
  if (threatIdx < 0) return false;

  const targetMsl = state.missiles[threatIdx];
  const muzzleX = ship.x - ship.facing * (ship.hullW * 0.14);
  const muzzleY = ship.y - ship.hullH * 0.84;

  // Strictly consume 4 C-RAM ammo per intercepted missile!
  if (!ship.isOverpowered) {
    ship.cramAmmo = Math.max(0, ship.cramAmmo - CRAM_COST_PER_INTERCEPT);
  } else {
    ship.cramAmmo = 99;
  }
  ship.cramCooldown = 0.25;

  // Render dramatic 4-round tracer burst to the intercepted missile
  for (let k = 0; k < CRAM_COST_PER_INTERCEPT; k++) {
    const frac = (k + 1) / CRAM_COST_PER_INTERCEPT;
    state.particles.push({
      x: muzzleX + (targetMsl.x - muzzleX) * frac,
      y: muzzleY + (targetMsl.y - muzzleY) * frac,
      vx: (Math.random() - 0.5) * 40,
      vy: (Math.random() - 0.5) * 40,
      size: 5,
      color: k % 2 === 0 ? '#fef08a' : '#fb923c',
      life: 0.18,
      maxLife: 0.18
    });
  }

  spawnExplosion(targetMsl.x, targetMsl.y, false);
  state.missiles.splice(threatIdx, 1);

  if (state.gameState === 'PLAYING' && (ship.isPlayer || Math.hypot(ship.x - state.cam.x, ship.y - state.cam.y) < 1800)) {
    audio.playCannon();
  }
  if (ship.isPlayer) {
    pushEventToast(
      `EMERGENCY C-RAM INTERCEPT! (-${CRAM_COST_PER_INTERCEPT} AMMO • ${ship.cramAmmo} LEFT)`,
      'text-amber-300 border-amber-400'
    );
    if (!ship.isOverpowered && ship.cramAmmo < CRAM_COST_PER_INTERCEPT) {
      ship.cramActive = false;
      pushEventToast('EMERGENCY C-RAM AMMO DEPLETED — AUTO DISARMED!', 'text-rose-300 border-rose-400');
    }
  } else if (ship.cramAmmo < CRAM_COST_PER_INTERCEPT) {
    ship.cramActive = false;
  }
  return true;
}

export function updateShipAI(s, dt) {
  if (s.isDrone) {
    // Predictable patrol track for Naval Academy target ships
    if (s.x > WORLD_W - 1800) s.facing = -1;
    else if (s.x < 1800) s.facing = 1;
    s.throttle = 0.28;
    return;
  }

  const ai = s.ai;
  ai.thinkTimer -= dt;
  if (s.samCooldown > 0) s.samCooldown -= dt;

  // Defensive countermeasures & emergency C-RAM for AI ships
  const inboundMsl = state.missiles.find((m) => m.team !== s.team && m.target === s && !m.lostLock && Math.hypot(m.x - s.x, m.y - s.y) < 1300);
  const inboundTorp = state.torpedoes.find((t) => t.team !== s.team && t.alive && Math.abs(t.x - s.x) < 1100);
  if (inboundMsl || inboundTorp) {
    ai.cmReaction -= dt;
    if (ai.cmReaction <= 0 && s.cmAmmo > 0) {
      ai.cmReaction = 1.1 + Math.random() * 0.9;
      deployShipCountermeasures(s);
    }
  }
  s.cramActive = Boolean(inboundMsl && Math.hypot(inboundMsl.x - s.x, inboundMsl.y - s.y) < 750 && s.cramAmmo >= CRAM_COST_PER_INTERCEPT);

  // Carrier Bomber mode: enemy warships track and defend against player bomber!
  if (state.selectedMode === 'sea_bomber' && s.team === 'red') {
    const bomber = state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned ? state.playerPlane : null;
    // Steady patrol
    if (s.x < 3400) s.facing = 1;
    else if (s.x > WORLD_W - 800) s.facing = -1;
    s.throttle = 0.35;

    if (bomber) {
      const dx = bomber.x - s.x;
      const dy = bomber.y - (s.y - 26);
      const dist = Math.hypot(dx, dy);
      const det = evaluateShipRadarDetection(s, bomber);
      if (det.detected) s.radarTarget = bomber;

      // Aim AA turret directly toward bomber with slight lead
      const leadT = Math.min(0.85, dist / 950);
      const leadX = bomber.x + bomber.vx * leadT;
      const leadY = bomber.y + bomber.vy * leadT;
      s.aimAngle = Math.atan2(leadY - (s.y - 28), leadX - s.x);

      const diff = getStrikeDifficultyConfig();
      // AA CIWS bursts scaled by mission difficulty
      if (dist < 1150 && bomber.y < SEA_SURFACE_Y - 30) {
        if (Math.random() < 0.22 * diff.aaRateMult) {
          fireShipGatling(s, s.aimAngle + (Math.random() - 0.5) * (0.16 / Math.max(0.6, diff.aaRateMult)));
        }
      }
      // AA Flak explosive bursts scaled by mission difficulty
      if (dist < 2100 && dist > 550 && s.shellCooldown <= 0 && Math.random() < 0.022 * diff.aaRateMult) {
        fireShipCannon(s);
      }
      // Surface-to-Air Missile (SAM) when bomber is radar-locked (stealth planes cannot be radar-locked!)
      if (!bomber.stealthActive && s.radarTarget === bomber && dist > 1100 && dist < 3900 && s.samCooldown <= 0 && Math.random() < 0.015 * diff.aaRateMult) {
        fireNavalSAM(s, bomber);
      }
    }
    return;
  }

  // In Sea Token War, enemy ships also fire radar SAMs at non-stealth player aircraft (never at Stealth Sea Hawk!)
  if (state.selectedMode === 'sea_token_war' && s.team === 'red' && !s.isSubmarine) {
    const airFoe = state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned && !state.playerPlane.stealthActive
      ? state.playerPlane
      : null;
    if (airFoe && s.samCooldown <= 0) {
      const distAir = Math.hypot(airFoe.x - s.x, airFoe.y - s.y);
      const detAir = evaluateShipRadarDetection(s, airFoe);
      if (detAir.detected && distAir > 900 && distAir < 3600 && Math.random() < 0.014) {
        fireNavalSAM(s, airFoe);
      }
    }
  }

  // Ship PvP AI: find nearest hostile warship
  if (ai.thinkTimer <= 0 || !ai.target || !ai.target.alive) {
    ai.thinkTimer = 0.45 + Math.random() * 0.4;
    let best = null;
    let bestDist = Infinity;
    for (const other of state.ships) {
      if (other === s || other.team === s.team || !other.alive) continue;
      const d = Math.abs(other.x - s.x);
      if (d < bestDist) {
        bestDist = d;
        best = other;
      }
    }
    ai.target = best;
    if (ai.target) {
      const det = evaluateShipRadarDetection(s, ai.target);
      if (det.detected) s.radarTarget = ai.target;
    }
  }

  if (ai.target && ai.target.alive) {
    const t = ai.target;
    const dx = t.x - s.x;
    const dist = Math.abs(dx);
    const dirToTarget = dx >= 0 ? 1 : -1;
    s.facing = dirToTarget;

    if (dist > ai.desiredDist + 320) {
      s.throttle = 0.82;
    } else if (dist < ai.desiredDist - 420) {
      s.throttle = -0.35;
    } else {
      s.throttle = 0.15;
    }

    // Submarine AI: dive underwater for stealth, surface periodically for TV missiles, fire torpedoes!
    if (s.isSubmarine) {
      const threatClose = Boolean(inboundMsl || (dist < 1800 && s.hp < s.hpMax * 0.75));
      const targetDepth = threatClose ? 220 : (s.tvMissileAmmo > 0 && dist > 2200 ? 0 : 150);
      s.depth = clamp(s.depth + clamp((targetDepth - s.depth) * 1.4, -70, 70) * dt, 0, s.maxDepth);
      if (s.torpAmmo > 0 && dist > 380 && dist < 3600 && s.torpCooldown <= 0 && Math.random() < 0.024) {
        fireShipTorpedo(s);
      }
      return;
    }

    // Solve ballistic elevation for Next-Gen Heavy HE Cannon
    const idealElev = solveBallisticElevation(dist, s.def.shellSpeed, SHELL_GRAVITY);
    const scatter = (Math.random() - 0.5) * 0.04;
    s.turretElev = clamp(idealElev + scatter, 0.1, 0.85);
    s.aimAngle = s.facing === 1 ? -s.turretElev : wrapAngle(Math.PI + s.turretElev);

    // Main Explosive Cannon
    if (dist < 4200 && dist > 260 && s.shellCooldown <= 0 && Math.random() < 0.06) {
      fireShipCannon(s);
    }

    // Close-range Gatling broadside
    if (dist < 1100 && s.gatlingCooldown <= 0 && Math.random() < 0.25) {
      const directAng = Math.atan2((t.y - 18) - (s.y - 26), dx);
      fireShipGatling(s, directAng);
    }

    // Anti-Ship Missile launch at BVR/medium range
    if (s.asmAmmo > 0 && s.radarTarget === t && dist > 1100 && dist < 7600 && s.asmCooldown <= 0 && Math.random() < 0.018) {
      fireShipMissile(s);
    }

    // Underwater Torpedo launch at medium/close range
    if (s.torpAmmo > 0 && dist > 480 && dist < 3400 && s.torpCooldown <= 0 && Math.random() < 0.016) {
      fireShipTorpedo(s);
    }
  } else {
    s.throttle = 0.35;
    if (s.x < 900) s.facing = 1;
    else if (s.x > WORLD_W - 900) s.facing = -1;
  }
}

export function pruneDestroyedShips() {
  for (let i = state.ships.length - 1; i >= 0; i--) {
    if (!state.ships[i].alive) {
      state.ships.splice(i, 1);
    }
  }
}

export function updateShips(dt) {
  for (const s of state.ships) {
    if (!s.alive) continue;

    if (s.spawnGrace > 0) s.spawnGrace = Math.max(0, s.spawnGrace - dt);
    if (s.shellCooldown > 0) s.shellCooldown -= dt;
    if (s.gatlingCooldown > 0) s.gatlingCooldown -= dt;
    if (s.asmCooldown > 0) s.asmCooldown -= dt;
    if (s.suborbitalCooldown > 0) s.suborbitalCooldown -= dt;
    if (s.torpCooldown > 0) s.torpCooldown -= dt;
    if (s.cmCooldown > 0) s.cmCooldown -= dt;

    const remoteActive =
      (state.activeDrone && state.activeDrone.alive && state.activeDrone.owner === s && state.activeDrone.manualControl) ||
      (state.activeGuidedMissile && state.activeGuidedMissile.shooter === s && state.activeGuidedMissile.life > 0);
    if (s.isPlayer && state.gameState === 'PLAYING' && !remoteActive) {
      if (s.isOverpowered) {
        s.shellAmmo = 9999;
        s.gatlingAmmo = 9999;
        s.cramAmmo = 99;
        s.asmAmmo = 99;
        s.suborbitalAmmo = 99;
        s.torpAmmo = 99;
        s.cmAmmo = 99;
        s.hp = Math.min(s.hpMax, s.hp + 70 * dt);
        s.comp.radar = 1;
        s.comp.weapons = 1;
        s.comp.engine = 1;
        s.comp.hull = 1;
      }

      const moveLeft = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
      const moveRight = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
      const elevUp = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
      const elevDown = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;

      const maxThrottle = s.isOverpowered ? 1.45 : (0.45 + 0.55 * s.comp.engine);
      if (moveRight) {
        s.facing = 1;
        s.throttle = clamp(s.throttle + 1.4 * dt, -0.5, maxThrottle);
      } else if (moveLeft) {
        s.facing = -1;
        s.throttle = clamp(s.throttle + 1.4 * dt, -0.5, maxThrottle);
      } else {
        // Gentle water drag slowing ship toward cruise/stop
        s.throttle *= Math.max(0, 1 - 1.6 * dt);
      }

      if (s.isSubmarine) {
        // Submarine Dive [↓/S] & Surface [↑/W] Controls
        if (elevDown) s.depth = clamp(s.depth + 115 * dt, 0, s.maxDepth);
        if (elevUp) s.depth = clamp(s.depth - 115 * dt, 0, s.maxDepth);
        if (state.keys['Space'] || state.touchState.gun) {
          fireShipTorpedo(s);
        }
      } else {
        if (state.steerMode === 'MOUSE') {
          const worldMX = state.cam.x - state.screenW / 2 + state.mouseState.clientX;
          const worldMY = state.cam.y - state.screenH / 2 + state.mouseState.clientY;
          const dx = worldMX - s.x;
          const dy = worldMY - (s.y - s.hullH * 0.62);
          if (Math.abs(dx) > 12) s.facing = dx >= 0 ? 1 : -1;
          const rawAng = Math.atan2(Math.min(-10, dy), dx);
          s.aimAngle = rawAng;
          s.turretElev = s.facing === 1 ? clamp(-rawAng, 0.06, 1.32) : clamp(wrapAngle(rawAng - Math.PI), 0.06, 1.32);
        } else {
          if (elevUp) s.turretElev = clamp(s.turretElev + 0.95 * dt, 0.08, 1.28);
          if (elevDown) s.turretElev = clamp(s.turretElev - 0.95 * dt, 0.08, 1.28);
          s.aimAngle = s.facing === 1 ? -s.turretElev : wrapAngle(Math.PI + s.turretElev);
        }

        if (state.keys['Space'] || state.touchState.gun || (state.steerMode === 'MOUSE' && state.mouseState.down)) {
          fireShipCannon(s);
        }

        if (state.keys['KeyG'] || state.touchState.gatling) {
          // Manual Gatling CIWS: prioritize aiming at nearest inbound missile, else locked target / aimAngle
          let gatAng = s.aimAngle;
          const nearMsl = state.missiles.find((m) => m.team !== s.team && Math.hypot(m.x - s.x, m.y - s.y) < 1400);
          if (nearMsl) {
            gatAng = Math.atan2(nearMsl.y - (s.y - 26), nearMsl.x - s.x);
          } else if (s.radarTarget && s.radarTarget.alive && Math.hypot(s.radarTarget.x - s.x, s.radarTarget.y - s.y) < 1600) {
            gatAng = Math.atan2((s.radarTarget.y - 14) - (s.y - 26), s.radarTarget.x - s.x);
          }
          fireShipGatling(s, gatAng);
        }
      }
    } else if (!s.isPlayer) {
      updateShipAI(s, dt);
    } else {
      s.throttle *= Math.max(0, 1 - 1.6 * dt);
    }

    // Captain-activated Emergency C-RAM missile defense (4 ammo per intercept)
    runEmergencyCRAM(s, dt);

    // Naval Hull Propulsion & Submarine Depth Physics
    const targetVx = s.facing * s.throttle * s.def.maxSpeed * (s.isOverpowered ? 1.35 : (0.45 + 0.55 * s.comp.engine));
    s.vx += (targetVx - s.vx) * Math.min(1, 2.2 * dt);
    s.x = clamp(s.x + s.vx * dt, 240, WORLD_W - 240);
    if (s.isSubmarine) {
      s.depth = clamp(s.depth || 0, 0, s.maxDepth);
      s.isSubmerged = s.depth > 25;
      s.visibilityRatio = s.isSubmerged ? SUBMERGED_VISIBILITY_RATIO : 1.0;
      s.y = SEA_SURFACE_Y + s.depth;
    } else {
      s.isSubmerged = false;
      s.visibilityRatio = 1.0;
      s.y = SEA_SURFACE_Y;
    }

    // Wake foam & damage smoke particles
    s.wakeTimer -= dt;
    if (s.wakeTimer <= 0 && Math.abs(s.vx) > 22) {
      s.wakeTimer = 0.09;
      state.particles.push({
        x: s.x - Math.sign(s.vx) * (s.hullW * 0.45),
        y: SEA_SURFACE_Y + 2,
        vx: -s.vx * 0.25 + (Math.random() - 0.5) * 16,
        vy: -4 - Math.random() * 8,
        size: 4 + Math.random() * 3,
        color: '#e0f2fe',
        life: 0.45,
        maxLife: 0.45
      });
    }

    s.smokeTimer -= dt;
    if (s.smokeTimer <= 0 && (s.hp < s.hpMax * 0.55 || s.comp.engine < 0.65)) {
      s.smokeTimer = 0.06;
      state.particles.push({
        x: s.x + (Math.random() - 0.5) * 32,
        y: s.y - 28,
        vx: (Math.random() - 0.5) * 18,
        vy: -26 - Math.random() * 24,
        size: 6 + Math.random() * 5,
        color: s.hp < s.hpMax * 0.28 ? '#ef4444' : '#334155',
        life: 0.75,
        maxLife: 0.75
      });
    }

    // Radar lock maintenance & ACM auto-lock
    const rMode = getShipRadarMode(s);
    if (rMode === 'OFF') {
      s.radarTarget = null;
    } else if (rMode === 'ACM' && !s.radarTarget) {
      for (const other of state.ships) {
        if (other === s || other.team === s.team || !other.alive) continue;
        const det = evaluateShipRadarDetection(s, other);
        if (det.detected) {
          s.radarTarget = other;
          if (s.isPlayer) audio.beep(1240, 0.07, 0.045, 'square');
          break;
        }
      }
    } else if (s.radarTarget) {
      const det = evaluateShipRadarDetection(s, s.radarTarget);
      if (!det.detected) {
        s.radarTarget = null;
        if (s.isPlayer) audio.beep(310, 0.08, 0.035, 'sawtooth');
      }
    }

    if (s.isPlayer) {
      updateShipRWR(s);
    }
  }

  pruneDestroyedShips();
}

export function updateSeaProjectiles(dt) {
  // 1. Next-Gen Heavy Explosive Shells
  for (let i = state.shells.length - 1; i >= 0; i--) {
    const sh = state.shells[i];
    sh.life -= dt;
    sh.vy += SHELL_GRAVITY * dt;
    sh.x += sh.vx * dt;
    sh.y += sh.vy * dt;

    let detonate = false;
    let directShip = null;

    // Check direct/proximity AA flak hit on aircraft (Bomber Mode!)
    for (const p of state.planes) {
      if (!p.alive || p.team === sh.team) continue;
      if (Math.hypot(p.x - sh.x, p.y - sh.y) < (sh.isHyper ? 52 : 28)) {
        applyDamage(p, sh.dmg * 0.34, sh.owner, sh.x, sh.y, 'AA FLAK');
        detonate = true;
        break;
      }
    }

    // Check direct hit on enemy warship hull
    if (!detonate) {
      for (const s of state.ships) {
        if (!s.alive || s.team === sh.team) continue;
        if (Math.abs(s.x - sh.x) < s.hullW * 0.52 && sh.y >= s.y - s.hullH && sh.y <= s.y + 12) {
          directShip = s;
          detonate = true;
          break;
        }
      }
    }

    // Water splash detonation (Independence X Naval Artillery triggers massive explosive shockwave!)
    const hitWater = sh.y >= SEA_SURFACE_Y;
    if (detonate || hitWater || sh.life <= 0 || sh.x < 0 || sh.x > WORLD_W) {
      const impY = hitWater ? SEA_SURFACE_Y : sh.y;
      if (directShip || hitWater) {
        if (sh.isArtillery) {
          spawnArtilleryExplosion(sh.x, impY - 4, sh.splash || 185);
          spawnWaterPlume(sh.x, SEA_SURFACE_Y, true);
        } else {
          spawnExplosion(sh.x, impY - 6, Boolean(directShip || sh.isHyper));
          if (hitWater) spawnWaterPlume(sh.x, SEA_SURFACE_Y, Boolean(sh.isHyper || sh.dmg >= 50));
        }

        const label = sh.isHyper ? 'HYPER RAIL-HE' : (sh.isArtillery ? 'NAVAL ARTILLERY HE' : 'HE SHELL');
        const splashMult = sh.isArtillery ? 0.9 : 0.72;
        for (const s of state.ships) {
          if (!s.alive || s.team === sh.team) continue;
          const dist = Math.hypot(s.x - sh.x, (s.y - 14) - impY);
          if (s === directShip) {
            applyShipDamage(s, sh.dmg, sh.owner, sh.x, impY, label);
          } else if (dist < sh.splash) {
            const falloff = 1 - dist / sh.splash;
            applyShipDamage(s, sh.dmg * splashMult * falloff, sh.owner, sh.x, impY, label);
          }
        }
      }
      state.shells.splice(i, 1);
    }
  }

  // 2. Carrier Bomber High-Explosive Naval Bombs
  for (let i = state.bombs.length - 1; i >= 0; i--) {
    const bm = state.bombs[i];
    bm.life -= dt;
    bm.vy += BOMB_GRAVITY * dt;
    bm.x += bm.vx * dt;
    bm.y += bm.vy * dt;

    let hitShip = null;
    for (const s of state.ships) {
      if (!s.alive || s.team === bm.team) continue;
      if (Math.abs(s.x - bm.x) < s.hullW * 0.56 && bm.y >= s.y - s.hullH && bm.y <= s.y + 14) {
        hitShip = s;
        break;
      }
    }

    const hitWater = bm.y >= SEA_SURFACE_Y;
    if (hitShip || hitWater || bm.life <= 0 || bm.x < 0 || bm.x > WORLD_W) {
      const impY = hitWater ? SEA_SURFACE_Y : bm.y;
      spawnExplosion(bm.x, impY - 10, true);
      spawnWaterPlume(bm.x, SEA_SURFACE_Y, true);

      for (const s of state.ships) {
        if (!s.alive || s.team === bm.team) continue;
        const dist = Math.hypot(s.x - bm.x, (s.y - 14) - impY);
        if (s === hitShip) {
          applyShipDamage(s, bm.dmg, bm.owner, bm.x, impY, 'NAVAL BOMB');
        } else if (dist < bm.splash) {
          const falloff = 1 - dist / bm.splash;
          applyShipDamage(s, bm.dmg * 0.8 * falloff, bm.owner, bm.x, impY, 'NAVAL BOMB');
        }
      }
      state.bombs.splice(i, 1);
    }
  }

  // 3. Underwater Acoustic-Homing Torpedoes
  for (let i = state.torpedoes.length - 1; i >= 0; i--) {
    const t = state.torpedoes[i];
    t.life -= dt;
    if (!t.alive || t.life <= 0 || t.x < 20 || t.x > WORLD_W - 20) {
      state.torpedoes.splice(i, 1);
      continue;
    }

    // Air-dropped Carrier Bomber Torpedo: falls through air, splashes into water, then switches to acoustic homing!
    if (t.inAir) {
      t.vy += BOMB_GRAVITY * dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      if (t.y >= SEA_SURFACE_Y) {
        t.inAir = false;
        t.y = SEA_SURFACE_Y + 18;
        t.vy = 0;
        const dir = t.target && t.target.alive ? (t.target.x >= t.x ? 1 : -1) : (t.vx >= 0 ? 1 : -1);
        t.vx = dir * t.speed;
        spawnWaterPlume(t.x, SEA_SURFACE_Y, false);
      }
      continue;
    }

    // Check Nixie acoustic decoy seduction (non-hyper torpedoes)
    if (!t.isHyper && !t.decoyed) {
      for (const cm of state.countermeasures) {
        if (cm.type !== 'nixie' || cm.life <= 0 || cm.team === t.team) continue;
        if (Math.hypot(cm.x - t.x, cm.y - t.y) < 380) {
          if (Math.random() < 2.4 * dt) {
            t.decoyed = true;
            t.target = cm;
            if (cm.owner && cm.owner.isPlayer) {
              pushEventToast('TORPEDO DECOYED BY NIXIE!', 'text-sky-300 border-sky-400');
            }
            break;
          }
        }
      }
    }

    // Acoustic homing toward target ship or nearest enemy ship inside 1400px
    if (!t.decoyed) {
      if (!t.target || !t.target.alive) {
        t.target = state.ships.find((s) => s.alive && s.team !== t.team && Math.abs(s.x - t.x) < (t.isHyper ? 4500 : 1500)) || null;
      }
      if (t.target && t.target.alive) {
        const dir = t.target.x >= t.x ? 1 : -1;
        const desiredVx = dir * t.speed;
        const turnGain = t.isHyper ? 4.5 : (t.isSubTorp ? 3.2 : 1.8);
        t.vx += (desiredVx - t.vx) * Math.min(1, turnGain * dt);
        const desiredY = t.target.isSubmarine ? Math.max(SEA_SURFACE_Y + 14, t.target.y) : (SEA_SURFACE_Y + 14);
        t.vy += ((desiredY - t.y) * 1.8 - t.vy) * Math.min(1, 3.4 * dt);
      }
    } else if (t.target && t.target.alive) {
      const dir = t.target.x >= t.x ? 1 : -1;
      t.vx += (dir * t.speed * 0.65 - t.vx) * Math.min(1, 2.0 * dt);
      t.vy = 24;
    }

    t.x += t.vx * dt;
    t.y = clamp(t.y + t.vy * dt, SEA_SURFACE_Y + 8, SEA_FLOOR_Y - 12);

    // Pixel underwater bubble trail
    t.bubbleAcc += dt;
    if (t.bubbleAcc >= 0.045) {
      t.bubbleAcc = 0;
      state.particles.push({
        x: t.x - Math.sign(t.vx || 1) * 10,
        y: t.y,
        vx: (Math.random() - 0.5) * 14,
        vy: -22 - Math.random() * 14,
        size: t.isHyper ? 4 : 3,
        color: t.isHyper ? '#38bdf8' : '#bae6fd',
        life: 0.45,
        maxLife: 0.45
      });
    }

    // Keel / Submarine Hull Impact Detonation!
    let hit = false;
    const hitPad = t.isHyper ? 26 : 12;
    for (const s of state.ships) {
      if (!s.alive || s.team === t.team) continue;
      const depthMatch = s.isSubmarine ? Math.abs(s.y - t.y) < 52 : (t.y <= SEA_SURFACE_Y + 42);
      if (Math.abs(s.x - t.x) < s.hullW * 0.52 + hitPad && depthMatch) {
        spawnExplosion(t.x, s.y - 8, true);
        if (!s.isSubmerged) spawnWaterPlume(t.x, SEA_SURFACE_Y, true);
        applyShipDamage(s, t.dmg, t.shooter, t.x, s.y, t.isHyper ? 'HYPER MK-48X TORP' : 'MK-48 TORPEDO');
        hit = true;
        break;
      }
    }
    if (hit) {
      t.alive = false;
      state.torpedoes.splice(i, 1);
    }
  }

  pruneDestroyedShips();
}
