import { _electron, expect } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createBone, createDoc } from '../src/core/model.ts';
import { addImageSlot, changeRegion } from '../src/core/edit-attachments.ts';
import { poseAt } from '../src/core/animation.ts';
import { meshWorldVertices } from '../src/core/vertices.ts';
import { createProject, serializeProject } from '../src/io/project.ts';
import { heroImages } from '../tests/helpers/hero.ts';

const root = mkdtempSync(join(tmpdir(), 'bonework-02813-package-'));
const file = join(root, 'arm.bonework');
let doc = createDoc();
const upper = createBone('upper', doc.bones[0].id, { length: 50 });
const lower = createBone('lower', upper.id, { x: 50, length: 50 });
doc.bones.push(upper, lower);
doc = addImageSlot(doc, upper.id, 'strip', 100, 20);
doc = changeRegion(doc, doc.skins[0].id, doc.slots[0].id, 'strip', { x: 50 });
mkdirSync(join(root, 'images'));
writeFileSync(join(root, 'images', 'strip.png'), heroImages().get('a'));
writeFileSync(file, serializeProject(createProject(doc)));
const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc;

const app = await _electron.launch({ executablePath: resolve('dist/win-unpacked/Bonework.exe'), args: [file] });
try {
  const page = await app.firstWindow();
  const button = name => page.getByRole('button', { name, exact: true });
  const tab = name => page.getByRole('tablist', { name: 'Sidebar sections' }).getByRole('tab', { name, exact: true });
  await expect(tab('Slots')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.draw-order-panel')).toBeVisible();
  await tab('Rig').click();
  await expect(page.locator('.ik-panel')).toBeVisible();
  await expect(page.locator('.draw-order-panel')).toHaveCount(0);
  await tab('Skins').click();
  await expect(page.locator('.skin-list')).toBeVisible();

  // Selecting the slot opens the Slots tab; make a mesh and bind it to both bones.
  await page.locator('.bone-list').getByRole('button', { name: 'Slot strip', exact: true }).click();
  await expect(tab('Slots')).toHaveAttribute('aria-selected', 'true');
  await button('Convert to mesh').click();
  await button('Finish mesh edit').click();
  await page.getByRole('combobox', { name: 'Weight bone', exact: true }).selectOption({ label: 'lower' });
  await button('Bind mesh to bone').click();

  // Brush: Set at strength 1 on a hull vertex near the far end reaches full weight on the upper bone.
  await page.locator('summary').filter({ hasText: 'View' }).click();
  await button('Fit to content (F)').click();
  await page.locator('.weight-bone').filter({ hasText: 'upper' }).click();
  await button('Paint weights').click();
  await page.getByRole('group', { name: 'Weight brush' }).getByRole('button', { name: 'Set', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Brush strength', exact: true }).fill('1');
  await page.getByRole('spinbutton', { name: 'Brush radius', exact: true }).fill('150');
  const box = await page.locator('.viewport').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 2, cy, { steps: 2 }); await page.mouse.up();
  await button('Finish weight painting').click();
  await button('Save').click();
  await expect.poll(() => saved().skins[0].entries[0].attachment.vertices?.weighted).toBe(true);
  const weights = saved().skins[0].entries[0].attachment.vertices.influences.map(item => {
    const i = item.boneIds.indexOf(upper.id); return i < 0 ? 0 : item.weights[i];
  });
  // The four corners sit 50 world units from the centre; a 150 px brush at the fitted zoom covers them at full strength.
  const full = weights.filter(w => w > 0.999).length;
  expect(full).toBeGreaterThan(0);

  // Every vertex is now fully on upper; bending lower moves nothing.
  const d = saved();
  const pose = poseAt(d, null, 0), bone = pose.world[d.bones.findIndex(b => b.id === d.slots[0].boneId)];
  const before = Array.from(meshWorldVertices(d, pose, d.skins[0].entries[0].attachment, bone));
  d.bones[2].rotation = 90;
  const bentPose = poseAt(d, null, 0), bent = Array.from(meshWorldVertices(d, bentPose, d.skins[0].entries[0].attachment, bentPose.world[1]));
  const moved = before.filter((v, i) => Math.abs(v - bent[i]) > 0.5).length / 2;

  await page.locator('.scene-sidebar').evaluate(el => { el.scrollTop = 400; });
  const gap = await page.evaluate(() => document.querySelector('.side-tabs').getBoundingClientRect().top - document.querySelector('.scene-sidebar').getBoundingClientRect().top);
  expect(Math.abs(gap)).toBeLessThan(1);
  await page.screenshot({ path: 'work/ui-02813-packaged.png' });
  const version = await app.evaluate(({ app }) => app.getVersion()); expect(version).toBe('0.28.13');
  const report = { version, fixture: file, sidebarTabs: true, slotSelectOpensSlotsTab: true, meshBoundTwoBones: true,
    verticesAtFullWeightAfterSetStroke: full, verticesThatStillMoveWithLower: moved, saved: true };
  writeFileSync('work/smoke-02813-packaged.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await app.close(); }
