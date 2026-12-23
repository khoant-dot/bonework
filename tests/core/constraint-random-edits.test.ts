import { expect, test } from 'vitest';
import { poseAt } from '../../src/core/animation';
import { loopedConstraints } from '../../src/core/constraint-checks';
import { constraintList, moveConstraint } from '../../src/core/constraint-order';
import { changeBone, reparentBone } from '../../src/core/edit-bones';
import { addIkConstraint, changeIkConstraint, removeIkConstraint, setIkKey } from '../../src/core/edit-ik';
import { addPathThroughBones } from '../../src/core/edit-path';
import { duplicateBoneSubtree, removeBoneSubtree } from '../../src/core/hierarchy-management';
import { ikConstraints } from '../../src/core/ik';
import { keyBones, moveBoneTo } from '../../src/core/key-bones';
import { createAnimation, createBone, createDoc, type SkeletonDoc } from '../../src/core/model';
import { addPathConstraint, changePathConstraint, pathConstraints, removePathConstraint, setPathConstraintKey } from '../../src/core/path-constraint';
import { duplicateSlot, removeSlot, renameSlot, reparentSlot } from '../../src/core/slot-management';
import { addTransformConstraint, changeTransformConstraint, removeTransformConstraint, setTransformMixKey, transformConstraints } from '../../src/core/transform-constraint';
import { createProject, parseProject, serializeProject } from '../../src/io/project';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { validateForExport } from '../../src/io/validate';

/** The same numbers for the same seed, so that a failure can be repeated. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function startRig(): SkeletonDoc {
  const doc = createDoc(), root = doc.bones[0].id;
  const a = createBone('a', root, { x: 10, length: 40, rotation: 20 }), b = createBone('b', a.id, { x: 40, length: 30, rotation: -35 });
  const c = createBone('c', b.id, { x: 30, length: 25, rotation: 15 }), t = createBone('t', root, { x: 70, y: 40, length: 20 });
  doc.bones.push(a, b, c, t, createBone('u', t.id, { x: 20, length: 15 }));
  doc.animations.push(createAnimation('move'));
  return doc;
}

test('any order of edits leaves constraints that still name their bones, slots and keys, and a file that opens the same', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const next = random(seed), between = (a: number, b: number) => a + (b - a) * next(), pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
    let doc = startRig();
    const bone = () => pick(doc.bones).id, slot = () => pick(doc.slots)?.id ?? 'none', some = () => [...new Set([bone(), bone(), bone()])];
    const anim = () => doc.animations[0], time = () => Math.floor(between(0, 30)) / 30;
    const name = (kind: 'ik' | 'transform' | 'path') => String((pick(doc.extras[kind] ?? []) as { name?: string } | undefined)?.name);
    const edits: (() => SkeletonDoc)[] = [
      () => changeBone(doc, bone(), { name: `bone ${Math.floor(next() * 1e6)}` }),
      () => changeBone(doc, bone(), { x: between(-50, 50), rotation: between(-180, 180) }),
      () => reparentBone(doc, bone(), bone()),
      () => removeBoneSubtree(doc, bone()),
      () => doc.bones.length > 24 ? doc : duplicateBoneSubtree(doc, bone()).doc,
      () => renameSlot(doc, slot(), `slot ${Math.floor(next() * 1e6)}`),
      () => duplicateSlot(doc, slot()).doc,
      () => removeSlot(doc, slot()),
      () => reparentSlot(doc, slot(), bone()),
      () => { const child = pick(doc.bones.filter(item => item.parentId)); return addIkConstraint(doc, next() < 0.5 ? [child.parentId!, child.id] : [child.id], bone()); },
      () => changeIkConstraint(doc, name('ik'), pick([{ mix: next() }, { targetId: bone() }, { softness: between(0, 20) }, { boneIds: some().slice(0, 2) }])),
      () => removeIkConstraint(doc, name('ik')),
      () => setIkKey(doc, anim().id, name('ik'), time(), { mix: next(), bendPositive: next() < 0.5, softness: 0, compress: false, stretch: false }),
      () => addTransformConstraint(doc, some(), bone()),
      () => changeTransformConstraint(doc, name('transform'), pick([{ rotateMix: next() }, { targetId: bone() }, { local: next() < 0.5 }, { boneIds: some() }])),
      () => removeTransformConstraint(doc, name('transform')),
      () => setTransformMixKey(doc, anim().id, name('transform'), time(), { rotateMix: next(), translateMix: next(), scaleMix: next(), shearMix: next() }),
      () => addPathThroughBones(doc, some(), next() < 0.4),
      () => addPathConstraint(doc, some(), slot()),
      () => changePathConstraint(doc, name('path'), pick([{ position: next() }, { rotateMode: 'chainScale' as const }, { targetSlotId: slot() }, { boneIds: some() }])),
      () => removePathConstraint(doc, name('path')),
      () => setPathConstraintKey(doc, anim().id, name('path'), 'position', time(), { position: next(), spacing: 0, rotateMix: 1, translateMix: 1 }),
      () => { const item = pick(constraintList(doc)); return item ? moveConstraint(doc, item.kind, item.name, next() < 0.5 ? -1 : 1) : doc; },
      () => keyBones(doc, doc.skins[0], anim(), some(), pick(['rotate', 'translate', 'scale', 'shear'] as const), time()),
      () => moveBoneTo(doc, doc.skins[0], bone(), anim(), time(), between(-60, 60), between(-60, 60)),
    ];
    for (let step = 0; step < 40; step++) {
      const before = JSON.stringify(doc), at = `seed ${seed}, step ${step}`;
      const old = doc;
      try { doc = pick(edits)(); } catch (error) {
        // A refusal says why; anything else is a crash.
        expect(error, at).not.toBeInstanceOf(TypeError);
      }
      expect(JSON.stringify(old), at).toBe(before);
      const infos = { ik: ikConstraints(doc), transform: transformConstraints(doc), path: pathConstraints(doc) };
      for (const kind of ['ik', 'transform', 'path'] as const) {
        const names = infos[kind].map(info => info.name);
        expect(names, at).toHaveLength((doc.extras[kind] ?? []).length);
        expect(new Set(names).size, at).toBe(names.length);
        for (const key of Object.keys((anim().preserved[kind] ?? {}) as object)) expect(names, at).toContain(key);
      }
      expect(loopedConstraints(doc), at).toEqual([]);
    }
    expect(validateForExport(doc, { has: () => true }).errors, `seed ${seed}`).toEqual([]);
    const saved = parseProject(serializeProject(createProject(doc))).doc, exported = readSpineJson(writeSpineJson(doc)).doc;
    expect(constraintList(exported).map(item => `${item.kind} ${item.name}`), `seed ${seed}`).toEqual(constraintList(doc).map(item => `${item.kind} ${item.name}`));
    for (const at of [0, 0.4]) {
      const pose = poseAt(doc, anim(), at);
      expect(pose.world.every(world => Object.values(world).every(Number.isFinite)), `seed ${seed}`).toBe(true);
      expect(poseAt(saved, saved.animations[0], at).world, `seed ${seed}`).toEqual(pose.world);
    }
  }
});
