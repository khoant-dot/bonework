import { describe, expect, it } from 'vitest';
import { animationDuration, poseAt } from '../../src/core/animation';
import { duplicateAnimation, removeAnimation } from '../../src/core/animation-management';
import { setBonePoseKey } from '../../src/core/edit-animation';
import { createAnimation, createBone, createDoc, type SkeletonDoc } from '../../src/core/model';
import { addParticleEmitter, changeParticleEmitter, copyParticleEmitters, defaultLoopFrames, dropParticlesWithoutAnimation, framesBesideParticles, lifeLimitFrames, particleBoneIds,
  particleEmitters, particlePartIds, particlesNeedBake, PARTICLE_PRESETS, removeParticleEmitter, type ParticleSettings } from '../../src/core/particles';
import { transformPoint } from '../../src/core/pose';
import { createProject, parseProject, serializeProject } from '../../src/io/project';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { validateForExport } from '../../src/io/validate';

const dot = { name: 'particles/dot', width: 32, height: 32 };
const base: ParticleSettings = { ...PARTICLE_PRESETS.sparkle.settings, count: 8, loop: true, loopFrames: 30, lifeMin: 0.4, lifeMax: 0.8,
  areaWidth: 0, areaHeight: 0, angle: 90, spread: 60, speedMin: 40, speedMax: 80, gravityX: 0, gravityY: 0, spinMin: 0, spinMax: 0,
  randomRotation: false, align: false, scaleStart: 1, scaleEnd: 0.5, sizeJitter: 0, fadeIn: 0.2, fadeOut: 0.4, follow: true, seed: 7 };

/** A hand bone that swings in the animation "idle". */
function rig(): SkeletonDoc {
  const doc = createDoc();
  doc.bones.push(createBone('hand', doc.bones[0].id, { x: 100, y: 50, length: 20 }));
  doc.animations.push(createAnimation('idle'));
  return doc;
}
const emit = (doc: SkeletonDoc, settings: Partial<ParticleSettings> = {}) =>
  addParticleEmitter(doc, doc.animations[0].id, doc.bones[1].id, dot, { ...base, ...settings });
/** When a particle is born: its last "show" key before the end of the loop. */
const bornAt = (doc: SkeletonDoc, slotId: string, end = 1): number =>
  doc.animations[0].slots[slotId].attachment!.filter(key => key.name !== null && key.time < end).at(-1)!.time;
/** What a game shows of every particle at one time: where it is, how large, its tint, and whether it is drawn. */
function shown(doc: SkeletonDoc, time: number) {
  const emitter = particleEmitters(doc)[0], pose = poseAt(doc, doc.animations[0], time);
  return emitter.slotIds.map((slotId, i) => {
    const world = pose.world[doc.bones.findIndex(bone => bone.id === emitter.boneIds[i])], slot = pose.slots[doc.slots.findIndex(item => item.id === slotId)];
    return { x: world.worldX, y: world.worldY, size: Math.hypot(world.a, world.c), turn: Math.atan2(world.c, world.a), color: slot.color, drawn: slot.attachmentKey !== null };
  });
}

