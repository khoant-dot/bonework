# Right sidebar in tabs, and a full mesh-skinning check

Date: 2026-11-05. Scope: Bonework only. Not committed or packaged yet.

## Why

The right sidebar was one long column mixing three kinds of things:

- the scene: animations, skins, draw order;
- the selected item: slot, attachment, mesh, weights;
- the rig: polygons, IK, events, constraints.

It also had two sections both called "Skins". Spine keeps these apart.

## Layout now

- **Animations** stay at the top, always visible. They switch Setup and Animate.
- Below them is a tab strip with three icon tabs:
  - **Slots** (default): the draw order and the selected slot's panel (image, colour, region or mesh, weights, skin images). Selecting a slot or attachment anywhere opens this tab.
  - **Skins**: the skin list with rename, duplicate and delete, and skin membership.
  - **Rig**: polygons (clipping and bounding box) on the selected bone, IK, events, and transform and path constraints.
- Selecting a bone does not switch tabs, so a tab you are working in stays open. Creating a clipping or bounding box selects its new slot and opens Slots.
- The slot panel's skin grid is now titled **Skin images**, so it no longer shares a name with the Skins list.
- The selected-key curve editor stays above the tabs, so it is visible in every tab.

## Mesh, vertices and weights: checked end to end

`e2e/mesh-skinning.spec.ts` does all of this through the UI and checks the saved file's pose:

1. An image becomes a mesh (4 vertices, 2 triangles).
2. Double-clicking inside adds two vertices (6 vertices, 6 triangles). One is moved by typing x.
3. The mesh is bound to two bones with Auto weights. The setup shape is unchanged; vertices beyond the elbow are over 90% on the lower bone and the rest over 90% on the upper bone.
4. Bending the lower bone 90° in an animation swings its vertices around the elbow to where the maths says, and leaves the upper end in place.
5. Painting one vertex fully onto the upper bone (Set, strength 1) makes it stay put in the bent pose. The other vertices still follow.

**Problem found and fixed.** The weight brush faded linearly from its exact centre, so even "Set, strength 1" never reached full weight unless the click hit a vertex dead-centre (the test got 0.905). The brush now paints at full strength inside the inner half of its radius and fades only in the outer half, as Spine and Blender do. A dashed inner circle shows that core. Path weight painting uses the same brush.

## Verification

- `e2e/fixtures.ts` gained a `sidebarTab(page, 'Slots' | 'Skins' | 'Rig')` helper. The specs that use the Rig or Skins tab now open it:
  - ik-deform, advanced-ik-graph, animation-ui, events-constraints, closed-path;
  - skin-management, skin-membership;
  - the right-panel tour.
- skin-placeholders counts skins from the toolbar's skin picker instead of the Skins list.
