import type { SkeletonDoc } from '../../src/core/model';
import { buildDoc } from './build';
import { framedPng, solidPng } from './images';

/** Bones root and body (child of root, x 10); slot 'a' on body shows region 'a' (10x10), slot 'b' on root shows region 'b' (4x4). */
export function heroDoc(): SkeletonDoc {
  return buildDoc({
    bones: [['root', null], ['body', 'root', { x: 10 }]],
    slots: [['a', 'body', { attachmentName: 'a' }], ['b', 'root', { attachmentName: 'b' }]],
    regions: [['a', 'a', { width: 10, height: 10 }], ['b', 'b', { width: 4, height: 4 }]],
  });
}

/** The images of heroDoc: 'a' is red in the middle 6x6 of 10x10, 'b' is a solid blue 4x4. */
export function heroImages(): Map<string, Uint8Array> {
  return new Map([
    ['a', framedPng(10, 10, { x: 2, y: 2, width: 6, height: 6 }, [255, 0, 0, 255])],
    ['b', solidPng(4, 4, [0, 0, 255, 255])],
  ]);
}
