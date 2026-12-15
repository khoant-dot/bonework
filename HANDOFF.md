# Bonework — Cross-Agent Handoff State

> **Last updated:** 2026-12-15 16:25 (+07) by **Gemini / Antigravity**
> **Repo:** `C:\Users\LENOVO\Documents\Skills\bonework` (`origin/main` = [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework), Public)

## Current Status

- **GitHub Remote & Release:** [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework) (Public, collaborator `sthuww` invited/accepted, `origin` -> `main`, latest release [`v0.28.33`](https://github.com/khoant-dot/bonework/releases/tag/v0.28.33) with **Windows x64** portable EXE + **macOS `arm64` (M1–M5) & `x64`** ad-hoc signed DMG/ZIP builds)
- **Automated macOS CI:** [`.github/workflows/build-mac.yml`](./.github/workflows/build-mac.yml) + [`scripts/after-pack-mac.cjs`](./scripts/after-pack-mac.cjs) (ad-hoc signs `Bonework.app` + `ffmpeg` and verifies with `codesign --verify --deep --strict`).
- **Latest shipped & verified portable EXE (ONLY EXE kept in `dist/`):** [`dist/Bonework-0.28.33-portable.exe`](./dist/Bonework-0.28.33-portable.exe)
  - Compressed release build (`npm run dist:win:release`): `131,808,774` bytes (125.7 MB) · SHA256: `DE146C1C0943B56A25A483D1099E5B47190EEF5EFE5AB836D11986061377404E`
  - Previous portable EXE (`0.28.32`) removed per user policy; keep only the latest verified EXE in `dist/` and test fixtures in `work/`.
- **Active version in `package.json`:** `0.28.33`
- **Status:** **Complete & verified** — ready for `0.28.34`.

## What Shipped in `0.28.33` (60 FPS Playback Perf, Spine-Style Workspace/Hotkeys/Filters, Setup Image/Slot Editing & Spine 4.x Welcome Screen)

- **High-Bone-Count Playback Performance (`src/core/graph-tracks.ts`, `src/ui/Dopesheet.tsx`, `src/ui/GraphPanel.tsx`, `src/ui/TransformFields.tsx`, `src/ui/Viewport.tsx`, `src/core/vertices.ts`, `src/core/deform.ts`, `src/render/overlay.ts`, `src/render/draw-list.ts`):**
  - Rewrote `graphTracksForSelection` to `O(N)`, virtualized Dopesheet rows (`> 60`) with single GPU-composited playhead, hybrid Canvas 2D layer + decoupled playhead SVG overlay in Graph, stable `<AxisInput>` in Transform, deduplicated `poseAt()` and zero-alloc mesh/overlay inner loops (~47 FPS vs 4.4 FPS on all-bones selection).
- **Spine-Style Setup Image & Slot Editing (`src/core/edit-attachments.ts`, `src/core/slot-management.ts`, `src/ui/Viewport.tsx`, `src/ui/BoneTree.tsx`, `src/ui/SlotPanel.tsx`):**
  - Setup mode allows translating/rotating/scaling region images directly in the viewport, reparenting slots to bones (drag-and-drop or dropdown), and moving attachments between slots while preserving world placement. Animate mode stays strictly bone-only.
- **Spine-Style Drag-from-Anywhere & Transform Hotkeys (`src/ui/Viewport.tsx`, `src/ui/App.tsx`):**
  - Move (`V`), Rotate (`C`), Scale (`X`), and Shear (`Z`) can be dragged from anywhere on the canvas (no dead-zone near pivot/axes), while short clicks still select/deselect. `Space` stays Select all bones; `Ctrl+Z/X/C/V` remain Undo/Cut/Copy/Paste.
- **Workspace Ergonomics & Spine Filters (`src/ui/Sidebar.tsx`, `src/ui/BoneTree.tsx`, `src/ui/app.css`, `src/ui/editor-workspace.css`, `src/ui/project-tree.css`):**
  - Inline Duplicate/Delete + double-click rename on Animations rows, compact Spine Transform panel, 5 resizable panel splitters (double-click to reset), 3 combinable Tree filters (`Bone` / `Slot` / `Attachment`), centered Graph frame pill, and removed obstructing bottom `.project-warnings` box.
- **Spine 4.x-Style Welcome / Intro Screen (`src/ui/WelcomeScreen.tsx`, `src/ui/welcome-screen.css`, `src/ui/App.tsx`):**
  - Recent Projects persistence (`localStorage`), Starter Templates (`Blank Skeleton`, `Biped Character Rig`, `Prop / Sway Chain`), drag-and-drop dropzone, and Spine shortcut reference.

## Verification Summary (`0.28.33`)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass (0 errors) |
| `npm run test` (`vitest run`) | **641 passed**, 6 optional skipped (95 files) |
| Key E2E specs (`smoke`, `slot-tree`, `structure-management`, `rotate-bone`, `scale-bone`, `shear-bone`, `setup-move-image-slot`, `animation-management`, `graph-scrub`, `ui-redesign`) | Pass |
| `npm run dist:win:release` | Built `dist/Bonework-0.28.33-portable.exe` (125.7 MB) |

## Release History (Quick Reference)

- `0.28.14–0.28.25`: Picking, Setup/Mesh toolbar, UI readability, Export dialog + Unity check, Alpha Trace, Project folders + 13 Vietnamese guides, Ordered skin pins, Dopesheet range stretch/reverse.
- `0.28.26`: Spine 3.8-aligned **Mix preview** (Crossfade & Layer) + cross-agent handoff docs (`AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `HANDOFF.md`).
- `0.28.27`: **Ghosting / Onion skinning** in Animate.
- `0.28.28`: Spine 3.8 **Two-Color Tint (Tint black / dark color)** authoring, keying, Dopesheet, Mix Preview, and premultiplied WebGL2 rendering.
- `0.28.29`: Closed-form Spine 3.8 **2-bone IK solver** (`< 5e-7`) + **deformed path** Spine 3.8 runtime verification.
- `0.28.30`: **Multi-Track & Additive Mix Preview** (`MixBlend.add` + `T0`–`T5` stacked tracks, `< 1.98e-6` vs Spine 3.8 `AnimationState`).
- `0.28.31`: **Graph curve editing for `twoColor` timelines** (7 light/dark channels, Bézier/stepped handles, Sidebar `CurvePanel`) + GitHub Public repo + automated macOS CI.
- `0.28.32`: **Inline & `F2` rename** for bones, slots & image attachments in Setup + Animate + macOS `Spine.app` picker & ad-hoc codesigning.
- `0.28.33`: **60 FPS playback perf**, **Setup image/slot move & reparenting**, **drag-from-anywhere** (`V/C/X/Z`), **resizable Spine workspace + 3-button tree filters**, and **Spine 4.x-style Welcome screen**.

## Prioritized Next Backlog (`0.28.34+`)

1. **Direct `.skel` (Spine 3.8 binary runtime) import** — open `.skel` + `.atlas` + `.png` bundles directly without needing Spine Pro CLI.
2. **Audio playback preview for Event audio metadata** — load & play attached WAV/MP3/OGG event audio clips during Animate playback (volume, balance, mute toggle, loop restart, speed-aware triggering).
3. **Non-constant-speed path constraint parity** — match Spine 3.8 `constantSpeed: false` curves in `src/core/path-constraint.ts`.
4. **Loop range (start/end playback bounds)** — Dopesheet loop-start/loop-end handles for focused loop inspection.
