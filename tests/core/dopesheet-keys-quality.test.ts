import { expect, test } from 'vitest';
import { createAnimation, createDoc, createSlot, LINEAR, type Curve } from '../../src/core/model';
import { copyGraphKeys, deleteGraphKeys, moveTimelineKeys, pasteGraphKeys, retimeTimelineKeys, sameTimelineKey, timelineIdentity,
  type GraphKeySelection, type TimelineTarget } from '../../src/core/graph-clipboard';
import { curvePercent } from '../../src/core/curve';
import { dopesheetTracks } from '../../src/core/dopesheet-tracks';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { removeIkConstraint } from '../../src/core/edit-ik';
import { removeTransformConstraint } from '../../src/core/transform-constraint';
import { removePathConstraint } from '../../src/core/path-constraint';

const curve: Curve = { type: 'bezier', cx1: 0.2, cy1: -0.3, cx2: 0.8, cy2: 1.2 };
function freeze(value: unknown): void {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
}
function fixture() {
  const doc = createDoc(); doc.fps = 24;
  const animation = createAnimation('mixed'), boneId = doc.bones[0].id;
  const slot = createSlot('art', boneId), other = createSlot('overlay', boneId);
  doc.slots.push(slot, other); doc.animations.push(animation);
  doc.extras = { events: { hit: { int: 3 }, dust: {} },
    ik: [{ name: 'aim', bones: ['root'], target: 'root' }],
    transform: [{ name: 'follow', bones: ['root'], target: 'root' }],
    path: [{ name: 'rail', bones: ['root'], target: 'art' }] };
  animation.bones[boneId] = { translate: [{ time: 0.125, x: 7, y: -9, curve }] };
  animation.slots[slot.id] = {
    attachment: [{ time: 0.25, name: null }],
    color: [{ time: 0.375, color: { r: 0.2, g: 0.4, b: 0.6, a: 0.8 }, curve: LINEAR }],
  };
  animation.drawOrder = [{ time: 0.5, order: [other.id, slot.id] }];
  animation.preserved = {
    events: [{ time: 0.625, name: 'hit', int: 9, string: 'impact', volume: 0.3, balance: -0.5, custom: { keep: [1, 2] } },
      { time: 0.625, name: 'dust', float: 0.75 }],
    ik: { aim: [{ time: 0.75, mix: 0.4, bendPositive: false, softness: 8, curve: 0.2, c2: -0.3, c3: 0.8, c4: 1.2 }] },
    transform: { follow: [{ time: 0.875, rotateMix: 0.1, translateMix: 0.2, scaleMix: 0.3, shearMix: 0.4 }] },
    path: { rail: { mix: [{ time: 1, rotateMix: 0.5, translateMix: 0.75, vendor: { mode: 'spring' } }] } },
    deform: { default: { art: { shape: [{ time: 1.125, offset: 2, vertices: [3, 4], curve: 'stepped' }] } } },
    ffd: { default: { art: { legacy: [{ time: 1.25, vertices: [], custom: { keep: true } }] } } },
    vendor: { values: [] },
  };
  const x: TimelineTarget = { kind: 'bone', boneId, channel: 'translate', field: 'x' };
  const y: TimelineTarget = { ...x, field: 'y' };
  return { doc, animation, boneId, slot, other, x, y };
}
const selectionOf = (f: ReturnType<typeof fixture>): GraphKeySelection[] =>
  dopesheetTracks(f.doc, f.animation).flatMap(track => track.keys.map(key => ({ target: track.target, time: key.time, whole: true })));

