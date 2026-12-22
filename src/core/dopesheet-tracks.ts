import { record, type Raw } from './constraint-values';
import { timelineIdentity, type TimelineTarget } from './graph-clipboard';
import type { Animation, SkeletonDoc } from './model';

export interface DopesheetTrack {
  id: string; label: string; target: TimelineTarget; keys: (Raw & { time: number })[];
  group?: { kind: 'bone' | 'slot'; id: string; name: string };
  /** The timeline in the animation that the keys were read from. Another object than before: the row was edited. */
  source: unknown;
}
/** Each row addresses a complete timeline, not one numeric Graph coordinate. */
export function dopesheetTracks(doc: SkeletonDoc, animation: Animation): DopesheetTrack[] {
  const result: DopesheetTrack[] = [];
  const add = (target: TimelineTarget, label: string, value: unknown, group?: DopesheetTrack['group'], source = value) => {
    const keys = Array.isArray(value) ? value.filter(record).flatMap(key => {
      const time = key.time ?? 0;
      return typeof time === 'number' && Number.isFinite(time) && time >= 0 ? [{ ...key, time }] : [];
    }).sort((a, b) => a.time - b.time) : [];
    if (keys.length) result.push({ id: timelineIdentity(target), target, label, keys, group, source });
  };
  for (const slot of doc.slots) {
    const group = { kind: 'slot' as const, id: slot.id, name: slot.name };
    add({ kind: 'attachment', slotId: slot.id }, `${slot.name} attachment`, animation.slots?.[slot.id]?.attachment, group);
    add({ kind: 'slot', slotId: slot.id, field: 'r' }, `${slot.name} color`, animation.slots?.[slot.id]?.color, group);
    const preserved = animation.slots?.[slot.id]?.preserved;
    if (record(preserved)) add({ kind: 'twoColor', slotId: slot.id, field: 'r' }, `${slot.name} twoColor`, preserved.twoColor, group);
  }
  for (const bone of doc.bones) for (const channel of ['translate', 'rotate', 'scale', 'shear'] as const) {
    const field = channel === 'rotate' ? 'rotation' : channel === 'scale' ? 'scaleX' : channel === 'shear' ? 'shearX' : 'x';
    add({ kind: 'bone', boneId: bone.id, channel, field }, `${bone.name} ${channel}`, animation.bones?.[bone.id]?.[channel], { kind: 'bone', id: bone.id, name: bone.name });
  }
  add({ kind: 'drawOrder' }, 'draw order', animation.drawOrder);
  const events = Array.isArray(animation.preserved.events) ? animation.preserved.events.filter(record) : [];
  for (const name of new Set(events.flatMap(key => typeof key.name === 'string' ? [key.name] : [])))
    add({ kind: 'event', name }, `Event / ${name}`, events.filter(key => key.name === name), undefined, animation.preserved.events);
  for (const kind of ['ik', 'transform'] as const) {
    const root = animation.preserved[kind];
    if (record(root)) for (const [name, value] of Object.entries(root)) {
      const target: TimelineTarget = kind === 'ik' ? { kind, name, field: 'mix' } : { kind, name, field: 'rotateMix' };
      add(target, `${kind} / ${name}`, value);
    }
  }
  for (const kind of ['path', 'paths'] as const) {
    const paths = animation.preserved[kind];
    if (record(paths)) for (const [name, raw] of Object.entries(paths)) if (record(raw)) {
      for (const channel of ['position', 'spacing', 'mix'] as const)
        add(kind === 'path' ? { kind, name, channel, field: channel === 'mix' ? 'rotateMix' : channel } : { kind, name, channel }, `${kind} / ${name} / ${channel}`, raw[channel]);
    }
  }
  for (const kind of ['deform', 'ffd'] as const) {
    const skins = animation.preserved[kind];
    if (record(skins)) for (const [skinName, raw] of Object.entries(skins)) if (record(raw)) {
      for (const [slotName, attachments] of Object.entries(raw)) if (record(attachments)) {
        const slot = doc.slots.find(s => s.name === slotName); if (!slot) continue;
        for (const [attachment, keys] of Object.entries(attachments))
          add(kind === 'deform' ? { kind, skinName, slotId: slot.id, attachment, coordinate: 0 } : { kind, skinName, slotId: slot.id, attachment },
            `${kind} / ${skinName} / ${slotName} / ${attachment}`, keys);
      }
    }
  }
  return result;
}
