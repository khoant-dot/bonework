import type { SkeletonDoc, MeshAttachment } from './model';
import { addMeshVertex, changeMesh, delaunayOptimize, guardDeformTopology, moveMeshVertex, triangulate } from './edit-mesh';
import { setupOf, setupPositions } from './mesh-weight-math';

function positions(doc: SkeletonDoc, slot: string, mesh: MeshAttachment): number[] {
  const {pose,slotBone}=setupOf(doc,slot); return setupPositions(doc,pose,slotBone,mesh).local;
}
function meshOf(doc: SkeletonDoc, skin: string, slot: string, key: string): MeshAttachment {
  const mesh = doc.skins.find(s => s.id === skin)?.entries.find(e => e.slotId === slot && e.key === key)?.attachment;
  if (mesh?.type !== 'mesh') throw new Error('Select a mesh.');
  return mesh;
}
/** Piecewise affine mapping; extrapolate the closest triangle at the image boundary. */
function mapPoint(from: readonly number[], to: readonly number[], triangles: readonly number[], x: number, y: number): number[] {
  let best: number[] | null = null, score = -Infinity;
  for (let t = 0; t < triangles.length; t += 3) {
    const [a,b,c] = triangles.slice(t,t+3).map(i => i*2);
    const d = (from[b+1]-from[c+1])*(from[a]-from[c])+(from[c]-from[b])*(from[a+1]-from[c+1]);
    if (Math.abs(d)<1e-10) continue;
    const u=((from[b+1]-from[c+1])*(x-from[c])+(from[c]-from[b])*(y-from[c+1]))/d;
    const v=((from[c+1]-from[a+1])*(x-from[c])+(from[a]-from[c])*(y-from[c+1]))/d, w=1-u-v;
    const next=Math.min(u,v,w);
    if(next>score) { score=next; best=[0,1].map(k=>u*to[a+k]+v*to[b+k]+w*to[c+k]); }
    if(next>=-1e-8) break;
  }
  if(!best) throw new Error('Cannot map a mesh with degenerate triangles.');
  return best;
}
/** Clamp in image UV space so rotated/scaled attachments retain their original image boundary. */
export function constrainMeshPoint(doc: SkeletonDoc, skin: string, slot: string, key: string, x: number, y: number): { xy: number[]; uv: number[] } {
  const mesh=meshOf(doc,skin,slot,key), xy=positions(doc,slot,mesh);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Invalid mesh coordinates.');
  const raw=mapPoint(xy,mesh.uvs,mesh.triangles,x,y);
  const uv=raw.map(v=>Math.max(0,Math.min(1,v)));
  return { xy: raw.every((v,i)=>v===uv[i]) ? [x,y] : mapPoint(mesh.uvs,xy,mesh.triangles,uv[0],uv[1]), uv };
}
export function authorMeshVertex(doc: SkeletonDoc, skin: string, slot: string, key: string, vertex: number, x: number, y: number): SkeletonDoc {
  const {xy,uv}=constrainMeshPoint(doc,skin,slot,key,x,y);
  const moved=moveMeshVertex(doc,skin,slot,key,vertex,xy[0],xy[1]);
  return changeMesh(moved,skin,slot,key,m=> { const uvs=m.uvs.slice(); uvs.splice(vertex*2,2,...uv); return {...m,uvs}; });
}
export function replaceMeshHull(doc: SkeletonDoc, skin: string, slot: string, key: string, xy?: number[]): SkeletonDoc {
  guardDeformTopology(doc,skin,slot,key);
  return changeMesh(doc,skin,slot,key,mesh=>{
    if(mesh.vertices.weighted) throw new Error('Unbind weights before replacing the mesh outline.');
    const source=mesh.vertices.xy;
    const rawUvs=xy ? xy.flatMap((x,i)=>i%2?[]:mapPoint(source,mesh.uvs,mesh.triangles,x,xy![i+1])) : [0,1,1,1,1,0,0,0];
    if(rawUvs.some(v=>!Number.isFinite(v))) throw new Error('Invalid outline coordinates.');
    const uvs=rawUvs.map(v=>Math.max(0,Math.min(1,v)));
    if(xy) xy=uvs.flatMap((u,i)=>i%2?[]:mapPoint(mesh.uvs,source,mesh.triangles,u,uvs[i+1]));
    const points=xy ?? uvs.flatMap((u,i)=>i%2?[]:mapPoint(mesh.uvs,source,mesh.triangles,u,uvs[i+1]));
    if(points.length<6) throw new Error('Place at least three outline vertices.');
    // Reject crossing hull edges before ear clipping.
    const n=points.length/2;
    for(let a=0;a<n;a++) for(let b=a+2;b<n;b++) {
      if(a===0&&b===n-1) continue;
      if(crosses(points,a,(a+1)%n,b,(b+1)%n)) throw new Error('The outline crosses itself. Move or undo the last point.');
    }
    const {edges: _edges,...rest}=mesh;
    return {...rest,uvs,vertices:{weighted:false,xy:points},hull:n,triangles:triangulate(points)};
  });
}
export function generateMeshVertices(doc: SkeletonDoc, skin: string, slot: string, key: string): SkeletonDoc {
  const mesh=meshOf(doc,skin,slot,key), p=positions(doc,slot,mesh);
  if(mesh.uvs.length/2+mesh.triangles.length/3>1000) throw new Error('Generate is limited to 1000 vertices.');
  let result=doc;
  for(let t=0;t<mesh.triangles.length;t+=3) {
    const ids=mesh.triangles.slice(t,t+3);
    result=addMeshVertex(result,skin,slot,key,ids.reduce((s,i)=>s+p[i*2],0)/3,ids.reduce((s,i)=>s+p[i*2+1],0)/3);
  }
  return result;
}
/** Map an image-space outline through the current attachment, retaining its transform and exact UVs. */
export function replaceMeshUvHull(doc: SkeletonDoc, skin: string, slot: string, key: string, uvs: number[]): SkeletonDoc {
  const mesh = meshOf(doc, skin, slot, key);
  if (mesh.vertices.weighted) throw new Error('Unbind weights before tracing a new outline.');
  if (uvs.length < 6 || uvs.length % 2 || uvs.some(v => !Number.isFinite(v) || v < 0 || v > 1)) throw new Error('Invalid trace outline.');
  const xy = uvs.flatMap((u, i) => i % 2 ? [] : mapPoint(mesh.uvs, mesh.vertices.weighted ? [] : mesh.vertices.xy, mesh.triangles, u, uvs[i + 1]));
  return changeMesh(replaceMeshHull(doc, skin, slot, key, xy), skin, slot, key, m => ({ ...m, uvs: uvs.slice() }));
}

