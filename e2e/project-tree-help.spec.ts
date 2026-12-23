import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { launchApp, newConstraint, writeHeroFixture } from './fixtures';

const topics = [
  ['skins', 'Skins'], ['constraints', 'Constraints'], ['ik', 'IK'], ['transform', 'Transform'],
  ['path', 'Path'], ['events', 'Events'], ['particles', 'Particles'], ['attachments', 'Attachments'], ['mesh', 'Mesh'],
  ['weights', 'Weights'], ['dopesheet', 'Dopesheet'], ['graph', 'Graph'], ['export', 'Export'], ['bones', 'Bones'],
] as const;
const fixture = () => writeHeroFixture(mkdtempSync(join(tmpdir(), 'bonework-help-')));
const folder = (page: Page, name: string) => page.getByRole('region', { name: `${name} folder`, exact: true });
const properties = (page: Page) => page.getByRole('region', { name: 'Selected item properties', exact: true });

async function expectInsideViewport(page: Page, guide: Locator) {
  await expect.poll(async () => guide.evaluate(element => {
    const box = element.getBoundingClientRect();
    return box.left >= 7 && box.top >= 7 && box.right <= innerWidth - 7 && box.bottom <= innerHeight - 7;
  })).toBe(true);
}

test('project folders select one property editor and keep skins, constraints and events manageable', async () => {
  const { app, page } = await launchApp([fixture()]);
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(page.getByRole('tablist', { name: 'Sidebar sections', exact: true })).toHaveCount(0);
    for (const name of ['Draw Order', 'Skins', 'Constraints', 'Events']) await expect(folder(page, name)).toBeVisible();

    await folder(page, 'Skins').getByRole('button', { name: 'Skins', exact: true }).click();
    await expect(properties(page).getByRole('textbox', { name: 'Skin name', exact: true })).toBeDisabled();
    await folder(page, 'Skins').getByRole('button', { name: 'New skin', exact: true }).click();
    const skinName = properties(page).getByRole('textbox', { name: 'Skin name', exact: true });
    await expect(skinName).toBeEnabled();
    const created = await skinName.inputValue();
    await expect(folder(page, 'Skins').locator('.skin-list button[aria-pressed="true"]')).toHaveAttribute('title', created);
    await expect(page.getByLabel('Skin', { exact: true })).toHaveValue(created);
    await folder(page, 'Skins').getByRole('button', { name: 'Collapse Skins', exact: true }).click();
    await expect(folder(page, 'Skins').locator('.skin-list')).toHaveCount(0);
    await expect(skinName).toHaveValue(created);
    await folder(page, 'Skins').getByRole('button', { name: 'Expand Skins', exact: true }).click();
    await folder(page, 'Skins').locator('button[title="default"]').click();
    await expect(skinName).toBeDisabled();
    await page.screenshot({ path: test.info().outputPath('project-tree-skins-1366.png') });

    await page.locator('.bone-list').getByRole('button', { name: 'body', exact: true }).click();
    await newConstraint(page, 'IK');
    await properties(page).getByRole('combobox', { name: 'IK target', exact: true }).selectOption({ label: 'root' });
    await properties(page).getByRole('button', { name: '+ IK', exact: true }).click();
    await expect(folder(page, 'Constraints').getByRole('button', { name: 'Edit ik constraint ik', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(properties(page).locator('[data-constraint-kind="ik"]')).toHaveCount(1);
    await expect(properties(page).getByRole('button', { name: '+ IK', exact: true })).toHaveCount(0);
    await newConstraint(page, 'Transform');
    await expect(properties(page).locator('.ik-panel')).toHaveCount(0);
    await properties(page).getByRole('combobox', { name: 'Transform target', exact: true }).selectOption({ label: 'root' });
    await properties(page).getByRole('button', { name: '+ Transform', exact: true }).click();
    await expect(properties(page).locator('[data-constraint-kind="transform"]')).toHaveCount(1);
    await folder(page, 'Constraints').getByRole('button', { name: 'Edit ik constraint ik', exact: true }).click();
    await expect(properties(page).locator('[data-constraint-kind="ik"]')).toHaveCount(1);
    await expect(properties(page).locator('[data-constraint-kind="transform"]')).toHaveCount(0);
    await folder(page, 'Constraints').getByRole('button', { name: 'Move transform earlier', exact: true }).click();
    await expect(folder(page, 'Constraints').locator('.constraint-jump').first()).toHaveAccessibleName('Edit transform constraint transform');
    await expect(properties(page).locator('[data-constraint-kind="ik"]')).toHaveCount(1);
    await page.screenshot({ path: test.info().outputPath('project-tree-constraints-1366.png') });

    await folder(page, 'Events').getByRole('button', { name: '+ Event', exact: true }).click();
    await expect(properties(page).locator('.event-panel')).toBeVisible();
    await expect(properties(page).locator('.ik-panel')).toHaveCount(0);
    await properties(page).getByRole('textbox', { name: 'Event string', exact: true }).fill('footstep');
    await properties(page).getByRole('textbox', { name: 'Event string', exact: true }).press('Enter');
    await folder(page, 'Events').getByRole('button', { name: '+ Event', exact: true }).click();
    await expect(folder(page, 'Events').locator('.project-node')).toHaveCount(2);
    await expect(properties(page).getByRole('textbox', { name: 'Event string', exact: true })).toHaveValue('');
    await folder(page, 'Events').getByRole('button', { name: 'Edit event event', exact: true }).click();
    await expect(properties(page).getByRole('textbox', { name: 'Event string', exact: true })).toHaveValue('footstep');

    await folder(page, 'Draw Order').getByRole('button', { name: 'Draw Order', exact: true }).click();
    await folder(page, 'Draw Order').locator('.draw-order-slot').filter({ has: page.locator('span').filter({ hasText: /^a$/ }) }).click();
    await expect(properties(page).getByRole('heading', { name: 'Slot setup: a', exact: true })).toBeVisible();
    await expect(properties(page).locator('.event-panel')).toHaveCount(0);
    await expect(properties(page).locator('.skin-actions')).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath('project-tree-attachments-1366.png') });
  } finally { await app.close(); }
});

