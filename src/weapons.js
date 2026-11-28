// Weapons firing: cannon, AIM-9P IR, AIM-7B SARH, OP salvos, flares/chaff, and pilot ejection.
import { SUN_POS, wrapAngle } from './constants.js';
import { audio } from './audio.js';
import { state, pushEventToast } from './state.js';
import { getRadarMode } from './entities.js';
import { updateIRSeeker } from './avionics.js';
import { dropBomberBomb, fireBomberASM, dropBomberTorpedo } from './seaEntities.js';

export function fireCannon(p) {
  if (!p.alive || p.abandoned || p.gunAmmo <= 0 || p.gunCooldown > 0) return;

  if (p.isPlayer && p.isOverpowered) {
    p.gunAmmo = 9999;
    p.gunCooldown = 0.034;
    const muzzleX = p.x + Math.cos(p.angle) * 28;
    const muzzleY = p.y + Math.sin(p.angle) * 28;
    const offsets = [-0.055, -0.027, 0, 0.027, 0.055];
    const bulletSpeed = 1750;

    for (let k = 0; k < offsets.length; k++) {
      const ang = p.angle + offsets[k] + (Math.random() - 0.5) * 0.01;
      state.bullets.push({
        team: p.team,
        owner: p,
        x: muzzleX,
        y: muzzleY,
        vx: p.vx * 0.35 + Math.cos(ang) * bulletSpeed,
        vy: p.vy * 0.35 + Math.sin(ang) * bulletSpeed,
        life: 2.2,
        dmg: 58,
        isHyper: true
      });
    }

    state.particles.push({
      x: muzzleX,
      y: muzzleY,
      vx: p.vx,
      vy: p.vy,
      size: 9,
      color: '#38bdf8',
      life: 0.06,
      maxLife: 0.06
    });

    if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 950)) {
      audio.playCannon();
    }
    return;
  }

  // Iconic A-10C Warthog 30mm GAU-8 Avenger BRRRT burst!
  if (p.def && p.def.isWarthog) {
    p.gunAmmo = Math.max(0, p.gunAmmo - 3);
    p.gunCooldown = 0.045;
    const muzzleX = p.x + Math.cos(p.angle) * 28;
    const muzzleY = p.y + Math.sin(p.angle) * 28;
    for (let k = -1; k <= 1; k++) {
      const ang = p.angle + k * 0.02 + (Math.random() - 0.5) * 0.015;
      state.bullets.push({
        team: p.team,
        owner: p,
        x: muzzleX,
        y: muzzleY,
        vx: p.vx * 0.35 + Math.cos(ang) * 1240,
        vy: p.vy * 0.35 + Math.sin(ang) * 1240,
        life: 1.8,
        dmg: 22,
        isHyper: false
      });
    }
    if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 1200)) {
      audio.playCannon();
    }
    return;
  }

  // F-35X Sea Hawk High-Velocity Heavy 25mm Autocannon!
  if (p.def && p.def.hasHeavyCannon) {
    p.gunAmmo = Math.max(0, p.gunAmmo - 2);
    p.gunCooldown = 0.055;
    const muzzleX = p.x + Math.cos(p.angle) * 28;
    const muzzleY = p.y + Math.sin(p.angle) * 28;
    for (let k = -0.5; k <= 0.5; k += 1) {
      const ang = p.angle + k * 0.016 + (Math.random() - 0.5) * 0.01;
      state.bullets.push({
        team: p.team,
        owner: p,
        x: muzzleX,
        y: muzzleY,
        vx: p.vx * 0.35 + Math.cos(ang) * 1380,
        vy: p.vy * 0.35 + Math.sin(ang) * 1380,
        life: 1.75,
        dmg: 24,
        isHyper: false
      });
    }
    state.particles.push({
      x: muzzleX,
      y: muzzleY,
      vx: p.vx,
      vy: p.vy,
      size: 7,
      color: '#38bdf8',
      life: 0.06,
      maxLife: 0.06
    });
    if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 1100)) {
      audio.playCannon();
    }
    return;
  }

  // PBY-X Seaplane Twin Wing-Mounted Dual Cannons!
  if (p.def && p.def.isDualCannon) {
    p.gunAmmo = Math.max(0, p.gunAmmo - 2);
    p.gunCooldown = 0.072;
    const perpX = -Math.sin(p.angle) * 8;
    const perpY = Math.cos(p.angle) * 8;
    const baseX = p.x + Math.cos(p.angle) * 24;
    const baseY = p.y + Math.sin(p.angle) * 24;
    for (const side of [-1, 1]) {
      const ang = p.angle + (Math.random() - 0.5) * 0.022;
      state.bullets.push({
        team: p.team,
        owner: p,
        x: baseX + perpX * side,
        y: baseY + perpY * side,
        vx: p.vx * 0.35 + Math.cos(ang) * 1100,
        vy: p.vy * 0.35 + Math.sin(ang) * 1100,
        life: 1.5,
        dmg: 15,
        isHyper: false
      });
    }
    state.particles.push({
      x: baseX,
      y: baseY,
      vx: p.vx,
      vy: p.vy,
      size: 7,
      color: '#fde047',
      life: 0.06,
      maxLife: 0.06
    });
    if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 1000)) {
      audio.playCannon();
    }
    return;
  }

  p.gunAmmo--;
  p.gunCooldown = 0.075;

  const spread = (Math.random() - 0.5) * 0.035;
  const ang = p.angle + spread;
  const muzzleX = p.x + Math.cos(p.angle) * 26;
  const muzzleY = p.y + Math.sin(p.angle) * 26;
  const bulletSpeed = 980;

  state.bullets.push({
    team: p.team,
    owner: p,
    x: muzzleX,
    y: muzzleY,
    vx: p.vx * 0.35 + Math.cos(ang) * bulletSpeed,
    vy: p.vy * 0.35 + Math.sin(ang) * bulletSpeed,
    life: 1.35,
    dmg: 11,
    isHyper: false
  });

  state.particles.push({
    x: muzzleX,
    y: muzzleY,
    vx: p.vx,
    vy: p.vy,
    size: 6,
    color: '#fef08a',
    life: 0.06,
    maxLife: 0.06
  });

  if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 950)) {
    audio.playCannon();
  }
}