test('range scaling pins either endpoint and preserves subframe spacing and complete keys across every track', () => {
  const f = fixture(), selection = selectionOf(f), before = structuredClone(f.doc);
  freeze(f.doc);
  const result = retimeTimelineKeys(f.doc, f.animation.id, selection, { kind: 'stretch', durationFrames: 17.5, anchor: 'end' });
  const source = dopesheetTracks(f.doc, f.animation), after = dopesheetTracks(result.doc, result.doc.animations[0]);
  const first = Math.min(...selection.map(k => k.time)), last = Math.max(...selection.map(k => k.time));
  const scale = (17.5 / f.doc.fps) / (last - first);
  for (const [i, track] of after.entries()) for (const [j, key] of track.keys.entries()) {
    const original = source[i].keys[j];
    expect(key.time).toBeCloseTo(last - (last - original.time) * scale, 12);
    expect({ ...key, time: original.time }).toEqual(original);
  }
  const reopened = readSpineJson(writeSpineJson(result.doc)).doc;
  const exported = dopesheetTracks(reopened, reopened.animations[0]);
  expect(exported.map(t => t.label)).toEqual(after.map(t => t.label));
  after.forEach((t, i) => t.keys.forEach((k, j) => expect(exported[i].keys[j].time).toBeCloseTo(k.time, 6)));
  expect(f.doc).toEqual(before);
});

test('reverse mirrors adjacent easing segments, keeps the outgoing boundary curve and leaves neighbouring keys alone', () => {
  const f = fixture(), asym: Curve = { type: 'bezier', cx1: 0.125, cy1: -0.5, cx2: 0.75, cy2: 1.25 };
  const reverseAsym: Curve = { type: 'bezier', cx1: 0.25, cy1: -0.25, cx2: 0.875, cy2: 1.5 };
  const keys = [0, 1, 1.5, 2.75, 3.5].map((time, i) => ({ time, x: i * 10, y: -i,
    curve: [curve, asym, LINEAR, { type: 'stepped' } as Curve, LINEAR][i] }));
  f.animation.bones[f.boneId].translate = keys; freeze(f.doc);
  const selection = keys.slice(1, 4).map(k => ({ target: f.x, time: k.time }));
  const result = retimeTimelineKeys(f.doc, f.animation.id, [...selection, { target: f.y, time: 1 }], { kind: 'reverse' });
  const next = result.doc.animations[0].bones[f.boneId].translate!;
  expect(next.map(k => [k.time, k.x, k.curve])).toEqual([
    [0, 0, curve], [1, 30, LINEAR], [2.25, 20, reverseAsym], [2.75, 10, { type: 'stepped' }], [3.5, 40, LINEAR],
  ]);
  expect(next[0]).toBe(keys[0]); expect(next[4]).toBe(keys[4]); expect(result.selection).toHaveLength(3);
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    expect(curvePercent(next[2].curve, t)).toBeCloseTo(1 - curvePercent(keys[1].curve, 1 - t), 10);
  }
  const restored = retimeTimelineKeys(result.doc, f.animation.id, result.selection, { kind: 'reverse' });
  expect(restored.doc).toEqual(f.doc);
});

test('flipping either handle past the anchor preserves event order, legacy curves and raw deform/constraint payloads', () => {
  const f = fixture(), oldCurve = [0.125, -0.5, 0.75, 1.25], newCurve = [0.25, -0.25, 0.875, 1.5];
  f.animation.preserved.ik = { aim: [{ time: 1, mix: 0, curve: 0.125, c2: -0.5, c3: 0.75, c4: 1.25 }, { time: 2, mix: 1, custom: 4 }] };
  f.animation.preserved.deform = { default: { art: { shape: [
    { time: 1, offset: 2, vertices: [1, 2], curve: oldCurve }, { time: 2, vertices: [9, 8], curve: 'stepped' },
  ] } } };
  f.animation.preserved.events = [{ time: 1, name: 'hit' }, { time: 1, name: 'dust', int: 4 }];
  const selected = selectionOf(f).filter(k => ['ik', 'deform', 'event'].includes(k.target.kind)).reverse();
  const end = retimeTimelineKeys(f.doc, f.animation.id, selected, { kind: 'stretch', anchor: 'end', durationFrames: -48 });
  expect(end.doc.animations[0].preserved.ik).toEqual({ aim: [
    { time: 2, mix: 1, custom: 4, curve: 0.25, c2: -0.25, c3: 0.875, c4: 1.5 }, { time: 4, mix: 0 },
  ] });
  expect(end.doc.animations[0].preserved.deform).toEqual({ default: { art: { shape: [
    { time: 2, vertices: [9, 8], curve: newCurve }, { time: 4, offset: 2, vertices: [1, 2], curve: 'stepped' },
  ] } } });
  expect(end.doc.animations[0].preserved.events).toEqual([{ time: 4, name: 'hit' }, { time: 4, name: 'dust', int: 4 }]);
  const start = retimeTimelineKeys(f.doc, f.animation.id, selected, { kind: 'stretch', durationFrames: -48, anchorFrame: 96 });
  expect(start.doc).toEqual(end.doc);
});

