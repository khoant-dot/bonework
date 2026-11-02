# Bonework 0.28.7 — hierarchy and selected-key tangents

Date: 2026-11-01. Scope: Bonework only. This is an implementation increment, not a claim of complete Spine or Maya parity.

## Evidence and reference behavior

- The [Spine Tree guide](https://en.esotericsoftware.com/spine-tree#Drag-and-drop) describes changing parents by dragging nodes or using Set Parent, and expanding/collapsing branches. This current guide establishes the workflow; the earlier [3.8 audit](spine-3.8-gap-audit.md) records the historical feature boundary.
- [Maya 2022 Edit tangents](https://help.autodesk.com/cloudhelp/2022/ENU/Maya-Animation/files/GUID-B8DF6369-404C-4B10-95EA-81CCFE6DF988.htm) distinguishes the curve segments before and after a selected key, with separate incoming/outgoing controls. Bonework now places its direct handles around that selected key.
- The retained REA/Ghidra result `work/rea-maya-tangent-lock-ghidra-20261031.json` was reread: provider Ghidra 12.1.4, evidence `ev_43fe27dc61c563a5f146bd1a60368c120bc1daf918195f345afb8fc8580b71bf`, subject OpenMayaAnim.dll SHA256 `196abe309e7cc7187d94416dfb48bd55aafbedc38c9820020eafddbf3002389e`. It establishes a tangent API wrapper and change tracking, not the solver implementation. See the [native analysis report](rea-ghidra-0285.md). No new native decompilation was run for this increment.
- The Spine archive inventory and launcher analysis remain artifact-location evidence; they do not recover the editor mechanics. Implementations here are independent, using Bonework's own data model and tests.

## Implemented workflows

### Bone hierarchy

- Every bone row has a small SVG bone icon, selection tint and indentation. Search retains matching bones and their ancestors. Branches can collapse/expand, with expand-all/collapse-all controls. Selecting a bone reveals its ancestors.
- In Setup, change **Parent** in Transform or drag a bone onto its new parent in Tree. The complete unconstrained setup world matrix is preserved for the subtree across all five transform inheritance modes, including reflected scales and shear.
- Root moves, cycles, zero-scale parents and moves that disconnect a two-bone IK chain are rejected atomically.
- Bone order remains parent-first. Mesh weights use stable bone IDs; preserved weighted path/clipping/bounding-box indices are remapped when ordering changes. Unknown malformed vertex formats reject the operation instead of silently changing influences.
- Animation keys retain their local values. Their animated world motion can change under the new parent. Constraint offsets are not rebaked; preservation applies to the base setup transforms before constraints. Each reparent is one Undo action and persists on save/reopen.

### Graph interaction and layout

- A middle key shows its own incoming and outgoing handles. First/last keys show only their available side. Incoming edits change the preceding segment; outgoing edits change the following segment.
- Handle dragging updates the graph and the evaluated pose before pointer release. Release commits one Undo action; Escape, pointer cancellation and lost capture cancel the preview. Merely clicking a handle does not write a key.
- The Incoming/Outgoing selector directs curve types and presets to the desired segment. Clipboard actions are compact labeled icon buttons; easing presets share a dropdown. Controls wrap to keep them reachable at smaller widths.
- Spine 3.8 still stores normalized segment easing. Paired X/Y channels share that curve. Equal endpoint values remain flat: arbitrary Maya value excursions, independent per-axis curves and linked tangent angle/weight editing are not implemented. The handle tooltip explains the equal-value case.

## Validation

- TypeScript checks and 501 unit/integration tests passed; 6 optional tests skipped.
- 100 reparent cases / 3,000 matrix values compared before and after export using an independent public Spine 3.8 runtime. Maximum world-matrix difference: `0.00004681333003020427`, within `0.0001`; JSON values are rounded to six decimals. Report: `work/compare-reparent-0287.json`.
- Electron interaction tests cover icon rows, search/collapse, parent editing, drag/drop, Undo/Redo, save/reopen, both tangent sides, live pose, cancellation, clipboard, key retiming and scrubbing. The full suite finished with 70 passes, 4 optional fixture-dependent skips and 2 ambiguous test-locator failures caused by the new disclosure buttons. Bone-selection locators were made exact; all 5 affected-file tests then passed, resolving both failures (72 unique tests passing overall).
- The packaged application reports 0.28.7 and passed icon, reparent Undo/Redo, incoming/outgoing handles, live tangent pose and save checks. The portable EXE separately opened the fixture window. Final release checks: `work/release-0.28.7.json`.
- Artifact: `dist/Bonework-0.28.7-portable.exe`, 459,748,366 bytes. SHA256: `D4C2B043695E8164BB0C20BEAD22C3450F955B975F4A8C732BD7C7780A819423`.

## Highest-value remaining Spine work

1. Reference-safe subtree duplicate/delete; slot and attachment rename/move/delete.
2. Shared Graph/Dopesheet selection and clipboard, editable event/discrete keys, range scaling/reversal.
3. Skin rename/duplicate/delete and previewing combinations of skins.
4. Mesh tracing, interior topology editing and a mesh weight-paint workflow.
5. Audio playback, bounded loop playback, ghosting and animation mixing preview.

Full parity also needs complex-rig validation and explicit acceptance criteria for export and project-management workflows. Existing graph clipboard/retiming and bone multiselection are implemented; the older audit's original absence descriptions should be read together with this update.
