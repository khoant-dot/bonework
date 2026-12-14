import { describe, expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { parseColor, WHITE } from '../../src/core/color';
import { dopesheetTracks } from '../../src/core/dopesheet-tracks';
import { changeSlotSetup } from '../../src/core/edit-attachments';
import { copyGraphKeys, deleteGraphKeys, moveTimelineKeys, pasteGraphKeys, retimeTimelineKeys } from '../../src/core/graph-clipboard';
import { graphTracks, graphTracksForSelection, moveGraphKeys, moveGraphTrackKey, setGraphTrackKeyCurve, setGraphTrackKeyValue } from '../../src/core/graph-tracks';
import { mixedPoseAt } from '../../src/core/mix';
import { createAnimation, createDoc, createRegion, createSlot } from '../../src/core/model';
import { BLACK, removeSlotTwoColorKey, setSlotTwoColorKey, twoColorKeys } from '../../src/core/two-color';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { buildDrawList } from '../../src/render/draw-list';

function makeSlotDoc() {
  const doc = createDoc();
  const s1 = createSlot('hero', doc.bones[0].id, { attachmentName: 'body' });
  const s2 = createSlot('cape', doc.bones[0].id, { attachmentName: 'body' });
  doc.slots.push(s1, s2);
  doc.skins[0].entries.push(
    { slotId: s1.id, key: 'body', attachment: createRegion('body', { width: 16, height: 16 }) },
    { slotId: s2.id, key: 'body', attachment: createRegion('body', { width: 16, height: 16 }) },
  );
  const anim = createAnimation('flash');
  doc.animations.push(anim);
  return { doc, s1, s2, anim };
}

describe('two-color tint (dark color)', () => {
  test('setup dark color edits and Spine 3.8 JSON round-trip', () => {
    const { doc, s1 } = makeSlotDoc();
    const tinted = changeSlotSetup(doc, s1.id, { darkColor: parseColor('ff4400') });
    expect(tinted.slots[0].darkColor).toMatchObject({ r: 1, b: 0 });
    const parsed = readSpineJson(writeSpineJson(tinted)).doc;
    expect(parsed.slots[0].darkColor).not.toBeNull();
    expect(parsed.slots[0].darkColor!.r).toBeCloseTo(1, 2);
    expect(parsed.slots[0].darkColor!.g).toBeCloseTo(0x44 / 255, 2);

    const cleared = changeSlotSetup(tinted, s1.id, { darkColor: null });
    expect(cleared.slots[0].darkColor).toBeNull();
  });

  test('setSlotTwoColorKey auto-enables setup darkColor, interpolates poses, and mixes in crossfade & layer', () => {
    const { doc: baseDoc, s1, anim } = makeSlotDoc();
    let doc = setSlotTwoColorKey(baseDoc, anim.id, s1.id, 0, WHITE, parseColor('ff0000'));
    expect(doc.slots[0].darkColor).toEqual(BLACK);
    doc = setSlotTwoColorKey(doc, anim.id, s1.id, 1, parseColor('00ff0080'), parseColor('0000ff'));

    const mid = poseAt(doc, doc.animations[0], 0.5);
    expect(mid.slots[0].color.r).toBeCloseTo(0.5, 4);
    expect(mid.slots[0].color.g).toBeCloseTo(1, 4);
    expect(mid.slots[0].color.a).toBeCloseTo(0.75, 2);
    expect(mid.slots[0].darkColor!.r).toBeCloseTo(0.5, 4);
    expect(mid.slots[0].darkColor!.b).toBeCloseTo(0.5, 4);

    // Crossfade & Layer mix darkColor cleanly
    const other = createAnimation('cool');
    doc = { ...doc, animations: [...doc.animations, other] };
    doc = setSlotTwoColorKey(doc, other.id, s1.id, 0, WHITE, parseColor('00ff00'));
    const cf = mixedPoseAt(doc, { mode: 'crossfade', from: doc.animations[0], fromTime: 0, to: doc.animations[1], toTime: 0, alpha: 0.5 });
    expect(cf.slots[0].darkColor!.r).toBeCloseTo(0.5, 4);
    expect(cf.slots[0].darkColor!.g).toBeCloseTo(0.5, 4);

    const ly = mixedPoseAt(doc, { mode: 'layer', from: doc.animations[0], fromTime: 0, to: doc.animations[1], toTime: 0, alpha: 0.5 });
    expect(ly.slots[0].darkColor!.r).toBeCloseTo(0.5, 4);
    expect(ly.slots[0].darkColor!.g).toBeCloseTo(0.5, 4);

    // Removing all keys cleans up preserved map
    const afterRemove = removeSlotTwoColorKey(removeSlotTwoColorKey(doc, anim.id, s1.id, 0), anim.id, s1.id, 1);
    expect(twoColorKeys(afterRemove.animations[0], s1.id)).toEqual([]);
    expect(afterRemove.animations[0].slots[s1.id]).toBeUndefined();
  });

  test('buildDrawList emits dark uniform, splits batches on dark mismatch, and omits dark on ghosts', () => {
    const { doc: d0, s1, s2 } = makeSlotDoc();
    const doc = changeSlotSetup(d0, s1.id, { darkColor: parseColor('ff0000') });
    const pose = poseAt(doc, null, 0);
    const cmds = buildDrawList(doc, pose, doc.skins[0], () => true);
    expect(cmds).toHaveLength(2);
    expect(cmds[0].dark).toEqual([1, 0, 0]);
    expect(cmds[1].dark).toBeUndefined();

    // Matching dark colors batch back together
    const both = changeSlotSetup(doc, s2.id, { darkColor: parseColor('ff0000') });
    const batched = buildDrawList(both, poseAt(both, null, 0), both.skins[0], () => true);
    expect(batched).toHaveLength(1);
    expect(batched[0].dark).toEqual([1, 0, 0]);

    // Ghosting tint suppresses dark override
    const ghosted = buildDrawList(doc, pose, doc.skins[0], () => true, undefined, { tint: { r: 0.35, g: 0.72, b: 1, a: 0.4 } });
    expect(ghosted).toHaveLength(1);
    expect(ghosted[0].dark).toBeUndefined();
  });

  test('twoColor keys appear in Dopesheet and support move and delete via shared clipboard ops', () => {
    const { doc: d0, s1, anim } = makeSlotDoc();
    let doc = setSlotTwoColorKey(d0, anim.id, s1.id, 0, WHITE, parseColor('ff0000'));
    doc = setSlotTwoColorKey(doc, anim.id, s1.id, 0.5, WHITE, parseColor('0000ff'));
    const tracks = dopesheetTracks(doc, doc.animations[0]);
    const row = tracks.find(t => t.target.kind === 'twoColor');
    expect(row).toBeDefined();
    expect(row!.keys.map(k => k.time)).toEqual([0, 0.5]);

    const moved = moveTimelineKeys(doc, anim.id, [{ target: row!.target, time: 0.5 }], 15);
    expect(twoColorKeys(moved.doc.animations[0], s1.id).map(k => k.time)).toEqual([0, 1]);

    const deleted = deleteGraphKeys(moved.doc, anim.id, [{ target: row!.target, time: 1 }]);
    expect(twoColorKeys(deleted.animations[0], s1.id).map(k => k.time)).toEqual([0]);
  });

  test('twoColor Graph tracks edit light/dark channels, Bézier/stepped curves, atomic moves and reversed easing', () => {
    const { doc: d0, s1, anim } = makeSlotDoc();
    let doc = setSlotTwoColorKey(d0, anim.id, s1.id, 0, WHITE, parseColor('ff0000'));
    doc = setSlotTwoColorKey(doc, anim.id, s1.id, 1, parseColor('00ff80cc'), parseColor('0000ff'));

    const tracks = graphTracks(doc, doc.animations[0], null, s1.id);
    const twoTracks = tracks.filter(t => t.target.kind === 'twoColor');
    expect(twoTracks.map(t => t.label)).toEqual([
      'hero / twoColor light r',
      'hero / twoColor light g',
      'hero / twoColor light b',
      'hero / twoColor light a',
      'hero / twoColor dark r',
      'hero / twoColor dark g',
      'hero / twoColor dark b',
    ]);
    expect(graphTracksForSelection(doc, doc.animations[0], [doc.bones[0].id], null, doc.skins[0], null)
      .some(t => t.target.kind === 'twoColor')).toBe(true);

    const darkR = twoTracks.find(t => t.target.kind === 'twoColor' && t.target.field === 'darkR')!;
    const lightG = twoTracks.find(t => t.target.kind === 'twoColor' && t.target.field === 'g')!;
    expect(darkR.keys.map(k => k.value)).toEqual([1, 0]);

    // Apply ease-in Bézier curve (cx1=0.8, cy1=0.1, cx2=0.9, cy2=0.95) -> midpoint stays well above 0.5 for darkR (1 -> 0)
    const eased = setGraphTrackKeyCurve(doc, anim.id, darkR.target, 0, { type: 'bezier', cx1: 0.8, cy1: 0.1, cx2: 0.9, cy2: 0.95 });
    const midBezier = poseAt(eased, eased.animations[0], 0.5);
    expect(midBezier.slots[0].darkColor!.r).toBeGreaterThan(0.75);
    expect(midBezier.slots[0].darkColor!.b).toBeLessThan(0.25);

    // Edit darkR and lightG values without losing the Bézier curve
    const edited = setGraphTrackKeyValue(
      setGraphTrackKeyValue(eased, anim.id, darkR.target, 1, 0.5),
      anim.id,
      lightG.target,
      0,
      0.25,
    );
    const editedDarkR = graphTracks(edited, edited.animations[0], null, s1.id).find(t => t.id === darkR.id)!;
    expect(editedDarkR.keys[1].value).toBeCloseTo(0.5, 2);
    expect(editedDarkR.keys[0].curve).toEqual({ type: 'bezier', cx1: 0.8, cy1: 0.1, cx2: 0.9, cy2: 0.95 });
    const editedLightG = graphTracks(edited, edited.animations[0], null, s1.id).find(t => t.id === lightG.id)!;
    expect(editedLightG.keys[0].value).toBeCloseTo(0.25, 2);
    expect(() => setGraphTrackKeyValue(edited, anim.id, darkR.target, 0, 1.5)).toThrow('between 0 and 1');

    // Exported Spine 3.8 JSON carries curve + c2/c3/c4 and updated dark/light hex
    const exported = JSON.parse(writeSpineJson(edited));
    const jsonKeys = exported.animations.flash.slots.hero.twoColor;
    expect(jsonKeys[0]).toMatchObject({ curve: 0.8, c2: 0.1, c3: 0.9, c4: 0.95 });
    expect(jsonKeys[1].dark).toBe('8000ff');

    // Move key and atomic multi-channel moveGraphKeys
    const movedSingle = moveGraphTrackKey(edited, anim.id, darkR.target, 1, 1.5);
    expect(twoColorKeys(movedSingle.animations[0], s1.id).map(k => k.time)).toEqual([0, 1.5]);

    const movedGroup = moveGraphKeys(movedSingle, anim.id, [
      { target: darkR.target, fromTime: 1.5, toTime: 2, value: 0.25 },
      { target: lightG.target, fromTime: 1.5, toTime: 2, value: 0.75 },
    ]);
    const finalKeys = twoColorKeys(movedGroup.animations[0], s1.id);
    expect(finalKeys.map(k => k.time)).toEqual([0, 2]);
    expect(finalKeys[1].dark.r).toBeCloseTo(0.25, 2);
    expect(finalKeys[1].light.g).toBeCloseTo(0.75, 2);

    // Reverse mirrors the Bézier easing handles onto the new left key
    const reversed = retimeTimelineKeys(movedGroup, anim.id, [
      { target: darkR.target, time: 0 },
      { target: darkR.target, time: 2 },
    ], { kind: 'reverse' });
    const revTrack = graphTracks(reversed.doc, reversed.doc.animations[0], null, s1.id).find(t => t.id === darkR.id)!;
    const revCurve = revTrack.keys[0].curve as { type: string; cx1: number; cy1: number; cx2: number; cy2: number };
    expect(revCurve.type).toBe('bezier');
    expect(revCurve.cx1).toBeCloseTo(0.1, 5);
    expect(revCurve.cy1).toBeCloseTo(0.05, 5);
    expect(revCurve.cx2).toBeCloseTo(0.2, 5);
    expect(revCurve.cy2).toBeCloseTo(0.9, 5);

    // Copy + paste preserves curves and dark/light colors
    const clip = copyGraphKeys(movedGroup, anim.id, [{ target: darkR.target, time: 0 }]);
    const pasted = pasteGraphKeys(movedGroup, anim.id, clip, 3, 'merge');
    expect(twoColorKeys(pasted.doc.animations[0], s1.id).map(k => k.time)).toEqual([0, 2, 3]);
  });
});