test('interleaved unselected keys do not contribute or lose their curve', () => {
  const f = fixture(); const step: Curve = { type: 'stepped' };
  const keys = [0, 1, 3].map((time, i) => ({ time, x: i, y: 0, curve: [curve, step, LINEAR][i] }));
  f.animation.bones[f.boneId].translate = keys; freeze(f.doc);
  const result = retimeTimelineKeys(f.doc, f.animation.id, [0, 3].map(time => ({ target: f.x, time })), { kind: 'reverse' });
  const actual = result.doc.animations[0].bones[f.boneId].translate!;
  expect(actual[1]).toBe(keys[1]);
  expect(actual.map(k => k.curve)).toEqual([LINEAR, step, curve]);
});

test('range edits reject occupied or export-equivalent times atomically and ignore unrelated original subframes', () => {
  const f = fixture();
  f.animation.bones[f.boneId].translate = [0, 0.0000002, 1, 2, 3].map(time => ({ time, x: time, y: time, curve }));
  const selection = [1, 2].map(time => ({ time, target: f.x })); freeze(f.doc);
  expect(() => retimeTimelineKeys(f.doc, f.animation.id, selection, { kind: 'stretch', durationFrames: 24, anchorFrame: 48 }))
    .toThrow(/already exists/);
  expect(() => retimeTimelineKeys(f.doc, f.animation.id, selection, { kind: 'stretch', durationFrames: 0.0000002 * 24 }))
    .toThrow(/already exists/);
  expect(() => retimeTimelineKeys(f.doc, f.animation.id, selection, { kind: 'stretch', durationFrames: 48, anchor: 'start', anchorFrame: -1 }))
    .toThrow(/frame 0/);
  expect(retimeTimelineKeys(f.doc, f.animation.id, selection, { kind: 'stretch', durationFrames: 24 }).doc).toBe(f.doc);
  const good = retimeTimelineKeys(f.doc, f.animation.id, selection, { kind: 'stretch', durationFrames: 12 });
  expect(good.doc.animations[0].bones[f.boneId].translate!.map(k => k.time)).toEqual([0, 0.0000002, 1, 1.5, 3]);
  expect(() => retimeTimelineKeys(f.doc, f.animation.id, selection.slice(0, 1), { kind: 'reverse' })).toThrow(/two different times/);
});

test('Dopesheet enumerates discrete and continuous rows independently without changing imported keys', () => {
  const f = fixture(), before = structuredClone(f.doc); freeze(f.doc);
  const tracks = dopesheetTracks(f.doc, f.animation);
  expect(tracks.map(track => track.target.kind)).toEqual([
    'attachment', 'slot', 'bone', 'drawOrder', 'event', 'event', 'ik', 'transform', 'path', 'deform', 'ffd',
  ]);
  expect(new Set(tracks.map(track => track.id)).size).toBe(tracks.length);
  expect(tracks.find(track => track.target.kind === 'attachment')?.group).toMatchObject({ kind: 'slot', id: f.slot.id });
  expect(tracks.find(track => track.target.kind === 'bone')?.group).toMatchObject({ kind: 'bone', id: f.boneId });
  expect(tracks.find(track => track.target.kind === 'ffd')?.keys[0].vertices).toEqual([]);
  expect(f.doc).toEqual(before);
});

