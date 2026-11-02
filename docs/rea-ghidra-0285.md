# Bonework 0.28.5: native analysis and graph clipboard

Date: 2026-10-31. Scope: Bonework graph editing and bounded inspection of the user's Maya 2022 and Spine 3.8.75 installations. No Marble Loop or CloneLab files, jobs or configuration were changed.

## Actual REA / Ghidra evidence

REA 6.7.0 ran inside WSL Ubuntu-24.04 with Ghidra 12.1.4 and OpenJDK 21. The existing installation was used through the CLI; no MCP registration was rewritten. Outputs are in `work/` and are excluded from the application package by the explicit packaging file list.

| Target / operation | Evidence | Result |
| --- | --- | --- |
| Maya `OpenMayaAnim.dll`, native overview | `ev_27836de8ff18571cfbbcd00b4c2200c0f9e9f4c3aa3660a0225507b825a795b0` | Ghidra completed analysis: 7,036 procedures, 5,118 defined strings, 8 memory blocks. |
| Maya `MFnAnimCurve` procedure search | `ev_38a28741a200196b4b66464631046e56430177b619e91b7305dfcbc445570b6c` | 70 named procedures, including add/remove keys, time/value editing, separate in/out tangents, tangent locking and weight locking. |
| Maya `setTangentsLocked`, `0x180082d60` | `ev_43fe27dc61c563a5f146bd1a60368c120bc1daf918195f345afb8fc8580b71bf` | A 371-byte native function was analyzed with assembly, pseudocode and references. The wrapper checks the curve/key index, calls the imported `ANIMENGINE.DLL::TparamCurve::setTangentsLocked`, and has a change-tracking branch. |
| Spine `Spine.exe`, native overview | `ev_0dc1d7d9c33b2bf1744d2163bd4f12a63666d6c5355c2d130bf6a27603e1dbbf` | Ghidra completed x86 PE analysis: 977 procedures and 563 defined strings. This executable is the launcher. |
| Spine editor archive `Spine/updates/3.8.75` | `ev_3576c650d2cd6ca44662335b500574af033f03fdd2f6d7590b8ddcba2137d53d` | REA artifact inspection completed: 4,322 nodes, including 4,180 `.class` entries and editor resources. Archive SHA256 matches the previous study. |

Evidence files:

- `work/rea-maya-ghidra-20261031.json`
- `work/rea-maya-animcurve-ghidra-20261031.json`
- `work/rea-maya-tangent-lock-ghidra-20261031.json`
- `work/rea-spine-launcher-ghidra-20261031.json`
- `work/rea-spine-editor-artifact-20261031.json`

Maya DLL SHA256: `196abe309e7cc7187d94416dfb48bd55aafbedc38c9820020eafddbf3002389e`.
Spine archive SHA256: `00fdb4b8f52438a813c29f0e9664d16d91bc6d9c0488137e9f20df4c7a46b71f`.

The native Maya result establishes the API wrapper and its call boundary, not the tangent solver inside AnimEngine. Decompiled parameter names/types are imperfect, including hidden return-value ABI handling; the report does not treat the pseudocode as original source. The Spine launcher overview does not establish editor graph behavior. The archive inventory shows that the editor also contains Java classes, many with obfuscated names; it is not a recovered editor implementation. No Maya or Spine implementation code was copied into Bonework.

The installed `D:/MAYA/Maya2022/scripts/others/buildKeyframeTangentMM.mel` also declares graph actions for copy, cut, paste and delete around lines 292–361. These are ordinary shipped-script observations, separate from REA evidence. Its paste options include replacement; Bonework currently rejects collisions rather than offering Maya's full set of paste modes.

## Independent Bonework behavior

- Select keys by box, Ctrl/Shift-click, or Ctrl+A in Graph. Ctrl+C copies, Ctrl+X cuts, Ctrl+V pastes at the current frame, and Delete/Backspace removes the selection. Copy, Paste and Delete also have toolbar buttons.
- Copy snapshots complete Spine timeline keys. Paired translation/scale/shear axes, RGBA, constraint fields and deform coordinates remain together. Selecting both X and Y does not duplicate the shared key. Outgoing curves, sparse deform arrays and unknown metadata are retained.
- Paste preserves relative timing and snaps destination times to the document's frame rate. A collision rejects the entire paste, with no partial write or Undo entry.
- Clipboard contents survive Graph/Dopesheet switches and can be pasted into another animation in the same document. Opening a different document or creating a new one clears the clipboard.
- Each cut, paste or delete is one document Undo step. Copy does not change the document. Editing shortcuts do not intercept text fields or alter an active pointer drag.
- Deleting the last key removes empty preserved timelines and empty nested containers, so Spine export does not emit invalid empty constraint/deform arrays.

## Verification

- TypeScript checks pass.
- Full unit/integration run: 489 passed, 6 optional tests skipped.
- Nine focused Electron tests passed: clipboard lifecycle, paired values/curves, collision rejection, delete/cut, undo, drag cancellation; existing group selection/movement and live ruler/playhead scrubbing also passed. See `e2e/graph-clipboard.spec.ts`, `e2e/graph-multiselect.spec.ts`, and `e2e/graph-scrub.spec.ts`.
- UI capture: `work/ui-0285-graph-clipboard.png`.
- The packaged application reports version 0.28.5. Copy/paste saved frames 0, 30, 90 and 120; one Undo restored 0 and 30. The portable EXE separately opened the fixture window successfully. Reports: `work/smoke-0285-packaged.json` and `work/release-0.28.5.json`.

Portable artifact: `dist/Bonework-0.28.5-portable.exe` (459,730,628 bytes).
SHA256: `FF933F846559FC82DC7C794D8B8DE21ADB813A467396553E315ED114C71E8CCF`.

## Remaining scope

This release does not claim full Maya or Spine parity. A shared Graph/Dopesheet selection, paste replacement/insertion modes, range scaling, independent absolute-value in/out tangents, linked angle/weight controls, and a full native editor behavior trace remain separate work. The current interpolation format remains Spine 3.8 normalized segment easing; equal endpoint values cannot form an arbitrary excursion with that model alone.