describe('a particle emitter', () => {
  it('becomes plain bones, slots and images that are hidden outside its animation', () => {
    const { doc, emitter } = emit(rig());
    expect(emitter.name).toBe('particles');
    expect(doc.bones.map(bone => bone.name)).toEqual(['root', 'hand', 'particles', ...Array.from({ length: 8 }, (_, i) => `particles_0${i + 1}`)]);
    expect(doc.bones[2].parentId).toBe(doc.bones[1].id);
    expect(doc.slots.map(slot => [slot.name, slot.attachmentName, slot.blend])).toEqual(Array.from({ length: 8 }, (_, i) => [`particles_0${i + 1}`, null, 'additive']));
    expect(doc.skins[0].entries.map(entry => entry.attachment)).toEqual(Array.from({ length: 8 }, () => expect.objectContaining({ type: 'region', name: 'particles/dot', width: 32, height: 32 })));
    expect(poseAt(doc, null, 0).slots.every(slot => slot.attachmentKey === null)).toBe(true);
    expect(particleEmitters(doc)).toEqual([emitter]);
  });

  it('gives the same keys for the same seed and other keys for another seed', () => {
    const one = emit(rig()).doc.animations[0], two = emit(rig()).doc.animations[0], other = emit(rig(), { seed: 8 }).doc.animations[0];
    const keys = (anim: typeof one) => JSON.stringify([Object.values(anim.bones), Object.values(anim.slots)]);
    expect(keys(two)).toBe(keys(one));
    expect(keys(other)).not.toBe(keys(one));
  });

  it('loops without a jump: the end of the round shows what its start shows', () => {
    const { doc } = emit(rig(), { gravityY: -300, spinMin: -200, spinMax: 200, randomRotation: true });
    expect(animationDuration(doc.animations[0])).toBe(1);
    const start = shown(doc, 0), end = shown(doc, 1);
    expect(start.some(particle => particle.drawn)).toBe(true);
    end.forEach((particle, i) => {
      expect(particle.drawn).toBe(start[i].drawn);
      if (!particle.drawn) return;
      expect(particle.x).toBeCloseTo(start[i].x, 6); expect(particle.y).toBeCloseTo(start[i].y, 6);
      expect(particle.size).toBeCloseTo(start[i].size, 6); expect(Math.cos(particle.turn - start[i].turn)).toBeCloseTo(1, 6);
      expect(particle.color.a).toBeCloseTo(start[i].color.a, 6);
    });
  });

  it('draws every particle for its life only, and fades it in and out', () => {
    const { doc, emitter } = emit(rig(), { lifeMin: 0.5, lifeMax: 0.5 });
    for (const slotId of emitter.slotIds) {
      const frames = Array.from({ length: 30 }, (_, frame) => poseAt(doc, doc.animations[0], (frame + 0.5) / 30).slots[doc.slots.findIndex(slot => slot.id === slotId)]);
      expect(frames.filter(slot => slot.attachmentKey !== null)).toHaveLength(15);
      expect(Math.max(...frames.map(slot => slot.color.a))).toBeGreaterThan(0.9);
    }
    const born = bornAt(doc, emitter.slotIds[0]);
    const first = doc.slots.findIndex(slot => slot.id === emitter.slotIds[0]);
    expect(poseAt(doc, doc.animations[0], born).slots[first].color.a).toBe(0);
  });

  it('falls along the curve of its gravity', () => {
    const { doc, emitter } = emit(rig(), { count: 1, spread: 0, angle: 0, speedMin: 100, speedMax: 100, gravityY: -400, lifeMin: 0.9, lifeMax: 0.9, scaleEnd: 1 });
    const born = bornAt(doc, emitter.slotIds[0]);
    for (const age of [0.1, 0.25, 0.4333, 0.71]) {
      const [particle] = shown(doc, (born + age) % 1);
      expect(particle.drawn).toBe(true);
      expect(particle.x).toBeCloseTo(100 + 100 * age, 0); expect(particle.y).toBeCloseTo(50 - 200 * age * age, 0);
    }
  });

  it('never turns more than half a round between two keys, so that a game spins it the same way', () => {
    const { doc, emitter } = emit(rig(), { spinMin: 900, spinMax: 900, lifeMin: 0.9, lifeMax: 0.9 });
    emitter.boneIds.forEach((boneId, index) => {
      const keys = doc.animations[0].bones[boneId].rotate!, slot = doc.slots.findIndex(item => item.id === emitter.slotIds[index]);
      expect(keys.length).toBeGreaterThan(4);
      let checked = 0;
      keys.slice(1).forEach((key, i) => {
        if (poseAt(doc, doc.animations[0], (key.time + keys[i].time) / 2).slots[slot].attachmentKey === null) return;
        expect(Math.abs(key.angle - keys[i].angle)).toBeLessThan(180); checked++;
      });
      expect(checked).toBeGreaterThan(4);
    });
  });

  it('stays where it was born when it does not follow the bone', () => {
    let doc = rig();
    const idle = doc.animations[0].id, hand = doc.bones[1];
    const local = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 };
    doc = setBonePoseKey(setBonePoseKey(doc, idle, hand.id, 'translate', 0, { ...local, x: 100, y: 50 }), idle, hand.id, 'translate', 1, { ...local, x: 400, y: 50 });
    const made = emit(doc, { follow: false, speedMin: 0, speedMax: 0, lifeMin: 0.5, lifeMax: 0.5 });
    expect(made.doc.bones.find(bone => bone.id === made.emitter.holderId)!.parentId).toBe(made.doc.bones[0].id);
    made.emitter.slotIds.forEach((slotId, i) => {
      const born = bornAt(made.doc, slotId);
      const handAt = poseAt(made.doc, made.doc.animations[0], born).world[1];
      for (const age of [0.1, 0.3]) {
        const time = (born + age) % 1, particle = shown(made.doc, time)[i];
        expect(particle.drawn).toBe(true);
        expect(particle.x).toBeCloseTo(handAt.worldX, 4); expect(particle.y).toBeCloseTo(handAt.worldY, 4);
      }
    });
  });

  it('a burst is born at its start frame and gone after its life', () => {
    const { doc } = emit(rig(), { loop: false, start: 6, emitFrames: 0, lifeMin: 0.5, lifeMax: 0.5 });
    expect(shown(doc, 0.1).some(particle => particle.drawn)).toBe(false);
    expect(shown(doc, 0.3).every(particle => particle.drawn)).toBe(true);
    expect(shown(doc, 0.75).some(particle => particle.drawn)).toBe(false);
    expect(animationDuration(doc.animations[0])).toBeCloseTo(0.7, 6);
  });
});