test('shared identity deduplicates paired channels and deform coordinates but never distinct discrete tracks', () => {
  const f = fixture();
  expect(sameTimelineKey({ target: f.x, time: 0.125 }, { target: f.y, time: 0.125 })).toBe(true);
  const deform: TimelineTarget = { kind: 'deform', skinName: 'default', slotId: f.slot.id, attachment: 'shape', coordinate: 0 };
  expect(timelineIdentity(deform)).toBe(timelineIdentity({ ...deform, coordinate: 7 }));
  expect(sameTimelineKey({ target: { kind: 'event', name: 'hit' }, time: 1 }, { target: { kind: 'event', name: 'dust' }, time: 1 })).toBe(false);
  expect(timelineIdentity({ kind: 'slot', slotId: f.slot.id, field: 'r' })).not.toBe(timelineIdentity({ kind: 'attachment', slotId: f.slot.id }));
  expect(timelineIdentity(deform)).not.toBe(timelineIdentity({ kind: 'ffd', skinName: 'default', slotId: f.slot.id, attachment: 'shape' }));
});

test('mixed clipboard carries complete payloads, curves and reset keys across animations, with no shared payload objects', () => {
  const f = fixture(), before = structuredClone(f.doc), selections = selectionOf(f);
  const otherAnimation = createAnimation('other'); f.doc.animations.push(otherAnimation); freeze(f.doc);
  const clipboard = copyGraphKeys(f.doc, f.animation.id, [...selections, { target: f.y, time: 0.125 }]);
  expect(clipboard.items).toHaveLength(selections.length);
  expect(clipboard.items.find(item => item.target.kind === 'bone')!.key).toEqual({ time: 0.125, x: 7, y: -9, curve });
  const pasted = pasteGraphKeys(f.doc, otherAnimation.id, clipboard, 2).doc.animations[1];
  expect(pasted.bones[f.boneId].translate).toEqual([{ time: 2, x: 7, y: -9, curve }]);
  expect(pasted.slots[f.slot.id].attachment).toEqual([{ time: 2.125, name: null }]);
  expect(pasted.drawOrder).toEqual([{ time: 2.375, order: [f.other.id, f.slot.id] }]);
  expect(pasted.preserved.events).toEqual([
    { time: 2.5, name: 'hit', int: 9, string: 'impact', volume: 0.3, balance: -0.5, custom: { keep: [1, 2] } },
    { time: 2.5, name: 'dust', float: 0.75 },
  ]);
  expect(pasted.preserved.ffd).toEqual({ default: { art: { legacy: [{ time: 3.125, vertices: [], custom: { keep: true } }] } } });
  (clipboard.items.find(item => item.target.kind === 'event' && item.target.name === 'hit')!.key.custom as { keep: number[] }).keep.push(99);
  expect(pasted.preserved.events).toEqual(expect.arrayContaining([expect.objectContaining({ custom: { keep: [1, 2] } })]));
  expect(f.doc.animations[0]).toEqual(before.animations[0]);
});

test('moving a mixed selection is one immutable change, retaining curves, paired values and unknown payloads', () => {
  const f = fixture(), before = structuredClone(f.doc), selection = selectionOf(f); freeze(f.doc);
  const moved = moveTimelineKeys(f.doc, f.animation.id, [...selection, { target: f.y, time: 0.125 }], 3);
  expect(moved.selection).toHaveLength(selection.length);
  expect(moved.selection.every(key => key.whole)).toBe(true);
  const beforeTracks = dopesheetTracks(f.doc, f.animation), afterTracks = dopesheetTracks(moved.doc, moved.doc.animations[0]);
  expect(afterTracks.map(track => track.id)).toEqual(beforeTracks.map(track => track.id));
  afterTracks.forEach((track, i) => expect(track.keys).toEqual(beforeTracks[i].keys.map(key => ({ ...key, time: key.time + 0.125 }))));
  expect(moved.doc.animations[0].preserved.vendor).toEqual({ values: [] });
  expect(f.doc).toEqual(before);
});

test('frame-zero clamp applies one shared delta and preserves imported subframe differences', () => {
  const f = fixture();
  f.animation.bones[f.boneId].translate![0].time = 0.0125;
  f.animation.slots[f.slot.id].attachment![0].time = 0.3175;
  const selection: GraphKeySelection[] = [{ target: f.x, time: 0.0125 }, { target: { kind: 'attachment', slotId: f.slot.id }, time: 0.3175 }];
  const moved = moveTimelineKeys(f.doc, f.animation.id, selection, -100);
  expect(moved.selection[0].time).toBe(0); expect(moved.selection[1].time).toBeCloseTo(0.305, 12);
  expect(moved.doc.animations[0].slots[f.slot.id].attachment![0].time).toBeCloseTo(0.305, 12);
  const forward = moveTimelineKeys(f.doc, f.animation.id, selection, 1);
  expect(forward.selection[0].time).toBeCloseTo(0.0125 + 1 / 24, 12);
  expect(forward.selection[1].time - forward.selection[0].time).toBeCloseTo(0.305, 12);
  expect(moveTimelineKeys(moved.doc, f.animation.id, moved.selection, -1).doc).toBe(moved.doc);
});

