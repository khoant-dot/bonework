# Bonework — Cross-Agent Handoff State

> **Last updated:** 2026-12-14 09:20 (+07) by **Gemini / Antigravity**
> **Repo:** `C:\Users\LENOVO\Documents\Skills\bonework` (branch `claude/bonework-0.28.7-structure`, uncommitted working tree from `0.28.14` through `0.28.31`)

## Current Status

- **GitHub Remote & Release:** [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework) (Private, `origin` -> `main`, latest release [`v0.28.31`](https://github.com/khoant-dot/bonework/releases/tag/v0.28.31) containing BOTH **Windows x64** portable EXE and **macOS `arm64` + `x64`** DMG/ZIP builds)
- **Automated macOS CI:** [`.github/workflows/build-mac.yml`](./.github/workflows/build-mac.yml) runs `typecheck`, `vitest`, and `electron-builder --mac dmg zip` on `macos-latest` (`arm64`) + `macos-15-intel` (`x64`) and attaches artifacts automatically to `v<version>` releases.
- **Latest shipped & verified portable EXE (ONLY EXE kept in `dist/`):** [`dist/Bonework-0.28.31-portable.exe`](./dist/Bonework-0.28.31-portable.exe)
  - Compressed release build (`npm run dist:win:release`): `131,783,130` bytes (125.7 MB) · SHA256: `BEACE110ED578ABB26BF4052194988739E2DF2A82C673A2893DDAF8E4A36CF2A`
  - Release metadata: `work/release-0.28.31.json`
  - Previous portable EXE (`0.28.30`) and legacy `work/` test/log dumps were deleted per user policy; keep only the latest verified EXE in `dist/` and test fixtures in `work/`.
- **Active version in `package.json`:** `0.28.31`
- **Status:** **Complete & verified** — ready for the next Spine 3.8 parity task (bump to `0.28.32` when starting the next feature).

## What Shipped in `0.28.31` (Graph Curve Editing for `twoColor` Timelines)

- **Core (`src/core/graph-tracks.ts`, `src/core/graph-clipboard.ts`, `src/core/dopesheet-tracks.ts`):**
  - Added `TwoColorField = 'r' | 'g' | 'b' | 'a' | 'darkR' | 'darkG' | 'darkB'` to `GraphTarget`.
  - Plotted all 7 `twoColor` channels (`twoColor light r/g/b/a`, `twoColor dark r/g/b`) in `graphTracks` and `graphTracksForSelection` with `[0, 1]` clamping.
  - Implemented `setGraphTrackKeyValue`, `setGraphTrackKeyCurve`, `moveGraphTrackKey`, and `moveGraphKeys` on `animation.slots[slotId].preserved.twoColor`, preserving curves and unknown JSON fields and exporting compact Spine 3.8 `curve`/`c2`/`c3`/`c4` JSON.
  - Synchronized Dopesheet `twoColor` target identity with Graph tracks for seamless selection, copy/cut/paste, group retiming, and mirrored reverse Bézier curves.
- **UI (`src/ui/App.tsx`, `src/ui/Sidebar.tsx`):**
  - Selecting a `twoColor` key in Dopesheet opens its easing curve in the Sidebar `CurvePanel` and loads all 7 light/dark channels in `GraphPanel`.
- **Tests (`tests/core/two-color.test.ts`, `e2e/two-color-tint.spec.ts`):**
  - Added unit test verifying 7 tracks, nonlinear Bézier midpoint evaluation, Spine 3.8 JSON export (`curve/c2/c3/c4`), atomic multi-channel moves, mirrored reverse curves, and copy/paste.
  - Added E2E test verifying channel isolation, `Stepped` vs `Flat` Bézier WebGL2 midpoint color `(159, 0, 96)`, numeric value editing, one-step Undo, and save persistence.
- **Disk cleanup:** Deleted `Bonework-0.28.30-portable.exe`, 25 legacy `work/` E2E directories, old loose logs/PNGs in `work/`, and `%TEMP%\bonework-*` folders (retained fixtures `work/spine3875-user-export` and `work/spine38-multiple-73WU8s`).
- **Docs:** `docs/quality-loop-0.28.31.md`, `docs/feature-parity.md`, `docs/spine-3.8-gap-audit.md`, `README.md`.

## Verification Summary (`0.28.31`)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass (0 errors) |
| `npx vitest run --maxWorkers=4` | **639 passed**, 6 optional skipped (95 files) |
| Packaged E2E (`BONEWORK_TEST_EXECUTABLE=dist/win-unpacked/Bonework.exe`) | **11/11 passed** (`two-color-tint` 2/2, `graph-multiselect` 3/3, `mix-preview` 4/4, `ghosting` 2/2) |
| Packaged export + portable EXE smoke (`nuoc.json`) | Pass (`tracedVertices: 22`, Unity bundle OK, window `"nuoc — Bonework"`) |

## Release History (Quick Reference)

- `0.28.14–0.28.25`: Picking, Setup/Mesh toolbar, UI readability, Export dialog + Unity check, Alpha Trace, Project folders + 13 Vietnamese guides, Ordered skin pins, Dopesheet range stretch/reverse.
- `0.28.26`: Spine 3.8-aligned **Mix preview** (Crossfade & Layer) + cross-agent handoff docs (`AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `HANDOFF.md`).
- `0.28.27`: **Ghosting / Onion skinning** in Animate (before/after tinted WebGL images & dashed bone silhouettes, Keyframes only, Loop wrap, Opacity, Selected only).
- `0.28.28`: Spine 3.8 **Two-Color Tint (Tint black / dark color)** authoring, `twoColor` keying, Dopesheet editing, Mix Preview blending, and premultiplied WebGL2 rendering.
- `0.28.29`: Closed-form Spine 3.8 **2-bone IK solver** (sheared/nonuniform/grandparent parity `< 5e-7`) + **deformed path** Spine 3.8 runtime verification + old EXE cleanup.
- `0.28.30`: **Multi-Track & Additive Mix Preview** (`MixBlend.add` + `T0`–`T5` stacked tracks with per-track Replace/Additive blend, influence, mute, remove; `< 1.98e-6` vs Spine 3.8 `AnimationState`).
- `0.28.31`: **Graph curve editing for `twoColor` timelines** (7 light/dark channels, Bézier/stepped tangent handles, shared Dopesheet ↔ Graph selection, Sidebar `CurvePanel`, mirrored reverse curves) + legacy `work/` cleanup.

## Prioritized Next Backlog (`0.28.32+`)

Pick one concrete, high-value Spine 3.8 workflow gap next:
1. **Audio playback preview for Event audio metadata** — load & play attached WAV/MP3/OGG event audio clips during Animate playback (volume, balance, mute toggle, loop restart, speed-aware triggering, missing-file notice).
2. **Non-constant-speed path constraint parity** — match Spine 3.8 `constantSpeed: false` curves in `src/core/path-constraint.ts` and verify against Spine 3.8 runtime.
3. **Weighted polygon/path & numeric deform editing ergonomics** — lift editing limits where safe without corrupting deform keys.
4. **Hierarchy drag-and-drop & attachment transfer** — move attachments between slots/skins, change a slot's parent bone, and duplicate standalone attachments.
5. **Loop range (start/end playback bounds)** — Spine Dopesheet loop-start/loop-end handles for focused loop inspection without modifying animation length.
