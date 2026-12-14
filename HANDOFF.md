# Bonework — Cross-Agent Handoff State

> **Last updated:** 2026-12-14 16:22 (+07) by **Gemini / Antigravity**
> **Repo:** `C:\Users\LENOVO\Documents\Skills\bonework` (`origin/main` = [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework), Public)

## Current Status

- **GitHub Remote & Release:** [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework) (Public, collaborator `sthuww` invited/accepted, `origin` -> `main`, latest release [`v0.28.32`](https://github.com/khoant-dot/bonework/releases/tag/v0.28.32) with **Windows x64** portable EXE + **macOS `arm64` (M1–M5) & `x64`** ad-hoc signed DMG/ZIP builds)
- **Automated macOS CI:** [`.github/workflows/build-mac.yml`](./.github/workflows/build-mac.yml) + [`scripts/after-pack-mac.cjs`](./scripts/after-pack-mac.cjs) (ad-hoc signs `Bonework.app` + `ffmpeg` and verifies with `codesign --verify --deep --strict`).
- **Latest shipped & verified portable EXE (ONLY EXE kept in `dist/`):** [`dist/Bonework-0.28.32-portable.exe`](./dist/Bonework-0.28.32-portable.exe)
  - Compressed release build (`npm run dist:win:release`): `131,785,289` bytes (125.7 MB) · SHA256: `E18D3806B33B0A351B85852D1E8C49FA27B38B8FF7351B2BDA154BEA098DADC2`
  - Release metadata: `work/release-0.28.32.json`
  - Previous portable EXE (`0.28.31`) removed per user policy; keep only the latest verified EXE in `dist/` and test fixtures in `work/`.
- **Active version in `package.json`:** `0.28.32`
- **Status:** **Complete & verified** — ready for `0.28.33`.

## What Shipped in `0.28.32` (Inline & F2 Rename for Bones, Slots & Images + macOS Polish)

- **Direct Tree Inline Rename (`src/ui/BoneTree.tsx`, `src/ui/editor-workspace.css`):**
  - Double-click any **bone**, **slot**, or **attachment (image/mesh/path/polygon)** row in `Tree · Bones` to rename directly in place (`Enter`/blur commits, `Escape` cancels, duplicate/empty names show inline alert).
- **Global `F2` Shortcut & Tree Header Rename Button (`src/ui/App.tsx`, `src/ui/Sidebar.tsx`):**
  - `F2` anywhere in the app (or clicking the new `Rename selected` pencil icon in `Tree · Bones`) starts inline rename on the currently selected attachment, slot, or bone.
- **Animate-Mode Rename Unlocked (`src/ui/App.tsx`, `src/ui/SlotPanel.tsx`):**
  - Renaming bones, slots, and attachments now works in **both Setup and Animate modes** while preserving animation keys, skin memberships, linked meshes, constraints, and deform timelines.
- **macOS Import & Signing (`src/main/main.ts`, `scripts/after-pack-mac.cjs`):**
  - Choosing `Spine.app` on macOS auto-resolves `Contents/MacOS/Spine`; choosing a `.spine`/`.json`/`.bonework` file by mistake displays a clear error.
  - Ad-hoc codesigning in `afterPack` ensures `Bonework.app: valid on disk` on Apple Silicon (M1–M5).
- **Docs:** `docs/quality-loop-0.28.32.md`, `docs/feature-parity.md`.

## Verification Summary (`0.28.32`)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass (0 errors) |
| `npx vitest run --maxWorkers=4` | **639 passed**, 6 optional skipped (95 files) |
| `scripts/verify-export-spine38.mjs` (Unity 3.8 bundles) | **9/9 bundles passed** (PMA/Straight/0.5x on mixed rig + `nuoc.json` + traced mesh, max bone diff `1.57e-6`, max mesh diff `3.81e-6`) |
| Packaged E2E (`dist/win-unpacked/Bonework.exe`) | **7/7 passed** (`structure-management` 5/5 incl. inline double-click/`F2`/button rename in Setup & Animate, `slot-tree` 2/2) + unpacked `edit-bones` 8/8 & `ui-readability` 2/2 |
| Packaged export + portable EXE smoke (`nuoc.json`) | Pass (`tracedVertices: 22`, Unity bundle OK, window `"nuoc — Bonework"`) |

## Release History (Quick Reference)

- `0.28.14–0.28.25`: Picking, Setup/Mesh toolbar, UI readability, Export dialog + Unity check, Alpha Trace, Project folders + 13 Vietnamese guides, Ordered skin pins, Dopesheet range stretch/reverse.
- `0.28.26`: Spine 3.8-aligned **Mix preview** (Crossfade & Layer) + cross-agent handoff docs (`AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `HANDOFF.md`).
- `0.28.27`: **Ghosting / Onion skinning** in Animate.
- `0.28.28`: Spine 3.8 **Two-Color Tint (Tint black / dark color)** authoring, keying, Dopesheet, Mix Preview, and premultiplied WebGL2 rendering.
- `0.28.29`: Closed-form Spine 3.8 **2-bone IK solver** (`< 5e-7`) + **deformed path** Spine 3.8 runtime verification.
- `0.28.30`: **Multi-Track & Additive Mix Preview** (`MixBlend.add` + `T0`–`T5` stacked tracks, `< 1.98e-6` vs Spine 3.8 `AnimationState`).
- `0.28.31`: **Graph curve editing for `twoColor` timelines** (7 light/dark channels, Bézier/stepped handles, Sidebar `CurvePanel`) + GitHub Public repo + automated macOS CI.
- `0.28.32`: **Inline & `F2` rename** for bones, slots & image attachments in Setup + Animate + macOS `Spine.app` picker & ad-hoc codesigning.

## Prioritized Next Backlog (`0.28.33+`)

1. **Audio playback preview for Event audio metadata** — load & play attached WAV/MP3/OGG event audio clips during Animate playback (volume, balance, mute toggle, loop restart, speed-aware triggering).
2. **Direct `.skel` (Spine 3.8 binary runtime) import** — open `.skel` + `.atlas` + `.png` bundles directly without needing Spine Pro CLI.
3. **Non-constant-speed path constraint parity** — match Spine 3.8 `constantSpeed: false` curves in `src/core/path-constraint.ts`.
4. **Loop range (start/end playback bounds)** — Dopesheet loop-start/loop-end handles for focused loop inspection.
5. **Hierarchy drag-and-drop & attachment transfer** — move attachments between slots/skins, change a slot's parent bone, and duplicate standalone attachments.
