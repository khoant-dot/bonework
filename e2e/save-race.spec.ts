import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { createDoc } from '../src/core/model';
import { createProject, serializeProject } from '../src/io/project';
import { launchApp } from './fixtures';

test('an edit made during a slow save remains in the editor and can be saved', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'bonework-slow-save-')), 'rig.bonework');
  writeFileSync(file, serializeProject(createProject(createDoc())));
  const { app, page } = await launchApp([file]);
  try {
    await app.evaluate(async ({ ipcMain }) => {
      ipcMain.removeHandler('fs:rename');
      ipcMain.handle('fs:rename', async (_event, from: string, to: string) => {
        await new Promise(resolve => setTimeout(resolve, 1500));
        const fs = process.getBuiltinModule('node:fs'); fs.renameSync(from, to);
      });
    });
    const name = page.locator('.bone-properties').getByRole('textbox', { name: 'Name' });
    await expect(name).toHaveValue('root');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => existsSync(`${file}.tmp`)).toBe(true);
    await name.fill('edited'); await name.press('Tab');
    await expect(name).toHaveValue('edited');
    await expect.poll(() => existsSync(`${file}.tmp`)).toBe(false);
    await expect(name).toHaveValue('edited');
    expect(JSON.parse(readFileSync(file, 'utf8')).doc.bones[0].name).toBe('root');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).doc.bones[0].name).toBe('edited');
  } finally { await app.close(); }
});
