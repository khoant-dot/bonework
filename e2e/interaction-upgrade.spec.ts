import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createBone, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('Graph filters bone selection, edits tangent handles, persists them and selects all with Space', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-tangent-')), 'rig.bonework');
  const doc = createDoc(), arm = createBone('arm', doc.bones[0].id, { length: 30 }), leg = createBone('leg', doc.bones[0].id);
  doc.bones.push(arm, leg); const anim = createAnimation('move');
  anim.bones[arm.id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 90, curve: LINEAR }] };
  anim.bones[leg.id] = { rotate: [{ time: 0, angle: -10, curve: LINEAR }, { time: 1, angle: 30, curve: LINEAR }] };
  doc.animations.push(anim); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await expect(page.locator('circle[aria-label="leg / rotation key at frame 30"]')).toHaveCount(0);
    await page.locator('circle[aria-label="arm / rotation key at frame 0"]').click();
    await page.getByRole('combobox', { name: 'Graph curve type' }).selectOption('bezier');
    const handle = page.locator('circle[aria-label="Outgoing Bézier handle"]');
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 25, box.y + box.height / 2 - 18, { steps: 5 }); await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const savedCurve = () => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].bones[arm.id].rotate[0].curve;
    await expect.poll(() => savedCurve().cx1).toBeGreaterThan(1 / 3 + .01);
    expect(savedCurve().cy1).toBeGreaterThan(1 / 3);
    await page.getByRole('tab', { name: 'Graph', exact: true }).click(); await page.keyboard.press('Space');
    await expect(page.locator('.selection-chip')).toHaveCount(3);
    await expect(page.locator('circle[aria-label="leg / rotation key at frame 30"]')).toBeVisible();
    expect(await page.evaluate(() => window.__boneworkDebug.state().playing)).toBe(false);
    await page.screenshot({ path: 'work/ui-graph-0.28.2.png' });
  } finally { await app.close(); }
  const reopened = await launchApp([file]);
  try {
    await reopened.page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
    await reopened.page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await reopened.page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await reopened.page.locator('circle[aria-label="arm / rotation key at frame 0"]').click();
    await expect(reopened.page.getByRole('combobox', { name: 'Graph curve type' })).toHaveValue('bezier');
    await expect(reopened.page.locator('circle[aria-label="Outgoing Bézier handle"]')).toBeVisible();
  } finally { await reopened.app.close(); }
});

test('middle drag pans and releases, while pivot arrows constrain movement to the displayed axis', async () => {
  const { app, page } = await launchApp();
  try {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const pivot = page.locator('.gizmo-free rect');
    const before = (await pivot.boundingBox())!, view = (await page.locator('.viewport').boundingBox())!;
    await page.mouse.move(view.x + 160, view.y + 140); await page.mouse.down({ button: 'middle' });
    await page.mouse.move(view.x + 215, view.y + 165, { steps: 5 }); await page.mouse.up({ button: 'middle' });
    await expect.poll(async () => (await pivot.boundingBox())!.x - before.x).toBeCloseTo(55, 1);
    const after = (await pivot.boundingBox())!;
    expect(after.y - before.y).toBeCloseTo(25, 1);
    await page.mouse.move(view.x + 250, view.y + 200);
    expect((await pivot.boundingBox())!.x).toBeCloseTo(after.x, 1);
    const fields = page.locator('.transform-properties');
    await expect(fields.getByRole('spinbutton', { name: 'x', exact: true })).toHaveValue('0');
    const arrow = (await page.locator('.gizmo-x .gizmo-hit').boundingBox())!;
    await page.mouse.move(arrow.x + arrow.width / 2, arrow.y + arrow.height / 2); await page.mouse.down();
    await page.mouse.move(arrow.x + arrow.width / 2 + 35, arrow.y + arrow.height / 2 + 25, { steps: 5 });
    // The actual pose and transform fields must update before releasing the pointer.
    await expect.poll(async () => Number(await fields.getByRole('spinbutton', { name: 'x', exact: true }).inputValue())).toBeCloseTo(35, 1);
    await page.mouse.up();
    await expect.poll(async () => Number(await fields.getByRole('spinbutton', { name: 'x', exact: true }).inputValue())).toBeCloseTo(35, 1);
    await expect(fields.getByRole('spinbutton', { name: 'y', exact: true })).toHaveValue('0');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(fields.getByRole('spinbutton', { name: 'x', exact: true })).toHaveValue('0');
  } finally { await app.close(); }
});

test('panel icons open beside the dock and timeline fold preserves the current frame', async () => {
  const { app, page } = await launchApp();
  try {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    const popup = (await page.locator('.inspector-popover').boundingBox())!, rail = (await page.locator('.panel-rail').boundingBox())!;
    expect(popup.x + popup.width).toBeLessThanOrEqual(rail.x + 1);
    await expect(page.locator('.scene-sidebar .transform-properties')).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle Transform' }).click();
    await expect(page.getByRole('region', { name: 'Transform panel' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle Transform' }).click();
    await expect(page.getByRole('region', { name: 'Transform panel' })).toBeVisible();
    await page.getByRole('button', { name: '+ Animation' }).click();
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('12');
    const height = (await page.locator('.viewport').boundingBox())!.height;
    const collapse = await page.getByRole('button', { name: 'Collapse animation editors' }).boundingBox();
    expect(collapse!.width).toBeLessThanOrEqual(24); expect(collapse!.x).toBeLessThanOrEqual(2);
    await page.getByRole('button', { name: 'Collapse animation editors' }).click();
    await expect(page.locator('.dopesheet')).toBeHidden();
    await expect(page.locator('.selecting-panel')).toBeVisible();
    expect((await page.locator('.viewport').boundingBox())!.height).toBeGreaterThan(height + 200);
    await page.getByRole('button', { name: 'Expand animation editors' }).click();
    await expect(page.locator('.dopesheet')).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Frame', exact: true })).toHaveValue('12');
    expect((await page.locator('.toolbar-main').boundingBox())!.y).toBeGreaterThanOrEqual(24);
  } finally { await app.close(); }
});
