/** Test page for the WebGL renderer (loaded only with the --render-test flag; used by e2e/render.spec.ts). */
import type { BlendMode } from '../core/model';
import { createImage, setPixel, type RgbaImage } from '../io/image';
import { clipTransform } from '../render/camera';
import { PLACEHOLDER_TINT, type DrawCommand } from '../render/draw-list';
import { GlRenderer } from '../render/gl-renderer';

const canvas = document.querySelector('canvas')!;
const renderer = new GlRenderer(canvas);
renderer.resize(64, 64, 1);

const solid = (rgba: number[]): RgbaImage => {
  const img = createImage(2, 2);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) setPixel(img, x, y, rgba);
  return img;
};

/** A quad over the whole 64×64 view (camera at the origin, zoom 1). */
const quad = (texture: string | null, tint: readonly number[], blend: BlendMode = 'normal'): DrawCommand => {
  const [r, g, b, a] = tint;
  const v = [[-32, -32, 0, 1], [32, -32, 1, 1], [32, 32, 1, 0], [-32, 32, 0, 0]].flatMap(p => [...p, r, g, b, a]);
  return { texture, blend, vertices: new Float32Array(v), indices: new Uint16Array([0, 1, 2, 2, 3, 0]) };
};

const clip = clipTransform({ x: 0, y: 0, zoom: 1 }, { width: 64, height: 64 });
const black = [0, 0, 0] as const;

(window as any).__renderTest = {
  draw(kind: string): unknown {
    switch (kind) {
      case 'normal':
        renderer.setTextures(new Map([['red', solid([255, 0, 0, 255])]]));
        renderer.render([quad('red', [1, 1, 1, 1])], clip, black);
        return null;
      case 'tint':
        renderer.setTextures(new Map([['white', solid([255, 255, 255, 255])]]));
        renderer.render([quad('white', [0.5, 0.5, 0.5, 0.5])], clip, black);
        return null;
      case 'additive':
        renderer.setTextures(new Map([['red', solid([255, 0, 0, 255])]]));
        renderer.render([quad('red', [0.5, 0, 0, 0.5], 'additive'), quad('red', [0.5, 0, 0, 0.5], 'additive')], clip, black);
        return null;
      case 'placeholder':
        renderer.render([quad(null, PLACEHOLDER_TINT)], clip, black);
        return null;
      case 'swap':
        renderer.setTextures(new Map([['a', solid([1, 1, 1, 255])], ['b', solid([1, 1, 1, 255])], ['c', solid([1, 1, 1, 255])]]));
        renderer.setTextures(new Map([['a', solid([1, 1, 1, 255])]]));
        return renderer.textureCount();
      case 'dpr': {
        renderer.resize(64, 64, 2);
        const size = [canvas.width, canvas.height];
        renderer.resize(64, 64, 1);
        return size;
      }
      default:
        throw new Error(`unknown case ${kind}`);
    }
  },
};
