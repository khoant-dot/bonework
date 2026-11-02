# Bonework 0.28.3 - graph navigation and live translation

- Collapse is a 22 x 16 px icon at the far left above Selecting.
- Translate gizmo and direct bone dragging render the full pose and attached artwork during the gesture. Only release writes an undoable change; Escape, pointer cancellation, or window blur discards the transient pose. Auto Key off retains the existing manual pose workflow.
- Graph: wheel zoom anchored to the cursor, Shift+wheel time-only zoom, Alt+wheel value-only zoom; middle/right drag pans; Alt+right drag scales axes independently; Shift+left drag box zooms.
- Frame all (A), Frame curve, Focus key (F), zoom buttons, per-channel visibility and Isolate channel. Graph keyboard shortcuts apply while the graph has focus.
- Selected linear segments expose gold tangent handles; dragging converts to Bezier. Linear/stepped/Bezier and easing presets remain available. Manual view does not reset on value or tangent edits. Stable channel colors and clipped plot drawing keep focused views legible.
- Optional Easing handles inspector shows a normalized curve and numeric controls. This is useful for inspecting timing even when endpoint values match.
- Drag the upper edge of the animation dock to change its height; keyboard Up/Down works on the focused separator.

Reference checked: https://en.esotericsoftware.com/spine-graph (navigation, framing, and curve handle interaction). This iteration uses documented behavior; no new binary analysis was performed.

Scope: the project still stores Spine 3.8 per-segment normalized interpolation. Paired X/Y channels share easing and equal-value endpoints remain constant. It does not implement Maya's entire tangent system, multi-key graph selection, or independent absolute-value tangents. Key values can be dragged vertically; retiming is still in the Dopesheet.

Validation (2026-10-30): TypeScript checks pass; 477 unit/integration tests pass, 6 optional tests skipped. Full Electron suite: 58 passed, 4 skipped, 1 intermittent Dopesheet drag test failed; that case then passed 3 consecutive isolated reruns. The new graph/gizmo/layout cases passed. Packaged win-unpacked smoke verified artwork drag before pointer release, one-step Undo, two tangent handles, Focus key, and 22px collapse width.

Portable: dist/Bonework-0.28.3-portable.exe (459705805 bytes)
SHA256: 6456507C0F82037A7112AF2867E16672A91E9FCBAB8E6F8FDEB15F468DF0EAA5