describe('changing a particle emitter', () => {
  it('keeps the bones and keys of the particles that stay, and the keys of other animations', () => {
    const made = emit(rig());
    let doc = duplicateAnimation(made.doc, made.doc.animations[0].id, 'copy');
    const before = doc.animations[0], copy = JSON.stringify(doc.animations[1].bones[made.emitter.boneIds[0]]);
    doc = changeParticleEmitter(doc, made.emitter.id, { settings: { count: 5 } });
    const emitter = particleEmitters(doc)[0];
    expect(emitter.boneIds).toEqual(made.emitter.boneIds.slice(0, 5));
    expect(doc.bones).toHaveLength(2 + 1 + 5); expect(doc.slots).toHaveLength(5);
    expect(doc.animations[0].bones[emitter.boneIds[4]]).toEqual(before.bones[emitter.boneIds[4]]);
    expect(JSON.stringify(doc.animations[1].bones[emitter.boneIds[0]])).toBe(copy);
    doc = changeParticleEmitter(doc, made.emitter.id, { settings: { count: 8 } });
    expect(doc.slots.map(slot => slot.name)).toEqual(made.doc.slots.map(slot => slot.name));
    expect(JSON.stringify(doc.animations[0].bones[particleEmitters(doc)[0].boneIds[2]])).toBe(JSON.stringify(before.bones[made.emitter.boneIds[2]]));
  });

  it('takes another image, blend and bone', () => {
    const made = emit(rig());
    let doc = { ...made.doc, bones: [...made.doc.bones, createBone('foot', made.doc.bones[0].id, { x: -40 })] };
    doc = changeParticleEmitter(doc, made.emitter.id, { image: { name: 'star', width: 10, height: 12 }, boneId: doc.bones.at(-1)!.id, settings: { blend: 'screen' } });
    expect(doc.skins[0].entries.every(entry => entry.attachment.type === 'region' && entry.attachment.name === 'star' && entry.attachment.height === 12)).toBe(true);
    expect(doc.slots.every(slot => slot.blend === 'screen')).toBe(true);
    const holder = doc.bones.find(bone => bone.id === particleEmitters(doc)[0].holderId)!;
    expect(doc.bones.find(bone => bone.id === holder.parentId)!.name).toBe('foot');
    expect(doc.bones.findIndex(bone => bone.id === holder.id)).toBeGreaterThan(doc.bones.findIndex(bone => bone.name === 'foot'));
    expect(validateForExport(doc, { has: () => true }).errors).toEqual([]);
  });

  it('refuses settings that cannot be baked', () => {
    const made = emit(rig());
    expect(() => changeParticleEmitter(made.doc, made.emitter.id, { settings: { count: 0 } })).toThrow('Count must be a whole number from 1 to 300.');
    expect(() => changeParticleEmitter(made.doc, made.emitter.id, { settings: { loopFrames: 1 } })).toThrow('A loop needs at least 2 frames.');
    expect(() => changeParticleEmitter(made.doc, made.emitter.id, { settings: { lifeMin: 0 } })).toThrow('Life must be more than 0 seconds.');
    expect(() => addParticleEmitter(rig(), 'none', 'none', dot, base)).toThrow('Choose an animation first: particles are keys of an animation.');
  });

  it('removing it takes its bones, slots and keys away', () => {
    const start = rig(), made = emit(start);
    const doc = removeParticleEmitter(made.doc, made.emitter.id);
    expect(doc.bones.map(bone => bone.name)).toEqual(['root', 'hand']);
    expect(doc.slots).toEqual([]); expect(doc.skins[0].entries).toEqual([]);
    expect(doc.animations[0]).toEqual(start.animations[0]);
    expect(particleEmitters(doc)).toEqual([]);
  });
});