export function fireMissile(p, forcedType = null) {
  if (!p || !p.alive || p.abandoned || p.onGround) return false;
  const type = forcedType || p.activeWeapon;
  if (type === 'BOMB') {
    return dropBomberBomb(p);
  }
  if (type === 'ASM') {
    return fireBomberASM(p);
  }
  if (type === 'TORP') {
    return dropBomberTorpedo(p);
  }
  if (p.mslCooldown > 0) return false;

  if (p.isPlayer && p.isOverpowered) {
    if (type === 'IR') {
      const prevWep = p.activeWeapon;
      p.activeWeapon = 'IR';
      updateIRSeeker(p);
      p.activeWeapon = prevWep;

      const hostiles = state.planes
        .filter((o) => o !== p && o.team !== p.team && o.alive && !o.abandoned)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));

      const primaryTarget = p.irLockedTarget || hostiles[0] || null;
      if (!primaryTarget) {
        pushEventToast('NO BANDITS IN SKY YET!', 'text-amber-300 border-amber-400');
        return false;
      }

      p.irAmmo = 99;
      p.mslCooldown = 0.18;
      const fan = [-0.21, -0.07, 0.07, 0.21];
      for (let s = 0; s < fan.length; s++) {
        const assignedTarget = hostiles[s % hostiles.length] || primaryTarget;
        const launchAng = wrapAngle(p.angle + fan[s]);
        state.missiles.push({
          id: state.nextEntityId++,
          type: 'IR',
          isHyper: true,
          activeRadar: false,
          team: p.team,
          shooter: p,
          target: assignedTarget,
          x: p.x + Math.cos(launchAng) * 22,
          y: p.y + Math.sin(launchAng) * 22 + (s - 1.5) * 4,
          vx: p.vx + Math.cos(launchAng) * 280,
          vy: p.vy + Math.sin(launchAng) * 280,
          angle: launchAng,
          speed: Math.max(p.speed + 350, 820),
          maxSpeed: 1560,
          accel: 1080,
          turnRate: 10.5,
          life: 11.5,
          lostLock: false,
          smokeAcc: 0
        });
      }
      audio.playMissileLaunch(false);
      pushEventToast('⚡ 4x HYPER AIM-9X SWARM UNLEASHED! ⚡', 'text-yellow-300 border-yellow-400');
      return true;
    } else {
      const hostiles = state.planes
        .filter((o) => o !== p && o.team !== p.team && o.alive && !o.abandoned)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));

      if (!p.radarTarget || !p.radarTarget.alive) {
        p.radarTarget = hostiles[0] || null;
      }
      if (!p.radarTarget && hostiles.length === 0) {
        pushEventToast('NO RADAR TARGETS IN AIRSPACE!', 'text-emerald-300 border-emerald-400');
        return false;
      }

      p.sarhAmmo = 99;
      p.mslCooldown = 0.2;
      const fan = [-0.18, -0.06, 0.06, 0.18];
      for (let s = 0; s < fan.length; s++) {
        const assignedTarget = hostiles[s % hostiles.length] || p.radarTarget;
        const launchAng = wrapAngle(p.angle + fan[s]);
        state.missiles.push({
          id: state.nextEntityId++,
          type: 'SARH',
          isHyper: true,
          activeRadar: true,
          team: p.team,
          shooter: p,
          target: assignedTarget,
          x: p.x + Math.cos(launchAng) * 24,
          y: p.y + Math.sin(launchAng) * 24 + (s - 1.5) * 4,
          vx: p.vx + Math.cos(launchAng) * 340,
          vy: p.vy + Math.sin(launchAng) * 340,
          angle: launchAng,
          speed: Math.max(p.speed + 380, 900),
          maxSpeed: 1750,
          accel: 1200,
          turnRate: 9.2,
          life: 14.5,
          lostLock: false,
          smokeAcc: 0
        });
      }
      audio.playMissileLaunch(true);
      pushEventToast('⚡ FOX-3! 4x AIM-54X ACTIVE HYPER-MISSILES AWAY! ⚡', 'text-emerald-300 border-emerald-400');
      return true;
    }
  }

  if (type === 'IR') {
    if (p.irAmmo <= 0) {
      if (p.isPlayer) {
        audio.beep(210, 0.09, 0.04, 'sawtooth');
        pushEventToast('OUT OF AIM-9P IR MISSILES!', 'text-rose-300 border-rose-400');
      }
      return false;
    }
    const prevWep = p.activeWeapon;
    p.activeWeapon = 'IR';
    updateIRSeeker(p);
    p.activeWeapon = prevWep;

    const target = p.irSunGlare ? { isSun: true, x: SUN_POS.x, y: SUN_POS.y, vx: 0, vy: 0, alive: true } : p.irLockedTarget;
    if (!target && p.isPlayer) {
      audio.beep(240, 0.09, 0.04, 'sawtooth');
      pushEventToast('NO IR HEAT TONE — AIM AT ENEMY TAIL!', 'text-amber-300 border-amber-400');
      return false;
    }

    p.irAmmo--;
    p.mslCooldown = 0.55;
    state.missiles.push({
      id: state.nextEntityId++,
      type: 'IR',
      team: p.team,
      shooter: p,
      target,
      x: p.x + Math.cos(p.angle) * 20,
      y: p.y + Math.sin(p.angle) * 20 + 4,
      vx: p.vx + Math.cos(p.angle) * 180,
      vy: p.vy + Math.sin(p.angle) * 180,
      angle: p.angle,
      speed: Math.max(p.speed + 220, 620),
      maxSpeed: 880,
      accel: 460,
      turnRate: 4.4,
      life: 6.5,
      lostLock: false,
      smokeAcc: 0
    });

    if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 1500)) {
      audio.playMissileLaunch(false);
    }
    if (p.isPlayer) {
      pushEventToast(p.irSunGlare ? 'FOX-2! WARNING: SUN GLARE LOCK!' : 'FOX-2! AIM-9P IR AWAY!', 'text-amber-300 border-amber-400');
    }
    return true;
  }

  if (type === 'SARH') {
    if (p.sarhAmmo <= 0) {
      if (p.isPlayer) {
        audio.beep(210, 0.09, 0.04, 'sawtooth');
        pushEventToast('NO AIM-7B SARH MISSILES EQUIPPED!', 'text-rose-300 border-rose-400');
      }
      return false;
    }
    if (!p.radarTarget || !p.radarTarget.alive) {
      if (p.isPlayer) {
        audio.beep(240, 0.09, 0.04, 'sawtooth');
        pushEventToast('SARH REQUIRES RADAR STT LOCK [PRESS R]!', 'text-emerald-300 border-emerald-400');
      }
      return false;
    }

    p.sarhAmmo--;
    p.mslCooldown = 0.65;
    state.missiles.push({
      id: state.nextEntityId++,
      type: 'SARH',
      team: p.team,
      shooter: p,
      target: p.radarTarget,
      x: p.x + Math.cos(p.angle) * 22,
      y: p.y + Math.sin(p.angle) * 22 + 5,
      vx: p.vx + Math.cos(p.angle) * 210,
      vy: p.vy + Math.sin(p.angle) * 210,
      angle: p.angle,
      speed: Math.max(p.speed + 260, 690),
      maxSpeed: 1040,
      accel: 540,
      turnRate: 3.65,
      life: 11.0,
      lostLock: false,
      smokeAcc: 0
    });

    if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 1800)) {
      audio.playMissileLaunch(true);
    }
    if (p.isPlayer) {
      pushEventToast('FOX-1! AIM-7B SPARROW LAUNCHED!', 'text-emerald-300 border-emerald-400');
    }
    return true;
  }
  return false;
}

