import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import { curvePercent } from '../src/core/curve.ts';
const file = process.env.SPINE_38_RUNTIME || join(tmpdir(), 'bonework-spine-runtimes-3.8', 'spine-ts', 'build', 'spine-core.js');
const bytes = readFileSync(file), context = {};
runInNewContext(bytes.toString('utf8'), context, { filename: file, timeout: 10000 });
const curves = [{ type: 'linear' }, { type: 'stepped' }, ...[[1/3,0,2/3,1],[.42,0,1,1],[0,0,.58,1],[.2,-.4,.8,1.5],[0,1,1,0],[.5,0,.5,1]].map(([cx1,cy1,cx2,cy2])=>({type:'bezier',cx1,cy1,cx2,cy2}))];
let maxError = 0, samples = 0;
for (const curve of curves) {
  const reference = new context.spine.CurveTimeline(2);
  if (curve.type === 'stepped') reference.setStepped(0);
  else if (curve.type === 'bezier') reference.setCurve(0, curve.cx1, curve.cy1, curve.cx2, curve.cy2);
  for (let frame = 0; frame <= 120; frame++) {
    const progress = frame / 120;
    maxError = Math.max(maxError, Math.abs(curvePercent(curve, progress) - reference.getCurvePercent(0, progress))); samples++;
  }
}
const result = { runtime: file, runtimeSha256: createHash('sha256').update(bytes).digest('hex'), curves: curves.length, samples, maximumProgressDifference: maxError, tolerance: 1e-6, passed: maxError < 1e-6 };
console.log(JSON.stringify(result, null, 2));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(result, null, 2));
if (!result.passed) process.exitCode = 1;
