# Bonework `0.28.32` — Spine-Style Inline & F2 Rename (Setup + Animate) & macOS Polish

**Date:** 2026-12-14  
**Release:** `0.28.32` (`dist/Bonework-0.28.32-portable.exe` + macOS `arm64`/`x64` DMG/ZIP)

## Summary

Resolved user feedback that bones and images/attachments could not be renamed easily (especially directly in the Tree or while in Animate mode). Added Spine-style inline renaming right in `Tree · Bones` via **double-click**, **`F2`**, or the new **`Rename` (`✎`) button** in the Tree header, unlocked bone/slot/attachment renaming in **both Setup and Animate modes**, and improved macOS `.spine` CLI picker ergonomics.

## Implemented Changes

- **Direct Tree Inline Rename (`src/ui/BoneTree.tsx`, `src/ui/editor-workspace.css`):**
  - Double-clicking any **bone**, **slot**, or **attachment (image/mesh/path/polygon)** row opens an inline auto-selected `<input>` directly in the Tree.
  - Commits on `Enter` or blur, cancels cleanly on `Escape`, stops hotkey propagation while typing, and surfaces validation errors (empty/duplicate names, deform clashes) inline via `role="alert"`.
- **Global `F2` Shortcut & Tree Header Rename Button (`src/ui/App.tsx`, `src/ui/Sidebar.tsx`):**
  - Pressing **`F2`** anywhere in the editor opens the Tree if hidden and starts inline rename on the currently selected attachment, slot, or bone.
  - Added a `Rename selected` (`✎`) button in the `Tree · Bones` heading row, active in both Setup and Animate modes.
- **Animate-Mode Rename Unlocked (`src/ui/App.tsx`, `src/ui/SlotPanel.tsx`):**
  - `editBone` / `renameBoneById`, `renameSlotById`, and `renameAttachmentById` work in both Setup and Animate modes, keeping bone/slot/attachment animation keys, skin memberships, linked meshes, constraints, and deform timelines synchronized.
  - Rendered `SlotActions` in Animate mode as well as Setup mode.
- **macOS Import & Signing Polish (`src/main/main.ts`, `scripts/after-pack-mac.cjs`):**
  - Selecting a `.app` bundle (e.g. `Spine.app`) in the Spine picker auto-resolves `Contents/MacOS/Spine`; selecting a `.spine`/`.json`/`.bonework` project file by mistake now shows a clear error explaining that `.bonework` or Spine 3.8 `.json` can be opened directly without Spine installed.
  - Ad-hoc codesigning (`codesign --force --deep --sign -` + strict verification) runs in `afterPack` on macOS builds.

## Verification

- `npm run typecheck`: Pass (0 errors)
- `npx vitest run --maxWorkers=4`: **639 passed**, 6 optional skipped (95 test files)
- E2E (`structure-management` 5/5 incl. new inline double-click + `F2` + Rename button in Setup & Animate, `slot-tree` 2/2, `edit-bones` 8/8, `ui-readability` 2/2): **17/17 passed**
- Packaged export + portable EXE smoke (`nuoc.json`) + macOS `arm64`/`x64` CI builds: Verified on release `v0.28.32`.
