# Bonework — Agent Operating Guide

Bonework is Athena Studio's internal 2D skeletal animation editor targeting **Spine 3.8** JSON/atlas interoperability (and aiming to exceed Spine 3.8 workflow ergonomics for our team, non-commercial / internal).

## Mandatory Session Protocol (Cross-Agent Handoff)

This repo is worked on across multiple AI coding agents (**Claude Code**, **Codex**, **Gemini / Antigravity**). To make switching agents effortless:

1. **Start of every session:** Read [`HANDOFF.md`](./HANDOFF.md) first, then run `git status --short` and check `package.json` version. Do NOT waste time hunting old JSONL session logs unless explicitly asked.
2. **During work:** Keep changes clean, small, well-typed, and tested. Follow existing code & UI conventions below.
3. **Before finishing (or if hitting usage limits):** Update [`HANDOFF.md`](./HANDOFF.md) with:
   - Current version & build status (whether `dist/Bonework-<version>-portable.exe` is built & smoke-tested)
   - Exact files changed and what is Done vs In Progress vs Remaining
   - Exact test/verification results (typecheck, vitest, playwright, Spine 3.8 runtime comparison, portable smoke)
   - Next concrete Spine 3.8 parity task

## Architecture & Conventions

- **Core (`src/core/`)**: Pure TypeScript data structures and math (no Electron/DOM imports). Document mutations return new immutable `SkeletonDoc` objects.
- **IO (`src/io/`)**: `.bonework` project persistence, Spine 3.6–3.8 JSON read/write, atlas/PNG packing, validation, scaling.
- **Render (`src/render/`)**: WebGL2 renderer (`GlRenderer`), draw-list builder (`buildDrawList`), camera, overlays, frame/video export.
- **UI (`src/ui/`)**: React + Electron desktop UI.
  - Setup mode hides Dopesheet/Graph/PlaybackBar and shows bottom-center `MeshToolbar`.
  - Right sidebar stretches full height; Dopesheet/Graph & PlaybackBar stay in the left column.
  - `.stage-hud` MUST contain only `Setup` / `Animate` mode switch text (`e2e/ui-readability.spec.ts` asserts exact text).
  - Nonmodal floating panels (like `HelpWindow` and `MixPreview`) must clamp within viewport at `1024×600`, contain keyboard shortcuts (`stopPropagation`), close on `Escape`, and return focus to their trigger button.
  - `HelpWindow` currently has 13 contextual Vietnamese guides (`e2e/project-tree-help.spec.ts` asserts `13` topics — update that test only if intentionally adding a new topic).
  - Keep desktop visual language crisp and neutral (no generic web/AI-slop cards or gradients).

## Verification & Release Commands

Run all commands in `C:\Users\LENOVO\Documents\Skills\bonework`:

```powershell
# Typecheck
npm run typecheck

# Unit & integration tests (use --maxWorkers=4 to avoid RAM spikes)
npx vitest run --maxWorkers=4

# Build Electron app (required before Playwright E2E)
npm run build

# Focused E2E test (single worker to avoid Electron RAM pressure)
npx --no-install playwright test e2e/<spec>.spec.ts --workers=1

# Full E2E suite (single worker)
npx --no-install playwright test --workers=1

# Package Windows portable EXE
npm run dist:win

# Spine 3.8 runtime mix parity check
npm run compare:spine38:mix

# Smoke test packaged export + portable EXE on studio fixture (run in this order)
$env:BONEWORK_NUOC_FIXTURE="E:/nuoc-spine-export-20261019/nuoc.json"
node scripts/smoke-export-package.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/smoke-portable.ps1 -Fixture "E:/nuoc-spine-export-20261019/nuoc.json"
```

## Local Studio Fixtures & Reference Runtimes

- **Studio duck JSON (read-only! always test on a temp copy):**
  - `E:\nuoc-spine-export-20261019\nuoc.json`
  - `C:\Users\LENOVO\Documents\Skills\bonework\work\spine3875-user-export\nuoc.json`
- **Native `.spine` fixture:** `E:\nuoc-spine-export-20261019\TESTVIT.spine`
- **Installed Spine 3.8.75 CLI:** `E:\Spine Pro v3.8.75 (WIN)\Spine Pro v3.8.75 (WIN)\Setup\Spine.com`
- **Spine 3.8 reference JS runtime:** `C:\Users\LENOVO\Documents\Codex\mcp-integrations\spine-mcp-server\vendor\spine-ts\spine-core.js`
- **Unity pose dumps (optional):** `C:\Users\LENOVO\Unity\_dumps`

## Git & Disk Hygiene

- Branch `claude/bonework-0.28.7-structure` currently carries uncommitted work from `0.28.14` through the current version. **Never run `git checkout -- .`, `git reset --hard`, or `git clean`** without explicit user permission.
- **Portable EXE cleanup:** After building and smoke-testing a new `dist/Bonework-<version>-portable.exe`, remove older `dist/Bonework-*-portable.exe` files so only the latest verified EXE remains (each portable EXE is ~439 MB).
