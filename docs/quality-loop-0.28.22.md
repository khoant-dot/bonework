# Bonework 0.28.22: alpha trace and quality loop

Date: 2026-11-20. Continues the 0.28.21 Antigravity takeover in the existing working tree.

## New workflow

Select an image in Setup, choose **Edit Mesh**, then **Trace**. Adjust **Alpha cutoff** (1–255), **Simplify** (image pixels), and **Margin** (image pixels). The viewport previews the new outline while the committed mesh remains unchanged. **Apply Trace** commits one undo action; **Cancel Trace** or Escape restores the previous view. Escape works inside the numeric fields too. Save during preview saves the committed project.

Tracing follows the image alpha, keeps concave outlines where possible, and preserves pixels at or above the cutoff. Large images are conservatively sampled rather than dropping thin features. Separate islands or overly complex contours use one enclosing outline with a visible explanation. Transparent holes remain transparent in the texture; they are not separate mesh holes. The UI uses a 128-vertex budget, and inputs are bounded to 64 million image pixels.

Weighted meshes must be unbound before tracing. Existing deform/FFD timelines, including independent timelines on linked children, block topology replacement with an inline explanation. We do not silently remap or discard those keys. Tracing retains the attachment's image mapping and transform. It does not automatically create interior vertices or weights; use Create/Generate and the existing weight tools afterward.

The supplied `E:/nuoc-spine-export-20261019/nuoc.json` was exercised on a separate temporary project. Its `Layer 1` duck produced a 22-vertex outline with default settings. Original assets were not overwritten.

## Defects repaired

- Paint, selected Smooth and no-op Prune retain the bind coordinates of untouched vertices. Imported influences with different bind offsets no longer change their animated shape when editing a different vertex.
- Weighted edge insertion/deletion also preserves untouched bind coordinates.
- Setup vertex movement rejects triangle inversion or collapse in meshes with interior/weighted topology. Animated deform editing remains separate.
- Topology edits on a source mesh detect deform/FFD timelines belonging to linked meshes that share its geometry.
- Packed atlases extrude edge and corner RGBA into half the available padding before optional premultiplication. Padding 2 or more protects linear sampling at region edges; padding 0 or 1 does not provide an extrusion border. Layout and region UV metadata stay unchanged.
- Import recognizes uppercase `.JSON`, `.ATLAS` and `.ATLAS.TXT`, prioritizing the skeleton's matching atlas over unrelated files.
- Mesh toolbar buttons no longer swallow global Escape, Ctrl+Z and Ctrl+S.
- Empty/invalid transform fields restore their committed value on blur. Escape cancels the numeric edit.

## Quality loop and evidence

Three requested sub-agents inspected mesh/weights, export, and UI independently. They produced reproducible tests and UI observations, then stopped because the workspace exhausted agent credits. The root agent implemented the fixes, finished tracing, reran their checks and performed release verification. The independent agents did not complete a final review of the fixes.

| Check | Result |
| --- | --- |
| Initial new mesh/export regressions | 12 failing, 3 passing; failures reproduced before fixes |
| Final mesh/export regressions | All 16 passing, including one additional weighted-topology regression |
| Full unit/integration suite | 592 passed, 6 optional tests skipped; 89 files passed, 4 skipped |
| TypeScript | All three configurations passed |
| Targeted Electron workflows | All 15 unique workflows passed across the regression run and Trace rerun |
| UI probes | All 9 passed: focused-button shortcuts, narrow mesh toolbar, long Export title, three invalid scales, empty transform input |
| Official spine-ts 3.8 | 9 bundles, 156 skin/animation samples; finite geometry, matching draw order and poses; max mesh difference 0.000003815 world units |
| Unity 6000.4.1f1 + installed spine-unity 3.8 | All 9 bundles auto-imported and generated nonempty meshes; 156 samples; traced duck variants generated 30 total mesh vertices including other slots |

The first Trace E2E runs exposed two test-harness assumptions: native window titles do not contain the dirty marker, and exported UVs use six-decimal rounding. The test now waits for the actual save write/filename dirty indicator and checks UVs within the writer's precision. No production behavior was relaxed to satisfy these assertions.

Unity validation used batch mode without graphics: import, animation evaluation and generated geometry passed; rendered pixel/color equivalence is not established. The validation project's Linear color space emitted the expected PMA warnings, and Unity logged a shutdown network callback warning. Use the matching straight-alpha workflow for Linear projects. This is not a clean-console or complete Spine-parity claim.

Evidence and repeatable checks:

- `tests/core/mesh-quality.test.ts`, `tests/core/mesh-trace.test.ts`, `tests/io/export-quality.test.ts`.
- `e2e/mesh-trace.spec.ts`; regression coverage also includes mesh skinning/deform/weights, supplied nuoc editing, save race, export settings, interaction and UI readability.
- `scripts/qa-quality-ui.mjs`; `work/quality-ui-report-before.json`, `work/quality-ui-report.json`.
- `work/quality-loop-red.log`, `work/quality-unit-0.28.22.log`, `work/quality-e2e-0.28.22.log`, `work/trace-e2e-green.log`.
- `work/trace-nuoc-preview.png`, `work/trace-narrow-preview.png`.
- `work/export-check-0.28.22/report.json`, its 9 bundles, and `work/unity-export-0.28.22.json` / `.log`.

Remaining larger gaps include shared Dopesheet/Graph bulk editing, combined skins, two-color authoring/rendering, ghosting and mixing preview, audio playback, multi-skeleton scenes and 4.x/binary export. None is claimed complete by this release.

## Packaged build

`dist/Bonework-0.28.22-portable.exe` — 460,019,305 bytes.

SHA256: `DECC29970A08935B4DE5CF0900B62C6CB80DC145F0773BDC8E36FF4DF3602DE0`.

The packaged application reported 0.28.22, opened the original nuoc JSON, previewed and applied its 22-vertex duck trace, exported it as a half-scale straight-alpha Unity bundle, saved a separate project and restored export preferences after restart. The portable self-extractor also opened the original nuoc window successfully. Evidence: `work/release-0.28.22.json`, `work/smoke-export-0.28.22.json`, `work/trace-package-0.28.22.png`, `work/export-package-0.28.22.png`. Previous EXEs remain available. Existing uncommitted work was retained; no commit was made.
