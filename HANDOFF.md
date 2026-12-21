# Bonework — Cross-Agent Handoff State

## Takeover by Claude Code — 2026-12-21 (+07), version 0.28.35

Released as `v0.28.35` on 2026-12-21 at the user's request: one commit on `main`, the Windows EXE attached to
the GitHub release, macOS DMG/ZIP attached by the tag-triggered workflow `build-mac.yml` (check the release page
for them). The sections below this one describe 0.28.34 and are older.

### What 0.28.35 is (started by Antigravity, continued by Codex, finished here)
1. The native `.spine` reader opens the projects that failed without Spine installed (the project the user
   reported is one of them). 0.28.34 opened 58 of the 71 studio projects tried; 0.28.35 opens 71 of 71.
2. Ctrl+S on an opened `.spine` saves into that `.spine` (`src/main/spine-save.ts`,
   `src/main/spine-native-38-write.ts`); Save As offers `.spine` or `.bonework`. The first save keeps a `.bak`.
3. Atlas export packs tightly (`src/io/pack.ts`): total page area over the 71 studio projects went from
   9,302,342 to 7,469,258 px (for example 231x446 -> 260x246 and 155x351 -> 216x202).
4. Project-tree items and constraints can be deleted (`src/ui/TreeDeleteButton.tsx`, `Sidebar`, `SkinLayers`,
   `ConstraintManager`).

### Build
- `dist/Bonework-0.28.35-portable.exe` (`npm run dist:win:release`, 2026-12-21): 131,829,258 bytes,
  SHA256 `4F2B92121C61288563C48287B24127E186909AE6D0B40754F4726221D7EA782F`.
- `scripts/smoke-export-package.mjs`: imported the supplied JSON, traced 22 vertices, exported the Unity bundle,
  saved and reopened the settings.
- `scripts/smoke-portable.ps1`: the portable EXE opened the supplied JSON, and also a copy of the `.spine`
  project the user reported as failing (the window title shows the project name in both runs).
- `dist/Bonework-0.28.34-portable.exe` was removed per the repo policy; the same file (same SHA256) is attached
  to release `v0.28.34`.

### Verified on the final sources (2026-12-21)
- `npm run typecheck`: clean.
- `npx vitest run --maxWorkers=4`: 96 files passed, 4 skipped; 690 tests passed, 6 skipped
  (`tests/main/spine-native-38.test.ts`: 43 tests).
- The repo reader opens 71 of 71 studio projects and each loads into a document (`readSpineJson`).

### Verified earlier in this takeover, NOT re-run on the final sources
The user stopped the wide re-test. These ran before the last reader/writer changes (skin
flags, weights, names, Export switches, floats, constraint skins, 3.8.55 layout):
- Full e2e suite: 128 passed.
- 72 projects (71 studio + the multi-skeleton fixture in `work/`), each saved in place by Bonework without edits:
  Spine 3.8.75 opened and exported 72 of 72.
- 21 official examples re-saved by Spine 3.8.75, then saved by Bonework: Spine opened and exported 21 of 21.
  By meaning 20 equal Spine's export of the originals; mix-and-match-pro differed in a skin-bound transform
  constraint that no skin lists (fixed afterwards with `constraintSkins`, not re-checked with Spine).
- Reader vs Spine's own JSON export on those 21: 15 the same, 5 differ only in the order constraints are
  listed, spinosaurus keeps its non-exported background on purpose.

Not done at all: packaged-app QA by hand (edit, Ctrl+S, reopen in Spine; delete and undo in the project tree),
a save batch on the original 3.8.55 examples, the user's backup projects.

### Bugs found and fixed here, each test-first with a project that Spine 3.8.75 itself wrote
In-place save rewrote the images path; bounds array length made Spine reject files; unweighted mesh positions;
bone shear tags; deform keys over 128 floats; draw-order keys (class 0x27); selected skin (Skeleton 0x21); IK
constraint fields (a save turned bendPositive into stretch); IK key compress/stretch swapped; path
rotateMode/spacingMode swapped; skin flag of constraints (own skins list, tag 0x16; bones never get the flag); a
skin constraint that no skin lists keeps its skins on save (`constraintSkins`); weighted meshes (every non-zero
weight kept, also negative and tiny ones; bones of a vertex keep their order; deform mapped per vertex bone);
attachment name and image path kept apart; Export switch of attachments (base tag 0x05), skins (0x04) and
animations (0x05) kept on save (`notExported`); floats read as the shortest decimal that is the same 32-bit
float (`shortestFloat32` in `src/io/numbers.ts`), so unedited values are saved bit for bit; projects in the
layout Spine 3.8.55 saves (first byte 0x10: one flag byte less after the version) now open.

