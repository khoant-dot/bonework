import { expect, test } from 'vitest';
import { DEFAULT_EXPORT_SETTINGS } from '../../src/io/export';
import { createProject, listImageNames, openProject, parseProject, PROJECT_EXTENSION, ProjectFormatError, saveProject, serializeProject } from '../../src/io/project';
import { heroDoc, heroImages } from '../helpers/hero';
import { MemoryFs } from '../helpers/memory-fs';

test('project round trip and errors', () => {
  const p = createProject(heroDoc());
  expect(parseProject(serializeProject(p))).toEqual(p);
  expect(p.exportSettings.atlasExtension).toBe('.atlas.txt');
  expect(() => parseProject('{"format":"x"}')).toThrow('Not a Bonework project.');
  expect(() => parseProject(JSON.stringify({ ...p, version: 2 }))).toThrow('Project version 2 is newer than this app supports (1).');
});
test('save writes images and the project atomically; open lists images', async () => {
  const fs = new MemoryFs(); const imgs = heroImages(); imgs.set('sub/c', imgs.get('b')!);
  await saveProject(fs, '/proj/hero.bonework', createProject(heroDoc()), imgs);
  expect(fs.has('/proj/hero.bonework')).toBe(true); expect(fs.has('/proj/hero.bonework.tmp')).toBe(false);
  expect(fs.has('/proj/images/sub/c.png')).toBe(true);
  const opened = await openProject(fs, '/proj/hero.bonework');
  expect(opened.imagesDir).toBe('/proj/images'); expect(opened.imageNames).toEqual(['a', 'b', 'sub/c']);
});

// ---- the format ------------------------------------------------------------------------------------------------

test('createProject starts with the default export settings and an empty editor state', () => {
  const doc = heroDoc(); const p = createProject(doc);
  expect(PROJECT_EXTENSION).toBe('.bonework');
  expect(p).toEqual({ format: 'bonework', version: 1, imagesDir: 'images', doc, exportSettings: DEFAULT_EXPORT_SETTINGS, editor: {} });
  expect(p.doc).toBe(doc);
  p.exportSettings.scale = 3;
  expect(DEFAULT_EXPORT_SETTINGS.scale).toBe(1); expect(createProject(doc).exportSettings.scale).toBe(1);
});

test('serializeProject writes JSON with two-space indentation, a final newline and the header first', () => {
  const text = serializeProject(createProject(heroDoc()));
  expect(text.endsWith('}\n')).toBe(true); expect(text.endsWith('\n\n')).toBe(false);
  expect(text.startsWith('{\n  "format": "bonework",\n  "version": 1,\n  "imagesDir": "images",\n  "doc": {')).toBe(true);
  expect(JSON.stringify(JSON.parse(text), null, 2) + '\n').toBe(text);
});

test('editor state, export settings and Vietnamese names survive a round trip', () => {
  const p = createProject(heroDoc());
  p.editor = { camera: { x: 1.5, y: -2, zoom: 0.25 }, selected: ['b1', 'b2'], note: 'Xin chào' };
  p.exportSettings = { ...p.exportSettings, scale: 0.5, pot: true, atlasExtension: '.atlas' };
  p.doc.bones[1].name = 'cánh tay';
  const back = parseProject(serializeProject(p));
  expect(back).toEqual(p); expect(back.doc.bones[1].name).toBe('cánh tay');
});

test('a user-named key such as __proto__ in kept data is an own property after a round trip', () => {
  const doc = heroDoc();
  doc.skins[0].preserved = JSON.parse('{"__proto__": {"polluted": true}, "constructor": 1}');
  doc.extras = { events: JSON.parse('{"__proto__": {"int": 3}}'), ik: [JSON.parse('{"__proto__": 5, "name": "ik1"}')] };
  doc.animations.push({ id: 'a1', name: 'idle', bones: {}, slots: {}, preserved: JSON.parse('{"__proto__": [1, 2]}') });
  const text = serializeProject(createProject(doc));
  expect(text).toContain('"__proto__": {\n');
  const back = parseProject(text);
  expect(serializeProject(back)).toBe(text);
  const kept = back.doc.skins[0].preserved;
  expect(Object.hasOwn(kept, '__proto__')).toBe(true);
  expect(JSON.stringify(Object.getOwnPropertyDescriptor(kept, '__proto__')?.value)).toBe('{"polluted":true}');
  expect(Object.getPrototypeOf(kept)).toBe(Object.prototype); expect((kept as { polluted?: boolean }).polluted).toBeUndefined();
  expect(Object.hasOwn(back.doc.extras.events!, '__proto__')).toBe(true);
  expect(Object.hasOwn(back.doc.animations[0].preserved, '__proto__')).toBe(true);
  expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
});