export function deployCountermeasures(p) {
  if (!p || !p.alive || p.abandoned || p.cmAmmo <= 0 || p.cmCooldown > 0) return;

  const burstCount = p.isOverpowered ? 5 : 1;
  if (p.isOverpowered) {
    p.cmAmmo = 99;
    p.cmCooldown = 0.14;
  } else {
    p.cmAmmo--;
    p.cmCooldown = 0.28;
  }

  for (let b = 0; b < burstCount; b++) {
    const spread = burstCount > 1 ? (b - 2) * 0.35 : (Math.random() - 0.5) * 0.5;
    const backAng = p.angle + Math.PI + spread;
    state.countermeasures.push({
      type: 'flare',
      team: p.team,
      owner: p,
      x: p.x + Math.cos(backAng) * 14,
      y: p.y + Math.sin(backAng) * 14,
      vx: p.vx * 0.55 + Math.cos(backAng) * (90 + b * 18),
      vy: p.vy * 0.55 + Math.sin(backAng) * (90 + b * 18) - 35,
      life: 3.2,
      maxLife: 3.2,
      alive: true
    });

    state.countermeasures.push({
      type: 'chaff',
      team: p.team,
      owner: p,
      x: p.x + Math.cos(backAng) * 18,
      y: p.y + Math.sin(backAng) * 18,
      vx: p.vx * 0.25 + (Math.random() - 0.5) * 35,
      vy: 18 + Math.random() * 14,
      radius: p.isOverpowered ? 38 : 26,
      life: 4.6,
      maxLife: 4.6,
      alive: true
    });
  }

  if (p.isOverpowered) {
    for (const m of state.missiles) {
      if (m.team !== p.team && m.target === p) m.lostLock = true;
    }
  }

  if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 1100)) {
    audio.playFlarePop();
  }

  for (const enemy of state.planes) {
    if (enemy.team === p.team || !enemy.alive) continue;
    if (enemy.radarTarget === p) {
      const emode = getRadarMode(enemy);
      const breakChance = emode === 'PD' ? 0.12 : 0.62;
      if (Math.random() < breakChance) {
        enemy.radarTarget = null;
      }
    }
  }
  // Also disrupt locking enemy warship radars in Sea Bomber mode
  if (state.theater === 'SEA') {
    for (const ship of state.ships) {
      if (ship.team === p.team || !ship.alive) continue;
      if (ship.radarTarget === p && Math.random() < 0.65) {
        ship.radarTarget = null;
      }
    }
  }
}

