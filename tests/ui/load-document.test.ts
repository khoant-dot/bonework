import { expect, test } from 'vitest';
import { createProject, saveProject } from '../../src/io/project';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { loadDocument, loadImportedSpine } from '../../src/ui/load-document';
import { heroDoc, heroImages } from '../helpers/hero';
import { MemoryFs } from '../helpers/memory-fs';

const withImages = () => {
  const i = heroImages();
  return new MemoryFs({ '/p/hero.json': writeSpineJson(heroDoc()), '/p/images/a.png': i.get('a')!, '/p/images/b.png': i.get('b')! });
};

test('opens a Spine json with decoded images', async () => {
  const d = await loadDocument(withImages(), '/p/hero.json');
  expect(d.name).toBe('hero'); expect(d.path).toBe('/p/hero.json');
  expect([...d.images.keys()].sort()).toEqual(['a', 'b']);
  expect(d.images.get('b')).toMatchObject({ width: 4, height: 4 }); expect(d.warnings).toEqual([]);
});

test('native import uses exported text, keeps source path, and reads adjacent images without writing JSON', async () => {
  const fs = withImages();
  const before = fs.text('/p/hero.json');
  const d = await loadImportedSpine(fs, '/p/original.SPINE', { name: 'hero', json: writeSpineJson(heroDoc()) });
  expect(d.path).toBe('/p/original.SPINE');
  expect(d.name).toBe('hero');
  expect(d.images.size).toBe(2);
  expect(d.warnings).toEqual([]);
  expect(fs.text('/p/hero.json')).toBe(before);
  expect(fs.has('/p/original.SPINE')).toBe(false);
});

test('opens a .bonework project', async () => {
  const fs = new MemoryFs(); await saveProject(fs, '/proj/hero.bonework', createProject(heroDoc()), heroImages());
  const d = await loadDocument(fs, '/proj/hero.bonework');
  expect(d.name).toBe('hero'); expect(d.images.size).toBe(2); expect(d.warnings).toEqual([]);
});

test('a project with a missing image warns', async () => {
  const fs = new MemoryFs(); const imgs = heroImages(); imgs.delete('b');
  await saveProject(fs, '/proj/hero.bonework', createProject(heroDoc()), imgs);
  const d = await loadDocument(fs, '/proj/hero.bonework');
  expect(d.images.size).toBe(1); expect(d.warnings).toEqual(["Missing image 'b'."]);
});

test('missing and broken images become warnings, not failures', async () => {
  const fs = withImages(); fs.delete('/p/images/b.png');
  await fs.writeBytes('/p/images/a.png', new Uint8Array([1, 2, 3]));
  const d = await loadDocument(fs, '/p/hero.json');
  expect(d.images.size).toBe(0);
  expect(d.warnings).toEqual(expect.arrayContaining(["Missing image 'b'.", expect.stringContaining("Image 'a' could not be read")]));
});

test('wrong extension and unsupported versions are errors', async () => {
  await expect(loadDocument(new MemoryFs({ '/x.txt': '' }), '/x.txt')).rejects.toThrow('Bonework opens Spine .json files and .bonework projects.');
  await expect(loadDocument(new MemoryFs({ '/v4.json': JSON.stringify({ skeleton: { spine: '4.1.20' }, bones: [{ name: 'root' }] }) }), '/v4.json'))
    .rejects.toThrow('Spine 4.1.20 is not supported (3.6–3.8 only).');
});
