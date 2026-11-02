import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';

test('app starts with an isolated renderer', async () => {
  const { app, page } = await launchApp();
  await expect(page).toHaveTitle('Bonework');
  await expect(page.getByText('Open a Spine .json, .spine or .bonework project')).toBeVisible();
  expect(await page.evaluate(() => typeof (window as any).require)).toBe('undefined');
  expect(await page.evaluate(() => typeof (window as any).process)).toBe('undefined');
  expect(await page.evaluate(() => window.bonework.platform)).toBe(process.platform);
  await app.close();
});
