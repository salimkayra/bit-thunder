// Flight aerodynamics, subsystem physics, runway/carrier repair, parachuting pilots, projectiles & missiles.
import { WORLD_W, BASES, SUN_POS, getSurfaceY, isWaterAt, hasLineOfSight, wrapAngle, clamp } from './constants.js';
import { SEA_SURFACE_Y, CARRIER_BLUE } from './seaConstants.js';
import { GROUND_WORLD_W, getGroundTerrainY } from './groundConstants.js';
import { audio } from './audio.js';
import { state, pushEventToast } from './state.js';
import { createPlane, getRadarMode } from './entities.js';
import { SUBORBITAL_MIN_DIVE_ANGLE, SUBORBITAL_MAX_DIVE_ANGLE } from './seaEntities.js';
import { evaluateRadarDetection, updateIRSeeker, updatePlayerRWR } from './avionics.js';
import { fireCannon } from './weapons.js';
import { spawnExplosion, applyDamage, destroyPlane } from './combat.js';
import { applyShipDamage, spawnWaterPlume } from './seaCombat.js';
import { applyTankDamage, applyGroundTargetDamage } from './groundCombat.js';
import { spawnArtilleryExplosion } from './groundPhysics.js';
import { applyHeliDamage } from './helicopters.js';
import { updatePlaneAI } from './ai.js';

function getActiveSurfaceY(x) {
  if (state.theater === 'SEA') return SEA_SURFACE_Y;
  if (state.theater === 'GROUND' || state.theater === 'HELI') return getGroundTerrainY(x);
  if (state.theater === 'COMBINED') {
    if (state.selectedMode === 'combined_no_sea') return getGroundTerrainY(x);
    return x >= 11800 ? SEA_SURFACE_Y : getGroundTerrainY(x);
  }
  return getSurfaceY(x);
}

function isActiveWaterAt(x) {
  if (state.theater === 'SEA') return true;
  if (state.theater === 'GROUND' || state.theater === 'HELI') return false;
  if (state.theater === 'COMBINED') {
    if (state.selectedMode === 'combined_no_sea') return false;
    return x >= 11800;
  }
  return isWaterAt(x);
}

