# Maya Graph Editor mechanics study for Bonework 0.28.4

Date: 2026-10-30. Target installation: `D:/MAYA/Maya2022`. Scope: current-time scrubbing, curve selection, key/tangent editing, and graph navigation. No application source changes were made by this study. No Maya code was copied into Bonework.

## Evidence boundary

REA CLI 6.7.0 is available. The active agent has no REA MCP tools. The read-only doctor reports invalid Codex registration and missing native providers; no registration was rewritten and no engine installed.

Actual REA runs saved in the repository:

| Artifact | Outcome | What it establishes |
| --- | --- | --- |
| `work/rea-maya-0284-doctor.json` | Diagnostics | Ghidra install directory absent; IDA registration absent; native readiness unavailable. |
| `work/rea-maya-0284-inspect.json` | `provider_unavailable`, operation `read_binary_inventory_summary` | Native overview could not run. |
| `work/rea-maya-0284-search.json` | `provider_unavailable`, operation `search_strings` | Search for tangent/currentTime/animCurve could not run. This is not a negative search result. |
| `work/rea-maya-0284-pe-resources.json` | Complete static PE resource inventory | DLL identity and two resource entries; no graph behavior or function bodies. |

Successful Evidence ID: `ev_1947946b1e5e83c39fb7ce7cf7cc4d310cf9777e36e800e9f8317d439f55c1d5`.
Subject: `D:/MAYA/Maya2022/bin2/OpenMayaAnim.dll`, x86_64 PE32+, 1437088 bytes, SHA256 `196abe309e7cc7187d94416dfb48bd55aafbedc38c9820020eafddbf3002389e`. Provider: `rea-pe-resources` v1. Coverage: six resource-directory entries examined, two resources found. Payloads remain opaque; no native execution was observed.

The failed native attempts additionally report Hopper unsupported on Windows, Kuna unconfigured and not admitting PE, and the default Java command lacking an absolute executable path. Correcting the Java path alone would not supply the missing Ghidra engine. Native decompilation and live Maya UI behavior therefore remain **unresolved**. CLI invocations end their own lifecycle; no persistent native session was opened.

## Shipped-script observations (ordinary filesystem inspection, not REA Evidence)

File: `D:/MAYA/Maya2022/scripts/others/graphEditorPanel.mel`.
SHA256: `7a95b09313d984fa85e10e211d11e32b0199be53b798b937a9fc56e2348fe6b7`.

| Lines | Observation | Implication for an independent implementation |
| --- | --- | --- |
| 299-318 | Separate auto-fit and time auto-fit controls. | Value scaling and time scaling are distinct state; manual views should not reset on every edit. |
| 401-421, 740-751 | Always/never/active tangent display modes. | Tangent visibility is a deliberate display state, not merely a dropdown interpolation value. |
| 516-521 | Top/bottom timeline position actions. | A time ruler is a separate interactive region of the graph. |
| 811-824 | Time and value snapping configured independently. | Frame snapping should not force arbitrary value snapping. |
| 1074-1087 | Tangent type and separate in/out menus; break/unify via angle lock. | Each selected key can expose incoming and outgoing controls, with linked/broken semantics. |
| 1089-1113 | Weighted/non-weighted curve controls and independent weight locks. | Tangent length freedom differs from angle linkage. A generic Ease button is not equivalent. |
| 1282-1321 | Outliner selection connection feeds the graph editor; keyframe highlight connection is separate. | Object/channel visibility and selected graph keys need separate state. |
| 1980-2019 | Frame selected/all/range and center-current-time actions. | Focus selection, fit all, playback range and center playhead are distinct operations. |
| 2023-2030 | Isolate curve toolbar toggle. | Filtering to selected objects and isolating one displayed curve are distinct actions. |
| 2302-2326 | Time/value snap toolbar toggles. | Both controls are user-facing and queryable. |

These static declarations show the UI commands wired by Maya, not the internal algorithms or runtime timing.

## Autodesk-documented behavior

The version-matched [Maya 2022 Graph Editor guide](https://help.autodesk.com/cloudhelp/2022/ENU/Maya-Animation/files/GUID-6D38EAEA-6032-471E-BD0E-54A74D4443C0.htm) describes selecting objects to expose their animation curves and using graph outliner channels to choose visible curves. The time ruler accepts a click at any location; dragging its marker scrubs animation. A key can be clicked or selected with a drag region. F frames a selected curve; zoom is centered on the mouse. Key movement supports time and value changes. These are documented behavior, not a live trace of the local installation.

The [interface overview](https://help.autodesk.com/cloudhelp/2026/ENU/Maya-Animation/files/GUID-1C521455-9DF8-47D6-AD9C-6AD5C91FFAA3.htm) explains that the marker reports the viewport's current frame. Ruler dragging is the normal scrub gesture; graph-body scrubbing requires holding K so accidental key/curve manipulation is avoided. This newer reference corroborates the older documented interaction, but is not proof that every 2026 feature exists locally.

The [Curves menu reference](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-619CAE9C-107D-4504-A769-227DDC847153.htm) distinguishes non-weighted tangents (angle editing) from weighted tangents (angle and influence length). Weighting is per curve rather than mixed within one curve. This agrees with the installed MEL's separate weighted and length-lock menus. Exact solver mathematics were not recovered.

## Recommended Bonework behavior and verification

1. **Ruler scrub:** pressing anywhere on the ruler immediately updates current time; every pointer movement updates time, viewport pose, numeric frame and playhead before release. Capture the pointer so leaving the ruler does not end the gesture. Scrubbing must never create or move a key and must not add a document Undo step.
2. **Current-time marker:** a visible numbered marker and generous explicit hit area allow dragging after zoom/pan. Convert screen coordinates through the current graph time range, snap to frames, clamp to nonnegative time. Keep the camera stable during the scrub.
3. **Input priority:** key/handle manipulation wins over background gestures. Preserve the user's K=Key and Space=select-all-bones requests; those are Bonework choices, not Maya keybindings. Ruler/explicit-marker dragging avoids a K collision.
4. **Graph key selection:** use selected key identities separate from current time, primary bone, visible channels and isolated channel. Additive selection/box selection and time/value moves are further work if not already implemented. Do not call current single-key value dragging full Maya graph editing.
5. **Tangent selection:** selected middle keys eventually need both incoming and outgoing handles; break/unify changes their linkage, while length locks change weight freedom. One outgoing normalized easing segment is a narrower model.
6. **Data-model limit:** Bonework's Spine 3.8 normalized segment easing shares X/Y easing and cannot create a non-flat excursion between equal values using easing alone. Independent absolute-value Maya tangents require an explicit model/export strategy; labels alone cannot add that behavior.

Suggested acceptance probes: scrub 0 -> 15 -> 24 while pointer stays down and verify interpolated pose at both intermediate frames; drag after pan/zoom; release outside plot; cancel capture; verify selected key IDs and saved key times unchanged; Undo must still target the prior actual edit. Check ruler marker hit region independently of key hit regions.

## Completion ledger

- Target identity: answered by REA static resource Evidence.
- Missing native providers: answered by actual REA diagnostics and failed operations.
- Ruler/current-time behavior: answered from Autodesk documentation; local native implementation unresolved.
- Selection/tangent command structure: answered by shipped MEL declarations and corroborating docs; native runtime and solver unresolved.
- Maya-wide or Spine-wide mechanic parity: outside this bounded study; not established.
