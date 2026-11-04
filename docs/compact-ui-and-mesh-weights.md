# Compact UI and mesh weights

Date: 2026-11-04. Scope: Bonework only. Shipped in 0.28.11. Artifact: `dist/Bonework-0.28.11-portable.exe`, 459898893 bytes, SHA256 `A6CCDE93850F3FD6604E8EC7AA7CF4170446FCF62BF55E38B177D7F45E058EA5` (unsigned). Release record: `work/release-0.28.11.json`.

## Less text, more icons (Spine-like)

- **Top bar:** one row of icon buttons (New, Open, Save, Export, Add PNGs, Undo, Redo, View, Window). The skin picker and "+ Skin" moved into the same row, so the second toolbar row is gone. Every icon has a tooltip and keeps its old accessible name.
- **Tool rail and playback:** SVG icons instead of Unicode glyphs and "Prev"/"Next" text.
- **Transform:** one row per channel (Rotate, Translate, Scale, Shear, Length), with the fields side by side. While animating, each row ends in a key diamond that turns orange when keyed. These replace the "Key translate" text buttons.
- **Slot panel:** the slot name sits in the heading with a Setup/Animate tag. Image is one row. Tint, opacity and blend share one row. Slot and attachment names are inline fields with rename and delete icons; the "Rename / delete" disclosure is gone. Region fields are a two-column grid, and Convert to mesh is an icon in the Region heading.
- **Animation and skin actions:** a name field plus rename, duplicate and delete icons.
- **Removed help paragraphs:** the HUD drag hint, the empty-state texts in IK, Events and constraints (the count badge already says 0), the "Default holds shared attachments" line (now a tooltip), the "Add PNGs" hint and the Dopesheet usage hint (now a tooltip).

## Mesh editing and weights

- Core: `src/core/mesh-weights.ts` and `src/core/mesh-weight-math.ts`. Topology edits are in `src/core/edit-mesh.ts`.
- **Weights section:** lists the bones that weight the mesh, each with a colour and its share. Click a bone to paint it, use the trash icon to remove it, and use "+ Bone" to add one.
  - Bind: Auto weights from distance to each bone.
  - Auto (rebind), Smooth, Prune (under 5%, at most 4 bones per vertex), Unbind.
  - Brush with Add / Sub / Set, radius and strength. The canvas shows a heat map of the chosen bone's weight.
  - Per-vertex numbers are in a folded "Vertex" section.
  - Changing weights never moves a vertex in the setup pose.
- **Vertices:**
  - Weighted meshes can now be edited; a vertex keeps its weights when moved.
  - Double-click inside the mesh while editing to add an interior vertex. Its UV and weights are interpolated from the triangle under it.
  - Insert on the outline and delete any vertex, on any mesh, with the hole re-triangulated.
  - The panel shows vertex and triangle counts.
- **Limits:** weight and topology edits are refused while the mesh has deform keys (same rule as before). Adding a vertex exactly on an edge is refused. There is no Spine-style "swap" or per-bone weight locking yet.

## Verification

- `tests/core/mesh-weights.test.ts` has 6 tests covering:
  - interior vertex add and delete;
  - Auto weights by distance (hand-computed), with the shape preserved, export, and posing;
  - brush add / erase / replace;
  - smooth, prune, remove bone and unbind;
  - move, insert and delete on weighted meshes;
  - the deform-key guard.
- Typecheck clean; 547 unit tests passed.
- `e2e/mesh-weights.spec.ts` covers, on the real app:
  - binding two bones;
  - adding a vertex by double-click;
  - a Set stroke raising the arm weight above 0.95;
  - smooth and prune keeping weights normalized;
  - unbind.
- Full Playwright run: 83 passed, 4 skipped, 0 failed. Updated to the new UI: `skin-management` (tooltip instead of help text), `structure-management` (no disclosure to open) and `animation-ui` (no empty-state text).
- Screenshots of the toolbar, slot panel, weights panel and heat map were inspected.
