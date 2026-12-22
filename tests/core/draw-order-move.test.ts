import { expect, test } from 'vitest';
import { addImageSlot, dropIndex, moveInOrder, moveSlotToSetupIndex } from '../../src/core/edit-attachments';
import { createDoc } from '../../src/core/model';

test('an item moves to any place of an order; the same array comes back when nothing moves', () => {
  const order = ['a', 'b', 'c', 'd'];
  expect(moveInOrder(order, 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
  expect(moveInOrder(order, 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
  expect(moveInOrder(order, 'b', 99)).toEqual(['a', 'c', 'd', 'b']);   // clamped to the end
  expect(moveInOrder(order, 'c', -5)).toEqual(['c', 'a', 'b', 'd']);   // clamped to the start
  expect(moveInOrder(order, 'b', 1)).toBe(order);
  expect(moveInOrder(order, 'missing', 0)).toBe(order);
  expect(order).toEqual(['a', 'b', 'c', 'd']);
});

test('a row dropped before or after another row lands at the index it will have afterwards', () => {
  const order = ['a', 'b', 'c'];
  expect(dropIndex(order, 'a', 'c', true)).toBe(2);    // a after c: b c a
  expect(dropIndex(order, 'a', 'c', false)).toBe(1);   // a before c: b a c
  expect(dropIndex(order, 'c', 'a', false)).toBe(0);   // c before a: c a b
  expect(dropIndex(order, 'c', 'a', true)).toBe(1);    // c after a: a c b
  // Next to itself, or on itself, it stays where it is.
  expect(dropIndex(order, 'a', 'b', false)).toBe(0);
  expect(dropIndex(order, 'b', 'a', true)).toBe(1);
  expect(dropIndex(order, 'b', 'b', false)).toBe(1);
  expect(dropIndex(order, 'b', 'b', true)).toBe(1);
  expect(dropIndex(order, 'a', 'missing', true)).toBe(0);
});

test('a slot moves to any index of the setup draw order', () => {
  let doc = createDoc();
  for (const name of ['back', 'middle', 'front']) doc = addImageSlot(doc, doc.bones[0].id, name, 4, 4);
  const [back, , front] = doc.slots.map(slot => slot.id);
  const names = (next: typeof doc) => next.slots.map(slot => slot.name);
  expect(names(moveSlotToSetupIndex(doc, back, 2))).toEqual(['middle', 'front', 'back']);
  expect(names(moveSlotToSetupIndex(doc, front, 0))).toEqual(['front', 'back', 'middle']);
  expect(moveSlotToSetupIndex(doc, back, 0)).toBe(doc);
  expect(() => moveSlotToSetupIndex(doc, 'missing', 0)).toThrow(/no longer exists/);
  expect(names(doc)).toEqual(['back', 'middle', 'front']);
});
