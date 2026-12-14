# Bonework `0.28.30` — Multi-Track & Additive Animation Mix Preview Report

**Date:** 2026-12-13  
**Release:** `0.28.30` (`dist/Bonework-0.28.30-portable.exe`)

## Summary

Upgraded Bonework's nonmodal **Mix preview** and core animation mixing engine to support Spine 3.8 **`MixBlend.add` (Additive)** blending and **multi-track stacking** (Track 0 base + Track 1 + Track 2–5 with per-track animation, `Replace`/`Additive` blend mode, `0–100%` influence, mute toggle, and remove control), while preserving 100% backwards compatibility with existing `Crossfade` and `Layer` workflows and read-only document isolation.

## Implemented Changes

### Core Mixing & Deform (`src/core/mix.ts`, `src/core/deform.ts`)
- Added `TrackBlend = 'replace' | 'add'`, `MixMode = 'crossfade' | 'layer' | 'additive'`, `MixTrackLayer`, and `layeredPoseAt(doc, base, layers, skin)`.
- Extended `AnimationMixRequest` with optional `extraLayers?: readonly MixTrackLayer[]`; `mixedPoseAt` delegates `layer` and `additive` modes (including any extra tracks) to `layeredPoseAt` without short-circuiting active Track 2+ layers when Track 1 influence is `0%`.
- Implemented exact Spine 3.8 `MixBlend.add` evaluation:
  - **Rotate:** adds raw final-key angle on/after the last key or `wrapDeg(angle) * alpha` between keys (`RotateTimeline.apply`).
  - **Translate & Shear:** accumulates setup-relative deltas `+= delta * alpha`.
  - **Scale:** matches Spine 3.8 `ScaleTimeline.apply` sign-preserving additive formula (`alpha === 1`: `current + target - setup`; `0 < alpha < 1`: `|current| * signum(target) + (target - |setup| * signum(target)) * alpha`).
  - **Deform (`src/core/deform.ts`):** added `{ mode: 'stack', base, layers }` to `DeformContext`; `poseDeformAt` accumulates additive deform offsets (`out[i] += overlay[i] * alpha`) and lerps replace layers in track order.
  - **Slots & Constraints:** applies slot color / two-color / attachment, draw order, and stacked IK / Transform / Path constraint timelines in Spine 3.8 track order and exported constraint order.

### UI (`src/ui/MixPreview.tsx`, `src/ui/mix-preview.css`)
- Added **Additive** option to `Preview mode` (`Crossfade`, `Layer`, `Additive`).
- Added **`+ Track`** button (`aria-label="Add track"`) in `Layer` and `Additive` modes to stack up to 4 additional tracks (`T2`–`T5`), each with:
  - Animation selector (`Track N animation`),
  - Blend mode selector (`Replace` / `Additive`),
  - `0–100%` influence slider (`Track N influence`),
  - Mute toggle (`Mute track N`, `aria-pressed`),
  - Remove button (`Remove track N`).
- Extended `computePreviewBounds` and preview duration calculation to encompass all unmuted extra tracks, with a scrollable track list (`max-height: 126px`) so the dialog remains compact inside `1024×600`.

## Verification

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass (0 errors across `tsconfig.lib`, `tsconfig.node`, `tsconfig.web`) |
| `npx vitest run --maxWorkers=4` | **638 passed**, 6 optional skipped (95 test files) |
| `npm run compare:spine38:mix` | **10/10 scenarios (63 poses) passed** vs Spine 3.8 `AnimationState` (`Crossfade`, `Replace`, `Additive` / `MixBlend.add`, and 3-track stacks on synthetic rig + studio duck `nuoc.json`; max bone diff **`1.98e-6`**, max color diff **`1.39e-8`**) |
| Unpacked & Packaged E2E (`dist/win-unpacked/Bonework.exe`) | **9/9 passed** (`mix-preview` 4/4 incl. studio duck + additive/multi-track, `ghosting` 2/2, `two-color-tint` 1/1, `ui-readability` 2/2) |
| Packaged export smoke (`E:/nuoc-spine-export-20261019/nuoc.json`) | Pass (`importedNuoc: true`, `tracedVertices: 22`, `exportedUnityBundle: true`, `savedAndReopenedSettings: true`) |
| Portable EXE smoke (`dist/Bonework-0.28.30-portable.exe`) | Pass (`460,210,087` bytes, SHA256 `42718F2C68FDE925265C2DA80545A1135FBE0A51FBB31BC6E4E377DCD2CAE4EE`, window `"nuoc — Bonework"`) |
