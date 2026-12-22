import { expect, test } from 'vitest';
import { withoutNotExported } from '../../src/core/spine-project-data';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

const MESH = { type: 'mesh', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 10, 0, 10, 10], hull: 3 };
const KEYS = [{ vertices: [1, 1] }, { time: 1 }];

/** A skeleton as Bonework reads it from a Spine project that has Export switched off for some of its items. */
function projectJson(notExported: unknown): string {
  return JSON.stringify({
    skeleton: { spine: '3.8.75', bonework: { notExported } },
    bones: [{ name: 'root' }],
    slots: [{ name: 'body', bone: 'root', attachment: 'shape' }, { name: 'hat', bone: 'root', attachment: 'cap' }],
    skins: [
      { name: 'default', attachments: { body: { shape: MESH, sketch: MESH } } },
      { name: 'draft', attachments: { hat: { cap: MESH } } },
      { name: 'final', attachments: { hat: { cap: MESH } } },
    ],
    animations: {
      wave: { deform: {
        default: { body: { shape: KEYS, sketch: KEYS } },
        draft: { hat: { cap: KEYS } },
        final: { hat: { cap: KEYS } },
      } },
    },
  });
}

test('an export has no deform keys for an attachment or a skin that is not exported', () => {
  const { doc } = readSpineJson(projectJson({ attachments: [{ skin: null, slot: 'body', key: 'sketch' }], skins: ['draft'], animations: [] }));
  const exported = JSON.parse(writeSpineJson(withoutNotExported(doc)));
  expect(Object.keys(exported.animations.wave.deform)).toEqual(['default', 'final']);
  expect(Object.keys(exported.animations.wave.deform.default.body)).toEqual(['shape']);
  expect(exported.skins.map((skin: { name: string }) => skin.name)).toEqual(['default', 'final']);
});

test('a slot keeps a setup attachment that another exported skin still has', () => {
  const { doc } = readSpineJson(projectJson({ attachments: [{ skin: null, slot: 'body', key: 'shape' }], skins: ['draft'], animations: [] }));
  const exported = JSON.parse(writeSpineJson(withoutNotExported(doc)));
  expect(exported.slots).toEqual([{ name: 'body', bone: 'root' }, { name: 'hat', bone: 'root', attachment: 'cap' }]);
});

test('a document without Export switches is exported as it is', () => {
  const { doc } = readSpineJson(projectJson(undefined));
  expect(withoutNotExported(doc)).toBe(doc);
});
