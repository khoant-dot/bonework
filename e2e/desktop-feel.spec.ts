import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, writeHeroFixture } from './fixtures';

test('desktop feel: title-bar toolbar, no page selection, and scrubbing a field label changes the value in one undo step', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-desktop-'));
  const json = writeHeroFixture(dir);
  const { app, page } = await launchApp([json]);
  try {
    expect(await page.locator('.toolbar').evaluate(el => getComputedStyle(el).getPropertyValue('-webkit-app-region'))).toBe('drag');
    expect(await page.locator('body').evaluate(el => getComputedStyle(el).userSelect)).toBe('none');
    await page.locator('.bone-list').getByRole('button', { name: 'body', exact: true }).click();
    const x = page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true });
    await expect(x).toHaveValue('10');
    // Drag the "Translate" label 25 px to the right: x goes up by 25 (step 1 per pixel).
    const label = page.locator('.transform-properties .tf-name').filter({ hasText: 'Translate' });
    const box = (await label.boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + 35, box.y + box.height / 2, { steps: 5 }); await page.mouse.up();
    await expect(x).toHaveValue('35');
    // Shift is ten times faster: 3 px move 30.
    await page.mouse.move(box.x + 10, box.y + box.height / 2); await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.mouse.move(box.x + 13, box.y + box.height / 2, { steps: 3 }); await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(x).toHaveValue('65');
    // Each drag is one undo step.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(x).toHaveValue('35');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(x).toHaveValue('10');
    // A plain click on the label does not change anything.
    await label.click();
    await expect(x).toHaveValue('10');
  } finally { await app.close(); }
});
