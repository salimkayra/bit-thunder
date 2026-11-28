// Radar detection, clutter/notching, STT locking, IR seeker, and RWR logic.
import { PX_TO_M, SUN_POS, getSurfaceY, hasLineOfSight, wrapAngle, clamp } from './constants.js';
import { audio } from './audio.js';
import { state, pushEventToast } from './state.js';
import { getRadarMode } from './entities.js';

export function getRadarConeHalfRad(scanner, mode = getRadarMode(scanner)) {
  if (scanner && scanner.isOverpowered) {
    return mode === 'ACM' ? (34 * Math.PI / 180) : (78 * Math.PI / 180);
  }
  return mode === 'ACM' ? (16 * Math.PI / 180) : (mode === 'PD' ? (52 * Math.PI / 180) : (60 * Math.PI / 180));
}

export function evaluateRadarDetection(scanner, target) {
  if (!scanner.alive || scanner.abandoned || !target || !target.alive) {
    return { detected: false, reason: 'DEAD' };
  }
  if (target.stealthActive) {
    return { detected: false, reason: 'STEALTH' };
  }
  const mode = getRadarMode(scanner);
  if (mode === 'OFF') return { detected: false, reason: 'OFF' };

  const dx = target.x - scanner.x;
  const dy = target.y - scanner.y;
  const distPx = Math.hypot(dx, dy);
  const distM = distPx * PX_TO_M;

  if (scanner.isOverpowered) {
    const opMaxM = mode === 'ACM' ? 8500 : 16500;
    if (distM > opMaxM) return { detected: false, reason: 'RANGE' };
    const losAngle = Math.atan2(dy, dx);
    const relAngle = Math.abs(wrapAngle(losAngle - scanner.angle));
    const opCone = getRadarConeHalfRad(scanner, mode);
    if (relAngle > opCone) return { detected: false, reason: 'GIMBAL' };
    if (!hasLineOfSight(scanner.x, scanner.y, target.x, target.y)) {
      return { detected: false, reason: 'TERRAIN' };
    }
    return { detected: true, distM, relAngle, losAngle };
  }

  const maxM = (mode === 'ACM' ? Math.min(2600, scanner.def.maxRadarM) : scanner.def.maxRadarM) * (0.45 + 0.55 * scanner.comp.radar);
  if (distM > maxM) return { detected: false, reason: 'RANGE' };

  const losAngle = Math.atan2(dy, dx);
  const relAngle = Math.abs(wrapAngle(losAngle - scanner.angle));
  const coneHalf = getRadarConeHalfRad(scanner, mode);
  if (relAngle > coneHalf) return { detected: false, reason: 'GIMBAL' };

  if (state.theater !== 'SEA' && !hasLineOfSight(scanner.x, scanner.y, target.x, target.y)) {
    return { detected: false, reason: 'TERRAIN' };
  }

  // Surface warships & ground targets are detectable on air-to-ground search radar
  if (target.entityType === 'ship' || target.entityType === 'groundTarget' || target.entityType === 'tank') {
    return { detected: true, distM, relAngle, losAngle };
  }

  const targetAltM = Math.max(0, (getSurfaceY(target.x) - target.y) * PX_TO_M);
  const lookingDown = dy > 45;
  if (mode !== 'PD') {
    if (targetAltM < 190 && lookingDown && distM > 750) {
      return { detected: false, reason: 'CLUTTER' };
    }
  } else {
    const ux = dx / (distPx || 1);
    const uy = dy / (distPx || 1);
    const relVx = target.vx - scanner.vx;
    const relVy = target.vy - scanner.vy;
    const radialSpeed = Math.abs(relVx * ux + relVy * uy);
    if (radialSpeed < 52 && lookingDown && distM > 900) {
      return { detected: false, reason: 'NOTCH' };
    }
  }

  return { detected: true, distM, relAngle, losAngle };
}

