# Bonework 0.28.27 — Ghosting / Onion Skinning in Animate

Released on 2026-12-11. Animators can now inspect motion arcs, spacing, and loop seams directly in the Animate viewport using tinted onion-skin ghosts.

## Workflow changes

- **Ghosting trigger:** Click **Ghosting** in the Dopesheet/Graph tab bar (or toggle **View → Ghosting** in the toolbar). Clicking the button enables ghosting and opens a compact, draggable nonmodal **Ghosting** settings panel.
- **Persistent viewport ghosts while working:** Closing the settings panel (**Esc** or **×**) restores focus to the **Ghosting** button while keeping active ghosts visible in the viewport as you edit bones, keys, or curves. Switching to **Setup pose** suppresses ghosts automatically.
- **Color-coded past & future frames:** Past frames render with a cool-blue tint (`#59b8ff`) and future frames render with a warm-orange tint (`#ff8c52`), fading smoothly with distance and drawn strictly behind the current active frame.
- **Controls:**
  - **Before** / **After** count (`0–10`) and **Step (f)** (`1–30` frames).
  - **Keyframes only:** sample neighboring keyframes across tracks instead of a fixed frame step.
  - **Loop wrap:** wrap around `0` and animation duration to inspect loop seams; direct (non-wrapped) closer frames are always prioritized so wrapped ghosts never steal a closer slot on short loops.
  - **Opacity** (`10–85%`), **Images** (WebGL tinted artwork silhouettes), **Bones** (dashed bone overlay silhouettes), and **Selected only** (filter ghosts to selected bones/slots when any are selected).
- **Non-destructive:** Never mutates `doc`, Undo/Redo history, or exported files.
- **Playback bar layout polish:** Tightened `.playback` spacing and frame input width so `frame 20 / 85` and **Mix preview** fit cleanly on `1024×600` windows.

## Validation

- **Typecheck & Unit tests:** `npm run typecheck` passed; `npx vitest run --maxWorkers=4` passed (**631 passed**, 6 optional skipped), including 5 tests in `tests/core/ghosting.test.ts` (fixed-step falloff, loop wrap, direct-priority deduplication, keyframes-only, clamping).
- **App E2E tests:** `e2e/ghosting.spec.ts` (**2 passed**: pixel-verified blue before / orange after ghosts, `Before = 0` isolation, Escape focus return with persistent ghosts, Setup suppression, non-destructive Save, and studio duck `blobbing` at `1024×600`), plus `e2e/mix-preview.spec.ts`, `e2e/project-tree-help.spec.ts`, `e2e/ui-readability.spec.ts`, and `e2e/ui-redesign.spec.ts`.
- **Packaged Windows executable (`dist/Bonework-0.28.27-portable.exe`):**
  - Size: `460,184,579` bytes · SHA256: `238CF4CEF2EF836FBFE2A456AC49743CBA1432BFC584BE817987070706BB2231`.
  - All **5 packaged E2E tests** (`e2e/ghosting.spec.ts` + `e2e/mix-preview.spec.ts`) passed directly against `dist/win-unpacked/Bonework.exe` (`work/packaged-0.28.27`).
  - Packaged export smoke passed on `E:/nuoc-spine-export-20261019/nuoc.json` (`tracedVertices: 22`, Unity bundle export, saved/reopened settings).
  - Portable launcher smoke passed (`portableWindowTitle: "nuoc — Bonework"`), recorded in `work/release-0.28.27.json`.

## Limits that remain

- Ghosting settings are session-level viewer preferences (not persisted inside `.bonework` files).
- Ghost images render using normal alpha blending for readability rather than slot-specific additive/multiply blend modes.
