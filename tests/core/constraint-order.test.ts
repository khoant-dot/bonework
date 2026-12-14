import { expect,test } from 'vitest';
import { heroDoc } from '../helpers/hero';
import { constraintList,moveConstraint } from '../../src/core/constraint-order';
import { addIkConstraint } from '../../src/core/edit-ik';
import { addTransformConstraint } from '../../src/core/transform-constraint';
import { writeSpineJson } from '../../src/io/spine-json/write';

test('appends across kinds and exports contiguous runtime orders after deletion gaps', () => {
  let doc = heroDoc();
  doc.extras = { transform: [{ name: 'follow', order: 5, bones: ['body'], target: 'root', rotateMix: 0.4 }] };
  doc = addIkConstraint(doc, [doc.bones[1].id], doc.bones[0].id);
  doc = addTransformConstraint(doc, [doc.bones[1].id], doc.bones[0].id);
  expect(constraintList(doc).map(c => c.order)).toEqual([5, 6, 7]);
  const before = structuredClone(doc), out = JSON.parse(writeSpineJson(doc));
  expect(out.transform.map((c: { order: number }) => c.order)).toEqual([0, 2]);
  expect(out.ik[0].order).toBe(1);
  expect(out.transform[0].rotateMix).toBe(0.4);
  expect(doc).toEqual(before);
});
test('constraint reorder crosses types, normalizes ties and preserves imported properties without mutation',()=>{
  const doc=heroDoc();doc.extras={ik:[{name:'aim',order:0,bones:['body'],target:'root',mix:.3}],
    transform:[{name:'follow',order:0,bones:['body'],target:'root',custom:{keep:true}}],path:[{name:'path',order:9}]};
  const next=moveConstraint(doc,'transform','follow',-1);
  expect(constraintList(next).map(c=>c.name)).toEqual(['follow','aim','path']);
  expect(constraintList(next).map(c=>c.order)).toEqual([0,1,2]);
  expect(next.extras.transform![0]).toMatchObject({custom:{keep:true}});
  expect(doc.extras.ik![0]).toMatchObject({order:0,mix:.3});
  expect(moveConstraint(next,'transform','follow',-1)).toBe(next);
});