test('all fourteen contextual guides navigate steps and contain editor shortcuts with focus return', async () => {
  const { app, page } = await launchApp([fixture()]);
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await app.evaluate(({ ipcMain }) => {
      (globalThis as { guideSaveRequests?: number }).guideSaveRequests = 0;
      ipcMain.removeHandler('dialog:save');
      ipcMain.handle('dialog:save', () => { (globalThis as { guideSaveRequests?: number }).guideSaveRequests!++; return null; });
    });
    await folder(page, 'Events').getByRole('button', { name: '+ Event', exact: true }).click();
    await expect(folder(page, 'Events').getByRole('button', { name: 'Edit event event', exact: true })).toBeVisible();
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'body', exact: true }).click();
    const trigger = folder(page, 'Skins').getByRole('button', { name: 'Help: Skins', exact: true });
    await trigger.focus();
    await page.keyboard.press('Enter');
    let guide = page.getByRole('dialog', { name: 'Skins guide', exact: true });
    await expect(guide).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug?.state().playing)).toBe(false);
    for (const [topic, title] of topics) {
      await page.getByRole('combobox', { name: 'Guide topic', exact: true }).selectOption(topic);
      guide = page.getByRole('dialog', { name: `${title} guide`, exact: true });
      await expect(guide).toBeVisible();
      await expect(guide.getByRole('combobox', { name: 'Guide topic', exact: true }).locator('option')).toHaveCount(topics.length);
      for (let step = 1; step <= 4; step++) {
        await expect(guide.getByRole('status')).toHaveText(`Bước ${step} / 4`);
        await expect(guide.locator('.help-step h3')).not.toBeEmpty();
        await expect(guide.locator('.help-step p')).not.toBeEmpty();
        if (step < 4) await guide.getByRole('button', { name: 'Next step', exact: true }).click();
      }
      await expect(guide.getByRole('button', { name: 'Finish guide', exact: true })).toBeVisible();
      await guide.getByRole('button', { name: 'Previous step', exact: true }).click();
      await expect(guide.getByRole('status')).toHaveText('Bước 3 / 4');
    }
    await guide.focus();
    const activeTool = await page.locator('.tool-rail .tool-active').first().getAttribute('aria-label');
    for (const key of ['Enter', 'Space', 'r', 's', 'b', 'v', 'Control+z', 'Control+s']) await page.keyboard.press(key);
    await expect.poll(() => page.evaluate(() => window.__boneworkDebug?.state().playing)).toBe(false);
    await expect(page.locator('.tool-rail .tool-active').first()).toHaveAttribute('aria-label', activeTool!);
    await expect(folder(page, 'Events').getByRole('button', { name: 'Edit event event', exact: true })).toHaveCount(1);
    expect(await app.evaluate(() => (globalThis as { guideSaveRequests?: number }).guideSaveRequests)).toBe(0);
    await page.screenshot({ path: test.info().outputPath('guide-bones-1366.png') });
    await page.keyboard.press('Escape');
    await expect(guide).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await page.keyboard.press('Space');
    guide = page.getByRole('dialog', { name: 'Skins guide', exact: true });
    await expect(guide).toBeVisible();
    await folder(page, 'Events').getByRole('button', { name: 'Events', exact: true }).click();
    await expect(properties(page).locator('.event-panel')).toBeVisible();
    await expect(guide).toBeVisible(); // Nonmodal: editor remains usable while a guide is open.
    await guide.getByRole('button', { name: 'Close guide', exact: true }).click();
    await expect(trigger).toBeFocused();
  } finally { await app.close(); }
});

