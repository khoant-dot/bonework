import { expect, test } from 'vitest';
import { duplicateAnimation, removeAnimation, renameAnimation, suggestAnimationCopyName } from '../../src/core/animation-management';
import { createAnimation, createDoc, createSlot, LINEAR } from '../../src/core/model';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

function fixture() {
  const doc = createDoc();
  const bone = doc.bones[0];
  const slot = createSlot('body', bone.id);
  doc.slots.push(slot);
  const animation = createAnimation('walk');
  animation.bones[bone.id] = {
    rotate: [{ time: 0, angle: 15, curve: { type: 'bezier', cx1: 0.2, cy1: 0.3, cx2: 0.7, cy2: 0.8 } }],
    translate: [{ time: 0.5, x: 3, y: 4, curve: LINEAR }],
    scale: [{ time: 0, x: 1.2, y: 0.8, curve: LINEAR }],
    shear: [{ time: 0, x: 0, y: 5, curve: LINEAR }],
  };
  animation.slots[slot.id] = {
    attachment: [{ time: 0, name: null }, { time: 0.5, name: 'body' }],
    color: [{ time: 0, color: { r: 0.2, g: 0.3, b: 0.4, a: 1 }, curve: LINEAR }],
    preserved: { twoColor: [{ time: 0, light: 'ffffffff', dark: '112233' }] },
  };
  animation.drawOrder = [{ time: 0, order: null }, { time: 0.5, order: [slot.id] }];
  animation.preserved = {
    ik: { arm: [{ time: 0, mix: 0.5, bendPositive: false }] },
    transform: { follow: [{ time: 0, rotateMix: 0.4 }] },
    paths: { trail: { position: [{ time: 0, position: 12 }] } },
    events: [{ time: 0.5, name: 'step', int: 4 }],
    deform: { default: { body: { body: [{ time: 0.5, vertices: [1, 2, 3, 4] }] } } },
  };
  doc.animations = [animation, createAnimation('idle')];
  return { doc, animation, bone, slot };
}

test('rename trims the name and preserves animation identity and every key', () => {
  const { doc, animation } = fixture();
  const renamed = renameAnimation(doc, animation.id, '  run  ');
  expect(renamed.animations[0]).toEqual({ ...animation, name: 'run' });
  expect(renamed.animations[0].bones).toBe(animation.bones);
  expect(renamed.animations[1]).toBe(doc.animations[1]);
  expect(renamed.bones).toBe(doc.bones);
  expect(doc.animations[0].name).toBe('walk');
  expect(renameAnimation(doc, animation.id, ' walk ')).toBe(doc);
});

test('rename and duplicate reject empty names, collisions, and missing source animations without changing the document', () => {
  const { doc, animation } = fixture();
  const before = JSON.stringify(doc);
  for (const action of [renameAnimation, duplicateAnimation]) {
    expect(() => action(doc, animation.id, ' \t ')).toThrow('cannot be empty');
    expect(() => action(doc, animation.id, ' idle ')).toThrow('already exists');
    expect(() => action(doc, 'missing', 'run')).toThrow('no longer exists');
  }
  expect(() => duplicateAnimation(doc, animation.id, 'walk')).toThrow('already exists');
  expect(JSON.stringify(doc)).toBe(before);
});

