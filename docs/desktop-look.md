# Desktop look: no more "web page in a window"

Date: 2026-11-05. Scope: Bonework only. Not committed or packaged yet.

## Window

- **Frameless window:** the toolbar is now the title bar. You drag the window by it. Windows/Linux keep their own minimize / maximize / close buttons, drawn over the right end of the toolbar; macOS keeps its traffic lights. The fake "Bonework" strip above the toolbar is gone.
- **No browser shortcuts:**
  - Ctrl + / Ctrl − / Ctrl 0 no longer zoom the page.
  - In the packaged app, F5 / Ctrl R (reload) and Ctrl Shift I / F12 (developer tools) do nothing.
- Bug found while doing this: `setVisualZoomLevelLimits` throws synchronously in this Electron version, which stopped the window from opening the file given on the command line. The call is gone; pinch-zoom is off by default anyway.

## Controls and surfaces (`src/ui/desktop.css`, loaded after `app.css`)

- **No web-page behaviour:**
  - Nothing on the page can be selected except text fields.
  - The cursor stays an arrow everywhere; there are no hand cursors.
  - Images cannot be dragged out.
- **Controls:**
  - Thin dark scrollbars.
  - Flat buttons with no borders until hover.
  - Sunken 22 px text and number fields, without the browser's spin arrows.
  - Selects with a custom chevron.
  - One-pixel focus rings, shown only for keyboard use.
- **Surfaces:**
  - Panels are separated by dark edges and have small-caps headings.
  - The bottom editors have a native-style tab strip with an underline.
  - Dropdown menus look like OS menus (shadow, highlighted row).
- **Type:** dense, at 12 px in Segoe UI, with tabular numbers.

## Scrubbing number fields (`src/ui/scrub.ts`)

- Drag a field's label left or right to change its value, as in Spine, Maya or Blender. This works for the Transform rows (Rotate, Translate, Scale, Shear, Length) and for every short-label field (region, IK, constraints, events and others).
- One pixel is one step: 1, or 0.01 for 0–1 values. **Shift** is 10× faster and **Alt** 10× finer.
- Values are committed on release, so a drag is one undo step. A plain click on the label changes nothing.

## Fix found by the full test run

The bone delete confirmation dialog sat under the animation editors after the layout moved up, so its buttons could not be clicked. It now renders on the page body, above every panel.

## Verification

- `e2e/desktop-feel.spec.ts`:
  - the toolbar is the drag region;
  - the page cannot be selected;
  - dragging "Translate" 25 px adds 25;
  - with Shift, 3 px adds 30;
  - each drag undoes in one step;
  - a plain click changes nothing.
- `e2e/interaction-upgrade.spec.ts` now checks for the drag region instead of a 24 px title strip.
- Screenshots of Setup and Animate (Graph) were inspected.
- Typecheck clean, 548 unit tests passed. Full Playwright run: 88 passed, 4 skipped, 0 failed.

## Palette

The original palette was the Electron / VS Code look: blue-tinted greys with a cyan accent. It is now a neutral graphite with a muted steel-blue selection, closer to Spine, Blender or Maya.

- Every UI grey keeps its lightness but loses its blue tint.
- Cyan and sky accents become a calmer steel blue at the same lightness. For example, the selection `#255469` became `#2e4461` and the accent `#6dcdf1` became `#8aabd4`.
- Meaningful colours are unchanged: orange keys, red errors, the green Setup and amber Animate badges, and yellow warnings.
- The canvas keeps its Spine-like drawing colours: light-blue selected bones, yellow meshes and teal paths.
- The remap was done by script over `app.css` and `desktop.css`. Full Playwright run after it: 88 passed, 4 skipped, 0 failed.
