import { expect, test } from 'vitest';
import { droppedDocumentPath } from '../../src/ui/drop';

test('a drop opens the first Spine JSON or Bonework project among the dropped files', () => {
  const files = [{ name: 'a.png' }, { name: 'Hero.JSON' }, { name: 'b.bonework' }];
  const paths = new Map<object, string>(files.map((f, i) => [f, ['C:/x/a.png', 'C:/x/Hero.JSON', 'C:/x/b.bonework'][i]]));
  expect(droppedDocumentPath(files, f => paths.get(f)!)).toBe('C:/x/Hero.JSON');
  expect(droppedDocumentPath([{ name: 'a.png' }], () => 'C:/x/a.png')).toBeNull();
  expect(droppedDocumentPath([{ name: 'mem.json' }], () => '')).toBeNull();   // in-memory file, no path on disk
  expect(droppedDocumentPath([{ name: 'Hero.SPINE' }], () => 'C:/Project files/Hero.SPINE')).toBe('C:/Project files/Hero.SPINE');
});
