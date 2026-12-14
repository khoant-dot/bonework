# Antigravity takeover: export and Unity verification — 0.28.21

Date: 2026-11-20. Source: `C:/Users/LENOVO/Documents/Skills/bonework`.

## Handoff recovered

The relevant Antigravity session is **Bonework MCP Setup and Takeover**, ID `660872f2-09c2-4c6e-9b55-c036da2d8f20`, associated with workspace `D:/Antigravity`. Its transcript is under `C:/Users/LENOVO/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/`. There is no literal `D:/Antigravity session` directory.

The final substantive request was to review Spine coverage, tidy Export, and make JSON import / Unity export reliable. Antigravity inspected the code and ran diagnostics but did not implement these Bonework changes. This work continues the actual 0.28.20 working tree. The unrelated Chara Atelier project in `D:/Antigravity` and MCP configuration were not edited.

## Implemented

- Compact Export dialog: Unity 3.8 PMA/Gamma, Unity 3.8 straight alpha, or generic Spine 3.8; scale; pretty print; nonessential editor data; collapsible texture packing; output filenames; optional Unity import guide. The existing PNG/GIF/MP4/MOV formats remain available.
- JSON export settings survive closing/reopening Export and saving/reopening a `.bonework` project. Changing settings marks the project unsaved. Opening another document initializes that document's preferences.
- Complete export warnings are available in an expandable notice, rather than only a count.
- Empty IK, transform, path, deform, event and two-color timelines are omitted. Empty `vertices: []` inside a deform key remains intact because it means reset, not an empty timeline.
- New constraints append after all constraint kinds. The JSON writer makes evaluation order unique and contiguous across IK/transform/path, preserving relative order and unknown fields. A warning reports repaired imported order. This avoids the Spine 3.8 update-cache behavior that skips duplicate/gapped orders.
- Export scale now applies to IK softness, transform offsets, fixed/length path parameters and their keys, weighted/unweighted path/clipping/bounding-box coordinates, point positions, linked-mesh sizes and deform/FFD offsets. Percent values, weights, indices, curves and angles remain unchanged.
- Bonework-produced JSON records atlas alpha in `skeleton.bonework.atlasPremultiplied`. Re-import respects that value, so straight-alpha PNGs are no longer unpremultiplied incorrectly. This field is ignored by the tested Spine 3.8 runtimes; the old atlas syntax stays unchanged.
- Nonessential-data export removes editor mesh dimensions/edges and editor colors while retaining runtime lengths and region dimensions. It does not mutate the source document.
- The user-approved grey UI, colored bones, full-height right dock, mesh toolbar, edge insertion, gizmos, percent opacity and attachment spans from 0.28.20 are retained.

## Verification

| Check | Result |
| --- | --- |
| TypeScript | Passed all three configs |
| Full unit/integration suite | 566 passed, 6 optional tests skipped (86 files passed, 4 skipped) |
| Electron workflows | 11 passed: export preferences/save/restart; PNG frames and transparency; GIF/MP4/MOV; nuoc picking/mesh/save/export; mesh paint/numeric influence/smooth/prune; UI transforms/opacity/attachment spans; constraints |
| Export layout | Inspected at 1280×800 and 1024×600; expanded options scroll within the body and do not overlap the footer |
| Official spine-ts 3.8 | Six exported bundles, 117 skin/animation samples; all load and produce finite geometry; maximum world position difference about 0.00000157, matrix difference 0.000000047, weighted mesh difference 0.000000477 |
| Unity 6000.4.1f1 + installed spine-unity 3.8 | All six bundles automatically produced AtlasAsset and SkeletonDataAsset; 117 samples; each generated a nonempty SkeletonAnimation mesh |

Fixtures: original `E:/nuoc-spine-export-20261019/nuoc.json`, plus a controlled weighted mesh with linked skin, deform/reset keys, attachment visibility and mixed constraint order. Each was exported in PMA, straight alpha and half-scale/runtime-only variants. Source assets were not changed.

Evidence:

- `work/export-check-0.28.21/report.json` and exported bundles beside it.
- `work/unity-export-0.28.21.json`, `work/unity-export-0.28.21.log`.
- `work/export-dialog-0.28.21.png`, `work/export-dialog-expanded-800-0.28.21.png`, `work/export-dialog-expanded-600-0.28.21.png`.
- Repeatable checks: `scripts/verify-export-spine38.mjs`, `tools/unity/BoneworkExportCheck.cs`, `e2e/export-settings.spec.ts`.

The Unity test runs batch mode with no graphics device: asset loading, animation evaluation and generated geometry are verified, not final rendered pixel/color equivalence. Its Linear-color project reports the expected PMA-material warning. The installed old 3.8 editor importer also logged a first-import `SpinePreferences.GetOrCreateSettings`/`AssetDatabase.CreateAsset` exception under Unity 6; it recovered and created every tested asset. This is not a clean-console claim for that third-party importer.

## Using the Unity output

1. Install the matching **spine-unity 3.8** runtime. This export is not a 4.x interchange format.
2. For a Linear-color project choose **Unity 3.8 · Straight alpha**. For a Gamma project either workflow can be used, with matching material settings.
3. Enable **Write Unity import guide**, then put the `.json`, `.atlas.txt` and all PNG pages into the same Unity Assets folder.
4. Set the Spine material's **Straight Alpha Texture** option to match the export. Straight textures use **Alpha Is Transparency**; PMA textures do not. The guide lists the remaining texture/scale checks. On a new Unity 6 project using the older 3.8 importer, initialize Spine Preferences before the first asset import if its settings-creation exception occurs.
5. Use the generated SkeletonDataAsset with SkeletonAnimation or SkeletonGraphic. Bonework export scale and Unity SkeletonDataAsset import scale are separate settings.

Source references: [Spine export options](https://en.esotericsoftware.com/spine-export/), [Spine 3.8 Unity importer](https://github.com/EsotericSoftware/spine-runtimes/blob/3.8/spine-unity/Assets/Spine/Editor/spine-unity/Editor/Utility/AssetUtility.cs), [3.8 material checks](https://github.com/EsotericSoftware/spine-runtimes/blob/3.8/spine-unity/Assets/Spine/Runtime/spine-unity/Utility/MaterialChecks.cs).

## Remaining scope

This is not complete Spine Editor parity. Still outside this release: Spine 4.x/binary export; automated image-alpha mesh tracing; combined skins; shared Dopesheet/Graph bulk selection and retiming; full two-color tint authoring/rendering; audio playback, ghosting and animation-mixing preview; shared multi-skeleton scenes. Complex constrained rigs and final Unity rendering need broader studio-fixture coverage. Third-party JSON without Bonework alpha metadata still uses the existing PMA fallback when images must be cut from an atlas.

## Packaged build

`dist/Bonework-0.28.21-portable.exe` — 460,001,337 bytes.

SHA256: `DB1F31FA101D638BE8DAFA5C9558E6D576711EA845579DE3148FB9FEFE30579B`.

The packaged app reported 0.28.21, opened the original nuoc JSON, exported a half-scale straight-alpha Unity bundle, saved a separate project and restored its export choices after restart. The portable self-extractor also opened the nuoc window successfully. Evidence: `work/release-0.28.21.json`, `work/smoke-export-0.28.21.json`, `work/export-package-0.28.21.png`. Prior EXEs are retained. No commit was made; existing uncommitted work is preserved.
