import { expect, test } from 'vitest';
import { addSkin } from '../../src/core/edit-attachments';
import { resolveRenderableAttachment } from '../../src/core/linked-mesh';
import type { MeshAttachment, RegionAttachment, SkeletonDoc } from '../../src/core/model';
import { addSkinNamedAfter, applySkinFolder, imagesNoLongerDrawn, matchSkinFolder } from '../../src/core/skin-folder';
import { renameSkin } from '../../src/core/skin-management';
import { buildDoc } from '../helpers/build';

const WHITE = { r: 1, g: 1, b: 1, a: 1 };
function bodyMesh(): MeshAttachment {
  return { type: 'mesh', name: 'body', color: { ...WHITE }, uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3],
    vertices: { weighted: false, xy: [0, 0, 10, 0, 10, 10, 0, 10] }, hull: 4, width: 10, height: 10 };
}

/** A rig with a region, a mesh and two images that share a file name in different folders; one more skin called `name`. */
function rig(name = 'red') {
  let doc: SkeletonDoc = buildDoc({
    bones: [['root', null]],
    slots: [['head', 'root'], ['body', 'root'], ['armL', 'root'], ['legL', 'root']],
    regions: [['head', 'head', { x: 5, y: 7, rotation: 30, width: 20, height: 10 }],
      ['armL', 'arm/left', { width: 4, height: 4 }], ['legL', 'leg/left', { width: 4, height: 4 }]],
  });
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'body', attachment: bodyMesh() });
  doc = addSkin(doc).doc;
  doc = renameSkin(doc, doc.skins[1].id, name);
  const slot = (slotName: string) => doc.slots.find(item => item.name === slotName)!.id;
  return { doc, skin: doc.skins[1].id, slot };
}
const sizes = (...files: string[]) => new Map(files.map(file => [file, { width: 40, height: 24 }]));

test('a PNG goes to the image of the same name, whatever the letter case; folders tell apart images that share a file name', () => {
  const { doc, skin, slot } = rig();
  const plan = matchSkinFolder(doc, skin, ['Head.PNG', 'arm/left.png', 'leg/left.png', 'notes/readme.png']);
  expect(plan.matches).toEqual([
    { file: 'Head.PNG', slotId: slot('head'), key: 'head', image: 'red/Head' },
    { file: 'arm/left.png', slotId: slot('armL'), key: 'arm/left', image: 'red/arm/left' },
    { file: 'leg/left.png', slotId: slot('legL'), key: 'leg/left', image: 'red/leg/left' },
  ]);
  expect(plan.unmatched).toEqual(['notes/readme.png']);
  // A folder that holds the images one level deeper still matches by the end of the path, and the arm's PNG
  // is not given to the leg only because both files are called "left".
  expect(matchSkinFolder(doc, skin, ['export/arm/left.png']).matches).toEqual([
    { file: 'export/arm/left.png', slotId: slot('armL'), key: 'arm/left', image: 'red/export/arm/left' },
  ]);
});

test('a region keeps its place in the new skin and takes the new image and its size; the default skin is not touched', () => {
  const { doc, skin, slot } = rig();
  const { matches } = matchSkinFolder(doc, skin, ['head.png']);
  const next = applySkinFolder(doc, skin, matches, sizes('head.png'));
  expect(next.skins[0]).toBe(doc.skins[0]);
  expect(next.skins[1].entries).toHaveLength(1);
  const entry = next.skins[1].entries[0], own = entry.attachment as RegionAttachment;
  expect({ slotId: entry.slotId, key: entry.key }).toEqual({ slotId: slot('head'), key: 'head' });
  expect(own).toMatchObject({ type: 'region', name: 'red/head', x: 5, y: 7, rotation: 30, width: 40, height: 24 });
  expect(own.path).toBeUndefined();
  expect(doc.skins[1].entries).toHaveLength(0); // the source doc is unchanged
});

test('a mesh becomes a linked mesh of the original, so the new image follows its vertices and deform keys', () => {
  const { doc, skin, slot } = rig();
  const { matches } = matchSkinFolder(doc, skin, ['body.png']);
  const next = applySkinFolder(doc, skin, matches, sizes('body.png'));
  const own = next.skins[1].entries[0].attachment;
  expect(own).toEqual({ type: 'preserved', spineType: 'linkedmesh', raw: { type: 'linkedmesh', parent: 'body', path: 'red/body', width: 40, height: 24 } });
  const drawn = resolveRenderableAttachment(next, next.skins[1], slot('body'), 'body')!;
  expect(drawn.image).toBe('red/body');
  expect((drawn.attachment as MeshAttachment).vertices).toEqual(bodyMesh().vertices);
  expect({ skin: drawn.deformSkin, key: drawn.deformKey }).toEqual({ skin: 'default', key: 'body' });
});

