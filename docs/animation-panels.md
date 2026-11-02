# Animation list icons, Dopesheet key deletion, and always-available constraint panels

Date: 2026-11-02. Scope: Bonework only. Shipped in 0.28.10. Artifact: `dist/Bonework-0.28.10-portable.exe`, 459,847,644 bytes, SHA256 `AE70BAA4D27BEE70FB211E5FEAA8E6EF87A06B99BB68EF4FF1CBDE0AB3C07901` (unsigned). Release record: `work/release-0.28.10.json`.

## What changed

- **"Keys (frames)" is gone.** The Transform panel no longer lists a chip per key for each channel; it was crowded and duplicated the Dopesheet. Keys are still deleted, now on the Dopesheet itself: click a diamond to select it, then press **Delete** or use the **Delete key** button in the Dopesheet heading; **Escape** unselects. This works for bone keys, slot attachment keys, slot colour keys and draw-order keys. Before this change the Dopesheet could not delete anything, so the removed chips had been the only way to delete a bone key outside the Graph. The per-slot, IK, event, transform and path key chips in their own panels are unchanged.
- **Icons on the Animations section.** The heading, the "Setup pose" row and every animation row have an icon (a different one for Setup pose), and each animation shows its length in frames (`30f`). A malformed animation shows no frame count instead of breaking the list.
- **IK, Events, Transform constraints and Path constraints** each have an icon and a count in their heading, and a plain empty state telling you what to do. They used to be bare headings whenever you were animating or had no bone selected, because their creation controls only appeared in Setup mode with a bone selected (and "+ Event" only in Setup).
  - Creation now works in **both modes**: IK, transform constraints, path constraints, path slots and events. They add setup data and do not depend on the pose; existing constraints are still changed or deleted in Setup mode only.
  - Without a selected bone, the controls that need one are disabled and a one-line hint says to select a bone. "+ Event" needs no bone.
  - Not changed: clipping and bounding-box creation ("Add clipping" / "Add bounding box") stays Setup-only.

## Verification

- `e2e/animation-ui.spec.ts`: key deletion by button, by the Delete key and with Undo, Escape unselecting, the Keys list being absent, icons and frame counts in the Animations list, and creating an IK constraint, a transform constraint and an event while animating (counts update). Screenshots of the list, heading and panels were inspected.
- Three older specs needed attention: `edit-bones` used a `×` chip that no longer exists (it now checks the Dopesheet key); `animation-management` matched whole row text, so it now finds rows by the new name element; and `native-spine` (optional, needs a real Spine install) reads animation names from that element.
- A regression found by `e2e/viewer.spec.ts` during this work: the frame count crashed the list for a deliberately broken animation. It is now measured defensively.
- Typecheck clean, 535 unit tests passed. Full Playwright run: 81 passed, 4 skipped, 0 failed. An earlier full run also failed `edit-bones` "one slot swaps images…" (a mouse drag of a Dopesheet key to frame 20 did not register); it passed 6 of 6 times alone and in the next full run, so it is treated as a load-dependent flake like the other drag-based specs, not a regression. That one failure was not diagnosed to a root cause.
