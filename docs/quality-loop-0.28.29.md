# Bonework 0.28.29 — Spine 3.8 Analytical 2-Bone IK & Deformed Path Parity

Released on 2026-12-11. Replaced the approximate 50-iteration Jacobian fallback in 2-bone IK with Spine 3.8's exact closed-form analytical solver, closing the sheared/nonuniform IK divergence and extending Spine 3.8 runtime verification to animated deformed paths.

## Technical changes

- **Exact closed-form Spine 3.8 2-bone IK (`src/core/ik.ts`):**
  - Replaced `applyTwo` / `applyTwoGeneral` with the exact O(1) analytical solver handling uniform and nonuniform parent scales (exact circle–ellipse intersection + nearest/farthest extrema), reflected parent/child axes (`scaleX < 0`, `scaleY < 0`), child Y offsets, stretch, softness, transformed grandparents (`pp` inverse), and sheared parent/child bones (zeroing parent shear and accounting for `child.shearX`, matching Spine 3.8 `IkConstraint.apply2`).
  - Eliminated both the `2.95`-unit sheared-parent divergence and the `0.0055`-unit nonuniform-scale numerical approximation error, while removing 50-step iterative world-branch recomputations per frame.
- **Expanded Spine 3.8 runtime verification:**
  - `scripts/compare-spine38-ik.mjs`: expanded from 9 to **13 cases**, adding sheared parent, sheared nonuniform parent + half mix, sheared child + negative scale, and scaled/rotated grandparent.
  - `scripts/compare-spine38-path.mjs`: expanded from 35 to **41 cases**, adding 6 animated deformed open & closed path samples verified against Spine 3.8 `PathConstraint` + `DeformTimeline`.
  - `scripts/compare-spine38-mix.mjs`: re-enabled sheared nonuniform 2-bone IK directly inside the Crossfade & Layer mix parity suite.
- **Disk hygiene (`dist/`):** Removed superseded portable builds (`0.28.22`–`0.28.28`, freeing ~3.07 GB) so only `dist/Bonework-0.28.29-portable.exe` remains.

## Validation

- **Typecheck & Unit tests:** `npm run typecheck` passed; `npx vitest run --maxWorkers=4` passed (**636 passed**, 6 optional skipped), including new sheared/grandparent 2-bone IK tests in `tests/core/ik.test.ts`.
- **Spine 3.8 runtime parity:**
  - `npm run compare:spine38:ik`: **13/13 passed** — max tip diff **`4.64e-7`** world units (sheared parent: `4.39e-7`, down from `2.95`; stretch: `0`).
  - `npm run compare:spine38:path`: **41/41 passed** — deformed open path max distance `0.0228` (`0.0046°`), deformed closed path max distance `0.0732` (`0.998°`).
  - `npm run compare:spine38:mix`: **6/6 scenarios (46 poses) passed** with sheared nonuniform 2-bone IK active — max bone diff **`1.65e-6`**, max color diff **`1.39e-8`**.
- **Packaged Windows executable (`dist/Bonework-0.28.29-portable.exe`):**
  - Size: `460,195,437` bytes · SHA256: `D9E76C8BA60B221B882B5FEAA18C4455E19CE46E794F0D2E0788691C0888DE19`.
  - All **9 packaged E2E tests** (`advanced-ik-graph`, `ik-deform`, `closed-path`, `two-color-tint`, `ghosting`, `mix-preview`) passed directly against `dist/win-unpacked/Bonework.exe` (`work/packaged-0.28.29`).
  - Packaged export smoke passed on `E:/nuoc-spine-export-20261019/nuoc.json` (`tracedVertices: 22`, Unity bundle export, saved/reopened settings).
  - Portable launcher smoke passed (`portableWindowTitle: "nuoc — Bonework"`), recorded in `work/release-0.28.29.json`.
