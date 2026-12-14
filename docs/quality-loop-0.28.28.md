# Bonework 0.28.28 — Spine 3.8 Two-Color Tint (Tint Black / Dark Color)

Released on 2026-12-11. Slots now support full Spine 3.8 two-color tinting: separate light (RGBA) and dark (RGB) setup colors, `twoColor` animation keying, Dopesheet editing, Mix Preview blending, and premultiplied WebGL2 shader rendering.

## Workflow changes

- **Setup & Animate authoring (`SlotPanel`):**
  - Toggle **Tint black** below the slot's light tint row to enable/disable Spine 3.8 two-color tinting (`slot.darkColor`).
  - Pick **Slot dark tint** (RGB) to tint dark pixels independently (e.g., white `#ffffff` dark tint creates an authentic game hit-flash while keeping transparent pixels transparent).
  - In Animate mode, click **Key two-color** (or change **Slot dark tint**) to key a Spine 3.8 `twoColor` frame (`light` RGBA + `dark` RGB). Key chips display `frame: light/dark` with seek and delete controls.
  - Editing light tint or opacity on a slot that already has `twoColor` keys updates the `twoColor` timeline seamlessly instead of conflicting with a separate single-color timeline.
- **Dopesheet & shared clipboard (`dopesheet-tracks.ts`, `graph-clipboard.ts`):**
  - `twoColor` keys appear as a dedicated track under each slot (`<slot> twoColor`) and support multi-select, group drag, stretch/reverse Retime, Copy/Cut/Paste, and Delete.
- **Premultiplied WebGL2 two-color shader (`gl-renderer.ts`, `draw-list.ts`):**
  - Adds `uniform vec3 uDark` and computes exact Spine 3.8 premultiplied two-color output: `tex.rgb * vTint.rgb + max(0, tex.a - tex.rgb) * vTint.a * uDark`.
  - Keeps `FLOATS_PER_VERTEX = 8` (zero extra vertex overhead for single-color slots), batches consecutive slots with matching dark colors, and applies consistently across the Main Viewport, Mix Preview, and PNG/GIF/MP4/MOV exports. Ghosting suppresses dark override so onion-skin silhouettes remain readable.
- **Mix Preview & Spine 3.8 compatibility (`two-color.ts`, `animation.ts`, `mix.ts`):**
  - `poseAt` and `mixedPoseAt` (Crossfade & Layer) interpolate both light and dark channels with linear, stepped, and Bézier easing.
  - Stored in standard Spine 3.8 `slot.dark` + `slots.<name>.twoColor` JSON format so all Spine 3.8 runtimes (including Unity) load exported hit-flashes and tint animations directly.

## Validation

- **Typecheck & Unit tests:** `npm run typecheck` passed; `npx vitest run --maxWorkers=4` passed (**635 passed**, 6 optional skipped), including 4 new tests in `tests/core/two-color.test.ts` (setup dark round-trip, auto-enable + pose/mix interpolation, draw-list batching & ghost suppression, Dopesheet move/delete).
- **Spine 3.8 runtime parity:** Compared Bonework `poseAt` on a `twoColor` animated slot against `spine-core.js` `TwoColorTimeline` across 5 timestamps: `maxLightDiff = 2.97e-8`, `maxDarkDiff = 2.97e-8`.
- **App E2E tests:** **14/14 passed** across `e2e/two-color-tint.spec.ts` (GPU pixel verification turning a solid black PNG red in Setup and interpolated purple `(128, 0, 128)` at midpoint frame 10, Dopesheet track keys, Save persistence), `e2e/edit-bones.spec.ts` (8), `e2e/ghosting.spec.ts` (2), and `e2e/mix-preview.spec.ts` (3).
- **Packaged Windows executable (`dist/Bonework-0.28.28-portable.exe`):**
  - Size: `460,197,365` bytes · SHA256: `D2B42CC78FC0AFDE679327587F9A9D2825ECAE139ACACD384E7442D52AA35B14`.
  - All **6 packaged E2E tests** (`two-color-tint` + `ghosting` + `mix-preview`) passed directly against `dist/win-unpacked/Bonework.exe` (`work/packaged-0.28.28`).
  - Packaged export smoke passed on `E:/nuoc-spine-export-20261019/nuoc.json` (`tracedVertices: 22`, Unity bundle export, saved/reopened settings).
  - Portable launcher smoke passed (`portableWindowTitle: "nuoc — Bonework"`), recorded in `work/release-0.28.28.json`.

## Limits that remain

- `twoColor` keys are editable in Slot properties and Dopesheet (move, retime, copy/paste, delete), but numeric RGB curves for `twoColor` are not yet plotted as individual Graph channels.
- Existing Spine 3.8 JSON reader still emits its historical informational warning for `twoColor` timelines on import (kept intact to preserve existing reader unit tests).
