import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';

test('renderer reads files through window.bonework.fs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-e2e-'));
  writeFileSync(join(dir, 'a.txt'), 'xin chào');
  const { app, page } = await launchApp();
  const posix = dir.split(String.fromCharCode(92)).join('/');
  expect(await page.evaluate(p => window.bonework.fs.readText(p + '/a.txt'), posix)).toBe('xin chào');
  expect(await page.evaluate(p => window.bonework.fs.listDir(p), posix)).toEqual(['a.txt']);
  await app.close();
});