test('a collision in a later selected track rejects the whole move without touching earlier tracks', () => {
  const f = fixture(); f.animation.slots[f.slot.id].attachment!.push({ time: 1.25, name: 'occupied' });
  const before = structuredClone(f.doc); freeze(f.doc);
  expect(() => moveTimelineKeys(f.doc, f.animation.id, [
    { target: f.x, time: 0.125 }, { target: { kind: 'attachment', slotId: f.slot.id }, time: 0.25 },
  ], 24)).toThrow(/already exists/);
  expect(f.doc).toEqual(before);
});

test('same-frame events with different names coexist during move, replace and delete', () => {
  const f = fixture(); f.doc.fps = 20;
  f.animation.preserved.events = [{ name: 'hit', int: 1 }, { time: 1, name: 'dust', int: 2 }, { time: 2, name: 'hit', int: 3 }];
  const hit: TimelineTarget = { kind: 'event', name: 'hit' }, dust: TimelineTarget = { kind: 'event', name: 'dust' };
  const moved = moveTimelineKeys(f.doc, f.animation.id, [{ target: hit, time: 0 }], 20);
  expect(moved.doc.animations[0].preserved.events).toEqual([
    { time: 1, name: 'dust', int: 2 }, { time: 1, name: 'hit', int: 1 }, { time: 2, name: 'hit', int: 3 },
  ]);
  expect(() => moveTimelineKeys(f.doc, f.animation.id, [{ target: hit, time: 0 }], 40)).toThrow(/already exists/);
  const clipboard = copyGraphKeys(moved.doc, f.animation.id, [{ target: hit, time: 1 }, { target: dust, time: 1 }]);
  const pasted = pasteGraphKeys(moved.doc, f.animation.id, clipboard, 2, 'replace');
  expect(pasted.doc.animations[0].preserved.events).toEqual([
    { time: 1, name: 'dust', int: 2 }, { time: 1, name: 'hit', int: 1 },
    { time: 2, name: 'hit', int: 1 }, { time: 2, name: 'dust', int: 2 },
  ]);
  const deleted = deleteGraphKeys(pasted.doc, f.animation.id, [{ target: hit, time: 2 }]);
  expect(deleted.animations[0].preserved.events).toEqual([
    { time: 1, name: 'dust', int: 2 }, { time: 1, name: 'hit', int: 1 }, { time: 2, name: 'dust', int: 2 },
  ]);
});

test('cutting every mixed key removes empty optional containers but preserves unrelated metadata', () => {
  const f = fixture(), selections = selectionOf(f), clipboard = copyGraphKeys(f.doc, f.animation.id, selections);
  const cut = deleteGraphKeys(f.doc, f.animation.id, selections), animation = cut.animations[0];
  expect(animation.bones).toEqual({}); expect(animation.slots).toEqual({}); expect(animation.drawOrder).toBeUndefined();
  expect(animation.preserved).toEqual({ vendor: { values: [] } });
  expect(dopesheetTracks(cut, animation)).toEqual([]);
  const restored = pasteGraphKeys(cut, animation.id, clipboard, 0.125).doc;
  expect(dopesheetTracks(restored, restored.animations[0])).toEqual(dopesheetTracks(f.doc, f.animation));
});

