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
  targetYOffset = 0
}) {
  const initialR = Math.max(10, Math.abs(targetX - muzzleX));
  let tEst = initialR / Math.max(120, speed * 0.85);
  let predX = targetX;
  let predY = targetY;
  let elevRad = clamp(0.4, minElev, maxElev);
  let inRange = true;
  let dir = targetX >= muzzleX ? 1 : -1;

  for (let iter = 0; iter < 5; iter++) {
    const futureTargetX = clamp(targetX + targetVx * tEst, 40, WORLD_W - 40);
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
      const tanE = (R - Math.sqrt(disc)) / Math.max(1e-6, 2 * a);
      const rawElev = Math.atan(tanE);
      inRange = rawElev >= minElev - 0.08 && rawElev <= maxElev + 0.08;
      elevRad = clamp(rawElev, minElev, maxElev);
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
