# Graph channel list: groups and single-curve view

Date: 2026-11-02. Scope: Bonework only. Shipped in 0.28.9.
Artifact: `dist/Bonework-0.28.9-portable.exe`, 459,825,284 bytes, SHA256 `67E8DEDDF84DA33168E36622CBFC993EA4772D7E9A90534D421A8914805140B4` (unsigned, default Electron icon). The packaged app reports 0.28.9 and passed a smoke run (`work/smoke-0289.mjs`); the portable EXE opened the fixture window. Release record: `work/release-0.28.9.json`.

## What changed

The Graph's channel list used to be one flat column (`confetti-1 / y`, `confetti-1 / rotation`, …) and every curve of the selection stayed drawn, with the active one only highlighted.

- **Groups.** Channels are grouped by owner, the text before the first " / " of the label (a bone or slot name). Each group has a fold arrow, a checkbox and a count; rows show the short label (`x`, `y`, `rotation`, `scaleX`, `scaleY`, `shearX`, `shearY`). Fold arrows only hide rows, never curves.
- **Click a channel** to draw only that curve. The view is re-framed to it. The highlighted/other-curve distinction no longer matters because there is no other curve.
- **Ctrl/Shift-click a channel** to add it to, or remove it from, the drawn curves; the added channel becomes the active one.
- **Click a group name** to draw all of that owner's curves; Ctrl/Shift-click adds them.
- **Group checkbox** shows all / some / none of the group's curves and sets them together. The per-channel checkboxes (`Show <label> curve`) still work.
- **All** draws every curve of the selection again (also the state after the selection changes). **⊟ / ⊞** fold or unfold every group.
- The "Isolate channel" checkbox is gone: clicking a channel is now isolation.
- The toolbar "Channel" dropdown and clicking a key or curve still pick the active channel without changing which curves are drawn.

## Verification

- 3 unit tests (`tests/render/graph-view.test.ts`) cover grouping: first-appearance order, short labels, deeper labels such as `quad / deform vertex 1 / x`, labels with no separator, names like `__proto__`, and no tracks.
- `e2e/graph-channels.spec.ts` drives the real app with two bones: groups and counts, single-curve click (one path, no leftover curves), Ctrl-click add and remove, fold keeping curves, group click, group checkbox, All, fold/unfold all, and the existing per-curve checkbox. The screenshot was inspected.
- Typecheck clean, 532 unit tests passed. Full Playwright run: 76 passed, 4 skipped, 1 failed: `e2e/graph-multiselect.spec.ts` "Shift box adds keys…" (expected 2 selected keys, got 1). That spec drags the mouse to exact pixel positions and had already failed once in a full run before this change; run alone it passed 15 of 15 times, so it is treated as an existing flaky test, not a regression.
