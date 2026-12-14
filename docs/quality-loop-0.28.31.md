# Bonework `0.28.31` — Graph Curve Editing for Spine 3.8 `twoColor` Timelines Report

**Date:** 2026-12-14  
**Release:** `0.28.31` (`dist/Bonework-0.28.31-portable.exe`)

## Summary

Added full **Graph panel curve editing** and **Sidebar easing inspector** support for Spine 3.8 `twoColor` (light RGBA + dark RGB) timelines. Animators can now plot and edit all 7 `twoColor` channels (`twoColor light r/g/b/a` and `twoColor dark r/g/b`), shape incoming/outgoing Bézier tangent handles and stepped/flat/auto/linear presets, drag-edit values and key frames atomically across paired channels, copy/paste/reverse with mirrored Bézier curves, and undo/redo cleanly in one step.

## Implemented Changes

### Core Graph & Timeline (`src/core/graph-tracks.ts`, `src/core/graph-clipboard.ts`, `src/core/dopesheet-tracks.ts`)
- Added `TwoColorField = 'r' | 'g' | 'b' | 'a' | 'darkR' | 'darkG' | 'darkB'` and promoted `{ kind: 'twoColor'; slotId: Id; field: TwoColorField }` directly into `GraphTarget`.
- Updated `graphTracks` & `graphTracksForSelection` to emit all 7 `twoColor` channels with `[0, 1]` bounds (`${slot.name} / twoColor light r|g|b|a` and `${slot.name} / twoColor dark r|g|b`), preserving Spine 3.8 per-key shared outgoing curves.
- Implemented `setGraphTrackKeyValue`, `setGraphTrackKeyCurve`, `moveGraphTrackKey`, and `moveGraphKeys` for `twoColor` keys stored under `animation.slots[slotId].preserved.twoColor`, validating `[0, 1]` ranges, updating 8-hex `light` and 6-hex `dark` strings independently, and preserving curves and unknown JSON metadata.
- Unified Dopesheet `twoColor` targets (`{ kind: 'twoColor', slotId, field: 'r' }`) so Dopesheet ↔ Graph selection, copy/cut/paste, group drag, and range reverse with mirrored Bézier handles stay 100% synchronized.

### UI (`src/ui/App.tsx`, `src/ui/Sidebar.tsx`)
- Extended `allGraphTracks` in `App.tsx` so selecting a `twoColor` key in Dopesheet automatically brings its 7 channels into `GraphPanel`.
- Extended `selectedColorCurveKey` & `Sidebar` `CurvePanel` to inspect and edit outgoing easing curves for selected `twoColor` keys as well as single-color keys.

## Verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass (0 errors across `tsconfig.lib`, `tsconfig.node`, `tsconfig.web`) |
| `npx vitest run --maxWorkers=4` | **639 passed**, 6 optional skipped (95 test files) |
| Packaged E2E (`dist/win-unpacked/Bonework.exe`) | **11/11 passed** (`two-color-tint` 2/2 incl. Graph stepped + flat Bézier `(159, 0, 96)` nonlinear WebGL2 check + numeric value edit + Undo + save, `graph-multiselect` 3/3, `mix-preview` 4/4, `ghosting` 2/2) |
| Packaged export smoke (`E:/nuoc-spine-export-20261019/nuoc.json`) | Pass (`importedNuoc: true`, `tracedVertices: 22`, `exportedUnityBundle: true`, `savedAndReopenedSettings: true`) |
| Portable EXE smoke (`dist/Bonework-0.28.31-portable.exe`) | Pass (`460,213,906` bytes, SHA256 `FA81BEF50BBE20F4855D24B5C0E25E6714D81D34AE0C86B354A3A5B021FBE7A0`, window `"nuoc — Bonework"`) |
