import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { findSpineJsonFiles } from '../tests/helpers/find-skeletons';
import { launchApp } from './fixtures';

const roots = (process.env.BONEWORK_USER_FIXTURES ?? '').split(';').filter(Boolean);
const posix = (p: string) => p.split(String.fromCharCode(92)).join('/');

test.describe('studio files', () => {
  test.skip(roots.length === 0, 'set BONEWORK_USER_FIXTURES');
  test.setTimeout(20 * 60 * 1000);

  test('every studio file opens and every animation plays without errors', async () => {
    const files = findSpineJsonFiles(roots);
    expect(files.length).toBeGreaterThanOrEqual(34);
    const { app, page } = await launchApp();
    const consoleErrors: string[] = [];
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', e => consoleErrors.push(e.message));
    for (const file of files) {
      const path = posix(file);
      await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:open-file', p), path);
      await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path), { message: path }).toBe(path);
      expect((await page.evaluate(() => window.__boneworkDebug.state())).error, path).toBeNull();
      const names: string[] = Object.keys(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).animations ?? {});
      for (const name of names) {
        await page.locator('.list li').getByText(name, { exact: true }).click();
        await page.keyboard.press('Space');
        await page.waitForTimeout(300);
        await page.keyboard.press('Space');
        expect((await page.evaluate(() => window.__boneworkDebug.state())).animation, `${path} ${name}`).toBe(name);
      }
      expect(consoleErrors, path).toEqual([]);
    }
    await app.close();
  });

  test('character.json plays under 16 ms per frame at 1920×1080', async () => {
    const file = findSpineJsonFiles(roots).find(f => /[\/]character\.json$/.test(f));
    test.skip(!file, 'character.json not found');
    const { app, page } = await launchApp([file!]);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1920, 1080));
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug.state().path)).not.toBeNull();
    const json = JSON.parse(readFileSync(file!, 'utf8'));
    const durationOf = (a: any) => Math.max(0, ...JSON.stringify(a).match(/"time":\s*[\d.]+/g)?.map(t => Number(t.split(':')[1])) ?? [0]);
    const longest = Object.entries(json.animations).sort((a, b) => durationOf(b[1]) - durationOf(a[1]))[0][0];
    await page.locator('.list li').getByText(longest, { exact: true }).click();
    await page.keyboard.press('Space');
    await page.waitForTimeout(3000);
    const stats = await page.evaluate(() => window.__boneworkDebug.frameStats());
    console.log(`character.json ${longest}: ${JSON.stringify(stats)}`);
    expect(stats.frames).toBeGreaterThan(60);
    expect(stats.avgMs).toBeLessThan(16);
    await app.close();
  });
});
