import type { Id } from './ids';
import type { SkeletonDoc, Slot } from './model';

/**
 * A draw order key lists every slot. A key that misses slots gets them on top, in the setup order, and one that then
 * equals the setup order becomes a reset key. Gives back the same document when every key is complete.
 */
export function completeDrawOrders(doc: SkeletonDoc): SkeletonDoc {
  const setup = doc.slots.map(slot => slot.id), known = new Set(setup);
  const complete = (order: Id[]): Id[] | null => {
    const kept = [...new Set(order)].filter(id => known.has(id)), listed = new Set(kept);
    const next = [...kept, ...setup.filter(id => !listed.has(id))];
    return next.every((id, i) => id === setup[i]) ? null : next;
  };
  const broken = (order: Id[] | null) => order !== null
    && (order.length !== setup.length || new Set(order).size !== setup.length || order.some(id => !known.has(id)));
  if (!doc.animations.some(anim => anim.drawOrder?.some(key => broken(key.order)))) return doc;
  return { ...doc, animations: doc.animations.map(anim => anim.drawOrder?.some(key => broken(key.order))
    ? { ...anim, drawOrder: anim.drawOrder.map(key => broken(key.order) ? { ...key, order: complete(key.order!) } : key) } : anim) };
}

/** The document with one more slot: on top in the setup and at every draw order key. */
export function withNewSlot(doc: SkeletonDoc, slot: Slot): SkeletonDoc {
  return completeDrawOrders({ ...doc, slots: [...doc.slots, slot] });
}