/**
 * Seed a regular staggered interior vertex grid inside an unweighted mesh hull, insert each point,
 * and apply constrained Delaunay edge-flipping so triangles stay near-equilateral with no thin slivers.
 */
export function populateMeshGrid(doc: SkeletonDoc, skin: string, slot: string, key: string, spacing: number): SkeletonDoc {
  if (!Number.isFinite(spacing) || spacing <= 2) throw new Error('Grid spacing must be greater than 2.');
  const initialMesh = meshOf(doc, skin, slot, key);
  if (initialMesh.vertices.weighted) throw new Error('Unbind weights before populating a mesh grid.');

  // 1. Subdivide any long hull edges so perimeter vertices are evenly spaced (prevents sawtooth edge slivers).
  const initialPos = positions(doc, slot, initialMesh);
  const refinedHullXy: number[] = [];
  const refinedHullUv: number[] = [];
  const origHull = initialMesh.hull;
  for (let i = 0; i < origHull; i++) {
    const next = (i + 1) % origHull;
    const ax = initialPos[i * 2], ay = initialPos[i * 2 + 1];
    const bx = initialPos[next * 2], by = initialPos[next * 2 + 1];
    const au = initialMesh.uvs[i * 2], av = initialMesh.uvs[i * 2 + 1];
    const bu = initialMesh.uvs[next * 2], bv = initialMesh.uvs[next * 2 + 1];
    const len = Math.hypot(bx - ax, by - ay);
    const segs = Math.max(1, Math.round(len / spacing));
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      refinedHullXy.push(ax + (bx - ax) * t, ay + (by - ay) * t);
      refinedHullUv.push(au + (bu - au) * t, av + (bv - av) * t);
    }
  }
  let result = changeMesh(doc, skin, slot, key, m => {
    const { edges: _edges, ...rest } = m;
    return {
      ...rest,
      uvs: refinedHullUv,
      vertices: { weighted: false, xy: refinedHullXy },
      hull: refinedHullXy.length / 2,
      triangles: triangulate(refinedHullXy),
    };
  });

  // 2. Seed staggered interior grid points well inside the refined hull.
  const startMesh = meshOf(result, skin, slot, key);
  const p = positions(result, slot, startMesh);
  const hullCount = startMesh.hull;
  const hullPts: [number, number][] = Array.from({ length: hullCount }, (_, i) => [p[i * 2], p[i * 2 + 1]]);

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [hx, hy] of hullPts) {
    if (hx < minX) minX = hx; if (hx > maxX) maxX = hx;
    if (hy < minY) minY = hy; if (hy > maxY) maxY = hy;
  }

  const pointInHull = (x: number, y: number): boolean => {
    let inside = false;
    for (let i = 0, j = hullPts.length - 1; i < hullPts.length; j = i++) {
      const [xi, yi] = hullPts[i], [xj, yj] = hullPts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const distToHull = (x: number, y: number): number => {
    let best = Infinity;
    for (let i = 0; i < hullPts.length; i++) {
      const [ax, ay] = hullPts[i], [bx, by] = hullPts[(i + 1) % hullPts.length];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      const d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
      if (d < best) best = d;
    }
    return best;
  };

  const rowStep = spacing * Math.sqrt(3) / 2;
  const margin = spacing * 0.45;
  const candidates: [number, number][] = [];
  for (let row = 0, y = minY + margin; y <= maxY - margin; row++, y += rowStep) {
    const xOffset = (row % 2) * (spacing * 0.5);
    for (let x = minX + margin + xOffset; x <= maxX - margin; x += spacing) {
      if (pointInHull(x, y) && distToHull(x, y) >= margin) candidates.push([x, y]);
    }
  }

  const maxAdd = Math.max(0, 600 - startMesh.uvs.length / 2);
  for (const [cx, cy] of candidates.slice(0, maxAdd)) {
    try {
      result = addMeshVertex(result, skin, slot, key, cx, cy);
    } catch {
      // Skip boundary edge-case points cleanly.
    }
  }
  return changeMesh(result, skin, slot, key, m => {
    const xy = positions(result, slot, m);
    return { ...m, triangles: delaunayOptimize(xy, m.triangles, m.hull, m.edges) };
  });
}
function crosses(p: readonly number[], a:number,b:number,c:number,d:number): boolean {
  const side=(i:number,j:number,k:number)=>(p[j*2]-p[i*2])*(p[k*2+1]-p[i*2+1])-(p[j*2+1]-p[i*2+1])*(p[k*2]-p[i*2]);
  return side(a,b,c)*side(a,b,d)<-1e-10 && side(c,d,a)*side(c,d,b)<-1e-10;
}
/** Insert a constrained edge by flipping crossed diagonals in convex adjacent triangles. */
export function connectMeshVertices(doc: SkeletonDoc, skin: string, slot: string, key: string, a:number,b:number): SkeletonDoc {
  guardDeformTopology(doc,skin,slot,key);
  return changeMesh(doc,skin,slot,key,mesh=>{
    const p=positions(doc,slot,mesh), n=p.length/2, tris=mesh.triangles.slice(), edges=mesh.edges?.slice() ?? [];
    if(![a,b].every(i=>Number.isInteger(i)&&i>=0&&i<n)||a===b) throw new Error('Choose two different vertices.');
    const has=()=>{for(let t=0;t<tris.length;t+=3) if(tris.slice(t,t+3).includes(a)&&tris.slice(t,t+3).includes(b)) return true; return false;};
    for(let pass=0;pass<tris.length&&!has();pass++) {
      let flipped=false;
      for(let t=0;t<tris.length&&!flipped;t+=3) for(let k=0;k<3&&!flipped;k++) {
        const c=tris[t+k],d=tris[t+(k+1)%3],e=tris[t+(k+2)%3];
        if(!crosses(p,a,b,c,d)) continue;
        if(edges.some((v,i)=>i%2===0&&((v===c*2&&edges[i+1]===d*2)||(v===d*2&&edges[i+1]===c*2)))) throw new Error('This connection crosses an existing manual edge.');
        for(let u=t+3;u<tris.length;u+=3) {
          const tri=tris.slice(u,u+3); if(!tri.includes(c)||!tri.includes(d)) continue;
          const f=tri.find(i=>i!==c&&i!==d)!;
          if(!crosses(p,c,d,e,f)) continue;
          tris.splice(t,3,e,f,d); tris.splice(u,3,f,e,c); flipped=true; break;
        }
      }
      if(!flipped) throw new Error('Cannot connect across the outline or through another vertex.');
    }
    if(!has()) throw new Error('Could not connect those vertices.');
    if(!edges.some((v,i)=>i%2===0&&((v===a*2&&edges[i+1]===b*2)||(v===b*2&&edges[i+1]===a*2)))) edges.push(a*2,b*2);
    return {...mesh,triangles:tris,edges};
  });
}
