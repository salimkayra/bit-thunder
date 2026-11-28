// Predictive Radar Fire-Control Computer (FCC) for Ships & Tanks.
// Calculates target speed/direction lead position and exact recommended cannon elevation angle.
import { WORLD_W, wrapAngle, clamp } from './constants.js';

export function solvePredictiveBallisticAim({
  muzzleX,
  muzzleY,
  shooterVx = 0,
  vxCarry = 0.25,
  targetX,
  targetY,
  targetVx = 0,
  targetVy = 0,
  speed = 800,
  gravity = 240,
  minElev = 0.06,
  maxElev = 1.28,
  currentElevRad = 0.4,
  shooterFacing = 1,
  groundYFn = null,
  targetYOffset = 0,
  worldW = WORLD_W
}) {
  const initialR = Math.max(10, Math.abs(targetX - muzzleX));
  let tEst = initialR / Math.max(120, speed * 0.85);
  let predX = targetX;
  let predY = targetY;
  let elevRad = clamp(0.4, minElev, maxElev);
  let inRange = true;
  let dir = targetX >= muzzleX ? 1 : -1;

  for (let iter = 0; iter < 5; iter++) {
    const futureTargetX = clamp(targetX + targetVx * tEst, 40, worldW - 40);
    const effectiveTargetX = futureTargetX - shooterVx * vxCarry * tEst;
    const futureTargetY = groundYFn
      ? groundYFn(futureTargetX) - targetYOffset
      : (targetY + targetVy * tEst);

    const dx = effectiveTargetX - muzzleX;
    dir = dx >= 0 ? 1 : -1;
    const R = Math.max(12, Math.abs(dx));
    const H = muzzleY - futureTargetY; // Positive if target is higher than muzzle
    const v2 = speed * speed;
    const a = (gravity * R * R) / (2 * v2);
    const disc = R * R - 4 * a * (H + a);

    if (disc >= 0) {
      const sqrtDisc = Math.sqrt(disc);
      const lowElev = Math.atan((R - sqrtDisc) / Math.max(1e-6, 2 * a));
      let chosenElev = lowElev;

      // On rough tank terrain, if the low direct arc clips a ridge crest, switch to high-angle mortar arc!
      if (groundYFn && lowElev >= minElev - 0.08 && lowElev <= maxElev + 0.08) {
        const clampedLow = clamp(lowElev, minElev, maxElev);
        const lowVx = dir * speed * Math.cos(clampedLow) + shooterVx * vxCarry;
        const lowVy = -speed * Math.sin(clampedLow);
        const lowFlightT = R / Math.max(60, speed * Math.cos(clampedLow));
        let clipped = false;
        for (let s = 1; s <= 9; s++) {
          const st = lowFlightT * (s / 10);
          const sx = clamp(muzzleX + lowVx * st, 0, worldW);
          const sy = muzzleY + lowVy * st + 0.5 * gravity * st * st;
          if (sy > groundYFn(sx) - 6) {
            clipped = true;
            break;
          }
        }
        if (clipped) {
          const highElev = Math.atan((R + sqrtDisc) / Math.max(1e-6, 2 * a));
          if (highElev <= maxElev + 0.06) {
            chosenElev = highElev;
          }
        }
      }

      inRange = chosenElev >= minElev - 0.08 && chosenElev <= maxElev + 0.08;
      elevRad = clamp(chosenElev, minElev, maxElev);
    } else {
      inRange = false;
      elevRad = clamp(Math.PI / 4, minElev, maxElev);
    }

    const horizSpeed = Math.max(60, speed * Math.cos(elevRad));
    tEst = clamp(R / horizSpeed, 0.05, 14.0);
    predX = futureTargetX;
    predY = futureTargetY;
  }

  const aimAngle = dir === 1 ? -elevRad : wrapAngle(Math.PI + elevRad);
  const elevDeg = Math.round((elevRad * 180) / Math.PI);
  const currentElevDeg = Math.round((currentElevRad * 180) / Math.PI);
  const deltaDeg = elevDeg - currentElevDeg;
  const facingMatches = shooterFacing === dir;
  const onTarget = inRange && facingMatches && Math.abs(deltaDeg) <= 2;

  let cueText = `EL ${elevDeg}°`;
  if (!inRange) {
    cueText = `MAX RNG EL ${elevDeg}°`;
  } else if (!facingMatches) {
    cueText = `TURN ${dir === 1 ? 'EAST →' : '← WEST'} • EL ${elevDeg}°`;
  } else if (onTarget) {
    cueText = `✓ ON TARGET (EL ${elevDeg}°)`;
  } else if (deltaDeg > 0) {
    cueText = `AIM EL ${elevDeg}° (▲+${deltaDeg}°)`;
  } else {
    cueText = `AIM EL ${elevDeg}° (▼${deltaDeg}°)`;
  }

  return {
    inRange,
    dir,
    elevRad,
    elevDeg,
    currentElevDeg,
    deltaDeg,
    onTarget,
    facingMatches,
    aimAngle,
    leadX: predX,
    leadY: predY,
    flightTime: tEst,
    cueText
  };
}
