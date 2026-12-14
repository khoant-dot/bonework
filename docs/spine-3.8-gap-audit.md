# Spine 3.8.75 workflow gap audit

**2026-12-14 / 0.28.31:** **Graph curve editing for `twoColor` timelines** (7 light/dark channels, Bézier/stepped tangent handles, shared Dopesheet ↔ Graph selection, mirrored reverse curves, and Sidebar easing panel) is implemented and verified; see [the 0.28.31 report](quality-loop-0.28.31.md).

**2026-12-13 / 0.28.30:** **Multi-track & Additive Mix preview** (`MixBlend.add` + stacked `T0`–`T5` tracks with per-track Replace/Additive blend, influence, mute, and remove) is implemented and verified against Spine 3.8 `AnimationState` (`10/10` scenarios, `< 1.98e-6`); see [the 0.28.30 report](quality-loop-0.28.30.md).

**2026-12-11 / 0.28.29:** Closed-form Spine 3.8 2-bone IK (including sheared parent/child, nonuniform scale, and transformed grandparents) and animated deformed open/closed path runtime parity are implemented and verified (`13/13` IK `< 5e-7`, `41/41` path); see [the 0.28.29 report](quality-loop-0.28.29.md).

**2026-12-11 / 0.28.28:** **Two-color tint (Tint black / dark color)** authoring, `twoColor` animation keying, Dopesheet retiming/clipboard, Mix Preview blending, and premultiplied WebGL2 shader rendering are implemented and verified against Spine 3.8 `TwoColorTimeline`; see [the 0.28.28 report](quality-loop-0.28.28.md).

**2026-12-11 / 0.28.27:** **Ghosting / Onion skinning** (before/after tinted WebGL images & dashed bone silhouettes, Keyframes only, Loop wrap, Opacity, Selected only) is implemented in Animate; see [the 0.28.27 report](quality-loop-0.28.27.md).

**2026-12-11 / 0.28.26:** Two-animation **Mix preview** (Crossfade with frame duration and Layer with 0–100% influence) is implemented in Animate and verified against Spine 3.8 `AnimationState`; see [the 0.28.26 report](quality-loop-0.28.26.md).

**2026-12-10 / 0.28.25:** Range scaling and reversal of a mixed selection are implemented in the Dopesheet; see [the 0.28.25 report](quality-loop-0.28.25.md). The statements below that list range scaling/reversal as open are superseded.

**2026-11-27 / 0.28.23:** Shared Dopesheet/Graph selection and clipboard, mixed-track group retiming, project folders with individual properties and 13 Vietnamese mini guides are implemented and release-validated. See [the 0.28.23 report](quality-loop-0.28.23.md). Historical statements below that mark these as absent are superseded; range scaling/reversal, combined skins and other listed gaps remain open.

**2026-11-20 / 0.28.22:** This is a historical backlog, not the current implementation inventory. Alpha tracing with preview/Apply/Cancel/Undo, mesh construction/painting, structure and skin lifecycle, UI readability and export have since advanced. See [feature coverage](feature-parity.md), the [Trace quality loop](quality-loop-0.28.22.md) and [0.28.21 takeover/export verification](takeover-antigravity-0.28.21.md). Full Spine parity is still not established.

**2026-11-01 update:** This document retains the original audit below. Bone reparenting with setup compensation, hierarchy search/collapse and per-bone icons are now implemented in 0.28.7. Graph multiselection, grouped dragging, clipboard with replacement/insertion, realtime scrubbing and selected-key incoming/outgoing tangent handles have also shipped in the 0.28 series. Those workflows are no longer absent. Subtree duplicate/delete, slot/attachment lifecycle, shared Dopesheet selection, skin lifecycle, mesh tracing/painting, audio and preview aids still need work. See the [current behavior and remaining work](hierarchy-maya-graph-0287.md) for scope and evidence.

Audit date: 2026-10-28; implementation update: 2026-10-29. Target: the supplied Spine Pro **3.8.75**, not the current Spine release. This is a prioritized implementation backlog, not an exhaustive feature inventory or a parity percentage.

Evidence combines Bonework source inspection, [feature coverage](feature-parity.md), [README](../README.md), the existing [REA case study](rea-case-study.md), and official Esoteric documentation. No tests, builds, editor automation, or new REA artifact analyses were run for this audit. Source links name stable modules/functions because other work is being integrated concurrently.

