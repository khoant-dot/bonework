# Bonework — Cross-Agent Handoff State

## 0.28.40 — 2026-12-22 (+07), released

Tag `v0.28.40`, GitHub release with `Bonework-0.28.40-portable.exe` (131,843,413 bytes, SHA256
`2EB93D891B99291D215A5D6F27BA330751DCFE086AC591EC47D2196C3688E2ED`); both smoke scripts passed on it.

- Draw Order rows are dragged to a new place (`Sidebar.tsx`; a line shows the drop place). In Setup a drop changes
  the setup order, while animating it keys the draw order at the current frame; one undo step. The up / down
  buttons stay. Core: `moveInOrder`, `dropIndex`, `moveSlotToSetupIndex` in `src/core/edit-attachments.ts`.
- A row names its slot, so renaming an attachment in the Tree seemed to have no effect there. The row now also
  shows the attachment the slot draws when its name differs from the slot's, and has the slot icon.
- Tests: `tests/core/draw-order-move.test.ts` (3), `e2e/draw-order-drag.spec.ts` (2), each seen failing first.
  Typecheck clean, 741 unit tests passed, 9 e2e specs around the right column: 30 passed. Full e2e suite not run.

## 0.28.39 — 2026-12-22 (+07), released

Released when the user asked for it, after testing the EXE: one commit on `main` after the 0.28.35 commit, tag
`v0.28.39`, and a GitHub release with `Bonework-0.28.39-portable.exe` (131,842,192 bytes, SHA256
`6A29A845C81FE47C8F1581DC63C24DA671E5A63378D84D35D64F698903F8753C`) and notes in English and Vietnamese. The tag
starts the macOS workflow, which attaches the DMG and ZIP files. The EXE was built from these sources with
`npm run dist:win:release` (`dist/` is not in git).
The numbers 0.28.36 to 0.28.38 were local builds only (parts 1 to 5; part 6 without the filling project tree;
part 6 complete) and do not exist on GitHub.
How the user works on this project: a change, a new patch number, the EXE, both smoke scripts, then the user
tests the EXE; git only when the user asks. `dist/` keeps only the newest EXE: once a new build has passed its
smoke scripts the older EXE files are deleted (the user's standing request of 2026-12-22), except one that is
running.
`scripts/smoke-portable.ps1` reads `work/smoke-export-<version>.json`, so run `smoke-export-package.mjs` first.
Right after a build the first start of the packaged app can be slow: with another Bonework open it took 6.5 s
to show the project (1.5 s on the next start), and the export smoke gives up on the window title after 5 s.
That failure is the timeout, not the app: run the script again. Both smoke scripts leave a Bonework that they
did not start alone (checked with a second instance started by hand).
A release is the commit, the push to `main`, the tag and the GitHub release with notes in English and
Vietnamese. A source change needs a new build and both smoke scripts again.

### 1. The two Spine limits of 0.28.35 are fixed
- **Bind order of weighted meshes.** A `.spine` save keeps the order in which bones are bound, and a bone that is
  bound without any weight. The reader passes it on as `skeleton.bonework.bindings` in the JSON it returns;
  `readSpineJson` turns names into ids (`doc.extras.bindings`); the save turns them back and also hands the
  writer the weights as the file stores them (`storedWeights`). For a bone a vertex does not name, Spine stores
  a position that depends on the history of the project and cannot be recomputed, so the writer keeps the stored
  value for a vertex that was not changed, and writes the vertex's setup position (plain bone transforms) only
  for a changed vertex or a newly bound bone. Code: `spine38Bindings` in `src/main/spine-native-38.ts`,
  `buildVerticesInfo` in `src/main/spine-native-38-write.ts`, `src/main/spine-save.ts`.
- **Export switch.** Bonework's own export leaves out the skins, animations and attachments that Spine keeps
  out (`withoutNotExported` in `src/core/spine-project-data.ts`, called first in `exportSkeleton`), and a rename
  in Bonework keeps the switch (`doc.extras.notExported` holds ids; `renameAttachmentRefs`).
- Checked: real saves of copies of the 21 Spine examples: 505 of 505 weighted attachments keep the same bones in
  the same order and every stored weight and position (was 393); the 71 studio projects: 16 of 16. Spine 3.8.75
  exports the saved copy of mix-and-match-pro and the original to the same attachments, triangles included.
- Left open: deform keys of a hidden attachment are left out of the export by inference from the runtime, not
  compared with a Spine export; an attachment key in an animation that names a hidden attachment is exported as
  it is; a bone renamed in Bonework keeps its place in the bind order but gets a computed stored position.

### 2. Constraints: click a bone instead of looking for its name
- New: `src/ui/BonePick.tsx` (pick request, `PickButton`, `BoneChips`), pick mode in `Viewport` (banner, ring
  and name on the bone under the pointer, excluded bones marked), state in `App` (`bonePick`, `pickBone`,
  `chooseBone`; Esc cancels; a click on a bone in the tree answers a pick too).
- The Constraints folder has three buttons, `+ IK`, `+ Transform`, `+ Path` (aria-labels `New IK constraint`
  and so on), in place of the type list and New. With a bone selected a new IK or transform constraint waits at
  once for a click on its target; without one the first click chooses the bone. For IK a click on empty space
  makes a target bone there (`addIkConstraintAt` in `src/core/edit-ik.ts`, one undo step). Two selected bones
  that are parent and child start a two-bone chain. The lists by name are still there.
- An open constraint shows its bones as chips (click selects the bone) and its target with a pick button; the
  transform target can now be changed (`changeTransformConstraint` takes `targetId`).
- The list numbers the constraints in the order they apply, shows the kind as an icon and offers its search box
  from four constraints on. Help texts (`HelpWindow`) describe the new flow.
- e2e: `newConstraint` in `e2e/fixtures.ts` presses the new buttons; `ui-readability.spec.ts` builds four
  constraints because of the search box.

### 3. The dopesheet follows the work
- Selecting a bone or slot, or editing a timeline outside the dopesheet (viewport, properties, a constraint
  panel, undo of one bone) scrolls its rows into view; rows that already show leave the view alone, and so do
  actions in the dopesheet itself. Rules and tests: `src/ui/dopesheet-follow.ts`,
  `tests/ui/dopesheet-follow.test.ts`; wiring in `src/ui/Dopesheet.tsx`. Each track carries `source`, the
  timeline it was read from, and a changed object identity marks an edited row.
- Rows are exactly 24px now (`.dopesheet .dopesheet-row`, border included). Before, a 1px border on a scaled
  display made a row 23.57px while the code counted 24.

### 4. Dopesheet zoom, red hidden keys, the Tree eye while animating
- **Zoom.** The width of a frame is a state of the dopesheet (2 to 56px, 14 by default, kept when another
  animation opens). Ctrl or Alt + wheel anywhere, or the plain wheel over the frame ruler, zooms around the
  pointer; the plain wheel over the rows still scrolls them. Three toolbar buttons: `Zoom dopesheet out`,
  `Zoom dopesheet in`, `Fit dopesheet to keys`. The ruler numbers and the grid follow the zoom. Rules and tests:
  `src/ui/dopesheet-zoom.ts`, `tests/ui/dopesheet-zoom.test.ts`.
- **Red.** An attachment key that hides the image (`name: null`) has class `hides` and is red, and the Hidden
  stretch after it is red too (`src/ui/dopesheet.css`).
- **Tree eye.** In Animate every attachment keeps its eye. It shows what the slot draws at the playhead, and a
  click keys the slot at that frame: this image, or hidden when it is the drawn one (`toggleAttachmentVisible`
  in `App`, `shownBySlot` / `keyedBySlot` from `Sidebar` to `BoneTree`). The selection does not change; the
  dopesheet follows to the slot's attachment row. A dot marks the image keyed at the playhead; the eye is red
  when the slot is keyed hidden there. `e2e/slot-tree.spec.ts` was rewritten for this (before, the eye was a
  setup-only control and the test said so).

### 5. Keyboard: Left / Right to the next key, Alt + arrow to move keys, Tab for Setup / Animate
All three are in the window key handler of `App` (`onKeyRef`), after the text-field check.
- **Left / Right** (Animate): the playhead goes to the nearest key on that side, over every key of the animation
  (the dots of the `All keys` row), and playback stops. No key on that side: nothing happens. Rule and tests:
  `src/ui/key-step.ts`, `tests/ui/key-step.test.ts`.
- **Alt + Left / Right** (Animate, keys selected in the Dopesheet): the selected keys move one frame, with the
  same function as a key drag (`moveSelectedTimelineKeys`), one undo step for each press. The request could be
  read as either of these two, so both exist; the plain arrows have the reading that looked more likely.
- A field, a slider, a radio and a list keep their arrows (`usesArrowKeys` in `src/ui/input.ts`), and so does
  anything inside a dialog.
- **Tab**: the same as the Setup / Animate button (`toggleMode`). A text field keeps Tab (it still commits and
  goes to the next field, which many e2e tests use), and so does a dialog; Shift + Tab is untouched. Elsewhere
  Tab no longer moves the keyboard focus: that is the price of the shortcut.
- The switch now comes back to the animation and the frame that Animate was left at (`lastAnimate`, written in
  `selectAnimation`); before, it always opened the first animation at frame 0.
- `e2e/timeline-shortcuts.spec.ts` covers the three. With the two handlers switched off it fails 3 of 3.

### 6. Slot panel without the name rows; no empty panel for a bone
- The slot panel (`SlotPanel`) no longer has the two name rows (slot name with rename / duplicate / delete,
  attachment name with rename / delete). The user found them redundant with the Tree.
- Nothing was lost: a name changes in the Tree (F2 or a double click, as before), and `SlotActions` is now a
  group of icon buttons in the Tree heading row, where `BoneActions` already was. It follows the Tree selection:
  a slot gives `Duplicate slot` and `Delete slot`; an attachment picked in the Tree gives `Delete attachment`
  (disabled when a skin that is not being edited owns it). Before, `Delete attachment` acted on the attachment
  the panel edited, which in Animate is the drawn one and not the picked one. Confirmations are modal dialogs
  (`Confirm slot deletion`, `Confirm attachment deletion`), as for a bone. While a slot is selected the bone
  actions of its bone are not shown.
- `Add clipping` and `Add bounding box` moved from the `Polygons` row of the properties panel to the Tree
  heading row (group `Add polygon`; Setup, a bone selected, no slot selected: the same condition as before).
- With no slot selected the slot section draws nothing: no `Slot & attachment` heading, no `Select a slot`.
  The properties section and its splitter are not rendered at all then (`showProperties` in `Sidebar`), unless
  the easing panel of one selected key has to be shown.
- The project tree then fills the rest of the right column (class `fill`), so a long Draw Order list shows as
  many rows as fit. The first version left that space empty to keep the layout still, and the user asked for
  the space. When a slot is picked the panel comes back and the tree gets shorter; a layout effect scrolls the
  picked Draw Order row into view so that it does not end up hidden.
- `e2e/structure-management.spec.ts` was rewritten for this and failed before the change on the first new
  assertion (the properties region still existed for a bone).

### 7. A skin from a folder of PNGs (top bar), and new images drawn at once
The user understood skins after an explanation, said that one image at a time is fine for a few and asked for a
bulk way: one button in the top bar that takes a folder.
- Top bar, after the skin box and `+`: `Skin images from folder…` (icon `skinFolder`). It opens a folder dialog
  (`imageFolderDialog`, channel `dialog:image-folder`, new in `shared/api.ts`, `preload.ts`, `main.ts`), lists
  the PNGs below the folder and gives the skin being viewed its own attachment for every image whose name
  matches. While the default skin is viewed the folder becomes a new skin called like the folder, because the
  default skin holds what every skin falls back to. One undo step; a notice says how many images were set and
  lists the PNGs that matched nothing; a folder with no match changes nothing and says so.
- `src/core/skin-folder.ts`: `matchSkinFolder` (which file goes to which slot and key), `applySkinFolder`,
  `imagesNoLongerDrawn`, `addSkinNamedAfter`. Matching compares the end of the path without letter case: the
  file name must equal the last part of the image name or of the key, and folders before it decide between
  images that share a file name. A file goes only to the attachments it fits best. The PNG is stored as
  `<skin name>/<path below the folder>`, never under a name that another attachment draws (letter case
  ignored, because image files are case-insensitive on Windows).
- What the skin gets: a region is a copy of the original (place, rotation, scale, colour) with the new image
  and its pixel size. A mesh of another skin becomes a linked mesh of it (deform inherited), so vertices,
  weights and deform keys are shared; a mesh the skin already owns keeps its own vertices and only changes
  image. The original is the skin's own attachment, else the default skin's, else the first other skin's.
  Images that the replaced attachments drew and nothing draws any more are dropped from the project.
- Bug found on the way, older than this work: the viewport drew in a layout effect and uploaded textures in a
  passive effect, so an edit that brought new images (`Add PNGs…`, `Set image`, this import) was drawn before
  its textures existed, as magenta "missing image" boxes that stayed until something else redrew. The renderer
  and its textures are now set up in layout effects declared before the drawing one (`Viewport.tsx`).
  `e2e/skin-folder.spec.ts` checks the pixels: 352,216 placeholder pixels before the fix, none after.
- Help: the skins topic's tip describes the button (topics keep four steps).
- Tests: `tests/core/skin-folder.test.ts` (9), `e2e/skin-folder.spec.ts` (2), each seen failing first.
- Not covered: a file that fits two different images equally (a lone `left.png` for `arm/left` and `leg/left`)
  goes to both; image names are not matched by anything but the name (no prefix or suffix rules).

### Verified on these sources (2026-12-22)
- Packaged 0.28.39: `scripts/smoke-export-package.mjs` passed (supplied JSON imported, 22 vertices traced, Unity
  bundle exported, settings saved and read back) and `scripts/smoke-portable.ps1` passed (the portable EXE
  opened the supplied JSON). Nobody has used the new features by hand in the packaged app yet.
- `npm run typecheck`: clean. `npx vitest run --maxWorkers=4`: 101 files passed, 4 skipped; 738 tests passed,
  6 skipped (after part 7).
- Built app driven with Playwright (scratch scripts, not in the repo): IK target by a click on a bone in the
  viewport, transform target by a click in the tree, Esc, IK onto empty space, target change and undo; dopesheet
  jump on tree selection, on a property edit after scrolling away, on a viewport drag, and no movement when a
  key is dragged in the dopesheet; zoom by the buttons, by Ctrl + wheel (the key under the pointer stays), by
  the wheel over the ruler, Fit, a key drag at another zoom, and the Tree eye keying a hidden key.
- e2e, only the 14 specs that touch constraints and the dopesheet (advanced-ik-graph, animation-ui, closed-path,
  dopesheet-multiselect, dopesheet-retime, edit-path, events-constraints, graph-multiselect, ik-deform,
  path-deform, path-topology, project-tree-help, right-panel-tour, ui-readability): 27 passed, 1 skipped (the
  dopesheet-retime test that needs a studio file outside the repo). This run was before part 4.
- e2e after part 4, the 13 specs that use the dopesheet or the Tree eye (animation-ui, dopesheet-multiselect,
  dopesheet-retime, graph-clipboard, interaction-upgrade, mix-preview, project-tree-help, skin-placeholders,
  slot-tree, two-color-tint, ui-readability, ui-redesign, workspace-controls): 35 passed, 2 skipped (both need
  a studio file outside the repo), 1 failed: the guide test wants four steps in every help topic and the
  dopesheet topic had six. The new help text moved into the tip; `project-tree-help.spec.ts` then passed 5 of 5.
  Every help topic must keep exactly four steps.
- e2e after part 5, the 21 specs that press Tab or an arrow key or use the mode switch (the new
  `timeline-shortcuts` among them): 41 passed, 2 skipped (they need a studio file outside the repo), 0 failed.
- e2e after part 6, the 11 specs that touch the slot panel, the Tree heading actions or the polygon buttons
  (edit-bones, mesh-weights, nuoc-mesh, project-tree-help, right-panel-tour, slot-tree, structure-management,
  ui-readability, skin-placeholders, polygon, timeline-shortcuts): 32 passed, 1 skipped, 0 failed. Unit suite
  and typecheck were run again after part 6 with the same result as above.
- After the filling project tree: structure-management, project-tree-help, right-panel-tour, slot-tree,
  ui-readability, skin-placeholders: 18 passed, 0 failed; unit suite and typecheck unchanged.
- e2e after part 7, the 10 specs around the viewport, skins, help and the top bar (skin-folder,
  skin-placeholders, edit-bones, ghosting, mix-preview, project-tree-help, ui-readability,
  structure-management, slot-tree, timeline-shortcuts): 35 passed, 1 skipped, 0 failed.
- Part 7 in the built app (scratch script): the supplied sample project with a folder of recoloured copies of
  its images: 3 images set, 6 PNGs listed as unmatched (the rig draws 3 of the 8 images), the recoloured art
  drawn in place at once, default skin unchanged, 210 ms. The same run against the packaged
  `dist/win-unpacked/Bonework.exe` of 0.28.39 gave the same result.

Not done: the full e2e suite, the 72-project Spine batch, QA by hand in the packaged app, a rig with meshes
and several skins through the folder import (the linked-mesh path is covered by unit tests only).

## Takeover by Claude Code — 2026-12-21 (+07), version 0.28.35

Released as `v0.28.35` on 2026-12-21 at the user's request: one commit on `main`, the Windows EXE attached to
the GitHub release, macOS DMG/ZIP attached by the tag-triggered workflow `build-mac.yml` (check the release page
for them). The sections below this one describe 0.28.34 and are older.

### What 0.28.35 is (started by Antigravity, continued by Codex, finished here)
1. The native `.spine` reader opens the projects that failed without Spine installed (the project the user
   reported is one of them). 0.28.34 opened 58 of the 71 studio projects tried; 0.28.35 opens 71 of 71.
2. Ctrl+S on an opened `.spine` saves into that `.spine` (`src/main/spine-save.ts`,
   `src/main/spine-native-38-write.ts`); Save As offers `.spine` or `.bonework`. The first save keeps a `.bak`.
3. Atlas export packs tightly (`src/io/pack.ts`): total page area over the 71 studio projects went from
   9,302,342 to 7,469,258 px (for example 231x446 -> 260x246 and 155x351 -> 216x202).
4. Project-tree items and constraints can be deleted (`src/ui/TreeDeleteButton.tsx`, `Sidebar`, `SkinLayers`,
   `ConstraintManager`).

### Build
- `dist/Bonework-0.28.35-portable.exe` (`npm run dist:win:release`, 2026-12-21): 131,829,258 bytes,
  SHA256 `4F2B92121C61288563C48287B24127E186909AE6D0B40754F4726221D7EA782F`.
- `scripts/smoke-export-package.mjs`: imported the supplied JSON, traced 22 vertices, exported the Unity bundle,
  saved and reopened the settings.
- `scripts/smoke-portable.ps1`: the portable EXE opened the supplied JSON, and also a copy of the `.spine`
  project the user reported as failing (the window title shows the project name in both runs).
- `dist/Bonework-0.28.34-portable.exe` was removed per the repo policy; the same file (same SHA256) is attached
  to release `v0.28.34`.

### Verified on the final sources (2026-12-21)
- `npm run typecheck`: clean.
- `npx vitest run --maxWorkers=4`: 96 files passed, 4 skipped; 690 tests passed, 6 skipped
  (`tests/main/spine-native-38.test.ts`: 43 tests).
- The repo reader opens 71 of 71 studio projects and each loads into a document (`readSpineJson`).

### Verified earlier in this takeover, NOT re-run on the final sources
The user stopped the wide re-test. These ran before the last reader/writer changes (skin
flags, weights, names, Export switches, floats, constraint skins, 3.8.55 layout):
- Full e2e suite: 128 passed.
- 72 projects (71 studio + the multi-skeleton fixture in `work/`), each saved in place by Bonework without edits:
  Spine 3.8.75 opened and exported 72 of 72.
- 21 official examples re-saved by Spine 3.8.75, then saved by Bonework: Spine opened and exported 21 of 21.
  By meaning 20 equal Spine's export of the originals; mix-and-match-pro differed in a skin-bound transform
  constraint that no skin lists (fixed afterwards with `constraintSkins`, not re-checked with Spine).
- Reader vs Spine's own JSON export on those 21: 15 the same, 5 differ only in the order constraints are
  listed, spinosaurus keeps its non-exported background on purpose.

Not done at all: packaged-app QA by hand (edit, Ctrl+S, reopen in Spine; delete and undo in the project tree),
a save batch on the original 3.8.55 examples, the user's backup projects.

### Bugs found and fixed here, each test-first with a project that Spine 3.8.75 itself wrote
In-place save rewrote the images path; bounds array length made Spine reject files; unweighted mesh positions;
bone shear tags; deform keys over 128 floats; draw-order keys (class 0x27); selected skin (Skeleton 0x21); IK
constraint fields (a save turned bendPositive into stretch); IK key compress/stretch swapped; path
rotateMode/spacingMode swapped; skin flag of constraints (own skins list, tag 0x16; bones never get the flag); a
skin constraint that no skin lists keeps its skins on save (`constraintSkins`); weighted meshes (every non-zero
weight kept, also negative and tiny ones; bones of a vertex keep their order; deform mapped per vertex bone);
attachment name and image path kept apart; Export switch of attachments (base tag 0x05), skins (0x04) and
animations (0x05) kept on save (`notExported`); floats read as the shortest decimal that is the same 32-bit
float (`shortestFloat32` in `src/io/numbers.ts`), so unedited values are saved bit for bit; projects in the
layout Spine 3.8.55 saves (first byte 0x10: one flag byte less after the version) now open.

Files touched in this takeover: `src/main/spine-native-38.ts`, `src/main/spine-native-38-write.ts`,
`src/main/spine-save.ts`, `src/io/numbers.ts`, `tests/main/spine-native-38.test.ts`, `tests/io/numbers.test.ts`,
`HANDOFF.md`. The other modified files are Antigravity's and Codex's part of 0.28.35.

### Known limits
(The Export switch limit and the bind-order limit of weighted meshes that stood here are fixed after 0.28.35: see
the section at the top.)
- A default-skin attachment with both a name other than its key and an image path loses that name (a Spine
  project cannot hold it either: Spine renames it on import).
- Triangle order inside one bone group is not stable in Spine itself: Spine sorts the triangles of a weighted
  mesh by the bone that weighs most (last bound bone first) and reverses each group every time it loads a
  project. A Bonework save keeps the stored order, so Spine exports the same order before and after it. One mesh
  (hero-pro `head`) is exported by Spine in stored order and reversed after a Bonework save; the cause was not
  found (ruled out: the -0 weight, mesh fields 0x09/0x12/0x13, per-bone coordinates, the array after the weights).
- Saving a 3.8.55-layout project in place writes the 3.8.75 layout, as Spine 3.8.75 itself would.
- Colours pass through 8-bit hex.
- Spine CLI: never run two jobs at once (the e2e suite uses `SPINE_EXE` too). A failed start deletes
  `~/Spine/updates/3.8.75`; copy it back from `<Spine install>/Spine/updates/3.8.75`.
- `Spine -i x.spine -o y.spine -r` is not a faithful re-save: it empties the images path and drops the
  constraint lists of the skins.

### Next
1. If wanted: re-run the e2e suite and the 72-project Spine batch on the final sources; packaged-app QA by hand.
2. Done after 0.28.35 (see the top section): bind order of weighted meshes, Export switch in Bonework's export.


> **Last updated:** 2026-12-19 16:05 (+07) by **Gemini / Antigravity**
> **Repo:** `C:\Users\LENOVO\Documents\Skills\bonework` (`origin/main` = [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework), Public)

## Current Status

- **GitHub Remote & Release:** [`https://github.com/khoant-dot/bonework`](https://github.com/khoant-dot/bonework) (Public, collaborator `sthuww` invited/accepted, `origin` -> `main`, latest release [`v0.28.34`](https://github.com/khoant-dot/bonework/releases/tag/v0.28.34) with **Windows x64** portable EXE + **macOS `arm64` (M1–M5) & `x64`** ad-hoc signed DMG/ZIP builds)
- **Automated macOS CI:** [`.github/workflows/build-mac.yml`](./.github/workflows/build-mac.yml) + [`scripts/after-pack-mac.cjs`](./scripts/after-pack-mac.cjs) (ad-hoc signs `Bonework.app` + `ffmpeg` and verifies with `codesign --verify --deep --strict`).
- **Latest shipped & verified portable EXE (ONLY EXE kept in `dist/`):** [`dist/Bonework-0.28.34-portable.exe`](./dist/Bonework-0.28.34-portable.exe)
  - Compressed release build (`npm run dist:win:release`): `131,814,463` bytes (125.7 MB) · SHA256: `EF60018E2AB572BACA9D2349C3C54DBE44B8EFA61C3554C41B4167CEC3BD1DD6`
  - Previous portable EXE (`0.28.33`) removed per user policy; keep only the latest verified EXE in `dist/` and test fixtures in `work/`.
- **Active version in `package.json`:** `0.28.34`
- **Status:** **Complete & verified** — ready for `0.28.35`.

## What Shipped in `0.28.34` (Native Zero-CLI `.spine` 3.8 Reader, Bonework MCP Server, Smooth Delaunay Hair Meshing & Blender-Style Multi-Bone Rotation)

- **Native `.spine` 3.8 Project Reader — Zero Spine CLI Required (`src/main/spine-native-38.ts`, `src/main/main.ts`, `tests/main/spine-native-38.test.ts`, `e2e/native-spine.spec.ts`):**
  - Pure-TypeScript raw-DEFLATE + Kryo `TaggedFieldSerializer` reader parses Spine 3.8 `.spine` workspace files directly in ~15–60 ms on macOS (M1–M5 / Intel) and Windows without requiring Spine installed.
  - Full coverage of bones (setup pose + `TransformMode`), slots (`blend`, `twoColor`), multi-skin folder hierarchies (`hair-back/1`, `eye/2`), all attachment types (`Region`, `Mesh`, `LinkedMesh`, `Clipping`, `Path`, `BoundingBox`, `Point`), constraints (`IK`, `Transform`, `Path`), all 13 animation timeline channels (`rotate`, `translate`, `scale`, `shear`, `attachment`, `color`/`twoColor`, `drawOrder`, `events`, `ik`, `transform`, `path`, weighted & unweighted `deform`), and case-insensitive `Images/` / `images/` folder resolution. Automatically falls back to Spine CLI only when opening newer major Spine 4.x files.
- **Bonework MCP Server (`src/mcp/server.ts`, `electron.vite.config.ts`, `package.json`):**
  - Zero-dependency Node stdio JSON-RPC 2.0 MCP server (`npm run mcp` / `out/main/mcp.js`) exposing 11 tools (`bonework_create_project`, `bonework_inspect_project`, `bonework_import_spine`, `bonework_add_bone`, `bonework_import_image`, `bonework_trace_and_mesh`, `bonework_auto_weight`, `bonework_add_animation`, `bonework_key_bone`, `bonework_export_spine38`, `bonework_validate`).
- **Smooth Delaunay Mesh Grid, Chain Weights & WebGL2 Trilinear Mipmaps (`src/core/edit-mesh.ts`, `src/core/mesh-authoring.ts`, `src/core/mesh-weights.ts`, `src/render/gl-renderer.ts`):**
  - Full-convergence constrained Lawson `delaunayOptimize`, `populateMeshGrid` (perimeter hull subdivision + staggered interior grid), `autoWeightChainMesh` (arc-length Gaussian chain skinning), and WebGL2 trilinear mipmaps (`LINEAR_MIPMAP_LINEAR`) eliminating pixelation and jagged edge slivers on deep bends.
- **Multi-Bone `Shift+Click` Selection & Blender-Style Individual Rotation (`src/core/rotate-bone.ts`, `src/ui/App.tsx`, `src/ui/Viewport.tsx`, `src/ui/BoneTree.tsx`, `src/ui/editor-workspace.css`, `tests/core/rotate-bone.test.ts`):**
  - `Shift+Click` / `Ctrl+Click` multi-select works across all tools (`select`, `rotate`, `scale`, `shear`), preserves active tool across animation switches, and adds **`individual`** (`◎` Individual Origins — curls selected hair/chain bones simultaneously around their own pivots) vs **`active`** (`⊙` Active Pivot) rotation modes plus multi-bone `K` / `◆ Key`.

## Verification Summary (`0.28.34`)

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass (0 errors) |
| `npm run test` (`vitest run`) | **646 passed**, 6 optional skipped (96 files) |
| `npx playwright test e2e/native-spine.spec.ts` | **3 passed** (including zero-CLI `.spine` 3.8 direct open) |
| `npm run dist:win:release` | Built `dist/Bonework-0.28.34-portable.exe` |

## Release History (Quick Reference)

- `0.28.14–0.28.25`: Picking, Setup/Mesh toolbar, UI readability, Export dialog + Unity check, Alpha Trace, Project folders + 13 Vietnamese guides, Ordered skin pins, Dopesheet range stretch/reverse.
- `0.28.26`: Spine 3.8-aligned **Mix preview** (Crossfade & Layer) + cross-agent handoff docs (`AGENTS.md` / `CLAUDE.md` / `GEMINI.md` / `HANDOFF.md`).
- `0.28.27`: **Ghosting / Onion skinning** in Animate.
- `0.28.28`: Spine 3.8 **Two-Color Tint (Tint black / dark color)** authoring, keying, Dopesheet, Mix Preview, and premultiplied WebGL2 rendering.
- `0.28.29`: Closed-form Spine 3.8 **2-bone IK solver** (`< 5e-7`) + **deformed path** Spine 3.8 runtime verification.
- `0.28.30`: **Multi-Track & Additive Mix Preview** (`MixBlend.add` + `T0`–`T5` stacked tracks, `< 1.98e-6` vs Spine 3.8 `AnimationState`).
- `0.28.31`: **Graph curve editing for `twoColor` timelines** (7 light/dark channels, Bézier/stepped handles, Sidebar `CurvePanel`) + GitHub Public repo + automated macOS CI.
- `0.28.32`: **Inline & `F2` rename** for bones, slots & image attachments in Setup + Animate + macOS `Spine.app` picker & ad-hoc codesigning.
- `0.28.33`: **60 FPS playback perf**, **Setup image/slot move & reparenting**, **drag-from-anywhere** (`V/C/X/Z`), **resizable Spine workspace + 3-button tree filters**, and **Spine 4.x-style Welcome screen**.
- `0.28.40`: Draw Order rows dragged to a new place; rows also show the attachment name when it differs from the slot's.
- `0.28.39` (0.28.36 to 0.28.38 were local builds): bind order and Export switch of Spine projects kept, constraints set by a click on a bone, dopesheet follow + zoom + red hidden keys, Tree eye keys visibility, Left / Right / Tab shortcuts, slot panel without name rows, project tree fills the column, a skin from a folder of PNGs.
- `0.28.35`: Save into `.spine`, wider native `.spine` reading, tight atlas packing, delete in the project tree.
- `0.28.34`: **Native zero-CLI `.spine` 3.8 reader**, **Bonework MCP server** (11 tools), **smooth Delaunay hair mesh grid + chain weights + WebGL2 mipmaps**, and **Blender-style Individual Origins multi-bone rotation**.

## Prioritized Next Backlog (`0.28.34+`)

1. **Direct `.skel` (Spine 3.8 binary runtime) import** — open `.skel` + `.atlas` + `.png` bundles directly without needing Spine Pro CLI.
2. **Audio playback preview for Event audio metadata** — load & play attached WAV/MP3/OGG event audio clips during Animate playback (volume, balance, mute toggle, loop restart, speed-aware triggering).
3. **Non-constant-speed path constraint parity** — match Spine 3.8 `constantSpeed: false` curves in `src/core/path-constraint.ts`.
4. **Loop range (start/end playback bounds)** — Dopesheet loop-start/loop-end handles for focused loop inspection.