test('a second folder replaces what the first one set, and a mesh the skin owns keeps its own vertices', () => {
  const { doc, skin, slot } = rig();
  const own = { ...bodyMesh(), vertices: { weighted: false as const, xy: [1, 1, 9, 1, 9, 9, 1, 9] } };
  doc.skins[1].entries.push({ slotId: slot('body'), key: 'body', attachment: own });
  const first = applySkinFolder(doc, skin, matchSkinFolder(doc, skin, ['head.png', 'body.png']).matches, sizes('head.png', 'body.png'));
  const again = matchSkinFolder(first, skin, ['v2/head.png', 'v2/body.png']);
  const second = applySkinFolder(first, skin, again.matches, new Map(again.matches.map(match => [match.file, { width: 64, height: 32 }])));
  expect(second.skins[1].entries.map(entry => entry.key).sort()).toEqual(['body', 'head']);
  const body = second.skins[1].entries.find(entry => entry.key === 'body')!.attachment as MeshAttachment;
  expect(body).toMatchObject({ type: 'mesh', name: 'red/v2/body', width: 64, height: 32, vertices: own.vertices });
  expect(second.skins[1].entries.find(entry => entry.key === 'head')!.attachment).toMatchObject({ name: 'red/v2/head', x: 5, width: 64 });
});

test('an image that another skin draws is never overwritten', () => {
  // The skin is called "arm", so left.png would be stored as arm/left: the name of an image of the default skin.
  const { doc, skin } = rig('arm');
  const plan = matchSkinFolder(doc, skin, ['left.png']);
  expect(plan.matches.map(match => match.image)).toEqual(['arm/left_2', 'arm/left_2']);
  // Image files differ only by letter case on Windows and macOS, so that is not a free name either.
  const upper = rig('ARM');
  expect(matchSkinFolder(upper.doc, upper.skin, ['left.png']).matches.map(match => match.image)).toEqual(['ARM/left_2', 'ARM/left_2']);
});

test('the images a replacement leaves without any attachment are listed, so they can be dropped', () => {
  const { doc, skin } = rig();
  const first = applySkinFolder(doc, skin, matchSkinFolder(doc, skin, ['head.png', 'body.png']).matches, sizes('head.png', 'body.png'));
  expect(imagesNoLongerDrawn(doc, first)).toEqual([]);
  const again = matchSkinFolder(first, skin, ['v2/head.png']);
  const second = applySkinFolder(first, skin, again.matches, sizes('v2/head.png'));
  expect(imagesNoLongerDrawn(first, second)).toEqual(['red/head']); // red/body is still drawn
});

test('a key that only another skin has is copied from that skin', () => {
  const { doc, skin, slot } = rig();
  const withBlue = addSkin(doc).doc;
  withBlue.skins[2].entries.push({ slotId: slot('head'), key: 'hat',
    attachment: { type: 'region', name: 'blue/hat', x: 3, y: 0, rotation: 0, scaleX: 1, scaleY: 1, width: 8, height: 8, color: { ...WHITE } } });
  const plan = matchSkinFolder(withBlue, skin, ['hat.png']);
  expect(plan.matches).toEqual([{ file: 'hat.png', slotId: slot('head'), key: 'hat', image: 'red/hat' }]);
  const next = applySkinFolder(withBlue, skin, plan.matches, sizes('hat.png'));
  expect(next.skins[1].entries[0].attachment).toMatchObject({ type: 'region', name: 'red/hat', x: 3, width: 40 });
});

test('applying needs the size of every matched file', () => {
  const { doc, skin } = rig();
  const { matches } = matchSkinFolder(doc, skin, ['head.png']);
  expect(() => applySkinFolder(doc, skin, matches, new Map())).toThrow(/head\.png/);
  expect(() => applySkinFolder(doc, 'missing', matches, sizes('head.png'))).toThrow(/no longer exists/);
});

test('a skin made for a folder is named after it, with a number when the name is taken', () => {
  const { doc } = rig();
  const blue = addSkinNamedAfter(doc, 'blue');
  expect(blue.skin.name).toBe('blue');
  expect(blue.doc.skins.at(-1)).toBe(blue.skin);
  expect(addSkinNamedAfter(doc, ' red ').skin.name).toBe('red2');
  expect(addSkinNamedAfter(doc, 'default').skin.name).toBe('default2');
  expect(addSkinNamedAfter(doc, '  ').skin.name).toBe('skin');
});
