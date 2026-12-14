import type { SkeletonDoc } from './model';
import { record } from './constraint-values';
export type ConstraintKind = 'ik' | 'transform' | 'path';
/** Append after every constraint kind, including imported documents with gaps. */
export function nextConstraintOrder(doc: SkeletonDoc): number {
  return Math.max(-1, ...constraintList(doc).map(c => c.order)) + 1;
}
/** Spine 3.8's update cache requires a unique, contiguous order across all kinds. */
export function normalizedConstraintExtras(doc: SkeletonDoc): SkeletonDoc['extras'] {
  const list = constraintList(doc), extras = { ...doc.extras };
  for (const kind of ['ik', 'transform', 'path'] as const) {
    if (extras[kind]) extras[kind] = extras[kind]!.map((raw, index) => {
      const order = list.findIndex(c => c.kind === kind && c.index === index);
      return order < 0 || !record(raw) || (raw.order ?? 0) === order ? raw : { ...raw, order };
    });
  }
  return extras;
}
export function constraintList(doc: SkeletonDoc) {
  return (['ik','transform','path'] as const).flatMap(kind=>(doc.extras[kind]??[]).flatMap((raw,index)=>
    record(raw) && typeof raw.name==='string' ? [{kind,index,name:raw.name,
      order:typeof raw.order==='number' && Number.isFinite(raw.order)?raw.order:0,
      bones:Array.isArray(raw.bones)?raw.bones.map(String):[],target:String(raw.target??'—')}] : [])).sort((a,b)=>a.order-b.order);
}
/** Normalize order across all constraint types, preserving unknown imported fields. */
export function moveConstraint(doc:SkeletonDoc,kind:ConstraintKind,name:string,delta:-1|1):SkeletonDoc {
  const list=constraintList(doc), index=list.findIndex(c=>c.kind===kind&&c.name===name), to=index+delta;
  if(index<0 || to<0 || to>=list.length)return doc;
  [list[index],list[to]]=[list[to],list[index]];
  const extras={...doc.extras};
  for(const type of ['ik','transform','path'] as const) if(extras[type]) extras[type]=extras[type]!.map((raw,i)=> {
    const order=list.findIndex(c=>c.kind===type&&c.index===i);
    return order<0 || !record(raw)?raw:{...raw,order};
  });
  return {...doc,extras};
}
