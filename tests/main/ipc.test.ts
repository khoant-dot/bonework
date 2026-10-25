import { expect, test } from 'vitest';
import { registerFsHandlers } from '../../src/main/ipc';
import { FS_METHODS } from '../../src/shared/api';
import { MemoryFs } from '../helpers/memory-fs';

test('every FileAccess method is served over IPC', async () => {
  const handlers = new Map<string, (e: unknown, ...a: any[]) => unknown>();
  registerFsHandlers({ handle: (c, fn) => void handlers.set(c, fn) }, new MemoryFs({ '/p/a.txt': 'xin chào' }));
  expect([...handlers.keys()].sort()).toEqual(FS_METHODS.map(m => `fs:${m}`).sort());
  expect(await handlers.get('fs:readText')!(null, '/p/a.txt')).toBe('xin chào');
  expect(await handlers.get('fs:listDir')!(null, '/p')).toEqual(['a.txt']);
});