test('mini guide dragging and resize stay inside 1366 and 1024 viewports', async () => {
  const { app, page } = await launchApp([fixture()]);
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await folder(page, 'Skins').getByRole('button', { name: 'Help: Skins', exact: true }).click();
    const guide = page.getByRole('dialog', { name: 'Skins guide', exact: true });
    const handle = guide.getByRole('button', { name: 'Move guide', exact: true });
    await expectInsideViewport(page, guide);
    const dragTo = async (x: number, y: number) => {
      const box = (await handle.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down(); await page.mouse.move(x, y, { steps: 8 }); await page.mouse.up();
      await expectInsideViewport(page, guide);
    };
    await dragTo(-300, -300);
    await expect.poll(async () => { const box = (await guide.boundingBox())!; return { x: box.x, y: box.y }; }).toEqual({ x: 8, y: 8 });
    await handle.focus();
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(async () => { const box = (await guide.boundingBox())!; return { x: box.x, y: box.y }; }).toEqual({ x: 16, y: 40 });
    await dragTo(1700, 1100);
    await page.screenshot({ path: test.info().outputPath('guide-clamped-1366.png') });
    await page.setViewportSize({ width: 1024, height: 600 });
    await expectInsideViewport(page, guide);
    await page.screenshot({ path: test.info().outputPath('guide-clamped-1024.png') });
    await dragTo(-200, 1000);
    await guide.getByRole('combobox', { name: 'Guide topic', exact: true }).selectOption('weights');
    await expectInsideViewport(page, page.getByRole('dialog', { name: 'Weights guide', exact: true }));
    await page.screenshot({ path: test.info().outputPath('guide-weights-1024.png') });
  } finally { await app.close(); }
});

test('Export guide is interactive inside the modal and closes with its owner', async () => {
  const { app, page } = await launchApp([fixture()]);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator('summary').filter({ hasText: 'Export' }).click();
    await page.getByRole('button', { name: 'Spine JSON + atlas + images…', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Export', exact: true });
    const trigger = modal.getByRole('button', { name: 'Help: Export', exact: true });
    await trigger.click();
    const guide = page.getByRole('dialog', { name: 'Export guide', exact: true });
    await expect(guide).toBeVisible();
    expect(await guide.evaluate(element => element.parentElement?.tagName)).toBe('DIALOG');
    await guide.getByRole('button', { name: 'Next step', exact: true }).click();
    await expect(guide.getByRole('status')).toHaveText('Bước 2 / 4');
    await expectInsideViewport(page, guide);
    await page.screenshot({ path: test.info().outputPath('guide-export-modal-1366.png') });
    await page.keyboard.press('Escape');
    await expect(guide).toHaveCount(0);
    await expect(modal).toBeVisible();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(guide).toBeVisible();
    await modal.getByRole('button', { name: 'Close export', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await expect(guide).toHaveCount(0);
    await folder(page, 'Skins').getByRole('button', { name: 'Help: Skins', exact: true }).click();
    expect(await page.getByRole('dialog', { name: 'Skins guide', exact: true }).evaluate(element => element.parentElement?.tagName)).toBe('BODY');
    expect(errors).toEqual([]);
  } finally { await app.close(); }
});

test('delete from each project folder, cancel and undo without selecting the wrong row', async () => {
  const { app, page } = await launchApp([fixture()]);
  try {
    await page.setViewportSize({ width: 1024, height: 600 });
    const buttons = (name: string) => page.getByRole('button', { name, exact: true });
    const removeAndUndo = async (name: string) => {
      const trigger = buttons('Delete ' + name);
      await trigger.click();
      const dialog = page.getByRole('dialog').filter({ has: buttons('Delete') });
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await trigger.click();
      await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(trigger).toHaveCount(0);
      await page.keyboard.press('Control+z');
      await expect(trigger).toBeVisible();
    };
    await buttons('New skin').click();
    const created = await properties(page).getByRole('textbox', { name: 'Skin name', exact: true }).inputValue();
    await folder(page, 'Skins').locator('button[title="default"]').click();
    await expect(buttons('Delete skin default')).toHaveCount(0);
    await removeAndUndo('skin ' + created);
    await buttons('+ Event').click();
    await buttons('+ Event').click();
    await removeAndUndo('event event');
    await expect(folder(page, 'Events').locator('.project-node')).toHaveCount(2);
    await page.locator('.bone-list').getByRole('button', { name: 'body', exact: true }).click();
    await newConstraint(page, 'IK');
    await properties(page).getByRole('combobox', { name: 'IK target', exact: true }).selectOption({ label: 'root' });
    await buttons('+ IK').click();
    await removeAndUndo('ik constraint ik');
    await buttons('Draw Order').click();
    await removeAndUndo('slot a');
    await expect(folder(page, 'Draw Order').locator('.draw-order-slot')).toHaveCount(2);
    await page.screenshot({ path: test.info().outputPath('project-tree-delete.png') });
  } finally { await app.close(); }
});
