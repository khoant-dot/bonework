import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { expectEquivalent, toComparable } from '../helpers/comparable';
const fx = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8');

test.each(['mini-38.json', 'mini-36.json'])('round-trips %s', (name) => {
  const d1 = readSpineJson(fx(name)).doc;
  const d2 = readSpineJson(writeSpineJson(d1)).doc;
  expectEquivalent(toComparable(d2), toComparable(d1));
});
test('writes 3.8 shape', () => {
  const src = JSON.parse(fx('mini-38.json'));
  const out = JSON.parse(writeSpineJson(readSpineJson(fx('mini-38.json')).doc));
  expect(out.skeleton).toMatchObject({ spine: '3.8.99', images: './images/', fps: 24 });
  expect(out.skeleton.hash).toMatch(/^[A-Za-z0-9+/]{27}$/);
  expect(out.bones[0]).toEqual({ name: 'root' });
  expect(out.bones[1]).toEqual({ name: 'body', parent: 'root', length: 40, rotation: 15, x: 10, y: 20, scaleX: 0.9 });
  expect(out.bones[2]).toEqual({ name: 'arm', parent: 'body', x: 30, transform: 'noScale', color: 'ff0000ff' });
  expect(out.bones[3]).toEqual({ name: 'constructor', parent: 'root', skin: true });
  expect(out.slots).toEqual(src.slots);
  expect(Array.isArray(out.skins)).toBe(true);
  const body = out.skins[0].attachments.body;
  expect(body.body).toEqual({ x: 5, y: -3, rotation: 90, width: 64, height: 32 });
  expect(body.body2).toEqual({ name: 'alt/body2', path: 'parts/body2', width: 10, height: 10 });
  expect(Object.prototype.hasOwnProperty.call(body, '__proto__')).toBe(true);
  expect(out.skins[0].attachments.arm.arm.vertices).toEqual(src.skins[0].attachments.arm.arm.vertices);
  expect(out.skins[0].attachments.arm.box).toEqual(src.skins[0].attachments.arm.box);
  expect(out.skins[1].bones).toEqual(['constructor']);
  const idle = out.animations.idle;
  expect(idle.bones.body.rotate).toEqual([{ curve: 0.25, c3: 0.75 }, { time: 0.5, angle: 30 }]);
  expect(idle.bones.body.translate).toEqual([{}, { time: 1, x: 10, curve: 'stepped' }, { time: 1.5, x: 20, y: 5 }]);
  expect(idle.bones.body.scale).toEqual([{ x: 2 }]);
  expect(idle.slots.body.attachment).toEqual([{ time: 0.5, name: 'body2' }, { time: 1, name: null }]);
  expect(idle.slots.arm.twoColor).toEqual(src.animations.idle.slots.arm.twoColor);
  expect(idle.drawOrder).toEqual([{ time: 0.5, offsets: [{ slot: 'body', offset: 2 }] }, { time: 1 }]);
  expect(idle.deform).toEqual(src.animations.idle.deform); expect(idle.events).toEqual(src.animations.idle.events);
  expect(out.ik).toEqual(src.ik); expect(out.events).toEqual(src.events);
});
test('3.6 input is written as 3.8', () => {
  const out = JSON.parse(writeSpineJson(readSpineJson(fx('mini-36.json')).doc));
  expect(out.skeleton.spine).toBe('3.8.99'); expect(Array.isArray(out.skins)).toBe(true);
  expect(out.animations.blink.bones.body.rotate[0]).toEqual({ curve: 0.25, c3: 0.75 });
});
test('reads spine 3.8.75 input and writes spine 3.8.99', () => {
  const text = fx('mini-38.json');
  expect(text).toContain('"spine": "3.8.75"');
  const out = JSON.parse(writeSpineJson(readSpineJson(text).doc));
  expect(out.skeleton.spine).toBe('3.8.99');
});
test('deterministic, rounded, hash changes with content', () => {
  const doc = readSpineJson(fx('mini-38.json')).doc;
  expect(writeSpineJson(doc)).toBe(writeSpineJson(doc));
  const changed = { ...doc, bones: doc.bones.map((b, i) => (i === 1 ? { ...b, x: 0.1 + 0.2 } : b)) };
  const out = JSON.parse(writeSpineJson(changed));
  expect(out.bones[1].x).toBe(0.3);
  expect(out.skeleton.hash).not.toBe(JSON.parse(writeSpineJson(doc)).skeleton.hash);
});
