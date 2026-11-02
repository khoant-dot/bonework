# Bonework 0.28.6 graph paste modes

The user's Maya 2022 installation includes `D:/MAYA/Maya2022/scripts/others/performPasteKeyArgList.mel`. Its shipped interface declares `insert`, `replace`, and `merge` options around lines 137–253 and assembles the chosen `pasteKey` option around lines 326–361. `buildKeyframeTangentMM.mel` also invokes a replace paste at the current time around line 210. These are interface declarations, not proof of Maya's internal key collision algorithm.

The REA/Ghidra study of `OpenMayaAnim.dll` in [the 0.28.5 report](rea-ghidra-0285.md) found `MFnAnimCurve::addKeys` and `addKeysWithTangents`, alongside separate time/value and tangent functions. This established native API boundaries; the graph editor's paste implementation and the AnimEngine solver were not recovered. Bonework implements its own operations against Spine 3.8 timeline keys.

On 2026-11-01, REA 6.7.0 and Ghidra 12.1.4 completed a focused analysis of `MFnAnimCurve::addKeys` at `0x18007df50` in the same DLL. Evidence `ev_9b191f7d30cc562f54f8bbcc42c4515143bcd0d15924c245b8f7986f68ee7512` is saved as `work/rea-maya-addkeys-ghidra-20261101.json`. The 1,309-byte function accepts time/value arrays, tangent types and a change tracker according to Ghidra's recovered signature, and calls `ANIMENGINE.DLL::TparamCurve::blockAdd`. The exact paste selection rules and solver behavior remain outside this function; the signature may contain decompiler ABI inaccuracies.

The Graph toolbar now offers three modes, and Ctrl+V uses the selected mode:

| Mode | Bonework behavior |
| --- | --- |
| Empty frames | Reject the complete paste if any destination frame in an affected timeline is occupied. |
| Replace matching | Replace keys only at exact destination frames; preserve keys at all other frames. |
| Insert time | Shift existing keys on affected timelines at and after the insertion frame by the copied span plus one frame, then paste. |

All three modes paste whole Spine timeline keys, so paired axes, color components, constraints, deform coordinates and outgoing curves stay together. Times snap to the document frame rate. The mode persists when switching between Graph and Dopesheet. Validation happens before committing, and each successful paste is one Undo step. `Replace matching` is deliberately narrower than Maya's range replacement; scale/fit, value offsets and repeated copies remain unimplemented.

Verification: TypeScript passed; 491 unit/integration tests passed, 6 optional tests skipped. Eleven focused Electron tests passed, covering all three modes, paired axes, collision behavior, tab persistence, one-step Undo, group key movement and live scrub. The packaged app successfully saved Replace and Insert edits and undid each. The portable EXE separately opened a fixture window. Reports: `work/smoke-0286-packaged.json` and `work/release-0.28.6.json`; screenshot: `work/ui-0286-packaged.png`.

Portable artifact: `dist/Bonework-0.28.6-portable.exe` (459,732,523 bytes), SHA256 `452BB6F968AD67BD97C3E9DC6DD64C1730AE255B81B29C5FC4A0065B65DBEBA0`.
