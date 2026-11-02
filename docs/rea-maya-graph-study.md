# Maya graph interaction reference, Bonework 0.28.2

The requested Maya reference was resolved to the local Maya 2022 installation at `D:/MAYA/Maya2022`.

## REA observation

REA `open_binary` accepted `D:/MAYA/Maya2022/bin2/OpenMayaAnim.dll` as x86_64 PE, SHA-256 `196abe309e7cc7187d94416dfb48bd55aafbedc38c9820020eafddbf3002389e`.
The subsequent `search_strings` operation returned `provider_unavailable`: Ghidra and IDA were not configured, Hopper is unsupported on Windows, and Kuna was not configured and did not admit PE. No native decompilation or runtime UI trace was obtained. The REA target was closed. This is a partial investigation, not successful REA recovery of Maya's Graph Editor implementation.

## Other inspected reference material

Ordinary filesystem inspection of the installed `scripts/others/graphEditorPanel.mel` found selection connections (lines 971, 1046, 1282-1289), tangent editing menus, break/unify tangent actions (1083-1087), and weighted tangent controls (1089-1113). These are shipped-script observations, not REA Evidence. No Maya source was copied into Bonework.

Autodesk describes [editing in/out tangents](https://help.autodesk.com/cloudhelp/2020/ENU/Maya-Animation/files/GUID-B8DF6369-404C-4B10-95EA-81CCFE6DF988.htm) and [weighted tangent angle/length](https://help.autodesk.com/cloudhelp/2023/ENU/Maya-Animation/files/GUID-884E25DE-2632-42A5-89B3-74B9E94544F4.htm).

## Independent Bonework behavior

- Graph channels follow selected bones and attached slots, with related constraints. Space selects every bone; Enter plays or pauses.
- Selected key segments expose Linear, Stepped, and Bezier easing, smooth/ease presets, and directly draggable control handles in value/time coordinates.
- Edits write existing Bonework/Spine timeline curves, retain key values and unknown metadata, support undo, and survive save/reopen.
- Bonework retains Spine 3.8's normalized easing model: paired X/Y channels and color components share a timeline key's easing. This is not Maya's complete independent tangent system. Constant-value segments remain constant under normalized easing.
- Middle-button pan, constrained Local/Parent/World translation arrows, timeline folding, and separate panel flyouts are independent editor interactions.