export function updatePlanes(dt) {
  for (const p of state.planes) {
    if (!p.alive) continue;

    if (p.spawnGrace > 0) p.spawnGrace = Math.max(0, p.spawnGrace - dt);
    if (p.gunCooldown > 0) p.gunCooldown -= dt;
    if (p.bombCooldown > 0) p.bombCooldown -= dt;
    if (p.mslCooldown > 0) p.mslCooldown -= dt;
    if (p.cmCooldown > 0) p.cmCooldown -= dt;

    const prevAngle = p.angle;

    // 1. Controls (Player vs Abandoned vs AI)
    if (p.abandoned) {
      p.throttle = Math.max(0, p.throttle - 30 * dt);
      p.angle += 0.55 * p.upright * dt;
    } else if (p.isPlayer && state.gameState === 'PLAYING') {
      if (p.isOverpowered) {
        p.gunAmmo = 9999;
        p.irAmmo = 99;
        p.sarhAmmo = 99;
        p.cmAmmo = 99;
        p.hp = Math.min(p.hpMax, p.hp + 45 * dt);
        p.comp.radar = 1.0;
        p.comp.wings = 1.0;
        p.comp.engine = 1.0;
        p.comp.tail = 1.0;
      }

      const thrUp = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
      const thrDown = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;
      const pitchCCW = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
      const pitchCW = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;

      const maxThrAllowed = p.isOverpowered ? 140 : (p.comp.engine < 0.35 ? 68 : (p.comp.engine < 0.7 ? 94 : 110));
      if (thrUp) {
        p.throttle = Math.min(maxThrAllowed, p.throttle + (p.isOverpowered ? 110 : 68) * dt);
      } else if (thrDown) {
        p.throttle = Math.max(0, p.throttle - 78 * dt);
      } else if (p.throttle > 100) {
        p.throttle = Math.max(100, p.throttle - 45 * dt);
      }

      const ctrlAuth = clamp(p.speed / 155, 0.25, p.isOverpowered ? 1.38 : 1.12) * (0.45 + 0.55 * p.comp.tail) * (0.55 + 0.45 * p.comp.wings);
      const turnRate = p.def.turnRate * ctrlAuth;

      if (pitchCCW || pitchCW) {
        if (pitchCCW) p.angle -= turnRate * dt;
        if (pitchCW) p.angle += turnRate * dt;
      } else if (state.steerMode === 'MOUSE' && !p.onGround) {
        const worldMX = state.cam.x - state.screenW / 2 + state.mouseState.clientX;
        const worldMY = state.cam.y - state.screenH / 2 + state.mouseState.clientY;
        const targetAng = Math.atan2(worldMY - p.y, worldMX - p.x);
        const diff = wrapAngle(targetAng - p.angle);
        p.angle += clamp(diff * 5.0, -turnRate, turnRate) * dt;
      }

      if (state.keys['Space'] || state.touchState.gun || (state.steerMode === 'MOUSE' && state.mouseState.down)) {
        fireCannon(p);
      }
    } else {
      updatePlaneAI(p, dt);
    }

    p.angle = wrapAngle(p.angle);

    const cosA = Math.cos(p.angle);
    if (cosA > 0.1) p.upright = 1;
    else if (cosA < -0.1) p.upright = -1;

    // 2. Aerodynamics & Runway / Aircraft Carrier Deck Ground Roll
    const isCarrierBase = state.theater === 'SEA' && p.team === 'blue';
    const base = isCarrierBase
      ? { team: 'blue', x1: CARRIER_BLUE.deckX1, x2: CARRIER_BLUE.deckX2, y: CARRIER_BLUE.deckY, hangarX: CARRIER_BLUE.hangarX, dir: 1 }
      : (BASES[p.team] || null);
    const onFriendlyRunwayX = Boolean(base && p.x >= base.x1 - 24 && p.x <= base.x2 + 24);

    if (p.onGround && base) {
      p.y = base.y - 11;
      p.vy = 0;
      const engPower = (p.throttle / 100) * p.def.accel * (isCarrierBase ? 1.55 : 1.0) * (0.4 + 0.6 * p.comp.engine);
      const dirSign = Math.cos(p.angle) >= 0 ? 1 : -1;

      const levelAng = dirSign === 1 ? 0 : Math.PI;
      const relPitch = wrapAngle(p.angle - levelAng);
      const noseUp = dirSign === 1 ? (relPitch < -0.06 && relPitch > -0.75) : (relPitch > 0.06 && relPitch < 0.75);

      if (!noseUp) {
        p.angle = levelAng;
      }

      if (p.throttle > 12) {
        p.speed = Math.min(p.def.maxSpeed * 0.85, p.speed + (engPower - p.speed * 0.22) * dt);
      } else {
        // Arresting wire braking on carrier deck stops bomber faster
        p.speed = Math.max(0, p.speed - (isCarrierBase ? 260 : 145) * dt);
      }

      p.vx = Math.cos(p.angle) * p.speed;
      p.vy = Math.sin(p.angle) * p.speed;
      p.x += p.vx * dt;
      p.gLoad = 1.0;
      p.stalling = false;

      if (p.speed > (isCarrierBase ? 145 : 165) && noseUp) {
        p.onGround = false;
        p.y -= 5;
        p.vy = -65;
      } else if (!onFriendlyRunwayX) {
        p.onGround = false;
      }

      if (onFriendlyRunwayX && p.speed < (isCarrierBase ? 175 : 135) && !p.abandoned) {
        const needsService =
          p.hp < p.hpMax ||
          p.comp.radar < 1 || p.comp.wings < 1 || p.comp.engine < 1 || p.comp.tail < 1 ||
          p.gunAmmo < p.def.gunMax || p.bombAmmo < p.bombCap || p.asmAmmo < p.asmCap || p.torpAmmo < p.torpCap || p.irAmmo < p.def.irMax || p.sarhAmmo < p.sarhCap || p.cmAmmo < p.def.cmMax;

        if (needsService) {
          p.repairTimer += dt;
          if (p.repairTimer >= (isCarrierBase ? 0.45 : 0.85)) {
            p.repairTimer = 0;
            p.hp = p.hpMax;
            p.comp.radar = 1.0;
            p.comp.wings = 1.0;
            p.comp.engine = 1.0;
            p.comp.tail = 1.0;
            p.gunAmmo = p.def.gunMax;
            p.bombAmmo = p.bombCap;
            p.asmAmmo = p.asmCap;
            p.torpAmmo = p.torpCap;
            p.irAmmo = p.def.irMax;
            p.sarhAmmo = p.sarhCap;
            p.cmAmmo = p.def.cmMax;
            if (p.isPlayer) {
              audio.playRepairChime();
              pushEventToast(
                isCarrierBase ? 'CARRIER DECK REARMED & BOMBS RELOADED!' : 'AIRFRAME REPAIRED & WEAPONS RELOADED!',
                'text-emerald-300 border-emerald-400'
              );
            }
          }
        }
      }
    } else {
      const targetTopSpeed = p.throttle > 100
        ? p.def.maxSpeed + (p.def.wepSpeed - p.def.maxSpeed) * ((p.throttle - 100) / 10)
        : p.def.maxSpeed * (0.28 + 0.72 * (p.throttle / 100));

      const effectiveMax = targetTopSpeed * (0.45 + 0.55 * p.comp.engine);
      const thrust = (p.throttle / 100) * p.def.accel * (0.45 + 0.55 * p.comp.engine);

      const climbTax = Math.sin(p.angle) * (p.isOverpowered ? 75 : 145);
      const drag = (p.speed * p.speed) / Math.max(180, effectiveMax * (p.isOverpowered ? 1.85 : 1.45));
      p.speed = clamp(p.speed + (thrust + climbTax - drag * 0.55) * dt, 65, p.def.wepSpeed * (p.isOverpowered ? 1.45 : 1.18));

      const stallSpeed = 148 * (1.28 - 0.28 * p.comp.wings);
      p.stalling = (p.isPlayer && p.isOverpowered) ? false : (p.speed < stallSpeed || p.y < 105);

      const liftFactor = (p.isPlayer && p.isOverpowered)
        ? 1.0
        : clamp((p.speed - 75) / (stallSpeed * 0.95), 0, 1) * (0.45 + 0.55 * p.comp.wings);
      const uncompensatedGravity = (1 - liftFactor) * 265;

      if (p.y < 110) {
        const pushDown = (110 - p.y) * 0.03 * dt;
        p.angle = wrapAngle(p.angle + (Math.cos(p.angle) >= 0 ? pushDown : -pushDown));
      }

      if (p.x < 95 && Math.cos(p.angle) < 0) {
        const turnIn = wrapAngle(0 - p.angle);
        p.angle = wrapAngle(p.angle + clamp(turnIn * 5, -4.2, 4.2) * dt);
      } else if (p.x > WORLD_W - 95 && Math.cos(p.angle) > 0) {
        const turnIn = wrapAngle(Math.PI - p.angle);
        p.angle = wrapAngle(p.angle + clamp(turnIn * 5, -4.2, 4.2) * dt);
      }

      const desiredVx = Math.cos(p.angle) * p.speed;
      const desiredVy = Math.sin(p.angle) * p.speed + uncompensatedGravity;
      const blend = clamp(6.5 * liftFactor * dt, 0.08, 0.85);
      p.vx += (desiredVx - p.vx) * blend;
      p.vy += (desiredVy - p.vy) * blend;
      if (p.stalling) p.vy += 180 * dt;

      p.x = clamp(p.x + p.vx * dt, 20, WORLD_W - 20);
      p.y += p.vy * dt;

      const omega = wrapAngle(p.angle - prevAngle) / Math.max(dt, 0.001);
      const centripetalG = (omega * p.speed) / 95;
      p.gLoad = clamp(1.0 - centripetalG * p.upright, -3.5, 9.8);

      if (onFriendlyRunwayX && p.y >= base.y - 16 && p.vy >= -10) {
        const levelDiff = Math.min(Math.abs(wrapAngle(p.angle)), Math.abs(wrapAngle(p.angle - Math.PI)));
        if (p.vy < (isCarrierBase ? 245 : 165) && levelDiff < (isCarrierBase ? 0.72 : 0.48) && !p.abandoned) {
          p.onGround = true;
          p.y = base.y - 11;
          p.vy = 0;
          if (isCarrierBase) p.speed = Math.min(p.speed, 95); // Generous tailhook wire arrest!
          p.angle = Math.cos(p.angle) >= 0 ? 0 : Math.PI;
          if (p.isPlayer) {
            pushEventToast(
              isCarrierBase ? 'TAILHOOK ARRESTED ON CARRIER! THROTTLE DOWN TO REARM' : 'TOUCHDOWN! THROTTLE DOWN TO BRAKE & REARM',
              'text-sky-300 border-sky-400'
            );
          }
        } else {
          destroyPlane(p, null, 'HARD LANDING');
          continue;
        }
      } else {
        const surfY = getActiveSurfaceY(p.x);
        if (p.y >= surfY - 8) {
          if (isActiveWaterAt(p.x)) spawnWaterPlume(p.x, surfY, true);
          destroyPlane(p, null, isActiveWaterAt(p.x) ? 'DITCHED' : 'TERRAIN');
          continue;
        }
      }
    }

    // 3. Engine WEP Plume & Damage Smoke Particles
    p.smokeTimer -= dt;
    if (p.smokeTimer <= 0) {
      if (p.hp < p.hpMax * 0.55 || p.comp.engine < 0.65 || p.abandoned) {
        p.smokeTimer = 0.045;
        const tailX = p.x - Math.cos(p.angle) * 20;
        const tailY = p.y - Math.sin(p.angle) * 20;
        state.particles.push({
          x: tailX,
          y: tailY,
          vx: (Math.random() - 0.5) * 24,
          vy: -15 - Math.random() * 20,
          size: 5 + Math.random() * 4,
          color: p.hp < p.hpMax * 0.28 ? '#ef4444' : '#334155',
          life: 0.55,
          maxLife: 0.55
        });
      } else if (p.throttle > 100 && !p.onGround) {
        p.smokeTimer = 0.035;
        const tailX = p.x - Math.cos(p.angle) * 24;
        const tailY = p.y - Math.sin(p.angle) * 24;
        state.particles.push({
          x: tailX,
          y: tailY,
          vx: -Math.cos(p.angle) * 65 + (Math.random() - 0.5) * 16,
          vy: -Math.sin(p.angle) * 65 + (Math.random() - 0.5) * 16,
          size: 4,
          color: Math.random() < 0.5 ? '#fde047' : '#fb923c',
          life: 0.14,
          maxLife: 0.14
        });
      }
    }

    // 4. Maintain Radar Lock Validity & ACM Auto-Lock
    const rMode = getRadarMode(p);
    if (rMode === 'OFF') {
      p.radarTarget = null;
    } else if (rMode === 'ACM' && !p.radarTarget) {
      for (const enemy of state.planes) {
        if (enemy.team === p.team || !enemy.alive) continue;
        const det = evaluateRadarDetection(p, enemy);
        if (det.detected) {
          p.radarTarget = enemy;
          if (p.isPlayer) audio.beep(1240, 0.07, 0.045, 'square');
          break;
        }
      }
    } else if (p.radarTarget) {
      const det = evaluateRadarDetection(p, p.radarTarget);
      if (!det.detected) {
        p.radarTarget = null;
        if (p.isPlayer) audio.beep(310, 0.08, 0.035, 'sawtooth');
      }
    }

    // 5. Update Player IR Seeker & RWR Contacts
    if (p.isPlayer) {
      updateIRSeeker(p);
      updatePlayerRWR(p);
    }
  }

  pruneDestroyedPlanes();
}

