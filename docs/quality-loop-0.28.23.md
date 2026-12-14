# Bonework 0.28.23 — project tree, guides and shared timeline editing

Date: 2026-11-27. This release continues the user's request to make Skins and Rig understandable, with compact tutorials, and completes the shared Dopesheet/Graph work already in progress.

## Workflow changes

- Replaced the Slots / Skins / Rig tab strip with collapsible Draw Order, Skins, Constraints and Events folders. Selecting an item opens its properties below the tree. The bone/transform column still extends to the bottom beside the timeline.
- Skin rows select the visible skin. Rename, duplicate, delete and advanced membership remain available in the selected skin's properties; attachment placeholders and image assignment stay with the selected slot. The tutorial explains this distinction.
- Constraints have one ordered, searchable list. Choose IK / Transform / Path, then New to open that kind of creation form. Selecting a constraint shows only that item's editor. Order remains global across types; new constraints select themselves. Creation forms reset when changing the starting bone or starting another creation.
- Events have their own folder, selectable definitions and an individual property editor. Existing event data/key authoring and undo remain intact.
- Thirteen Vietnamese mini guides cover Bones, Attachments, Skins, Constraints, IK, Transform, Path, Events, Mesh, Weights, Dopesheet, Graph and Export. Each has four practical steps, a topic picker, drag/keyboard positioning, viewport clamping and focus return. Guides are nonmodal; an Export guide lives inside the existing export dialog so it remains interactive. Keyboard input in a guide does not trigger editor shortcuts.
- Dopesheet supports Ctrl/Shift multi-selection, marquee selection, selecting all keys at an overview marker, group retiming, copy/cut/paste and group deletion. Empty frames, Replace keys and Insert time use the same clipboard as Graph. Numeric timeline selections carry into Graph, including multiple bones/slots. A group operation is one undo step.
- Discrete attachment, draw-order and named event tracks participate alongside bone, color, IK, transform, path, deform and legacy FFD tracks. Legacy `paths` and modern `path` sections retain separate identities. Curves and unknown key fields survive retiming/copying.
- A collision rejects the entire move/paste. Different named events at the same time remain separate; exact duplicate same-name/time event records are rejected as ambiguous. Pasting a copied constraint timeline after its definition was deleted is rejected atomically.

## Reference and REA boundary

The interaction model follows the official [Tree](https://en.esotericsoftware.com/spine-tree), [Skins](https://en.esotericsoftware.com/spine-skins) and [Constraints](https://en.esotericsoftware.com/spine-constraints) guides: select a node to edit its properties, understand skins through attachment placeholders, and expose constraint evaluation order. These guides establish concepts; this is not a claim of pixel-identical UI or complete Spine Editor parity.

REA was actually used on the supplied public Spine 3.8 `spine-core.js`: SHA-256 `c334fabb52bf3cb5e28950af6d1415a2ab32b08ec63c9ece2baddb19c2c284a5`. Artifact inventory evidence was `ev_dacdea4e7f7c8e0d9af0b746dd49cd5468e569b8eaf87a6a2762956d94746444`; JavaScript analysis evidence was `ev_9e859fbe5f36b0bdc2c7e689c8b34d09ad89f963a2d02c99136c6cbb594d73a9`. One selected file (307,592 bytes; 56,826 AST nodes) parsed with zero parse failures. Three other inventoried files were outside scope; the semantic graph was partial and reached a 2,000-unknown retention ceiling. This is static runtime evidence, not a Spine Editor UI trace. Saving a native analysis snapshot was unsupported for this provider; the target was closed without that snapshot.

## Validation

- Typecheck passed.
- Full unit/integration suite: **610 passed, 6 skipped**, 90 passing files. Log: `work/unit-0.28.23-final.log`. The optional fixture-dependent skips remain explicit.
- Subagent-authored core tests cover mixed tracks, legacy path identity, simultaneous named events, atomic collision rejection, immutable edits, Spine JSON export/reimport and deletion of clipboard targets. The older clipboard fixture was completed with the constraint definitions its timelines refer to; its assertions remain unchanged.
- Nine adapted panel E2Es passed: creation while animating, ordered constraints, IK/deform, path creation, event/constraint keying, a complete right-panel pose/save tour and readability controls. Log: `work/panel-e2e.log`.
- Seven skin/mesh/export E2Es passed in the first regression run, including skin rename/duplicate/delete, membership, placeholders and save/reopen/export. Its optional real-nuoc case was initially skipped because that run did not set the fixture environment variable. Log: `work/root-e2e-0.28.23.log`.
- Integrated guide tests exercise all 13 topics, keyboard isolation/focus return, dragging and resizing at 1366×768 and 1024×600, and Export modal lifecycle. One initial test locator included SVG title text and was corrected to the slot's name span; the tree workflow then passed.

- Final affected E2E run: **20/20 passed**, including all four integrated guide workflows, Dopesheet/Graph clipboard and grouped editing, creation after form reset, and both synthetic and real `nuoc` Trace/save/export/reopen cases. Log: `work/final-e2e-0.28.23.log`. Across the three regression sets above this is **32 unique passing E2E workflows**; the initially skipped nuoc case passed in the final run with its fixture supplied.
- Nine additional UI probes passed, including controls within the stage at 1024×600, a long export title, invalid export-scale rejection, and editor shortcuts from mesh controls. Report: `work/quality-ui-report.json`.
- Public Spine 3.8 runtime export verification passed on nine bundles / 156 samples: PMA, straight-alpha and half-scale versions of the mixed fixture, original nuoc and traced nuoc. Maximum position error was 0.000001567 and maximum mesh-coordinate error 0.000003815. Report: `work/export-check-0.28.23/report.json`. This release did not repeat the previous release's Unity geometry run; this comparison used the public JavaScript runtime.
- `npm run dist:win` completed. Packaged-app smoke verified all four folders, the Skins guide with navigation/Escape/focus return, original nuoc import, 22-vertex Trace, Unity-format export, save and restart with export settings restored. Reports: `work/package-smoke-0.28.23.log`, `work/smoke-export-0.28.23.json`.
- The actual portable EXE extracted and opened the supplied nuoc document (`nuoc — Bonework`), then the smoke script closed only its owned processes. Report: `work/release-0.28.23.json`.

## Build

`dist/Bonework-0.28.23-portable.exe` — 460,069,894 bytes.

SHA-256: `055839A2D74D9634E3493D21749C8BB3D993BEAFD702D432BEDF0D26FEBC382C`.

Screenshots: `work/final-e2e-0.28.23/` contains the project-tree and mini-guide captures at 1366×768 and 1024×600, plus Export's modal guide. Source fixture files were left unchanged; smoke outputs are in fresh temporary directories recorded in the reports.

## Remaining limits

One visible skin at a time; combined-skin previews and broader Spine parity remain open. Dopesheet range scaling/reversal and animation mixing are not implemented. Legacy FFD key timing can be edited, but its numeric deformation values do not gain a new editor in this release. Duplicate identical event records require disambiguation before editing. Runtime comparisons validate the named fixtures, not all rigs or pixel equivalence.
