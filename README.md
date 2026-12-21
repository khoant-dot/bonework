# Bonework

Bonework is an experimental 2D skeletal animation editor. It opens and saves Spine 3.8 `.spine` project files natively (without needing Spine installed), opens Spine 3.6–3.8 skeleton JSON exports, falls back to an installed Spine CLI for newer `.spine` versions, and saves its own `.bonework` projects. It exports Spine 3.8 JSON with an atlas and PNG pages.

## Quick start

Use **Open**, drop a `.spine` file onto Bonework, or pass the path on the command line. Bonework reads Spine 3.8 directly, including adjacent `Images/` or `images/` folders. Opening newer projects may require the Spine CLI. For multiple skeletons, choose one to edit. Cancel or Escape keeps the current document.

- **Save** (Ctrl/Cmd+S) updates the open 3.8 project and keeps the first pre-save file as `<name>.spine.bak`. Bonework checks for external edits and verifies the skeleton structure and timeline counts before replacement. Native saving rebuilds the project in Spine 3.8.75 format, including other skeletons. Editor-only metadata can change. Use a copy first for production work.
- **Save As** (Ctrl/Cmd+Shift+S) offers `.spine` and `.bonework`. Choose `.bonework` to retain Bonework export settings and skin preview. Use a fresh folder to avoid collisions with unrelated images. Send the referenced image folders with the project.
- Use the trash button beside a slot under **Draw Order**, a custom skin under **Skins**, a constraint or an event. Review the name in the confirmation dialog. Escape cancels and Ctrl/Cmd+Z undoes a deletion. Deleting a slot also removes its attachments and related keys. Image files stay on disk. The default skin is protected.

1. Open the Windows portable executable, then choose **New** or **Open**.
2. In setup pose, select a parent bone and create a child bone in the viewport. **Add PNGs** makes image slots. Choose a slot to edit attachment, tint and draw order.
   For a child bone, **Inherit** selects how its parent affects rotation, scale and reflection. Constraint interactions are still experimental.
   To rotate an unconstrained bone with normal or translation-only inheritance, select it, choose **Rotate (R)**, and drag around its origin. In animation mode the drag creates a rotation key at the current frame.
   **Scale (S)** uniformly scales an unconstrained bone as you drag closer to or away from its origin. **Scale X** and **Scale Y** affect one local axis and can flip the bone when dragged across its origin; they require a nonzero, invertible bone transform. In animation mode each drag creates a scale key.
3. Convert a region to a mesh to edit its outline. The mesh panel can bind vertices to bones and edit influence weights. Create a linked mesh from a source mesh when skins or attachments should share geometry.
4. Create an animation and enter a frame number. Edit bone, slot, IK, transform or path properties to make keys. The Dopesheet shows timing; the Graph panel can edit bone, slot color, constraint and deform offsets. Choose a mesh slot, then set **Deform vertex** to plot that vertex's X/Y offsets or each weight influence. Events have their own panel. For IK, choose one or two bones, then key mix, bend, compress, stretch and softness in the IK panel.
   For a mesh, choose **Edit deform on canvas** and drag a vertex to create a deform key at the current frame. For weighted vertices, the drag moves all positive-weight influences and keeps their weights unchanged.
5. **Save** writes a `.bonework` project and images. **Export Spine** writes JSON, atlas text and PNG pages.

Select an animation to **Rename**, **Duplicate**, or **Delete** it. Duplication retains all keys, curves, events, constraints, and preserved channels; the copy can be edited independently. Deletion has an inline confirmation. All three actions support undo/redo and save/reopen.

The **Tree** shows an icon for each bone, searchable names and collapsible branches. In Setup, use **Transform → Parent** or drag a bone onto its new parent. This keeps the base setup world placement and supports Undo; animation keys remain relative to their parent, so animated motion can change. Root/cyclic moves and broken two-bone IK chains are rejected.

Graph handles now belong to the selected key: incoming edits the segment before it, outgoing edits the segment after it. Dragging previews the pose immediately; release commits and Escape cancels. Choose **Incoming/Outgoing** for curve types and easing presets. See [0.28.7 behavior, validation and remaining work](docs/hierarchy-maya-graph-0287.md).

In **Graph**, drag a box to select keys, use Ctrl/Shift-click to change the selection, and Ctrl+A to select the visible keys. Ctrl+C/X/V copies, cuts and pastes keys at the current frame; Delete removes selected keys. Spine's paired axes and other shared timeline fields stay together, including their outgoing curves. Choose **Empty frames**, **Replace matching**, or **Insert time** before pasting. Each edit supports one-step Undo. The clipboard and paste mode survive tab switches; copied keys can be pasted into another animation in the same document. See the [REA/Ghidra study](docs/rea-ghidra-0285.md) and [paste mode behavior](docs/rea-maya-paste-0286.md).

In setup mode, expand **Skin membership** in the sidebar. Choose a bone or constraint, enable **Use skin membership**, and check the skins that should activate it. A listed bone activates its ancestors; an IK/transform/path constraint also requires an active target. Inactive bones are dimmed in the tree, their attachments are hidden, and they cannot be picked in the viewport. Turn off membership mode to make the item shared again. Removing all assignments leaves the item inactive. Renaming a bone retains its skin and constraint references.

To export a rendered animation, select it and click **Export PNG frames…**. Choose image dimensions and an inclusive frame range, then choose a PNG filename as the sequence prefix. Frames use a transparent background and one fixed crop for the whole range. Existing matching files are never intentionally overwritten. Exports are limited to 600 frames, 2048 pixels per dimension, and 250 million total pixels; verify non-normal blend modes for your compositing workflow.

