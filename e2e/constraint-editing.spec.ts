import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { addIkConstraint, changeIkConstraint } from '../src/core/edit-ik';
import { createAnimation, createBone, createDoc, type SkeletonDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp, newConstraint, sidebarTab } from './fixtures';

test.beforeEach(() => { test.setTimeout(40_000); });

function open(doc: SkeletonDoc) {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-constraint-edit-')), 'rig.bonework');
  writeFileSync(file, serializeProject(createProject(doc)));
  return { file, saved: () => JSON.parse(readFileSync(file, 'utf8')).doc as SkeletonDoc };
}

/** An arm along X that an IK with mix 50% pulls towards a target straight above it. */
function halfIkDoc(): SkeletonDoc {
  const doc = createDoc();
  doc.bones.push(createBone('arm', doc.bones[0].id, { length: 60 }), createBone('target', doc.bones[0].id, { y: 100 }));
  doc.animations.push(createAnimation('move'));
  const [, arm, target] = doc.bones.map(bone => bone.id);
  return changeIkConstraint(addIkConstraint(doc, [arm], target), 'ik', { mix: 0.5 });
}

test('keying a bone that a constraint pulls does not move it', async () => {
  const doc = halfIkDoc(), { file, saved } = open(doc);
  const { app, page } = await launchApp([file]);
  page.setDefaultTimeout(6000);
  try {
    await page.getByRole('listitem').filter({ hasText: 'move' }).click();
    await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Key rotate', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => saved().animations[0].bones[doc.bones[1].id]?.rotate?.length).toBe(1);
    expect(saved().animations[0].bones[doc.bones[1].id].rotate![0].angle).toBeCloseTo(0, 5);
  } finally { await app.close(); }
});

/** A leg, a tail of four bones and three loose bones, all under the root. */
function rigDoc(): SkeletonDoc {
  const doc = createDoc(), root = doc.bones[0].id;
  const thigh = createBone('thigh', root, { x: -80, y: 60, rotation: -70, length: 60 }), shin = createBone('shin', thigh.id, { x: 60, rotation: -30, length: 60 });
  doc.bones.push(thigh, shin, createBone('foot', shin.id, { x: 60, rotation: 90, length: 20 }));
  let parent = root;
  for (let i = 1; i <= 4; i++) {
    const bone = createBone(`tail${i}`, parent, i === 1 ? { x: 20, y: -30, length: 24 } : { x: 24, rotation: 15, length: 24 });
    doc.bones.push(bone); parent = bone.id;
  }
  doc.bones.push(createBone('ball', root, { x: 40, y: 90, rotation: 40, length: 20 }), createBone('hat', root, { x: 90, y: 90, length: 20 }),
    createBone('coat', root, { x: 130, y: 90, length: 20 }));
  doc.animations.push(createAnimation('move'));
  return doc;
}

type Raw = { name: string; bones: string[]; target: string };
const raws = (doc: SkeletonDoc, kind: 'ik' | 'transform' | 'path') => (doc.extras[kind] ?? []) as Raw[];
const bone = (page: Page, name: string) => page.locator('.bone-list').getByRole('button', { name, exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();

/** Click the drawing layer where it shows a colour, at the topmost pixel that has it. */
async function clickColour(page: Page, colour: [number, number, number]): Promise<void> {
  const point = await page.evaluate(([r, g, b]) => {
    const canvas = [...document.querySelectorAll<HTMLCanvasElement>('.viewport canvas')].at(-1)!, box = canvas.getBoundingClientRect();
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height), found: number[] = [];
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < 12 && data[i + 3] > 240) found.push(i / 4);
    if (!found.length) return null;
    const pixel = found[0];
    return { x: box.left + (pixel % canvas.width) * box.width / canvas.width, y: box.top + Math.floor(pixel / canvas.width) * box.height / canvas.height };
  }, colour);
  expect(point, 'colour on the canvas').not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
}

