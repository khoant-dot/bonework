import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';

const MAIN = join(import.meta.dirname, '..', 'out', 'main', 'index.js');

/** Starts the built app (run `npm run build` first) and waits for its first window. */
export async function launchApp(args: string[] = []): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await _electron.launch({ args: [MAIN, ...args] });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}
