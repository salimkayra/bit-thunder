// Rough-terrain tank physics, AI tank tactics, convoy/base AA & SAM defenses, and ground shell/bomb simulation.
import { WORLD_W, wrapAngle, clamp } from './constants.js';
import { GROUND_WORLD_W, getGroundTerrainY, getGroundSlope } from './groundConstants.js';
import { audio } from './audio.js';
import { state, getStrikeDifficultyConfig } from './state.js';
import { solvePredictiveBallisticAim } from './ballistics.js';
import {
  TANK_SHELL_GRAVITY,
  getTankRadarMode,
  evaluateTankRadarDetection,
  updateTankRWR,
  fireTankCannon,
  fireTankMG,
  fireTankATGM,
  deployTankFlares
} from './groundEntities.js';
import { spawnExplosion, applyDamage } from './combat.js';
import { applyShipDamage } from './seaCombat.js';
import { applyTankDamage, applyGroundTargetDamage } from './groundCombat.js';

export function spawnArtilleryExplosion(x, y, splashRadius = 200) {
  spawnExplosion(x, y, true);

  // Expanding fiery artillery shockwave blast rings!
  state.particles.push({
    isShockwave: true,
    x,
    y,
    vx: 0,
    vy: 0,
    size: 16,
    maxRadius: splashRadius,
    color: '#fb923c',
    innerColor: '#fef08a',
    life: 0.58,
    maxLife: 0.58
  });
  state.particles.push({
    isShockwave: true,
    x,
    y,
    vx: 0,
    vy: 0,
    size: 10,
    maxRadius: splashRadius * 0.68,
    color: '#ffffff',
    innerColor: '#fde047',
    life: 0.36,
    maxLife: 0.36
  });

  // Towering artillery fireball, rising smoke plume & earth debris shower
  const fireColors = ['#ffffff', '#fef08a', '#fb923c', '#ef4444', '#dc2626', '#475569', '#78716c'];
  for (let k = 0; k < 44; k++) {
    const upward = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
    const spd = 75 + Math.random() * 340;
    state.particles.push({
      x: x + (Math.random() - 0.5) * 32,
      y: y - Math.random() * 14,
      vx: Math.cos(upward) * spd,
      vy: Math.sin(upward) * spd - 35,
      size: 7 + Math.random() * 11,
      color: fireColors[k % fireColors.length],
      life: 0.55 + Math.random() * 0.7,
      maxLife: 1.25
    });
  }

  const distToCam = Math.hypot(x - state.cam.x, y - state.cam.y);
  if (distToCam < 3800) {
    state.cam.shake = Math.max(state.cam.shake, 14 * (1 - distToCam / 3800));
  }
  if (state.gameState === 'PLAYING' && distToCam < 4800) {
    audio.playExplosion(true);
  }
}

function fireGroundSAM(site, targetPlane) {
  if (!site || !site.alive || !targetPlane || !targetPlane.alive) return;
  const diff = getStrikeDifficultyConfig();
  site.samCooldown = (5.5 + Math.random() * 2.8) * diff.samCdMult;
  const ang = Math.atan2(targetPlane.y - (site.y - 26), targetPlane.x - site.x);
  state.missiles.push({
    id: state.nextEntityId++,
    type: 'SAM',
    team: site.team,
    shooter: site,
    target: targetPlane,
    x: site.x,
    y: site.y - 28,
    vx: Math.cos(ang) * 230,
    vy: Math.sin(ang) * 230,
    angle: ang,
    speed: Math.round(420 * (0.9 + 0.1 * diff.aaRateMult)),
    maxSpeed: Math.round(740 * (0.9 + 0.1 * diff.aaRateMult)),
    accel: 340,
    turnRate: 2.65 * (0.85 + 0.15 * diff.aaRateMult),
    life: 9.0,
    lostLock: false,
    smokeAcc: 0
  });
  if (state.gameState === 'PLAYING' && Math.hypot(site.x - state.cam.x, site.y - state.cam.y) < 2500) {
    audio.playMissileLaunch(true);
  }
}

