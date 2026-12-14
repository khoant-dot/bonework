import { expect, test } from 'vitest';
import { createAnimation } from '../../src/core/model';
import { scaleDoc } from '../../src/io/scale';
import { heroDoc } from '../helpers/hero';

test('export scaling follows Spine 3.8 units for constraints, keyed paths, deform and polygon weights', () => {
  const doc = heroDoc(), slotId = doc.slots[0].id;
  doc.extras = {
    ik: [{ name: 'ik', softness: 12, mix: 0.5 }],
    transform: [{ name: 'follow', x: 8, y: -6, rotation: 45, scaleX: 0.2 }],
    path: [{ name: 'fixed', positionMode: 'fixed', spacingMode: 'length', position: 20, spacing: 10 },
      { name: 'percent', positionMode: 'percent', spacingMode: 'percent', position: 0.3, spacing: 0.2 }],
  };
  doc.skins[0].entries.push(...[
    { type: 'path', vertexCount: 2, vertices: [0, 0, 8, 10], lengths: [20] },
    { type: 'clipping', vertexCount: 2, vertices: [1, 0, 8, 10, 1, 2, 0, 4, 6, 0.3, 1, 12, 14, 0.7] },
    { type: 'point', x: 12, y: 10, rotation: 45 },
    { type: 'linkedmesh', parent: 'mesh', width: 8, height: 10 },
  ].map(raw => ({ slotId, key: raw.type, attachment: { type: 'preserved' as const, spineType: raw.type, raw } })));
  const animation = createAnimation('move');
  animation.preserved = {
    ik: { ik: [{ softness: 10, mix: 0.3, time: 0.2 }] },
    path: { fixed: { position: [{ position: 16 }], spacing: [{ spacing: 12 }], mix: [{ rotateMix: 0.5 }] },
      percent: { position: [{ position: 0.6 }], spacing: [{ spacing: 0.4 }] } },
    deform: { default: { a: { mesh: [{ vertices: [] }, { offset: 2, vertices: [8, 6], time: 1, curve: [0.1, 0.2, 0.3, 0.4] }] } } },
    ffd: { default: { a: { mesh: [{ vertices: [4, 2] }] } } },
    custom: { vertices: [10, 20] },
  };
  doc.animations.push(animation);
  const before = structuredClone(doc), scaled = scaleDoc(doc, 0.5);
  expect(scaled.extras).toEqual({
    ik: [{ name: 'ik', softness: 6, mix: 0.5 }],
    transform: [{ name: 'follow', x: 4, y: -3, rotation: 45, scaleX: 0.2 }],
    path: [{ name: 'fixed', positionMode: 'fixed', spacingMode: 'length', position: 10, spacing: 5 },
      { name: 'percent', positionMode: 'percent', spacingMode: 'percent', position: 0.3, spacing: 0.2 }],
  });
  const attachments = scaled.skins[0].entries.slice(2).map(e => e.attachment);
  expect(attachments[0]).toMatchObject({ raw: { vertices: [0, 0, 4, 5], lengths: [10] } });
  expect(attachments[1]).toMatchObject({ raw: { vertices: [1, 0, 4, 5, 1, 2, 0, 2, 3, 0.3, 1, 6, 7, 0.7] } });
  expect(attachments[2]).toMatchObject({ raw: { x: 6, y: 5, rotation: 45 } });
  expect(attachments[3]).toMatchObject({ raw: { width: 4, height: 5 } });
  expect(scaled.animations[0].preserved).toMatchObject({
    ik: { ik: [{ softness: 5, mix: 0.3, time: 0.2 }] },
    path: { fixed: { position: [{ position: 8 }], spacing: [{ spacing: 6 }], mix: [{ rotateMix: 0.5 }] },
      percent: { position: [{ position: 0.6 }], spacing: [{ spacing: 0.4 }] } },
    deform: { default: { a: { mesh: [{ vertices: [] }, { offset: 2, vertices: [4, 3], time: 1, curve: [0.1, 0.2, 0.3, 0.4] }] } } },
    ffd: { default: { a: { mesh: [{ vertices: [2, 1] }] } } }, custom: { vertices: [10, 20] },
  });
  expect(doc).toEqual(before);
});