test('two copied subframe keys snapping onto the same frame reject paste atomically', () => {
  const f = fixture();
  f.animation.slots[f.slot.id].attachment = [{ time: 0.001, name: null }, { time: 0.002, name: 'visible' }];
  const target: TimelineTarget = { kind: 'attachment', slotId: f.slot.id };
  const clipboard = copyGraphKeys(f.doc, f.animation.id, [{ target, time: 0.001 }, { target, time: 0.002 }]);
  const before = structuredClone(f.doc); freeze(f.doc);
  expect(() => pasteGraphKeys(f.doc, f.animation.id, clipboard, 2)).toThrow(/collide after frame snapping/);
  expect(f.doc).toEqual(before);
});

test('legacy Spine 3.6 paths keys remain discoverable and editable in the Dopesheet', () => {
  const f = fixture();
  delete f.animation.preserved.path;
  f.animation.preserved.paths = { rail: { position: [{ time: 0.5, position: 12, curve: [0.2, -0.3, 0.8, 1.2], custom: 'legacy' }] } };
  const track = dopesheetTracks(f.doc, f.animation).find(t => t.target.kind === 'paths');
  expect(track, 'Supported 3.6 path keys must not disappear from the timeline').toBeDefined();
  const selected = [{ target: track!.target, time: 0.5 }];
  const clipboard = copyGraphKeys(f.doc, f.animation.id, selected);
  expect(clipboard.items[0].key).toMatchObject({ position: 12, custom: 'legacy' });
  const moved = moveTimelineKeys(f.doc, f.animation.id, selected, 12);
  expect(dopesheetTracks(moved.doc, moved.doc.animations[0]).find(t => t.target.kind === 'paths')!.keys)
    .toEqual([{ time: 1, position: 12, curve: [0.2, -0.3, 0.8, 1.2], custom: 'legacy' }]);
});

test('moving neighboring selected keys can occupy their vacated frames in either direction', () => {
  const f = fixture(); f.doc.fps = 20;
  const keys = [0, 0.5, 1].map((time, i) => ({ time, x: i * 10, y: -i, curve }));
  f.animation.bones[f.boneId].translate = keys;
  const before = structuredClone(f.doc); freeze(f.doc);
  const selected = keys.map(key => ({ target: f.x, time: key.time }));
  const forward = moveTimelineKeys(f.doc, f.animation.id, selected, 10);
  expect(forward.doc.animations[0].bones[f.boneId].translate).toEqual(keys.map(key => ({ ...key, time: key.time + 0.5 })));
  const back = moveTimelineKeys(forward.doc, f.animation.id, forward.selection, -10);
  expect(back.doc.animations[0].bones[f.boneId].translate).toEqual(keys);
  expect(f.doc).toEqual(before);
});

test('simultaneous same-name events fail explicitly rather than silently editing only one payload', () => {
  const f = fixture();
  f.animation.preserved.events = [{ time: 0.5, name: 'hit', int: 1 }, { time: 0.5, name: 'hit', int: 2 }];
  const selection: GraphKeySelection[] = [{ target: { kind: 'event', name: 'hit' }, time: 0.5 }];
  const before = structuredClone(f.doc); freeze(f.doc);
  expect(() => copyGraphKeys(f.doc, f.animation.id, selection)).toThrow(/Duplicate keys/);
  expect(() => deleteGraphKeys(f.doc, f.animation.id, selection)).toThrow(/Duplicate keys/);
  expect(() => moveTimelineKeys(f.doc, f.animation.id, selection, 3)).toThrow(/Duplicate keys/);
  expect(f.doc).toEqual(before);
});

test('legacy and modern path sections with identical names do not alias during copy, move or delete', () => {
  const f = fixture();
  f.animation.preserved.paths = { rail: { mix: [{ time: 1, rotateMix: 0.2, translateMix: 0.3, custom: 'legacy' }] } };
  const tracks = dopesheetTracks(f.doc, f.animation).filter(track => track.target.kind === 'path' || track.target.kind === 'paths');
  expect(tracks).toHaveLength(2); expect(tracks[0].id).not.toEqual(tracks[1].id);
  const legacy = tracks.find(track => track.target.kind === 'paths')!;
  const selection = [{ target: legacy.target, time: 1 }];
  const clipboard = copyGraphKeys(f.doc, f.animation.id, selection);
  expect(clipboard.items[0].key.custom).toBe('legacy');
  const moved = moveTimelineKeys(f.doc, f.animation.id, selection, 12);
  expect(moved.doc.animations[0].preserved.path).toEqual(f.animation.preserved.path);
  expect(moved.doc.animations[0].preserved.paths).toEqual({ rail: { mix: [{ time: 1.5, rotateMix: 0.2, translateMix: 0.3, custom: 'legacy' }] } });
  const deleted = deleteGraphKeys(moved.doc, f.animation.id, moved.selection);
  expect(deleted.animations[0].preserved.paths).toBeUndefined();
  expect(deleted.animations[0].preserved.path).toEqual(f.animation.preserved.path);
});

