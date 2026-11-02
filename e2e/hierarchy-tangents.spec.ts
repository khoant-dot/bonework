import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createBone, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('bone icons, collapse/search and reparent keep setup placement through undo and reopen', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-hierarchy-')), 'rig.bonework');
  const doc = createDoc(), root = doc.bones[0];
  const arm = createBone('arm', root.id, { x: 40, length: 30 });
  const tip = createBone('tip', arm.id, { x: 30 });
  const parent = createBone('new-parent', root.id, { x: 100, y: 20 });
  doc.bones.push(arm, tip, parent); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'Setup pose' }).click();
    await page.getByRole('button', { name: 'Collapse animation editors', exact: true }).click();
    await expect(page.locator('.bone-tree-icon')).toHaveCount(4);
    await page.getByRole('button', { name: 'Collapse arm', exact: true }).click();
    await expect(page.locator('.bone-list').getByRole('button', { name: 'tip', exact: true })).toHaveCount(0);
    await page.getByRole('searchbox', { name: 'Find bones' }).fill('tip');
    await expect(page.locator('.bone-tree-icon')).toHaveCount(3); // Includes ancestors for context.
    await page.getByRole('searchbox', { name: 'Find bones' }).fill('');
    await page.getByRole('button', { name: 'Expand all bones', exact: true }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
    const picker = page.getByRole('combobox', { name: 'Bone parent', exact: true });
    await expect(picker.locator('option')).toHaveCount(2); // Self and descendant are excluded.
    await picker.selectOption(parent.id);
    await expect(page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true })).toHaveValue('-60');
    await expect(page.locator('.transform-properties').getByRole('spinbutton', { name: 'y', exact: true })).toHaveValue('-20');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(picker).toHaveValue(root.id);
    await expect(page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true })).toHaveValue('40');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(picker).toHaveValue(parent.id);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.bones.find((b: { id: string }) => b.id === arm.id).parentId).toBe(parent.id);
    await page.screenshot({ path: 'work/ui-0287-tree.png' });
  } finally { await app.close(); }
  const reopened = await launchApp([file]);
  try {
    const { page } = reopened;
    await page.getByRole('listitem').filter({ hasText: 'Setup pose' }).click();
    await page.getByRole('button', { name: 'Collapse animation editors', exact: true }).click();
    const armRow = page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true });
    await armRow.click(); await expect(page.getByRole('combobox', { name: 'Bone parent', exact: true })).toHaveValue(parent.id);
    await armRow.dragTo(page.locator('.bone-list').getByRole('button', { name: 'root', exact: true }));
    await expect(page.getByRole('combobox', { name: 'Bone parent', exact: true })).toHaveValue(root.id);
    await expect(page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true })).toHaveValue('40');
  } finally { await reopened.app.close(); }
});

test('selected key has incoming/outgoing handles, previews pose before release, commits once and cancels cleanly', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-key-tangents-')), 'rig.bonework');
  const doc = createDoc(), anim = createAnimation('turn'), id = doc.bones[0].id;
  anim.bones[id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 90, curve: LINEAR }, { time: 2, angle: 20, curve: LINEAR }] };
  doc.animations.push(anim); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'turn' }).click();
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    await page.locator('circle[aria-label="root / rotation key at frame 30"]').click();
    await expect(page.locator('.graph-tangent circle')).toHaveCount(2);
    const middleX = Number(await page.locator('circle[aria-label="root / rotation key at frame 30"]').getAttribute('cx'));
    const incoming = page.locator('circle[aria-label="Incoming Bézier handle"]');
    const outgoing = page.locator('circle[aria-label="Outgoing Bézier handle"]');
    expect(Number(await incoming.getAttribute('cx'))).toBeLessThan(middleX);
    expect(Number(await outgoing.getAttribute('cx'))).toBeGreaterThan(middleX);
    await page.getByRole('spinbutton', { name: 'Frame', exact: true }).fill('15');
    const rotation = page.locator('.animate-properties').getByRole('spinbutton', { name: 'rotation', exact: true });
    await expect.poll(async () => Number(await rotation.inputValue())).toBeCloseTo(45);
    const initial = Number(await rotation.inputValue());
    const box = (await incoming.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 18, { steps: 4 });
    await expect.poll(async () => Number(await rotation.inputValue())).toBeGreaterThan(initial + 1);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].bones[id].rotate;
    await expect.poll(() => saved()[0].curve.type).toBe('bezier');
    expect(saved()[1].curve.type).toBe('linear');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => Number(await rotation.inputValue())).toBeCloseTo(initial);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    const box2 = (await incoming.boundingBox())!;
    await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2); await page.mouse.down();
    await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2 - 12, { steps: 3 });
    await expect.poll(async () => Number(await rotation.inputValue())).toBeGreaterThan(initial + 1);
    await page.keyboard.press('Escape'); await page.mouse.up();
    await expect.poll(async () => Number(await rotation.inputValue())).toBeCloseTo(initial);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Easing handles', exact: true }).click();
    await page.getByRole('combobox', { name: 'Graph curve side' }).selectOption('in');
    await page.getByRole('button', { name: 'Ease smooth', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved()[0].curve.cy1).toBe(0);
    expect(saved()[1].curve.type).toBe('linear');
    await page.screenshot({ path: 'work/ui-0287-tangents.png' });
  } finally { await app.close(); }
});
