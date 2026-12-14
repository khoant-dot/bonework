import { expect, test } from 'vitest';
import { heroDoc } from '../helpers/hero';
import { addMeshVertex, convertRegionToMesh } from '../../src/core/edit-mesh';
import { authorMeshVertex, constrainMeshPoint, connectMeshVertices, generateMeshVertices, replaceMeshHull } from '../../src/core/mesh-authoring';
import type { SkeletonDoc, MeshAttachment } from '../../src/core/model';
const fixture=()=>{const d=heroDoc();return convertRegionToMesh(d,d.skins[0].id,d.slots[0].id,'a');};
const args=(d:SkeletonDoc)=>[d,d.skins[0].id,d.slots[0].id,'a'] as const;
const mesh=(d:SkeletonDoc)=>d.skins[0].entries[0].attachment as MeshAttachment;
test('New creates a UV-mapped hull, Reset restores image corners, and invalid hull leaves source untouched',()=>{
  const d=fixture(), next=replaceMeshHull(...args(d),[-4,-4,4,-4,0,4]);
  expect(mesh(next).hull).toBe(3); mesh(next).uvs.forEach((v,i)=>expect(v).toBeCloseTo([.1,.9,.9,.9,.5,.1][i]));
  expect(mesh(d).hull).toBe(4);
  const restored=mesh(replaceMeshHull(...args(next))).vertices; if(restored.weighted) throw new Error('Expected unweighted');
  restored.xy.forEach((v,i)=>expect(v).toBeCloseTo([-5,-5,5,-5,5,5,-5,5][i]));
  expect(()=>replaceMeshHull(...args(d),[-4,-4,4,4,-4,4,4,-4])).toThrow();
  expect(mesh(replaceMeshHull(...args(d),[-20,-4,4,-4,0,4])).uvs[0]).toBe(0);
});
test('Modify updates UV with position so creating topology does not stretch the image',()=>{
  const d=fixture(), next=authorMeshVertex(...args(d),0,-4,-4);
  expect(mesh(next).uvs[0]).toBeCloseTo(.1); expect(mesh(next).uvs[1]).toBeCloseTo(.9);
  for (const [vertex,x,y,ex,ey] of [[0,-60,-4,-5,-4],[1,60,-4,5,-4],[2,0,60,0,5],[0,0,-60,0,-5],[3,-60,60,-5,5]]) {
    const preview=constrainMeshPoint(...args(d),x,y);
    expect(preview.xy[0]).toBeCloseTo(ex); expect(preview.xy[1]).toBeCloseTo(ey);
    const committed=mesh(authorMeshVertex(...args(d),vertex,x,y));
    if(committed.vertices.weighted) throw new Error('Expected unweighted');
    expect(committed.vertices.xy.slice(vertex*2,vertex*2+2)).toEqual(preview.xy);
    expect(committed.uvs.slice(vertex*2,vertex*2+2)).toEqual(preview.uv);
  }
});
test('Create splits internal and hull edges without zero-area triangles; Generate adds interior vertices',()=>{
  const d=fixture(), center=addMeshVertex(...args(d),0,0);
  expect(mesh(center).uvs.length).toBe(10); expect(mesh(center).triangles.length).toBe(12);
  const edge=addMeshVertex(...args(d),0,-5);
  expect(mesh(edge).hull).toBe(5); expect(mesh(edge).triangles.length).toBe(9);
  expect(mesh(generateMeshVertices(...args(d))).uvs.length).toBe(12);
});
test('Connect flips a diagonal, prevents crossing a manual edge and preserves it when generating vertices',()=>{
  const d=fixture(), next=connectMeshVertices(...args(d),1,3);
  expect(mesh(next).edges).toEqual([2,6]);
  expect(mesh(next).triangles).toHaveLength(6);
  for(let t=0;t<6;t+=3) expect(mesh(next).triangles.slice(t,t+3)).toEqual(expect.arrayContaining([1,3]));
  expect(()=>connectMeshVertices(...args(next),0,2)).toThrow(/crosses/);
  expect(mesh(generateMeshVertices(...args(next))).edges).toEqual([2,6]);
});