function fireGroundAAA(site, targetPlane) {
  if (!site || !site.alive || !targetPlane || !targetPlane.alive) return;
  const diff = getStrikeDifficultyConfig();
  site.aaCooldown = (0.22 + Math.random() * 0.14) / Math.max(0.5, diff.aaRateMult);
  const dist = Math.hypot(targetPlane.x - site.x, targetPlane.y - (site.y - 20));
  const leadT = Math.min(0.9, dist / 980);
  const lx = targetPlane.x + targetPlane.vx * leadT;
  const ly = targetPlane.y + targetPlane.vy * leadT;
  const ang = Math.atan2(ly - (site.y - 22), lx - site.x) + (Math.random() - 0.5) * (0.14 / Math.max(0.6, diff.aaRateMult));
  state.bullets.push({
    team: site.team,
    owner: site,
    x: site.x,
    y: site.y - 24,
    vx: Math.cos(ang) * 960,
    vy: Math.sin(ang) * 960,
    life: 1.8,
    dmg: Math.max(4, Math.round(8 * diff.aaDmgMult)),
    isHyper: false
  });
  if (state.gameState === 'PLAYING' && Math.hypot(site.x - state.cam.x, site.y - state.cam.y) < 1600) {
    audio.playCannon();
  }
}

export function updateTankAI(t, dt) {
  if (t.isDrone) {
    if (t.x > 12500) t.facing = -1;
    else if (t.x < 2200) t.facing = 1;
    t.throttle = 0.26;
    return;
  }

  const ai = t.ai;
  ai.thinkTimer -= dt;

  // Pop IR Flares/Smoke when enemy ATGM approaches!
  const inbound = state.missiles.find((m) => m.team !== t.team && m.target === t && !m.lostLock && Math.hypot(m.x - t.x, m.y - t.y) < 1100);
  if (inbound) {
    ai.cmReaction -= dt;
    if (ai.cmReaction <= 0 && t.cmAmmo > 0) {
      ai.cmReaction = 1.2 + Math.random() * 0.9;
      deployTankFlares(t);
    }
  }

  if (ai.thinkTimer <= 0 || !ai.target || !ai.target.alive) {
    ai.thinkTimer = 0.45 + Math.random() * 0.4;
    let best = null;
    let bestDist = Infinity;
    for (const other of state.tanks) {
      if (other === t || other.team === t.team || !other.alive) continue;
      const d = Math.abs(other.x - t.x);
      if (d < bestDist) {
        bestDist = d;
        best = other;
      }
    }
    ai.target = best;
    if (ai.target) {
      const det = evaluateTankRadarDetection(t, ai.target);
      if (det.detected) t.radarTarget = ai.target;
    }
  }

  if (ai.target && ai.target.alive) {
    const tgt = ai.target;
    const dx = tgt.x - t.x;
    const dist = Math.abs(dx);
    t.facing = dx >= 0 ? 1 : -1;

    if (dist > ai.desiredDist + 280) {
      t.throttle = 0.78;
    } else if (dist < ai.desiredDist - 360) {
      t.throttle = -0.35;
    } else {
      t.throttle = 0.14;
    }

    const fcc = solvePredictiveBallisticAim({
      muzzleX: t.x + t.facing * 12,
      muzzleY: t.y - 24,
      shooterVx: t.vx,
      vxCarry: 0.2,
      targetX: tgt.x,
      targetY: tgt.y - 14,
      targetVx: tgt.vx || 0,
      speed: t.def.shellSpeed,
      gravity: TANK_SHELL_GRAVITY,
      minElev: -0.52,
      maxElev: 1.22,
      currentElevRad: t.turretElev,
      shooterFacing: t.facing,
      groundYFn: getGroundTerrainY,
      targetYOffset: 14
    });

    const scatter = (Math.random() - 0.5) * 0.045;
    t.turretElev = clamp(fcc.elevRad + scatter, -0.52, 1.22);
    t.aimAngle = t.facing === 1 ? -t.turretElev : wrapAngle(Math.PI + t.turretElev);

    if (dist < 3800 && dist > 180 && t.shellCooldown <= 0 && Math.random() < 0.055) {
      fireTankCannon(t);
    }
    if (dist < 900 && t.mgCooldown <= 0 && Math.random() < 0.2) {
      const mgAng = Math.atan2((tgt.y - 16) - (t.y - 24), dx);
      fireTankMG(t, mgAng);
    }
    if (t.atgmAmmo > 0 && t.radarTarget === tgt && dist > 850 && dist < 5200 && t.atgmCooldown <= 0 && Math.random() < 0.014) {
      fireTankATGM(t);
    }
  } else {
    t.throttle = 0.35;
    if (t.x < 1800) t.facing = 1;
    else if (t.x > 13000) t.facing = -1;
  }
}

