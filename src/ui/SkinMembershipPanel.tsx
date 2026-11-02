import { useEffect, useState } from 'react';
import type { Id } from '../core/ids';
import type { SkeletonDoc, Skin } from '../core/model';
import { ikConstraints } from '../core/ik';
import { transformConstraints } from '../core/transform-constraint';
import { pathConstraints } from '../core/path-constraint';
import { memberNeedsSkin, setMemberSkinRequired, setSkinMembership, skinIncludesMember, type SkinMember } from '../core/skin-membership';

export function SkinMembershipPanel({ doc, skin, selectedBoneId, onChange }: {
  doc: SkeletonDoc; skin: Skin; selectedBoneId: Id | null; onChange(doc: SkeletonDoc): void;
}) {
  const items: { key: string; label: string; member: SkinMember }[] = [
    ...doc.bones.map(bone => ({ key: `bone:${bone.id}`, label: `Bone: ${bone.name}`, member: { kind: 'bone' as const, id: bone.id } })),
    ...(['ik', 'transform', 'path'] as const).flatMap(kind => (kind === 'ik' ? ikConstraints(doc)
      : kind === 'transform' ? transformConstraints(doc) : pathConstraints(doc)).map(item => ({
      key: `${kind}:${item.name}`, label: `${kind.toUpperCase()}: ${item.name}`, member: { kind, name: item.name },
    }))),
  ];
  const [key, setKey] = useState(`bone:${selectedBoneId}`);
  const [error, setError] = useState('');
  useEffect(() => { if (selectedBoneId) setKey(`bone:${selectedBoneId}`); setError(''); }, [selectedBoneId]);
  const item = items.find(item => item.key === key) ?? items[0];
  if (!item) return null;
  const required = memberNeedsSkin(doc, item.member);
  const change = (action: () => SkeletonDoc) => {
    try { onChange(action()); setError(''); }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); }
  };
  return <details className="bone-properties skin-membership">
    <summary>Skin membership</summary>
    <label>Item<select aria-label="Skin membership item" value={item.key} onChange={event => { setKey(event.target.value); setError(''); }}>
      {items.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
    </select></label>
    <label>Use skin membership<input type="checkbox" checked={required}
      onChange={event => change(() => setMemberSkinRequired(doc, item.member, event.target.checked, skin.id))} /></label>
    {required ? <>
      <p className="panel-help">Choose skins that activate this item. A bone also activates its parents; a constraint needs an active target.</p>
      <div role="group" aria-label="Assigned skins">
        {doc.skins.map(assigned => <label key={assigned.id}>{assigned.name}<input type="checkbox"
          aria-label={`Assign to skin ${assigned.name}`} checked={skinIncludesMember(doc, assigned, item.member)}
          onChange={event => change(() => setSkinMembership(doc, item.member, assigned.id, event.target.checked))} /></label>)}
      </div>
    </> : <p className="panel-help">This item is available in every skin.</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