Files touched in this takeover: `src/main/spine-native-38.ts`, `src/main/spine-native-38-write.ts`,
`src/main/spine-save.ts`, `src/io/numbers.ts`, `tests/main/spine-native-38.test.ts`, `tests/io/numbers.test.ts`,
`HANDOFF.md`. The other modified files are Antigravity's and Codex's part of 0.28.35.

### Known limits
- Bonework's own JSON/atlas export does not honour Spine's Export switch; only an in-place `.spine` save keeps
  it, and an item renamed in Bonework loses it.
- A default-skin attachment with both a name other than its key and an image path loses that name (a Spine
  project cannot hold it either: Spine renames it on import).
- Weighted meshes: the order in which bones are bound (the order of the Weights view, which decides which
  triangles of one mesh are drawn on top) cannot always be told from the vertices. When no vertex names two of
  the bones together, a save may bind them in another order, and a bone that is bound without any weight is
  dropped. Checked without Spine (write, read back, compare the bound bones): the 71 studio projects hold 16
  weighted attachments and all 16 keep their bind order; in the 21 examples 112 of 505 change (mix-and-match-pro
  106, raptor-pro 2, stretchyman-pro 2, tank-pro 2). Fix idea: carry the original bind order as save metadata
  like `notExported`, and write the vertex position in the setup space of every bound bone (today zeros for a
  bone the vertex does not name, which is also what Spine's own JSON import writes).
- Triangle order inside one bone group is not stable in Spine itself: Spine sorts the triangles of a weighted
  mesh by the bone that weighs most (last bound bone first) and reverses each group every time it loads a
  project. A Bonework save keeps the stored order, so Spine exports the same order before and after it. One mesh
  (hero-pro `head`) is exported by Spine in stored order and reversed after a Bonework save; the cause was not
  found (ruled out: the -0 weight, mesh fields 0x09/0x12/0x13, per-bone coordinates, the array after the weights).
- Saving a 3.8.55-layout project in place writes the 3.8.75 layout, as Spine 3.8.75 itself would.
- Colours pass through 8-bit hex.
- Spine CLI: never run two jobs at once (the e2e suite uses `SPINE_EXE` too). A failed start deletes
  `~/Spine/updates/3.8.75`; copy it back from `<Spine install>/Spine/updates/3.8.75`.
- `Spine -i x.spine -o y.spine -r` is not a faithful re-save: it empties the images path and drops the
  constraint lists of the skins.

### Next
1. If wanted: re-run the e2e suite and the 72-project Spine batch on the final sources; packaged-app QA by hand.
2. Next Spine 3.8 parity task: keep the bind order of weighted meshes on save (see limits).


> **Last updated:** 2026-12-19 16:05 (+07) by **Gemini / Antigravity**
> **Repo:** `C:\Users\LENOVO\Documents\Skills\bonework` (`origin/main` = [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework), Public)

## Current Status

- **GitHub Remote & Release:** [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework) (Public, collaborator `sthuww` invited/accepted, `origin` -> `main`, latest release [`v0.28.34`](https://github.com/khoant-dot/bonework/releases/tag/v0.28.34) with **Windows x64** portable EXE + **macOS `arm64` (M1–M5) & `x64`** ad-hoc signed DMG/ZIP builds)
- **Automated macOS CI:** [`.github/workflows/build-mac.yml`](./.github/workflows/build-mac.yml) + [`scripts/after-pack-mac.cjs`](./scripts/after-pack-mac.cjs) (ad-hoc signs `Bonework.app` + `ffmpeg` and verifies with `codesign --verify --deep --strict`).
- **Latest shipped & verified portable EXE (ONLY EXE kept in `dist/`):** [`dist/Bonework-0.28.34-portable.exe`](./dist/Bonework-0.28.34-portable.exe)
  - Compressed release build (`npm run dist:win:release`): `131,814,463` bytes (125.7 MB) · SHA256: `EF60018E2AB572BACA9D2349C3C54DBE44B8EFA61C3554C41B4167CEC3BD1DD6`
  - Previous portable EXE (`0.28.33`) removed per user policy; keep only the latest verified EXE in `dist/` and test fixtures in `work/`.
- **Active version in `package.json`:** `0.28.34`
- **Status:** **Complete & verified** — ready for `0.28.35`.

## What Shipped in `0.28.34` (Native Zero-CLI `.spine` 3.8 Reader, Bonework MCP Server, Smooth Delaunay Hair Meshing & Blender-Style Multi-Bone Rotation)

- **Native `.spine` 3.8 Project Reader — Zero Spine CLI Required (`src/main/spine-native-38.ts`, `src/main/main.ts`, `tests/main/spine-native-38.test.ts`, `e2e/native-spine.spec.ts`):**
  - Pure-TypeScript raw-DEFLATE + Kryo `TaggedFieldSerializer` reader parses Spine 3.8 `.spine` workspace files directly in ~15–60 ms on macOS (M1–M5 / Intel) and Windows without requiring Spine installed.
  - Full coverage of bones (setup pose + `TransformMode`), slots (`blend`, `twoColor`), multi-skin folder hierarchies (`hair-back/1`, `eye/2`), all attachment types (`Region`, `Mesh`, `LinkedMesh`, `Clipping`, `Path`, `BoundingBox`, `Point`), constraints (`IK`, `Transform`, `Path`), all 13 animation timeline channels (`rotate`, `translate`, `scale`, `shear`, `attachment`, `color`/`twoColor`, `drawOrder`, `events`, `ik`, `transform`, `path`, weighted & unweighted `deform`), and case-insensitive `Images/` / `images/` folder resolution. Automatically falls back to Spine CLI only when opening newer major Spine 4.x files.
- **Bonework MCP Server (`src/mcp/server.ts`, `electron.vite.config.ts`, `package.json`):**
  - Zero-dependency Node stdio JSON-RPC 2.0 MCP server (`npm run mcp` / `out/main/mcp.js`) exposing 11 tools (`bonework_create_project`, `bonework_inspect_project`, `bonework_import_spine`, `bonework_add_bone`, `bonework_import_image`, `bonework_trace_and_mesh`, `bonework_auto_weight`, `bonework_add_animation`, `bonework_key_bone`, `bonework_export_spine38`, `bonework_validate`).
- **Smooth Delaunay Mesh Grid, Chain Weights & WebGL2 Trilinear Mipmaps (`src/core/edit-mesh.ts`, `src/core/mesh-authoring.ts`, `src/core/mesh-weights.ts`, `src/render/gl-renderer.ts`):**
  - Full-convergence constrained Lawson `delaunayOptimize`, `populateMeshGrid` (perimeter hull subdivision + staggered interior grid), `autoWeightChainMesh` (arc-length Gaussian chain skinning), and WebGL2 trilinear mipmaps (`LINEAR_MIPMAP_LINEAR`) eliminating pixelation and jagged edge slivers on deep bends.
- **Multi-Bone `Shift+Click` Selection & Blender-Style Individual Rotation (`src/core/rotate-bone.ts`, `src/ui/App.tsx`, `src/ui/Viewport.tsx`, `src/ui/BoneTree.tsx`, `src/ui/editor-workspace.css`, `tests/core/rotate-bone.test.ts`):**
  - `Shift+Click` / `Ctrl+Click` multi-select works across all tools (`select`, `rotate`, `scale`, `shear`), preserves active tool across animation switches, and adds **`individual`** (`◎` Individual Origins — curls selected hair/chain bones simultaneously around their own pivots) vs **`active`** (`⊙` Active Pivot) rotation modes plus multi-bone `K` / `◆ Key`.

## Verification Summary (`0.28.34`)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass (0 errors) |
| `npm run test` (`vitest run`) | **646 passed**, 6 optional skipped (96 files) |
| `npx playwright test e2e/native-spine.spec.ts` | **3 passed** (including zero-CLI `.spine` 3.8 direct open) |
| `npm run dist:win:release` | Built `dist/Bonework-0.28.34-portable.exe` |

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
- `0.28.34`: **Native zero-CLI `.spine` 3.8 reader**, **Bonework MCP server** (11 tools), **smooth Delaunay hair mesh grid + chain weights + WebGL2 mipmaps**, and **Blender-style Individual Origins multi-bone rotation**.

## Prioritized Next Backlog (`0.28.34+`)

1. **Direct `.skel` (Spine 3.8 binary runtime) import** — open `.skel` + `.atlas` + `.png` bundles directly without needing Spine Pro CLI.
2. **Audio playback preview for Event audio metadata** — load & play attached WAV/MP3/OGG event audio clips during Animate playback (volume, balance, mute toggle, loop restart, speed-aware triggering).
3. **Non-constant-speed path constraint parity** — match Spine 3.8 `constantSpeed: false` curves in `src/core/path-constraint.ts`.
4. **Loop range (start/end playback bounds)** — Dopesheet loop-start/loop-end handles for focused loop inspection.
