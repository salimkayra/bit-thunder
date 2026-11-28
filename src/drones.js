// Tactical Drones: Ship MH-60R Seahawk Naval Drone (SCOUT/ATTACK/DEFEND/PILOT), Tank 1x Kamikaze Drone, and Artillery MQ-9 Reaper (>20 km).
import { WORLD_W, PX_TO_M, wrapAngle, clamp } from './constants.js';
import { SEA_SURFACE_Y, DEEP_SEA_RADAR_MAX_M } from './seaConstants.js';
import { GROUND_WORLD_W, getGroundTerrainY } from './groundConstants.js';
import { audio } from './audio.js';
import { state, pushEventToast } from './state.js';
import { solvePredictiveBallisticAim } from './ballistics.js';
import { TANK_SHELL_GRAVITY, fireTankCannon } from './groundEntities.js';
import { SHELL_GRAVITY, fireShipCannon } from './seaEntities.js';
import { spawnExplosion, applyDamage } from './combat.js';
import { applyShipDamage } from './seaCombat.js';
import { applyTankDamage, applyGroundTargetDamage } from './groundCombat.js';

export const SHIP_DRONE_MODES = ['SCOUT', 'ATTACK', 'DEFEND', 'PILOT'];
export const NAVAL_REAPER_MODES = ['ATTACK', 'DEFEND', 'ARTILLERY CALL'];
export const NAVAL_REAPER_DEFEND_RANGE_M = 5000; // 5 km ship defense ring for Independence X MQ-9 Reaper!

function getWorldLimitX() {
  if (state.theater === 'GROUND' && (state.selectedMode === 'ground_artillery' || state.artilleryEnabled)) {
    return GROUND_WORLD_W;
  }
  return state.theater === 'COMBINED' ? 20000 : WORLD_W;
}

function getDroneFloorY(x) {
  if (state.theater === 'SEA') return SEA_SURFACE_Y;
  if (state.theater === 'GROUND') return getGroundTerrainY(x);
  return SEA_SURFACE_Y;
}

export function getOwnedDrone(owner, type = null) {
  if (!owner) return null;
  return state.drones.find((d) => d.alive && d.owner === owner && (!type || d.type === type)) || null;
}

export function fireDroneMissile(drone, explicitTarget = null) {
  if (!drone || !drone.alive || drone.missileAmmo <= 0 || drone.mslCooldown > 0) return false;
  const hostiles = [
    ...state.ships.filter((s) => s.alive && s.team !== drone.team && (!s.isSubmerged || (drone.isSeahawk && Math.abs(s.x - drone.x) * PX_TO_M <= DEEP_SEA_RADAR_MAX_M))),
    ...state.tanks.filter((t) => t.alive && t.team !== drone.team),
    ...state.planes.filter((p) => p.alive && !p.abandoned && p.team !== drone.team),
    ...state.helicopters.filter((h) => h.alive && h.team !== drone.team),
    ...state.groundTargets.filter((g) => g.alive && g.team !== drone.team)
  ].sort((a, b) => Math.hypot(a.x - drone.x, a.y - drone.y) - Math.hypot(b.x - drone.x, b.y - drone.y));

  const target = (explicitTarget && explicitTarget.alive) ? explicitTarget : (hostiles[0] || null);
  if (!target) return false;

  drone.missileAmmo--;
  drone.mslCooldown = 1.05;

  // Seahawk drops an acoustic ASW torpedo if targeting a submerged submarine!
  if (drone.isSeahawk && target.isSubmarine && target.isSubmerged) {
    const dir = target.x >= drone.x ? 1 : -1;
    state.torpedoes.push({
      id: state.nextEntityId++,
      team: drone.team,
      shooter: drone.owner || drone,
      target,
      inAir: true,
      isSubTorp: true,
      x: drone.x,
      y: drone.y + 10,
      vx: dir * 160,
      vy: 40,
      speed: 380,
      dmg: 185,
      isHyper: Boolean(drone.owner && drone.owner.isOverpowered),
      life: 22.0,
      alive: true,
      decoyed: false,
      bubbleAcc: 0
    });
    if (state.gameState === 'PLAYING' && drone.owner && drone.owner.isPlayer) {
      audio.playTorpedoLaunch();
      pushEventToast(`SEAHAWK ASW TORPEDO DROPPED ON SUB! (${drone.missileAmmo} ORD LEFT)`, 'text-cyan-300 border-cyan-400');
    }
    return true;
  }

  const isShip = target.entityType === 'ship';
  const isAir = target.entityType === 'plane' || target.entityType === 'helicopter';
  const ang = Math.atan2((target.y - 12) - drone.y, target.x - drone.x);

  state.missiles.push({
    id: state.nextEntityId++,
    type: isShip ? 'ASM' : (isAir ? 'IR' : 'ATGM'),
    isHyper: Boolean(drone.owner && drone.owner.isOverpowered),
    activeRadar: true,
    team: drone.team,
    shooter: drone.owner || drone,
    target,
    x: drone.x + Math.cos(ang) * 14,
    y: drone.y + 6,
    vx: Math.cos(ang) * 340,
    vy: Math.sin(ang) * 340,
    angle: ang,
    speed: 470,
    maxSpeed: 960,
    accel: 520,
    turnRate: 5.8,
    vlsTimer: 0.08,
    loftTimer: 0.12,
    life: 13.0,
    lostLock: false,
    smokeAcc: 0
  });

  if (state.gameState === 'PLAYING' && drone.owner && drone.owner.isPlayer) {
    audio.playMissileLaunch(true);
    const droneTag = drone.type === 'naval_reaper' ? 'MQ-9 REAPER' : 'MH-60R SEAHAWK';
    pushEventToast(`${droneTag} MISSILE AWAY AT ${target.callsign || 'HOSTILE'}! (${drone.missileAmmo} LEFT)`, 'text-cyan-300 border-cyan-400');
  }
  return true;
}