describe('where particles are born', () => {
  it('is spread evenly over the area, for a few particles and for any seed', () => {
    for (let seed = 1; seed <= 12; seed++) for (const round of [false, true]) {
      const { doc, emitter } = emit(rig(), { count: 12, seed, areaWidth: 200, areaHeight: 200, round, speedMin: 0, speedMax: 0 });
      const quarters = [0, 0, 0, 0];
      for (const boneId of emitter.boneIds) { const key = doc.animations[0].bones[boneId].translate![0]; quarters[(key.x > 0 ? 1 : 0) + (key.y > 0 ? 2 : 0)]++; }
      expect(Math.min(...quarters), `seed ${seed}: ${quarters}`).toBeGreaterThanOrEqual(2);
      expect(Math.max(...quarters), `seed ${seed}: ${quarters}`).toBeLessThanOrEqual(4);
    }
    // Another seed is another pattern, and a particle keeps its place when more are added.
    const place = (seed: number, count: number) => { const made = emit(rig(), { count, seed, areaWidth: 200, areaHeight: 200 }); return made.doc.animations[0].bones[made.emitter.boneIds[3]].translate![0]; };
    expect(place(1, 12).x).not.toBeCloseTo(place(2, 12).x, 3);
    expect(place(1, 40)).toEqual(place(1, 12));
  });
});

describe('the life of a particle in a loop', () => {
  it('ends before the loop does, and the cut is told', () => {
    expect(lifeLimitFrames({ ...base, loop: true, loopFrames: 30, lifeMax: 0.9 }, 30)).toBeNull();
    expect(lifeLimitFrames({ ...base, loop: true, loopFrames: 30, lifeMax: 2 }, 30)).toBe(29);
    expect(lifeLimitFrames({ ...base, loop: false, loopFrames: 30, lifeMax: 2 }, 30)).toBeNull();
    const { doc, emitter } = emit(rig(), { lifeMin: 2, lifeMax: 2 });
    const frames = Array.from({ length: 30 }, (_, frame) => poseAt(doc, doc.animations[0], (frame + 0.5) / 30).slots[doc.slots.findIndex(slot => slot.id === emitter.slotIds[0])]);
    expect(frames.filter(slot => slot.attachmentKey !== null)).toHaveLength(29);
  });

  it('is whole in a loop of one second for every preset, so that a preset looks as it is meant on a new emitter', () => {
    for (const [name, preset] of Object.entries(PARTICLE_PRESETS))
      if (preset.settings.loop) expect(lifeLimitFrames({ ...preset.settings, loopFrames: 30 }, 30), name).toBeNull();
  });
});

describe('the loop of a new emitter', () => {
  it('is the animation, or a part of a long animation that fits into it a whole number of times', () => {
    expect([0, 1, 2, 24, 60, 61, 90, 120, 300, 97].map(defaultLoopFrames)).toEqual([30, 30, 2, 24, 60, 61, 45, 60, 60, 97]);
  });

  it('is repeated over what else the animation holds', () => {
    let doc = rig();
    const local = { x: 100, y: 50, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 };
    doc = setBonePoseKey(setBonePoseKey(doc, doc.animations[0].id, doc.bones[1].id, 'translate', 0, local), doc.animations[0].id, doc.bones[1].id, 'translate', 3, local);
    const made = emit(doc);
    expect(framesBesideParticles(made.doc, made.emitter)).toBe(90);
    expect(animationDuration(made.doc.animations[0])).toBe(3);
    const first = shown(made.doc, 0.4), third = shown(made.doc, 2.4);
    expect(first.some(particle => particle.drawn)).toBe(true);
    third.forEach((particle, i) => {
      expect(particle.drawn).toBe(first[i].drawn);
      if (!particle.drawn) return;
      expect(particle.x).toBeCloseTo(first[i].x, 6); expect(particle.y).toBeCloseTo(first[i].y, 6); expect(particle.color.a).toBeCloseTo(first[i].color.a, 6);
    });
    expect([...particleBoneIds(made.doc)]).toEqual(made.emitter.boneIds);
    expect([...particlePartIds(made.doc)]).toEqual([...made.emitter.boneIds, ...made.emitter.slotIds]);
  });
});

