import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, writeHeroFixture } from './fixtures';

test('exports GIF, MP4 and MOV with the bundled encoder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-media-e2e-'));
  const input = writeHeroFixture(dir);
  const outputs = ['gif', 'mp4', 'mov'].map(format => join(dir, `render.${format}`));
  const { app, page } = await launchApp([input]);
  try {
    await app.evaluate(({ dialog }, paths) => {
      let next = 0;
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths[next++] }) as never;
    }, outputs);
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.screenshot({ path: 'work/ui-viewport.png' });
    for (const [i, format] of ['GIF', 'MP4', 'MOV'].entries()) {
      await page.locator('summary').filter({ hasText: 'Export' }).click();
      await page.getByRole('button', { name: `${format}…` }).click();
      await page.getByRole('spinbutton', { name: 'Export width' }).fill('64');
      await page.getByRole('spinbutton', { name: 'Export height' }).fill('64');
      await page.getByRole('spinbutton', { name: 'Export end frame' }).fill('2');
      await page.getByRole('button', { name: 'Choose location and export' }).click();
      await expect.poll(() => existsSync(outputs[i]), { timeout: 30000 }).toBe(true);
      await expect(page.locator('.notice')).toContainText(`as ${format}`);
      expect(readFileSync(outputs[i]).length).toBeGreaterThan(100);
    }
    expect(readFileSync(outputs[0]).subarray(0, 3).toString()).toBe('GIF');
    expect(readFileSync(outputs[1]).subarray(4, 8).toString()).toBe('ftyp');
    expect(readFileSync(outputs[2]).subarray(4, 8).toString()).toBe('ftyp');
  } finally { await app.close(); }
});
