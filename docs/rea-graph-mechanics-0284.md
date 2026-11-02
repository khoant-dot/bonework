# Bonework 0.28.4 - Graph mechanic study and implementation

Scope: user-requested standalone collapse button, draggable current-frame ruler/playhead, and box-selected group key moves. This is a bounded graph/timeline improvement, not full Maya/Spine parity.

## REA evidence

Used the installed REA CLI 6.7.0. MCP tools are absent in this client session. Read-only doctor records configuration drift and missing native engines; no machine configuration was changed.

- Spine 3.8.75 archive at the supplied installation path currently hashes to `00fdb4b8f52438a813c29f0e9664d16d91bc6d9c0488137e9f20df4c7a46b71f`, matching retained Evidence `ev_b9b0136be5ba41d8b062c151ddbf0752488a0f790e47b74230fc0bcf0ba7e8ba`. Reused it through REA `inspect-analysis-view`, saved `work/rea-spine-0284-view.json`, Evidence `ev_1c30e2a407a9947c6c052e86bf5c5bb8bb84c64c05aa13e32952ad711fc2b176`. Inventory: 4,322 artifact nodes. This proves package identity/inventory, not UI algorithms.
- Reused retained public Spine 3.8 runtime analysis `ev_083993d8ebea4bab044acb747b756276f58bc58abab41146662ca281d30efe71` through REA summary projection (`work/rea-spine-0284-runtime-view.json`). The partial semantic graph has 3,132 unknowns. It locates CurveTimeline, RotateTimeline and TranslateTimeline in the separately obtained `spine-core.js`; it does not recover the closed-source editor. Runtime file SHA256: `f43683438680d707db54cedf54248d3dba27c066018a76597e6a4f10ab2d3dbf`.
- Maya target inspection and shipped-script observations are documented separately in [rea-maya-graph-0284.md](rea-maya-graph-0284.md). Native function search failed because the analysis provider is unavailable. Successful PE resource Evidence establishes DLL identity only.

## Mechanic references and decisions

[Autodesk Maya 2022 Graph Editor](https://help.autodesk.com/cloudhelp/2022/ENU/Maya-Animation/files/GUID-6D38EAEA-6032-471E-BD0E-54A74D4443C0.htm) documents interactive keys, drag selection, a scrubbable time ruler, visible channels, and changes to time/value. Installed `graphEditorPanel.mel` distinguishes current time, key selection, and graph channel selection. Those are separate states in Bonework.

[Spine Graph](https://en.esotericsoftware.com/spine-graph) and [Dopesheet](https://en.esotericsoftware.com/spine-dopesheet) describe key/value versus key/time views, selections, axis constraints, timeline position and frame navigation. These current pages include features newer than the installed 3.8.75, so they are interaction references, not a claim that every feature belongs to that version.

Independent Bonework interaction contract:

1. Click/drag the horizontal frame ruler, numbered blue marker, or blue vertical playhead: update frame, pose, and numeric transforms on every pointer move. Capture continues outside the ruler. Release stops seeking. Scrubbing creates no key and no document Undo entry.
2. Left-drag empty graph: box-select visible keys. Shift adds to selection. Ctrl/Shift-click a key toggles it. Ctrl+A selects all visible graph keys; Space remains the user's select-all-bones shortcut.
3. Drag a selected key: move the selected group. The Move control chooses time+value, time only or value only. Time snaps to frames. Negative times clamp the group together. Live preview uses the same animation pipeline as committed edits.
4. Release commits once; Escape cancels. Shared Spine keys (for example translate X/Y) move once. A final collision with an untouched key rejects the complete edit rather than overwriting it. Relative group timing is preserved.
5. Alt+Shift-drag retains box zoom; middle/right mouse pans. Graph body no longer seeks accidentally while selecting. Keys and tangent handles take precedence over background selection.
6. Collapse is an absolutely positioned 22x22 button above Selecting. It takes no full-width layout row. The existing narrow resize hit area remains separate.

## Curve behavior comparison

`node --import tsx scripts/compare-spine38-curves.mjs work/rea-spine-0284-curve-comparison.json` compares Bonework's interpolation to the separate public Spine 3.8 runtime. Eight curve cases cover linear, stepped, smooth/ease, overshoot, and coincident X handles, at 121 progress samples each. All 968 samples pass a 1e-6 tolerance; maximum progress difference is `7.076608588008071e-8`.

This is a controlled runtime comparison performed by the standalone script, not REA native execution evidence. No reference runtime is bundled in Bonework. Graph paths now use the same ten-segment approximation as the animation engine, so the display agrees with sampled pose behavior.

## Limits

Independent absolute incoming/outgoing Maya tangents, tangent angle/weight linkage, graph clipboard, deletion/range scaling of a selection, and complete skeleton editor parity remain unimplemented. The existing Spine 3.8 normalized easing model shares paired-channel interpolation; equal endpoint values remain constant. Selection is local to Graph and is not yet a shared multi-key selection model with Dopesheet. Native Maya/Spine editor implementation and live native UI traces remain unresolved.

## Validation and release

2026-10-31: TypeScript passes; 485 unit/integration tests passed, 6 optional tests skipped. Fourteen focused Electron UI tests passed, including box group movement, axes/cancel/collision behavior, before-release scrub pose, zoom/pan mapping, no reserved collapse row, original gizmo interactions, IK/deform graphs and Auto Key. This iteration did not rerun the whole Electron suite.

Packaged Windows app smoke verified frame15/rotation15 before releasing the scrub, two box-selected keys moving together, Undo restoring timing, and Selecting beginning at the dock border (no collapse row). Screenshot: `work/ui-0284-packaged.png`.

Portable artifact: `dist/Bonework-0.28.4-portable.exe`.
SHA256: `260438F0BD36C3485B66433A510B146310AB3F5D1BCE06F0046247E2B17A5300`.
