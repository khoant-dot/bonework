import { expect, test } from 'vitest';
import { createBone, createDoc, createSkin } from '../../src/core/model';
import { memberNeedsSkin, setMemberSkinRequired, setSkinMembership, skinIncludesMember, type SkinMember } from '../../src/core/skin-membership';
import { activeBoneFlags } from '../../src/core/skin-activation';
import { changeBone } from '../../src/core/edit-bones';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';

function rig() {
  const doc = createDoc();
  doc.bones.push(createBone('accessory', doc.bones[0].id));
  doc.skins.push(createSkin('outfit'));
  for (const section of ['ik', 'transform', 'path'] as const) doc.extras[section] = [
    { name: 'follow', bones: ['accessory'], target: 'root', retained: { value: 3 } },
  ];
  return doc;
}

test.each(['bone', 'ik', 'transform', 'path'] as const)('%s membership edits preserve data and survive JSON roundtrip', kind => {
  const doc = rig(), before = JSON.stringify(doc);
  const member: SkinMember = kind === 'bone' ? { kind, id: doc.bones[1].id } : { kind, name: 'follow' };
  const enabled = setMemberSkinRequired(doc, member, true, doc.skins[1].id);
  expect(memberNeedsSkin(enabled, member)).toBe(true);
  expect(skinIncludesMember(enabled, enabled.skins[1], member)).toBe(true);
  expect(skinIncludesMember(enabled, enabled.skins[0], member)).toBe(false);
  const both = setSkinMembership(enabled, member, doc.skins[0].id, true);
  expect(skinIncludesMember(both, both.skins[0], member)).toBe(true);
  const removed = setSkinMembership(both, member, doc.skins[1].id, false);
  expect(skinIncludesMember(removed, removed.skins[1], member)).toBe(false);
  const reopened = readSpineJson(writeSpineJson(removed)).doc;
  const remapped: SkinMember = kind === 'bone' ? { kind, id: reopened.bones[1].id } : member;
  expect(memberNeedsSkin(reopened, remapped)).toBe(true);
  expect(skinIncludesMember(reopened, reopened.skins[0], remapped)).toBe(true);
  const shared = setMemberSkinRequired(removed, member, false, doc.skins[0].id);
  expect(memberNeedsSkin(shared, member)).toBe(false);
  expect(shared.skins.every(skin => !skinIncludesMember(shared, skin, member))).toBe(true);
  if (kind !== 'bone') expect(shared.extras[kind]?.[0]).toMatchObject({ retained: { value: 3 }, skin: false });
  expect(JSON.stringify(doc)).toBe(before);
});

test('last membership removal keeps a bone inactive until skin-only mode is disabled', () => {
  const doc = rig(), member: SkinMember = { kind: 'bone', id: doc.bones[1].id };
  const enabled = setMemberSkinRequired(doc, member, true, doc.skins[1].id);
  const removed = setSkinMembership(enabled, member, doc.skins[1].id, false);
  expect(activeBoneFlags(removed, removed.skins[1])).toEqual([true, false]);
  const shared = setMemberSkinRequired(removed, member, false, doc.skins[1].id);
  expect(activeBoneFlags(shared, shared.skins[1])).toEqual([true, true]);
});

test('bone rename updates skin and constraint names without renaming path target slots or arbitrary data', () => {
  const doc = rig(); doc.skins[1].preserved = { bones: ['root', 'accessory'], metadata: 'root' };
  const before = JSON.stringify(doc), renamed = changeBone(doc, doc.bones[0].id, { name: 'origin' });
  expect(renamed.skins[1].preserved).toEqual({ bones: ['origin', 'accessory'], metadata: 'root' });
  expect(renamed.extras.ik?.[0]).toMatchObject({ target: 'origin' });
  expect(renamed.extras.transform?.[0]).toMatchObject({ target: 'origin' });
  expect(renamed.extras.path?.[0]).toMatchObject({ target: 'root' });
  const renamedMember = changeBone(renamed, doc.bones[1].id, { name: 'hat' });
  expect(renamedMember.skins[1].preserved.bones).toEqual(['origin', 'hat']);
  for (const section of ['ik', 'transform', 'path'] as const) expect(renamedMember.extras[section]?.[0]).toMatchObject({ bones: ['hat'] });
  expect(JSON.stringify(doc)).toBe(before);
});

test('invalid or stale selections are rejected without mutation', () => {
  const doc = rig(), member: SkinMember = { kind: 'bone', id: doc.bones[1].id };
  expect(() => setMemberSkinRequired(doc, { kind: 'bone', id: 'missing' }, true, doc.skins[0].id)).toThrow('Bone');
  expect(() => setMemberSkinRequired(doc, { kind: 'ik', name: 'missing' }, true, doc.skins[0].id)).toThrow('Constraint');
  expect(() => setMemberSkinRequired(doc, member, true, 'missing')).toThrow('Skin');
  expect(() => setSkinMembership(doc, member, doc.skins[0].id, true)).toThrow('Enable');
});
