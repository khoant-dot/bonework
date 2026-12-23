/** The particle images Bonework can draw itself, so that an emitter works before any PNG was imported. */
import type { ParticleSprite } from '../core/particles';
import type { RgbaImage } from './image';

export const PARTICLE_SPRITES: Record<ParticleSprite, { label: string; image: string }> = {
  dot: { label: 'Soft dot', image: 'particle-dot' },
  spark: { label: 'Spark', image: 'particle-spark' },
  smoke: { label: 'Smoke', image: 'particle-smoke' },
  streak: { label: 'Streak', image: 'particle-streak' },
};

/** The built-in sprite an image name stands for, if any. */
export function spriteOfImage(name: string): ParticleSprite | null {
  return (Object.keys(PARTICLE_SPRITES) as ParticleSprite[]).find(kind => PARTICLE_SPRITES[kind].image === name) ?? null;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** A number from 0 to 1 that is always the same for the same cell. */
function cell(x: number, y: number): number {
  let h = Math.imul(x, 0x27D4EB2D) ^ Math.imul(y, 0x165667B1);
  h = Math.imul(h ^ (h >>> 15), 0x85EBCA6B);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
/** Soft clouds: the cells above, blended. */
function cloud(x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const top = cell(x0, y0) + (cell(x0 + 1, y0) - cell(x0, y0)) * sx, bottom = cell(x0, y0 + 1) + (cell(x0 + 1, y0 + 1) - cell(x0, y0 + 1)) * sx;
  return top + (bottom - top) * sy;
}

/** White everywhere; the shape is in the alpha. `shape` gets x and y from -1 to 1. */
function draw(width: number, height: number, shape: (x: number, y: number) => number): RgbaImage {
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const x = (px + 0.5) / width * 2 - 1, y = (py + 0.5) / height * 2 - 1;
    data[(py * width + px) * 4 + 3] = Math.round(clamp01(shape(x, y)) * 255);
  }
  return { width, height, data };
}

export function particleSprite(kind: ParticleSprite): RgbaImage {
  if (kind === 'dot') return draw(48, 48, (x, y) => { const rest = clamp01(1 - Math.hypot(x, y)); return rest * rest * (3 - 2 * rest); });
  if (kind === 'spark') return draw(64, 64, (x, y) => {
    const rest = clamp01(1 - Math.hypot(x, y)), ax = Math.abs(x), ay = Math.abs(y);
    const ray = Math.max(Math.exp(-ay * 16) * (1 - ax) ** 2, Math.exp(-ax * 16) * (1 - ay) ** 2);
    return rest ** 4 * 1.4 + ray * clamp01(rest * 4);
  });
  if (kind === 'smoke') return draw(64, 64, (x, y) => {
    const rest = clamp01(1 - Math.hypot(x, y) * (0.85 + 0.3 * cloud(x * 2 + 9, y * 2 + 9)));
    return rest ** 1.4 * (0.6 + 0.4 * cloud(x * 3.5 + 20, y * 3.5 + 20));
  });
  // A streak points along x, its head to the right: an image that is aligned flies that way.
  return draw(48, 6, (x, y) => ((x + 1) / 2) ** 1.5 * clamp01(1 - Math.abs(x) ** 8) * (1 - y * y) ** 2);
}