export function launchOrToggleNavalReaper(ship = state.playerShip) {
  if (!ship || !ship.alive || !ship.def || !ship.def.hasNavalReaper) return null;
  const existing = getOwnedDrone(ship, 'naval_reaper');
  if (existing) {
    if (existing.returningToShip) {
      if (ship.isPlayer) {
        pushEventToast('🛸 MQ-9 REAPER RETURNING TO INDEPENDENCE X TO RELOAD (0/4 MISSILES)...', 'text-amber-300 border-amber-400');
      }
      return existing;
    }
    const enteringCall = existing.mode !== 'ARTILLERY CALL';
    existing.mode = enteringCall ? 'ARTILLERY CALL' : 'DEFEND';
    existing.manualControl = enteringCall;
    state.activeDrone = enteringCall ? existing : null;
    if (ship.isPlayer) {
      audio.beep(enteringCall ? 1160 : 640, 0.07, 0.05, 'square');
      pushEventToast(
        enteringCall
          ? '🎯 MQ-9 REAPER: ARTILLERY CALL — FLY FORWARD & PRESS [SPACE] TO FIRE ARTILLERY REMOTELY! ([I] MODES • [U] BRIDGE)'
          : `🛸 MQ-9 REAPER SET TO DEFEND (5KM • ${existing.missileAmmo}/4 MISSILES) — BACK ON BRIDGE!`,
        'text-emerald-300 border-emerald-400'
      );
    }
    return existing;
  }

  const reaper = {
    id: state.nextEntityId++,
    entityType: 'drone',
    type: 'naval_reaper',
    team: ship.team,
    owner: ship,
    callsign: 'MQ-9 REAPER',
    alive: true,
    x: ship.x + ship.facing * 24,
    y: ship.y - 72,
    vx: ship.facing * 240,
    vy: -40,
    angle: ship.facing === 1 ? -0.1 : Math.PI + 0.1,
    facing: ship.facing,
    speed: 520,
    hp: 115,
    hpMax: 115,
    missileAmmo: 4,
    missileMax: 4,
    mslCooldown: 0.4,
    mode: 'ATTACK', // 'ATTACK' | 'DEFEND' | 'ARTILLERY CALL'
    returningToShip: false,
    manualControl: false,
    spotTarget: null,
    life: 600.0
  };
  state.drones.push(reaper);
  if (ship.isPlayer) {
    audio.beep(1120, 0.08, 0.05, 'triangle');
    pushEventToast('🛸 INDEPENDENCE X MQ-9 REAPER LAUNCHED (4x MSL • ATTACK)! [I] ATTACK/DEFEND(5km)/ARTILLERY CALL • [U] PILOT', 'text-emerald-300 border-emerald-400');
  }
  return reaper;
}

export function launchOrToggleShipDrone(ship = state.playerShip) {
  if (!ship || !ship.alive) return null;
  if (ship.def && ship.def.hasNavalReaper) {
    return launchOrToggleNavalReaper(ship);
  }
  const existing = getOwnedDrone(ship, 'ship_drone');
  if (existing) {
    existing.manualControl = !existing.manualControl;
    existing.mode = existing.manualControl ? 'PILOT' : 'SCOUT';
    state.activeDrone = existing.manualControl ? existing : null;
    if (ship.isPlayer) {
      audio.beep(existing.manualControl ? 1120 : 620, 0.07, 0.05, 'square');
      pushEventToast(
        existing.manualControl
          ? `PILOTING MH-60R SEAHAWK (${existing.missileAmmo} MISSILES) — [SPACE/X] FIRE • [I] ORDERS • [U] RETURN`
          : `MH-60R SEAHAWK SET TO AUTO-${existing.mode} — BACK ON BRIDGE!`,
        'text-cyan-300 border-cyan-400'
      );
    }
    return existing;
  }

  const d = {
    id: state.nextEntityId++,
    entityType: 'drone',
    type: 'ship_drone',
    isSeahawk: true,
    team: ship.team,
    owner: ship,
    callsign: 'SEAHAWK',
    alive: true,
    x: ship.x - ship.facing * 24,
    y: ship.y - 58,
    vx: ship.facing * 185,
    vy: -45,
    angle: ship.facing === 1 ? -0.15 : Math.PI + 0.15,
    facing: ship.facing,
    speed: 330,
    rotorPhase: 0,
    hp: 105,
    hpMax: 105,
    missileAmmo: ship.isOverpowered ? 16 : 6,
    missileMax: ship.isOverpowered ? 16 : 6,
    mslCooldown: 0.4,
    mode: 'SCOUT', // 'SCOUT' | 'ATTACK' | 'DEFEND' | 'PILOT'
    manualControl: false,
    life: 240.0
  };
  state.drones.push(d);
  if (ship.isPlayer) {
    audio.beep(1040, 0.08, 0.05, 'triangle');
    pushEventToast(`🚁 MH-60R SEAHAWK DRONE LAUNCHED (${d.missileAmmo}x MISSILES/TORP)! [I] SCOUT/ATTACK/DEFEND • [U] PILOT`, 'text-cyan-300 border-cyan-400');
  }
  return d;
}