export function pruneDestroyedTanks() {
  for (let i = state.tanks.length - 1; i >= 0; i--) {
    if (!state.tanks[i].alive) state.tanks.splice(i, 1);
  }
  for (let i = state.groundTargets.length - 1; i >= 0; i--) {
    if (!state.groundTargets[i].alive) state.groundTargets.splice(i, 1);
  }
}

export function updateTanks(dt) {
  for (const t of state.tanks) {
    if (!t.alive) continue;

    if (t.spawnGrace > 0) t.spawnGrace = Math.max(0, t.spawnGrace - dt);
    if (t.shellCooldown > 0) t.shellCooldown -= dt;
    if (t.mgCooldown > 0) t.mgCooldown -= dt;
    if (t.atgmCooldown > 0) t.atgmCooldown -= dt;
    if (t.suborbitalCooldown > 0) t.suborbitalCooldown -= dt;
    if (t.tvCooldown > 0) t.tvCooldown -= dt;
    if (t.cmCooldown > 0) t.cmCooldown -= dt;
    if (t.droneCooldown > 0) t.droneCooldown -= dt;

    const pilotedDrone =
      (state.activeDrone && state.activeDrone.alive && state.activeDrone.owner === t && state.activeDrone.manualControl) ||
      (state.activeGuidedMissile && state.activeGuidedMissile.shooter === t && state.activeGuidedMissile.life > 0);
    if (t.isPlayer && state.gameState === 'PLAYING' && !pilotedDrone) {
      if (t.isOverpowered) {
        t.shellAmmo = 9999;
        t.mgAmmo = 9999;
        t.atgmAmmo = 99;
        if (t.def.isHimars) {
          t.suborbitalAmmo = 99;
          t.tvMissileAmmo = 99;
        }
        t.cmAmmo = 99;
        t.hp = Math.min(t.hpMax, t.hp + 70 * dt);
        t.comp.radar = 1;
        t.comp.weapons = 1;
        t.comp.engine = 1;
        t.comp.hull = 1;
      }

      const moveLeft = state.keys['ArrowLeft'] || state.keys['KeyA'] || state.touchState.ccw;
      const moveRight = state.keys['ArrowRight'] || state.keys['KeyD'] || state.touchState.cw;
      const elevUp = state.keys['ArrowUp'] || state.keys['KeyW'] || state.touchState.up;
      const elevDown = state.keys['ArrowDown'] || state.keys['KeyS'] || state.touchState.down;

      const maxThr = t.isOverpowered ? 1.45 : (0.45 + 0.55 * t.comp.engine);
      if (moveRight) {
        t.facing = 1;
        t.throttle = clamp(t.throttle + 1.8 * dt, -0.5, maxThr);
      } else if (moveLeft) {
        t.facing = -1;
        t.throttle = clamp(t.throttle + 1.8 * dt, -0.5, maxThr);
      } else {
        t.throttle *= Math.max(0, 1 - 3.2 * dt);
      }

      if (state.steerMode === 'MOUSE') {
        const worldMX = state.cam.x - state.screenW / 2 + state.mouseState.clientX;
        const worldMY = state.cam.y - state.screenH / 2 + state.mouseState.clientY;
        const dx = worldMX - t.x;
        const dy = worldMY - (t.y - 24);
        if (Math.abs(dx) > 12) t.facing = dx >= 0 ? 1 : -1;
        const rawAng = Math.atan2(dy, dx);
        const rawElev = t.facing === 1 ? -rawAng : wrapAngle(rawAng - Math.PI);
        t.turretElev = clamp(rawElev, -0.55, 1.24);
        t.aimAngle = t.facing === 1 ? -t.turretElev : wrapAngle(Math.PI + t.turretElev);
      } else {
        if (elevUp) t.turretElev = clamp(t.turretElev + 0.95 * dt, -0.55, 1.24);
        if (elevDown) t.turretElev = clamp(t.turretElev - 0.95 * dt, -0.55, 1.24);
        t.aimAngle = t.facing === 1 ? -t.turretElev : wrapAngle(Math.PI + t.turretElev);
      }

      if (state.keys['Space'] || state.touchState.gun || (state.steerMode === 'MOUSE' && state.mouseState.down)) {
        fireTankCannon(t);
      }
      if (state.keys['KeyG'] || state.touchState.gatling) {
        fireTankMG(t, t.aimAngle);
      }
    } else if (!t.isPlayer) {
      updateTankAI(t, dt);
    } else {
      t.throttle *= Math.max(0, 1 - 3.2 * dt);
    }

    // Rough-Terrain Slope Physics: climbing uphill taxes speed slightly, going downhill assists
    const slope = getGroundSlope(t.x);
    t.slope = slope;
    const uphillPenalty = clamp(1 + Math.sin(slope) * t.facing * 0.48, 0.52, 1.32);
    const engMult = t.isOverpowered ? 1.4 : (0.45 + 0.55 * t.comp.engine);
    const targetVx = t.facing * t.throttle * t.def.maxSpeed * engMult * uphillPenalty;
    t.vx += (targetVx - t.vx) * Math.min(1, 3.6 * dt);
    const maxWorldX = (state.selectedMode === 'ground_artillery' || state.artilleryEnabled) ? GROUND_WORLD_W : WORLD_W;
    t.x = clamp(t.x + t.vx * dt, 320, maxWorldX - 320);
    t.y = getGroundTerrainY(t.x);
    t.vy = Math.sin(slope) * Math.abs(t.vx) * Math.sign(t.vx || 1);

    // Track dust & damage smoke
    t.dustTimer -= dt;
    if (t.dustTimer <= 0 && Math.abs(t.vx) > 25) {
      t.dustTimer = 0.09;
      state.particles.push({
        x: t.x - Math.sign(t.vx) * 24,
        y: t.y - 2,
        vx: -t.vx * 0.2 + (Math.random() - 0.5) * 18,
        vy: -10 - Math.random() * 14,
        size: 4 + Math.random() * 3,
        color: '#a8a29e',
        life: 0.42,
        maxLife: 0.42
      });
    }

    t.smokeTimer -= dt;
    if (t.smokeTimer <= 0 && (t.hp < t.hpMax * 0.55 || t.comp.engine < 0.65)) {
      t.smokeTimer = 0.06;
      state.particles.push({
        x: t.x + (Math.random() - 0.5) * 20,
        y: t.y - 22,
        vx: (Math.random() - 0.5) * 16,
        vy: -24 - Math.random() * 22,
        size: 5 + Math.random() * 4,
        color: t.hp < t.hpMax * 0.28 ? '#ef4444' : '#334155',
        life: 0.68,
        maxLife: 0.68
      });
    }

    // Maintain radar lock & ACM auto-lock
    const rMode = getTankRadarMode(t);
    if (rMode === 'OFF') {
      t.radarTarget = null;
    } else if (rMode === 'ACM' && !t.radarTarget) {
      for (const other of state.tanks) {
        if (other === t || other.team === t.team || !other.alive) continue;
        const det = evaluateTankRadarDetection(t, other);
        if (det.detected) {
          t.radarTarget = other;
          if (t.isPlayer) audio.beep(1240, 0.07, 0.045, 'square');
          break;
        }
      }
    } else if (t.radarTarget) {
      const det = evaluateTankRadarDetection(t, t.radarTarget);
      if (!det.detected) {
        t.radarTarget = null;
        if (t.isPlayer) audio.beep(310, 0.08, 0.035, 'sawtooth');
      }
    }

    if (t.isPlayer) {
      updateTankRWR(t);
    }
  }

  pruneDestroyedTanks();
}

