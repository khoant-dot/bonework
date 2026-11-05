import { _electron, expect } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createAnimation, createBone, createDoc, LINEAR } from '../src/core/model.ts';
import { addImageSlot } from '../src/core/edit-attachments.ts';
import { createProject, serializeProject } from '../src/io/project.ts';
import { heroImages } from '../tests/helpers/hero.ts';

const root = mkdtempSync(join(tmpdir(), 'bonework-02812-package-'));
const file = join(root, 'rig.bonework');
let doc = createDoc();
const arm = createBone('arm', doc.bones[0].id, { x: 10, length: 20 });
doc.bones.push(arm);
doc = addImageSlot(doc, arm.id, 'a', 10, 10);
const move = createAnimation('move');
move.bones[arm.id] = { rotate: [{ time: 0, angle: 0, curve: LINEAR }, { time: 1, angle: 90, curve: LINEAR }] };
doc.animations.push(move);
mkdirSync(join(root, 'images'));
writeFileSync(join(root, 'images', 'a.png'), heroImages().get('a'));
writeFileSync(file, serializeProject(createProject(doc)));
const saved = () => JSON.parse(readFileSync(file, 'utf8')).doc;

const app = await _electron.launch({ executablePath: resolve('dist/win-unpacked/Bonework.exe'), args: [file] });
try {
  const page = await app.firstWindow();
  const button = name => page.getByRole('button', { name, exact: true });
  // The file given on the command line opens (the frameless window still wires up its handlers).
  await expect(page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true })).toBeVisible();
  expect(await page.locator('.toolbar').evaluate(el => getComputedStyle(el).getPropertyValue('-webkit-app-region'))).toBe('drag');
  // Neutral palette: panel background has no blue tint.
  const bg = await page.locator('.sidebar.scene-sidebar').evaluate(el => getComputedStyle(el).backgroundColor);
  const [r, g, b] = bg.match(/\d+/g).map(Number); expect(r === g && g === b).toBe(true);

  // Scrub the Translate label: +20.
  await page.locator('.bone-list').getByRole('button', { name: 'arm', exact: true }).click();
  const label = page.locator('.transform-properties .tf-name').filter({ hasText: 'Translate' });
  const box = await label.boundingBox();
  await page.mouse.move(box.x + 10, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + box.height / 2, { steps: 4 }); await page.mouse.up();
  await expect(page.locator('.transform-properties').getByRole('spinbutton', { name: 'x', exact: true })).toHaveValue('30');

  // Skins: New skin from the slot grid, copy the default attachment into it.
  await page.locator('.bone-list').getByRole('button', { name: 'Slot a', exact: true }).click();
  const grid = page.locator('.skin-placeholders');
  await grid.getByRole('button', { name: 'New skin', exact: true }).click();
  await grid.getByRole('button', { name: 'a in skin (empty)', exact: true }).click();
  await button('Copy default a into skin').click();
  await expect(grid.getByRole('button', { name: 'a in skin', exact: true })).toHaveClass(/own/);

  // D over the Dopesheet plays and stops.
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  const play = page.locator('.playback').getByRole('button', { name: /^(Play|Pause)$/ });
  await page.locator('.bottom-dock').hover();
  await page.keyboard.press('d'); await expect(play).toHaveAccessibleName('Pause');
  await page.keyboard.press('d'); await expect(play).toHaveAccessibleName('Play');

  await button('Save').click();
  await expect.poll(() => saved().skins.length).toBe(2);
  expect(saved().bones[1].x).toBe(30);
  await page.screenshot({ path: 'work/ui-02812-packaged.png' });
  const version = await app.evaluate(({ app }) => app.getVersion()); expect(version).toBe('0.28.12');
  const report = { version, fixture: file, opensFileArgument: true, titleBarDragRegion: true, neutralPalette: true,
    labelScrubbing: true, skinPlaceholders: true, dKeyPlayStop: true, saved: true };
  writeFileSync('work/smoke-02812-packaged.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await app.close(); }
