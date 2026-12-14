# Bonework 0.28.25 — stretch and reverse a range of keys in the Dopesheet

Released on 2026-12-11. A selection of Dopesheet keys can now be stretched, compressed or reversed across multiple tracks.

## Workflow changes

- Select keys at two or more different times in the Dopesheet. An amber line on the ruler marks the selected range, with a bracket handle at each end.
- Drag a handle to stretch or compress the range. The other end stays where it is and every selected key keeps its relative position, including subframe keys. The handle snaps to whole frames; hold **Shift** to place it between frames. A small badge beside the handle shows its frame while you drag.
- Drag a handle past the other end to reverse the order of the selected keys. **Esc** cancels a drag.
- **Retime** (Dopesheet header) opens a small form for exact **Start frame** and **End frame** values, and **Reverse keys**, which mirrors the selection inside its current range.
- While a range is dragged, the selected keys and the **All keys** row follow the preview. The All keys row now also follows an ordinary group move.
- Every range edit is one Undo step. The selection is kept afterwards and is shared with the Graph, as for other Dopesheet edits.
- A range edit that would put a key on a frame already used by an unselected key of the same track is rejected as a whole: nothing changes, nothing is added to the Undo history, and a message explains why.
- Reversing mirrors Bézier easing between consecutive selected keys. Stepped and attachment tracks hold the new left-hand value until the next key. The curve leading out of the range to an unselected key is kept.
- The Dopesheet guide (the **?** button) explains both ways of working in Vietnamese.

The handles sit just outside the range, so the first and last frame of the range can still be clicked on the ruler to move the playhead. The drag, crossing and Shift gestures follow the [Spine Dopesheet box selection guide](https://esotericsoftware.com/spine-dopesheet#Box-selection).

## Validation

- Typecheck passed. With the studio files, Spine examples and Unity pose references enabled, all 660 unit and integration tests passed. See `work/complete-core-0.28.25.log`.
- Range edits are covered in `tests/core/dopesheet-keys-quality.test.ts`: both anchors, subframe spacing, reversal of adjacent easing segments, crossing a handle, interleaved unselected keys, rejected collisions, and a Spine JSON export and re-import.
- App tests for this feature, `e2e/dopesheet-retime.spec.ts`: **4 passed**: stretch then reverse of a mixed bone and attachment selection with Save, Undo, Redo, export and reopen; a rejected collision followed by a valid range; a Shift drag across the other handle; and a full reversal of `idle` on a scratch copy of the studio duck project.
- A full Electron run caught a regression in the properties panel. Selecting a single bone or slot colour key now opens its curve type again. After the fix and selector updates, all 115 distinct Electron tests passed across two runs. The standard run covered 111. The studio run covered the remaining four, including importing the original TESTVIT.spine using installed Spine 3.8.75 and playing its animations with six skins. See `work/final-app-0.28.25.log` and `work/final-studio-0.28.25.log`.
- Spine 3.8 runtime comparison (`work/compare-retime-02825.mjs`, results in `work/spine38-retime-0.28.25.json`): `blobbing` stretched, `idle` reversed, and `idle` reversed by crossing a handle were exported and sampled at 128 poses each (384 in total). The largest difference from the expected bone transforms was below 0.00001.
- All four Dopesheet range workflows also passed against the packaged Windows executable, including the duck project. The packaged app traced 22 vertices on `nuoc.json`, exported its Unity bundle and reopened the saved project with the chosen export settings. The portable launcher opened the same source file. The executable size, hash and import result are recorded in `work/release-0.28.25.json`.

## Limits that remain

- Previewing a mix of several animations during playback is still missing.
- If the selected range is longer than the visible part of the timeline, one handle is off screen: scroll to it, or use **Retime** and type the frames.
- A range edit moves only the selected keys. Unselected keys inside the range stay where they are, and the edit is rejected if a selected key would land on one of them in the same track.
