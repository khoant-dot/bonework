import { expect, test } from 'vitest';
import { buildMenuTemplate } from '../../src/main/menu';

test('menu has File > Open with CmdOrCtrl+O and a macOS app menu', () => {
  let opened = 0;
  const mac = buildMenuTemplate('darwin', { open: () => opened++ });
  expect(mac[0].role).toBe('appMenu');
  const file = mac.find(m => m.label === 'File')!;
  const open = (file.submenu as any[]).find(i => i.label === 'Open…');
  expect(open.accelerator).toBe('CmdOrCtrl+O');
  open.click(); expect(opened).toBe(1);
  expect(buildMenuTemplate('win32', { open() {} })[0].label).toBe('File');
});
