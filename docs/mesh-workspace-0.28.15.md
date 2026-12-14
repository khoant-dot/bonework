# Setup mesh workspace — 0.28.15

Reference: https://en.esotericsoftware.com/spine-meshes#Edit-mode

Setup now hides the entire Dopesheet/Graph dock and playback bar. Animate restores those controls. The Tree/Transform inspector occupies its own layout width in Setup instead of covering the canvas or mesh toolbar.

The bottom-center mesh workspace contains:

- Create Mesh / Edit Mesh / Done.
- Modify: drag vertices; unweighted setup editing updates UVs with positions to avoid stretching the texture. Animated deformation and weighted dragging retain their previous behavior.
- Create: click to insert vertices, including on existing triangle and hull edges.
- Delete: click a vertex; Delete Selected is also available.
- Connect: click two vertices to insert a constrained edge, flipping crossed diagonals. Manual edges are orange; crossing an existing manual edge is rejected.
- New: click a replacement outline; close with the first point or Close Outline. Undo Point / Cancel Outline do not modify the original mesh. A valid closed outline commits as one undo step.
- Reset: reconstruct the four image corners.
- Generate: add one interior vertex per current triangle, preserving existing vertices and manual edges; capped at 1000 resulting vertices.
- Split Edge: insert a midpoint after the selected hull vertex.
- Triangles / Dim / Isolate display options.

New/Reset require unbound geometry and no deform/FFD keys. This implementation does not yet include Spine's automatic alpha Trace, edge-loop selection, box selection, or UV-only/Deformed toggle. Generate uses triangle subdivision, not Spine's grid/detail placement algorithm. These are outstanding parity items, not working buttons in this release.

Validation:

- Typecheck and production build passed.
- 15 unit tests passed across mesh authoring, mesh topology, weights and influence regression.
- 7 Electron E2Es passed: animation UI, weighted/unweighted deform dragging, paint/influence/Smooth, and the actual supplied `E:/nuoc-spine-export-20261019/nuoc.json` workflow.
- The real-file regression clicks artwork, creates/edits vertices, uses New/Reset/Connect/Generate/Create/Delete, verifies undo/redo, switches Setup/Animate, saves/reopens and exports mesh JSON. The source JSON remains unchanged.
- UI verification found and fixed two occlusion bugs: the former floating Tree covered toolbar buttons, and the Setup HUD covered a corner vertex. The HUD/axes and bone overlay are hidden during setup mesh editing.

Output: `dist/Bonework-0.28.15-portable.exe`.
