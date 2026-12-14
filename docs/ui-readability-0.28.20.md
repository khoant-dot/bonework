# Bonework 0.28.20

- Grey canvas and alternating panel/track blocks. Existing full-height right dock retained.
- Setup/Animate HUD contains just the mode button, blue/yellow respectively. Project name, skin and view controls follow file actions on the left.
- Wider bones and larger joints with a shared multicolor palette in canvas and tree; explicit imported colors retained. This is editor display only.
- Separate X/Y scrub labels; link control applies a shared delta to translation/shear and preserves scale proportions. Each edit commits one undo step.
- Slot opacity uses 0–100% and a slider, with stored alpha remaining 0–1. Slider commits on release or keyboard adjustment.
- Attachment timelines precede bone tracks, selected slot first. Green keys, named horizontal spans, dashed spans for hidden attachments.
- Rotation ring and scale X/Y/uniform handles provide live artwork preview, one-step undo and Escape cancellation. Scale axes follow bone-local axes.
- Constraint manager searches names, source bones and targets, opens collapsible properties and reorders IK/transform/path in a shared evaluation list. Order is saved; events remain separate. Constraint creation includes source/target guidance.

References: https://en.esotericsoftware.com/spine-constraints and https://docs.blender.org/manual/en/latest/editors/3dview/display/gizmo.html

Validation: typecheck; 560 unit tests passed, 6 skipped; focused Electron tests for control gestures, gizmos, opacity persistence/export, attachment timelines, constraint order persistence, animation navigation and supplied nuoc.json mesh workflow. This is not a claim of complete Spine feature parity.
