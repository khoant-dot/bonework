import { describe, expect, it } from 'vitest';
import { PARTICLE_PRESETS } from '../../src/core/particles';
import { PARTICLE_SPRITES, particleSprite, spriteOfImage } from '../../src/io/particle-sprites';
import { decodePng, encodePng } from '../../src/io/png';

describe('the built-in particle images', () => {
  it('are white shapes that fade to nothing at their edge', () => {
    for (const kind of Object.keys(PARTICLE_SPRITES) as (keyof typeof PARTICLE_SPRITES)[]) {
      const image = particleSprite(kind), alpha = (x: number, y: number) => image.data[(y * image.width + x) * 4 + 3];
      expect(image.data.length, kind).toBe(image.width * image.height * 4);
      for (let i = 0; i < image.data.length; i += 4) expect([image.data[i], image.data[i + 1], image.data[i + 2]]).toEqual([255, 255, 255]);
      let strongest = 0;
      for (let i = 3; i < image.data.length; i += 4) strongest = Math.max(strongest, image.data[i]);
      expect(strongest, kind).toBeGreaterThan(150);
      for (let x = 0; x < image.width; x++) { expect(alpha(x, 0), kind).toBeLessThan(40); expect(alpha(x, image.height - 1), kind).toBeLessThan(40); }
      for (let y = 0; y < image.height; y++) expect(alpha(0, y), kind).toBeLessThan(40);
      expect(particleSprite(kind).data).toEqual(image.data);
      expect(decodePng(encodePng(image)).data).toEqual(image.data);
    }
  });

  it('are found again by the name of their image, and every preset names one', () => {
    expect(spriteOfImage('particle-spark')).toBe('spark');
    expect(spriteOfImage('hero/arm')).toBeNull();
    for (const preset of Object.values(PARTICLE_PRESETS)) expect(spriteOfImage(PARTICLE_SPRITES[preset.sprite].image)).toBe(preset.sprite);
  });
});
