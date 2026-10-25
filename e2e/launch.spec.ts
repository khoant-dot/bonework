import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import { writeHeroFixture } from './fixtures';

// docs/run-on-mac.md tells people to run `npm start -- "<file>"`, i.e. `electron . "<file>"` from the repo.
test('the documented launch command opens the file it is given', async () => {
  const json = writeHeroFixture(mkdtempSync(join(tmpdir(), 'bonework-')));
  const app = await _electron.launch({ args: ['.', json], cwd: join(import.meta.dirname, '..') });
  const page = await app.firstWindow();
  await expect(page).toHaveTitle('hero — Bonework');
  await app.close();
});
