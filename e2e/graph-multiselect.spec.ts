import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createAnimation, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

async function openGraph() {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-multikey-')), 'rig.bonework');
  const doc = createDoc(), anim = createAnimation('turn');
  anim.bones[doc.bones[0].id] = { rotate: [0, 1, 2].map(time => ({ time, angle: time * 30, curve: LINEAR })) };
  doc.animations.push(anim); writeFileSync(file, serializeProject(createProject(doc)));
  const launched = await launchApp([file]);
  await launched.page.getByRole('listitem').filter({ hasText: 'turn' }).click();
  await launched.page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await expect(launched.page.locator('.graph-ruler')).toBeVisible();
  const keys = () => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].bones[doc.bones[0].id].rotate.map((k: {time:number;angle:number}) => ({time:k.time,angle:k.angle}));
  return { ...launched, file, keys };
}

async function point(page: Page, time: number, value: number) {
  const svg = page.getByRole('img', { name: 'Selected bone value curves' });
  const box = (await svg.boundingBox())!;
  const { width, height } = await svg.evaluate(svg => ({ width: (svg as SVGSVGElement).viewBox.baseVal.width, height: (svg as SVGSVGElement).viewBox.baseVal.height }));
  const v = JSON.parse((await svg.getAttribute('data-view'))!);
  return { x: box.x + (32 + (time - v.left) / (v.right - v.left) * (width - 64)) * box.width / width,
    y: box.y + (height - 32 - (value - v.low) / (v.high - v.low) * (height - 64)) * box.height / height };
}

async function boxSelect(page: Page, fromTime: number, fromValue: number, toTime: number, toValue: number, add = false) {
  const from = await point(page, fromTime, fromValue), to = await point(page, toTime, toValue);
  if (add) await page.keyboard.down('Shift');
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up();
  if (add) await page.keyboard.up('Shift');
}

async function dragKey(page: Page, frame: number, newTime: number, newValue: number) {
  const key = page.locator(`circle[aria-label="root / rotation key at frame ${frame}"]`);
  await key.hover(); const box = (await key.boundingBox())!, to = await point(page, newTime, newValue);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
}

const ORIGINAL = [{ time: 0, angle: 0 }, { time: 1, angle: 30 }, { time: 2, angle: 60 }];

test('box selection moves keys together in time and value with live pose, persistence and one-step Undo', async () => {
  const { app, page, keys } = await openGraph();
  try {
    await boxSelect(page, -.035, -4, 1.08, 34);
    await expect(page.locator('.graph-selection-count')).toHaveText('2 keys selected');
    await expect(page.locator('.selected-key')).toHaveCount(2);
    await dragKey(page, 30, 1.2, 40);
    await expect.poll(async () => Number(await page.locator('.animate-properties').getByRole('spinbutton', { name: 'rotation', exact: true }).inputValue())).toBeCloseTo(34, 1);
    expect(keys()).toEqual(ORIGINAL); // Document stays unchanged until release.
    await page.mouse.up();
    await expect(page.locator('circle[aria-label="root / rotation key at frame 6"]')).toHaveCount(1);
    await expect(page.locator('circle[aria-label="root / rotation key at frame 36"]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([{ time: .2, angle: 10 }, { time: 1.2, angle: 40 }, { time: 2, angle: 60 }]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual(ORIGINAL);
  } finally { await app.close(); }
});

test('Shift box adds keys, Ctrl toggles them, move-axis constraints and Escape preserve the group', async () => {
  const { app, page, keys } = await openGraph();
  try {
    await page.locator('circle[aria-label="root / rotation key at frame 0"]').click();
    await boxSelect(page, 1.9, 55, 2.035, 65, true);
    await expect(page.locator('.graph-selection-count')).toHaveText('2 keys selected');
    await page.locator('circle[aria-label="root / rotation key at frame 0"]').click({ modifiers: ['Control'] });
    await expect(page.locator('.graph-selection-count')).toHaveText('1 keys selected');
    await page.locator('circle[aria-label="root / rotation key at frame 30"]').click({ modifiers: ['Control'] });
    await expect(page.locator('.selected-key')).toHaveCount(2);
    await page.getByRole('combobox', { name: 'Graph move axes' }).selectOption('time');
    await dragKey(page, 30, 1.1, 40); await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([{ time: 0, angle: 0 }, { time: 1.1, angle: 30 }, { time: 2.1, angle: 60 }]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await boxSelect(page, -.035, -4, 1.08, 34);
    await page.getByRole('combobox', { name: 'Graph move axes' }).selectOption('value');
    await dragKey(page, 30, 1.5, 35); await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([{ time: 0, angle: 5 }, { time: 1, angle: 35 }, { time: 2, angle: 60 }]);
    await dragKey(page, 30, 1.5, 45);
    await page.keyboard.press('Escape'); await page.mouse.up();
    await expect(page.locator('.graph-selection-count')).toHaveText('2 keys selected');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual([{ time: 0, angle: 5 }, { time: 1, angle: 35 }, { time: 2, angle: 60 }]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(keys).toEqual(ORIGINAL);
  } finally { await app.close(); }
});

test('group key collision rejects the whole edit without creating an undo step', async () => {
  const { app, page, keys } = await openGraph();
  try {
    await boxSelect(page, -.035, -4, 1.08, 34);
    await expect(page.locator('.selected-key')).toHaveCount(2);
    await page.getByRole('combobox', { name: 'Graph move axes' }).selectOption('time');
    await dragKey(page, 30, 2, 30); await page.mouse.up();
    await expect(page.locator('.error')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(page.locator('circle[aria-label="root / rotation key at frame 0"]')).toHaveCount(1);
    await expect(page.locator('circle[aria-label="root / rotation key at frame 30"]')).toHaveCount(1);
    expect(keys()).toEqual(ORIGINAL);
    await page.screenshot({ path: 'work/ui-0284-group-collision.png' });
  } finally { await app.close(); }
});
