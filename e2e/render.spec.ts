import { expect, test } from '@playwright/test';
import { getPixel } from '../src/io/image';
import { decodePng } from '../src/io/png';
import { launchApp } from './fixtures';

const centre = async (page: any) => {   // the shot is 64 × devicePixelRatio, so take the centre of its real size
  const img = decodePng(new Uint8Array(await page.locator('canvas').screenshot()));
  return getPixel(img, img.width >> 1, img.height >> 1);
};

test('webgl renderer blends and tints as specified', async () => {
  const { app, page } = await launchApp(['--render-test']);
  await page.waitForFunction(() => (window as any).__renderTest !== undefined);
  for (const [kind, want] of [['normal', [255, 0, 0]], ['tint', [128, 128, 128]], ['additive', [255, 0, 0]], ['placeholder', [153, 0, 153]]] as const) {
    await page.evaluate(k => (window as any).__renderTest.draw(k), kind);
    const [r, g, b] = await centre(page);
    expect(Math.abs(r - want[0]) <= 2 && Math.abs(g - want[1]) <= 2 && Math.abs(b - want[2]) <= 2, `${kind}: ${[r, g, b]}`).toBe(true);
  }
  expect(await page.evaluate(() => (window as any).__renderTest.draw('swap'))).toBe(1);
  expect(await page.evaluate(() => (window as any).__renderTest.draw('dpr'))).toEqual([128, 128]);
  await app.close();
});