export function ejectPilot(p) {
  if (!p || !p.alive || p.abandoned) return;
  p.abandoned = true;
  p.radarTarget = null;

  const pilot = {
    id: state.nextEntityId++,
    team: p.team,
    isPlayer: p.isPlayer,
    planeDefId: p.def.id,
    isCarrierPilot: Boolean(state.theater === 'SEA' && p.isBomber),
    x: p.x,
    y: p.y - 10,
    vx: p.vx * 0.45,
    vy: -225,
    chuteOpen: false,
    chuteTimer: 0.28,
    onGround: false,
    alive: true,
    animPhase: 0
  };
  state.pilots.push(pilot);

  if (p.isPlayer) {
    state.playerPilot = pilot;
    pushEventToast(
      pilot.isCarrierPilot
        ? 'EJECTED! SPLASH DOWN & SWIM TO BLUE CARRIER ([ENTER] RESCUE)!'
        : 'EJECTED! LAND & SPRINT TO BLUE BARN!',
      'text-amber-300 border-amber-400'
    );
  }
  if (state.gameState === 'PLAYING' && (p.isPlayer || Math.hypot(p.x - state.cam.x, p.y - state.cam.y) < 1300)) {
    audio.playEject();
  }

  for (let i = 0; i < 12; i++) {
    state.particles.push({
      x: p.x,
      y: p.y,
      vx: p.vx * 0.3 + (Math.random() - 0.5) * 120,
      vy: -80 - Math.random() * 140,
      size: 5 + Math.random() * 4,
      color: i % 2 === 0 ? '#f8fafc' : '#fb923c',
      life: 0.45 + Math.random() * 0.3,
      maxLife: 0.75
    });
  }
}
