import { afterEach, expect, test, vi } from 'vitest';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { importSpineProject, type SpineRunner } from '../../src/main/spine-import';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'bonework-spine-test-'));
  roots.push(root);
  const source = join(root, 'my project.spine');
  const executable = join(root, 'Spine CLI.com');
  await writeFile(source, 'original source');
  await writeFile(executable, 'mock executable');
  return { root, source, executable };
}

const skeleton = (images?: string) => ({
  skeleton: { spine: '3.8.75', ...(images === undefined ? {} : { images }) },
  bones: [{ name: 'root' }], slots: [{ name: 'art', bone: 'root' }],
  skins: [{ name: 'default', attachments: {} }], animations: { idle: {} },
});

test('exports privately with safe arguments, keeps image paths anchored to the source, and cleans up', async () => {
  const { root, source, executable } = await fixture();
  let temporary = '';
  const runner = vi.fn<SpineRunner>(async (exe, args, options) => {
    expect(exe).toBe(executable);
    expect(args[0]).toBe('-i'); expect(args[1]).toBe(source);
    expect(args[2]).toBe('-o'); expect(args[4]).toBe('-e');
    temporary = dirname(args[3]);
    expect(options).toMatchObject({ shell: false, windowsHide: true, timeout: 60_000, maxBuffer: 1024 * 1024, cwd: root });
    expect(JSON.parse(await readFile(args[5], 'utf8'))).toEqual({
      class: 'json', extension: '.json', format: 'JSON', nonessential: true, prettyPrint: true,
    });
    await writeFile(join(args[3], 'water.json'), JSON.stringify(skeleton('./my images/')));
  });
  const result = await importSpineProject(executable, source, runner);
  expect(result.skeletons).toHaveLength(1);
  expect(result.skeletons[0]).toMatchObject({ name: 'water', boneCount: 1, animationCount: 1 });
  expect(JSON.parse(result.skeletons[0].json).skeleton.images).toBe(join(root, 'my images').replace(/\\/g, '/'));
  expect(JSON.parse(result.skeletons[0].json).animations).toEqual({ idle: {} });
  expect(await readFile(source, 'utf8')).toBe('original source');
  await expect(stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(runner).toHaveBeenCalledOnce();
});

test.each([undefined, ''])('uses adjacent images when image directory is %s', async images => {
  const { root, source, executable } = await fixture();
  const result = await importSpineProject(executable, source, async (_exe, args) => {
    await writeFile(join(args[3], 'water.json'), JSON.stringify(skeleton(images)));
  });
  expect(JSON.parse(result.skeletons[0].json).skeleton.images).toBe(join(root, 'images').replace(/\\/g, '/'));
});

test('retains an absolute image directory and reads a UTF-8 BOM', async () => {
  const { source, executable } = await fixture();
  const absoluteImages = resolve(tmpdir(), 'shared art');
  const result = await importSpineProject(executable, source, async (_exe, args) => {
    await writeFile(join(args[3], 'water.JSON'), '\uFEFF' + JSON.stringify(skeleton(absoluteImages)));
  });
  expect(JSON.parse(result.skeletons[0].json).skeleton.images).toBe(absoluteImages.replace(/\\/g, '/'));
});

test('returns every exported skeleton in name order with independent image directories and counts', async () => {
  const { root, source, executable } = await fixture();
  let temporary = '';
  const result = await importSpineProject(executable, source, async (_exe, args) => {
    temporary = dirname(args[3]);
    await writeFile(join(args[3], 'zebra.json'), JSON.stringify({ ...skeleton('./zebra-art'),
      bones: [{ name: 'root' }, { name: 'child', parent: 'root' }], animations: { walk: {}, run: {} } }));
    await writeFile(join(args[3], 'ant.json'), JSON.stringify(skeleton('./ant-art')));
  });
  expect(result.skeletons.map(({ name, boneCount, animationCount }) => ({ name, boneCount, animationCount })))
    .toEqual([{ name: 'ant', boneCount: 1, animationCount: 1 }, { name: 'zebra', boneCount: 2, animationCount: 2 }]);
  expect(result.skeletons.map(item => JSON.parse(item.json).skeleton.images))
    .toEqual(['ant-art', 'zebra-art'].map(dir => join(root, dir).replace(/\\/g, '/')));
  await expect(stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readFile(source, 'utf8')).toBe('original source');
});

test('reports an invalid second skeleton instead of silently importing an incomplete project', async () => {
  const { source, executable } = await fixture();
  let temporary = '';
  await expect(importSpineProject(executable, source, async (_exe, args) => {
    temporary = dirname(args[3]);
    await writeFile(join(args[3], 'first.json'), JSON.stringify(skeleton()));
    await writeFile(join(args[3], 'second.json'), '{broken');
  })).rejects.toThrow("invalid JSON in 'second.json'");
  await expect(stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
});

test.each([
  ['zero', 'did not export'], ['invalid', 'invalid JSON'],
  ['shape', 'valid skeleton'], ['bones', 'valid skeleton'], ['slots', 'valid skeleton'],
])('rejects %s output and removes temporary exports', async (mode, message) => {
  const { source, executable } = await fixture();
  let temporary = '';
  await expect(importSpineProject(executable, source, async (_exe, args) => {
    temporary = dirname(args[3]);
    if (mode === 'zero') return;
    const value = mode === 'shape' ? { bones: [] } : mode === 'bones' ? { ...skeleton(), bones: [{}] }
      : mode === 'slots' ? { ...skeleton(), slots: [{ name: 'bad' }] } : skeleton();
    await writeFile(join(args[3], 'water.json'), mode === 'invalid' ? '{oops' : JSON.stringify(value));
  })).rejects.toThrow(message);
  await expect(stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readFile(source, 'utf8')).toBe('original source');
});

test.each([false, true])('cleans up after a runner failure (timeout=%s)', async killed => {
  const { source, executable } = await fixture();
  let temporary = '';
  await expect(importSpineProject(executable, source, async (_exe, args) => {
    temporary = dirname(args[3]);
    throw Object.assign(new Error('mock failure'), { killed });
  })).rejects.toThrow(killed ? 'timed out' : 'could not export');
  await expect(stat(temporary)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('rejects invalid input paths before starting Spine', async () => {
  const { executable } = await fixture();
  const runner = vi.fn<SpineRunner>();
  await expect(importSpineProject(executable, 'relative.spine', runner)).rejects.toThrow('absolute path');
  await expect(importSpineProject(executable, resolve('wrong.json'), runner)).rejects.toThrow('.spine');
  expect(runner).not.toHaveBeenCalled();
});