test('parseProject refuses anything that is not a version 1 project, with a ProjectFormatError', () => {
  const ok = JSON.parse(serializeProject(createProject(heroDoc())));
  const bad = (patch: Record<string, unknown>) => JSON.stringify({ ...ok, ...patch });
  for (const text of ['[]', 'null', '42', '"bonework"', '{}', bad({ format: 'Bonework' })]) {
    expect(() => parseProject(text), text).toThrow('Not a Bonework project.');
  }
  expect(() => parseProject('{"format": "bonework", "version"')).toThrow(/^Invalid JSON: /);
  expect(() => parseProject('')).toThrow(ProjectFormatError);
  expect(() => parseProject(bad({ version: 12 }))).toThrow('Project version 12 is newer than this app supports (1).');
  const BAD_VERSION = 'Invalid project: version must be a whole number of 1 or more.';
  for (const version of [0, -1, 1.5, '1', null]) expect(() => parseProject(bad({ version })), String(version)).toThrow(BAD_VERSION);
  expect(() => parseProject(JSON.stringify({ format: 'bonework' }))).toThrow(BAD_VERSION);
  const patched = (name: string, value: unknown) => () => parseProject(bad({ [name]: value }));
  expect(patched('imagesDir', 3)).toThrow("Invalid project: 'imagesDir' must be a text.");
  expect(patched('doc', null)).toThrow("Invalid project: 'doc' must be a skeleton.");
  expect(patched('doc', { bones: [] })).toThrow("Invalid project: 'doc' must be a skeleton.");
  expect(patched('exportSettings', [])).toThrow("Invalid project: 'exportSettings' must be an object.");
  expect(patched('editor', 'x')).toThrow("Invalid project: 'editor' must be an object.");
  expect(patched('doc', undefined)).toThrow("Invalid project: 'doc' must be a skeleton.");
  try { parseProject('{"format":"x"}'); expect.unreachable(); } catch (e) { expect(e).toBeInstanceOf(ProjectFormatError); expect((e as Error).name).toBe('ProjectFormatError'); }
});

test('a newer project version is reported before anything about its layout', () => {
  expect(() => parseProject('{"format":"bonework","version":2,"layout":"unknown"}')).toThrow('Project version 2 is newer than this app supports (1).');
});

// ---- saving and opening ----------------------------------------------------------------------------------------

class SpyFs extends MemoryFs {
  readonly ops: string[] = [];
  override mkdirp(p: string): Promise<void> { this.ops.push(`mkdirp ${p}`); return super.mkdirp(p); }
  override writeText(p: string, t: string): Promise<void> { this.ops.push(`writeText ${p}`); return super.writeText(p, t); }
  override writeBytes(p: string, d: Uint8Array): Promise<void> { this.ops.push(`writeBytes ${p}`); return super.writeBytes(p, d); }
  override rename(a: string, b: string): Promise<void> { this.ops.push(`rename ${a} ${b}`); return super.rename(a, b); }
}

test('saveProject creates the folders, writes the images, then the project through a temporary file', async () => {
  const fs = new SpyFs(); const imgs = heroImages(); imgs.set('sub/c', imgs.get('b')!);
  const project = createProject(heroDoc());
  await saveProject(fs, '/proj/hero.bonework', project, imgs);
  expect(fs.ops.filter(o => o.startsWith('mkdirp'))).toEqual(expect.arrayContaining(['mkdirp /proj', 'mkdirp /proj/images', 'mkdirp /proj/images/sub']));
  const at = (op: string) => fs.ops.indexOf(op);
  for (const op of ['writeBytes /proj/images/a.png', 'writeBytes /proj/images/b.png', 'writeBytes /proj/images/sub/c.png']) {
    expect(at(op), op).toBeGreaterThanOrEqual(0); expect(at(op), op).toBeLessThan(at('writeText /proj/hero.bonework.tmp'));
  }
  expect(fs.ops.filter(o => o.startsWith('writeText'))).toEqual(['writeText /proj/hero.bonework.tmp']);
  expect(fs.ops.at(-1)).toBe('rename /proj/hero.bonework.tmp /proj/hero.bonework');
  expect([...fs.bytes('/proj/images/a.png')]).toEqual([...imgs.get('a')!]);
  expect(fs.text('/proj/hero.bonework')).toBe(serializeProject(project));
});

test('saveProject replaces an existing project file', async () => {
  const fs = new MemoryFs({ '/proj/hero.bonework': 'old' });
  const p = createProject(heroDoc());
  await saveProject(fs, '/proj/hero.bonework', p);
  expect(fs.text('/proj/hero.bonework')).toBe(serializeProject(p)); expect(fs.has('/proj/hero.bonework.tmp')).toBe(false);
});

test('a project without images, or with an images folder of its own, opens with the right folder and names', async () => {
  const fs = new MemoryFs();
  await saveProject(fs, '/proj/none.bonework', createProject(heroDoc()));
  expect(await openProject(fs, '/proj/none.bonework')).toMatchObject({ imagesDir: '/proj/images', imageNames: [] });

  const p = createProject(heroDoc()); p.imagesDir = 'art/png';
  await saveProject(fs, '/proj/art.bonework', p, heroImages());
  expect(fs.has('/proj/art/png/a.png')).toBe(true);
  const opened = await openProject(fs, '/proj/art.bonework');
  expect(opened.imagesDir).toBe('/proj/art/png'); expect(opened.imageNames).toEqual(['a', 'b']); expect(opened.project).toEqual(p);
});