**Absent** means no implementing action/state was found in the inspected editor and core modules. **Partial** means a related operation exists but the stated workflow does not. **Recorded verified** means the existing case-study evidence covers the named cases, not that this audit reran them. **In progress** is not a completion claim.

The official [3.8 release announcement](https://en.esotericsoftware.com/blog/Spine-3-8-released) dates to August 2019. Historical entries in the [changelog archive](https://en.esotericsoftware.com/spine-changelog/archive) establish older workflows; current guide pages clarify their purpose. Newer physics constraints, sequence attachments, separate X/Y timeline formats, sliders, and the newer value-graph design are excluded from this 3.8 gap list.

## Highest-value remaining work

### 1. Skin bone activation and skin membership authoring — implemented for tested cases in 0.27

The audit identified missing bone activation despite preserved flags. The 0.27 implementation adds active-bone flags, ancestor activation, timeline/constraint gating, inactive-slot rendering/overlay/picking filters, and current-skin fit bounds. **Skin membership** now assigns/removes bones and IK/transform/path constraints to skins with undo/redo. Bone rename preserves name-based skin and constraint references. Dormant setup matrices remain available to numeric editors; only active bones are compared to the runtime.

Sources: [model.ts](../src/core/model.ts), [pose.ts](../src/core/pose.ts), [animation.ts](../src/core/animation.ts), [constraint-values.ts](../src/core/constraint-values.ts), [draw-list.ts](../src/render/draw-list.ts). The [3.8 announcement](https://en.esotericsoftware.com/blog/Spine-3-8-released#Skin-bones-and-constraints) explicitly introduces skin-only bones and constraints.

Evidence: 48 controlled samples across four constraint setups, three skins, repeated skin switches and three times match a separate public 3.8 runtime's activation flags. Maximum active-world-transform difference was 0.000000581. Unit tests cover ancestor/default-skin isolation, clipping termination, inactive targets, roundtrip and rename references. An Electron test checks rendered image visibility, membership edits, undo/redo and save/reopen. Remaining: combined visible skins, broader complex rigs and diagnostics for invalid membership dependencies.

### 2. Bone/slot/attachment hierarchy operations — partial, P0

Bone creation, bone rename, numeric transforms and slot draw-order movement exist. **Update 2026-11-11:** reparenting, branch duplicate/delete, slot rename/delete/duplicate and attachment rename/delete are implemented ([hierarchy-management.ts](../src/core/hierarchy-management.ts), [slot-management.ts](../src/core/slot-management.ts); see [structure-management.md](structure-management.md)). Still missing: moving an attachment between slots/skins, changing a slot's bone, and duplicating an attachment on its own. The Tree now lists slots and attachments with per-kind icons and an eye, and separates picking an attachment from drawing it ([slot-image-parity.md](slot-image-parity.md)). `changeBone` deliberately leaves `parentId` stable; `changeSlotSetup` cannot change a slot's name or bone.

Sources: [edit-bones.ts](../src/core/edit-bones.ts), [edit-attachments.ts](../src/core/edit-attachments.ts), [Sidebar.tsx](../src/ui/Sidebar.tsx), [SlotPanel.tsx](../src/ui/SlotPanel.tsx). See [Tree drag and drop](https://en.esotericsoftware.com/spine-tree#Drag-and-drop); archive entries 3.7.34/3.7.35 and earlier establish these operations before 3.8.

Completion evidence: reparent while preserving setup world placement; reject cycles; duplicate or delete with consistent attachment, weight, constraint, timeline and preserved-name references; one undo step per action.

### 3. Multiple selection and transform clipboard — absent, P1

App state contains one `selectedBoneId`, one `selectedSlotId`, and one `selectedMeshVertex`. Tree buttons replace selection. There is no shared selection set, marquee selection, group transform, selection recall, or transform copy/paste command. Numeric single-item editing remains useful but does not provide these workflows.

Sources: [App.tsx](../src/ui/App.tsx), [Sidebar.tsx](../src/ui/Sidebar.tsx), [Viewport.tsx](../src/ui/Viewport.tsx). See [Tools selection and copy/paste](https://en.esotericsoftware.com/spine-tools), with historical bone-transform clipboard fixes in the [archive](https://en.esotericsoftware.com/spine-changelog/archive).

Completion evidence: Ctrl/Shift and box selection agree between tree and viewport; transforming selected parent/child bones does not double-apply movement; copying a pose preserves the chosen coordinate semantics and unrelated properties.

### 4. Timeline key selection and clipboard — absent, P1

`Dopesheet` receives one selected bone curve key and one selected color curve key. Attachment and draw-order markers are never selected; overview markers only seek. There is no multi-key selection model or key cut/copy/paste action. Existing per-key deletion is not bulk key editing.

Sources: [Dopesheet.tsx](../src/ui/Dopesheet.tsx), [App.tsx](../src/ui/App.tsx), [edit-animation.ts](../src/core/edit-animation.ts). See [Keys clipboard](https://eu.esotericsoftware.com/spine-keys#Clipboard-buttons); archive 1.5.03 already documents key clipboard shortcuts.

Completion evidence: copy several channels at relative times, paste at the playhead or into another animation, preserve curves and values, define time-collision behavior, and undo the whole paste. Start with same-target keys; do not assume newer multi-bone remapping behavior belongs to 3.8.

### 5. Bulk timing and editable non-bone Dopesheet rows — partial, P1

Dragging one bone/slot/draw-order marker retimes it. There is no range scaling/reversal, grouped movement, or subsequent-key shift. `preservedRows` displays event, IK, transform, path and deform times as seek-only markers even though their property panels can create/edit/delete keys. `CurvePanel` edits one outgoing curve, not a selected set.

Sources: [Dopesheet.tsx](../src/ui/Dopesheet.tsx), [CurvePanel.tsx](../src/ui/CurvePanel.tsx), [edit-animation.ts](../src/core/edit-animation.ts). See [Dopesheet selection/manipulation](https://us.esotericsoftware.com/spine-dopesheet); archive 1.6.16 already fixes box timing scale behavior, and the [March 2019 Dopesheet video page](https://en.esotericsoftware.com/blog/Dopesheet-documentation-video) predates 3.8.

Completion evidence: scale a mixed-channel selection about an anchor, preserve relative timing, handle reversed curves correctly, and directly retime event/constraint/deform keys with one undo action.

### 6. Skin lifecycle, attachment organization and combined preview — partial, P1

`addSkin` creates an empty skin, `overrideSkinRegion` replaces a selected image, and linked meshes can be created. **Update 2026-11-02:** skin rename/duplicate/delete now exist ([skin-management.ts](../src/core/skin-management.ts), Skins panel in the right sidebar). Rename updates linked-mesh sources and deform/FFD skin maps; duplicate deep-copies geometry, membership and (optionally) attachment keys; delete is refused while another skin links to it. Verified by 7 unit tests and `e2e/skin-management.spec.ts` (rename, name clash, duplicate, cancel/confirm delete, Undo/Redo, save/reopen). Still missing: attachment transfer between skins/placeholders and multiple active skins. App chooses one `skinName`; `Skin` is passed singly to posing/rendering. Animations/skins/events are not presented as folders or searchable trees.

Sources: [edit-attachments.ts](../src/core/edit-attachments.ts), [linked-mesh.ts](../src/core/linked-mesh.ts), [App.tsx](../src/ui/App.tsx), [Sidebar.tsx](../src/ui/Sidebar.tsx). See [Skins](https://us.esotericsoftware.com/spine-skins); archive 3.7.31 documents duplicating skins with linked meshes/deform keys, while the [3.8 announcement](https://en.esotericsoftware.com/blog/Spine-3-8-released) documents folders and skin attachment organization.

Completion evidence: duplicate a populated skin without unintended shared mutable data, preserve linked/deform references on rename, preview an ordered combination of item skins, and save/reopen that composition separately from exported skin definitions.

### 7. Full mesh construction and automatic tracing — partial, P1

Region conversion and simple unweighted outline vertex edits exist. `editable()` rejects weighted meshes and meshes with interior topology; insert/delete operate on hull edges. No image-alpha tracing, interior vertex/edge construction, or weighted setup geometry edit workflow was found.

Sources: [edit-mesh.ts](../src/core/edit-mesh.ts), [SlotPanel.tsx](../src/ui/SlotPanel.tsx). See [Meshes](https://us.esotericsoftware.com/spine-meshes); automatic image tracing is an explicit [3.8 feature](https://en.esotericsoftware.com/blog/Spine-3-8-released#Mesh-tracing).

Completion evidence: trace a supplied alpha image, adjust its hull and interior vertices, maintain valid triangles/UVs, and report or remap dependent deform data instead of silently losing it. Weighted setup changes require their own verification, distinct from working animated deform dragging.

### 8. Mesh weight brush and influence cleanup — partial, P2

Mesh binding and per-vertex influence numbers work; a path-only paint brush also exists. Meshes lack comparable brush editing and bulk influence pruning. Binding a mesh initially assigns all vertices to one bone. Existing weight normalization should be retained when adding broader editing tools.

Sources: [edit-mesh.ts](../src/core/edit-mesh.ts), `paintPathWeights` in [edit-path.ts](../src/core/edit-path.ts), [SlotPanel.tsx](../src/ui/SlotPanel.tsx), [Viewport.tsx](../src/ui/Viewport.tsx). See [Weights](https://en.esotericsoftware.com/spine-weights); archive 3.7.35 describes prune limits, and 3.8.55 fixes brush add mode on meshes. Newer weight-copy or weld additions are not assumed.

Completion evidence: a brush stroke is one undo action; every vertex remains normalized with at least one influence; prune respects an explicit influence cap and does not silently invalidate existing deform timelines.

### 9. Audio event playback and synchronization — partial, P2

Event properties and audio metadata can be retained/exported, but the documented editor limitation is no audio playback. There is no waveform/audio timeline, scrubbing feedback, or audio synchronization with looping playback.

Sources: [feature-parity.md](feature-parity.md), [events.ts](../src/core/events.ts), [Dopesheet.tsx](../src/ui/Dopesheet.tsx), [PlaybackBar.tsx](../src/ui/PlaybackBar.tsx). Audio event playback and synchronized waveforms were introduced in [Spine 3.7](https://eu.esotericsoftware.com/blog/Spine-3-7-released#Audio-support).

Completion evidence: supported audio assets load with clear missing-file feedback; events fire once when crossed, restart correctly on looping, stop when playback stops, and keep time at supported playback speeds.

### 10. Ghosting and focused playback inspection — absent/partial, P2

Play/pause, speed, frame stepping and full-animation looping exist. No ghost poses/onion skin, motion vectors, or loop-start/end controls were found. `PlaybackBar` has one loop boolean; `Viewport` draws the current pose and edit overlays.

Sources: [PlaybackBar.tsx](../src/ui/PlaybackBar.tsx), [playback.ts](../src/ui/playback.ts), [Viewport.tsx](../src/ui/Viewport.tsx). Ghosting predates 3.8; the [3.8 announcement](https://en.esotericsoftware.com/blog/Spine-3-8-released) adds region motion vectors. See [Dopesheet loop controls](https://us.esotericsoftware.com/spine-dopesheet#Loop) for the bounded playback workflow.

Completion evidence: render neighboring samples without changing document/playhead state; keep overlays out of runtime/PNG exports unless explicitly enabled; verify loop bounds at non-integer durations and different FPS values.

## Work already underway and evidence boundaries

- **Integrated and targeted UI-tested in 0.27:** native multi-skeleton project selection and animation rename/duplicate/delete. A controlled two-skeleton project was created and exported with the supplied Spine 3.8.75 CLI, then each skeleton opened in Bonework with its own images and animation. Cancel, separate save and reopen are covered. Selecting one skeleton from a native project is different from editing multiple skeletons in a shared scene.
- **Recorded verified, bounded scope:** the REA case study records supplied-project JSON import/roundtrip, all six skins and three animation entries exercised at selected frames, and controlled runtime comparisons for IK/path/polygon behavior. They establish those cases, not complete Spine editor equivalence.
- **Existing features to retain:** individual bone/slot keys and curves; IK including softness; transform/path constraints; mesh/path/polygon deform editing; linked meshes; native CLI import; JSON/atlas export; PNG frame sequences. See [coverage](feature-parity.md) for restrictions.
- **Additional backlog outside this focused top ten:** two-color tint authoring/rendering, constraint edge-case comparisons, animation mixing preview, richer export formats/options, polygonal atlas packing, rulers, shortcuts/configuration, and full project/multi-skeleton editing. These need dedicated acceptance criteria before any all-features claim.
- **REA boundary:** retained launcher/archive inventory and the partial public-runtime semantic graph locate artifacts and relevant functions. They do not recover the Spine editor's UI implementation. The existing unsupported `.spine` artifact-analysis result is not format evidence. No editor decompilation or complete parity is claimed.

Recommended order: correct skin activation; establish hierarchy/reference-safe edits; add shared selection plus timeline clipboard/retiming; complete skin management; expand mesh/weight workflows; add preview aids. Each group should be demonstrated through a user-visible workflow, saved/reopened, and checked against an appropriate 3.8 fixture before being marked complete.
