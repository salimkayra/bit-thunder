// AI tactical dogfight, BVR radar engagement, missile evasion, and training drone controller.
import { WORLD_W, BASE_Y, getSurfaceY, wrapAngle, clamp } from './constants.js';
import { state } from './state.js';
import { evaluateRadarDetection, updateIRSeeker } from './avionics.js';
import { fireCannon, fireMissile, deployCountermeasures } from './weapons.js';
import { dropBomberBomb } from './seaEntities.js';

export function updatePlaneAI(p, dt) {
  if (p.isDrone) {
    let desiredAngle = Math.cos(p.angle) >= 0 ? 0 : Math.PI;
    if (p.x > WORLD_W - 2000) desiredAngle = Math.PI;
    else if (p.x < 2000) desiredAngle = 0;
    if (p.y > BASE_Y - 680) desiredAngle = Math.cos(p.angle) >= 0 ? -0.22 : Math.PI + 0.22;
    else if (p.y < BASE_Y - 1750) desiredAngle = Math.cos(p.angle) >= 0 ? 0.22 : Math.PI - 0.22;

    const diff = wrapAngle(desiredAngle - p.angle);
    p.angle += clamp(diff * 2.5, -p.def.turnRate * 0.55, p.def.turnRate * 0.55) * dt;
    return;
  }

  if (p.onGround) {
    p.throttle = 105;
    if (p.speed > 185) {
      const climbAng = p.team === 'blue' ? -0.25 : Math.PI + 0.25;
      const diff = wrapAngle(climbAng - p.angle);
      p.angle += clamp(diff * 3.0, -2.0, 2.0) * dt;
    }
    return;
  }

  const ai = p.ai;
  ai.thinkTimer -= dt;

  const inbound = state.missiles.find((m) => m.target === p && m.team !== p.team);
  if (inbound) {
    const md = Math.hypot(inbound.x - p.x, inbound.y - p.y);
    if (md < 1150) {
      ai.flareReaction -= dt;
      if (ai.flareReaction <= 0 && p.cmAmmo > 0) {
        ai.flareReaction = 0.55 + Math.random() * 0.45;
        deployCountermeasures(p);
      }
      const mAng = Math.atan2(p.y - inbound.y, p.x - inbound.x);
      const evadeAng = mAng + (p.y > BASE_Y - 650 ? -1.1 : 1.1);
      const diff = wrapAngle(evadeAng - p.angle);
      p.throttle = 110;
      p.angle += clamp(diff * 4.0, -p.def.turnRate, p.def.turnRate) * dt;
      return;
    }
  }

  if (ai.thinkTimer <= 0 || !ai.target || !ai.target.alive || ai.target.abandoned) {
    ai.thinkTimer = 0.35 + Math.random() * 0.3;
    let best = null;
    let bestDist = Infinity;
    // In Convoy Escort / Convoy Defense modes, Red raiders dive on Blue convoy trucks!
    if ((state.selectedMode === 'air_escort' || state.selectedMode === 'ground_convoy_defend') && p.team === 'red') {
      for (const gt of state.groundTargets) {
        if (!gt.alive || gt.team === p.team) continue;
        const d = Math.hypot(gt.x - p.x, gt.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          best = gt;
        }
      }
    }
    if (!best) {
      for (const other of state.planes) {
        if (other.team === p.team || !other.alive || other.abandoned) continue;
        const d = Math.hypot(other.x - p.x, other.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          best = other;
        }
      }
    }
    ai.target = best;

    if (ai.target) {
      const det = evaluateRadarDetection(p, ai.target);
      if (det.detected) p.radarTarget = ai.target;
    }
  }

  const lookAheadX = p.x + Math.cos(p.angle) * 320;
  const lookAheadY = p.y + Math.sin(p.angle) * 320;
  const surfAhead = getSurfaceY(lookAheadX);

  let desiredAngle = p.angle;
  p.throttle = 92;

  if (lookAheadY > surfAhead - 170 || p.y > surfAhead - 130) {
    const upDiff = wrapAngle(-Math.PI / 2 - p.angle);
    p.angle += clamp(upDiff * 4.5, -p.def.turnRate, p.def.turnRate) * dt;
    p.throttle = 110;
    return;
  }

  if (p.x < 520) {
    desiredAngle = -0.12;
  } else if (p.x > WORLD_W - 520) {
    desiredAngle = Math.PI + 0.12;
  } else if (ai.target && ai.target.alive) {
    const t = ai.target;
    const isGroundConvoyTarget = t.entityType === 'groundTarget';
    const dx = t.x - p.x;
    const dy = (isGroundConvoyTarget ? (t.y - 340) : t.y) - p.y;
    const dist = Math.hypot(dx, dy);
    const leadTime = Math.min(0.85, dist / 950);
    const aimX = t.x + (t.vx || 0) * leadTime;
    const aimY = (isGroundConvoyTarget ? (t.y - 340) : t.y) + (t.vy || 0) * leadTime;
    desiredAngle = Math.atan2(aimY - p.y, aimX - p.x);

    p.throttle = dist > 1100 ? 106 : (dist < 380 ? 68 : 92);

    const aimErr = Math.abs(wrapAngle(desiredAngle - p.angle));

    if (isGroundConvoyTarget && p.bombAmmo > 0 && Math.abs(t.x - p.x) < 280 && p.y < t.y - 120 && p.bombCooldown <= 0) {
      dropBomberBomb(p);
    }

    if (dist < 760 && aimErr < 0.14 && p.gunAmmo > 0) {
      fireCannon(p);
    }

    if (p.sarhAmmo > 0 && p.radarTarget === t && dist > 950 && dist < 6800 && aimErr < 0.35 && p.mslCooldown <= 0) {
      if (Math.random() < 0.045) {
        fireMissile(p, 'SARH');
      }
    }

    if (p.irAmmo > 0 && dist > 360 && dist < 1650 && aimErr < 0.24 && p.mslCooldown <= 0) {
      if (Math.random() < 0.055) {
        p.activeWeapon = 'IR';
        updateIRSeeker(p);
        if (p.irLockedTarget === t) {
          fireMissile(p, 'IR');
        }
      }
    }
  } else {
    desiredAngle = p.x < WORLD_W / 2 ? -0.05 : Math.PI + 0.05;
  }

  const turnDiff = wrapAngle(desiredAngle - p.angle);
  const maxTurn = p.def.turnRate * (0.45 + 0.55 * p.comp.tail) * (0.55 + 0.45 * p.comp.wings);
  p.angle = wrapAngle(p.angle + clamp(turnDiff * 3.4, -maxTurn, maxTurn) * dt);
}