test('duplicate preserves all timeline data with fresh identity and no shared mutable descendants', () => {
  const { doc, animation, bone, slot } = fixture();
  const duplicated = duplicateAnimation(doc, animation.id, '  run  ');
  const copy = duplicated.animations.at(-1)!;
  expect(copy.id).not.toBe(animation.id);
  expect(copy).toEqual({ ...animation, id: copy.id, name: 'run' });
  expect(duplicated.animations.slice(0, -1)).toEqual(doc.animations);
  expect(duplicated.bones).toBe(doc.bones);
  const assertIndependent = (original: unknown, cloned: unknown): void => {
    if (original === null || typeof original !== 'object') return;
    expect(cloned).not.toBe(original);
    for (const key of Object.keys(original)) {
      assertIndependent((original as Record<string, unknown>)[key], (cloned as Record<string, unknown>)[key]);
    }
  };
  assertIndependent(animation, copy);
  copy.bones[bone.id].rotate![0].angle = 90;
  copy.slots[slot.id].color![0].color.a = 0;
  copy.drawOrder![1].order!.push('another-slot');
  const deform = copy.preserved.deform as { default: { body: { body: { vertices: number[] }[] } } };
  deform.default.body.body[0].vertices[0] = 999;
  expect(animation.bones[bone.id].rotate![0].angle).toBe(15);
  expect(animation.slots[slot.id].color![0].color.a).toBe(1);
  expect(animation.drawOrder![1].order).toEqual([slot.id]);
  expect(animation.preserved.deform).toEqual({ default: { body: { body: [{ time: 0.5, vertices: [1, 2, 3, 4] }] } } });
});

test('automatic duplicate names skip existing names and copies always get distinct IDs', () => {
  const { doc, animation } = fixture();
  doc.animations.push(createAnimation('walk copy'), createAnimation('walk copy 3'));
  expect(suggestAnimationCopyName(doc.animations, animation.name)).toBe('walk copy 2');
  const once = duplicateAnimation(doc, animation.id);
  const twice = duplicateAnimation(once, animation.id);
  expect(once.animations.at(-1)!.name).toBe('walk copy 2');
  expect(twice.animations.at(-1)!.name).toBe('walk copy 4');
  expect(new Set(twice.animations.map(item => item.id)).size).toBe(twice.animations.length);
});

test('duplicate preserves special JSON keys as own data properties', () => {
  const { doc, animation } = fixture();
  animation.preserved.custom = JSON.parse('{"__proto__":{"vertices":[1,2]},"constructor":{"value":3}}');
  const copy = duplicateAnimation(doc, animation.id).animations.at(-1)!;
  expect(copy.preserved.custom).toEqual(animation.preserved.custom);
  expect(Object.hasOwn(copy.preserved.custom as object, '__proto__')).toBe(true);
  expect(Object.getPrototypeOf(copy.preserved.custom)).toBe(Object.prototype);
  expect((copy.preserved.custom as Record<string, unknown>).__proto__).not.toBe(
    (animation.preserved.custom as Record<string, unknown>).__proto__);
});

test('renamed and duplicated animation keys survive Spine JSON export and reimport', () => {
  const { doc, animation } = fixture();
  const before = JSON.parse(writeSpineJson(doc)).animations.walk;
  const renamed = renameAnimation(doc, animation.id, 'run');
  const duplicated = duplicateAnimation(renamed, animation.id, 'jump');
  const exported = JSON.parse(writeSpineJson(duplicated));
  expect(exported.animations.walk).toBeUndefined();
  expect(exported.animations.run).toEqual(before);
  expect(exported.animations.jump).toEqual(before);
  const reopened = readSpineJson(JSON.stringify(exported)).doc;
  expect(reopened.animations.map(item => item.name)).toEqual(['run', 'idle', 'jump']);
  expect(JSON.parse(writeSpineJson(reopened)).animations).toEqual(exported.animations);
});

test('remove only the selected animation, including the last animation, without mutating input', () => {
  const { doc, animation } = fixture();
  const removed = removeAnimation(doc, animation.id);
  expect(removed.animations).toEqual([doc.animations[1]]);
  expect(removed.animations[0]).toBe(doc.animations[1]);
  expect(doc.animations[0]).toBe(animation);
  expect(doc.animations).toHaveLength(2);
  expect(removed.extras).toBe(doc.extras);
  expect(removeAnimation(removed, removed.animations[0].id).animations).toEqual([]);
  expect(() => removeAnimation(doc, 'missing')).toThrow('no longer exists');
});