export function cycleShipDroneOrder(ship = state.playerShip) {
  if (!ship || !ship.alive) return null;
  if (ship.def && ship.def.hasNavalReaper) {
    const d = getOwnedDrone(ship, 'naval_reaper') || launchOrToggleNavalReaper(ship);
    if (!d) return null;
    if (d.returningToShip) {
      if (ship.isPlayer) {
        pushEventToast('🛸 MQ-9 REAPER RETURNING TO RELOAD — REDEPLOY ONCE DOCKED!', 'text-amber-300 border-amber-400');
      }
      return 'RTB_RELOAD';
    }
    const idx = NAVAL_REAPER_MODES.indexOf(d.mode);
    d.mode = NAVAL_REAPER_MODES[(idx + 1) % NAVAL_REAPER_MODES.length];
    d.manualControl = d.mode === 'ARTILLERY CALL';
    state.activeDrone = d.manualControl ? d : null;
    if (ship.isPlayer) {
      audio.beep(920, 0.06, 0.04, 'square');
      const desc = d.mode === 'ATTACK'
        ? `ATTACK (${d.missileAmmo}/4 MISSILES)`
        : (d.mode === 'DEFEND'
          ? `DEFEND — ENGAGES SHIPS <= 5KM (${d.missileAmmo}/4 MISSILES)`
          : 'ARTILLERY CALL — FLY FORWARD & PRESS [SPACE] FOR REMOTE ARTILLERY!');
      pushEventToast(`🛸 MQ-9 REAPER ORDER: ${desc}`, 'text-emerald-300 border-emerald-400');
    }
    return d.mode;
  }
  const d = getOwnedDrone(ship, 'ship_drone') || launchOrToggleShipDrone(ship);
  if (!d) return null;
  const idx = SHIP_DRONE_MODES.indexOf(d.mode);
  d.mode = SHIP_DRONE_MODES[(idx + 1) % SHIP_DRONE_MODES.length];
  d.manualControl = d.mode === 'PILOT';
  state.activeDrone = d.manualControl ? d : null;
  if (ship.isPlayer) {
    audio.beep(880, 0.06, 0.04, 'square');
    pushEventToast(`MH-60R SEAHAWK ORDER: ${d.mode} (${d.missileAmmo} MISSILES)`, 'text-cyan-300 border-cyan-400');
  }
  return d.mode;
}

export function launchOrToggleMQ9Reaper(artillery = state.playerTank) {
  if (!artillery || !artillery.alive || !artillery.hasReaper) return null;
  const existing = getOwnedDrone(artillery, 'mq9_reaper');
  if (existing) {
    existing.manualControl = !existing.manualControl;
    state.activeDrone = existing.manualControl ? existing : null;
    if (artillery.isPlayer) {
      audio.beep(existing.manualControl ? 1160 : 640, 0.07, 0.05, 'square');
      pushEventToast(
        existing.manualControl
          ? 'MQ-9 REAPER CAMERA ACTIVE — FLY >20KM • [SPACE] CALL ARTILLERY FIRE • [U] EXIT'
          : 'MQ-9 REAPER ON STATION — BACK AT ARTILLERY BATTERY!',
        'text-emerald-300 border-emerald-400'
      );
    }
    return existing;
  }

  // Launch small MQ-9 Reaper high above battlefield to scout out beyond 20 km!
  const reaper = {
    id: state.nextEntityId++,
    entityType: 'drone',
    type: 'mq9_reaper',
    team: artillery.team,
    owner: artillery,
    callsign: 'MQ-9 REAPER',
    alive: true,
    x: clamp(artillery.x + artillery.facing * 2600, 500, GROUND_WORLD_W - 500),
    y: getGroundTerrainY(clamp(artillery.x + artillery.facing * 2600, 500, GROUND_WORLD_W - 500)) - 560,
    vx: artillery.facing * 420,
    vy: 0,
    angle: artillery.facing === 1 ? 0 : Math.PI,
    facing: artillery.facing,
    speed: 620,
    hp: 90,
    hpMax: 90,
    missileAmmo: 0,
    mslCooldown: 0,
    mode: 'RECON',
    manualControl: true,
    spotTarget: null,
    life: 600.0
  };
  state.drones.push(reaper);
  if (artillery.isPlayer) {
    state.activeDrone = reaper;
    audio.beep(1220, 0.08, 0.05, 'square');
    pushEventToast('MQ-9 REAPER LAUNCHED! FLY >20KM TO SPOT & AIM • [SPACE] CALL ARTILLERY STRIKE • [U] TOGGLE', 'text-emerald-300 border-emerald-400');
  }
  return reaper;
}

export function launchTankAttackDrone(tank = state.playerTank) {
  if (!tank || !tank.alive) return null;

  // Artillery vehicles launch their MQ-9 Reaper spotter drone on [U]!
  if (tank.hasReaper) {
    return launchOrToggleMQ9Reaper(tank);
  }

  // If tank already has a live kamikaze drone flying, toggle camera control
  const existing = getOwnedDrone(tank, 'tank_kamikaze');
  if (existing) {
    existing.manualControl = !existing.manualControl;
    state.activeDrone = existing.manualControl ? existing : null;
    if (tank.isPlayer) {
      pushEventToast(
        existing.manualControl ? 'FPV ATTACK DRONE CAM ACTIVE — CRASH INTO ENEMY TANK!' : 'ATTACK DRONE AUTO-HOMING — BACK IN TANK!',
        'text-orange-300 border-orange-400'
      );
    }
    return existing;
  }

  // Strictly 1 single-use Kamikaze Attack Drone per tank (unless OP)!
  if (!tank.isOverpowered && (tank.attackDroneAmmo || 0) <= 0) {
    if (tank.isPlayer) {
      audio.beep(210, 0.09, 0.05, 'sawtooth');
      pushEventToast('ATTACK DRONE ALREADY EXPENDED (1 PER TANK)!', 'text-rose-300 border-rose-400');
    }
    return null;
  }

  if (!tank.isOverpowered) {
    tank.attackDroneAmmo--;
  }

  const target = (tank.radarTarget && tank.radarTarget.alive)
    ? tank.radarTarget
    : state.tanks
      .filter((o) => o !== tank && o.team !== tank.team && o.alive)
      .sort((a, b) => Math.abs(a.x - tank.x) - Math.abs(b.x - tank.x))[0] || null;

  const fpv = {
    id: state.nextEntityId++,
    entityType: 'drone',
    type: 'tank_kamikaze',
    team: tank.team,
    owner: tank,
    callsign: 'FPV-STRIKER',
    alive: true,
    x: tank.x + tank.facing * 20,
    y: tank.y - 48,
    vx: tank.facing * 320,
    vy: -90,
    angle: tank.facing === 1 ? -0.26 : wrapAngle(Math.PI + 0.26),
    facing: tank.facing,
    speed: 440,
    hp: 35,
    hpMax: 35,
    dmg: tank.isOverpowered ? 360 : 195,
    splash: tank.isOverpowered ? 140 : 95,
    target,
    manualControl: Boolean(tank.isPlayer),
    life: 24.0
  };

  state.drones.push(fpv);
  if (tank.isPlayer) {
    state.activeDrone = fpv;
    audio.beep(1320, 0.08, 0.05, 'sawtooth');
    pushEventToast('⚡ SINGLE-USE KAMIKAZE ATTACK DRONE LAUNCHED! STEER INTO ENEMY TANK! ([U] AUTO-HOME)', 'text-orange-300 border-orange-400');
  }
  return fpv;
}