export function updateGroundTargets(dt) {
  const playerAir = state.playerPlane && state.playerPlane.alive && !state.playerPlane.abandoned ? state.playerPlane : null;

  for (const gt of state.groundTargets) {
    if (!gt.alive) continue;

    // Supply Convoy movement along rough terrain
    if (gt.moveSpeed > 0) {
      gt.x += gt.facing * gt.moveSpeed * dt;
      if (gt.x > 13400) gt.facing = -1;
      else if (gt.x < 3400) gt.facing = 1;
      gt.vx = gt.facing * gt.moveSpeed;
      gt.y = getGroundTerrainY(gt.x);
      gt.slope = getGroundSlope(gt.x);
    }

    // Anti-Air Guns (Convoy Escort AAA + Base AAA emplacements)
    if (gt.hasAA && playerAir && gt.team !== playerAir.team) {
      if (gt.aaCooldown > 0) gt.aaCooldown -= dt;
      const dist = Math.hypot(playerAir.x - gt.x, playerAir.y - gt.y);
      if (dist < 1750 && gt.aaCooldown <= 0) {
        fireGroundAAA(gt, playerAir);
      }
    }

    // Base Anti-Air SAM Launchers
    if (gt.hasSAM && playerAir && gt.team !== playerAir.team) {
      if (gt.samCooldown > 0) gt.samCooldown -= dt;
      const dist = Math.hypot(playerAir.x - gt.x, playerAir.y - gt.y);
      gt.radarTarget = dist < 4400 ? playerAir : null;
      if (dist > 750 && dist < 4100 && gt.samCooldown <= 0) {
        fireGroundSAM(gt, playerAir);
      }
    }
  }

  pruneDestroyedTanks();
}