export function pruneDestroyedPlanes() {
  for (let i = state.planes.length - 1; i >= 0; i--) {
    if (!state.planes[i].alive) {
      state.planes.splice(i, 1);
    }
  }
}

export function updatePilots(dt) {
  for (let i = state.pilots.length - 1; i >= 0; i--) {
    const pl = state.pilots[i];
    if (!pl.alive) {
      state.pilots.splice(i, 1);
      continue;
    }

    const isCarrierRecovery = Boolean(pl.isCarrierPilot || state.theater === 'SEA');
    const base = isCarrierRecovery
      ? { team: 'blue', x1: CARRIER_BLUE.deckX1, x2: CARRIER_BLUE.deckX2, y: CARRIER_BLUE.deckY, hangarX: CARRIER_BLUE.hangarX, dir: 1 }
      : (BASES[pl.team] || BASES.blue);

    if (!pl.onGround) {
      pl.chuteTimer -= dt;
      if (pl.chuteTimer <= 0 && pl.vy > -30) {
        pl.chuteOpen = true;
      }

      if (pl.chuteOpen) {
        let steer = 0;
        if (pl.isPlayer && state.gameState === 'PLAYING') {
          if (state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw) steer = -1;
          if (state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw) steer = 1;
        } else {
          steer = base.hangarX > pl.x ? 1 : -1;
        }
        pl.vx += (steer * 85 - pl.vx) * 3.0 * dt;
        pl.vy += (76 - pl.vy) * 4.0 * dt;
      } else {
        pl.vy += 380 * dt;
      }

      pl.x = clamp(pl.x + pl.vx * dt, 30, WORLD_W - 30);
      pl.y += pl.vy * dt;

      const onCarrierDeckX = isCarrierRecovery && pl.x >= CARRIER_BLUE.deckX1 && pl.x <= CARRIER_BLUE.deckX2;
      const surfY = onCarrierDeckX ? CARRIER_BLUE.deckY : getActiveSurfaceY(pl.x);
      if (pl.y >= surfY - 6) {
        pl.y = surfY - 6;
        pl.onGround = true;
        pl.chuteOpen = false;
        pl.vx = 0;
        pl.vy = 0;
        if (pl.isPlayer) {
          pushEventToast(
            isCarrierRecovery
              ? 'SPLASHED DOWN! SWIMMING TO BLUE CARRIER ([ENTER] SAR RESCUE)'
              : 'SAFELY ON GROUND! SPRINTING TO BARN ([ENTER] QUICK FERRY)',
            'text-emerald-300 border-emerald-400'
          );
        }
      }
    } else {
      const dir = base.hangarX > pl.x ? 1 : -1;
      const onWater = isActiveWaterAt(pl.x) && !(isCarrierRecovery && pl.x >= CARRIER_BLUE.deckX1 && pl.x <= CARRIER_BLUE.deckX2);
      const moveSpd = onWater ? 145 : 230;
      pl.x += dir * moveSpd * dt;
      const onDeck = isCarrierRecovery && pl.x >= CARRIER_BLUE.deckX1 && pl.x <= CARRIER_BLUE.deckX2;
      pl.y = (onDeck ? CARRIER_BLUE.deckY : getActiveSurfaceY(pl.x)) - 6;
      pl.animPhase += dt * 14;

      if (pl.isPlayer && state.keys['Enter']) {
        pl.x = base.hangarX;
      }

      if (Math.abs(pl.x - base.hangarX) < 32) {
        pl.alive = false;
        const newJet = createPlane({
          defId: pl.isPlayer ? (isCarrierRecovery ? state.selectedBomberId : state.selectedPlaneId) : pl.planeDefId,
          team: pl.team,
          isPlayer: pl.isPlayer,
          isOverpowered: Boolean(pl.isPlayer && state.selectedMode === 'overpowered'),
          callsign: pl.isPlayer
            ? (isCarrierRecovery ? 'STRIKE-1' : (state.selectedMode === 'overpowered' ? 'OMEGA-1' : 'VIPER-1'))
            : 'WINGMAN',
          x: pl.team === 'blue' ? base.x1 + 85 : base.x2 - 85,
          y: base.y - 11,
          angle: base.dir === 1 ? 0 : Math.PI,
          airborne: false
        });
        newJet.throttle = 100;
        if (pl.isPlayer) {
          state.playerPlane = newJet;
          state.playerPilot = null;
          audio.playRepairChime();
          pushEventToast(
            isCarrierRecovery ? 'RESCUED ABOARD BLUE CARRIER — FRESH BOMBER ON DECK!' : 'ENTERED HANGAR BARN — FRESH JET ROLLED OUT!',
            'text-amber-300 border-amber-400'
          );
        }
      }
    }
  }
}