describe('two emitters in one animation', () => {
  it('repeat over the longer one, whichever was added or changed first', () => {
    const start = rig(), idle = start.animations[0].id, hand = start.bones[1].id;
    const short = addParticleEmitter(start, idle, hand, dot, { ...base, loopFrames: 30 });
    const both = addParticleEmitter(short.doc, idle, hand, dot, { ...base, loopFrames: 90, seed: 3 });
    expect(framesBesideParticles(both.doc, short.emitter)).toBe(90);
    const slot = both.doc.slots.findIndex(item => item.id === short.emitter.slotIds[0]);
    const drawn = (time: number) => poseAt(both.doc, both.doc.animations[0], time).slots[slot].attachmentKey !== null;
    expect([0.1, 0.3, 0.5, 0.7, 0.9].map(time => drawn(time + 2))).toEqual([0.1, 0.3, 0.5, 0.7, 0.9].map(drawn));
    expect([0.1, 0.3, 0.5, 0.7, 0.9].map(drawn)).toContain(true);
    // The other way round gives the same keys, and baking again changes nothing.
    const long = addParticleEmitter(start, idle, hand, dot, { ...base, loopFrames: 90, seed: 3 });
    const other = addParticleEmitter(long.doc, idle, hand, dot, { ...base, loopFrames: 30 });
    const keys = (doc: SkeletonDoc, slotId: string) => JSON.stringify(doc.animations[0].slots[slotId]);
    expect(keys(other.doc, other.emitter.slotIds[0])).toBe(keys(both.doc, short.emitter.slotIds[0]));
    expect(changeParticleEmitter(both.doc, short.emitter.id, {})).toEqual(both.doc);
    // Without the long one the short one plays one round again.
    const alone = removeParticleEmitter(both.doc, both.emitter.id);
    expect(animationDuration(alone.animations[0])).toBe(1);
  });
});

describe('particles that no longer fit their animation', () => {
  it('are told apart, and baking again makes them fit', () => {
    const made = emit(rig(), { follow: false });
    expect(particlesNeedBake(made.doc, made.emitter.id)).toBe(false);
    const local = { x: 300, y: 50, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 };
    const moved = setBonePoseKey(made.doc, made.doc.animations[0].id, made.doc.bones[1].id, 'translate', 0, local);
    expect(particlesNeedBake(moved, made.emitter.id)).toBe(true);
    const again = changeParticleEmitter(moved, made.emitter.id, {});
    expect(particlesNeedBake(again, made.emitter.id)).toBe(false);
    expect(shown(again, 0.5).filter(particle => particle.drawn).every(particle => particle.x > 250)).toBe(true);
    // A longer animation: the loop has to be repeated more often.
    const follow = emit(rig());
    const longer = setBonePoseKey(follow.doc, follow.doc.animations[0].id, follow.doc.bones[1].id, 'translate', 2, { ...local, x: 100 });
    expect(particlesNeedBake(longer, follow.emitter.id)).toBe(true);
  });
});