The toolbar groups project actions separately from editing and view tools. The right-side project tree has **Draw Order**, **Skins**, **Constraints** and **Events** folders; select an item to show its properties below. To create a constraint, select its following bone, choose IK / Transform / Path under Constraints, press **New**, then set the target. The **?** buttons open compact Vietnamese guides. In animation mode, use **Prev** and **Next** to step one frame. The small chevron above **Selecting** collapses or restores the Dopesheet/Graph dock; **Window** controls individual panel visibility.

Dopesheet supports Ctrl/Shift selection, marquee selection and group dragging. Copy/cut/paste and selected numeric keys are shared with Graph; paste modes are Empty frames, Replace keys and Insert time. See the [0.28.23 release and validation report](docs/quality-loop-0.28.23.md), the [0.28.25 range stretch and reverse report](docs/quality-loop-0.28.25.md) and the [0.28.26 animation mix preview report](docs/quality-loop-0.28.26.md).

In Animate mode, **Mix preview** (on the playback bar) opens a compact nonmodal preview window to test **Crossfade** transitions (with frame duration), **Layer** (`Replace`) or **Additive** (`MixBlend.add`) overlays, and **multi-track stacks** (`+ Track` up to `T5` with per-track blend mode, `0–100%` influence, mute and remove) without changing keys, playhead, or Undo history; see the [0.28.30 multi-track & additive mix preview report](docs/quality-loop-0.28.30.md). **Ghosting** (in the Dopesheet/Graph tab bar or **View → Ghosting**) renders cool-blue past and warm-orange future onion-skin ghosts (images and/or bones) with configurable Before/After count, frame Step, Keyframes only, Loop wrap, Opacity and Selected only filtering; see the [0.28.27 ghosting report](docs/quality-loop-0.28.27.md). Slots also support Spine 3.8 **Tint black** (two-color dark tint) authoring, `twoColor` keying, Dopesheet retiming, **Graph curve & Bézier handle editing** across all 7 light/dark channels, and live WebGL2 rendering; see the [0.28.28 two-color tint report](docs/quality-loop-0.28.28.md) and [0.28.31 two-color Graph report](docs/quality-loop-0.28.31.md).

Select keys at two or more times in the Dopesheet to show the range handles. Drag either handle to change timing, hold Shift for subframe placement, or cross the other handle to reverse the order. **Retime** accepts exact start and end frames. **Reverse keys** mirrors the selection inside its current range. Each edit takes one Undo. When a destination is already occupied on the same track, the editor keeps the previous timing.

The constraint panel can create a simple open or closed path slot. Select a follower bone first: the new path is attached to its parent so the path target is outside the constrained branch. Select the path slot and choose **Edit path points** to drag knots and handles or enter coordinates. For an imported weighted path, a point moves together with its existing bone influences while keeping their weights. Imported paths and transform constraints can be previewed where supported. See [feature coverage](docs/feature-parity.md) for precise limits.

For an unweighted setup path, select a knot and use **Insert path knot after selected** to split its cubic curve without changing the shape. **Delete selected path knot** joins its neighboring curves. Open endpoints cannot be deleted, and path point counts cannot change while that attachment has deform keys.

In animation mode, a path slot supports **Key deform**, numeric point editing for unweighted paths, canvas dragging for weighted and unweighted paths, and offset curves in the Graph. A bone following the path updates as the path deforms. Path topology is still fixed while animating.

To weight a path, choose the path slot, select a bone in **Path weights**, and click **Bind path to bone**. Choose another bone and use **Add path influence** for the selected point, or **Paint path weights** to add or erase weight on points in the viewport. Brush color goes from teal (zero) to red (full); each stroke is one undo step. Existing deform keys must be removed before changing influence counts.

Select a bone and use **Add clipping** or **Add bounding box** to create a polygon. Select its slot, choose **Edit polygon**, and drag points, enter coordinates, or insert and delete points. Remove matching deform keys before changing the point count. Place a clipping slot before the image slots it should mask in draw order, then choose an end slot (inclusive). In animation mode use **Key deform**, numeric coordinates, the Graph, or **Edit deform on canvas**. Weighted points can be dragged without changing their weights, provided the relevant bone transforms are invertible. Legacy FFD keys are preserved and cannot be edited here.

In setup mode, **Polygon weights** can bind a clipping or bounding-box polygon to a bone, add other bone influences to a point, edit their weights, and remove influences. The selected point stays in place when you bind or add/remove a bone. Weighted points can also be dragged or moved with the point coordinates. Remove deform keys before changing influence counts. Point insertion and deletion are available only before a polygon is weighted.

## Development

```powershell
npm ci
npm run typecheck
npm test
npm run test:e2e
npm run dist:win
```

To compare controlled IK, bone inheritance, closed path, polygon and skin activation poses with a separately obtained public Spine 3.8 runtime build, set `SPINE_38_RUNTIME` to its `spine-core.js` path and run `npm run compare:spine38:ik`, `npm run compare:spine38:inheritance`, `npm run compare:spine38:path`, `npm run compare:spine38:polygons`, or `npm run compare:spine38:skins`. The runtime is not bundled with Bonework.

For installed-Spine integration testing, set `SPINE_EXE` and run `npm run fixture:spine38:multiple`. It creates a controlled two-skeleton project only inside a fresh `work/` directory. Pass its printed project path as `BONEWORK_NATIVE_MULTI_FIXTURE`; `BONEWORK_NATIVE_FIXTURE` supplies a separate single-skeleton project, and `BONEWORK_USER_FIXTURES` supplies JSON fixture directories for the optional tests.

The [REA case study](docs/rea-case-study.md) records the public reference material and implementation evidence.
The [Spine 3.8 workflow audit](docs/spine-3.8-gap-audit.md) tracks remaining work; Bonework does not yet implement every Spine Editor feature.
