import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';

test('frame stepping and Window panel toggles keep animation state', async () => {
  const { app, page } = await launchApp();
  try {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: '+ Animation' }).click();
    const frame = page.getByRole('spinbutton', { name: 'Frame' });
    await expect(frame).toHaveValue('0');
    await page.getByRole('button', { name: 'Next frame' }).click(); await expect(frame).toHaveValue('1');
    await page.getByRole('button', { name: 'Previous frame' }).click(); await expect(frame).toHaveValue('0');
    await expect(page.getByRole('button', { name: 'Previous frame' })).toBeDisabled();
    await page.locator('summary').filter({ hasText: 'Window' }).click();
    await page.getByRole('checkbox', { name: 'Dopesheet' }).uncheck();
    await page.getByRole('checkbox', { name: 'Graph' }).uncheck();
    await expect(page.locator('.dopesheet')).toHaveCount(0);
    await page.getByRole('button', { name: 'Next frame' }).click(); await expect(frame).toHaveValue('1');
    await page.getByRole('checkbox', { name: 'Dopesheet' }).check();
    await expect(page.locator('.dopesheet')).toBeVisible(); await expect(frame).toHaveValue('1');
  } finally { await app.close(); }
});