describe('an animation with particles', () => {
  /** Where the drawn particles of one animation are at a time, whatever their bones are called. */
  const picture = (doc: SkeletonDoc, animation: number, time: number) => {
    const pose = poseAt(doc, doc.animations[animation], time);
    return doc.slots.flatMap((slot, i) => {
      if (pose.slots[i].attachmentKey === null) return [];
      const world = pose.world[doc.bones.findIndex(bone => bone.id === slot.boneId)];
      return [[world.worldX, world.worldY, pose.slots[i].color.a].map(value => Math.round(value * 1000) / 1000).join(' ')];
    }).sort();
  };

  it('is copied with emitters of its own, so that one can change without the other', () => {
    const made = emit(rig(), { gravityY: -200 });
    const copied = copyParticleEmitters(duplicateAnimation(made.doc, made.doc.animations[0].id, 'copy'), made.doc.animations[0].id);
    const emitters = particleEmitters(copied);
    expect(emitters.map(item => [item.name, copied.animations.find(anim => anim.id === item.animationId)!.name])).toEqual([['particles', 'idle'], ['particles2', 'copy']]);
    expect(emitters[1].boneIds.some(id => emitters[0].boneIds.includes(id))).toBe(false);
    for (const id of [...made.emitter.boneIds, ...made.emitter.slotIds]) { expect(copied.animations[1].bones[id]).toBeUndefined(); expect(copied.animations[1].slots[id]).toBeUndefined(); }
    for (const time of [0.2, 0.5, 0.9]) { expect(picture(copied, 1, time).length).toBeGreaterThan(0); expect(picture(copied, 1, time)).toEqual(picture(copied, 0, time)); }
    const before = picture(copied, 1, 0.5);
    const alone = removeParticleEmitter(changeParticleEmitter(copied, made.emitter.id, { settings: { count: 3 } }), made.emitter.id);
    expect(picture(alone, 1, 0.5)).toEqual(before);
    expect(picture(alone, 0, 0.5)).toEqual([]);
    expect(validateForExport(copied, { has: () => true }).errors).toEqual([]);
    // An animation without particles is copied as it is.
    const fresh = rig(), plain = duplicateAnimation(fresh, fresh.animations[0].id, 'copy');
    expect(copyParticleEmitters(plain, plain.animations[0].id)).toBe(plain);
  });

  it('takes its emitters along when it is deleted', () => {
    const start = rig(), made = emit(start);
    const kept = addParticleEmitter({ ...made.doc, animations: [...made.doc.animations, createAnimation('other')] }, made.doc.animations[0].id, made.doc.bones[1].id, dot, base);
    const other = addParticleEmitter(kept.doc, kept.doc.animations[1].id, kept.doc.bones[1].id, dot, { ...base, count: 2 });
    const doc = dropParticlesWithoutAnimation(removeAnimation(other.doc, other.doc.animations[0].id));
    expect(particleEmitters(doc).map(item => item.id)).toEqual([other.emitter.id]);
    expect(doc.extras.particles).toHaveLength(1);
    expect(doc.bones.map(bone => bone.name)).toEqual(['root', 'hand', 'particles3', 'particles3_01', 'particles3_02']);
    expect(doc.slots).toHaveLength(2);
    expect(dropParticlesWithoutAnimation(doc)).toBe(doc);
  });
});

describe('a document with particles', () => {
  it('exports as plain Spine data that reads back to the same picture, and a project keeps the emitter', () => {
    const { doc } = emit(rig(), { gravityY: -200, spinMin: 90, spinMax: 180 });
    expect(validateForExport(doc, { has: () => true })).toEqual({ errors: [], warnings: [] });
    const json = writeSpineJson(doc);
    expect(json).not.toContain('"particles":');
    const again = readSpineJson(json).doc;
    for (const time of [0, 0.31, 0.77]) {
      const ours = poseAt(doc, doc.animations[0], time), theirs = poseAt(again, again.animations[0], time);
      theirs.world.forEach((world, i) => { expect(world.worldX).toBeCloseTo(ours.world[i].worldX, 2); expect(world.a).toBeCloseTo(ours.world[i].a, 3); });
      expect(theirs.slots.map(slot => slot.attachmentKey)).toEqual(ours.slots.map(slot => slot.attachmentKey));
    }
    const saved = parseProject(serializeProject(createProject(doc))).doc;
    expect(particleEmitters(saved)).toEqual(particleEmitters(doc));
    expect(changeParticleEmitter(saved, particleEmitters(saved)[0].id, {})).toEqual(doc);
  });

  it('every preset bakes, and the first particle of a holder that sits on the hand starts at the hand', () => {
    for (const [name, preset] of Object.entries(PARTICLE_PRESETS)) {
      const start = rig(), { doc } = addParticleEmitter(start, start.animations[0].id, start.bones[1].id, dot, preset.settings);
      expect(validateForExport(doc, { has: () => true }).errors, name).toEqual([]);
      expect(doc.slots.length, name).toBe(preset.settings.count);
    }
    const { doc, emitter } = emit(rig(), { count: 1, speedMin: 0, speedMax: 0 });
    const born = bornAt(doc, emitter.slotIds[0]);
    const [x, y] = transformPoint(poseAt(doc, doc.animations[0], born).world[1], 0, 0);
    expect(shown(doc, born + 0.01)[0]).toMatchObject({ x, y, drawn: true });
  });
});
