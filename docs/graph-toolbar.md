# Graph toolbar: Maya-style icons and tangent buttons

Date: 2026-11-02. Scope: Bonework only. Shipped in 0.28.10. Artifact: `dist/Bonework-0.28.10-portable.exe`, 459,847,644 bytes, SHA256 `AE70BAA4D27BEE70FB211E5FEAA8E6EF87A06B99BB68EF4FF1CBDE0AB3C07901` (unsigned). Release record: `work/release-0.28.10.json`.

## Why some controls looked broken

- **"Bézier" changed nothing visible.** It set the curve to `(1/3, 1/3, 2/3, 2/3)`, which is a straight line, so the drawn curve did not change.
- **Curve controls acted on one segment of one key.** With several keys box-selected, Linear or Stepped changed only the first key's segment.
- **Disabled without a reason.** The curve controls were disabled until a key was selected, with no tooltip saying so.

## What replaced them

One toolbar row of icon buttons in groups. Every button has a tooltip and an accessible name; the long hint lines moved into the `?` tooltip.

- **View:** frame all (A), focus selected keys (F), frame active curve, zoom in, zoom out.
- **Tangents (Maya):** Auto, Flat, Linear, Step. They act on **every selected key on every curve**, as **one** Undo step. A tangent belongs to its key: in Spine's one-curve-per-segment model that is handle 2 of the segment before the key and handle 1 of the segment after it, so neighbouring keys keep their own tangents.
  - Auto: slope from the two neighbours (Maya spline), level at a peak or valley and at the first and last key so the curve does not overshoot (Maya auto/clamped).
  - Flat: level tangents. Linear: straight towards each neighbour (a segment with both ends straight is stored as linear). Step: holds the key until the next one; other tangent types leave an already-stepped incoming segment alone.
  - Paired channels (translate x/y) share one key curve in Spine 3.8; the active curve's tangent wins.
  - A small icon shows the selected segment's type (linear, stepped or Bézier).
- **Drag:** time and value / time only / value only, as toggle buttons.
- **Clipboard:** copy, paste, the three paste modes as toggle buttons, delete.
- **Easing editor (toggle):** now holds the Incoming/Outgoing choice and the segment presets (smooth, ease in, ease out, linear, stepped) next to the curve editor.
- The active-curve picker, key value and deform vertex fields stay.

## Verification

- 6 unit tests (`tests/core/graph-tangents.test.ts`): per-end edits that keep neighbours' tangents, linear collapsing to linear, auto's neighbour slope with hand-computed values and equal slopes on both sides, flat at peaks and at ends, step and its interaction with later tangents, unchanged segments not reported.
- `e2e/graph-tangents.spec.ts`: buttons disabled with a reason when nothing is selected; Flat on one key changes exactly its two ends; Ctrl+A then Step changes every outgoing segment and one Undo reverts all; Auto matches the hand-computed values; Linear restores straight segments; move-axis and paste-mode toggles. Screenshots of the toolbar and easing editor were inspected — the first showed blank buttons because canvas CSS (`.graph-panel svg`) also styled the icons; those rules now exclude icons.
- Five older specs were moved from the removed selects to the new buttons, and `ui-redesign` now looks for the curve canvas by name rather than "the" svg.
- Typecheck clean, 541 unit tests passed. Full Playwright run: 81 passed, 4 skipped, 1 failed (`ui-redesign`, the svg lookup above), which passes after the fix.