function detonateKamikazeDrone(d, directTarget = null) {
  if (!d.alive) return;
  d.alive = false;
  if (state.activeDrone === d) state.activeDrone = null;
  spawnExplosion(d.x, d.y, true);

  for (const t of state.tanks) {
    if (!t.alive || t.team === d.team) continue;
    const dist = Math.hypot(t.x - d.x, (t.y - 16) - d.y);
    if (t === directTarget) {
      applyTankDamage(t, d.dmg, d.owner, d.x, d.y, 'ATTACK DRONE');
    } else if (dist < d.splash) {
      applyTankDamage(t, d.dmg * 0.8 * (1 - dist / d.splash), d.owner, d.x, d.y, 'ATTACK DRONE');
    }
  }
  for (const gt of state.groundTargets) {
    if (!gt.alive || gt.team === d.team) continue;
    const dist = Math.hypot(gt.x - d.x, (gt.y - 14) - d.y);
    if (gt === directTarget || dist < d.splash) {
      applyGroundTargetDamage(gt, d.dmg, d.owner, d.x, d.y, 'ATTACK DRONE');
    }
  }
  for (const s of state.ships) {
    if (!s.alive || s.team === d.team) continue;
    const dist = Math.hypot(s.x - d.x, (s.y - 16) - d.y);
    if (dist < d.splash) {
      applyShipDamage(s, d.dmg * 0.8, d.owner, d.x, d.y, 'ATTACK DRONE');
    }
  }
}