test('inserting copied event time shifts the shared event timeline while leaving unrelated tracks intact', () => {
  const f = fixture(); f.doc.fps = 20;
  f.animation.preserved.events = [{ name: 'hit', int: 1 }, { time: 1, name: 'dust', string: 'later' }, { time: 2, name: 'hit', int: 9 }];
  const clipboard = copyGraphKeys(f.doc, f.animation.id, [{ target: { kind: 'event', name: 'hit' }, time: 0 }]);
  const pasted = pasteGraphKeys(f.doc, f.animation.id, clipboard, 1, 'insert').doc.animations[0];
  expect(pasted.preserved.events).toEqual([
    { name: 'hit', int: 1 }, { time: 1, name: 'hit', int: 1 }, { time: 1.05, name: 'dust', string: 'later' }, { time: 2.05, name: 'hit', int: 9 },
  ]);
  expect(pasted.bones).toEqual(f.animation.bones); expect(pasted.slots).toEqual(f.animation.slots);
});

test('retimed discrete and continuous keys keep their timing and payload through Spine JSON export and reimport', () => {
  const f = fixture(), moved = moveTimelineKeys(f.doc, f.animation.id, selectionOf(f), 3).doc;
  const text = writeSpineJson(moved), json = JSON.parse(text).animations.mixed;
  expect(json.slots.art.attachment).toEqual([{ time: 0.375, name: null }]);
  expect(json.bones.root.translate).toEqual([{ time: 0.25, x: 7, y: -9, curve: 0.2, c2: -0.3, c3: 0.8, c4: 1.2 }]);
  expect(json.drawOrder[0].time).toBe(0.625);
  expect(json.events).toEqual([
    { time: 0.75, name: 'hit', int: 9, string: 'impact', volume: 0.3, balance: -0.5, custom: { keep: [1, 2] } },
    { time: 0.75, name: 'dust', float: 0.75 },
  ]);
  expect(json.deform.default.art.shape).toEqual([{ time: 1.25, offset: 2, vertices: [3, 4], curve: 'stepped' }]);
  expect(json.ffd.default.art.legacy).toEqual([{ time: 1.375, vertices: [], custom: { keep: true } }]);
  const reopened = readSpineJson(text).doc, animation = reopened.animations[0];
  expect(dopesheetTracks(reopened, animation).map(track => ({ label: track.label, times: track.keys.map(key => key.time) })))
    .toEqual(dopesheetTracks(moved, moved.animations[0]).map(track => ({ label: track.label, times: track.keys.map(key => key.time) })));
  expect(animation.bones[reopened.bones[0].id].translate![0].curve).toEqual(curve);
  expect(animation.drawOrder![0].order?.map(id => reopened.slots.find(slot => slot.id === id)!.name)).toEqual(['overlay', 'art']);
});

test.each(['ik', 'transform', 'path'] as const)('clipboard cannot restore an orphan %s timeline after its constraint is deleted', kind => {
  const f = fixture();
  const selected = selectionOf(f).filter(key => key.target.kind === 'bone' || key.target.kind === kind);
  const clipboard = copyGraphKeys(f.doc, f.animation.id, selected);
  const removed = kind === 'ik' ? removeIkConstraint(f.doc, 'aim')
    : kind === 'transform' ? removeTransformConstraint(f.doc, 'follow') : removePathConstraint(f.doc, 'rail');
  const before = structuredClone(removed); freeze(removed);
  expect(() => pasteGraphKeys(removed, f.animation.id, clipboard, 3)).toThrow(/constraint.*no longer exists/i);
  expect(removed).toEqual(before);
});
