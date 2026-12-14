# Branch, slot and attachment management

Date: 2026-11-02; updated 2026-11-11. Scope: Bonework only. An implementation increment, not a claim of complete Spine parity. The original branch and rename/delete work shipped as 0.28.8 together with skin rename/duplicate/delete. Independent slot duplication was added after 0.28.13 and has not been packaged into an EXE.

Artifact: `dist/Bonework-0.28.8-portable.exe`, 459,803,350 bytes, SHA256 `457ED08C77A924EF766EB1C79792DB24E776806536B0C704DF406983C0C9A03E` (unsigned, default Electron icon). The packaged app reports 0.28.8 and passed a smoke run (`work/smoke-0288.mjs`: duplicate a branch, Undo/Redo, delete with confirmation, rename a skin, save); the portable EXE opened the fixture window. Release record: `work/release-0.28.8.json`.

## What you can do

- **Bone branch** (Tree heading, Setup mode, one bone selected): **Duplicate** copies the bone, its descendants and the slots on them; **Delete** removes them. Both are one Undo step. The root bone can be neither duplicated nor deleted.
- **Slot** (slot panel, Setup mode): rename, duplicate or delete the slot; rename or delete its shown attachment.
- **Duplicate slot** (slot panel, Setup mode): creates a selected copy directly above the original in draw order. It copies the slot's attachments across skins, slot keys and deform/FFD timelines; both slots keep the same bone and image files. Undo/Redo treats it as one action.

Destructive actions open a confirmation dialog. When something still depends on the target, the dialog lists it and disables the confirm button.

## Rules

Data that belongs to the thing being deleted is removed automatically. Anything the user linked on purpose blocks the action and is named in the message.

| Action | Cleaned up automatically | Blocks the action |
|---|---|---|
| Delete branch | bones, slots on them, their attachments in every skin, bone/slot timelines, draw-order and deform/FFD keys, names in skin bone lists; raw bone indices in path/clipping vertices are re-encoded | an IK/transform/path constraint using a branch bone or targeting it; a path constraint following, or a clipping ending at, a deleted slot; a surviving mesh/path/polygon weighted to a deleted bone |
| Duplicate branch | copies are named `name copy`, `name copy 2`, …; copied slots sit directly above their originals in setup order and every draw-order key; weights follow the copied bones (bones outside the branch keep their IDs); timelines and deform keys are deep-copied; clipping `end` follows a copied slot | — (constraints are **not** duplicated) |
| Rename slot | path constraint targets, clipping `end`, deform/FFD timelines keyed by slot name | name empty or taken; deform data already stored under the new name |
| Delete slot | its attachments in every skin, slot timelines, draw-order and deform/FFD keys | a path constraint following it; a clipping ending at it |
| Rename attachment | the key in every skin (it is a shared placeholder), the slot's setup attachment, animation attachment keys, linked-mesh parents, deform/FFD keys; a linked mesh with no image of its own keeps drawing the same image | name empty or already used in the slot |
| Delete attachment | the entry in its skin, its deform/FFD keys, and the slot's setup attachment when no skin defines the key any more | a linked mesh using it as parent; an animation attachment key that would dangle |

## Verification

- 23 unit tests in `tests/core/slot-management.test.ts` and `tests/core/hierarchy-management.test.ts` cover the operations above, including inputs that must not be modified, `__proto__`/`constructor` names, draw-order keys that collapse to the setup order, weighted preserved vertices after earlier bones are deleted, duplicate-then-delete returning the original Spine JSON, and export/re-import of the results. Two deliberate breakages (skipping the path-target update, skipping the weight-index remap) each made a test fail.
- 4 Electron tests in `e2e/structure-management.spec.ts` drive the real app: branch duplicate/delete with cancel, Undo/Redo and save/reopen; slot duplication with Undo/Redo and save/reopen; slot and attachment rename/delete including the block on an animation key; and a bone blocked by an IK constraint.
- Found while testing: Undo/Redo left stale IDs in the multi-bone selection (the "Selecting" bar showed a raw ID). Undo/Redo now drop bones that no longer exist.

## Limits

- Constraints are not duplicated with a branch, and deleting a bone never edits a constraint for you: change the constraint first.
- An attachment cannot be moved to another slot, a slot cannot be moved to another bone, and a single attachment cannot be duplicated on its own.
- Only one bone branch is acted on at a time (the action buttons need exactly one selected bone).
- Structure edits are available in Setup mode only, like reparenting.