export function updateGroundProjectiles(dt) {
  // 1. Explosive Tank Shells
  for (let i = state.shells.length - 1; i >= 0; i--) {
    const sh = state.shells[i];
    sh.life -= dt;
    sh.vy += TANK_SHELL_GRAVITY * dt;
    sh.x += sh.vx * dt;
    sh.y += sh.vy * dt;

    let directTank = null;
    let directTarget = null;
    let directAir = null;
    if (sh.isFlak || sh.isHyper) {
      for (const p of state.planes) {
        if (!p.alive || p.team === sh.team) continue;
        if (Math.hypot(p.x - sh.x, p.y - sh.y) < (sh.isFlak ? 58 : 42)) {
          directAir = p;
          applyDamage(p, sh.dmg * 1.4, sh.owner, sh.x, sh.y, 'AA PROX-FLAK');
          break;
        }
      }
      if (!directAir) {
        for (const h of state.helicopters) {
          if (!h.alive || h.team === sh.team) continue;
          if (Math.hypot(h.x - sh.x, h.y - sh.y) < 58) {
            directAir = h;
            h.hp -= sh.dmg * 1.4;
            break;
          }
        }
      }
    }
    if (!directAir) {
      for (const t of state.tanks) {
        if (!t.alive || t.team === sh.team) continue;
        if (Math.abs(t.x - sh.x) < t.hullW * 0.55 && sh.y >= t.y - t.hullH - 6 && sh.y <= t.y + 8) {
          directTank = t;
          break;
        }
      }
    }
    if (!directAir && !directTank) {
      for (const gt of state.groundTargets) {
        if (!gt.alive || gt.team === sh.team) continue;
        if (Math.abs(gt.x - sh.x) < gt.width * 0.55 && sh.y >= gt.y - gt.height - 4 && sh.y <= gt.y + 8) {
          directTarget = gt;
          break;
        }
      }
    }

    const gy = getGroundTerrainY(sh.x);
    const hitGround = sh.y >= gy;
    if (directAir || directTank || directTarget || hitGround || sh.life <= 0 || sh.x < 0 || sh.x > GROUND_WORLD_W) {
      const impY = hitGround ? gy : sh.y;
      if (sh.isArtillery) {
        spawnArtilleryExplosion(sh.x, impY - 4, sh.splash || 200);
      } else {
        spawnExplosion(sh.x, impY - 4, Boolean(directAir || directTank || directTarget || sh.isHyper));
      }
      const label = sh.isHyper ? 'HYPER RAIL-HE' : (sh.isArtillery ? 'ARTILLERY HE' : (sh.isFlak ? 'AA FLAK' : 'HE SHELL'));
      const splashMult = sh.isArtillery ? 0.9 : 0.72;

      for (const t of state.tanks) {
        if (!t.alive || t.team === sh.team) continue;
        const dist = Math.hypot(t.x - sh.x, (t.y - 14) - impY);
        if (t === directTank) {
          applyTankDamage(t, sh.dmg, sh.owner, sh.x, impY, label);
        } else if (dist < sh.splash) {
          applyTankDamage(t, sh.dmg * splashMult * (1 - dist / sh.splash), sh.owner, sh.x, impY, label);
        }
      }
      for (const gt of state.groundTargets) {
        if (!gt.alive || gt.team === sh.team) continue;
        const dist = Math.hypot(gt.x - sh.x, (gt.y - 14) - impY);
        if (gt === directTarget) {
          applyGroundTargetDamage(gt, sh.dmg, sh.owner, sh.x, impY, label);
        } else if (dist < sh.splash) {
          applyGroundTargetDamage(gt, sh.dmg * splashMult * (1 - dist / sh.splash), sh.owner, sh.x, impY, label);
        }
      }
      if (sh.isArtillery && state.ships.length > 0) {
        for (const s of state.ships) {
          if (!s.alive || s.team === sh.team || s.isSubmerged) continue;
          const dist = Math.hypot(s.x - sh.x, (s.y - 14) - impY);
          if (dist < sh.splash) {
            applyShipDamage(s, sh.dmg * splashMult * (1 - dist / sh.splash), sh.owner, sh.x, impY, label);
          }
        }
      }
      state.shells.splice(i, 1);
    }
  }

  // 2. Ground Strike Bombs — Laser-Guided Bombs (LGB) steer directly onto designated targets!
  for (let i = state.bombs.length - 1; i >= 0; i--) {
    const bm = state.bombs[i];
    bm.life -= dt;
    bm.vy += 290 * dt;

    if (bm.isLaserGuided) {
      if (!bm.laserTarget || !bm.laserTarget.alive) {
        let best = null;
        let bestD = 900;
        for (const gt of state.groundTargets) {
          if (!gt.alive || gt.team === bm.team) continue;
          const d = Math.abs(gt.x - bm.x);
          if (d < bestD) { bestD = d; best = gt; }
        }
        if (!best) {
          for (const t of state.tanks) {
            if (!t.alive || t.team === bm.team) continue;
            const d = Math.abs(t.x - bm.x);
            if (d < bestD) { bestD = d; best = t; }
          }
        }
        bm.laserTarget = best;
      }
      if (bm.laserTarget && bm.laserTarget.alive) {
        const dyRem = Math.max(12, (bm.laserTarget.y - 10) - bm.y);
        const tRem = clamp((-bm.vy + Math.sqrt(Math.max(0, bm.vy * bm.vy + 2 * 290 * dyRem))) / 290, 0.08, 6.0);
        const targetLeadX = bm.laserTarget.x + (bm.laserTarget.vx || 0) * tRem;
        const desiredVx = clamp((targetLeadX - bm.x) / tRem, -460, 460);
        bm.vx += (desiredVx - bm.vx) * Math.min(1, 5.5 * dt);
      }
    }

    bm.x += bm.vx * dt;
    bm.y += bm.vy * dt;

    let hitObj = null;
    for (const gt of state.groundTargets) {
      if (!gt.alive || gt.team === bm.team) continue;
      if (Math.abs(gt.x - bm.x) < gt.width * 0.62 && bm.y >= gt.y - gt.height - 6 && bm.y <= gt.y + 10) {
        hitObj = gt;
        break;
      }
    }

    const gy = getGroundTerrainY(bm.x);
    const hitGround = bm.y >= gy;
    if (hitObj || hitGround || bm.life <= 0 || bm.x < 0 || bm.x > WORLD_W) {
      const impY = hitGround ? gy : bm.y;
      spawnExplosion(bm.x, impY - 8, true);

      for (const gt of state.groundTargets) {
        if (!gt.alive || gt.team === bm.team) continue;
        const dist = Math.hypot(gt.x - bm.x, (gt.y - 12) - impY);
        if (gt === hitObj) {
          applyGroundTargetDamage(gt, bm.dmg, bm.owner, bm.x, impY, 'STRIKE BOMB');
        } else if (dist < bm.splash) {
          applyGroundTargetDamage(gt, bm.dmg * 0.85 * (1 - dist / bm.splash), bm.owner, bm.x, impY, 'STRIKE BOMB');
        }
      }
      for (const t of state.tanks) {
        if (!t.alive || t.team === bm.team) continue;
        const dist = Math.hypot(t.x - bm.x, (t.y - 14) - impY);
        if (dist < bm.splash) {
          applyTankDamage(t, bm.dmg * 0.85 * (1 - dist / bm.splash), bm.owner, bm.x, impY, 'STRIKE BOMB');
        }
      }
      state.bombs.splice(i, 1);
    }
  }

  pruneDestroyedTanks();
}
