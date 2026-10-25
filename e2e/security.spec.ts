import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';

test('the window cannot be navigated away from the app or open new windows', async () => {
  const { app, page } = await launchApp();
  const before = page.url();
  expect(await page.evaluate(() => window.open('https://example.com/') === null)).toBe(true);
  await page.evaluate(() => { location.href = 'https://example.com/'; });
  await page.waitForTimeout(1000);
  expect(page.url()).toBe(before);
  expect(app.windows()).toHaveLength(1);
  await app.close();
});
