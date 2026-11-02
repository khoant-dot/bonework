import { useEffect, useRef, useState } from 'react';
import type { ImportedSpineSkeleton } from '../shared/api';

export function SpineSkeletonPicker({ skeletons, onChoose }: {
  skeletons: readonly ImportedSpineSkeleton[];
  onChoose(skeleton: ImportedSpineSkeleton | null): void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={dialogRef} className="skeleton-picker" aria-labelledby="skeleton-picker-title"
    onCancel={event => { event.preventDefault(); onChoose(null); }}>
    <h2 id="skeleton-picker-title">Choose a skeleton</h2>
    <p>This project contains {skeletons.length} exported skeletons. Open one to edit and save as a Bonework project.</p>
    <label htmlFor="skeleton-picker-select">Skeleton</label>
    <select id="skeleton-picker-select" autoFocus size={Math.min(8, skeletons.length)} value={index}
      onChange={event => setIndex(Number(event.target.value))}>
      {skeletons.map((skeleton, i) => <option value={i} key={`${i}-${skeleton.name}`}>
        {skeleton.name} — {skeleton.boneCount} {skeleton.boneCount === 1 ? 'bone' : 'bones'}, {skeleton.animationCount} {skeleton.animationCount === 1 ? 'animation' : 'animations'}
      </option>)}
    </select>
    <div className="dialog-actions">
      <button onClick={() => onChoose(null)}>Cancel</button>
      <button onClick={() => onChoose(skeletons[index] ?? null)}>Open skeleton</button>
    </div>
  </dialog>;
}
