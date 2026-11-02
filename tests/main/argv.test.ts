import { expect, test } from 'vitest';
import { fileFromArgv } from '../../src/main/argv';

test('fileFromArgv', () => {
  const BS = String.fromCharCode(92);
  expect(fileFromArgv(['electron.exe', '.', ['E:', 'thư mục', 'Hero.JSON'].join(BS)])).toBe('E:/thư mục/Hero.JSON');
  expect(fileFromArgv(['app', '--inspect', 'x.bonework'])).toBe('x.bonework');
  expect(fileFromArgv(['app', 'C:/Project files/Hero.SPINE'])).toBe('C:/Project files/Hero.SPINE');
  expect(fileFromArgv(['app', '-psn_0_123'])).toBeNull();
  expect(fileFromArgv(['app', 'notes.txt'])).toBeNull();
});
