# Slots, images and attachments compared with Spine

Date: 2026-11-02. Scope: Bonework only. Shipped in 0.28.9.
Artifact: `dist/Bonework-0.28.9-portable.exe`, 459,825,284 bytes, SHA256 `67E8DEDDF84DA33168E36622CBFC993EA4772D7E9A90534D421A8914805140B4` (unsigned, default Electron icon). The packaged app reports 0.28.9 and passed a smoke run (`work/smoke-0289.mjs`); the portable EXE opened the fixture window. Release record: `work/release-0.28.9.json`.

How to read this: the "found in Bonework" column was checked by reading and searching the code in this change. The Spine side is described from Spine's published documentation as I know it; it was **not** re-checked against the installed 3.8.75 editor in this session (REA on the installed editor can do that if a point matters).

## What the Tree showed before

Only bones. Slots appeared in a separate "Draw order" list as plain text buttons, and a slot's attachments only in an "Image" dropdown. Editing an attachment meant making it the slot's drawn image, because "which attachment is edited" and "which attachment is drawn" were the same thing. Spine lists slots and attachments under their bone, gives every attachment type its own icon, and separates picking an attachment from the eye that draws it.

## What changed

- **Tree rows.** Each bone lists its child bones, then its slots; a slot lists its attachments. A slot row shows how many attachments it has. The slot toggle in the search row hides all slot and attachment rows; ⊞/⊟ expand and collapse everything; search matches bone, slot and attachment names.
- **Icons.** Bone, slot, image (region), mesh, linked mesh, clipping, bounding box, path, point and "other" each have their own shape and colour. The Draw order list now shows the slot icon and the icon of the attachment it draws. Rows have real accessible names (`Slot c`, `Mesh c2`) rather than reading as their text plus a count.
- **Pick versus show.** Clicking an attachment selects it for editing without changing what is drawn. The eye on its row (Setup mode) draws it in the setup pose, or clears the slot when it is already the drawn one. While animating, the eye is replaced by a static mark for the drawn attachment.
- **Numbers versus canvas.** A picked attachment that is not drawn can be edited by number (size, offset, weights, linked meshes, rename, delete, convert to mesh). Tools that act on the canvas (edit vertices, path points, polygon points, weight painting) wait until it is the drawn one, because the canvas always edits the drawn attachment; the panel says so.
- **Skin marker.** An attachment the viewed skin defines itself carries a small "skin" badge.
- The Tree no longer leaves free height unused when the Transform panel has nothing to show (for example while a slot is selected).

## Gaps found, not addressed here

| Spine behaviour | Found in Bonework |
|---|---|
| Slot dark colour (two-colour tint), editable and keyable | read and written in Spine JSON only; no UI, not drawn; two-colour timelines are preserved but not previewed |
| Attachment image path separate from its name | the region's image is `path ?? name` in the model, but the UI only ever sets the name |
| Hide a slot or attachment in the viewport without changing the document | absent |
| Move a slot to another bone; move an attachment to another slot | absent (`changeSlotSetup` cannot change a slot's bone) |
| An image list (Images panel) | images only enter through Add PNGs…; no list of project images |
| Click an image in the viewport to select its slot | no slot picking was found in the viewport code |
| Draw order edited by dragging in the Tree | up/down buttons in the Draw order list |
| Create a slot or an empty attachment directly in the Tree | slots come from Add PNGs…, path slots and polygon slots only |

## Verification

- 3 unit tests (`tests/core/slot-tree.test.ts`): attachment kinds including the fallback, slots per bone in setup order with the drawn attachment marked, and skin overrides.
- 2 Electron tests (`e2e/slot-tree.spec.ts`): icons per kind and counts, the lit eye on drawn attachments, picking a non-drawn mesh (image selector keeps showing the drawn one, canvas edit locked and hinted), the eye drawing it and unlocking, Undo/Redo, hiding through the eye, search by attachment name, the slot toggle, saving; and the eye being a static mark while animating. Screenshots were inspected; two layout problems that only the screenshots showed (slots pushing child bones out of the short Tree, and unused height) were fixed.
- Typecheck clean, 535 unit tests passed. Full Playwright run: 79 passed, 4 skipped, 0 failed.
