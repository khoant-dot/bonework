# Bonework case study: evidence-driven editor work

## Scope and sources

Bonework is an independently written 2D skeletal animation editor. This case study uses REA to inspect Bonework's own packaged application and inventory the supplied Spine installation, the public Spine user guide for interaction semantics, and exported skeleton data plus controlled tests for compatibility. It does not decompile or instrument the Spine Editor executable.

- [Spine Tools guide](https://esotericsoftware.com/spine-tools): a new bone is created in setup mode by clicking or dragging, after choosing its parent. Its origin need not be at the parent's tip.
- [Spine Bones guide](https://esotericsoftware.com/spine-bones): bones form a hierarchy and transform descendants.
- [Spine Runtimes and export formats](https://esotericsoftware.com/spine-runtimes): skeleton JSON and atlas are documented exchange formats.
- [Spine Keys guide](https://esotericsoftware.com/spine-keys): bone transform keys are relative to the setup pose; the timeline shows frames while export stores key times in seconds.
- [Spine Dopesheet guide](https://esotericsoftware.com/spine-dopesheet): keys are grouped by bone and property; dragging changes timing without changing values.
- [Spine Graph guide](https://us.esotericsoftware.com/spine-graph): outgoing key curves may be linear, stepped or Bézier.
- [Spine Meshes guide](https://us.esotericsoftware.com/spine-meshes): a region can be converted to an editable mesh in setup mode.
- [Spine Regions guide](https://us.esotericsoftware.com/spine-regions): region transforms belong to setup data; animate their bone instead.
- [Spine Editor license](https://esotericsoftware.com/spine-editor-license): reference for the installed editor; implementation evidence here comes from documented formats and CLI output, with REA used for artifact inventory.
- [Spine Slots guide](https://esotericsoftware.com/spine-slots): slots define draw order and tint/opacity, which can be keyed.
- [Spine 3.8 runtime source](https://github.com/EsotericSoftware/spine-runtimes/tree/3.8/spine-ts/core/src): public reference for the runtime's JSON and timeline behavior; no runtime source is copied into Bonework.
- [Spine JSON format](https://esotericsoftware.com/spine-json-format): event, linked mesh, transform and path constraint fields in the exchange format.
- [Spine Weights guide](https://esotericsoftware.com/spine-weights): vertex influence and weight editing concepts.

## REA findings

For 0.27 (2026-10-29), the saved REA public-runtime graph from evidence `ev_083993d8ebea4bab044acb747b756276f58bc58abab41146662ca281d30efe71` was reused instead of repeating the source analysis. A bounded local query found 48 `skinRequired`/`updateCache`-related nodes; the graph remains partial with 3,132 unknowns. A direct MCP trace could not reuse that ID because the newly connected session no longer retained it (`evidence_integrity_mismatch`, missing retained record). This was not treated as successful tracing. REA process capture also returned `capability_unavailable` / `unsupported_provider`: native Windows PTY capture lacks verified descendant cleanup. Neither failure establishes Spine behavior.

Skin semantics were checked against the [official 3.8 Skeleton implementation](https://github.com/EsotericSoftware/spine-runtimes/blob/3.8/spine-ts/core/src/Skeleton.ts) and [Skin bones guide](https://esotericsoftware.com/spine-skins#Skin-bones), then independently implemented in `skin-activation.ts` and `skin-membership.ts`. `compare-spine38-skins.mjs` compares 48 skin/time/constraint samples to the separate public runtime build. Activation flags matched; maximum active-world-transform difference was `5.8012759041048412e-7`. The cases cover ancestor activation, default/visible/hidden skins, repeated skin switches, and IK/transform/path target and membership gating. Dormant setup matrices are retained for Bonework's numeric editors and excluded from the comparison. This does not prove correctness for every rig or editor workflow.

The actual installed Spine 3.8.75 CLI help and the [documented import/export commands](https://en.esotericsoftware.com/spine-command-line-interface) were used to create a new controlled project from two independent JSON inputs. Both skeletons exported successfully with separate image directories and animation names. `fixture:spine38:multiple` reproduces this inside a fresh `work/` directory. Native import now lists every exported skeleton and opens the selected one; it does not provide a shared multi-skeleton scene. Targeted Electron tests passed for choosing either skeleton, cancellation, independent save/reopen, animation rename/duplicate/delete with saved keys and undo, and skin membership with rendered visibility and save/reopen. Source `TESTVIT.spine` SHA-256 remained unchanged. See [the workflow audit](spine-3.8-gap-audit.md) for the remaining backlog.

For 0.26 polygon weighting, the retained REA analysis of public Spine 3.8 `spine-core.js` (Evidence `ev_083993d8ebea4bab044acb747b756276f58bc58abab41146662ca281d30efe71`) includes static `VertexAttachment`, `ClippingAttachment`, `BoundingBoxAttachment` and `computeWorldVertices` nodes. It analyzed one selected source, reported a partial semantic graph and 3,132 unknowns. This establishes relevant code locations, not editor behavior or complete data flow. REA's `inspect-artifact` rejected the supplied `TESTVIT.spine` with `target_unavailable` / `unsupported binary format`; no format claim was inferred from that failure. The [documented Spine JSON format](https://us.esotericsoftware.com/spine-json-format) states that clipping and bounding-box vertices may carry bone indices, local positions and weights. Bonework's polygon editor implements this independently and compares twelve exported setup cases to a separately obtained public 3.8 runtime build. Maximum world-coordinate difference was 0.0000031 units across those cases. Animated, deformed and complex rigs remain unverified by that comparison.

For 0.25, the user supplied a Spine 3.8.75 installation and `TESTVIT.spine`. REA `inspect-artifact` identified the launcher as PE (evidence `ev_a9079f974ae3d8c79eb57f09631360feefe732b251cb9beb768e3825c02b6c03`) and the version update as ZIP (evidence `ev_b9b0136be5ba41d8b062c151ddbf0752488a0f790e47b74230fc0bcf0ba7e8ba`, SHA-256 `00fdb4b8f52438a813c29f0e9664d16d91bc6d9c0488137e9f20df4c7a46b71f`, 4,322 artifact nodes). This is static packaging inventory, not recovered editor algorithms or verified UI behavior. REA reported archive name collisions under case folding; nothing was extracted into the installation.

The installed CLI successfully exported the real project to a workspace copy: skeleton `nuoc`, 4 bones, 6 skins, and `animation` (empty), `blobbing`, and `idle`. The adjacent original `nuoc.json` was only the initial Photoshop input and did not represent the edited project. The new native import workflow follows the [documented CLI export interface](https://en.esotericsoftware.com/spine-command-line-interface), uses isolated temporary output, and resolves image paths against the source project. The source `.spine` SHA-256 remained `a252f90ecd634c0c7da3f7986b157687f257369dcb3afb1e1878e131a597b059` after the integration export. Multi-skeleton selection was added in 0.27; Spine 4.x data remains unsupported.

Real-fixture checks loaded all eight images without warnings and retained all six skins and three animation entries through Bonework JSON roundtrip. Sampled before/after Bonework pose differences were zero for positions, matrices and draw order; this is preservation testing, not comparison against Spine's rendered frames. The installed-CLI Electron test exercised all six skins and all animation entries at frames 0, 15 and 30. A separate read-only JSON export/roundtrip audit of the supplied installation's examples passed 47 checks across 21 JSON files and 73 animations. Those checks include expected rejection of export when assets are missing: `spinosaurus-ess.json` lacks five images. Advanced examples also report preserved-but-not-editable fields and constraint interaction cautions. None of these checks establishes complete editor parity.

For the 0.24 path topology work, REA 6.7.0 analyzed only the public Spine 3.8 `spine-core.js` build as inert JavaScript. Evidence `ev_083993d8ebea4bab044acb747b756276f58bc58abab41146662ca281d30efe71` records the selected source and static `PathAttachment` and `PathConstraint` nodes. The semantic graph is partial and does not establish editor UI behavior. The knot/handle workflow and JSON field meanings were checked against the official Paths guide and JSON format documentation. Bonework implements cubic splitting and knot deletion independently, and a separate runtime comparison covers four split-path samples. No Spine Editor binary was inspected in this pass; no installation was found among active processes, usual program folders, Start Menu entries, or Windows uninstall records checked.

REA inspected the existing Bonework `out/` artifact. It found one Electron window and a context bridge, but its whole-renderer static pass exhausted the analysis worker heap. That result is **partial evidence**, not a Bonework runtime failure. A second REA pass selected `main/index.js` and `preload/index.cjs` and completed those sources; it observed the bridge growing from five to six exposed API members after the save dialog was added. Static analysis cannot prove that the UI action works, so an Electron end-to-end test covers it.

REA also inspected the previous packaged `Bonework.exe` fuses. The build had `RunAsNode` enabled and embedded ASAR integrity validation disabled. Packaging hardening is a later task, separate from animation correctness.

For the 0.4 editor work, REA 6.7.0 statically analyzed the publicly released `spine-ts/build/spine-core.js` at the official 3.8 branch commit `8b4844bd4b193ba9e54487ed397a777993cbad56` (file SHA-256 `F43683438680D707DB54CEDF54248D3DBA27C066018A76597E6A4F10AB2D3DBF`; REA Evidence `ev_35a22e22c59b2804fbb56946ba74bdc5b10fc177c6cff466934a0ac5d88edf08`). REA selected that one JavaScript file, inventoried no additional files, and parsed it as inert text. The public source and exported fixtures were then checked for color timeline interpolation, draw order offsets/reset keys, and skin attachment keys. The implementation is independent TypeScript in Bonework.

In an earlier pass, REA's native UI observation command returned `capability_unavailable` for the Windows Spine editor, and its source-tree import returned `unsupported_host` because this Windows host lacks safe no-follow file opens. Neither result establishes an editor behavior. That pass did not decompile or inspect the Spine executable; the later 0.25 artifact inventory is recorded above.

For the 0.5 IK/deform work, REA again parsed only the public `spine-core.js` as inert JavaScript (analysis Evidence `ev_43a5ba73534e17c8fe8ebbabfb0ac3017a5cc2dbe6bad03ce00bb3d9cffa71eb`, one selected source of 18 inventoried files). Semantic graph coverage was partial due to the 20,000-node per-file ceiling. Property traces for `bendPositive` and `deform` found no matches in the retained partial graph, so they were **not** used to infer behavior. The implementation instead follows the public 3.8 runtime source and JSON format and is checked with pose and export/import tests.

For closed paths, REA analyzed the same public `spine-core.js` with a higher node budget (Evidence `ev_d662e990b781a9b83ab8fabf9b8093abc2401f364db14c70c58e60bef049948b`). The graph remained partial and traces for `closed` and `computeWorldPositions` found no matches, which does not establish absence of those features. The implementation and reference check use the public source and controlled fixtures instead.

## Implemented slice

- Select a parent bone and drag on the viewport to create a child bone in setup mode.
- Convert world drag coordinates into the parent's local space, including rotation, scale and shear; reject a singular parent transform.
- Edit bone name and numeric setup properties; undo and redo changes.
- Import PNGs as visible regions on slots attached to the selected bone.
- Save as a `.bonework` project, retaining images and existing project settings.
- Create animations and set, replace or delete rotate, translate, scale and shear keys on the selected bone. A frame number input can seek beyond the last key.
- Show a dopesheet with a bone-key overview, bone/property rows and frame ruler. Dragging a key retimes it without replacing an existing key at the destination.
- Export Spine JSON, atlas text and atlas PNG pages from the editor.
- Add multiple regions to a slot, edit setup attachment transforms, and key slot image swaps or hiding.
- Select bone keys and edit their outgoing curve as linear, stepped or Bézier with draggable control points.
- Convert a region to an unweighted quad mesh, drag vertices in the viewport, edit coordinates, and insert or delete simple outline vertices.
- Drag a bone origin in the viewport to edit setup translation or create an animation translation key.
- Reorder slots in setup or key animated draw order, including an explicit reset to setup order.
- Edit slot tint/opacity and key RGBA color with linear, stepped or Bézier interpolation.
- Create a skin and replace an image for the same attachment key in that skin.
- Preview common one/two-bone IK chains and author IK targets, mix, bend and timeline keys. Advanced IK settings remain preserved without preview.
- Preview imported mesh deform keys, including weighted influence offsets, and author per-vertex deform keys for unweighted meshes.
- Bind mesh vertices to bones and edit per-vertex weights in setup mode; create linked meshes that reuse source geometry and optionally inherit deformation.
- Create and edit event definitions and timeline keys, including optional audio metadata. Export does not play audio in Bonework.
- Preview and edit transform constraints, open path constraints and their timeline keys; author a simple open path target.
- Edit IK compress/stretch/uniform/softness settings with partial preview support. Two-bone stretch and softness are approximate.
- Plot bone property values in a graph and adjust selected key values; show event, constraint and deform times as seek markers in the Dopesheet.
- Extend the value graph to slot RGBA, IK mix and softness, transform mixes and path values. Editing an existing key retains its outgoing curve and unrelated fields.
- Key IK compress, stretch and softness, and preview two bone chains with nonuniform/reflected scales or a child Y offset using an independent iterative endpoint solver.
- Plot deform X/Y offsets for a selected mesh vertex, including individual weighted influences. Edits preserve unrelated offsets and the outgoing key curve.
- Create simple closed path targets and preview open/closed paths, including weighted vertices and wrapping of positive or negative positions.
- Edit unweighted path knots and handles on the canvas or numerically, undo edits, fit the view to path points, and recalculate setup path lengths on export.
- Edit imported weighted path points on the canvas or numerically by moving their existing bone-space influences while keeping their weights and other vertices intact.
- Bind paths to bones, add or remove point influences, normalize per-point weights and paint them with an undoable brush. Changes in influence counts are blocked when deform keys are present; bones in the path constraint's controlled branch cannot become path influences.

## IK reference comparison

The optional `scripts/compare-spine38-ik.mjs` runner loads a separately obtained public Spine 3.8 runtime build in a VM and compares world-space tip, elbow and child-axis angle against Bonework. It does not bundle runtime code. Nine controlled setup poses cover bend direction, half mix, child Y offset, nonuniform and reflected scale, stretch and softness. In the current local run, all cases stayed under 0.005 world units for tip and elbow and 0.05 degrees for the child axis. This is a small pose sample, not proof of full runtime parity.

The optional `scripts/compare-spine38-path.mjs` compares 31 positions on closed cubic paths, with weighted and unweighted vertices, authored and edited control points including two bone influences, fixed and percent position modes, and values outside the zero-to-one interval. On the current fixtures, position error stayed below 0.065 world units and angle error below 0.16 degrees. These results cover constant-speed setup paths and do not establish behavior for every path.

## Verification and next gaps

The 0.27 validation run (2026-10-29) passed all TypeScript checks, **475 unit/integration tests** (4 optional external-reference tests skipped), and **53 Electron end-to-end tests**. The UI run included the supplied native `.spine`, its exported JSON fixtures and the controlled native two-skeleton fixture. Skin runtime comparisons passed all 48 cases. These results cover the tested workflows only.

The Windows portable package `Bonework-0.27.0-portable.exe` was built and launched with the supplied native project. It opened the `nuoc — Bonework` window and left the source project hash unchanged. Package SHA-256: `39005C9A1A5358C92EC95CC5B478CD1F9B5CA8977387A2BB5D5B2D6A3F9A2C90` (376,769,173 bytes). The release smoke report is retained locally in `work/release-0.27.0.json`.

Typecheck, unit tests, and Electron UI tests cover creation, coordinate conversion, undo/redo, PNG import, save, key interpolation after reopen, slot swaps, curve persistence, mesh editing, and export of the JSON/atlas/page set. Studio-file tests are optional without fixture paths; the 0.27 run supplies the user's exported JSON and native project, plus the controlled multi-skeleton project.

Remaining compatibility work includes weighted mesh/polygon topology, multi-selection and key clipboard, grouped timing, hierarchy and skin lifecycle operations, audio, broader constraint edge cases, and frame comparison against the editor on actual studio animations. Polygon weight editing and path topology/deformation have bounded implementations described in the [feature coverage](feature-parity.md); preservation tests do not establish full compatibility.

The inheritance comparison in `scripts/compare-spine38-inheritance.mjs` checks 150 controlled setup combinations, including negative, nonuniform, near-zero and zero parent scales, against the public Spine 3.8 runtime. It does not establish correctness of inheritance combined with constraints or current Spine versions.
