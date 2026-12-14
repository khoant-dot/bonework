import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createAnimation, createDoc, LINEAR } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

async function openGraph() {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-scrub-')), 'rig.bonework');
  const doc = createDoc(), anim = createAnimation('turn');
  anim.bones[doc.bones[0].id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 90, curve: LINEAR }] };
  doc.animations.push(anim); writeFileSync(file, serializeProject(createProject(doc)));
  const launched = await launchApp([file]);
  await launched.page.getByRole('listitem').filter({ hasText: 'turn' }).click();
  await launched.page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await expect(launched.page.locator('.graph-ruler')).toBeVisible();
  return { ...launched, file, boneId: doc.bones[0].id };
}

async function framePoint(page: Page, frame: number, ruler = true) {
  const graph = page.getByRole('img', { name: 'Selected bone value curves' });
  const box = (await graph.boundingBox())!;
  const { width, height } = await graph.evaluate(svg => ({ width: (svg as SVGSVGElement).viewBox.baseVal.width, height: (svg as SVGSVGElement).viewBox.baseVal.height }));
  const view = JSON.parse((await graph.getAttribute('data-view'))!);
  const x = 32 + (frame / 30 - view.left) / (view.right - view.left) * (width - 64);
  return { x: box.x + x * box.width / width, y: box.y + (ruler ? 13 : height - 45) * box.height / height };
}

async function expectPose(page: Page, frame: number) {
  await expect(page.getByRole('spinbutton', { name: 'Frame', exact: true })).toHaveValue(String(frame));
  await expect.poll(async () => Number(await page.locator('.animate-properties').getByRole('spinbutton', { name: 'rotation', exact: true }).inputValue())).toBeCloseTo(frame * 3, 3);
  await expect(page.locator('.graph-current-frame')).toHaveText(String(frame));
}

test('frame ruler, current-frame badge and playhead scrub pose before release, preserve keys and stop on release', async () => {
  const { app, page, file, boneId } = await openGraph();
  try {
    const original = JSON.parse(readFileSync(file, 'utf8')).doc;
    let point = await framePoint(page, 3);
    await page.mouse.move(point.x, point.y); await page.mouse.down();
    await expectPose(page, 3);
    point = await framePoint(page, 15);
    await page.mouse.move(point.x, point.y, { steps: 5 });
    await expectPose(page, 15); // Still holding the pointer: viewport pose must already have changed.
    await page.mouse.up();
    point = await framePoint(page, 25); await page.mouse.move(point.x, point.y);
    await expectPose(page, 15);
    // Drag the badge itself back to an earlier frame.
    const badge = (await page.locator('.graph-time-label').boundingBox())!;
    await page.mouse.move(badge.x + badge.width / 2, badge.y + badge.height / 2); await page.mouse.down();
    point = await framePoint(page, 9); await page.mouse.move(point.x, point.y, { steps: 4 });
    await expectPose(page, 9); await page.mouse.up();
    // The vertical current-frame line has its own hit target and supports the same interaction.
    point = await framePoint(page, 9, false); await page.mouse.move(point.x, point.y); await page.mouse.down();
    point = await framePoint(page, 21, false); await page.mouse.move(point.x, point.y, { steps: 4 });
    await expectPose(page, 21); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(page.locator('.graph-key')).toHaveCount(2);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc).toEqual(original);
    // Key manipulation remains distinct from playhead dragging.
    const key = page.locator('circle[aria-label="root / rotation key at frame 30"]');
    await key.hover();
    const box = (await key.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 16, { steps: 4 }); await page.mouse.up();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.animations[0].bones[boneId].rotate[1].angle).toBeLessThan(90);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expectPose(page, 30);
  } finally { await app.close(); }
});

test('scrubbing maps to the visible frame ruler after zoom and pan and capture survives leaving the ruler', async () => {
  const { app, page } = await openGraph();
  try {
    await page.getByRole('button', { name: 'Zoom graph in', exact: true }).click();
    const graph = page.getByRole('img', { name: 'Selected bone value curves' });
    const box = (await graph.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 8, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    const stableView = await graph.getAttribute('data-view');
    let point = await framePoint(page, 12);
    await page.mouse.move(point.x, point.y); await page.mouse.down();
    await expectPose(page, 12);
    point = await framePoint(page, 20, false);
    await page.mouse.move(point.x, point.y, { steps: 4 });
    await expectPose(page, 20);
    expect(await graph.getAttribute('data-view')).toBe(stableView);
    await page.mouse.up();
    point = await framePoint(page, 16); await page.mouse.move(point.x, point.y);
    await expectPose(page, 20);
    await page.screenshot({ path: 'work/ui-0284-graph-scrub.png' });
  } finally { await app.close(); }
});

test('collapse is one floating button with no reserved bar above Selecting in either state', async () => {
  const { app, page } = await openGraph();
  try {
    const dock = page.getByRole('region', { name: 'Animation editors' });
    const selecting = page.locator('.selecting-panel');
    const expandedDock = (await dock.boundingBox())!, expandedSelection = (await selecting.boundingBox())!;
    const fold = page.getByRole('button', { name: 'Collapse animation editors' });
    const foldedBox = (await fold.boundingBox())!;
    expect(foldedBox.width).toBeCloseTo(22, 1); expect(foldedBox.height).toBeCloseTo(22, 1);
    expect(foldedBox.x).toBeLessThanOrEqual(1);
    expect(foldedBox.y + foldedBox.height).toBeLessThanOrEqual(expandedSelection.y + 1);
    // Only the dock's 2px top border separates them.
    expect(expandedSelection.y - expandedDock.y).toBeLessThanOrEqual(2.1);
    await fold.click();
    const collapsedDock = (await dock.boundingBox())!, collapsedSelection = (await selecting.boundingBox())!;
    expect(collapsedDock.height).toBeLessThanOrEqual(34.1); // The 32px Selecting bar and the 2px border.
    expect(collapsedSelection.y - collapsedDock.y).toBeLessThanOrEqual(2.1);
    await expect(page.getByRole('img', { name: 'Selected bone value curves' })).toBeHidden();
    await page.screenshot({ path: 'work/ui-0284-folded.png' });
    await page.getByRole('button', { name: 'Expand animation editors' }).click();
    await expect(page.getByRole('img', { name: 'Selected bone value curves' })).toBeVisible();
    expect((await dock.boundingBox())!.height).toBeCloseTo(expandedDock.height, 1);
  } finally { await app.close(); }
});
