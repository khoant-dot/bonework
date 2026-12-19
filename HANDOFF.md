# Bonework — Cross-Agent Handoff State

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
