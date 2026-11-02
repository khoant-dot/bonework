import type { Id } from './ids';
import type { SkeletonDoc, Skin } from './model';
import { record } from './constraint-values';

export type SkinMember = { kind: 'bone'; id: Id } | { kind: 'ik' | 'transform' | 'path'; name: string };

function memberInfo(doc: SkeletonDoc, member: SkinMember) {
  if (member.kind === 'bone') {
    const bone = doc.bones.find(item => item.id === member.id);
    if (!bone) throw new Error('Bone no longer exists.');
    return { section: 'bones' as const, name: bone.name, required: bone.skinRequired };
  }
  const constraint = doc.extras[member.kind]?.find(item => record(item) && item.name === member.name);
  if (!record(constraint)) throw new Error('Constraint no longer exists.');
  return { section: member.kind, name: member.name, required: constraint.skin === true };
}

export function memberNeedsSkin(doc: SkeletonDoc, member: SkinMember): boolean {
  return memberInfo(doc, member).required;
}

export function skinIncludesMember(doc: SkeletonDoc, skin: Skin, member: SkinMember): boolean {
  const { section, name } = memberInfo(doc, member);
  const names = skin.preserved[section];
  return Array.isArray(names) && names.includes(name);
}

function withMembership(skin: Skin, section: string, name: string, enabled: boolean): Skin {
  const old = skin.preserved[section];
  const names = Array.isArray(old) ? old.filter(item => item !== name) : [];
  if (enabled) names.push(name);
  const preserved = { ...skin.preserved };
  if (names.length) preserved[section] = names;
  else delete preserved[section];
  return { ...skin, preserved };
}

/** Turning skin-only mode on assigns the current skin; turning it off removes obsolete memberships. */
export function setMemberSkinRequired(doc: SkeletonDoc, member: SkinMember, required: boolean, currentSkinId: Id): SkeletonDoc {
  const { section, name } = memberInfo(doc, member);
  if (!doc.skins.some(skin => skin.id === currentSkinId)) throw new Error('Skin no longer exists.');
  const skins = doc.skins.map(skin => !required ? withMembership(skin, section, name, false)
    : skin.id === currentSkinId ? withMembership(skin, section, name, true) : skin);
  if (member.kind === 'bone') return { ...doc, skins,
    bones: doc.bones.map(bone => bone.id === member.id ? { ...bone, skinRequired: required } : bone) };
  return { ...doc, skins, extras: { ...doc.extras, [member.kind]: doc.extras[member.kind]!.map(item =>
    record(item) && item.name === name ? { ...item, skin: required } : item) } };
}

/** Removing the last membership intentionally keeps the item skin-only (inactive everywhere). */
export function setSkinMembership(doc: SkeletonDoc, member: SkinMember, skinId: Id, enabled: boolean): SkeletonDoc {
  const { section, name, required } = memberInfo(doc, member);
  if (!required) throw new Error('Enable skin membership for this item first.');
  if (!doc.skins.some(skin => skin.id === skinId)) throw new Error('Skin no longer exists.');
  return { ...doc, skins: doc.skins.map(skin => skin.id === skinId ? withMembership(skin, section, name, enabled) : skin) };
}