test('save and open work with Windows drive paths, spaces and Vietnamese names', async () => {
  const fs = new MemoryFs(); const imgs = new Map([['thân/tay trái', heroImages().get('b')!]]);
  await saveProject(fs, 'E:\\new enemy\\dự án\\quái vật.bonework', createProject(heroDoc()), imgs);
  expect(fs.has('E:/new enemy/dự án/quái vật.bonework')).toBe(true); expect(fs.has('E:/new enemy/dự án/images/thân/tay trái.png')).toBe(true);
  const opened = await openProject(fs, 'E:/new enemy/dự án/quái vật.bonework');
  expect(opened.imagesDir).toBe('E:/new enemy/dự án/images'); expect(opened.imageNames).toEqual(['thân/tay trái']);
});

test('saveProject refuses image names that would leave the images folder, before writing anything', async () => {
  const fs = new SpyFs(); const png = heroImages().get('a')!;
  for (const name of ['../evil', 'sub/../../evil', '..\\evil', '..']) {
    const imgs = new Map([['ok', png], [name, png]]);
    await expect(saveProject(fs, '/proj/hero.bonework', createProject(heroDoc()), imgs), name)
      .rejects.toThrow(`Image name '${name}' is not allowed: it must stay inside the images folder.`);
  }
  expect(fs.ops).toEqual([]);
});

test('openProject rejects a file that is not a project', async () => {
  const fs = new MemoryFs({ '/p/x.bonework': '{"format":"nope"}', '/p/y.bonework': 'not json' });
  await expect(openProject(fs, '/p/x.bonework')).rejects.toBeInstanceOf(ProjectFormatError);
  await expect(openProject(fs, '/p/y.bonework')).rejects.toThrow(/^Invalid JSON: /);
  await expect(openProject(fs, '/p/missing.bonework')).rejects.toThrow('File not found');
});

test('listImageNames keeps only .png files, whatever the letter case, drops the extension and sorts', async () => {
  const fs = new MemoryFs({ '/i/b.png': 'x', '/i/A.PNG': 'x', '/i/sub/c.Png': 'x', '/i/notes.txt': 'x', '/i/a.png.bak': 'x', '/i/.png': 'x', '/i/sub/.png': 'x', '/i/thư mục/ảnh.png': 'x', '/i/sub/readme': 'x' });
  expect(await listImageNames(fs, '/i')).toEqual(['A', 'b', 'sub/c', 'thư mục/ảnh']);
  expect(await listImageNames(fs, '/nowhere')).toEqual([]);
});

test('listImageNames sorts the names, not the file names, whatever the order of the listing', async () => {
  class ReversedFs extends MemoryFs {
    override async listFiles(dir: string): Promise<string[]> { return (await super.listFiles(dir)).reverse(); }
  }
  const fs = new ReversedFs({ '/i/ab.png': 'x', '/i/ab-c.png': 'x', '/i/a/b.png': 'x', '/i/a.png': 'x' });
  expect(await listImageNames(fs, '/i')).toEqual(['a', 'a/b', 'ab', 'ab-c']);
});

test('an absolute imagesDir is used as it is', async () => {
  const fs = new MemoryFs(); const p = createProject(heroDoc()); p.imagesDir = 'E:/shared/art';
  await saveProject(fs, 'E:/work/hero.bonework', p, heroImages());
  expect(fs.has('E:/shared/art/a.png')).toBe(true);
  const opened = await openProject(fs, 'E:/work/hero.bonework');
  expect(opened.imagesDir).toBe('E:/shared/art'); expect(opened.imageNames).toEqual(['a', 'b']);
});

test('a byte order mark in front of the project JSON is ignored', () => {
  const p = createProject(heroDoc());
  expect(parseProject(String.fromCharCode(0xfeff) + serializeProject(p))).toEqual(p);
});

test('a project saved with draw order keys that miss a slot opens with the slot on top at every key', async () => {
  const doc = heroDoc(), ids = doc.slots.map(slot => slot.id);
  expect(ids.length).toBeGreaterThan(1);
  doc.animations[0] = { ...doc.animations[0], drawOrder: [{ time: 0, order: [ids[1]] }, { time: 0.5, order: [ids[0]] }, { time: 1, order: null }] };
  const fs = new MemoryFs();
  await saveProject(fs, '/proj/old.bonework', createProject(doc));
  const orders = (await openProject(fs, '/proj/old.bonework')).project.doc.animations[0].drawOrder!.map(key => key.order);
  expect(orders).toEqual([[ids[1], ids[0], ...ids.slice(2)], null, null]);
});
