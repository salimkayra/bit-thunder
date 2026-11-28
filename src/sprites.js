// Offscreen pixel-art aircraft, warship, and tank sprite compiler + cloud generator.
import { AIRCRAFT_DEFS, PALETTES, WORLD_W } from './constants.js';
import { ALL_SEA_VESSELS, BOMBER_DEFS, SHIP_PALETTES } from './seaConstants.js';
import { ALL_GROUND_DEFS, TANK_PALETTES } from './groundConstants.js';
import { HELI_DEFS, HELI_PALETTES } from './heliConstants.js';
import { A10_WARTHOG_DEF, SEAPLANE_DEF, SEAHAWK_PLANE_DEF } from './entities.js';

export const SPRITE_CACHE = {};
export const SHIP_SPRITE_CACHE = {};
export const TANK_SPRITE_CACHE = {};
export const HELI_SPRITE_CACHE = {};
export const CLOUDS = [];

export function disableCanvasSmoothing(ctx) {
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.webkitImageSmoothingEnabled = false;
}

function compileSpriteGrid(def, palettes, targetCache) {
  targetCache[def.id] = {};
  Object.keys(palettes).forEach((teamKey) => {
    const pal = palettes[teamKey];
    const rows = def.art.length;
    const cols = def.art[0].length;
    const c = document.createElement('canvas');
    c.width = cols;
    c.height = rows;
    const cx = c.getContext('2d');
    disableCanvasSmoothing(cx);
    for (let r = 0; r < rows; r++) {
      const line = def.art[r];
      for (let col = 0; col < cols; col++) {
        const ch = line[col];
        if (ch !== '.' && pal[ch]) {
          cx.fillStyle = pal[ch];
          cx.fillRect(col, r, 1, 1);
        }
      }
    }
    targetCache[def.id][teamKey] = c;
  });
}

export function compilePlaneSprites() {
  if (typeof document === 'undefined') return;
  AIRCRAFT_DEFS.forEach((def) => compileSpriteGrid(def, PALETTES, SPRITE_CACHE));
  BOMBER_DEFS.forEach((def) => compileSpriteGrid(def, PALETTES, SPRITE_CACHE));
  compileSpriteGrid(A10_WARTHOG_DEF, PALETTES, SPRITE_CACHE);
  compileSpriteGrid(SEAPLANE_DEF, PALETTES, SPRITE_CACHE);
  compileSpriteGrid(SEAHAWK_PLANE_DEF, PALETTES, SPRITE_CACHE);
  ALL_SEA_VESSELS.forEach((def) => compileSpriteGrid(def, SHIP_PALETTES, SHIP_SPRITE_CACHE));
  ALL_GROUND_DEFS.forEach((def) => compileSpriteGrid(def, TANK_PALETTES, TANK_SPRITE_CACHE));
  HELI_DEFS.forEach((def) => compileSpriteGrid(def, HELI_PALETTES, HELI_SPRITE_CACHE));
}

export function initClouds() {
  CLOUDS.length = 0;
  for (let i = 0; i < 76; i++) {
    CLOUDS.push({
      x: Math.random() * WORLD_W,
      y: 180 + Math.random() * 2450,
      w: 95 + Math.floor(Math.random() * 165),
      h: 24 + Math.floor(Math.random() * 32),
      speed: 8 + Math.random() * 16,
      layer: Math.random() < 0.5 ? 0 : 1
    });
  }
}
