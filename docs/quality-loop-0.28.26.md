# Bonework 0.28.26 — Animation Mix Preview (Crossfade & Layer)

Released on 2026-12-11. Animators can now preview two animations mixing together inside Animate mode without modifying keys, Undo history, or the authoring playhead.

## Workflow changes

- **Mix preview trigger:** Click **Mix preview** on the right side of the Animate playback bar to open a compact, draggable, nonmodal preview window.
- **Crossfade mode:** Blends from the active animation (starting at the current authoring playhead) into a chosen **To** animation over **Mix frames** (0–600 frames; 0 jumps immediately to the destination pose, matching Spine 3.8).
- **Layer mode:** Plays the active animation as Track 0 base and layers the chosen **To** animation on top with **Influence** (`0–100%`). Timelines absent from the overlay animation preserve the base animation's values.
- **Independent playback & scrubbing:** Play/Pause and scrub **Preview frame** independently inside the dialog. Active pinned skins (`viewportSkin`) are reflected in the preview canvas.
- **Strict read-only isolation:** Never modifies `doc`, Undo/Redo history, Dopesheet selection, or the main playback bar. Shortcuts (`Delete`, `Space`, etc.) are contained while focus is inside the preview window; **Escape** or **Close** dismisses the dialog and returns focus to **Mix preview**. Switching to **Setup pose** automatically closes the preview.
- **Spine 3.8 core mixing (`src/core/mix.ts`):** Supports bone transforms (shortest-arc rotation, translate, Spine sign-preserving scale, shear), slot color/attachment, draw order, mesh/polygon/path deform (`poseDeformAt`), and IK/Transform/Path constraints in exported constraint order.
- **Playback bar layout polish:** Prevented `frame X / Y` from wrapping on compact `1024×600` windows.

## Validation

- **Typecheck & Unit tests:** `npm run typecheck` passed; `npx vitest run --maxWorkers=4` passed (**626 passed**, 6 optional skipped), including 5 new tests in `tests/core/mix.test.ts`.
- **Spine 3.8 runtime parity (`npm run compare:spine38:mix`):** Compared 46 mixed poses across 6 scenarios (synthetic crossfade with rotate/translate/scale/shear/color/2-bone IK, instant crossfade, layer overlay, and studio duck `nuoc.json` `idle` → `blobbing` crossfade & layer) against Spine 3.8 `AnimationState` (`spine-core.js`). Largest bone transform diff: **`0.00000165`** world units; largest color diff: **`0.000000014`**.
- **App E2E tests:** All **18 tests passed** across `e2e/mix-preview.spec.ts` (3 tests, including studio duck `idle` → `blobbing` at `1024×600`), `e2e/dopesheet-retime.spec.ts`, `e2e/project-tree-help.spec.ts`, `e2e/skin-composition.spec.ts`, `e2e/ui-readability.spec.ts`, and `e2e/ui-redesign.spec.ts`.
- **Packaged Windows executable (`dist/Bonework-0.28.26-portable.exe`):**
  - Size: `460,160,424` bytes · SHA256: `B42DF0FC5562B33397C645EA2504F7E0255AD6B8BC060E7F28E7E41628832508`.
  - All 3 `e2e/mix-preview.spec.ts` workflows passed directly against `dist/win-unpacked/Bonework.exe` (output in `work/packaged-mix-0.28.26`).
  - Packaged export smoke passed on `E:/nuoc-spine-export-20261019/nuoc.json` (`tracedVertices: 22`, Unity bundle export, saved/reopened settings).
  - Portable launcher smoke passed (`portableWindowTitle: "nuoc — Bonework"`), recorded in `work/release-0.28.26.json`.

## Limits that remain

- Mix preview currently blends two animations (Crossfade or single Layer overlay) rather than arbitrary multi-track queues with custom per-track thresholds or additive blend.
- Existing Spine 3.8 single-animation IK solver diverges when a 2-bone IK chain bone also carries nonzero shear.
