import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, writeHeroFixture } from './fixtures';

const state = (page: any) => page.evaluate(() => window.__boneworkDebug.state());
const posix = (p: string) => p.split(String.fromCharCode(92)).join('/');

test('opens from argv in a Vietnamese folder, plays, switches animation', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'bonework-')), 'thư mục thử'); mkdirSync(dir, { recursive: true });
  const json = writeHeroFixture(dir);
  const { app, page } = await launchApp([json]);
  await expect(page).toHaveTitle('hero — Bonework');
  expect(await state(page)).toMatchObject({ skin: 'default', animation: null, error: null, warnings: [] });
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  const s = await state(page);
  expect(s.animation).toBe('move'); expect(s.playing).toBe(true); expect(s.time).toBeGreaterThan(0.1);
  await app.close();
});

test('a broken file shows an error and the app keeps working', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  writeFileSync(join(dir, 'v4.json'), JSON.stringify({ skeleton: { spine: '4.1.20' }, bones: [{ name: 'root' }] }));
  const { app, page } = await launchApp([join(dir, 'v4.json')]);
  await expect(page.getByText('Spine 4.1.20 is not supported (3.6–3.8 only).')).toBeVisible();
  const ok = writeHeroFixture(dir);
  await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:open-file', p), posix(ok));
  await expect(page).toHaveTitle('hero — Bonework');
  expect((await state(page)).error).toBeNull();
  await app.close();
});

test('missing images are listed and drawn as placeholders; resize keeps rendering', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  const json = writeHeroFixture(dir, { withoutImage: 'b' });
  const { app, page } = await launchApp([json]);
  await expect(page.getByText("Missing image 'b'.")).toBeVisible();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 600));
  await page.waitForTimeout(200);
  expect((await page.evaluate(() => window.__boneworkDebug.frameStats())).frames).toBeGreaterThan(0);
  await app.close();
});

test('opening a second file resets playback and skin', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  const json = writeHeroFixture(dir);
  const { app, page } = await launchApp([json]);
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:open-file', p), posix(json));
  await expect.poll(async () => (await state(page)).animation).toBeNull();
  expect(await state(page)).toMatchObject({ playing: false, time: 0, skin: 'default' });
  await app.close();
});
