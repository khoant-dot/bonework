import { useMemo, useState } from 'react';
import type { Id } from '../core/ids';
import { ownSkinEntry } from '../core/lookup';
import { imageNameOf, type SkeletonDoc, type Skin } from '../core/model';
import type { RgbaImage } from '../io/image';
import { ArtworkThumbnail } from './ArtworkThumbnail';
import { isDefaultSkin } from '../core/skin-management';
import { TreeDeleteButton } from './TreeDeleteButton';
import { UiIcon } from './icons';

interface Props {
  doc: SkeletonDoc;
  skin: Skin;
  images: ReadonlyMap<string, RgbaImage>;
  pinnedIds: readonly Id[];
  onSelect(id: Id): void;
  onChangePins(ids: Id[]): void;
  onDelete(id: Id): void;
}

function representative(skin: Skin, base: Skin, images: ReadonlyMap<string, RgbaImage>) {
  let best: Skin['entries'][number] | undefined;
  let bestRank = -1, bestArea = 0;
  for (const entry of skin.entries) {
    const name = imageNameOf(entry.key, entry.attachment);
    const image = name ? images.get(name) : undefined;
    if (!name || !image) continue;
    const shared = ownSkinEntry(base, entry.slotId, entry.key);
    const differs = !shared || imageNameOf(shared.key, shared.attachment) !== name;
    const basename = name.split(/[\\/]/).pop()?.toLowerCase();
    const rank = basename === skin.name.toLowerCase() ? 2 : differs ? 1 : 0;
    const area = image.width * image.height;
    if (rank > bestRank || (rank === bestRank && area > bestArea)) {
      best = entry; bestRank = rank; bestArea = area;
    }
  }
  return best;
}

export function SkinLayers({ doc, skin, images, pinnedIds, onSelect, onChangePins, onDelete }: Props) {
  const thumbnails = useMemo(() => new Map(doc.skins.map(item =>
    [item.id, representative(item, doc.skins[0], images)])), [doc.skins, images]);
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || to >= pinnedIds.length || from === to) return;
    const next = [...pinnedIds];
    next.splice(to, 0, next.splice(from, 1)[0]);
    onChangePins(next);
  };
  return <>
    <div className="skin-list" aria-label="Skins">
      {doc.skins.map(item => <div className={`skin-row${item.id === skin.id ? ' active' : ''}`} key={item.id}>
        <button className="skin-select" title={item.name} aria-pressed={item.id === skin.id} onClick={() => onSelect(item.id)}>
          <ArtworkThumbnail entry={thumbnails.get(item.id)} images={images} /><span>{item.name}</span>
          <small>{item.entries.length}</small>
        </button>
        {item.id !== doc.skins[0]?.id && <button className="skin-pin" aria-pressed={pinnedIds.includes(item.id)}
          aria-label={`${pinnedIds.includes(item.id) ? 'Unpin' : 'Pin'} skin ${item.name}`}
          title={pinnedIds.includes(item.id) ? 'Remove from preview mix' : 'Keep visible with other skins'}
          onClick={() => onChangePins(pinnedIds.includes(item.id) ? pinnedIds.filter(id => id !== item.id) : [item.id, ...pinnedIds])}>
          <UiIcon name="pin" />
        </button>}
        {!isDefaultSkin(doc, item) && <TreeDeleteButton kind="skin" name={item.name} onDelete={() => onDelete(item.id)} />}
      </div>)}
    </div>
    {!!pinnedIds.length && <div className="skin-pins" aria-label="Pinned skins">
      <div className="skin-pins-heading"><UiIcon name="pin" /><strong>Pinned skins</strong><small>Top wins</small></div>
      {pinnedIds.map((id, index) => {
        const item = doc.skins.find(candidate => candidate.id === id)!;
        return <div className="skin-pin-row" key={id} draggable
          onDragStart={event => { event.dataTransfer.setData('application/x-bonework-skin-pin', id); event.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={event => { if (event.dataTransfer.types.includes('application/x-bonework-skin-pin')) event.preventDefault(); }}
          onDrop={event => { event.preventDefault(); move(pinnedIds.indexOf(event.dataTransfer.getData('application/x-bonework-skin-pin')), index); }}>
          <UiIcon name="grip" /><button className="skin-pin-name" aria-pressed={id === skin.id} onClick={() => onSelect(id)}>{item.name}</button>
          <button aria-label={`Raise pinned skin ${item.name}`} disabled={index === 0} onClick={() => move(index, index - 1)}>↑</button>
          <button aria-label={`Lower pinned skin ${item.name}`} disabled={index === pinnedIds.length - 1} onClick={() => move(index, index + 1)}>↓</button>
        </div>;
      })}
      {!pinnedIds.includes(skin.id) && skin.id !== doc.skins[0]?.id && <p className="skin-mix-note">{skin.name} is active above the pins.</p>}
    </div>}
  </>;
}

export function SkinArtwork({ skin, images, onSelect }: {
  skin: Skin; images: ReadonlyMap<string, RgbaImage>; onSelect(slotId: Id, key: string): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const entries = expanded ? skin.entries : skin.entries.slice(0, 6);
  return <div className="skin-artwork">
    {entries.map(entry => <button key={`${entry.slotId}/${entry.key}`} title={entry.key} onClick={() => onSelect(entry.slotId, entry.key)}>
      <ArtworkThumbnail entry={entry} images={images} /><span>{entry.key}</span>
    </button>)}
    {skin.entries.length > 6 && <button className="skin-artwork-more" onClick={() => setExpanded(value => !value)}>
      {expanded ? 'Show fewer' : `Show all ${skin.entries.length} attachments`}
    </button>}
    {!skin.entries.length && <p className="panel-help">Select a slot, then assign an image to this skin.</p>}
  </div>;
}