test('a transform constraint takes all chosen bones, and bones can be put in and taken out later', async () => {
  const { file, saved } = open(rigDoc());
  const { app, page } = await launchApp([file]);
  page.setDefaultTimeout(6000);
  const bones = async () => { await save(page); return raws(saved(), 'transform')[0]?.bones; };
  try {
    await bone(page, 'hat').click();
    await bone(page, 'coat').click({ modifiers: ['Control'] });
    await newConstraint(page, 'Transform');
    // The target is clicked in the tree, as in the viewport.
    await bone(page, 'ball').click();
    await expect.poll(bones).toEqual(['hat', 'coat']);
    expect(raws(saved(), 'transform')[0].target).toBe('ball');

    await page.getByRole('button', { name: 'Add bones to transform' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'to finish' })).toBeVisible();
    await bone(page, 'foot').click(); await bone(page, 'thigh').click();
    await expect.poll(bones).toEqual(['thigh', 'foot', 'hat', 'coat']);
    await bone(page, 'thigh').click();
    await expect.poll(bones).toEqual(['foot', 'hat', 'coat']);
    await page.keyboard.press('Escape');
    // The choice is over: a click selects again.
    await bone(page, 'shin').click();
    await expect.poll(bones).toEqual(['foot', 'hat', 'coat']);

    await page.getByRole('button', { name: 'Edit transform constraint transform' }).click();
    await page.getByRole('button', { name: 'Take foot out' }).click();
    await page.getByRole('button', { name: 'Take hat out' }).click();
    await expect.poll(bones).toEqual(['coat']);
    await expect(page.getByRole('button', { name: 'Take coat out' })).toHaveCount(0);
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(bones).toEqual(['foot', 'hat', 'coat']);
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally { await app.close(); }
});

test('a path made for a tail is drawn along it, can be clicked and can be exchanged', async () => {
  const { file, saved } = open(rigDoc());
  const { app, page } = await launchApp([file]);
  page.setDefaultTimeout(6000);
  try {
    await bone(page, 'tail1').click();
    for (const name of ['tail2', 'tail3', 'tail4']) await bone(page, name).click({ modifiers: ['Control'] });
    await newConstraint(page, 'Path');
    await page.getByRole('button', { name: '+ Path slot' }).click();
    // The new path is the one to follow, without choosing it from the list.
    await page.getByRole('button', { name: '+ Path constraint' }).click();
    await save(page);
    await expect.poll(() => raws(saved(), 'path')[0]?.bones).toEqual(['tail1', 'tail2', 'tail3', 'tail4']);

    // A closed path around the ball. Its top is clear of all bones.
    await bone(page, 'ball').click();
    await newConstraint(page, 'Path');
    await page.getByRole('button', { name: '+ Closed path slot' }).click();
    await bone(page, 'shin').click();
    await clickColour(page, [0x54, 0xc9, 0xcb]);
    await expect(page.getByRole('heading', { name: 'Path: path2' })).toBeVisible();

    await page.getByRole('button', { name: 'Edit path constraint pathConstraint' }).click();
    await page.getByRole('button', { name: 'Edit the path of pathConstraint' }).click();
    await expect(page.getByRole('button', { name: 'Finish path edit' })).toBeVisible();
    await page.getByRole('button', { name: 'Finish path edit' }).click();

    await page.getByRole('button', { name: 'Edit path constraint pathConstraint' }).click();
    await page.getByRole('combobox', { name: 'pathConstraint path' }).selectOption({ label: 'path2' });
    await save(page);
    await expect.poll(() => raws(saved(), 'path')[0].target).toBe('path2');
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally { await app.close(); }
});

test('an IK chain can be made longer and shorter and gets another target', async () => {
  const doc = rigDoc(), id = (name: string) => doc.bones.find(item => item.name === name)!.id;
  const { file, saved } = open(addIkConstraint(doc, [id('thigh')], id('ball')));
  const { app, page } = await launchApp([file]);
  page.setDefaultTimeout(6000);
  const ik = async () => { await save(page); const [{ bones, target }] = raws(saved(), 'ik'); return { bones, target }; };
  try {
    await sidebarTab(page, 'Rig');
    await page.getByRole('button', { name: 'Edit ik constraint ik' }).click();
    await page.getByRole('combobox', { name: 'ik second bone' }).selectOption({ label: 'shin' });
    await expect.poll(ik).toEqual({ bones: ['thigh', 'shin'], target: 'ball' });
    // Bones of the chain and below it cannot be its target.
    expect(await page.getByRole('combobox', { name: 'ik target' }).locator('option').allTextContents())
      .toEqual(['root', 'tail1', 'tail2', 'tail3', 'tail4', 'ball', 'hat', 'coat']);
    await page.getByRole('combobox', { name: 'ik target' }).selectOption({ label: 'hat' });
    await expect.poll(ik).toEqual({ bones: ['thigh', 'shin'], target: 'hat' });
    await page.getByRole('combobox', { name: 'ik second bone' }).selectOption({ label: '1 bone' });
    await expect.poll(ik).toEqual({ bones: ['thigh'], target: 'hat' });
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally { await app.close(); }
});