export function updateProjectilesAndMissiles(dt) {
  // 1. Cannon Bullets
  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const b = state.bullets[i];
    b.life -= dt;
    b.vy += 45 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.life <= 0 || b.x < 0 || b.x > WORLD_W || b.y >= getActiveSurfaceY(b.x)) {
      if (b.y >= getActiveSurfaceY(b.x)) {
        state.particles.push({
          x: b.x,
          y: getActiveSurfaceY(b.x) - 2,
          vx: (Math.random() - 0.5) * 40,
          vy: -30 - Math.random() * 40,
          size: 3,
          color: isActiveWaterAt(b.x) ? '#bae6fd' : '#eab308',
          life: 0.2,
          maxLife: 0.2
        });
      }
      state.bullets.splice(i, 1);
      continue;
    }

    let hit = false;
    // CIWS Gatling rounds can physically shoot down incoming enemy missiles mid-air!
    if (b.isCiws) {
      for (let mi = state.missiles.length - 1; mi >= 0; mi--) {
        const m = state.missiles[mi];
        if (m.team === b.team) continue;
        if (Math.hypot(m.x - b.x, m.y - b.y) < (b.isHyper ? 42 : 30)) {
          spawnExplosion(m.x, m.y, false);
          state.missiles.splice(mi, 1);
          if (b.owner && b.owner.isPlayer) {
            pushEventToast('CIWS GATLING INTERCEPTED MISSILE!', 'text-sky-300 border-sky-400');
          }
          hit = true;
          break;
        }
      }
    }

    const hitRadius = b.isHyper ? 34 : 20;
    if (!hit) {
      for (const p of state.planes) {
        if (!p.alive || p.team === b.team) continue;
        if (Math.hypot(p.x - b.x, p.y - b.y) < hitRadius) {
          if (b.isHyper) {
            spawnExplosion(b.x, b.y, false);
          }
          applyDamage(p, b.dmg, b.owner, b.x, b.y, b.isCiws ? 'CIWS GATLING' : (b.isHyper ? 'PLASMA GATLING' : 'CANNON'));
          hit = true;
          break;
        }
      }
    }
    if (!hit && state.ships.length > 0) {
      for (const s of state.ships) {
        if (!s.alive || s.team === b.team) continue;
        if (Math.abs(s.x - b.x) < s.hullW * 0.52 && b.y >= s.y - s.hullH && b.y <= s.y + 8) {
          applyShipDamage(s, b.dmg, b.owner, b.x, b.y, b.isCiws ? 'CIWS GATLING' : 'CANNON');
          hit = true;
          break;
        }
      }
    }
    if (!hit && state.tanks.length > 0) {
      for (const t of state.tanks) {
        if (!t.alive || t.team === b.team) continue;
        if (Math.abs(t.x - b.x) < t.hullW * 0.52 && b.y >= t.y - t.hullH && b.y <= t.y + 8) {
          applyTankDamage(t, b.dmg, b.owner, b.x, b.y, 'MG');
          hit = true;
          break;
        }
      }
    }
    if (!hit && state.groundTargets.length > 0) {
      for (const gt of state.groundTargets) {
        if (!gt.alive || gt.team === b.team) continue;
        if (Math.abs(gt.x - b.x) < gt.width * 0.54 && b.y >= gt.y - gt.height && b.y <= gt.y + 8) {
          applyGroundTargetDamage(gt, b.dmg, b.owner, b.x, b.y, 'CANNON');
          hit = true;
          break;
        }
      }
    }
    if (!hit && state.helicopters.length > 0) {
      for (const h of state.helicopters) {
        if (!h.alive || h.team === b.team) continue;
        if (Math.hypot(h.x - b.x, h.y - b.y) < (b.isHyper ? 42 : 30)) {
          applyHeliDamage(h, b.dmg, b.owner, b.x, b.y, b.isHyper ? 'HYPER GUN' : 'GUNS');
          hit = true;
          break;
        }
      }
    }
    if (hit) state.bullets.splice(i, 1);
  }

  // 2. Countermeasures (Flares & Chaff)
  for (let i = state.countermeasures.length - 1; i >= 0; i--) {
    const cm = state.countermeasures[i];
    cm.life -= dt;
    if (cm.life <= 0) {
      cm.alive = false;
      state.countermeasures.splice(i, 1);
      continue;
    }
    if (cm.type === 'flare') {
      cm.vx *= 1 - 1.1 * dt;
      cm.vy += 125 * dt;
      cm.x += cm.vx * dt;
      cm.y += cm.vy * dt;
      if (cm.y >= getActiveSurfaceY(cm.x)) {
        cm.life = 0;
        cm.alive = false;
      } else if (Math.random() < 0.45) {
        state.particles.push({
          x: cm.x,
          y: cm.y,
          vx: (Math.random() - 0.5) * 14,
          vy: -12,
          size: 3,
          color: '#f8fafc',
          life: 0.28,
          maxLife: 0.28
        });
      }
    } else if (cm.type === 'nixie') {
      cm.x += cm.vx * dt;
      cm.vx *= Math.max(0, 1 - 0.8 * dt);
      if (Math.random() < 0.3) {
        state.particles.push({
          x: cm.x,
          y: cm.y,
          vx: (Math.random() - 0.5) * 16,
          vy: -18,
          size: 3,
          color: '#38bdf8',
          life: 0.32,
          maxLife: 0.32
        });
      }
    } else {
      cm.x += cm.vx * dt;
      cm.y += cm.vy * dt;
      cm.radius = Math.min(54, cm.radius + 10 * dt);
    }
  }

  // 3. Guided Missiles (AIM-9P IR, AIM-7B SARH, ASM-84, ATGM, SAM, TV-Guided & Suborbital Ballistic!)
  const activeWorldW = (state.theater === 'GROUND' && (state.selectedMode === 'ground_artillery' || state.artilleryEnabled))
    ? GROUND_WORLD_W
    : WORLD_W;

  const applyGuidedBlastSplash = (m, impactX, impactY, excludeEntity = null) => {
    const isSuborbital = m.type === 'SUBORBITAL_MSL';
    const label = isSuborbital ? 'SUBORBITAL MSL' : 'TV-GUIDED MSL';
    const rad = m.splash || (isSuborbital ? 210 : 105);
    const dmgScale = isSuborbital ? 0.85 : 0.85;
    for (const s of state.ships) {
      if (s === excludeEntity || !s.alive || s.team === m.team) continue;
      if (s.isSubmerged && !(isSuborbital && (s.depth || 0) < 75)) continue;
      if (Math.hypot(s.x - impactX, s.y - impactY) < rad) {
        applyShipDamage(s, (m.dmg || 225) * dmgScale, m.shooter, impactX, impactY, label);
      }
    }
    for (const t of state.tanks) {
      if (t === excludeEntity || !t.alive || t.team === m.team) continue;
      if (Math.hypot(t.x - impactX, t.y - impactY) < rad) {
        applyTankDamage(t, (m.dmg || 225) * dmgScale, m.shooter, impactX, impactY, label);
      }
    }
    for (const gt of state.groundTargets) {
      if (gt === excludeEntity || !gt.alive || gt.team === m.team) continue;
      if (Math.hypot(gt.x - impactX, gt.y - impactY) < rad) {
        applyGroundTargetDamage(gt, (m.dmg || 225) * dmgScale, m.shooter, impactX, impactY, label);
      }
    }
    for (const h of state.helicopters) {
      if (h === excludeEntity || !h.alive || h.team === m.team) continue;
      if (Math.hypot(h.x - impactX, h.y - impactY) < rad) {
        applyHeliDamage(h, (m.dmg || 225) * 0.75, m.shooter, impactX, impactY, label);
      }
    }
  };

  for (let i = state.missiles.length - 1; i >= 0; i--) {
    const m = state.missiles[i];
    m.life -= dt;
    const surfY = getActiveSurfaceY(m.x);
    const isSuborbitalBoost = m.type === 'SUBORBITAL_MSL' && m.suborbitalPhase === 'BOOST';
    const hitSurface = !isSuborbitalBoost && m.y >= surfY;
    if (m.life <= 0 || m.x < 0 || m.x > activeWorldW || hitSurface) {
      const impY = Math.min(m.y, surfY - 2);
      if (m.type === 'SUBORBITAL_MSL') {
        spawnArtilleryExplosion(m.x, impY, m.splash || 210);
      } else {
        spawnExplosion(m.x, impY, m.type === 'TV_MSL');
      }
      if (isActiveWaterAt(m.x) && m.y >= surfY) {
        spawnWaterPlume(m.x, surfY, m.type === 'TV_MSL' || m.type === 'SUBORBITAL_MSL');
      }
      if (m.type === 'TV_MSL' || m.type === 'SUBORBITAL_MSL') {
        applyGuidedBlastSplash(m, m.x, impY, null);
      }
      if (state.activeGuidedMissile === m) state.activeGuidedMissile = null;
      state.missiles.splice(i, 1);
      continue;
    }

    if (m.type === 'TV_MSL') {
      // Smoothly accelerate OR brake TV-guided missile toward its active speed gear (PRECISION / CRUISE / HYPER)!
      if (m.speed < m.maxSpeed) {
        m.speed = Math.min(m.maxSpeed, m.speed + m.accel * dt);
      } else if (m.speed > m.maxSpeed) {
        m.speed = Math.max(m.maxSpeed, m.speed - 950 * dt);
      }
    } else if (m.type === 'SUBORBITAL_MSL') {
      if (m.suborbitalPhase === 'BOOST') {
        m.speed = Math.min(m.boostMaxSpeed || 980, m.speed + (m.accel || 420) * dt);
      } else if (m.speed < m.maxSpeed) {
        m.speed = Math.min(m.maxSpeed, m.speed + (m.accel || 420) * dt);
      } else if (m.speed > m.maxSpeed) {
        m.speed = Math.max(m.maxSpeed, m.speed - 950 * dt);
      }
    } else if (m.life > 1.5) {
      m.speed = Math.min(m.maxSpeed, m.speed + m.accel * dt);
    } else {
      m.speed = Math.max(380, m.speed - 95 * dt);
    }

    if (m.type === 'SUBORBITAL_MSL') {
      if (m.suborbitalPhase === 'BOOST') {
        // Phase 1: ~3.0s unsteered vertical suborbital boost climb before terminal re-entry handover!
        m.boostTimer -= dt;
        const boostFrac = 1 - clamp(m.boostTimer / (m.boostDuration || 3.0), 0, 1);
        m.angle = -Math.PI / 2 + (m.launchDir || 1) * (0.16 + 0.24 * boostFrac);
        if (m.boostTimer <= 0) {
          m.boostTimer = 0;
          m.suborbitalPhase = 'TERMINAL';
          m.controlReady = true;
          if (m.target && m.target.alive) {
            const rawDesired = Math.atan2(Math.max(120, (m.target.y - 12) - m.y), m.target.x - m.x);
            m.angle = clamp(rawDesired, SUBORBITAL_MIN_DIVE_ANGLE, SUBORBITAL_MAX_DIVE_ANGLE);
          } else {
            m.angle = (m.launchDir || 1) >= 0 ? 0.92 : (Math.PI - 0.92);
          }
          m.speed = Math.min(m.speed, m.maxSpeed || 980);
          if (m.isPlayerGuided && state.gameState === 'PLAYING') {
            audio.beep(1120, 0.09, 0.05, 'square');
            pushEventToast(
              '☄️ SUBORBITAL RE-ENTRY! CONTROL ACTIVE — AIM [←/→ A/D] AT TARGETS (CONSTANT DESCENT)!',
              'text-amber-300 border-amber-400'
            );
          }
        }
      } else {
        // Phase 2: Terminal Re-entry — player steers dive aim left/right/steepness, ALWAYS constantly flying downward!
        if (m.isPlayerGuided && state.activeGuidedMissile === m && state.gameState === 'PLAYING') {
          const steerUp = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
          const steerDown = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;
          const steerLeft = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
          const steerRight = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
          if (state.steerMode === 'MOUSE') {
            const wmx = state.cam.x - state.screenW / 2 + state.mouseState.clientX;
            const wmy = state.cam.y - state.screenH / 2 + state.mouseState.clientY;
            const rawDesired = Math.atan2(Math.max(40, wmy - m.y), wmx - m.x);
            const desired = clamp(rawDesired, SUBORBITAL_MIN_DIVE_ANGLE, SUBORBITAL_MAX_DIVE_ANGLE);
            m.angle += clamp((desired - m.angle) * 4.5, -m.turnRate, m.turnRate) * dt;
          } else {
            if (steerRight) m.angle -= m.turnRate * dt;
            if (steerLeft) m.angle += m.turnRate * dt;
            if (steerDown) {
              const toVert = Math.PI / 2 - m.angle;
              m.angle += clamp(toVert * 4.0, -m.turnRate, m.turnRate) * dt;
            }
            if (steerUp) {
              const edge = m.angle <= Math.PI / 2 ? SUBORBITAL_MIN_DIVE_ANGLE : SUBORBITAL_MAX_DIVE_ANGLE;
              const toFlat = edge - m.angle;
              m.angle += clamp(toFlat * 3.2, -m.turnRate * 0.85, m.turnRate * 0.85) * dt;
            }
          }
        } else if (m.target && m.target.alive) {
          const rawDesired = Math.atan2(Math.max(100, (m.target.y - 12) - m.y), m.target.x - m.x);
          const desired = clamp(rawDesired, SUBORBITAL_MIN_DIVE_ANGLE, SUBORBITAL_MAX_DIVE_ANGLE);
          m.angle += clamp((desired - m.angle) * 4.0, -m.turnRate, m.turnRate) * dt;
        }
        // Strict constant-descent invariant: vy = sin(angle) * speed > 0 ALWAYS!
        m.angle = clamp(m.angle, SUBORBITAL_MIN_DIVE_ANGLE, SUBORBITAL_MAX_DIVE_ANGLE);
      }
    } else if (m.type === 'TV_MSL') {
      // Submarine Surface-Launched Player-Controlled TV-Guided Missile!
      if (m.isPlayerGuided && state.activeGuidedMissile === m && state.gameState === 'PLAYING') {
        const steerUp = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
        const steerDown = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;
        const steerLeft = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
        const steerRight = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
        if (state.steerMode === 'MOUSE') {
          const wmx = state.cam.x - state.screenW / 2 + state.mouseState.clientX;
          const wmy = state.cam.y - state.screenH / 2 + state.mouseState.clientY;
          const desired = Math.atan2(wmy - m.y, wmx - m.x);
          const diff = wrapAngle(desired - m.angle);
          m.angle = wrapAngle(m.angle + clamp(diff * 5.0, -m.turnRate, m.turnRate) * dt);
        } else {
          const facingRight = Math.cos(m.angle) >= 0;
          if (steerUp) m.angle = wrapAngle(m.angle + (facingRight ? -m.turnRate : m.turnRate) * dt);
          if (steerDown) m.angle = wrapAngle(m.angle + (facingRight ? m.turnRate : -m.turnRate) * dt);
          if (steerLeft && facingRight) m.angle = wrapAngle(m.angle - m.turnRate * 1.1 * dt);
          if (steerRight && !facingRight) m.angle = wrapAngle(m.angle + m.turnRate * 1.1 * dt);
        }
      } else if (m.target && m.target.alive) {
        const desired = Math.atan2((m.target.y - 14) - m.y, m.target.x - m.x);
        const diff = wrapAngle(desired - m.angle);
        m.angle = wrapAngle(m.angle + clamp(diff * 4.5, -m.turnRate, m.turnRate) * dt);
      }
    } else if (m.type === 'ASM') {
      if (m.vlsTimer > 0) {
        m.vlsTimer -= dt;
      } else if (!m.lostLock && m.target) {
        if (!m.target.alive) {
          if (m.isHyper) {
            m.target = state.ships.find((o) => o.alive && o.team !== m.team) || null;
            if (!m.target) m.lostLock = true;
          } else {
            m.lostLock = true;
          }
        } else {
          // Non-hyper ASM can be spoofed by aerial chaff clouds
          if (!m.isHyper) {
            for (const cm of state.countermeasures) {
              if (cm.type !== 'chaff' || cm.life <= 0 || cm.team === m.team) continue;
              if (Math.hypot(cm.x - m.x, cm.y - m.y) < cm.radius * 3.2) {
                if (Math.random() < 2.2 * dt) {
                  m.lostLock = true;
                  if (cm.owner && cm.owner.isPlayer) {
                    pushEventToast('ASM MISSILE SPOOFED BY CHAFF!', 'text-sky-300 border-sky-400');
                  }
                  break;
                }
              }
            }
          }
          if (!m.lostLock) {
            const dx = m.target.x - m.x;
            const distX = Math.abs(dx);
            // Sea-skimming cruise altitude (~75px above ocean) then terminal dive into hull!
            const aimY = distX > 420 ? (SEA_SURFACE_Y - 82) : (m.target.y - 16);
            const desired = Math.atan2(aimY - m.y, dx);
            const diff = wrapAngle(desired - m.angle);
            m.angle = wrapAngle(m.angle + clamp(diff * 5.8, -m.turnRate, m.turnRate) * dt);
          }
        }
      }
    } else if (m.type === 'ATGM') {
      if (m.loftTimer > 0) {
        m.loftTimer -= dt;
      } else if (!m.lostLock && m.target) {
        if (!m.isHyper && m.target.type !== 'flare' && m.target.type !== 'chaff') {
          for (const cm of state.countermeasures) {
            if ((cm.type !== 'flare' && cm.type !== 'chaff') || cm.life <= 0 || cm.team === m.team) continue;
            if (Math.hypot(cm.x - m.x, cm.y - m.y) < 380) {
              if (Math.random() < 3.4 * dt) {
                m.target = cm;
                if (cm.owner && cm.owner.isPlayer) {
                  pushEventToast('ATGM DECOYED BY FLARES / SMOKE!', 'text-sky-300 border-sky-400');
                }
                break;
              }
            }
          }
        }
        if (!m.target.alive) {
          if (m.isHyper) {
            m.target = state.tanks.find((o) => o.alive && o.team !== m.team) || null;
            if (!m.target) m.lostLock = true;
          } else {
            m.lostLock = true;
          }
        } else {
          const dx = m.target.x - m.x;
          const distX = Math.abs(dx);
          const dir = Math.sign(dx || 1);
          // True top-attack ATGM terrain-following cruise over steep rough hills, then terminal dive!
          if (distX > 260) {
            let crestY = getGroundTerrainY(m.x);
            for (const look of [70, 150, 250, 380]) {
              const ly = getGroundTerrainY(clamp(m.x + dir * look, 0, WORLD_W));
              if (ly < crestY) crestY = ly;
            }
            const cruiseY = Math.min(crestY - 120, m.target.y - 105);
            const desired = Math.atan2(cruiseY - m.y, dir * Math.min(distX, 240));
            const diff = wrapAngle(desired - m.angle);
            m.angle = wrapAngle(m.angle + clamp(diff * 6.8, -m.turnRate, m.turnRate) * dt);
          } else {
            const desired = Math.atan2((m.target.y - 14) - m.y, dx);
            const diff = wrapAngle(desired - m.angle);
            m.angle = wrapAngle(m.angle + clamp(diff * 7.5, -m.turnRate * 1.4, m.turnRate * 1.4) * dt);
          }
        }
      }
    } else if (m.type === 'SAM') {
      if (!m.lostLock && m.target) {
        // SAM can be decoyed by Bomber Flares/Chaff!
        if (m.target.type !== 'flare' && m.target.type !== 'chaff') {
          for (const cm of state.countermeasures) {
            if ((cm.type !== 'flare' && cm.type !== 'chaff') || cm.life <= 0) continue;
            if (Math.hypot(cm.x - m.x, cm.y - m.y) < 420) {
              if (Math.random() < 3.4 * dt) {
                m.target = cm;
                if (cm.owner && cm.owner.isPlayer) {
                  pushEventToast('ENEMY SAM DECOYED BY FLARES!', 'text-sky-300 border-sky-400');
                }
                break;
              }
            }
          }
        }
        if (!m.target.alive) {
          m.lostLock = true;
        } else {
          const dx = m.target.x - m.x;
          const dy = m.target.y - m.y;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const tInt = Math.min(1.1, dist / m.speed);
          const desired = Math.atan2(m.target.y + (m.target.vy || 0) * tInt - m.y, m.target.x + (m.target.vx || 0) * tInt - m.x);
          const diff = wrapAngle(desired - m.angle);
          m.angle = wrapAngle(m.angle + clamp(diff * 5.8, -m.turnRate, m.turnRate) * dt);
        }
      }
    } else if (!m.lostLock && m.target) {
      if (m.type === 'IR') {
        if (!m.isHyper && !m.target.isSun && m.target.type !== 'flare') {
          for (const cm of state.countermeasures) {
            if (cm.type !== 'flare' || cm.life <= 0) continue;
            const dFlare = Math.hypot(cm.x - m.x, cm.y - m.y);
            if (dFlare < 520) {
              const angFlare = Math.atan2(cm.y - m.y, cm.x - m.x);
              if (Math.abs(wrapAngle(angFlare - m.angle)) < 0.42) {
                const throttlePenalty = m.target.throttle > 100 ? 0.35 : 0.85;
                if (Math.random() < 3.2 * throttlePenalty * dt) {
                  m.target = cm;
                  if (cm.owner && cm.owner.isPlayer) {
                    pushEventToast('IR MISSILE DECOYED BY FLARE!', 'text-sky-300 border-sky-400');
                  }
                  break;
                }
              }
            }
          }

          const sunAng = Math.atan2(SUN_POS.y - m.y, SUN_POS.x - m.x);
          if (Math.abs(wrapAngle(sunAng - m.angle)) < 0.11 && hasLineOfSight(m.x, m.y, SUN_POS.x, SUN_POS.y)) {
            m.target = { isSun: true, x: SUN_POS.x, y: SUN_POS.y, vx: 0, vy: 0, alive: true };
          }
        }

        if (!m.target.alive) {
          if (m.isHyper) {
            m.target = state.planes.find((o) => o.alive && !o.abandoned && o.team !== m.team && Math.hypot(o.x - m.x, o.y - m.y) < 3800) || null;
            if (!m.target) m.lostLock = true;
          } else {
            m.lostLock = true;
          }
        } else {
          const losAng = Math.atan2(m.target.y - m.y, m.target.x - m.x);
          const gimbalMax = m.isHyper ? 2.1 : 0.75;
          if (Math.abs(wrapAngle(losAng - m.angle)) > gimbalMax || !hasLineOfSight(m.x, m.y, m.target.x, m.target.y)) {
            if (!m.isHyper) m.lostLock = true;
          }
        }
      } else if (m.type === 'SARH') {
        if (m.activeRadar) {
          if (!m.target.alive) {
            m.target = state.planes.find((o) => o.alive && !o.abandoned && o.team !== m.team) || null;
            if (!m.target) m.lostLock = true;
          }
        } else {
          const shooterValid =
            m.shooter &&
            m.shooter.alive &&
            !m.shooter.abandoned &&
            m.shooter.radarTarget === m.target &&
            m.target.alive &&
            hasLineOfSight(m.shooter.x, m.shooter.y, m.target.x, m.target.y);

          if (!shooterValid) {
            m.lostLock = true;
          } else {
            const smode = getRadarMode(m.shooter);
            if (smode !== 'PD') {
              for (const cm of state.countermeasures) {
                if (cm.type !== 'chaff' || cm.life <= 0) continue;
                if (Math.hypot(cm.x - m.target.x, cm.y - m.target.y) < cm.radius * 2.1) {
                  if (Math.random() < 2.2 * dt) {
                    m.target = cm;
                    m.shooter.radarTarget = null;
                    if (cm.owner && cm.owner.isPlayer) {
                      pushEventToast('SARH MISSILE SPOOFED BY CHAFF!', 'text-sky-300 border-sky-400');
                    }
                    break;
                  }
                }
              }
            }
          }
        }
      }

      if (!m.lostLock && m.target && m.target.alive) {
        const dx = m.target.x - m.x;
        const dy = m.target.y - m.y;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const tIntercept = Math.min(1.4, dist / m.speed);
        const leadX = m.target.x + (m.target.vx || 0) * tIntercept;
        const leadY = m.target.y + (m.target.vy || 0) * tIntercept;
        const desired = Math.atan2(leadY - m.y, leadX - m.x);
        const diff = wrapAngle(desired - m.angle);
        m.angle = wrapAngle(m.angle + clamp(diff * 6.5, -m.turnRate, m.turnRate) * dt);
      }
    }

    const prevY = m.y;
    m.vx = Math.cos(m.angle) * m.speed;
    m.vy = Math.sin(m.angle) * m.speed;
    m.x += m.vx * dt;
    m.y += m.vy * dt;

    if (m.type === 'SUBORBITAL_MSL' && m.suborbitalPhase === 'BOOST') {
      if (!m.breachedSurface && prevY >= SEA_SURFACE_Y && m.y < SEA_SURFACE_Y) {
        m.breachedSurface = true;
        spawnWaterPlume(m.x, SEA_SURFACE_Y, true);
      }
      if (m.y < 75) m.y = 75;
    }

    m.smokeAcc += dt;
    if (m.smokeAcc >= 0.022 && m.life > 1.2) {
      m.smokeAcc = 0;
      const isSuborb = m.type === 'SUBORBITAL_MSL';
      state.particles.push({
        x: m.x - Math.cos(m.angle) * 10,
        y: m.y - Math.sin(m.angle) * 10,
        vx: (Math.random() - 0.5) * 16,
        vy: (Math.random() - 0.5) * 16,
        size: isSuborb ? 7 : (m.type === 'SARH' ? 5 : 4),
        color: isSuborb
          ? (m.suborbitalPhase === 'BOOST' ? '#fb923c' : '#fde047')
          : (m.type === 'SARH' ? '#e2e8f0' : '#f8fafc'),
        life: isSuborb ? 0.85 : 0.65,
        maxLife: isSuborb ? 0.85 : 0.65
      });
    }

    let detonated = false;
    const suborbBoostSkip = m.type === 'SUBORBITAL_MSL' && m.suborbitalPhase === 'BOOST';
    const proxRadius = m.isHyper ? 56 : 34;
    if (!suborbBoostSkip) {
      for (const p of state.planes) {
        if (!p.alive || p.team === m.team) continue;
        const d = Math.hypot(p.x - m.x, p.y - m.y);
        if (d < proxRadius) {
          const label = m.type === 'SAM'
            ? (state.theater === 'GROUND' ? 'BASE SAM' : 'NAVAL SAM')
            : (m.isHyper
              ? (m.type === 'SARH' ? 'AIM-54X HYPER' : 'AIM-9X SWARM')
              : (m.type === 'SARH' ? 'AIM-7B SARH' : 'AIM-9P IR'));
          const dmg = m.type === 'SAM' ? 44 : (m.isHyper ? 280 : (m.type === 'SARH' ? 115 : 96));
          spawnExplosion(m.x, m.y, true);
          applyDamage(p, dmg, m.shooter, m.x, m.y, label);

          if (m.isHyper) {
            for (const splashTarget of state.planes) {
              if (splashTarget === p || !splashTarget.alive || splashTarget.team === m.team) continue;
              if (Math.hypot(splashTarget.x - m.x, splashTarget.y - m.y) < 145) {
                applyDamage(splashTarget, 140, m.shooter, splashTarget.x, splashTarget.y, label);
              }
            }
          }
          detonated = true;
          break;
        }
      }
    }
    if (!detonated && !suborbBoostSkip && state.ships.length > 0 && (m.type === 'ASM' || m.type === 'TV_MSL' || m.type === 'SUBORBITAL_MSL')) {
      for (const s of state.ships) {
        if (!s.alive || s.team === m.team || s.isSubmerged) continue;
        if (Math.abs(s.x - m.x) < s.hullW * 0.56 + (m.isHyper ? 22 : 12) && Math.abs((s.y - 16) - m.y) < (m.isHyper ? 56 : 44)) {
          const label = m.type === 'SUBORBITAL_MSL' ? 'SUBORBITAL MSL' : (m.type === 'TV_MSL' ? 'TV-GUIDED MSL' : (m.isHyper ? 'ASM-84X HYPER' : 'ASM-84 HARPOON'));
          const dmg = m.dmg || (m.isHyper ? 280 : 120);
          if (m.type === 'SUBORBITAL_MSL') spawnArtilleryExplosion(m.x, m.y, m.splash || 210);
          else spawnExplosion(m.x, m.y, true);
          spawnWaterPlume(m.x, SEA_SURFACE_Y, true);
          applyShipDamage(s, dmg, m.shooter, m.x, m.y, label);
          if (m.type === 'SUBORBITAL_MSL' || m.type === 'TV_MSL') {
            applyGuidedBlastSplash(m, m.x, m.y, s);
          } else if (m.isHyper) {
            for (const other of state.ships) {
              if (other === s || !other.alive || other.team === m.team) continue;
              if (Math.abs(other.x - m.x) < 190) {
                applyShipDamage(other, 140, m.shooter, other.x, other.y, label);
              }
            }
          }
          detonated = true;
          break;
        }
      }
    }
    if (!detonated && !suborbBoostSkip && state.tanks.length > 0 && (m.type === 'ATGM' || m.type === 'TV_MSL' || m.type === 'SUBORBITAL_MSL')) {
      for (const t of state.tanks) {
        if (!t.alive || t.team === m.team) continue;
        if (Math.abs(t.x - m.x) < t.hullW * 0.56 + (m.isHyper ? 24 : 12) && Math.abs((t.y - 16) - m.y) < (m.isHyper ? 52 : 40)) {
          const label = m.type === 'SUBORBITAL_MSL' ? 'SUBORBITAL MSL' : (m.type === 'TV_MSL' ? 'TV-GUIDED MSL' : (m.isHyper ? 'HYPER ATGM' : 'ATGM'));
          const dmg = m.dmg || (m.isHyper ? 300 : 165);
          if (m.type === 'SUBORBITAL_MSL') spawnArtilleryExplosion(m.x, m.y, m.splash || 210);
          else spawnExplosion(m.x, m.y, true);
          applyTankDamage(t, dmg, m.shooter, m.x, m.y, label);
          if (m.type === 'SUBORBITAL_MSL' || m.type === 'TV_MSL') {
            applyGuidedBlastSplash(m, m.x, m.y, t);
          } else if (m.isHyper) {
            for (const other of state.tanks) {
              if (other === t || !other.alive || other.team === m.team) continue;
              if (Math.abs(other.x - m.x) < 175) {
                applyTankDamage(other, 145, m.shooter, other.x, other.y, label);
              }
            }
          }
          detonated = true;
          break;
        }
      }
    }
    if (!detonated && !suborbBoostSkip && state.groundTargets.length > 0 && (m.type === 'ATGM' || m.type === 'TV_MSL' || m.type === 'SUBORBITAL_MSL')) {
      for (const gt of state.groundTargets) {
        if (!gt.alive || gt.team === m.team) continue;
        if (Math.abs(gt.x - m.x) < gt.width * 0.58 + 12 && Math.abs((gt.y - gt.height * 0.5) - m.y) < gt.height * 0.7 + 16) {
          const label = m.type === 'SUBORBITAL_MSL' ? 'SUBORBITAL MSL' : (m.type === 'TV_MSL' ? 'TV-GUIDED MSL' : 'ATGM');
          const dmg = m.dmg || 180;
          if (m.type === 'SUBORBITAL_MSL') spawnArtilleryExplosion(m.x, m.y, m.splash || 210);
          else spawnExplosion(m.x, m.y, true);
          applyGroundTargetDamage(gt, dmg, m.shooter, m.x, m.y, label);
          if (m.type === 'SUBORBITAL_MSL' || m.type === 'TV_MSL') {
            applyGuidedBlastSplash(m, m.x, m.y, gt);
          }
          detonated = true;
          break;
        }
      }
    }
    if (!detonated && !suborbBoostSkip && state.helicopters.length > 0) {
      for (const h of state.helicopters) {
        if (!h.alive || h.team === m.team) continue;
        if (Math.hypot(h.x - m.x, h.y - m.y) < proxRadius + 8) {
          const label = m.type === 'SUBORBITAL_MSL' ? 'SUBORBITAL MSL' : (m.type === 'SAM' ? 'SAM' : (m.type === 'ATGM' ? 'ATGM' : (m.isHyper ? 'HYPER MSL' : 'STINGER IR')));
          const dmg = m.dmg || (m.isHyper ? 260 : 105);
          if (m.type === 'SUBORBITAL_MSL') spawnArtilleryExplosion(m.x, m.y, m.splash || 210);
          else spawnExplosion(m.x, m.y, true);
          applyHeliDamage(h, dmg, m.shooter, m.x, m.y, label);
          detonated = true;
          break;
        }
      }
    }
    if (detonated) {
      if (state.activeGuidedMissile === m) state.activeGuidedMissile = null;
      state.missiles.splice(i, 1);
    }
  }

  // 4. Particles
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.life -= dt;
    if (pt.life <= 0) {
      state.particles.splice(i, 1);
      continue;
    }
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
  }

  pruneDestroyedPlanes();
}