export function updateDrones(dt) {
  const maxW = getWorldLimitX();

  for (let i = state.drones.length - 1; i >= 0; i--) {
    const d = state.drones[i];
    if (!d.alive) {
      if (state.activeDrone === d) state.activeDrone = null;
      state.drones.splice(i, 1);
      continue;
    }

    d.life -= dt;
    if (d.mslCooldown > 0) d.mslCooldown -= dt;
    if (d.life <= 0 || !d.owner || !d.owner.alive) {
      if (d.type === 'tank_kamikaze') detonateKamikazeDrone(d);
      else {
        d.alive = false;
        if (state.activeDrone === d) state.activeDrone = null;
      }
      continue;
    }

    const isPlayerPilot = Boolean(d.manualControl && d.owner.isPlayer && state.gameState === 'PLAYING');

    if (d.type === 'ship_drone') {
      d.rotorPhase = (d.rotorPhase || 0) + dt * 36;
      if (isPlayerPilot) {
        const left = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
        const right = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
        const up = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
        const down = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;
        if (left) { d.facing = -1; d.vx = -d.speed; }
        else if (right) { d.facing = 1; d.vx = d.speed; }
        else d.vx *= Math.max(0, 1 - 2.5 * dt);
        d.vy = up ? -220 : (down ? 220 : d.vy * Math.max(0, 1 - 3.5 * dt));
        if (state.keys['Space'] || state.touchState.gun) {
          fireDroneMissile(d);
        }
      } else {
        const ship = d.owner;
        if (d.mode === 'SCOUT') {
          const scoutX = clamp(ship.x + ship.facing * 2600, 400, maxW - 400);
          const scoutY = SEA_SURFACE_Y - 420;
          const ang = Math.atan2(scoutY - d.y, scoutX - d.x);
          d.vx += (Math.cos(ang) * d.speed - d.vx) * Math.min(1, 3.0 * dt);
          d.vy += (Math.sin(ang) * 180 - d.vy) * Math.min(1, 3.0 * dt);
          d.facing = d.vx >= 0 ? 1 : -1;
          // Auto-spot nearest enemy ship OR submerged submarine (dipping sonar within 2km!) for parent warship!
          const spotted = state.ships.find((s) =>
            s.alive &&
            s.team !== d.team &&
            (s.isSubmerged ? Math.abs(s.x - d.x) * PX_TO_M <= DEEP_SEA_RADAR_MAX_M : Math.abs(s.x - d.x) < 3200)
          );
          if (spotted && !ship.radarTarget) ship.radarTarget = spotted;
        } else if (d.mode === 'ATTACK') {
          const foe = state.ships
            .filter((s) => s.alive && s.team !== d.team && (!s.isSubmerged || Math.abs(s.x - d.x) * PX_TO_M <= DEEP_SEA_RADAR_MAX_M))
            .sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x))[0] ||
            state.tanks.find((t) => t.alive && t.team !== d.team) || null;
          if (foe) {
            const targetX = foe.x - Math.sign(foe.x - d.x || 1) * 520;
            const targetY = Math.min(foe.y - 340, SEA_SURFACE_Y - 320);
            const ang = Math.atan2(targetY - d.y, targetX - d.x);
            d.vx += (Math.cos(ang) * d.speed - d.vx) * Math.min(1, 3.2 * dt);
            d.vy += (Math.sin(ang) * 200 - d.vy) * Math.min(1, 3.2 * dt);
            d.facing = foe.x >= d.x ? 1 : -1;
            if (Math.abs(foe.x - d.x) < 2200 && d.missileAmmo > 0 && d.mslCooldown <= 0) {
              fireDroneMissile(d, foe);
            }
          } else {
            d.mode = 'SCOUT';
          }
        } else {
          // DEFEND mode: orbit tightly above parent warship & intercept threats!
          const orbitX = ship.x + Math.sin(state.match.timeSec * 1.6) * 340;
          const orbitY = SEA_SURFACE_Y - 260;
          d.vx += (clamp((orbitX - d.x) * 2.2, -d.speed, d.speed) - d.vx) * Math.min(1, 4.0 * dt);
          d.vy += (clamp((orbitY - d.y) * 2.2, -180, 180) - d.vy) * Math.min(1, 4.0 * dt);
          d.facing = d.vx >= 0 ? 1 : -1;
          // Shoot down inbound missiles or enemy aircraft near the warship!
          const threatMslIdx = state.missiles.findIndex((m) => m.team !== d.team && Math.hypot(m.x - d.x, m.y - d.y) < 340);
          if (threatMslIdx >= 0 && d.mslCooldown <= 0) {
            d.mslCooldown = 1.6;
            spawnExplosion(state.missiles[threatMslIdx].x, state.missiles[threatMslIdx].y, false);
            state.missiles.splice(threatMslIdx, 1);
            if (ship.isPlayer) pushEventToast('MH-60R SEAHAWK INTERCEPTED INBOUND MISSILE!', 'text-cyan-300 border-cyan-400');
          } else {
            const threatAir = state.planes.find((p) => p.alive && !p.abandoned && p.team !== d.team && Math.hypot(p.x - ship.x, p.y - ship.y) < 2200)
              || state.helicopters.find((h) => h.alive && h.team !== d.team && Math.hypot(h.x - ship.x, h.y - ship.y) < 2200);
            if (threatAir && d.missileAmmo > 0 && d.mslCooldown <= 0) {
              fireDroneMissile(d, threatAir);
            }
          }
        }
      }

      d.x = clamp(d.x + d.vx * dt, 120, maxW - 120);
      d.y = clamp(d.y + d.vy * dt, 220, getDroneFloorY(d.x) - 85);
      d.angle = Math.atan2(d.vy, Math.abs(d.vx) > 20 ? d.vx : d.facing * 60);
    } else if (d.type === 'naval_reaper') {
      const ship = d.owner;
      // After spending all 4 missiles in ATTACK or DEFEND, automatically return to Independence X to reload!
      if (!d.returningToShip && (d.mode === 'ATTACK' || d.mode === 'DEFEND') && d.missileAmmo <= 0) {
        d.returningToShip = true;
        d.manualControl = false;
        if (state.activeDrone === d) state.activeDrone = null;
        if (ship.isPlayer) {
          pushEventToast('🛸 MQ-9 REAPER OUT OF MISSILES (0/4) — RETURNING TO INDEPENDENCE X TO RELOAD!', 'text-amber-300 border-amber-400');
        }
      }

      if (d.returningToShip) {
        const dockX = ship.x;
        const dockY = ship.y - 46;
        const distHome = Math.hypot(dockX - d.x, dockY - d.y);
        const ang = Math.atan2(dockY - d.y, dockX - d.x);
        const rtbSpeed = d.speed * 1.18;
        d.vx = Math.cos(ang) * rtbSpeed;
        d.vy = Math.sin(ang) * rtbSpeed;
        d.facing = dockX >= d.x ? 1 : -1;
        d.x = clamp(d.x + d.vx * dt, 120, maxW - 120);
        d.y = clamp(d.y + d.vy * dt, 200, SEA_SURFACE_Y - 36);
        d.angle = Math.atan2(d.vy, Math.abs(d.vx) > 20 ? d.vx : d.facing * 60);

        if (distHome < 95) {
          d.alive = false;
          d.missileAmmo = d.missileMax || 4;
          if (state.activeDrone === d) state.activeDrone = null;
          ship.reaperReloadCount = (ship.reaperReloadCount || 0) + 1;
          if (ship.isPlayer) {
            audio.playRepairChime();
            pushEventToast('🛸 MQ-9 REAPER RELOADED (4/4 MISSILES) ON INDEPENDENCE X — PRESS [U] TO REDEPLOY!', 'text-emerald-300 border-emerald-400');
          }
          state.drones.splice(i, 1);
          continue;
        }
      } else if (d.mode === 'ARTILLERY CALL' || isPlayerPilot) {
        const left = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
        const right = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
        const up = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
        const down = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;
        if (left) { d.facing = -1; d.vx = -d.speed; }
        else if (right) { d.facing = 1; d.vx = d.speed; }
        else d.vx *= Math.max(0, 1 - 2.4 * dt);
        d.vy = up ? -240 : (down ? 240 : d.vy * Math.max(0, 1 - 3.5 * dt));

        d.x = clamp(d.x + d.vx * dt, 160, maxW - 160);
        d.y = clamp(d.y + d.vy * dt, 220, SEA_SURFACE_Y - 120);
        d.angle = Math.atan2(d.vy, Math.abs(d.vx) > 20 ? d.vx : d.facing * 80);

        // Spot closest hostile warship/target under the Reaper!
        const hostiles = state.ships
          .filter((s) => s.alive && s.team !== d.team && (!s.isSubmerged || Math.abs(s.x - d.x) * PX_TO_M <= DEEP_SEA_RADAR_MAX_M))
          .sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x));
        d.spotTarget = hostiles.length > 0 && Math.abs(hostiles[0].x - d.x) < 3800 ? hostiles[0] : null;

        const aimX = d.spotTarget ? d.spotTarget.x : clamp(d.x + d.facing * 120, 260, maxW - 260);
        const aimY = d.spotTarget ? (d.spotTarget.y - 12) : SEA_SURFACE_Y;
        const aimVx = d.spotTarget ? (d.spotTarget.vx || 0) : 0;
        if (d.spotTarget) ship.radarTarget = d.spotTarget;

        const dirToAim = aimX >= ship.x ? 1 : -1;
        const fcc = solvePredictiveBallisticAim({
          muzzleX: ship.x + dirToAim * (ship.hullW * 0.28),
          muzzleY: ship.y - ship.hullH * 0.62,
          shooterVx: ship.vx,
          vxCarry: 0.25,
          targetX: aimX,
          targetY: aimY,
          targetVx: aimVx,
          speed: ship.isOverpowered ? 1500 : ship.def.shellSpeed,
          gravity: SHELL_GRAVITY,
          minElev: 0.08,
          maxElev: 1.28,
          currentElevRad: ship.turretElev,
          shooterFacing: dirToAim,
          worldW: maxW
        });
        ship.facing = dirToAim;
        ship.turretElev = fcc.elevRad;
        ship.aimAngle = fcc.aimAngle;

        if (isPlayerPilot && (state.keys['Space'] || state.touchState.gun)) {
          if (fireShipCannon(ship)) {
            const distKm = ((Math.abs(aimX - ship.x) * PX_TO_M) / 1000).toFixed(1);
            pushEventToast(`🎯 MQ-9 ARTILLERY CALL! ${distKm}km EXPLOSIVE SALVO INBOUND!`, 'text-emerald-300 border-emerald-400');
          }
        }
      } else if (d.mode === 'ATTACK') {
        const foe = state.ships
          .filter((s) => s.alive && s.team !== d.team && (!s.isSubmerged || Math.abs(s.x - d.x) * PX_TO_M <= DEEP_SEA_RADAR_MAX_M))
          .sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x))[0] || null;
        if (foe) {
          const targetX = foe.x - Math.sign(foe.x - d.x || 1) * 560;
          const targetY = SEA_SURFACE_Y - 380;
          const ang = Math.atan2(targetY - d.y, targetX - d.x);
          d.vx += (Math.cos(ang) * d.speed - d.vx) * Math.min(1, 3.2 * dt);
          d.vy += (Math.sin(ang) * 200 - d.vy) * Math.min(1, 3.2 * dt);
          d.facing = foe.x >= d.x ? 1 : -1;
          if (Math.abs(foe.x - d.x) < 2600 && d.missileAmmo > 0 && d.mslCooldown <= 0) {
            fireDroneMissile(d, foe);
          }
        } else {
          const orbitX = ship.x + Math.sin(state.match.timeSec * 1.2) * 520;
          d.vx += (clamp((orbitX - d.x) * 1.8, -d.speed, d.speed) - d.vx) * Math.min(1, 3.0 * dt);
          d.vy += (clamp((SEA_SURFACE_Y - 360 - d.y) * 2.0, -180, 180) - d.vy) * Math.min(1, 3.0 * dt);
          d.facing = d.vx >= 0 ? 1 : -1;
        }
        d.x = clamp(d.x + d.vx * dt, 120, maxW - 120);
        d.y = clamp(d.y + d.vy * dt, 220, SEA_SURFACE_Y - 110);
        d.angle = Math.atan2(d.vy, Math.abs(d.vx) > 20 ? d.vx : d.facing * 60);
      } else {
        // DEFEND mode: orbit Independence X and shoot 4x missiles at ANY enemy ship within 5 km (5000m) of the ship!
        const orbitX = ship.x + Math.sin(state.match.timeSec * 1.45) * 420;
        const orbitY = SEA_SURFACE_Y - 310;
        d.vx += (clamp((orbitX - d.x) * 2.1, -d.speed, d.speed) - d.vx) * Math.min(1, 3.8 * dt);
        d.vy += (clamp((orbitY - d.y) * 2.1, -180, 180) - d.vy) * Math.min(1, 3.8 * dt);
        d.facing = d.vx >= 0 ? 1 : -1;

        const intruder = state.ships
          .filter((s) =>
            s.alive &&
            s.team !== d.team &&
            Math.abs(s.x - ship.x) * PX_TO_M <= NAVAL_REAPER_DEFEND_RANGE_M &&
            (!s.isSubmerged || Math.abs(s.x - d.x) * PX_TO_M <= DEEP_SEA_RADAR_MAX_M)
          )
          .sort((a, b) => Math.abs(a.x - ship.x) - Math.abs(b.x - ship.x))[0] || null;
        if (intruder && d.missileAmmo > 0 && d.mslCooldown <= 0) {
          fireDroneMissile(d, intruder);
        }

        d.x = clamp(d.x + d.vx * dt, 120, maxW - 120);
        d.y = clamp(d.y + d.vy * dt, 220, SEA_SURFACE_Y - 110);
        d.angle = Math.atan2(d.vy, Math.abs(d.vx) > 20 ? d.vx : d.facing * 60);
      }
    } else if (d.type === 'mq9_reaper') {
      if (isPlayerPilot) {
        const left = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
        const right = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
        const up = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
        const down = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;
        if (left) { d.facing = -1; d.vx = -d.speed; }
        else if (right) { d.facing = 1; d.vx = d.speed; }
        else d.vx *= Math.max(0, 1 - 2.4 * dt);
        d.vy = up ? -260 : (down ? 260 : d.vy * Math.max(0, 1 - 3.5 * dt));
      } else {
        // Autonomous recon orbit above spotted sector
        const orbitCenter = d.spotTarget && d.spotTarget.alive ? d.spotTarget.x : clamp(d.x, 2000, GROUND_WORLD_W - 1400);
        const orbitX = orbitCenter + Math.sin(state.match.timeSec * 0.9) * 540;
        const targetY = getGroundTerrainY(d.x) - 520;
        d.vx += (clamp((orbitX - d.x) * 1.4, -340, 340) - d.vx) * Math.min(1, 2.5 * dt);
        d.vy += (clamp((targetY - d.y) * 1.6, -160, 160) - d.vy) * Math.min(1, 2.5 * dt);
        d.facing = d.vx >= 0 ? 1 : -1;
      }

      d.x = clamp(d.x + d.vx * dt, 300, GROUND_WORLD_W - 300);
      d.y = clamp(d.y + d.vy * dt, 240, getGroundTerrainY(d.x) - 180);
      d.angle = Math.atan2(d.vy, Math.abs(d.vx) > 20 ? d.vx : d.facing * 80);

      // Spot & laser-designate closest hostile within Reaper's sensor footprint (even beyond 20 km!)
      const candidates = [
        ...state.tanks.filter((t) => t.alive && t.team !== d.team),
        ...state.groundTargets.filter((g) => g.alive && g.team !== d.team),
        ...state.ships.filter((s) => s.alive && s.team !== d.team)
      ].sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x));

      d.spotTarget = candidates.length > 0 && Math.abs(candidates[0].x - d.x) < 4200 ? candidates[0] : null;
      if (d.spotTarget && d.owner && d.owner.alive) {
        d.owner.radarTarget = d.spotTarget;
        // Auto-feed predictive >20km artillery fire-control elevation to owner battery!
        const arty = d.owner;
        const fcc = solvePredictiveBallisticAim({
          muzzleX: arty.x + arty.facing * 12,
          muzzleY: arty.y - 24,
          shooterVx: arty.vx,
          vxCarry: 0.2,
          targetX: d.spotTarget.x,
          targetY: d.spotTarget.y - 14,
          targetVx: d.spotTarget.vx || 0,
          speed: arty.isOverpowered ? 2600 : arty.def.shellSpeed,
          gravity: TANK_SHELL_GRAVITY,
          minElev: -0.2,
          maxElev: 1.24,
          currentElevRad: arty.turretElev,
          shooterFacing: d.spotTarget.x >= arty.x ? 1 : -1,
          groundYFn: getGroundTerrainY,
          targetYOffset: 14,
          worldW: GROUND_WORLD_W
        });
        if (isPlayerPilot) {
          arty.facing = d.spotTarget.x >= arty.x ? 1 : -1;
          arty.turretElev = fcc.elevRad;
          arty.aimAngle = fcc.aimAngle;
          if (state.keys['Space'] || state.touchState.gun) {
            if (fireTankCannon(arty)) {
              const distKm = ((Math.abs(d.spotTarget.x - arty.x) * PX_TO_M) / 1000).toFixed(1);
              pushEventToast(`🎯 MQ-9 FIRE MISSION! ${distKm}km ARTILLERY SALVO INBOUND!`, 'text-emerald-300 border-emerald-400');
            }
          }
        }
      }
    } else if (d.type === 'tank_kamikaze') {
      if (isPlayerPilot) {
        const left = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
        const right = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
        const up = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
        const down = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;
        if (left) { d.facing = -1; d.vx = -d.speed; }
        else if (right) { d.facing = 1; d.vx = d.speed; }
        else d.vx = d.facing * d.speed * 0.72;
        d.vy = up ? -280 : (down ? 320 : 12);
      } else {
        // Auto-dive homing onto enemy tank!
        if (!d.target || !d.target.alive) {
          d.target = state.tanks
            .filter((t) => t.alive && t.team !== d.team)
            .sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x))[0] || null;
        }
        if (d.target && d.target.alive) {
          const dx = d.target.x - d.x;
          const distX = Math.abs(dx);
          const dir = Math.sign(dx || 1);
          const crestY = getGroundTerrainY(clamp(d.x + dir * 120, 0, GROUND_WORLD_W)) - 85;
          const aimY = distX > 220 ? Math.min(crestY, d.target.y - 80) : (d.target.y - 16);
          const desired = Math.atan2(aimY - d.y, distX > 220 ? dir * 200 : dx);
          d.vx = Math.cos(desired) * d.speed;
          d.vy = Math.sin(desired) * d.speed;
          d.facing = dir;
        }
      }

      d.x = clamp(d.x + d.vx * dt, 40, maxW - 40);
      d.y += d.vy * dt;
      d.angle = Math.atan2(d.vy, d.vx || d.facing);

      // Check direct crash into enemy tank or ground target!
      let struck = null;
      for (const t of state.tanks) {
        if (!t.alive || t.team === d.team) continue;
        if (Math.abs(t.x - d.x) < t.hullW * 0.56 && Math.abs((t.y - 18) - d.y) < 34) {
          struck = t;
          break;
        }
      }
      if (!struck) {
        for (const gt of state.groundTargets) {
          if (!gt.alive || gt.team === d.team) continue;
          if (Math.abs(gt.x - d.x) < gt.width * 0.56 && Math.abs((gt.y - 16) - d.y) < 30) {
            struck = gt;
            break;
          }
        }
      }
      const floorY = getDroneFloorY(d.x);
      if (struck || d.y >= floorY - 4) {
        detonateKamikazeDrone(d, struck);
        continue;
      }
    }
  }
}

