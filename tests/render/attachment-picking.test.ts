import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { convertRegionToMesh } from '../../src/core/edit-mesh';
import { createImage, setPixel } from '../../src/io/image';
import { attachmentAt } from '../../src/render/attachment-picking';
import { buildDoc } from '../helpers/build';

function fixture() {
  const doc = buildDoc({ bones: [['root', null]],
    slots: [['back', 'root', { attachmentName: 'back' }], ['front', 'root', { attachmentName: 'front' }]],
    regions: [['back', 'back', { width: 10, height: 10 }], ['front', 'front', { width: 10, height: 10 }]] });
  const back = createImage(10, 10), front = createImage(10, 10);
  back.data.fill(255); setPixel(front, 5, 2, [255, 255, 255, 255]);
  return { doc, images: new Map([['back', back], ['front', front]]) };
}
test('picks visible pixels front to back, passes through PNG transparency, and misses empty space', () => {
  const { doc, images } = fixture(), skin = doc.skins[0], pose = poseAt(doc, null, 0, skin);
  expect(attachmentAt(doc, pose, skin, images, 0.5, 2.5)).toBe(doc.slots[1].id);
  expect(attachmentAt(doc, pose, skin, images, 0.5, -2.5)).toBe(doc.slots[0].id);
  expect(attachmentAt(doc, pose, skin, images, 20, 20)).toBeNull();
  pose.drawOrder.reverse();
  expect(attachmentAt(doc, pose, skin, images, 0.5, 2.5)).toBe(doc.slots[0].id);
  pose.slots[0].attachmentKey = null; pose.slots[1].color.a = 0;
  expect(attachmentAt(doc, pose, skin, images, 0.5, 2.5)).toBeNull();
});
test('picks transformed meshes using their UVs', () => {
  const base = fixture(), doc = convertRegionToMesh(base.doc, base.doc.skins[0].id, base.doc.slots[1].id, 'front');
  doc.bones[0].x = 40; doc.bones[0].rotation = 90;
  const pose = poseAt(doc, null, 0, doc.skins[0]);
  expect(attachmentAt(doc, pose, doc.skins[0], base.images, 37.5, 0.5)).toBe(doc.slots[1].id);
  expect(attachmentAt(doc, pose, doc.skins[0], base.images, 0.5, 2.5)).toBeNull();
});
test('clipped pixels cannot be picked and hidden end slots still end clipping', () => {
  const { doc, images } = fixture();
  doc.slots.unshift({ ...doc.slots[0], id: 'clip-slot', name: 'clip', attachmentName: 'clip' });
  doc.skins[0].entries.push({ slotId: 'clip-slot', key: 'clip', attachment: { type: 'preserved', spineType: 'clipping',
    raw: { vertexCount: 4, vertices: [0, -5, 5, -5, 5, 5, 0, 5], end: 'back' } } });
  const pose = poseAt(doc, null, 0, doc.skins[0]);
  expect(attachmentAt(doc, pose, doc.skins[0], images, -2, 0)).toBeNull();
  expect(attachmentAt(doc, pose, doc.skins[0], images, 2, 0)).toBe(doc.slots[1].id);
  pose.slots[1].attachmentKey = null;
  images.get('front')!.data.fill(255);
  expect(attachmentAt(doc, pose, doc.skins[0], images, -2, 0)).toBe(doc.slots[2].id);
});
