# Skins (placeholders) and the D key

Date: 2026-11-05. Scope: Bonework only. Not committed or packaged yet.

## Skins

Spine keeps a skin's images in **skin placeholders**: each attachment key of a slot can have its own attachment in each skin, and a skin that has none falls back to the default skin's. Bonework already stored skins this way. The only way to give a skin its own image was a "Replace active image in this skin…" button, and the "+" that creates a skin was easy to miss.

- **Creating a skin:** a **+** (New skin) now sits in the Skins heading of the sidebar, and another in the slot panel's Skins section. The one in the toolbar stays.
- **Skins grid in the slot panel:** one row per attachment key of the slot and one column per skin.
  - A filled dot means that skin has its own attachment for the key. An empty dot means it uses the default skin's (or has nothing, in the default column).
  - Clicking a column name views that skin. Clicking a dot views that skin and picks the key.
- **Tools for the viewed skin** (not the default) and the picked key:
  - **Set image…** picks a PNG for this skin.
  - **Copy default** copies the default attachment into the skin, so it can be changed on its own (for example a mesh or region transform).
  - **Remove** deletes the skin's own attachment, so the key falls back to the default. The same reference checks as deleting an attachment apply.
- **Adding a key that only one skin has:** view the skin, select the slot, then Add PNGs. This already worked and is unchanged.
- Core: `src/core/skin-placeholders.ts` (`slotSkinPlaceholders`, `copyAttachmentToSkin`).

## D plays and stops

With the pointer over the Dopesheet or Graph (or focus inside them), **D** plays or stops the animation, as Enter already did. Over the canvas, D does nothing. The play button's tooltip says so.

## Verification

- `tests/core/skin-placeholders.test.ts`:
  - key and skin listing;
  - copying gives an independent attachment and leaves the source document unchanged;
  - errors for a duplicate key, the same skin, and a missing key.
- `e2e/skin-placeholders.spec.ts`, on the real app:
  - New skin from the grid;
  - Copy default, then Remove;
  - Set image through the stubbed file dialog;
  - Save, checking the skin's own image and that the default is unchanged;
  - D toggling play and pause over the Dopesheet and the Graph, and doing nothing over the canvas.
- Typecheck clean, 548 unit tests passed. Full Playwright run: 85 passed, 4 skipped, 0 failed.
- The grid screenshot was inspected.

## Right-hand panels: tested end to end, then made compact

- `e2e/right-panel-tour.spec.ts` drives the panels on the real app. After each step it saves and recomputes the pose from the saved file:
  - IK: a two-bone chain reaches its target; mix 0 straightens it; bend flips the elbow; moving the target drags the chain; a keyed mix of 0.5 lands in between.
  - Transform constraint: the follower copies the driver's world position and rotation.
  - Path constraint: the rider moves onto a new path slot.
  - Clipping, bounding box, events, draw order (and its key), and animation create / rename / duplicate / delete.
- The IK, Transform constraint, Path constraint, Events and Polygon panels now match the rest of the UI:
  - creation is a single row (selects plus a **+** icon);
  - each constraint heading has a key diamond (while animating) or a delete icon;
  - numbers sit in a two-column grid with short labels;
  - options are toggle chips (Bend +, Compress, Stretch, Uniform, Local, Relative);
  - transform offsets are folded under "Offset";
  - path slots are created with icons.
  - Accessible names are unchanged.
- Fixed a horizontal scrollbar in the sidebar caused by grid columns that would not shrink.
- Full Playwright run: 87 passed, 4 skipped, 0 failed. 548 unit tests passed. Typecheck clean.