export function renderDrones(skyCtx) {
  for (const d of state.drones) {
    if (!d.alive) continue;
    const dx = Math.round(d.x);
    const dy = Math.round(d.y);

    // MQ-9 Reaper green laser designator beam (Ground >20km OR Independence X Naval Artillery Call!)
    if ((d.type === 'mq9_reaper' || (d.type === 'naval_reaper' && d.mode === 'ARTILLERY CALL')) && d.spotTarget && d.spotTarget.alive) {
      skyCtx.strokeStyle = 'rgba(74, 222, 128, 0.75)';
      skyCtx.lineWidth = 2;
      skyCtx.setLineDash([6, 4]);
      skyCtx.beginPath();
      skyCtx.moveTo(dx, dy + 6);
      skyCtx.lineTo(Math.round(d.spotTarget.x), Math.round(d.spotTarget.y - 16));
      skyCtx.stroke();
      skyCtx.setLineDash([]);
      const distKm = d.owner ? ((Math.abs(d.spotTarget.x - d.owner.x) * PX_TO_M) / 1000).toFixed(1) : '0.0';
      skyCtx.font = 'bold 11px "JetBrains Mono", monospace';
      skyCtx.fillStyle = '#4ade80';
      skyCtx.textAlign = 'center';
      skyCtx.fillText(`MQ-9 LOCK ${distKm}km [SPACE FIRE]`, Math.round(d.spotTarget.x), Math.round(d.spotTarget.y - 44));
    }

    skyCtx.save();
    skyCtx.translate(dx, dy);
    skyCtx.scale(d.facing || 1, 1);

    if (d.type === 'mq9_reaper' || d.type === 'naval_reaper') {
      // Sleek white/gray MQ-9 Reaper UAV silhouette (+ underwing missile pips on Naval Reaper!)
      skyCtx.fillStyle = '#cbd5e1';
      skyCtx.fillRect(-16, -3, 32, 5);
      skyCtx.fillStyle = '#e2e8f0';
      skyCtx.fillRect(-4, -8, 12, 14);
      skyCtx.fillStyle = '#38bdf8';
      skyCtx.fillRect(10, -2, 6, 3); // Sensor dome
      skyCtx.fillStyle = '#4ade80';
      skyCtx.fillRect(7, 2, 4, 3); // Targeting pod
      if (d.type === 'naval_reaper' && d.missileAmmo > 0) {
        skyCtx.fillStyle = '#f97316';
        for (let m = 0; m < Math.min(4, d.missileAmmo); m++) {
          skyCtx.fillRect(-6 + m * 4, 4, 3, 2);
        }
      }
    } else if (d.type === 'ship_drone') {
      // MH-60R SEAHAWK Naval Helicopter Drone with animated main + tail rotors & dipping sonar!
      const mainSpan = Math.round(16 + Math.abs(Math.cos(d.rotorPhase || 0)) * 16);
      const tailSpan = Math.round(4 + Math.abs(Math.sin((d.rotorPhase || 0) * 1.7)) * 4);
      // Spinning main rotor blur
      skyCtx.fillStyle = 'rgba(226, 232, 240, 0.9)';
      skyCtx.fillRect(-mainSpan, -11, mainSpan * 2, 2);
      skyCtx.fillStyle = '#94a3b8';
      skyCtx.fillRect(-1, -10, 3, 4); // Rotor mast
      // Tail boom & spinning tail rotor
      skyCtx.fillStyle = d.team === 'blue' ? '#1e3a8a' : '#881337';
      skyCtx.fillRect(-20, -3, 14, 3);
      skyCtx.fillRect(-22, -8, 4, 6);
      skyCtx.fillStyle = 'rgba(226, 232, 240, 0.9)';
      skyCtx.fillRect(-22, -5 - tailSpan, 2, tailSpan * 2);
      // Seahawk main fuselage & cockpit glass
      skyCtx.fillStyle = d.team === 'blue' ? '#38bdf8' : '#fb7185';
      skyCtx.fillRect(-8, -6, 22, 10);
      skyCtx.fillStyle = '#fde047';
      skyCtx.fillRect(6, -5, 7, 5); // Cockpit canopy
      // Under-nose FLIR/dipping sonar dome & side-mounted missiles
      skyCtx.fillStyle = '#22d3ee';
      skyCtx.fillRect(10, 3, 4, 3);
      skyCtx.fillStyle = '#0f172a';
      skyCtx.fillRect(-6, 5, 16, 2); // Landing gear skids
      if (d.missileAmmo > 0) {
        skyCtx.fillStyle = '#f8fafc';
        skyCtx.fillRect(-2, 2, 10, 3);
        skyCtx.fillStyle = '#f97316';
        skyCtx.fillRect(7, 2, 3, 3);
      }
    } else {
      // Agile FPV Kamikaze Attack Drone with spinning props & red warhead!
      skyCtx.fillStyle = '#334155';
      skyCtx.fillRect(-10, -2, 20, 4);
      skyCtx.fillStyle = '#ef4444';
      skyCtx.fillRect(-4, 1, 10, 5); // Explosive warhead payload
      skyCtx.fillStyle = '#fde047';
      const spin = Math.sin(state.match.timeSec * 40) > 0 ? 10 : 5;
      skyCtx.fillRect(-10 - spin / 2, -5, spin, 2);
      skyCtx.fillRect(10 - spin / 2, -5, spin, 2);
    }
    skyCtx.restore();

    skyCtx.font = 'bold 9px "JetBrains Mono", monospace';
    skyCtx.textAlign = 'center';
    skyCtx.fillStyle = d.type === 'tank_kamikaze' ? '#fb923c' : ((d.type === 'mq9_reaper' || d.type === 'naval_reaper') ? '#4ade80' : '#38bdf8');
    const tagTxt = d.type === 'ship_drone'
      ? `${d.callsign} [${d.mode}]`
      : (d.type === 'naval_reaper'
        ? `${d.callsign} [${d.returningToShip ? 'RTB RELOAD' : `${d.mode} ${d.missileAmmo}/4`}]`
        : d.callsign);
    skyCtx.fillText(tagTxt, dx, dy - 14);
  }
}
