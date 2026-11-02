import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createAnimation, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp, writeHeroFixture } from './fixtures';

test('graph zoom, pan, frame key, visibility, box zoom and direct linear handles preserve the chosen view', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-graph-view-')), 'rig.bonework');
  const doc = createDoc(), anim = createAnimation('move');
  anim.bones[doc.bones[0].id] = { translate: [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 1, x: 90, y: 30, curve: LINEAR }] };
  doc.animations.push(anim); writeFileSync(file, serializeProject(createProject(doc)));
  const { app, page } = await launchApp([file]);
  try {
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.getByRole('tab', { name: 'Graph', exact: true }).click();
    const svg = page.getByRole('img', { name: 'Selected bone value curves' });
    const bounds = async () => JSON.parse((await svg.getAttribute('data-view'))!);
    await page.getByRole('combobox', { name: 'Graph property' }).selectOption({ label: 'root / x' });
    await page.locator('circle[aria-label="root / x key at frame 0"]').click();
    await expect(page.locator('.graph-tangent circle')).toHaveCount(1); // First key has only an outgoing tangent.
    const initial = await bounds();
    await page.getByRole('button', { name: 'Focus key', exact: true }).click();
    const focused = await bounds();
    expect(focused.right - focused.left).toBeLessThan(initial.right - initial.left);
    expect((focused.right + focused.left) / 2).toBeCloseTo(0);
    await page.getByRole('button', { name: 'Frame all', exact: true }).click();
    const box = (await svg.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down('Shift'); await page.mouse.wheel(0, -150); await page.keyboard.up('Shift');
    await expect.poll(async () => (await bounds()).right - (await bounds()).left).toBeLessThan(initial.right - initial.left);
    const zoomed = await bounds(); expect(zoomed.high - zoomed.low).toBeCloseTo(initial.high - initial.low);
    await page.mouse.down({ button: 'middle' }); await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 15, { steps: 5 }); await page.mouse.up({ button: 'middle' });
    const panned = await bounds(); expect(panned.left).toBeLessThan(zoomed.left); expect(panned.high).toBeGreaterThan(zoomed.high);
    await page.getByRole('button', { name: 'Frame all', exact: true }).click();
    const handle = page.locator('circle[aria-label="Outgoing Bézier handle"]');
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 + 10, hb.y + hb.height / 2 - 12, { steps: 5 }); await page.mouse.up();
    await expect(page.getByRole('img', { name: 'Selected segment: bezier', exact: true })).toBeVisible();
    expect(await bounds()).toEqual(initial);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].bones[doc.bones[0].id].translate[0].curve.type).toBe('bezier');
    await page.getByRole('checkbox', { name: 'Show root / y curve', exact: true }).uncheck();
    await expect(page.locator('circle[aria-label="root / y key at frame 30"]')).toHaveCount(0);
    await page.keyboard.down('Shift'); await page.keyboard.down('Alt');
    await page.mouse.move(box.x + box.width * .25, box.y + 38); await page.mouse.down();
    await page.mouse.move(box.x + box.width * .6, box.y + box.height - 35, { steps: 5 }); await page.mouse.up(); await page.keyboard.up('Shift'); await page.keyboard.up('Alt');
    expect((await bounds()).right - (await bounds()).left).toBeLessThan(initial.right - initial.left);
    await page.getByRole('button', { name: 'Frame all', exact: true }).click();
    await page.getByRole('button', { name: 'Easing handles', exact: true }).click();
    await expect(page.locator('.graph-easing-inspector .curve-graph')).toBeVisible();
    const resize = page.getByRole('separator', { name: 'Resize animation editors' });
    await resize.focus(); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
    await expect(resize).toHaveAttribute('aria-valuenow', '380');
    await page.screenshot({ path: 'work/ui-graph-0.28.3.png' });
  } finally { await app.close(); }
});

test('gizmo renders artwork during drag, commits a single undo step, and cancels without changing the document', async () => {
  const file = writeHeroFixture(mkdtempSync(join(tmpdir(), 'bonework-live-gizmo-')));
  const { app, page } = await launchApp([file]);
  try {
    await page.locator('.bone-list').getByRole('button', { name: 'root', exact: true }).click();
    await page.getByRole('listitem').filter({ hasText: 'Setup pose' }).click();
    const image = page.locator('.viewport canvas').first();
    const before = await image.screenshot({ style: '.translate-gizmo, .viewport canvas:nth-child(2) { visibility: hidden; }' });
    const arrow = (await page.locator('.gizmo-x .gizmo-hit').boundingBox())!;
    await page.mouse.move(arrow.x + arrow.width / 2, arrow.y + arrow.height / 2); await page.mouse.down();
    await page.mouse.move(arrow.x + arrow.width / 2 + 50, arrow.y + arrow.height / 2, { steps: 6 });
    const during = await image.screenshot({ style: '.translate-gizmo, .viewport canvas:nth-child(2) { visibility: hidden; }' });
    expect(during.equals(before)).toBe(false);
    const x = page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true });
    expect(Number(await x.inputValue())).toBeGreaterThan(0);
    await page.mouse.up();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(x).toHaveValue('0');
    await expect.poll(async () => (await image.screenshot({ style: '.translate-gizmo, .viewport canvas:nth-child(2) { visibility: hidden; }' })).equals(before)).toBe(true);
    const second = (await page.locator('.gizmo-x .gizmo-hit').boundingBox())!;
    await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2); await page.mouse.down();
    await page.mouse.move(second.x + second.width / 2 + 30, second.y + second.height / 2, { steps: 3 });
    await page.keyboard.press('Escape'); await page.mouse.up();
    await expect(x).toHaveValue('0');
  } finally { await app.close(); }
});