export function lockOrCycleRadarTarget(p) {
  if (!p || !p.alive || p.abandoned) return;
  if (getRadarMode(p) === 'OFF') {
    p.radarModeIdx = 0;
  }
  const candidates = [];
  for (const other of state.planes) {
    if (other === p || other.team === p.team || !other.alive) continue;
    const res = evaluateRadarDetection(p, other);
    if (res.detected) {
      candidates.push({ plane: other, score: res.relAngle * 1200 + res.distM * 0.25 });
    }
  }
  if (state.theater === 'SEA') {
    for (const ship of state.ships) {
      if (ship.team === p.team || !ship.alive) continue;
      const res = evaluateRadarDetection(p, ship);
      if (res.detected) {
        candidates.push({ plane: ship, score: res.relAngle * 1100 + res.distM * 0.22 });
      }
    }
  } else if (state.theater === 'GROUND') {
    for (const gt of state.groundTargets) {
      if (gt.team === p.team || !gt.alive) continue;
      const res = evaluateRadarDetection(p, gt);
      if (res.detected) {
        candidates.push({ plane: gt, score: res.relAngle * 1100 + res.distM * 0.22 });
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score);

  if (candidates.length === 0) {
    p.radarTarget = null;
    if (p.isPlayer) {
      audio.beep(260, 0.08, 0.04, 'sawtooth');
      pushEventToast('NO RADAR CONTACT IN CONE', 'text-slate-300 border-slate-500');
    }
    return;
  }

  const curIdx = candidates.findIndex((c) => c.plane === p.radarTarget);
  const nextIdx = (curIdx + 1) % candidates.length;
  p.radarTarget = candidates[nextIdx].plane;
  if (p.isPlayer) {
    audio.beep(1180, 0.08, 0.05, 'square');
  }
}

export function updateIRSeeker(p) {
  p.irLockedTarget = null;
  p.irSunGlare = false;
  p.irState = 0;

  if (!p.alive || p.abandoned || p.onGround) return;
  if (p.activeWeapon !== 'IR' || p.irAmmo <= 0) return;

  p.irState = 1;

  if (p.isPlayer && p.isOverpowered) {
    let bestOpScore = Infinity;
    let bestOpTarget = null;
    for (const other of state.planes) {
      if (other === p || other.team === p.team || !other.alive) continue;
      const dx = other.x - p.x;
      const dy = other.y - p.y;
      const distM = Math.hypot(dx, dy) * PX_TO_M;
      if (distM > 9500) continue;
      const losAngle = Math.atan2(dy, dx);
      const relNose = Math.abs(wrapAngle(losAngle - p.angle));
      if (relNose > (75 * Math.PI / 180)) continue;
      if (hasLineOfSight(p.x, p.y, other.x, other.y)) {
        const sc = relNose * 600 + distM * 0.18;
        if (sc < bestOpScore) {
          bestOpScore = sc;
          bestOpTarget = other;
        }
      }
    }
    if (bestOpTarget) {
      p.irLockedTarget = bestOpTarget;
      p.irState = 2;
    }
    return;
  }

  const sdx = SUN_POS.x - p.x;
  const sdy = SUN_POS.y - p.y;
  const sunAngle = Math.atan2(sdy, sdx);
  const sunRel = Math.abs(wrapAngle(sunAngle - p.angle));
  if (sunRel < (8.5 * Math.PI / 180) && hasLineOfSight(p.x, p.y, SUN_POS.x, SUN_POS.y)) {
    p.irSunGlare = true;
    p.irState = 2;
    return;
  }

  let bestScore = Infinity;
  let bestTarget = null;

  for (const cm of state.countermeasures) {
    if (cm.type !== 'flare' || cm.life <= 0) continue;
    const dx = cm.x - p.x;
    const dy = cm.y - p.y;
    const distM = Math.hypot(dx, dy) * PX_TO_M;
    if (distM > 1800) continue;
    const rel = Math.abs(wrapAngle(Math.atan2(dy, dx) - p.angle));
    if (rel < (15 * Math.PI / 180) && hasLineOfSight(p.x, p.y, cm.x, cm.y)) {
      const sc = rel * 600 + distM * 0.2;
      if (sc < bestScore) {
        bestScore = sc;
        bestTarget = cm;
      }
    }
  }

  for (const other of state.planes) {
    if (other === p || other.team === p.team || !other.alive) continue;
    const dx = other.x - p.x;
    const dy = other.y - p.y;
    const distPx = Math.hypot(dx, dy);
    const distM = distPx * PX_TO_M;

    const losAngle = Math.atan2(dy, dx);
    const relNose = Math.abs(wrapAngle(losAngle - p.angle));
    if (relNose > (19 * Math.PI / 180)) continue;

    const aspectDiff = Math.abs(wrapAngle(losAngle - other.angle));
    const rearFactor = 1 - (aspectDiff / Math.PI);
    const wepBonus = other.throttle > 100 ? 1.38 : (0.65 + 0.35 * (other.throttle / 100));
    const maxHeatRangeM = (1050 + rearFactor * 1450) * wepBonus;

    if (distM <= maxHeatRangeM && hasLineOfSight(p.x, p.y, other.x, other.y)) {
      const sc = relNose * 900 + distM * 0.35;
      if (sc < bestScore) {
        bestScore = sc;
        bestTarget = other;
      }
    }
  }

  if (bestTarget) {
    p.irLockedTarget = bestTarget;
    p.irState = 2;
  }
}

export function updatePlayerRWR(p) {
  p.rwrContacts = [];
  p.rwrState = 0;
  if (!p.alive || p.abandoned) return;

  for (const enemy of state.planes) {
    if (enemy.team === p.team || !enemy.alive || enemy.abandoned) continue;
    const emode = getRadarMode(enemy);
    if (emode === 'OFF') continue;

    const dx = p.x - enemy.x;
    const dy = p.y - enemy.y;
    const distM = Math.hypot(dx, dy) * PX_TO_M;
    if (distM > enemy.def.maxRadarM * 1.15) continue;
    if (!hasLineOfSight(enemy.x, enemy.y, p.x, p.y)) continue;

    const angToPlayer = Math.atan2(dy, dx);
    const cone = emode === 'ACM' ? 0.3 : 1.05;
    if (Math.abs(wrapAngle(angToPlayer - enemy.angle)) <= cone) {
      const isLock = enemy.radarTarget === p;
      const bearingWorld = Math.atan2(enemy.y - p.y, enemy.x - p.x);
      const relBearing = wrapAngle(bearingWorld - p.angle);
      p.rwrContacts.push({
        relBearing,
        distNorm: clamp(distM / 12000, 0.22, 0.92),
        code: enemy.def.code,
        status: isLock ? 'LOCK' : 'SCAN'
      });
      p.rwrState = Math.max(p.rwrState, isLock ? 2 : 1);
    }
  }

  // Enemy warships' air-defense radars scanning or locking player aircraft (Sea Bomber mode)
  if (state.theater === 'SEA') {
    for (const enemyShip of state.ships) {
      if (enemyShip.team === p.team || !enemyShip.alive) continue;
      if (enemyShip.comp.radar < 0.22) continue;
      const dx = p.x - enemyShip.x;
      const dy = p.y - enemyShip.y;
      const distM = Math.hypot(dx, dy) * PX_TO_M;
      if (distM > enemyShip.def.maxRadarM * 1.1) continue;
      const isLock = enemyShip.radarTarget === p;
      const bearingWorld = Math.atan2(enemyShip.y - p.y, enemyShip.x - p.x);
      const relBearing = wrapAngle(bearingWorld - p.angle);
      p.rwrContacts.push({
        relBearing,
        distNorm: clamp(distM / 12000, 0.22, 0.92),
        code: enemyShip.def.code,
        status: isLock ? 'LOCK' : 'SCAN'
      });
      p.rwrState = Math.max(p.rwrState, isLock ? 2 : 1);
    }
  }

  // Enemy Ground SAM/Radar sites scanning or locking strike aircraft (Base Bombing / Convoy Strike)
  if (state.theater === 'GROUND') {
    for (const gt of state.groundTargets) {
      if (gt.team === p.team || !gt.alive || !gt.hasSAM) continue;
      const dx = p.x - gt.x;
      const dy = p.y - gt.y;
      const distM = Math.hypot(dx, dy) * PX_TO_M;
      if (distM > 9500) continue;
      const isLock = gt.radarTarget === p;
      const bearingWorld = Math.atan2(gt.y - p.y, gt.x - p.x);
      const relBearing = wrapAngle(bearingWorld - p.angle);
      p.rwrContacts.push({
        relBearing,
        distNorm: clamp(distM / 10000, 0.22, 0.92),
        code: 'SA',
        status: isLock ? 'LOCK' : 'SCAN'
      });
      p.rwrState = Math.max(p.rwrState, isLock ? 2 : 1);
    }
  }

  for (const m of state.missiles) {
    if (m.team === p.team) continue;
    const distPx = Math.hypot(m.x - p.x, m.y - p.y);
    if (m.target === p && !m.lostLock && (m.type === 'SARH' || distPx < 950)) {
      const bearingWorld = Math.atan2(m.y - p.y, m.x - p.x);
      const relBearing = wrapAngle(bearingWorld - p.angle);
      p.rwrContacts.push({
        relBearing,
        distNorm: clamp((distPx * PX_TO_M) / 5000, 0.18, 0.9),
        code: 'M',
        status: 'MSL'
      });
      p.rwrState = 3;
    }
  }
}
