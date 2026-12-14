import { useMemo } from 'react';
import { imageNameOf, type Skin } from '../core/model';
import type { RgbaImage } from '../io/image';
import { UiIcon } from './icons';

const thumbnails = new WeakMap<RgbaImage, string>();

function thumbnail(image: RgbaImage): string {
  const cached = thumbnails.get(image);
  if (cached) return cached;
  const source = document.createElement('canvas');
  source.width = image.width;
  source.height = image.height;
  source.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
  const target = document.createElement('canvas');
  target.width = target.height = 80;
  const scale = 76 / Math.max(image.width, image.height);
  const width = image.width * scale, height = image.height * scale;
  target.getContext('2d')!.drawImage(source, (80 - width) / 2, (80 - height) / 2, width, height);
  const url = target.toDataURL();
  source.width = source.height = 0;
  thumbnails.set(image, url);
  return url;
}

export function ArtworkThumbnail({ entry, images }: {
  entry?: Skin['entries'][number]; images: ReadonlyMap<string, RgbaImage>;
}) {
  const name = entry && imageNameOf(entry.key, entry.attachment);
  const image = name ? images.get(name) : undefined;
  const url = useMemo(() => image ? thumbnail(image) : null, [image]);
  return <span className={`art-thumb${url ? '' : ' art-thumb-empty'}`} aria-hidden="true">
    {url ? <img src={url} alt="" draggable={false} /> : <UiIcon name="image" />}
  </span>;
}
