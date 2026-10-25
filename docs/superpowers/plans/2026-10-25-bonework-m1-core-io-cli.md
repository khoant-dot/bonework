# Bonework M1 (core + io + CLI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lõi TypeScript thuần (mô hình xương, tính pose, phát anim) cùng phần nhập/xuất Spine 3.6–3.8 → 3.8 và lệnh `bonework`, chạy được trong Node, đã kiểm chứng trên 34 file thật của studio.

**Architecture:** `src/core` (mô hình + toán, không phụ thuộc gì) ← `src/io` (JSON Spine, atlas, PNG, đóng gói, project; không dùng API của Node hay DOM, mọi thao tác file đi qua interface `FileAccess`) ← `src/cli` (adapter Node + lệnh). Bước 2 sẽ dùng lại nguyên `core` + `io` trong renderer của Electron.

**Tech Stack:** Node ≥ 22.12 (máy đang có 24.20), TypeScript strict (ESM, `moduleResolution: Bundler`), Vitest, tsx, fast-png 8 (chỉ có bản ESM).

**Spec:** `docs/superpowers/specs/2026-10-25-bonework-editor-design.md`. Plan này làm **bước 1** ở §8. Bước 2–5 mỗi bước một plan riêng, viết sau khi bước 1 xong.

## Global Constraints

- `src/core` và `src/io` không import `node:*` và không dùng DOM (tsconfig `lib: ["ES2022"]`, `types: []`). Chỉ `src/cli` và `tests` được dùng API của Node.
- Đường dẫn bên trong `io` luôn dùng dấu `/`. Adapter Node tự đổi `\` → `/`.
- `SkeletonDoc` được coi là bất biến sau khi đưa vào hàm của core (cache dùng định danh object). Test phải dựng xong doc rồi mới gọi hàm core.
- Bản đọc được: Spine 3.6–3.8. Bản < 3.6 hoặc ≥ 4.0 là lỗi `Spine <version> is not supported (3.6–3.8 only).`
- JSON xuất ra:
  - `"spine": "3.8.99"`, `"images": "./images/"`, skin dạng mảng, curve dạng 3.8 (`curve`, `c2`, `c3`, `c4`).
  - Bỏ các trường mang giá trị mặc định.
  - **Làm tròn 6 chữ số thập phân**, không bao giờ ghi `-0`. Đây là chỗ chỉnh so với spec (§4.2 ghi 4 chữ số): đo trên file thật thì Spine ghi UV và trọng số với 5 chữ số.
- Atlas xuất ra theo định dạng văn bản 3.x:
  - Dòng trống đầu mỗi trang, `size: W,H`, `format: RGBA8888`, `filter: Linear,Linear`, `repeat: none`.
  - Mỗi vùng: `rotate: false`, `xy: x, y`, `size: w, h`, `orig: w, h`, `offset: x, y`, `index: -1`.
  - `offset` tính từ góc **dưới-trái** của ảnh gốc (đã kiểm trên atlas thật: sai lệch 0).
- Atlas có `rotate: true` (khi nhập): `size` là kích thước chưa xoay; ô trên trang có kích thước `size.h × size.w`; ảnh được lưu xoay 90° **ngược chiều kim đồng hồ** (đã kiểm trên mẫu goblins: sai lệch 0). Khôi phục: `rotateCW(crop(page, x, y, h, w))`.
- Premultiply: `round(c·a/255)`. Gỡ premultiply: `round(c·255/a)` (giới hạn 255); `a = 0` thì ra `(0,0,0,0)`.
- Mặc định khi xuất: `scale 1`, `padding 2`, `maxSize 2048`, `pot false`, `pma true`, `trim true`, `atlasExtension ".atlas.txt"`. Tên trang: `<name>.png`, `<name>2.png`, `<name>3.png`…
- **Không cắt viền ảnh dùng cho mesh** (mesh hoặc linkedmesh được giữ nguyên), kể cả khi `trim` bật. Như vậy UV của mesh đúng với mọi runtime.
- Thời gian key tính bằng giây, giữ nguyên giá trị khi nhập. `fps` mặc định 30.
- Thông báo lỗi/cảnh báo viết bằng tiếng Anh, đúng chuỗi ghi trong plan.
- Không dùng code hay runtime của Spine trong sản phẩm. File của người dùng và file mẫu Spine chỉ dùng làm đáp án test cục bộ qua biến môi trường `BONEWORK_USER_FIXTURES` và `BONEWORK_SPINE_EXAMPLES`, không bao giờ commit.
- Commit cuối mỗi task, message kết thúc bằng dòng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Tên trùng với nội bộ của object JS hoặc tên lạ** (`__proto__`, `constructor`, có `/`, dấu cách, tiếng Việt): phải đọc, ghi, tra cứu và xuất đúng. Test ở Task 2 (tra cứu), Task 8 (đọc), Task 9 (ghi giữ được key `__proto__`), Task 16 (đường dẫn tiếng Việt có dấu cách).
2. **Ảnh bất thường:** ảnh trong suốt hoàn toàn, ảnh to hơn trang, một ảnh dùng cho nhiều attachment/skin, ảnh mesh có viền trong suốt. Mong đợi: xuất được, mỗi ảnh chỉ một vùng, báo lỗi nêu tên ảnh khi không vừa. Test ở Task 12 và Task 14.
3. **Thiếu dữ liệu khi nhập:** 5 atlas của bạn không còn file PNG trang; `skeleton.images` trỏ sang máy khác (`C:/Users/Khoa/...`); thiếu lẻ một ảnh. Mong đợi: vẫn nhập được và có cảnh báo; khi xuất thì bị chặn với thông báo nêu tên ảnh. Test ở Task 15, Task 14 và Task 16.
4. **JSON bất thường:** key không theo thứ tự thời gian, kiểu dữ liệu sai (`"x": "abc"`), BOM UTF-8 ở đầu file. Mong đợi: tự sắp xếp kèm cảnh báo; lỗi rõ ràng có đường dẫn trường; bỏ qua BOM. Test ở Task 8.
5. **Atlas soạn trên Windows:** xuống dòng CRLF, BOM, `filter: Linear, Linear` có dấu cách, trường bị thiếu. Mong đợi: đọc như bình thường. Test ở Task 11.

---

## Cấu trúc file (M1)

```
package.json, tsconfig.base.json, tsconfig.lib.json, tsconfig.node.json, vitest.config.ts, .gitignore, .gitattributes
src/core/
  color.ts        RGBA, đọc/ghi màu hex
  ids.ts          sinh id
  math.ts         lượng giác theo độ, wrapDeg
  model.ts        kiểu dữ liệu + hàm tạo đối tượng + imageNameOf
  lookup.ts       chỉ mục id/tên, tra attachment trong skin
  pose.ts         setup pose, world transform
  vertices.ts     đỉnh thế giới của ảnh thường và mesh
  curve.ts        curvePercent
  animation.ts    applyAnimation, animationDuration, poseAt
  bounds.ts       setupBounds
src/io/
  numbers.ts      roundNum
  sha1.ts         utf8Encode, sha1, base64, sha1Base64
  spine-json/     errors.ts, curves.ts, draw-order.ts, mesh.ts, read.ts, write.ts
  image.ts        RgbaImage và thao tác ảnh
  png.ts          decodePng, encodePng, pngSize
  atlas.ts        parseAtlas, writeAtlas
  atlas-cut.ts    cutAtlasRegion, cutAtlas
  pack.ts         packRects (MaxRects)
  preserved-refs.ts  collectPreservedRefs
  validate.ts     validateForExport
  scale.ts        scaleDoc
  export.ts       exportSkeleton
  path.ts         đường dẫn kiểu posix
  file-access.ts  interface FileAccess
  load-spine.ts   loadSpineSkeleton
  project.ts      file .bonework
src/cli/
  run.ts          runCli (test được bằng MemoryFs)
  node-fs.ts      FileAccess cho Node
  main.ts         điểm vào
tests/
  helpers/        build.ts, comparable.ts, images.ts, hero.ts, memory-fs.ts, pose-compare.ts, find-skeletons.ts
  fixtures/       mini-38.json, mini-36.json
  core/  io/  cli/  user-data/
```

---

### Task 1: Khung dự án và tiện ích nền

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `tsconfig.lib.json`, `tsconfig.node.json`, `vitest.config.ts`, `.gitignore`, `.gitattributes`
- Create: `src/core/color.ts`, `src/core/ids.ts`, `src/core/math.ts`, `src/io/numbers.ts`, `src/io/sha1.ts`
- Test: `tests/core/color.test.ts`, `tests/core/math.test.ts`, `tests/io/numbers.test.ts`, `tests/io/sha1.test.ts`

**Interfaces:**
- Produces:
```ts
// src/core/color.ts
export interface RGBA { r: number; g: number; b: number; a: number }   // mỗi kênh 0..1
export const WHITE: RGBA;               // ffffffff
export const DEFAULT_BONE_COLOR: RGBA;  // 989898ff
export function parseColor(hex: string): RGBA;   // 6 hoặc 8 chữ số hex, không phân biệt hoa/thường
export function formatColor(c: RGBA, withAlpha?: boolean): string;  // chữ thường; kênh = round(v·255) giới hạn 0..255
export function sameColor(a: RGBA, b: RGBA): boolean;   // so sánh qua formatColor
export function lerpColor(a: RGBA, b: RGBA, t: number): RGBA;
// src/core/ids.ts
export type Id = string;
export function newId(prefix: string): Id;   // prefix + bộ đếm base36 + 6 ký tự base36 ngẫu nhiên
// src/core/math.ts
export function cosDeg(deg: number): number;
export function sinDeg(deg: number): number;
export function wrapDeg(deg: number): number;  // deg - 360·Math.round(deg/360)
// src/io/numbers.ts
export function roundNum(v: number): number;   // 6 chữ số thập phân, -0 thành 0
// src/io/sha1.ts
export function utf8Encode(s: string): Uint8Array;
export function sha1(data: Uint8Array): Uint8Array;
export function base64(data: Uint8Array): string;   // bảng chữ chuẩn, có '='
export function sha1Base64(text: string): string;   // base64(sha1(utf8Encode(text))) bỏ '='
```

- [ ] **Step 1: Dựng khung**

```bash
npm init -y
npm pkg set name=bonework version=0.1.0 private=true type=module engines.node=">=20"
npm pkg set scripts.test="vitest run" scripts.typecheck="tsc -p tsconfig.lib.json --noEmit && tsc -p tsconfig.node.json --noEmit" scripts.bonework="tsx src/cli/main.ts"
npm install fast-png
npm install -D typescript vitest tsx @types/node
```

- `tsconfig.base.json`: `strict`, `target ES2022`, `module ESNext`, `moduleResolution Bundler`, `isolatedModules`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `skipLibCheck`, `resolveJsonModule`.
- `tsconfig.lib.json`: extends base, `lib: ["ES2022"]`, `types: []`, include `src/core`, `src/io`.
- `tsconfig.node.json`: extends base, `lib: ["ES2022"]`, `types: ["node"]`, include `src`, `tests`.
- `vitest.config.ts`: `test.include: ['tests/**/*.test.ts']`, `testTimeout: 120000`.
- `.gitignore`: `node_modules/`, `out/`, `dist/`, `*.log`, `.bonework-backups/`.
- `.gitattributes`: `* text=auto eol=lf` và `*.png binary`.

- [ ] **Step 2: Viết test (sẽ fail)**

```ts
// tests/core/color.test.ts
import { expect, test } from 'vitest';
import { formatColor, parseColor } from '../../src/core/color';
test('parses 8-digit hex', () => expect(parseColor('ff000080')).toEqual({ r: 1, g: 0, b: 0, a: 128 / 255 }));
test('parses 6-digit hex as opaque', () => expect(parseColor('989898').a).toBe(1));
test('round-trips exactly', () => { for (const h of ['ff000080', '00000000', '12abefcd']) expect(formatColor(parseColor(h))).toBe(h); });
test('accepts uppercase, writes lowercase', () => expect(formatColor(parseColor('FF00AA80'))).toBe('ff00aa80'));
test('formats without alpha', () => expect(formatColor(parseColor('ff0000'), false)).toBe('ff0000'));
test('rejects bad input', () => expect(() => parseColor('zz')).toThrow("Invalid color 'zz'"));

// tests/core/math.test.ts
import { expect, test } from 'vitest';
import { cosDeg, wrapDeg } from '../../src/core/math';
test('wrapDeg', () => {
  expect(wrapDeg(190)).toBe(-170); expect(wrapDeg(-190)).toBe(170);
  expect(wrapDeg(180)).toBe(-180); expect(wrapDeg(-180)).toBe(-180); expect(wrapDeg(540)).toBe(-180);
});
test('cosDeg', () => expect(cosDeg(90)).toBeCloseTo(0, 12));

// tests/io/numbers.test.ts
import { expect, test } from 'vitest';
import { roundNum } from '../../src/io/numbers';
test('roundNum', () => {
  expect(roundNum(0.1 + 0.2)).toBe(0.3); expect(roundNum(1.23456789)).toBe(1.234568);
  expect(roundNum(0.17422)).toBe(0.17422); expect(Object.is(roundNum(-1e-9), 0)).toBe(true);
});

// tests/io/sha1.test.ts
import { expect, test } from 'vitest';
import { base64, sha1Base64 } from '../../src/io/sha1';
test('sha1 vectors', () => {
  expect(sha1Base64('abc')).toBe('qZk+NkcGgWq6PiVxeFDCbJzQ2J0');
  expect(sha1Base64('')).toBe('2jmj7l5rSw0yVb/vlWAYkK/YBwk');
  expect(sha1Base64('a'.repeat(1000))).toBe('KR6abGaZSUm1e6XmUDYemPw2sbo');
  expect(sha1Base64('Xương sườn')).toBe('X/ol0+uQA7Rw+myyvmAgHUy3aaU');
});
test('base64 padding', () => expect(base64(new Uint8Array([1, 2, 3, 4]))).toBe('AQIDBA=='));
```

- [ ] **Step 3: Chạy và xác nhận fail**

Run: `npx vitest run tests/core tests/io`
Expected: FAIL vì không tìm thấy module.

- [ ] **Step 4: Viết code cho các module ở Interfaces** (SHA-1 viết tay theo FIPS 180-1, không dùng thư viện)

- [ ] **Step 5: Chạy lại**

Run: `npx vitest run tests/core tests/io && npm run typecheck`
Expected: mọi test PASS, typecheck không lỗi.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "chore: scaffold Bonework with core utilities" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Mô hình dữ liệu và tra cứu

**Files:**
- Create: `src/core/model.ts`, `src/core/lookup.ts`, `tests/helpers/build.ts`
- Test: `tests/core/model.test.ts`

**Interfaces:**
- Consumes: `RGBA`, `WHITE`, `DEFAULT_BONE_COLOR` (Task 1), `Id`, `newId` (Task 1).
- Produces:
```ts
// src/core/model.ts
export type TransformMode = 'normal' | 'onlyTranslation' | 'noRotationOrReflection' | 'noScale' | 'noScaleOrReflection';
export type BlendMode = 'normal' | 'additive' | 'multiply' | 'screen';
export interface Bone { id: Id; name: string; parentId: Id | null; length: number; x: number; y: number; rotation: number;
  scaleX: number; scaleY: number; shearX: number; shearY: number; transformMode: TransformMode; skinRequired: boolean; color: RGBA }
export interface Slot { id: Id; name: string; boneId: Id; color: RGBA; darkColor: RGBA | null; attachmentName: string | null; blend: BlendMode }
export interface RegionAttachment { type: 'region'; name: string; path?: string; x: number; y: number; rotation: number;
  scaleX: number; scaleY: number; width: number; height: number; color: RGBA }
export interface WeightedVertex { boneIds: Id[]; xs: number[]; ys: number[]; weights: number[] }
export type MeshVertices = { weighted: false; xy: number[] } | { weighted: true; influences: WeightedVertex[] };
export interface MeshAttachment { type: 'mesh'; name: string; path?: string; color: RGBA; uvs: number[]; triangles: number[];
  vertices: MeshVertices; hull: number; edges?: number[]; width?: number; height?: number }
export interface PreservedAttachment { type: 'preserved'; spineType: string; raw: Record<string, unknown> }
export type Attachment = RegionAttachment | MeshAttachment | PreservedAttachment;
export interface SkinEntry { slotId: Id; key: string; attachment: Attachment }
export interface Skin { id: Id; name: string; entries: SkinEntry[]; preserved: Record<string, unknown> }
export type Curve = { type: 'linear' } | { type: 'stepped' } | { type: 'bezier'; cx1: number; cy1: number; cx2: number; cy2: number };
export interface RotateKey { time: number; angle: number; curve: Curve }
export interface Vec2Key { time: number; x: number; y: number; curve: Curve }   // translate / scale / shear
export interface ColorKey { time: number; color: RGBA; curve: Curve }
export interface AttachmentKey { time: number; name: string | null }
export interface DrawOrderKey { time: number; order: Id[] | null }          // null = setup
export interface BoneTimelines { rotate?: RotateKey[]; translate?: Vec2Key[]; scale?: Vec2Key[]; shear?: Vec2Key[] }
export interface SlotTimelines { attachment?: AttachmentKey[]; color?: ColorKey[]; preserved?: Record<string, unknown> }
export interface Animation { id: Id; name: string; bones: Record<Id, BoneTimelines>; slots: Record<Id, SlotTimelines>;
  drawOrder?: DrawOrderKey[]; preserved: Record<string, unknown> }
export interface PreservedData { ik?: unknown[]; transform?: unknown[]; path?: unknown[]; events?: Record<string, unknown> }
export interface SkeletonDoc { bones: Bone[]; slots: Slot[]; skins: Skin[]; animations: Animation[]; fps: number; extras: PreservedData }
export { WHITE } from './color';   // re-export để test và module khác chỉ cần import từ model
export const LINEAR: Curve;
export const STEPPED: Curve;
export function createDoc(): SkeletonDoc;   // một xương "root", skin "default", fps 30
export function createBone(name: string, parentId: Id | null, props?: Partial<Bone>): Bone;
export function createSlot(name: string, boneId: Id, props?: Partial<Slot>): Slot;
export function createRegion(name: string, props?: Partial<RegionAttachment>): RegionAttachment;  // width/height mặc định 32
export function createSkin(name: string): Skin;
export function createAnimation(name: string): Animation;
export function imageNameOf(key: string, att: Attachment): string | null;
// src/core/lookup.ts
export interface DocIndex { boneIndex: Map<Id, number>; slotIndex: Map<Id, number>; parentIndex: Int32Array;
  boneByName: Map<string, number>; slotByName: Map<string, number>; skinByName: Map<string, number> }
export function getIndex(doc: SkeletonDoc): DocIndex;   // cache theo object doc (WeakMap)
export function findAttachment(doc: SkeletonDoc, skin: Skin, slotId: Id, key: string): Attachment | null;  // tìm trong skin, rồi skins[0]
// tests/helpers/build.ts
export interface BuildDef { bones: Array<[string, string | null, Partial<Bone>?]>; slots?: Array<[string, string, Partial<Slot>?]>;
  regions?: Array<[slot: string, key: string, Partial<RegionAttachment>?]> }   // regions vào skin default
export function buildDoc(def: BuildDef): SkeletonDoc;
```

`imageNameOf`:
- region/mesh: `path ?? name`.
- preserved `linkedmesh`: `raw.path ?? raw.name ?? key`.
- preserved khác: `null`.

`findAttachment` dùng `Map` dựng một lần cho mỗi object `Skin`, khoá là `` `${slotId}\u0000${key}` ``. Không bao giờ tra bằng `obj[key]`.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/core/model.test.ts
import { expect, test } from 'vitest';
import { formatColor } from '../../src/core/color';
import { createBone, createDoc, createRegion, createSkin, createSlot, imageNameOf } from '../../src/core/model';
import { findAttachment, getIndex } from '../../src/core/lookup';
import { buildDoc } from '../helpers/build';

test('createDoc', () => {
  const doc = createDoc();
  expect(doc.bones.map(b => b.name)).toEqual(['root']);
  expect(doc.bones[0].parentId).toBeNull();
  expect(doc.skins.map(s => s.name)).toEqual(['default']);
  expect(doc.fps).toBe(30);
});
test('createBone defaults', () => {
  const b = createBone('arm', 'p1');
  expect(b).toMatchObject({ name: 'arm', parentId: 'p1', x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0,
    length: 0, transformMode: 'normal', skinRequired: false });
  expect(formatColor(b.color)).toBe('989898ff');
});
test('index', () => {
  const doc = buildDoc({ bones: [['root', null], ['arm', 'root']], slots: [['s', 'arm']] });
  const ix = getIndex(doc);
  expect(ix.boneByName.get('arm')).toBe(1);
  expect(Array.from(ix.parentIndex)).toEqual([-1, 0]);
  expect(ix.slotIndex.get(doc.slots[0].id)).toBe(0);
  expect(getIndex(doc)).toBe(ix);
});
test('findAttachment: skin first, then default; odd keys are safe', () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['s', 'root']] });
  const s = doc.slots[0];
  const proto = createRegion('__proto__'), ctor = createRegion('constructor');
  doc.skins[0].entries.push({ slotId: s.id, key: '__proto__', attachment: proto }, { slotId: s.id, key: 'constructor', attachment: ctor });
  const red = createSkin('red'); doc.skins.push(red);
  expect(findAttachment(doc, red, s.id, '__proto__')).toBe(proto);
  expect(findAttachment(doc, doc.skins[0], s.id, 'constructor')).toBe(ctor);
  expect(findAttachment(doc, red, s.id, 'toString')).toBeNull();
});
test('imageNameOf', () => {
  expect(imageNameOf('k', createRegion('n', { path: 'p/x' }))).toBe('p/x');
  expect(imageNameOf('k', createRegion('n'))).toBe('n');
  expect(imageNameOf('k', { type: 'preserved', spineType: 'boundingbox', raw: {} })).toBeNull();
  expect(imageNameOf('k', { type: 'preserved', spineType: 'linkedmesh', raw: { path: 'q' } })).toBe('q');
  expect(imageNameOf('k', { type: 'preserved', spineType: 'linkedmesh', raw: {} })).toBe('k');
});
test('createSlot defaults', () => expect(createSlot('s', 'b1')).toMatchObject({ attachmentName: null, darkColor: null, blend: 'normal' }));
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/core/model.test.ts`
Expected: FAIL vì không tìm thấy module.

- [ ] **Step 3: Viết `model.ts`, `lookup.ts`, `tests/helpers/build.ts` theo Interfaces**

`buildDoc` thay toàn bộ `bones` bằng định nghĩa (tra cha theo tên) và giữ skin `default` của `createDoc()`.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/core/model.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(core): skeleton data model and lookups" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Setup pose và world transform

**Files:**
- Create: `src/core/pose.ts`
- Test: `tests/core/pose.test.ts`

**Interfaces:**
- Consumes: `SkeletonDoc`, `getIndex` (Task 2), `cosDeg`, `sinDeg` (Task 1).
- Produces:
```ts
export interface LocalTransform { x: number; y: number; rotation: number; scaleX: number; scaleY: number; shearX: number; shearY: number }
export interface BoneWorld { a: number; b: number; c: number; d: number; worldX: number; worldY: number }
export interface SlotState { color: RGBA; attachmentKey: string | null }
export interface Pose { locals: LocalTransform[]; world: BoneWorld[]; slots: SlotState[]; drawOrder: number[] }  // khớp chỉ số với doc
export function createSetupPose(doc: SkeletonDoc): Pose;   // bản sao giá trị setup; world = 0 cho tới khi gọi update
export function updateWorldTransforms(doc: SkeletonDoc, pose: Pose): void;  // công thức spec §4.1; mọi transformMode tính như 'normal'
export function transformPoint(w: BoneWorld, x: number, y: number): [number, number];
```

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/core/pose.test.ts
import { expect, test } from 'vitest';
import { createSetupPose, transformPoint, updateWorldTransforms } from '../../src/core/pose';
import { buildDoc, type BuildDef } from '../helpers/build';

const world = (def: BuildDef) => { const doc = buildDoc(def); const p = createSetupPose(doc); updateWorldTransforms(doc, p); return { doc, p }; };
const near = (pt: [number, number], x: number, y: number) => { expect(pt[0]).toBeCloseTo(x, 6); expect(pt[1]).toBeCloseTo(y, 6); };

test('root rotation and scale', () => {
  const { p } = world({ bones: [['root', null, { rotation: 90, scaleX: 2 }]] });
  near(transformPoint(p.world[0], 1, 0), 0, 2); near(transformPoint(p.world[0], 0, 1), -1, 0);
});
test('root position', () => { const { p } = world({ bones: [['root', null, { x: 5, y: 7 }]] }); near(transformPoint(p.world[0], 1, 0), 6, 7); });
test('child under rotated parent', () => {
  const { p } = world({ bones: [['root', null, { rotation: 90 }], ['arm', 'root', { x: 10 }]] });
  near([p.world[1].worldX, p.world[1].worldY], 0, 10); near(transformPoint(p.world[1], 1, 0), 0, 11);
});
test('shearX', () => {
  const { p } = world({ bones: [['root', null, { shearX: 30 }]] });
  near(transformPoint(p.world[0], 1, 0), Math.cos(Math.PI / 6), 0.5); near(transformPoint(p.world[0], 0, 1), 0, 1);
});
test('negative scale', () => { const { p } = world({ bones: [['root', null, { scaleX: -1 }]] }); near(transformPoint(p.world[0], 1, 0), -1, 0); });
test('parent scale is inherited', () => {
  const { p } = world({ bones: [['root', null, { scaleX: 2 }], ['arm', 'root', { x: 10 }]] });
  near(transformPoint(p.world[1], 1, 0), 22, 0);
});
test('setup pose copies slot state', () => {
  const doc = buildDoc({ bones: [['root', null]], slots: [['a', 'root', { attachmentName: 'x' }], ['b', 'root']] });
  const p = createSetupPose(doc);
  expect(p.slots[0].attachmentKey).toBe('x'); expect(p.drawOrder).toEqual([0, 1]);
  p.slots[0].color.r = 0; expect(doc.slots[0].color.r).toBe(1);
});
```

Lưu ý test "parent scale": cha scaleX 2, con x 10 → gốc con ở x 20, điểm (1, 0) của con ra x 22.

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/core/pose.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `pose.ts`**

Duyệt xương theo thứ tự mảng (cha luôn đứng trước con). Dùng `parentIndex` từ `getIndex`.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/core/pose.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(core): setup pose and world transforms" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Đỉnh thế giới của attachment

**Files:**
- Create: `src/core/vertices.ts`
- Test: `tests/core/vertices.test.ts`

**Interfaces:**
- Consumes: `Pose`, `BoneWorld`, `transformPoint` (Task 3), `getIndex` (Task 2).
- Produces:
```ts
export const REGION_UVS: readonly number[];        // [0,1, 1,1, 1,0, 0,0]  (v = 0 là hàng trên của ảnh)
export const REGION_TRIANGLES: readonly number[];  // [0,1,2, 2,3,0]
export function regionWorldVertices(att: RegionAttachment, bone: BoneWorld): Float64Array;  // thứ tự BL, BR, TR, TL
export function meshWorldVertices(doc: SkeletonDoc, pose: Pose, att: MeshAttachment, slotBone: BoneWorld): Float64Array;
export function attachmentWorldVertices(doc: SkeletonDoc, pose: Pose, slotIndex: number, att: Attachment): Float64Array | null;  // preserved → null
```

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/core/vertices.test.ts
import { expect, test } from 'vitest';
import { createSetupPose, updateWorldTransforms } from '../../src/core/pose';
import { meshWorldVertices, REGION_TRIANGLES, REGION_UVS, regionWorldVertices } from '../../src/core/vertices';
import { createRegion, WHITE, type MeshAttachment } from '../../src/core/model';
import { buildDoc } from '../helpers/build';

const ID = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };
const close = (got: ArrayLike<number>, want: number[]) => want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 6));

test('constants', () => { expect(REGION_UVS).toEqual([0, 1, 1, 1, 1, 0, 0, 0]); expect(REGION_TRIANGLES).toEqual([0, 1, 2, 2, 3, 0]); });
test('region offset', () => close(regionWorldVertices(createRegion('r', { x: 10, width: 100, height: 50 }), ID), [-40, -25, 60, -25, 60, 25, -40, 25]));
test('region rotation', () => close(regionWorldVertices(createRegion('r', { rotation: 90, width: 100, height: 50 }), ID), [25, -50, 25, 50, -25, 50, -25, -50]));
test('region scale', () => close(regionWorldVertices(createRegion('r', { width: 10, height: 10, scaleX: 2, scaleY: 0.5 }), ID), [-10, -2.5, 10, -2.5, 10, 2.5, -10, 2.5]));
test('region on rotated bone', () => close(regionWorldVertices(createRegion('r', { x: 10, width: 2, height: 2 }), { a: 0, b: -1, c: 1, d: 0, worldX: 0, worldY: 0 }), [1, 9, 1, 11, -1, 11, -1, 9]));
test('mesh unweighted and weighted', () => {
  const doc = buildDoc({ bones: [['root', null], ['b1', 'root', { x: 100 }], ['s', 'root', { x: 5, y: 5 }]] });
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  const base = { type: 'mesh' as const, name: 'm', color: WHITE, uvs: [], triangles: [], hull: 0 };
  const plain: MeshAttachment = { ...base, vertices: { weighted: false, xy: [0, 0, 10, 0] } };
  close(meshWorldVertices(doc, pose, plain, pose.world[2]), [5, 5, 15, 5]);
  const [r, b1] = doc.bones;
  const weighted: MeshAttachment = { ...base, vertices: { weighted: true, influences: [{ boneIds: [r.id, b1.id], xs: [0, 0], ys: [10, 10], weights: [0.5, 0.5] }] } };
  close(meshWorldVertices(doc, pose, weighted, pose.world[2]), [50, 10]);
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/core/vertices.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `vertices.ts`**

Góc trong hệ attachment `(±w/2, ±h/2)` → nhân scale → xoay `rotation` → cộng `(x, y)` → `transformPoint` qua xương.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/core/vertices.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(core): world vertices for regions and meshes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Curve

**Files:**
- Create: `src/core/curve.ts`
- Test: `tests/core/curve.test.ts`

**Interfaces:**
- Consumes: `Curve`, `LINEAR`, `STEPPED` (Task 2).
- Produces: `export function curvePercent(curve: Curve, t: number): number;`

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/core/curve.test.ts
import { expect, test } from 'vitest';
import { curvePercent } from '../../src/core/curve';
import { LINEAR, STEPPED, type Curve } from '../../src/core/model';
const ease: Curve = { type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 };
test('linear and stepped', () => { expect(curvePercent(LINEAR, 0.3)).toBe(0.3); expect(curvePercent(STEPPED, 0.99)).toBe(0); });
test('bezier endpoints and clamping', () => {
  expect(curvePercent(ease, 0)).toBe(0); expect(curvePercent(ease, 1)).toBe(1);
  expect(curvePercent(ease, -0.1)).toBe(0); expect(curvePercent(ease, 1.2)).toBe(1);
});
test('bezier uses 10 samples with linear interpolation', () => {
  expect(curvePercent(ease, 0.5)).toBeCloseTo(0.5, 9);     // P(0.5) = (0.5, 0.5)
  expect(curvePercent(ease, 0.279)).toBeCloseTo(0.216, 9); // P(0.3) = (0.279, 0.216)
  expect(curvePercent(ease, 0.959)).toBeCloseTo(0.986, 9); // giữa P(0.9) = (0.918, 0.972) và (1, 1)
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/core/curve.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `curvePercent`**

Thuật toán bezier (cache mẫu theo object curve bằng WeakMap):

```
với k = 1..9, t = k/10:
  x_k = 3(1-t)²t·cx1 + 3(1-t)t²·cx2 + t³
  y_k = 3(1-t)²t·cy1 + 3(1-t)t²·cy2 + t³
(x_0, y_0) = (0, 0); (x_10, y_10) = (1, 1)
p ≤ 0 → 0;  p ≥ 1 → 1
k = chỉ số nhỏ nhất ≥ 1 có x_k ≥ p
nếu x_k == x_{k-1} thì trả y_k
ngược lại trả y_{k-1} + (y_k − y_{k-1})·(p − x_{k-1})/(x_k − x_{k-1})
```

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/core/curve.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(core): curve evaluation" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Lấy mẫu anim, poseAt, khung bao

**Files:**
- Create: `src/core/animation.ts`, `src/core/bounds.ts`
- Test: `tests/core/animation.test.ts`

**Interfaces:**
- Consumes: Tasks 2–5.
- Produces:
```ts
// src/core/animation.ts
export function applyAnimation(doc: SkeletonDoc, pose: Pose, anim: Animation, time: number): void;  // pose phải là setup pose mới
export function animationDuration(anim: Animation): number;  // max time của mọi key, kể cả "time" nằm sâu trong preserved
export function poseAt(doc: SkeletonDoc, anim: Animation | null, time: number): Pose;  // setup + anim + world
// src/core/bounds.ts
export interface Bounds { x: number; y: number; width: number; height: number }
export function setupBounds(doc: SkeletonDoc): Bounds;   // setup pose, skin default; không có gì hiển thị → {0,0,0,0}
```

Ngữ nghĩa theo bảng spec §4.1:
- Key bên trái = key cuối cùng có `time ≤ t`.
- Trước key đầu: giữ nguyên setup.
- `percent = curvePercent(curve của key trái, (t − t0)/(t1 − t0))`.
- Rotate: `setup + a0 + wrapDeg(a1 − a0)·percent`.
- Translate/shear cộng vào setup. Scale nhân với setup. Color nội suy bằng `lerpColor` (giá trị tuyệt đối).
- Attachment và drawOrder dạng bậc thang. `order: null` = setup.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/core/animation.test.ts
import { expect, test } from 'vitest';
import { animationDuration, applyAnimation, poseAt } from '../../src/core/animation';
import { setupBounds } from '../../src/core/bounds';
import { parseColor } from '../../src/core/color';
import { wrapDeg } from '../../src/core/math';
import { createAnimation, LINEAR, STEPPED } from '../../src/core/model';
import { createSetupPose, transformPoint } from '../../src/core/pose';
import { buildDoc } from '../helpers/build';

const doc = buildDoc({
  bones: [['root', null, { rotation: 10, x: 1, y: 2, scaleX: 2, scaleY: 3 }]],
  slots: [['s1', 'root', { attachmentName: 'a' }], ['s2', 'root'], ['s3', 'root']],
  regions: [['s1', 'a'], ['s1', 'b']],
});
const root = doc.bones[0];
const at = (setup: (a: ReturnType<typeof createAnimation>) => void, t: number) => {
  const anim = createAnimation('t'); setup(anim); const p = createSetupPose(doc); applyAnimation(doc, p, anim, t); return p;
};

test('rotate: setup before first key, interpolated, held after last', () => {
  const keys = (a: any) => { a.bones[root.id] = { rotate: [{ time: 0.5, angle: 20, curve: LINEAR }, { time: 1.5, angle: 40, curve: LINEAR }] }; };
  expect(at(keys, 0).locals[0].rotation).toBe(10);
  expect(at(keys, 1).locals[0].rotation).toBeCloseTo(40, 9);
  expect(at(keys, 2).locals[0].rotation).toBeCloseTo(50, 9);
});
test('rotate takes the shortest path', () => {
  const p = at(a => { a.bones[root.id] = { rotate: [{ time: 0, angle: 170, curve: LINEAR }, { time: 1, angle: -170, curve: LINEAR }] }; }, 0.5);
  expect(wrapDeg(p.locals[0].rotation - 190)).toBeCloseTo(0, 9);
});
test('translate stepped adds to setup', () => {
  const keys = (a: any) => { a.bones[root.id] = { translate: [{ time: 0, x: 0, y: 0, curve: STEPPED }, { time: 1, x: 10, y: 20, curve: LINEAR }] }; };
  expect(at(keys, 0.5).locals[0]).toMatchObject({ x: 1, y: 2 });
  expect(at(keys, 1).locals[0]).toMatchObject({ x: 11, y: 22 });
});
test('scale multiplies setup, shear adds', () => {
  const p = at(a => { a.bones[root.id] = {
    scale: [{ time: 0, x: 1, y: 1, curve: LINEAR }, { time: 1, x: 2, y: 0.5, curve: LINEAR }],
    shear: [{ time: 0, x: 0, y: 0, curve: LINEAR }, { time: 1, x: 10, y: 0, curve: LINEAR }] }; }, 0.5);
  expect(p.locals[0].scaleX).toBeCloseTo(3, 9); expect(p.locals[0].scaleY).toBeCloseTo(2.25, 9); expect(p.locals[0].shearX).toBeCloseTo(5, 9);
});
test('color and attachment', () => {
  const s1 = doc.slots[0].id;
  const keys = (a: any) => { a.slots[s1] = {
    color: [{ time: 0, color: parseColor('ffffffff'), curve: LINEAR }, { time: 1, color: parseColor('ff000000'), curve: LINEAR }],
    attachment: [{ time: 0.25, name: 'b' }, { time: 0.75, name: null }] }; };
  const p = at(keys, 0.5);
  expect(p.slots[0].color).toEqual({ r: 1, g: 0.5, b: 0.5, a: 0.5 });
  expect(p.slots[0].attachmentKey).toBe('b');
  expect(at(keys, 0).slots[0].attachmentKey).toBe('a');
  expect(at(keys, 1).slots[0].attachmentKey).toBeNull();
});
test('draw order keys', () => {
  const [a, b, c] = doc.slots.map(s => s.id);
  const keys = (an: any) => { an.drawOrder = [{ time: 1, order: [c, a, b] }, { time: 2, order: null }]; };
  expect(at(keys, 0.5).drawOrder).toEqual([0, 1, 2]);
  expect(at(keys, 1.5).drawOrder).toEqual([2, 0, 1]);
  expect(at(keys, 2.5).drawOrder).toEqual([0, 1, 2]);
});
test('duration includes preserved timelines', () => {
  const an = createAnimation('d');
  an.bones[root.id] = { rotate: [{ time: 1.5, angle: 0, curve: LINEAR }] };
  an.preserved = { events: [{ time: 2, name: 'hit' }] };
  expect(animationDuration(an)).toBe(2);
  expect(animationDuration(createAnimation('empty'))).toBe(0);
});
test('poseAt updates world transforms', () => {
  const an = createAnimation('w'); an.bones[root.id] = { rotate: [{ time: 0, angle: 80, curve: LINEAR }] };
  const [x, y] = transformPoint(poseAt(doc, an, 0).world[0], 1, 0);
  expect(x).toBeCloseTo(1, 6); expect(y).toBeCloseTo(4, 6);
});
test('setupBounds', () => {
  const d = buildDoc({ bones: [['root', null]], slots: [['s', 'root', { attachmentName: 'r' }]], regions: [['s', 'r', { x: 5, width: 10, height: 20 }]] });
  expect(setupBounds(d)).toEqual({ x: 0, y: -10, width: 10, height: 20 });
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/core/animation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `animation.ts` và `bounds.ts`**

Tìm key trái bằng tìm kiếm nhị phân. Giả định key đã được sắp xếp (reader ở Task 8 đảm bảo điều này).

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/core && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(core): animation sampling, poseAt and bounds" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Bộ mã hoá định dạng (draw order, đỉnh mesh, curve)

**Files:**
- Create: `src/io/spine-json/errors.ts`, `src/io/spine-json/draw-order.ts`, `src/io/spine-json/mesh.ts`, `src/io/spine-json/curves.ts`
- Test: `tests/io/codecs.test.ts`

**Interfaces:**
- Consumes: `MeshVertices`, `Curve`, `LINEAR`, `STEPPED`, `Id` (Task 2).
- Produces:
```ts
// errors.ts
export class SpineFormatError extends Error {}
// draw-order.ts
export interface DrawOrderOffset { slotIndex: number; offset: number }
export function decodeDrawOrder(slotCount: number, offsets: DrawOrderOffset[]): number[];
export function encodeDrawOrder(order: number[]): DrawOrderOffset[];   // không phải hoán vị → throw Error('Draw order is not a permutation')
// mesh.ts
export function decodeMeshVertices(raw: number[], uvCount: number, boneIds: readonly Id[]): MeshVertices;
export function encodeMeshVertices(v: MeshVertices, boneIndex: ReadonlyMap<Id, number>): number[];
// curves.ts
export function parseCurveJson(key: Record<string, unknown>, path: string): Curve;
export function curveToJson(curve: Curve): Record<string, number | string>;
```

**Giải mã draw order** (offset sắp theo `slotIndex` tăng dần):

```
order = mảng slotCount phần tử, toàn -1; unchanged = []; orig = 0
với mỗi {slotIndex, offset}:
  trong khi orig != slotIndex: đẩy orig++ vào unchanged
  order[orig + offset] = orig; orig++
trong khi orig < slotCount: đẩy orig++ vào unchanged
với i từ slotCount−1 lùi về 0: nếu order[i] == −1 thì order[i] = unchanged.pop()
```

**Mã hoá draw order:**
1. Lấy dãy con tăng dài nhất (LIS) của `order`: các slot đó giữ nguyên.
2. Slot còn lại ghi `offset = vị trí mới − slotIndex`, sắp theo `slotIndex`.
3. Giải mã lại và so khớp với `order`. Không khớp thì throw.

**Đỉnh mesh:**
- `raw.length == uvCount` → không trọng số.
- Ngược lại, mỗi đỉnh là `n, (boneIndex, x, y, weight) × n`.
- Chỉ số xương ngoài khoảng → `SpineFormatError(`Mesh vertex references bone index ${i}, but the skeleton has ${n} bones`)`.

**Curve** (`path` dùng trong thông báo lỗi):
- Đọc:
  - Không có `curve` → linear; `"stepped"` → stepped; `"linear"` → linear.
  - Mảng `[cx1, cy1, cx2, cy2]` (3.6/3.7) → bezier.
  - Số → bezier với `cx1 = curve`, `cy1 = c2 ?? 0`, `cx2 = c3 ?? 1`, `cy2 = c4 ?? 1`.
  - Loại khác → `SpineFormatError(`Invalid curve at ${path}`)`.
- Ghi:
  - linear → `{}`; stepped → `{ curve: 'stepped' }`.
  - bezier → luôn ghi `curve: cx1`; ghi `c2` nếu `cy1 ≠ 0`, `c3` nếu `cx2 ≠ 1`, `c4` nếu `cy2 ≠ 1`.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/codecs.test.ts
import { expect, test } from 'vitest';
import { decodeDrawOrder, encodeDrawOrder } from '../../src/io/spine-json/draw-order';
import { decodeMeshVertices, encodeMeshVertices } from '../../src/io/spine-json/mesh';
import { curveToJson, parseCurveJson } from '../../src/io/spine-json/curves';
import { LINEAR, STEPPED } from '../../src/core/model';

test('draw order decode/encode', () => {
  expect(decodeDrawOrder(3, [{ slotIndex: 0, offset: 2 }])).toEqual([1, 2, 0]);
  expect(encodeDrawOrder([1, 2, 0])).toEqual([{ slotIndex: 0, offset: 2 }]);
  expect(encodeDrawOrder([0, 1, 2])).toEqual([]);
  expect(() => encodeDrawOrder([0, 0])).toThrow('Draw order is not a permutation');
});
test('draw order round-trips random permutations', () => {
  let seed = 42; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let k = 0; k < 300; k++) {
    const n = 1 + Math.floor(rnd() * 24); const p = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    expect(decodeDrawOrder(n, encodeDrawOrder(p))).toEqual(p);
  }
});
test('mesh vertices', () => {
  expect(decodeMeshVertices([0, 0, 10, 0], 4, ['r'])).toEqual({ weighted: false, xy: [0, 0, 10, 0] });
  const raw = [1, 1, 5, 6, 1, 2, 1, 7, 8, 0.25, 2, 9, 10, 0.75, 1, 2, 11, 12, 1];
  const v = decodeMeshVertices(raw, 6, ['r', 'b', 'a']);
  expect(v).toEqual({ weighted: true, influences: [
    { boneIds: ['b'], xs: [5], ys: [6], weights: [1] },
    { boneIds: ['b', 'a'], xs: [7, 9], ys: [8, 10], weights: [0.25, 0.75] },
    { boneIds: ['a'], xs: [11], ys: [12], weights: [1] }] });
  expect(encodeMeshVertices(v, new Map([['r', 0], ['b', 1], ['a', 2]]))).toEqual(raw);
  expect(() => decodeMeshVertices([1, 7, 0, 0, 1], 2, ['r', 'b', 'a'])).toThrow('Mesh vertex references bone index 7, but the skeleton has 3 bones');
});
test('curves', () => {
  expect(parseCurveJson({}, 'k')).toEqual(LINEAR);
  expect(parseCurveJson({ curve: 'stepped' }, 'k')).toEqual(STEPPED);
  expect(parseCurveJson({ curve: 0.25, c3: 0.75 }, 'k')).toEqual({ type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 });
  expect(parseCurveJson({ curve: [0.1, 0.2, 0.3, 0.4] }, 'k')).toEqual({ type: 'bezier', cx1: 0.1, cy1: 0.2, cx2: 0.3, cy2: 0.4 });
  expect(() => parseCurveJson({ curve: true }, 'animations.a[0]')).toThrow('Invalid curve at animations.a[0]');
  expect(curveToJson(LINEAR)).toEqual({});
  expect(curveToJson(STEPPED)).toEqual({ curve: 'stepped' });
  expect(curveToJson({ type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 })).toEqual({ curve: 0.25, c3: 0.75 });
  expect(curveToJson({ type: 'bezier', cx1: 0, cy1: 0.1, cx2: 1, cy2: 0.9 })).toEqual({ curve: 0, c2: 0.1, c4: 0.9 });
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/codecs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết bốn module theo Interfaces và các thuật toán ở trên**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io/codecs.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): draw order, mesh vertex and curve codecs" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Đọc JSON Spine 3.6–3.8

**Files:**
- Create: `src/io/spine-json/read.ts`, `tests/fixtures/mini-38.json`, `tests/fixtures/mini-36.json`
- Test: `tests/io/read.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2 và 7.
- Produces:
```ts
export interface SpineReadResult { doc: SkeletonDoc; warnings: string[]; version: string | null; imagesPath: string | null }
export function readSpineJson(text: string): SpineReadResult;   // lỗi là SpineFormatError
```

**Quy tắc đọc:**
- **Đầu vào:** bỏ BOM; JSON hỏng → `Invalid JSON: <message>`; thiếu `skeleton` hoặc `bones` → `Not a Spine skeleton file (missing "skeleton" or "bones").`
- **Phiên bản:** chỉ nhận major 3, minor 6–8. Không có trường version → cảnh báo `No Spine version in file; reading it as 3.8.`
- **Xương:**
  - Giữ thứ tự mảng.
  - Xương không phải đầu tiên mà thiếu parent → `Bone '${n}' has no parent; only the first bone can be the root.`
  - Parent không tồn tại → `Bone '${n}' has unknown parent '${p}'.`
  - `transform` khác `normal` → cảnh báo `Bone '${n}' uses transform mode '${m}'; it is shown as 'normal' but kept on export.`
  - `skin: true` → `skinRequired`.
- **Kiểu dữ liệu:** trường số mà sai kiểu → `Expected a number at ${path}`, ví dụ `bones[0].x`.
- **Slot:** bone không tồn tại → `Slot '${s}' has unknown bone '${b}'.` `dark` là 6 chữ số hex.
- **Skin:**
  - Chấp nhận cả mảng (3.8) lẫn object (3.6/3.7). Slot không tồn tại → `Skin '${k}' references unknown slot '${s}'.`
  - `name` của attachment mặc định là key của nó trong skin.
  - region/mesh dựng đúng kiểu; loại khác thành `preserved` và cảnh báo `Attachment '${key}' (${type}) in slot '${slot}' is kept on export but cannot be edited in this version.`
  - Trường khác `attachments` của skin 3.8 (`bones`, `ik`, `transform`, `path`) → `skin.preserved` và cảnh báo `Skin '${k}' bones/constraints are kept on export but cannot be edited in this version.`
- **Phần cấp gốc** `ik`, `transform`, `path`, `events` → `doc.extras`, mỗi phần một cảnh báo:
  - `IK constraints are kept on export but cannot be edited in this version.`
  - `Transform constraints are kept…`
  - `Path constraints are kept…`
  - `Events are kept…`
- **Anim:**
  - Phần `bones`/`slots`/`drawOrder` đọc vào mô hình. Mọi phần khác (`deform`, `events`, `ik`…) → `anim.preserved` và cảnh báo `Animation '${a}': ${section} timelines are kept on export but cannot be edited in this version.`
  - Timeline slot không phải `attachment`/`color` (ví dụ `twoColor`) → `slots[id].preserved`.
  - Xương/slot không tồn tại → `Animation '${a}' references unknown bone '${b}'.` hoặc `… unknown slot '${s}'.`
  - Key thiếu `time` → 0. Giá trị mặc định: angle 0, translate/shear 0, scale 1, attachment `name` thiếu → `null`.
  - Key không theo thứ tự thời gian → sắp lại (ổn định) và cảnh báo `Animation '${a}': keys out of order on bone '${b}' ${timeline}; sorted by time.` (với slot thì là `slot '${s}'`).
  - Draw order: không có `offsets` hoặc mảng rỗng → `order: null`.
- **fps:** `skeleton.fps` nếu có, không thì 30. `imagesPath` = `skeleton.images` (chuỗi rỗng → `null`).
- **Đối tượng có key do người dùng đặt** (preserved, record theo tên): dựng bằng `Object.fromEntries`, không bao giờ `obj[key] = …`.

**Fixtures:**

```json
// tests/fixtures/mini-38.json
{
  "skeleton": { "hash": "x", "spine": "3.8.75", "x": -50, "y": 0, "width": 100, "height": 100, "fps": 24, "images": "./images/", "audio": "" },
  "bones": [
    { "name": "root" },
    { "name": "body", "parent": "root", "length": 40, "rotation": 15, "x": 10, "y": 20, "scaleX": 0.9 },
    { "name": "arm", "parent": "body", "x": 30, "transform": "noScale", "color": "ff0000ff" },
    { "name": "constructor", "parent": "root", "skin": true }
  ],
  "slots": [
    { "name": "body", "bone": "body", "color": "ffffff80", "attachment": "body" },
    { "name": "arm", "bone": "arm", "dark": "ff0000", "attachment": "arm", "blend": "additive" },
    { "name": "empty", "bone": "root" }
  ],
  "ik": [ { "name": "aim", "bones": [ "arm" ], "target": "constructor" } ],
  "skins": [
    { "name": "default", "attachments": {
      "body": {
        "body": { "x": 5, "y": -3, "rotation": 90, "width": 64, "height": 32 },
        "body2": { "name": "alt/body2", "path": "parts/body2", "width": 10, "height": 10 },
        "__proto__": { "width": 8, "height": 8 }
      },
      "arm": {
        "arm": { "type": "mesh", "uvs": [ 0, 0, 1, 0, 1, 1 ], "triangles": [ 0, 1, 2 ],
          "vertices": [ 1, 1, 5, 6, 1, 2, 1, 7, 8, 0.25, 2, 9, 10, 0.75, 1, 2, 11, 12, 1 ], "hull": 3, "width": 20, "height": 20 },
        "box": { "type": "boundingbox", "vertexCount": 3, "vertices": [ 0, 0, 1, 0, 0, 1 ] }
      }
    } },
    { "name": "red", "attachments": { "body": { "body": { "path": "red/body", "width": 64, "height": 32 } } }, "bones": [ "constructor" ] }
  ],
  "events": { "hit": { "int": 1 } },
  "animations": {
    "idle": {
      "bones": { "body": {
        "rotate": [ { "curve": 0.25, "c3": 0.75 }, { "time": 0.5, "angle": 30 } ],
        "translate": [ {}, { "time": 1, "x": 10, "curve": "stepped" }, { "time": 1.5, "x": 20, "y": 5 } ],
        "scale": [ { "x": 2 } ],
        "shear": [ { "time": 0.25, "y": 10 } ] } },
      "slots": {
        "body": { "attachment": [ { "time": 0.5, "name": "body2" }, { "time": 1, "name": null } ], "color": [ { "color": "ff000080" } ] },
        "arm": { "twoColor": [ { "light": "ffffffff", "dark": "000000" } ] } },
      "drawOrder": [ { "time": 0.5, "offsets": [ { "slot": "body", "offset": 2 } ] }, { "time": 1 } ],
      "deform": { "default": { "arm": { "arm": [ { "time": 0 } ] } } },
      "events": [ { "time": 2, "name": "hit" } ]
    }
  }
}
```

```json
// tests/fixtures/mini-36.json
{
  "skeleton": { "hash": "y", "spine": "3.6.50", "width": 10, "height": 10, "images": "./images/" },
  "bones": [ { "name": "root" }, { "name": "body", "parent": "root", "rotation": 15 } ],
  "slots": [ { "name": "body", "bone": "body", "attachment": "body" }, { "name": "eye", "bone": "body", "attachment": "eye" } ],
  "skins": { "default": { "body": { "body": { "width": 10, "height": 10 } }, "eye": { "eye": { "width": 4, "height": 4 } } } },
  "animations": { "blink": {
    "bones": { "body": { "rotate": [
      { "time": 0, "angle": 0, "curve": [ 0.25, 0, 0.75, 1 ] }, { "time": 0.5, "angle": 30, "curve": "stepped" }, { "time": 1, "angle": 0 } ] } },
    "slots": { "eye": { "attachment": [ { "time": 0, "name": "eye" }, { "time": 0.2, "name": null } ] } },
    "drawOrder": [ { "time": 0, "offsets": [ { "slot": "body", "offset": 1 } ] } ]
  } }
}
```

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/read.test.ts
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { formatColor } from '../../src/core/color';
import { findAttachment } from '../../src/core/lookup';
import { readSpineJson } from '../../src/io/spine-json/read';
const fx = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8');

test('reads a 3.8 skeleton', () => {
  const { doc, warnings, version, imagesPath } = readSpineJson(fx('mini-38.json'));
  expect(version).toBe('3.8.75'); expect(imagesPath).toBe('./images/'); expect(doc.fps).toBe(24);
  expect(doc.bones.map(b => b.name)).toEqual(['root', 'body', 'arm', 'constructor']);
  const [root, body, arm, ctor] = doc.bones;
  expect(body).toMatchObject({ parentId: root.id, length: 40, rotation: 15, x: 10, y: 20, scaleX: 0.9, scaleY: 1 });
  expect(arm.transformMode).toBe('noScale'); expect(formatColor(arm.color)).toBe('ff0000ff'); expect(ctor.skinRequired).toBe(true);
  expect(formatColor(doc.slots[0].color)).toBe('ffffff80');
  expect(doc.slots[1]).toMatchObject({ blend: 'additive' }); expect(formatColor(doc.slots[1].darkColor!, false)).toBe('ff0000');
  const [def, red] = doc.skins;
  expect(findAttachment(doc, def, doc.slots[0].id, 'body2')).toMatchObject({ type: 'region', name: 'alt/body2', path: 'parts/body2' });
  expect(findAttachment(doc, def, doc.slots[0].id, '__proto__')).toMatchObject({ type: 'region', width: 8 });
  const mesh = findAttachment(doc, def, doc.slots[1].id, 'arm');
  expect(mesh).toMatchObject({ type: 'mesh', hull: 3, vertices: { weighted: true } });
  if (mesh?.type === 'mesh' && mesh.vertices.weighted) expect(mesh.vertices.influences[1].boneIds).toEqual([body.id, arm.id]);
  expect(findAttachment(doc, def, doc.slots[1].id, 'box')).toMatchObject({ type: 'preserved', spineType: 'boundingbox' });
  expect(red.preserved).toEqual({ bones: ['constructor'] });
  expect(doc.extras.ik).toHaveLength(1); expect(doc.extras.events).toEqual({ hit: { int: 1 } });
  for (const w of ['noScale', 'IK constraints', 'Events', "'box' (boundingbox)", "Skin 'red'", 'deform timelines', 'events timelines'])
    expect(warnings.some(x => x.includes(w)), w).toBe(true);
});
test('reads 3.8 keys with defaults and curves', () => {
  const { doc } = readSpineJson(fx('mini-38.json'));
  const idle = doc.animations[0]; const body = doc.bones[1].id;
  expect(idle.bones[body].rotate).toEqual([
    { time: 0, angle: 0, curve: { type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 } },
    { time: 0.5, angle: 30, curve: { type: 'linear' } }]);
  expect(idle.bones[body].translate![0]).toEqual({ time: 0, x: 0, y: 0, curve: { type: 'linear' } });
  expect(idle.bones[body].translate![1].curve).toEqual({ type: 'stepped' });
  expect(idle.bones[body].scale![0]).toMatchObject({ x: 2, y: 1 });
  const slotBody = doc.slots[0].id;
  expect(idle.slots[slotBody].attachment).toEqual([{ time: 0.5, name: 'body2' }, { time: 1, name: null }]);
  expect(idle.slots[doc.slots[1].id].preserved).toEqual({ twoColor: [{ light: 'ffffffff', dark: '000000' }] });
  expect(idle.drawOrder).toEqual([{ time: 0.5, order: [doc.slots[1].id, doc.slots[2].id, slotBody] }, { time: 1, order: null }]);
  expect(Object.keys(idle.preserved).sort()).toEqual(['deform', 'events']);
});
test('reads a 3.6 skeleton', () => {
  const { doc } = readSpineJson(fx('mini-36.json'));
  expect(doc.skins).toHaveLength(1); expect(doc.skins[0].entries).toHaveLength(2);
  const blink = doc.animations[0]; const rot = blink.bones[doc.bones[1].id].rotate!;
  expect(rot[0].curve).toEqual({ type: 'bezier', cx1: 0.25, cy1: 0, cx2: 0.75, cy2: 1 }); expect(rot[1].curve).toEqual({ type: 'stepped' });
  expect(blink.drawOrder![0].order).toEqual([doc.slots[1].id, doc.slots[0].id]);
});
test('versions, BOM and errors', () => {
  const base = (spine?: string) => JSON.stringify({ skeleton: spine ? { spine } : {}, bones: [{ name: 'root' }] });
  expect(() => readSpineJson(base('4.0.64'))).toThrow('Spine 4.0.64 is not supported (3.6–3.8 only).');
  expect(() => readSpineJson(base('3.5.51'))).toThrow('Spine 3.5.51 is not supported');
  expect(readSpineJson(base()).warnings).toContain('No Spine version in file; reading it as 3.8.');
  expect(readSpineJson('\uFEFF' + base('3.8.75')).doc.bones).toHaveLength(1);
  expect(() => readSpineJson('{oops')).toThrow('Invalid JSON');
  expect(() => readSpineJson(JSON.stringify({ skeleton: {}, bones: [{ name: 'root', x: 'abc' }] }))).toThrow('Expected a number at bones[0].x');
  expect(() => readSpineJson(JSON.stringify({ skeleton: {}, bones: [{ name: 'root' }, { name: 'b', parent: 'nope' }] })))
    .toThrow("Bone 'b' has unknown parent 'nope'.");
});
test('sorts out-of-order keys with a warning', () => {
  const text = JSON.stringify({ skeleton: { spine: '3.8.75' }, bones: [{ name: 'root' }],
    animations: { a: { bones: { root: { rotate: [{ time: 1, angle: 10 }, { angle: 0 }] } } } } });
  const { doc, warnings } = readSpineJson(text);
  expect(doc.animations[0].bones[doc.bones[0].id].rotate!.map(k => k.time)).toEqual([0, 1]);
  expect(warnings).toContain("Animation 'a': keys out of order on bone 'root' rotate; sorted by time.");
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/read.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `read.ts` theo quy tắc ở trên**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io/read.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): read Spine 3.6-3.8 JSON" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Ghi JSON Spine 3.8 và helper so sánh

**Files:**
- Create: `src/io/spine-json/write.ts`, `tests/helpers/comparable.ts`
- Test: `tests/io/write.test.ts`

**Interfaces:**
- Consumes: Tasks 1–8 (`setupBounds` từ Task 6, `roundNum` và `sha1Base64` từ Task 1).
- Produces:
```ts
// write.ts
export const EXPORT_SPINE_VERSION = '3.8.99';
export function writeSpineJson(doc: SkeletonDoc): string;
// tests/helpers/comparable.ts
export function toComparable(doc: SkeletonDoc): unknown;  // dạng theo tên, không theo id; xem bên dưới
export function expectEquivalent(actual: unknown, expected: unknown, tol?: number): void;  // tol mặc định 1e-4; báo đường dẫn chỗ lệch đầu tiên
```

**Quy tắc ghi:**
- **Thứ tự key cấp gốc:** `skeleton, bones, slots, ik?, transform?, path?, skins, events?, animations`.
- **`skeleton`:** `hash, spine, x, y, width, height, fps, images`, với `x/y/width/height` lấy từ `setupBounds`. `hash = sha1Base64` của chính file JSON khi chưa có trường `hash`.
- **Xương:** chỉ ghi trường khác mặc định. `parent` theo tên. `transform` khi ≠ `normal`. `skin: true` khi `skinRequired`. `color` khi khác `989898ff`.
- **Slot:** `color` khi ≠ `ffffffff`; `dark` 6 chữ số khi khác null; `attachment` khi khác null; `blend` khi ≠ `normal`.
- **Skin:**
  - Mảng `{ name, attachments, ...preserved }`. `attachments` theo thứ tự slot, mỗi slot theo thứ tự entry.
  - Dựng bằng `Object.fromEntries`, để key `__proto__` vẫn là thuộc tính của chính object.
  - region: `name` khi ≠ key; `path` khi có và ≠ name; `x, y, scaleX, scaleY, rotation` khi khác mặc định; `width, height` luôn ghi; `color` khi ≠ trắng.
  - mesh: `type: 'mesh'`, `name`/`path` như region, `color`, `uvs`, `triangles`, `vertices` (mã hoá lại theo chỉ số xương hiện tại), `hull`, `edges?`, `width?`, `height?`.
  - preserved: ghi nguyên `raw`.
- **Anim:**
  - Thứ tự: `slots, bones, drawOrder`, rồi các phần preserved.
  - Key bỏ `time` khi 0. Bỏ `angle` khi 0, `x/y` khi 0 (translate/shear) hoặc 1 (scale). Gộp thêm `curveToJson`.
  - Color luôn ghi `color`. Attachment luôn ghi `name` (kể cả `null`).
  - drawOrder: `order` null hoặc trùng setup → chỉ `{ time }`; ngược lại `offsets: [{ slot: tên, offset }]`.
- **Số:** mọi số qua `roundNum`.

**`toComparable`:** đổi id thành tên.
- Xương ghi tên cha.
- Entry skin sắp theo `` `${slot}/${key}` ``. Ảnh hưởng của đỉnh mesh có trọng số ghi theo tên xương.
- Màu thành chuỗi hex. Anim sắp theo tên.
- drawOrder: `order` trùng setup thì đổi thành `null`.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/write.test.ts
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { expectEquivalent, toComparable } from '../helpers/comparable';
const fx = (n: string) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8');

test.each(['mini-38.json', 'mini-36.json'])('round-trips %s', (name) => {
  const d1 = readSpineJson(fx(name)).doc;
  const d2 = readSpineJson(writeSpineJson(d1)).doc;
  expectEquivalent(toComparable(d2), toComparable(d1));
});
test('writes 3.8 shape', () => {
  const src = JSON.parse(fx('mini-38.json'));
  const out = JSON.parse(writeSpineJson(readSpineJson(fx('mini-38.json')).doc));
  expect(out.skeleton).toMatchObject({ spine: '3.8.75', images: './images/', fps: 24 });
  expect(out.skeleton.hash).toMatch(/^[A-Za-z0-9+/]{27}$/);
  expect(out.bones[0]).toEqual({ name: 'root' });
  expect(out.bones[1]).toEqual({ name: 'body', parent: 'root', length: 40, rotation: 15, x: 10, y: 20, scaleX: 0.9 });
  expect(out.bones[2]).toEqual({ name: 'arm', parent: 'body', x: 30, transform: 'noScale', color: 'ff0000ff' });
  expect(out.bones[3]).toEqual({ name: 'constructor', parent: 'root', skin: true });
  expect(out.slots).toEqual(src.slots);
  expect(Array.isArray(out.skins)).toBe(true);
  const body = out.skins[0].attachments.body;
  expect(body.body).toEqual({ x: 5, y: -3, rotation: 90, width: 64, height: 32 });
  expect(body.body2).toEqual({ name: 'alt/body2', path: 'parts/body2', width: 10, height: 10 });
  expect(Object.prototype.hasOwnProperty.call(body, '__proto__')).toBe(true);
  expect(out.skins[0].attachments.arm.arm.vertices).toEqual(src.skins[0].attachments.arm.arm.vertices);
  expect(out.skins[0].attachments.arm.box).toEqual(src.skins[0].attachments.arm.box);
  expect(out.skins[1].bones).toEqual(['constructor']);
  const idle = out.animations.idle;
  expect(idle.bones.body.rotate).toEqual([{ curve: 0.25, c3: 0.75 }, { time: 0.5, angle: 30 }]);
  expect(idle.bones.body.translate).toEqual([{}, { time: 1, x: 10, curve: 'stepped' }, { time: 1.5, x: 20, y: 5 }]);
  expect(idle.bones.body.scale).toEqual([{ x: 2 }]);
  expect(idle.slots.body.attachment).toEqual([{ time: 0.5, name: 'body2' }, { time: 1, name: null }]);
  expect(idle.slots.arm.twoColor).toEqual(src.animations.idle.slots.arm.twoColor);
  expect(idle.drawOrder).toEqual([{ time: 0.5, offsets: [{ slot: 'body', offset: 2 }] }, { time: 1 }]);
  expect(idle.deform).toEqual(src.animations.idle.deform); expect(idle.events).toEqual(src.animations.idle.events);
  expect(out.ik).toEqual(src.ik); expect(out.events).toEqual(src.events);
});
test('3.6 input is written as 3.8', () => {
  const out = JSON.parse(writeSpineJson(readSpineJson(fx('mini-36.json')).doc));
  expect(out.skeleton.spine).toBe('3.8.75'); expect(Array.isArray(out.skins)).toBe(true);
  expect(out.animations.blink.bones.body.rotate[0]).toEqual({ curve: 0.25, c3: 0.75 });
});
test('deterministic, rounded, hash changes with content', () => {
  const doc = readSpineJson(fx('mini-38.json')).doc;
  expect(writeSpineJson(doc)).toBe(writeSpineJson(doc));
  const changed = { ...doc, bones: doc.bones.map((b, i) => (i === 1 ? { ...b, x: 0.1 + 0.2 } : b)) };
  const out = JSON.parse(writeSpineJson(changed));
  expect(out.bones[1].x).toBe(0.3);
  expect(out.skeleton.hash).not.toBe(JSON.parse(writeSpineJson(doc)).skeleton.hash);
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/write.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `write.ts` và `tests/helpers/comparable.ts` theo quy tắc**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): write Spine 3.8 JSON" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: PNG và thao tác ảnh

**Files:**
- Create: `src/io/image.ts`, `src/io/png.ts`
- Test: `tests/io/image.test.ts`

**Interfaces:**
- Produces:
```ts
// image.ts
export interface RgbaImage { width: number; height: number; data: Uint8Array }   // RGBA 8 bit, hàng trên trước
export interface Rect { x: number; y: number; width: number; height: number }
export function createImage(width: number, height: number): RgbaImage;           // toàn trong suốt
export function getPixel(img: RgbaImage, x: number, y: number): [number, number, number, number];
export function setPixel(img: RgbaImage, x: number, y: number, rgba: readonly number[]): void;
export function cropImage(img: RgbaImage, x: number, y: number, w: number, h: number): RgbaImage;
export function blitImage(dst: RgbaImage, src: RgbaImage, dx: number, dy: number): void;
export function rotateCW(img: RgbaImage): RgbaImage;    // out(x', y') = in(y', h−1−x')
export function rotateCCW(img: RgbaImage): RgbaImage;
export function premultiply(img: RgbaImage): RgbaImage;
export function unpremultiply(img: RgbaImage): RgbaImage;
export function isDefinitelyStraight(img: RgbaImage): boolean;   // có pixel nào có r, g hoặc b > a
export function trimBounds(img: RgbaImage): Rect | null;         // khung bao pixel có a > 0; trong suốt hết → null
export function resizeImage(img: RgbaImage, scale: number): RgbaImage;
// png.ts
export function decodePng(bytes: Uint8Array): RgbaImage;
export function encodePng(img: RgbaImage): Uint8Array;
export function pngSize(bytes: Uint8Array): { width: number; height: number };  // đọc IHDR; sai chữ ký → Error('Not a PNG file')
```

- **`resizeImage`:**
  - Kích thước ra `max(1, round(w·scale)) × max(1, round(h·scale))`.
  - Thu nhỏ: trung bình theo diện tích. Phóng to: song tuyến (bilinear).
  - Làm trong không gian premultiplied rồi gỡ ra, để pixel trong suốt không làm tối viền.
- **`decodePng`** chuẩn hoá đầu ra của fast-png (đã kiểm với fast-png 8.0.0):
  - `channels` 1 → xám, a = 255; 2 → xám + alpha; 3 → RGB, a = 255; 4 → RGBA.
  - `depth 16` (`Uint16Array`) → `Math.round(v/257)`.
  - Có `palette`: `data` là chỉ số nén bit (MSB trước, mỗi hàng căn theo byte, độ sâu `depth`). Mỗi phần tử palette là `[r, g, b]` hoặc `[r, g, b, a]`.
  - Ảnh xám có `depth` < 8: giải nén bit, rồi `v·255/(2^depth−1)`.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/image.test.ts
import { encode } from 'fast-png';
import { expect, test } from 'vitest';
import { createImage, getPixel, isDefinitelyStraight, premultiply, resizeImage, rotateCW, setPixel, trimBounds, unpremultiply, type RgbaImage } from '../../src/io/image';
import { decodePng, encodePng, pngSize } from '../../src/io/png';

const img = (w: number, h: number, px: number[]): RgbaImage => ({ width: w, height: h, data: new Uint8Array(px) });
const PALETTE_2BIT = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACAgMAAAAP2OW3AAAADFBMVEVMaXEA/wD/AAAAAP/dH8lbAAAAAnRSTlMAgJsrThgAAAAJcEhZcwAAA+gAAAPoAbV7UmsAAAAMSURBVAiZY5jAcAAAAnQBUc8/z00AAAAASUVORK5CYII=';

test('PNG round trip and size', () => {
  const a = img(2, 1, [255, 0, 0, 255, 0, 0, 255, 128]);
  const bytes = encodePng(a);
  expect(pngSize(bytes)).toEqual({ width: 2, height: 1 });
  expect(Array.from(decodePng(bytes).data)).toEqual(Array.from(a.data));
  expect(() => pngSize(new Uint8Array(30))).toThrow('Not a PNG file');
});
test('decodes palette, gray, gray+alpha and 16-bit', () => {
  expect(Array.from(decodePng(Uint8Array.from(Buffer.from(PALETTE_2BIT, 'base64'))).data))
    .toEqual([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 76, 105, 113, 0]);
  expect(Array.from(decodePng(encode({ width: 2, height: 1, data: new Uint8Array([0, 200]), channels: 1, depth: 8 })).data))
    .toEqual([0, 0, 0, 255, 200, 200, 200, 255]);
  expect(Array.from(decodePng(encode({ width: 1, height: 1, data: new Uint8Array([10, 128]), channels: 2, depth: 8 })).data))
    .toEqual([10, 10, 10, 128]);
  expect(Array.from(decodePng(encode({ width: 1, height: 1, data: new Uint16Array([65535, 0, 32768, 65535]), channels: 4, depth: 16 })).data))
    .toEqual([255, 0, 128, 255]);
});
test('premultiply / unpremultiply', () => {
  expect(Array.from(premultiply(img(1, 1, [200, 100, 50, 128])).data)).toEqual([100, 50, 25, 128]);
  expect(Array.from(unpremultiply(img(1, 1, [100, 50, 25, 128])).data)).toEqual([199, 100, 50, 128]);
  expect(Array.from(unpremultiply(img(1, 1, [9, 9, 9, 0])).data)).toEqual([0, 0, 0, 0]);
});
test('isDefinitelyStraight', () => {
  expect(isDefinitelyStraight(img(1, 1, [255, 0, 0, 128]))).toBe(true);
  expect(isDefinitelyStraight(img(1, 1, [10, 0, 0, 0]))).toBe(true);
  expect(isDefinitelyStraight(img(1, 1, [100, 50, 25, 128]))).toBe(false);
});
test('trimBounds', () => {
  const t = createImage(4, 4); setPixel(t, 1, 2, [1, 2, 3, 4]);
  expect(trimBounds(t)).toEqual({ x: 1, y: 2, width: 1, height: 1 });
  expect(trimBounds(createImage(3, 3))).toBeNull();
});
test('rotateCW', () => {
  const r = rotateCW(img(2, 1, [1, 1, 1, 1, 2, 2, 2, 2]));
  expect([r.width, r.height]).toEqual([1, 2]); expect(getPixel(r, 0, 0)[0]).toBe(1); expect(getPixel(r, 0, 1)[0]).toBe(2);
});
test('resize averages in premultiplied space', () => {
  const half = resizeImage(img(2, 2, [255, 0, 0, 255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 0, 255, 255]), 0.5);
  expect(Array.from(half.data)).toEqual([128, 0, 128, 255]);
  const edge = resizeImage(img(2, 2, [0, 0, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255]), 0.5);
  expect(Array.from(edge.data)).toEqual([255, 0, 0, 191]);
  const odd = resizeImage(createImage(10, 7), 0.37); expect([odd.width, odd.height]).toEqual([4, 3]);
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/image.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `image.ts` và `png.ts`**

`encodePng` gọi `encode({ width, height, data, channels: 4, depth: 8 })`.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io/image.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): PNG codec and image operations" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Đọc, ghi và cắt atlas

**Files:**
- Create: `src/io/atlas.ts`, `src/io/atlas-cut.ts`
- Test: `tests/io/atlas.test.ts`

**Interfaces:**
- Consumes: `RgbaImage` và thao tác ảnh (Task 10).
- Produces:
```ts
// atlas.ts
export interface AtlasRegion { name: string; rotate: boolean; x: number; y: number; width: number; height: number;
  origWidth: number; origHeight: number; offsetX: number; offsetY: number; index: number }
export interface AtlasPage { name: string; width: number; height: number; format: string; minFilter: string; magFilter: string;
  repeat: string; regions: AtlasRegion[] }
export function parseAtlas(text: string): AtlasPage[];
export function writeAtlas(pages: AtlasPage[]): string;
// atlas-cut.ts
export function cutAtlasRegion(page: RgbaImage, region: AtlasRegion): RgbaImage;   // ảnh kích thước orig, vẫn giữ dạng như trên trang
export interface CutResult { images: Map<string, RgbaImage>; warnings: string[] }
export function cutAtlas(pages: Array<{ page: AtlasPage; image: RgbaImage | null }>, premultiplied: boolean): CutResult;
```

**`parseAtlas`:**
- Bỏ BOM, chấp nhận CRLF.
- Dòng không thụt lề và không có `:` là tên trang (đuôi `.png`) hoặc tên vùng. Dòng `key: value` là trường. Bỏ qua trường lạ (`split`, `pad`…).
- `rotate`: `true` hoặc `90` → true.
- Trường thiếu: `orig` = `size`, `offset` = 0,0, `index` = −1.
- `filter` tách theo dấu phẩy rồi bỏ khoảng trắng.

**`writeAtlas`:** đúng định dạng ở Global Constraints. Mỗi trang bắt đầu bằng `\n`.

**`cutAtlasRegion`:**
- Vùng thường: `crop(page, x, y, width, height)`. Vùng `rotate`: `rotateCW(crop(page, x, y, height, width))`.
- Dán vào ảnh trong suốt kích thước `origWidth × origHeight` tại `(offsetX, origHeight − offsetY − height)`.

**`cutAtlas`:**
- Trang thiếu ảnh → cảnh báo `Atlas page '${name}' is missing; its ${n} images were not imported.`
- `premultiplied` = true:
  - Nếu `isDefinitelyStraight(trang)` → cảnh báo `Atlas page '${name}' is not premultiplied; imported as straight alpha.` và không gỡ.
  - Ngược lại gỡ premultiply cho từng ảnh đã cắt.
- Trùng tên vùng → giữ vùng đầu tiên.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/atlas.test.ts
import { expect, test } from 'vitest';
import { parseAtlas, writeAtlas } from '../../src/io/atlas';
import { cutAtlas, cutAtlasRegion } from '../../src/io/atlas-cut';
import { blitImage, createImage, getPixel, rotateCCW, setPixel } from '../../src/io/image';

const TEXT = '\npage.png\nsize: 220,235\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n' +
  'captain_sushi\n  rotate: false\n  xy: 2, 54\n  size: 216, 179\n  orig: 217, 180\n  offset: 1, 0\n  index: -1\n' +
  'shadow\n  rotate: true\n  xy: 2, 2\n  size: 99, 50\n  orig: 100, 50\n  offset: 0, 0\n  index: -1\n';

test('parses and writes the exact Spine 3.8 format', () => {
  const [p] = parseAtlas(TEXT);
  expect(p).toMatchObject({ name: 'page.png', width: 220, height: 235, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none' });
  expect(p.regions[0]).toEqual({ name: 'captain_sushi', rotate: false, x: 2, y: 54, width: 216, height: 179, origWidth: 217, origHeight: 180, offsetX: 1, offsetY: 0, index: -1 });
  expect(p.regions[1].rotate).toBe(true);
  expect(writeAtlas([{ ...p, regions: [p.regions[0]] }])).toBe(TEXT.slice(0, TEXT.indexOf('shadow')));
});
test('tolerates BOM, CRLF, spaced filter, missing fields and several pages', () => {
  const t = '\uFEFF\r\na.png\r\nsize: 8,8\r\nformat: RGBA8888\r\nfilter: Linear, Linear\r\nrepeat: none\r\nr1\r\n  rotate: false\r\n  xy: 0, 0\r\n  size: 4, 4\r\n' +
    '\r\nb.png\r\nsize: 8,8\r\nformat: RGBA8888\r\nfilter: Nearest,Nearest\r\nrepeat: none\r\nr2\r\n  rotate: 90\r\n  xy: 1, 1\r\n  size: 2, 3\r\n';
  const pages = parseAtlas(t);
  expect(pages.map(p => p.name)).toEqual(['a.png', 'b.png']);
  expect(pages[0].magFilter).toBe('Linear');
  expect(pages[0].regions[0]).toMatchObject({ origWidth: 4, origHeight: 4, offsetX: 0, offsetY: 0, index: -1 });
  expect(pages[1].regions[0].rotate).toBe(true);
});
test('cuts a rotated region back to its original orientation', () => {
  const logical = createImage(4, 2);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) setPixel(logical, i, j, [i * 40, j * 100, 7, 255]);
  const page = createImage(10, 10); blitImage(page, rotateCCW(logical), 1, 1);
  const cut = cutAtlasRegion(page, { name: 'r', rotate: true, x: 1, y: 1, width: 4, height: 2, origWidth: 6, origHeight: 3, offsetX: 1, offsetY: 0, index: -1 });
  expect([cut.width, cut.height]).toEqual([6, 3]);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) expect(getPixel(cut, 1 + i, 1 + j)).toEqual(getPixel(logical, i, j));
  expect(getPixel(cut, 0, 0)).toEqual([0, 0, 0, 0]);
});
test('offset counts from the bottom', () => {
  const page = createImage(10, 10); setPixel(page, 5, 5, [9, 9, 9, 255]);
  const cut = cutAtlasRegion(page, { name: 'r', rotate: false, x: 5, y: 5, width: 2, height: 2, origWidth: 4, origHeight: 4, offsetX: 1, offsetY: 2, index: -1 });
  expect(getPixel(cut, 1, 0)).toEqual([9, 9, 9, 255]);
});
test('cutAtlas un-premultiplies, detects straight pages, reports missing pages', () => {
  const region = { name: 'p', rotate: false, x: 0, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, index: -1 };
  const page = (name: string) => ({ name, width: 1, height: 1, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none', regions: [{ ...region, name }] });
  const pma = createImage(1, 1); setPixel(pma, 0, 0, [100, 50, 25, 128]);
  const straight = createImage(1, 1); setPixel(straight, 0, 0, [255, 0, 0, 128]);
  const res = cutAtlas([{ page: page('a'), image: pma }, { page: page('b'), image: straight }, { page: page('c'), image: null }], true);
  expect(getPixel(res.images.get('a')!, 0, 0)).toEqual([199, 100, 50, 128]);
  expect(getPixel(res.images.get('b')!, 0, 0)).toEqual([255, 0, 0, 128]);
  expect(res.images.has('c')).toBe(false);
  expect(res.warnings).toEqual(["Atlas page 'b' is not premultiplied; imported as straight alpha.", "Atlas page 'c' is missing; its 1 images were not imported."]);
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/atlas.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `atlas.ts` và `atlas-cut.ts`**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io/atlas.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): atlas read/write and region cutting" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Đóng gói texture (MaxRects)

**Files:**
- Create: `src/io/pack.ts`
- Test: `tests/io/pack.test.ts`

**Interfaces:**
- Produces:
```ts
export interface PackItem { id: string; width: number; height: number }
export interface PackOptions { maxSize: number; padding: number; pot: boolean }
export interface PackedItem extends PackItem { x: number; y: number }
export interface PackedPage { width: number; height: number; items: PackedItem[] }
export function packRects(items: PackItem[], opts: PackOptions): PackedPage[];
```

**Thuật toán:**
1. Sắp xếp item theo `(height giảm, width giảm, id tăng)`.
2. Mỗi trang là một bin MaxRects kích thước `(maxSize − padding)²`. Item chiếm `(w + padding) × (h + padding)`, toạ độ thật = toạ độ trong bin + `padding`.
3. Chọn ô trống theo Best Short Side Fit, không xoay.
4. Thử các trang đang mở theo thứ tự. Không trang nào vừa thì mở trang mới.
5. Kích thước trang = `max(x + w) + padding` × `max(y + h) + padding`; `pot` thì làm tròn lên lũy thừa của 2.

**Lỗi:**
- Item có cạnh 0 → `Image '${id}' has zero size`.
- Item không vừa trang trống → `Image '${id}' (${w}x${h}) does not fit in a ${maxSize}x${maxSize} page with padding ${padding}`.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/pack.test.ts
import { expect, test } from 'vitest';
import { packRects, type PackedPage } from '../../src/io/pack';
const opts = { maxSize: 256, padding: 2, pot: false };
const noOverlap = (page: PackedPage, pad: number) => {
  for (const a of page.items) {
    expect(a.x).toBeGreaterThanOrEqual(pad); expect(a.y).toBeGreaterThanOrEqual(pad);
    expect(a.x + a.width + pad).toBeLessThanOrEqual(page.width); expect(a.y + a.height + pad).toBeLessThanOrEqual(page.height);
    for (const b of page.items) if (a !== b)
      expect(a.x + a.width + pad <= b.x || b.x + b.width + pad <= a.x || a.y + a.height + pad <= b.y || b.y + b.height + pad <= a.y).toBe(true);
  }
};
test('single item: tight page, optional power of two', () => {
  expect(packRects([{ id: 'a', width: 10, height: 10 }], opts)).toEqual([{ width: 14, height: 14, items: [{ id: 'a', width: 10, height: 10, x: 2, y: 2 }] }]);
  const [p] = packRects([{ id: 'a', width: 10, height: 10 }], { ...opts, pot: true }); expect([p.width, p.height]).toEqual([16, 16]);
});
test('no overlap, deterministic regardless of input order', () => {
  const items = [{ id: 'a', width: 100, height: 50 }, { id: 'b', width: 50, height: 50 }, { id: 'c', width: 30, height: 80 }];
  const pages = packRects(items, opts); expect(pages).toHaveLength(1); noOverlap(pages[0], 2);
  expect(packRects([...items].reverse(), opts)).toEqual(pages);
});
test('overflows into more pages', () => {
  const items = Array.from({ length: 5 }, (_, i) => ({ id: `i${i}`, width: 100, height: 100 }));
  const pages = packRects(items, { ...opts, maxSize: 210 });
  expect(pages.map(p => p.items.length)).toEqual([4, 1]); pages.forEach(p => noOverlap(p, 2));
});
test('errors name the image', () => {
  expect(() => packRects([{ id: 'big', width: 300, height: 10 }], opts)).toThrow("Image 'big' (300x10) does not fit in a 256x256 page with padding 2");
  expect(() => packRects([{ id: 'z', width: 0, height: 5 }], opts)).toThrow("Image 'z' has zero size");
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/pack.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `pack.ts`**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io/pack.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): MaxRects texture packer" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Tham chiếu của dữ liệu giữ nguyên, kiểm tra trước khi xuất, scale

**Files:**
- Create: `src/io/preserved-refs.ts`, `src/io/validate.ts`, `src/io/scale.ts`
- Test: `tests/io/validate.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 6, 8.
- Produces:
```ts
// preserved-refs.ts
export function collectPreservedRefs(doc: SkeletonDoc): { bones: Set<string>; slots: Set<string> };
// validate.ts
export interface ImageCatalog { has(name: string): boolean; names?: readonly string[] }
export interface ValidationResult { errors: string[]; warnings: string[] }
export function validateForExport(doc: SkeletonDoc, images: ImageCatalog): ValidationResult;
// scale.ts
export function scaleDoc(doc: SkeletonDoc, s: number): SkeletonDoc;   // bản sao mới
```

**`collectPreservedRefs`:**
- Tên xương: `bones[]` và `target` của `extras.ik` và `extras.transform`; `bones[]` của `extras.path`; `skin.preserved.bones`.
- Tên slot: `target` của `extras.path`; key slot bên trong `anim.preserved.deform[skin][slot]`.

**Lỗi** (đúng chuỗi):
- `Skeleton must have exactly one root bone.`
- `Bone with an empty name.` / `Slot with an empty name.`
- `Duplicate bone name '${n}'.` / `Duplicate slot name '${n}'.` / `Duplicate skin name '${n}'.`
- `Missing image '${img}' (attachment '${key}' in slot '${slot}', skin '${skin}').`
- `Animation '${a}' has keys for a bone that no longer exists.` / `… for a slot that no longer exists.`
- `Animation '${a}' has an invalid draw order key at ${time}s.` (order không phải hoán vị của toàn bộ id slot)
- `Kept constraint/skin data references missing bone '${n}'.` / `… missing slot '${n}'.`

**Cảnh báo:**
- `Image '${n}' is not used by any attachment.` (chỉ khi có `images.names`)
- `Slot '${s}' has no attachments.`
- `Animation '${a}' shows attachment '${k}' in slot '${s}', which no skin defines.`
- `Scale is not applied to kept constraint data.` (khi `s ≠ 1` và có preserved)

**`scaleDoc`** nhân `s` với: `x`, `y`, `length` của xương; `x`, `y`, `width`, `height` của region; `xy` của mesh không trọng số; `xs`, `ys` của mesh có trọng số; `width`, `height` của mesh; key translate. Không đụng góc xoay, key scale, key shear, uvs.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/validate.test.ts
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { createAnimation, createRegion, createSkin, LINEAR } from '../../src/core/model';
import { setupBounds } from '../../src/core/bounds';
import { collectPreservedRefs } from '../../src/io/preserved-refs';
import { scaleDoc } from '../../src/io/scale';
import { readSpineJson } from '../../src/io/spine-json/read';
import { validateForExport } from '../../src/io/validate';
import { buildDoc } from '../helpers/build';

const all = { has: () => true };
const ok = () => buildDoc({ bones: [['root', null], ['arm', 'root', { x: 10, length: 20 }]], slots: [['s', 'arm', { attachmentName: 'face' }]], regions: [['s', 'face', { x: 4, width: 8, height: 6 }]] });

test('preserved references', () => {
  const doc = readSpineJson(readFileSync(new URL('../fixtures/mini-38.json', import.meta.url), 'utf8')).doc;
  const refs = collectPreservedRefs(doc);
  expect([...refs.bones].sort()).toEqual(['arm', 'constructor']); expect([...refs.slots]).toEqual(['arm']);
});
test('a clean doc passes', () => expect(validateForExport(ok(), { has: () => true, names: ['face'] })).toEqual({ errors: [], warnings: [] }));
test('structural errors', () => {
  const d = ok(); d.bones.push({ ...d.bones[1], id: 'dup' }); d.bones.push({ ...d.bones[1], id: 'r2', name: 'root2', parentId: null });
  d.slots.push({ ...d.slots[0], id: 's2', name: '' }); d.skins.push(createSkin('default'));
  const { errors } = validateForExport(d, all);
  for (const e of ['Skeleton must have exactly one root bone.', "Duplicate bone name 'arm'.", 'Slot with an empty name.', "Duplicate skin name 'default'."])
    expect(errors).toContain(e);
});
test('missing image, dead references, bad draw order, preserved refs', () => {
  const d = ok(); const a = createAnimation('run');
  a.bones['ghost'] = { rotate: [{ time: 0, angle: 1, curve: LINEAR }] };
  a.drawOrder = [{ time: 0.5, order: ['nope'] }]; d.animations.push(a);
  d.extras.ik = [{ name: 'k', bones: ['leg'], target: 'root' }];
  const { errors } = validateForExport(d, { has: () => false });
  expect(errors).toEqual(expect.arrayContaining([
    "Missing image 'face' (attachment 'face' in slot 's', skin 'default').",
    "Animation 'run' has keys for a bone that no longer exists.",
    "Animation 'run' has an invalid draw order key at 0.5s.",
    "Kept constraint/skin data references missing bone 'leg'."]));
});
test('warnings', () => {
  const d = ok(); d.slots.push({ ...d.slots[0], id: 's2', name: 's2', attachmentName: null });
  const a = createAnimation('blink'); a.slots[d.slots[0].id] = { attachment: [{ time: 0, name: 'closed' }] }; d.animations.push(a);
  const { warnings } = validateForExport(d, { has: () => true, names: ['face', 'unused'] });
  expect(warnings).toEqual(expect.arrayContaining(["Image 'unused' is not used by any attachment.", "Slot 's2' has no attachments.",
    "Animation 'blink' shows attachment 'closed' in slot 's', which no skin defines."]));
});
test('scaleDoc scales lengths, not angles or scale keys', () => {
  const d = ok(); const a = createAnimation('m');
  a.bones[d.bones[1].id] = { translate: [{ time: 0, x: 8, y: 2, curve: LINEAR }], scale: [{ time: 0, x: 2, y: 2, curve: LINEAR }], rotate: [{ time: 0, angle: 30, curve: LINEAR }] };
  d.animations.push(a); d.bones[1].rotation = 45;
  const h = scaleDoc(d, 0.5);
  expect(h.bones[1]).toMatchObject({ x: 5, length: 10, rotation: 45 });
  expect(h.skins[0].entries[0].attachment).toMatchObject({ x: 2, width: 4, height: 3 });
  expect(h.animations[0].bones[h.bones[1].id]).toEqual({ translate: [{ time: 0, x: 4, y: 1, curve: LINEAR }], scale: [{ time: 0, x: 2, y: 2, curve: LINEAR }], rotate: [{ time: 0, angle: 30, curve: LINEAR }] });
  expect(d.bones[1].x).toBe(10);
  expect(setupBounds(h).width).toBeCloseTo(setupBounds(d).width / 2, 6);
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/validate.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết ba module theo Interfaces**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io/validate.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): export validation, preserved references and scaling" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Xuất bộ file cho spine-unity

**Files:**
- Create: `src/io/export.ts`, `tests/helpers/images.ts`, `tests/helpers/hero.ts`
- Test: `tests/io/export.test.ts`

**Interfaces:**
- Consumes: Tasks 9–13 và `imageNameOf` (Task 2).
- Produces:
```ts
// export.ts
export interface ExportSettings { name: string; scale: number; padding: number; maxSize: number; pot: boolean; pma: boolean; trim: boolean;
  atlasExtension: '.atlas.txt' | '.atlas' }
export const DEFAULT_EXPORT_SETTINGS: Omit<ExportSettings, 'name'>;
export interface ExportFile { path: string; data: Uint8Array | string }
export interface ExportResult { files: ExportFile[]; warnings: string[] }   // files: [json, atlas, ...trang]
export class ExportValidationError extends Error { constructor(readonly errors: string[]) }   // message = errors.join('\n')
export function exportSkeleton(doc: SkeletonDoc, loadImage: (name: string) => Promise<Uint8Array | null>, settings: ExportSettings): Promise<ExportResult>;
// tests/helpers/images.ts
export function solidPng(w: number, h: number, rgba: number[]): Uint8Array;
export function framedPng(w: number, h: number, inner: Rect, rgba: number[]): Uint8Array;   // trong suốt, có khối màu ở inner
// tests/helpers/hero.ts
export function heroDoc(): SkeletonDoc;   // bones root, body(root, x 10); slot 'a' trên body hiện 'a'; slot 'b' trên root hiện 'b'; region a 10×10, b 4×4
export function heroImages(): Map<string, Uint8Array>;   // a = framedPng(10,10,{2,2,6,6},[255,0,0,255]); b = solidPng(4,4,[0,0,255,255])
```

**Các bước của `exportSkeleton`:**
1. Lấy tập tên ảnh duy nhất từ mọi entry của mọi skin (`imageNameOf`). Ảnh nào được dùng bởi mesh hoặc linkedmesh thì đánh dấu "không cắt viền".
2. Tải và giải mã ảnh. Chạy `validateForExport` với catalog = ảnh tải được. Có lỗi → `throw new ExportValidationError(errors)`.
3. Với mỗi ảnh:
   - `scale ≠ 1` → `resizeImage`; `orig` = kích thước sau scale.
   - `trim` và không bị đánh dấu → `trimBounds`. Ảnh trong suốt hoàn toàn → vùng 1×1 tại (0, 0).
4. `packRects`, rồi dựng từng trang bằng `blitImage`. `pma` → `premultiply` cả trang.
5. Vùng atlas: `name` = tên ảnh, `offsetX = trim.x`, `offsetY = origH − (trim.y + trim.height)`. Trang thứ i (tính từ 0) tên `name + (i ? i+1 : '') + '.png'`.
6. JSON = `writeSpineJson(scaleDoc(doc, scale))`. Đường dẫn file: `${name}.json`, `${name}${atlasExtension}`, các trang.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/export.test.ts
import { expect, test } from 'vitest';
import { createRegion, WHITE } from '../../src/core/model';
import { parseAtlas } from '../../src/io/atlas';
import { DEFAULT_EXPORT_SETTINGS, exportSkeleton, ExportValidationError } from '../../src/io/export';
import { getPixel } from '../../src/io/image';
import { decodePng } from '../../src/io/png';
import { heroDoc, heroImages } from '../helpers/hero';
import { framedPng, solidPng } from '../helpers/images';

const settings = { ...DEFAULT_EXPORT_SETTINGS, name: 'hero' };
const loader = (m: Map<string, Uint8Array>) => async (n: string) => m.get(n) ?? null;
const atlasOf = (r: { files: { path: string; data: Uint8Array | string }[] }) => parseAtlas(r.files[1].data as string);
const region = (r: any, name: string) => atlasOf(r).flatMap(p => p.regions).find(x => x.name === name)!;

test('exports json, atlas and page with trimmed regions', async () => {
  const r = await exportSkeleton(heroDoc(), loader(heroImages()), settings);
  expect(r.files.map(f => f.path)).toEqual(['hero.json', 'hero.atlas.txt', 'hero.png']);
  expect(region(r, 'a')).toMatchObject({ width: 6, height: 6, origWidth: 10, origHeight: 10, offsetX: 2, offsetY: 2, rotate: false, index: -1 });
  expect(region(r, 'b')).toMatchObject({ width: 4, height: 4, origWidth: 4, origHeight: 4, offsetX: 0, offsetY: 0 });
  const page = decodePng(r.files[2].data as Uint8Array); const a = region(r, 'a');
  expect(getPixel(page, a.x, a.y)).toEqual([255, 0, 0, 255]);
  expect(JSON.parse(r.files[0].data as string).skeleton.spine).toBe('3.8.75');
});
test('premultiplied by default, straight on request', async () => {
  const doc = heroDoc(); const imgs = heroImages(); imgs.set('b', solidPng(1, 1, [200, 100, 50, 128]));
  const at = async (pma: boolean) => { const r = await exportSkeleton(doc, loader(imgs), { ...settings, pma }); const b = region(r, 'b'); return getPixel(decodePng(r.files[2].data as Uint8Array), b.x, b.y); };
  expect(await at(true)).toEqual([100, 50, 25, 128]); expect(await at(false)).toEqual([200, 100, 50, 128]);
});
test('trim off, .atlas extension, scale', async () => {
  expect(region(await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, trim: false }), 'a')).toMatchObject({ width: 10, offsetX: 0, offsetY: 0 });
  expect((await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, atlasExtension: '.atlas' })).files[1].path).toBe('hero.atlas');
  const half = await exportSkeleton(heroDoc(), loader(heroImages()), { ...settings, scale: 0.5 });
  expect(region(half, 'a')).toMatchObject({ origWidth: 5, origHeight: 5 });
  expect(JSON.parse(half.files[0].data as string).bones[1].x).toBe(5);
});
test('several pages are numbered', async () => {
  const doc = heroDoc(); const imgs = new Map([['a', solidPng(10, 10, [1, 1, 1, 255])], ['b', solidPng(10, 10, [2, 2, 2, 255])]]);
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'c', attachment: createRegion('c', { width: 10, height: 10 }) }); imgs.set('c', solidPng(10, 10, [3, 3, 3, 255]));
  const r = await exportSkeleton(doc, loader(imgs), { ...settings, maxSize: 16 });
  expect(r.files.map(f => f.path)).toEqual(['hero.json', 'hero.atlas.txt', 'hero.png', 'hero2.png', 'hero3.png']);
  expect(atlasOf(r).map(p => p.name)).toEqual(['hero.png', 'hero2.png', 'hero3.png']);
});
test('missing image blocks the export', async () => {
  const imgs = heroImages(); imgs.delete('b');
  const err = await exportSkeleton(heroDoc(), loader(imgs), settings).catch(e => e);
  expect(err).toBeInstanceOf(ExportValidationError);
  expect(err.errors).toContain("Missing image 'b' (attachment 'b' in slot 'b', skin 'default').");
});
test('shared image is packed once; transparent image becomes 1x1; mesh images are never trimmed', async () => {
  const doc = heroDoc(); const imgs = heroImages();
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'a2', attachment: createRegion('a2', { path: 'a', width: 10, height: 10 }) });
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'ghost', attachment: createRegion('ghost', { width: 8, height: 8 }) }); imgs.set('ghost', solidPng(8, 8, [0, 0, 0, 0]));
  doc.skins[0].entries.push({ slotId: doc.slots[0].id, key: 'm', attachment: { type: 'mesh', name: 'm', color: WHITE, uvs: [0, 0, 1, 0, 1, 1],
    triangles: [0, 1, 2], vertices: { weighted: false, xy: [0, 0, 10, 0, 10, 10] }, hull: 3 } });
  imgs.set('m', framedPng(10, 10, { x: 3, y: 3, width: 2, height: 2 }, [9, 9, 9, 255]));
  const r = await exportSkeleton(doc, loader(imgs), settings);
  expect(atlasOf(r).flatMap(p => p.regions).filter(x => x.name === 'a')).toHaveLength(1);
  expect(region(r, 'ghost')).toMatchObject({ width: 1, height: 1, origWidth: 8, origHeight: 8, offsetX: 0, offsetY: 7 });
  expect(region(r, 'm')).toMatchObject({ width: 10, height: 10, offsetX: 0, offsetY: 0 });
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/export.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `export.ts` và hai helper test**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): export Spine 3.8 json, atlas and pages" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 15: Đường dẫn, FileAccess, nhập skeleton cũ, file project

**Files:**
- Create: `src/io/path.ts`, `src/io/file-access.ts`, `src/io/load-spine.ts`, `src/io/project.ts`, `tests/helpers/memory-fs.ts`
- Test: `tests/io/path.test.ts`, `tests/io/load.test.ts`, `tests/io/project.test.ts`

**Interfaces:**
- Consumes: Tasks 8–11, 14 (`DEFAULT_EXPORT_SETTINGS`), `imageNameOf` (Task 2).
- Produces:
```ts
// path.ts
export function toPosix(p: string): string;
export function joinPath(...parts: string[]): string;    // gộp '.', '..', '//'; giữ '/' đầu hoặc ổ đĩa 'E:/'
export function dirnamePath(p: string): string;
export function basenamePath(p: string, ext?: string): string;
export function isAbsolutePath(p: string): boolean;      // '/x', 'E:/x', 'E:\\x'
export function resolvePath(base: string, p: string): string;
// file-access.ts
export interface FileAccess {
  readText(path: string): Promise<string>; readBytes(path: string): Promise<Uint8Array>;
  writeText(path: string, text: string): Promise<void>; writeBytes(path: string, data: Uint8Array): Promise<void>;
  exists(path: string): Promise<boolean>; isDirectory(path: string): Promise<boolean>;
  listFiles(dir: string): Promise<string[]>;   // đệ quy, chỉ file, đường dẫn tương đối kiểu posix, đã sắp xếp
  mkdirp(path: string): Promise<void>; rename(from: string, to: string): Promise<void>;
}
// load-spine.ts
export interface LoadOptions { atlasPremultiplied: boolean }
export interface LoadedSkeleton { doc: SkeletonDoc; name: string; images: Map<string, Uint8Array>; missing: string[]; warnings: string[] }
export function loadSpineSkeleton(fs: FileAccess, jsonPath: string, opts: LoadOptions): Promise<LoadedSkeleton>;
// project.ts
export const PROJECT_EXTENSION = '.bonework';
export interface ProjectFile { format: 'bonework'; version: 1; imagesDir: string; doc: SkeletonDoc;
  exportSettings: Omit<ExportSettings, 'name'>; editor: Record<string, unknown> }
export class ProjectFormatError extends Error {}
export function createProject(doc: SkeletonDoc): ProjectFile;     // imagesDir 'images', cài đặt xuất mặc định, editor {}
export function serializeProject(p: ProjectFile): string;         // JSON 2 dấu cách + '\n'
export function parseProject(text: string): ProjectFile;
export function saveProject(fs: FileAccess, projectPath: string, project: ProjectFile, images?: ReadonlyMap<string, Uint8Array>): Promise<void>;
export interface OpenedProject { project: ProjectFile; imagesDir: string; imageNames: string[] }
export function openProject(fs: FileAccess, projectPath: string): Promise<OpenedProject>;
export function listImageNames(fs: FileAccess, imagesDir: string): Promise<string[]>;   // .png (không phân biệt hoa thường), bỏ đuôi, đã sắp xếp
// tests/helpers/memory-fs.ts
export class MemoryFs implements FileAccess { constructor(files?: Record<string, Uint8Array | string>); has(p: string): boolean;
  text(p: string): string; bytes(p: string): Uint8Array; delete(p: string): void }   // phân biệt hoa/thường như ổ đĩa trên Linux
```

**`loadSpineSkeleton`:**
1. `name = basenamePath(jsonPath, '.json')`. Đọc file JSON bằng `readSpineJson`.
2. Danh sách thư mục ứng viên (bỏ trùng, chỉ giữ thư mục tồn tại):
   - `resolvePath(dir, imagesPath)` nếu có `imagesPath`;
   - `joinPath(dir, 'images')`.
3. Gọi `listFiles` một lần cho mỗi thư mục. Với mỗi tên ảnh cần (sắp xếp), lấy bản đầu tiên tìm thấy trong các thư mục ứng viên:
   - Ưu tiên `${name}.png` khớp chính xác.
   - Nếu chỉ khớp khi bỏ qua hoa/thường: vẫn dùng file đó và cảnh báo `Image '${name}' matched file '${actual}' only when ignoring letter case.`
4. Ảnh còn thiếu thì tìm trong atlas cùng thư mục với JSON, theo thứ tự `${name}.atlas.txt`, `${name}.atlas`, rồi các file `*.atlas` / `*.atlas.txt` còn lại (sắp xếp). Đọc trang PNG nằm cạnh atlas, dùng `cutAtlas(…, opts.atlasPremultiplied)`, rồi `encodePng`.
5. Ảnh vẫn thiếu → thêm vào `missing` và cảnh báo `Missing image '${n}'.`

**`saveProject`:**
- Ghi ảnh vào `dirname(projectPath)/imagesDir/<name>.png`.
- Ghi project ra `<projectPath>.tmp`, rồi `rename` sang `projectPath`.

**`parseProject`:**
- Sai `format` → `Not a Bonework project.`
- `version > 1` → `Project version ${v} is newer than this app supports (1).`

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/io/path.test.ts
import { expect, test } from 'vitest';
import { basenamePath, dirnamePath, isAbsolutePath, joinPath, resolvePath, toPosix } from '../../src/io/path';
test('paths', () => {
  expect(toPosix('E:\\new enemy\\a.json')).toBe('E:/new enemy/a.json');
  expect(joinPath('E:/a', '../b')).toBe('E:/b'); expect(joinPath('/a/b', './c/')).toBe('/a/b/c');
  expect(resolvePath('E:/x/y', './images/')).toBe('E:/x/y/images'); expect(resolvePath('E:/x', 'C:/Users/Khoa/img')).toBe('C:/Users/Khoa/img');
  expect(isAbsolutePath('C:\\Users')).toBe(true); expect(isAbsolutePath('images')).toBe(false);
  expect(dirnamePath('E:/a/b.json')).toBe('E:/a'); expect(basenamePath('E:/a/thư mục/b.json', '.json')).toBe('b');
});

// tests/io/load.test.ts
import { expect, test } from 'vitest';
import { getPixel } from '../../src/io/image';
import { decodePng } from '../../src/io/png';
import { loadSpineSkeleton } from '../../src/io/load-spine';
import { writeAtlas } from '../../src/io/atlas';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { heroDoc, heroImages } from '../helpers/hero';
import { solidPng } from '../helpers/images';
import { MemoryFs } from '../helpers/memory-fs';

const json = (images: string) => { const j = JSON.parse(writeSpineJson(heroDoc())); j.skeleton.images = images; return JSON.stringify(j); };
const opts = { atlasPremultiplied: true };

test('uses skeleton.images relative to the json', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new MemoryFs({ '/p/hero.json': json('./imgs/'), '/p/imgs/a.png': a, '/p/imgs/b.png': b });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.name).toBe('hero'); expect([...r.images.keys()].sort()).toEqual(['a', 'b']); expect(r.missing).toEqual([]);
});
test('falls back to images/ when skeleton.images points to another machine', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new MemoryFs({ '/p/hero.json': json('C:/Users/Khoa/elsewhere/'), '/p/images/a.png': a, '/p/images/b.png': b });
  expect((await loadSpineSkeleton(fs, '/p/hero.json', opts)).missing).toEqual([]);
});
test('cuts images from the atlas when no image folder exists', async () => {
  const page = { name: 'hero.png', width: 2, height: 1, format: 'RGBA8888', minFilter: 'Linear', magFilter: 'Linear', repeat: 'none', regions: [
    { name: 'a', rotate: false, x: 0, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, index: -1 },
    { name: 'b', rotate: false, x: 1, y: 0, width: 1, height: 1, origWidth: 1, origHeight: 1, offsetX: 0, offsetY: 0, index: -1 }] };
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas': writeAtlas([page]), '/p/hero.png': solidPng(2, 1, [100, 50, 25, 128]) });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]); expect(getPixel(decodePng(r.images.get('a')!), 0, 0)).toEqual([199, 100, 50, 128]);
});
test('letter-case mismatch is accepted with a warning', async () => {
  const [a, b] = [...heroImages().values()];
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/images/A.png': a, '/p/images/b.png': b });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual([]);
  expect(r.warnings).toContain("Image 'a' matched file 'A.png' only when ignoring letter case.");
});
test('missing atlas page and missing images are reported, not fatal', async () => {
  const fs = new MemoryFs({ '/p/hero.json': json('./images/'), '/p/hero.atlas': '\nhero.png\nsize: 2,1\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\na\n  rotate: false\n  xy: 0, 0\n  size: 1, 1\n  orig: 1, 1\n  offset: 0, 0\n  index: -1\n' });
  const r = await loadSpineSkeleton(fs, '/p/hero.json', opts);
  expect(r.missing).toEqual(['a', 'b']);
  expect(r.warnings).toEqual(expect.arrayContaining(["Atlas page 'hero.png' is missing; its 1 images were not imported.", "Missing image 'a'.", "Missing image 'b'."]));
});

// tests/io/project.test.ts
import { expect, test } from 'vitest';
import { createProject, openProject, parseProject, saveProject, serializeProject } from '../../src/io/project';
import { heroDoc, heroImages } from '../helpers/hero';
import { MemoryFs } from '../helpers/memory-fs';
test('project round trip and errors', () => {
  const p = createProject(heroDoc());
  expect(parseProject(serializeProject(p))).toEqual(p);
  expect(p.exportSettings.atlasExtension).toBe('.atlas.txt');
  expect(() => parseProject('{"format":"x"}')).toThrow('Not a Bonework project.');
  expect(() => parseProject(JSON.stringify({ ...p, version: 2 }))).toThrow('Project version 2 is newer than this app supports (1).');
});
test('save writes images and the project atomically; open lists images', async () => {
  const fs = new MemoryFs(); const imgs = heroImages(); imgs.set('sub/c', imgs.get('b')!);
  await saveProject(fs, '/proj/hero.bonework', createProject(heroDoc()), imgs);
  expect(fs.has('/proj/hero.bonework')).toBe(true); expect(fs.has('/proj/hero.bonework.tmp')).toBe(false);
  expect(fs.has('/proj/images/sub/c.png')).toBe(true);
  const opened = await openProject(fs, '/proj/hero.bonework');
  expect(opened.imagesDir).toBe('/proj/images'); expect(opened.imageNames).toEqual(['a', 'b', 'sub/c']);
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/io/path.test.ts tests/io/load.test.ts tests/io/project.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết các module theo Interfaces**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/io && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(io): paths, legacy skeleton loading and project files" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 16: Lệnh `bonework`

**Files:**
- Create: `src/cli/run.ts`, `src/cli/node-fs.ts`, `src/cli/main.ts`
- Test: `tests/cli/cli.test.ts`

**Interfaces:**
- Consumes: Tasks 13–15.
- Produces:
```ts
// run.ts
export interface CliOutput { out(line: string): void; err(line: string): void }
export function runCli(argv: string[], fs: FileAccess, io: CliOutput): Promise<number>;   // 0 ok, 1 lỗi, 2 sai cú pháp
// node-fs.ts
export function createNodeFs(): FileAccess;   // node:fs/promises; đường dẫn vào: toPosix
// main.ts: process.exitCode = await runCli(process.argv.slice(2), createNodeFs(), { out: console.log, err: console.error })
```

**Cú pháp** (dùng `parseArgs` của `node:util`). Thông điệp `Usage:` in ra nguyên văn:

```
Usage:
  bonework export <project.bonework|skeleton.json> <outDir> [options]
  bonework import <skeleton.json> <projectDir> [--atlas-straight]
  bonework check <project.bonework|skeleton.json>
Export options: --scale <n> --padding <n> --max-size <n> --pot --no-pma --no-trim --atlas-ext <.atlas.txt|.atlas> --name <name>
```

**Các lệnh:**
- **`export`:**
  - Đầu vào `.json` → `loadSpineSkeleton`. Đầu vào `.bonework` → `openProject` và đọc ảnh từ `imagesDir`.
  - Cài đặt = cài đặt của project (hoặc mặc định), rồi ghi đè bằng cờ. `name` = `--name` hoặc tên file vào.
  - Ghi từng file vào `outDir` (`mkdirp`) và in `wrote <đường dẫn>`. Cảnh báo in `warning: …`.
  - `ExportValidationError` → in `error: <lỗi>` cho từng lỗi và trả 1.
- **`import`:** `loadSpineSkeleton` → `saveProject(${projectDir}/${name}.bonework, createProject(doc), images)` → in `wrote …` và các cảnh báo; trả 0.
- **`check`:** `validateForExport` → in lỗi và cảnh báo; không có lỗi thì in `OK` và trả 0, có lỗi trả 1.
- Lệnh lạ hoặc thiếu tham số → in `Usage:` ra `err`, trả 2. Lỗi khác bất kỳ → `error: <message>`, trả 1.
- Mọi đường dẫn tham số đi qua `toPosix` trước khi dùng (người dùng Windows gõ `E:\new enemy\x.json`).

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/cli/cli.test.ts
import { mkdtempSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { runCli } from '../../src/cli/run';
import { createNodeFs } from '../../src/cli/node-fs';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { heroDoc, heroImages } from '../helpers/hero';
import { MemoryFs } from '../helpers/memory-fs';

const setup = () => { const i = heroImages(); return new MemoryFs({ '/p/hero.json': writeSpineJson(heroDoc()), '/p/images/a.png': i.get('a')!, '/p/images/b.png': i.get('b')! }); };
const run = async (fs: MemoryFs, ...argv: string[]) => { const out: string[] = [], err: string[] = []; const code = await runCli(argv, fs, { out: l => out.push(l), err: l => err.push(l) }); return { code, out, err }; };

test('export from json', async () => {
  const fs = setup(); const r = await run(fs, 'export', '/p/hero.json', '/out');
  expect(r.code).toBe(0); expect(['/out/hero.json', '/out/hero.atlas.txt', '/out/hero.png'].every(p => fs.has(p))).toBe(true);
  expect(r.out).toContain('wrote /out/hero.json');
});
test('export flags', async () => {
  const fs = setup(); expect((await run(fs, 'export', '/p/hero.json', '/out', '--atlas-ext', '.atlas', '--no-pma', '--name', 'enemy')).code).toBe(0);
  expect(fs.has('/out/enemy.atlas') && fs.has('/out/enemy.json')).toBe(true);
});
test('missing image fails with a clear error', async () => {
  const fs = setup(); fs.delete('/p/images/b.png');
  const r = await run(fs, 'export', '/p/hero.json', '/out');
  expect(r.code).toBe(1); expect(r.err).toContain("error: Missing image 'b' (attachment 'b' in slot 'b', skin 'default').");
});
test('import, check, export from project', async () => {
  const fs = setup();
  expect((await run(fs, 'import', '/p/hero.json', '/proj')).code).toBe(0);
  expect(fs.has('/proj/hero.bonework') && fs.has('/proj/images/a.png')).toBe(true);
  const c = await run(fs, 'check', '/proj/hero.bonework'); expect(c.code).toBe(0); expect(c.out).toContain('OK');
  expect((await run(fs, 'export', '/proj/hero.bonework', '/out2')).code).toBe(0); expect(fs.has('/out2/hero.png')).toBe(true);
});
test('usage errors', async () => {
  const none = await run(setup()); expect(none.code).toBe(2); expect(none.err.join('\n')).toContain('Usage:');
  expect((await run(setup(), 'frobnicate')).code).toBe(2);
});
test('node fs handles Vietnamese names and spaces', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'bonework-')), 'thư mục thử'); mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'hero.json'), writeSpineJson(heroDoc()));
  for (const [n, png] of heroImages()) writeFileSync(join(dir, 'images', `${n}.png`), png);
  const code = await runCli(['export', join(dir, 'hero.json'), join(dir, 'ra ngoài')], createNodeFs(), { out: () => {}, err: () => {} });
  expect(code).toBe(0); expect(existsSync(join(dir, 'ra ngoài', 'hero.atlas.txt'))).toBe(true);
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/cli`
Expected: FAIL.

- [ ] **Step 3: Viết `run.ts`, `node-fs.ts`, `main.ts`**

- [ ] **Step 4: Chạy lại, kèm thử bằng tay**

Run: `npx vitest run && npm run typecheck && npm run bonework -- check tests/fixtures/mini-38.json`
Expected: mọi test PASS. Lệnh check trả mã 1 (fixture không có ảnh) và in `error: Missing image 'body' …`.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(cli): bonework export/import/check" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 17: Kiểm chứng trên dữ liệu thật

**Files:**
- Create: `tests/helpers/pose-compare.ts`, `tests/helpers/find-skeletons.ts`
- Test: `tests/user-data/roundtrip.test.ts`, `tests/user-data/export-real.test.ts`, `tests/user-data/spine-examples.test.ts`

**Interfaces:**
- Consumes: mọi task trước.
- Produces:
```ts
// pose-compare.ts
export interface PoseDiff { maxPos: number; maxMatrix: number; drawOrderMismatches: number; worst: string }
export function comparePoses(a: SkeletonDoc, b: SkeletonDoc, fps?: number): PoseDiff;
// find-skeletons.ts
export function findSpineJsonFiles(roots: string[], maxDepth?: number): string[];   // bỏ qua node_modules, 'Spine Pro', $RECYCLE.BIN, System Volume Information
```

**`comparePoses`:**
- Duyệt setup pose và từng anim (khớp theo tên); `t = f/fps` với `f = 0..ceil(duration·fps)`, thêm `t = duration`.
- Xương và slot khớp theo chỉ số.
- `maxPos`: lệch lớn nhất của `worldX/worldY` và đỉnh attachment trên mọi skin (bỏ qua preserved).
- `maxMatrix`: lệch lớn nhất của `a, b, c, d`.
- `drawOrderMismatches`: số khung hình có `drawOrder` khác nhau.

Mọi test trong `tests/user-data` dùng `describe.skipIf(!process.env.BONEWORK_USER_FIXTURES)` (riêng `spine-examples` dùng `BONEWORK_SPINE_EXAMPLES`), nên mặc định bị bỏ qua.

- [ ] **Step 1: Viết các test**

```ts
// tests/user-data/roundtrip.test.ts
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readSpineJson } from '../../src/io/spine-json/read';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { expectEquivalent, toComparable } from '../helpers/comparable';
import { findSpineJsonFiles } from '../helpers/find-skeletons';
import { comparePoses } from '../helpers/pose-compare';

const roots = (process.env.BONEWORK_USER_FIXTURES ?? '').split(';').filter(Boolean);
describe.skipIf(roots.length === 0)('round trip on real files', () => {
  const files = roots.length ? findSpineJsonFiles(roots) : [];
  test('finds the studio files', () => expect(files.length).toBeGreaterThanOrEqual(34));
  test.each(files)('%s', (file) => {
    const d1 = readSpineJson(readFileSync(file, 'utf8')).doc;
    const d2 = readSpineJson(writeSpineJson(d1)).doc;
    expectEquivalent(toComparable(d2), toComparable(d1));
    const diff = comparePoses(d1, d2);
    expect(diff.maxPos, diff.worst).toBeLessThanOrEqual(0.01);
    expect(diff.maxMatrix, diff.worst).toBeLessThanOrEqual(1e-4);
    expect(diff.drawOrderMismatches).toBe(0);
  });
});
```

- **`export-real.test.ts`** — với mỗi file:
  - `loadSpineSkeleton(createNodeFs(), file, { atlasPremultiplied: true })`.
  - Nếu `missing` rỗng: `exportSkeleton` thành công; mọi vùng trong atlas xuất ra có `origWidth/origHeight` bằng kích thước (`pngSize`) của ảnh nguồn.
  - Nếu `missing` không rỗng: `exportSkeleton` ném `ExportValidationError` và chỉ chứa lỗi `Missing image …`.
- **`spine-examples.test.ts`** — `goblins/export`:
  - `goblins.atlas` + `goblins.png` cắt với `premultiplied: false` phải khớp **tuyệt đối** từng ảnh trong `goblins/images/`.
  - `goblins-pma.atlas` cắt với `premultiplied: true`: so `premultiply(cut)` với `premultiply(ảnh gốc)`, lệch tối đa 1 trên mỗi kênh. (Đây là chỗ chỉnh so với spec §6: so sánh trực tiếp sau khi gỡ premultiply không công bằng ở pixel có alpha thấp.)
  - `goblins-pro.json` vượt qua kiểm tra round trip như trên.

- [ ] **Step 2: Chạy trên dữ liệu thật**

Run (Git Bash):

```bash
BONEWORK_USER_FIXTURES="E:/;C:/Users/LENOVO/Documents/Codex/spine-tako-work" \
BONEWORK_SPINE_EXAMPLES="E:/Spine Pro v3.8.75 (WIN)/Spine Pro v3.8.75 (WIN)/Setup/examples" \
npx vitest run tests/user-data
```

Expected: PASS cho cả 34 file. Các file có atlas mất trang PNG thì đúng như dự kiến: xuất bị chặn vì thiếu ảnh.

- [ ] **Step 3: Nếu có file fail**

Với mỗi khác biệt:
1. Viết một unit test tái hiện ở đúng task sở hữu module đó.
2. Sửa đúng module đó.
3. Chạy lại cả `npx vitest run` lẫn lệnh ở Step 2.

Không nới sai số để test qua.

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "test: verify round trip and export on real Spine data" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 18: Kiểm tra trong Unity (tiêu chí xong của bước 1)

**Files:**
- Create: `scripts/export-all.sh`, `docs/verification/m1-unity-check.md`

- [ ] **Step 1: Xuất toàn bộ**

`scripts/export-all.sh <danh sách thư mục gốc> <thư mục ra>`: với mỗi file JSON Spine tìm được, chạy `npm run bonework -- export <file> <ra>/<tên>`, rồi in bảng `tên | ok/lỗi`.

Run: `bash scripts/export-all.sh "E:/" out/unity-check`
Expected: mỗi con đủ ảnh có `.json`, `.atlas.txt`, `.png`.

- [ ] **Step 2: Hỏi người dùng (dừng ở đây cho tới khi có trả lời)**

- Đường dẫn project Unity và bản spine-unity đang dùng. Lưu ý: 14 file là 3.6.50. Nếu game cũ chạy spine-unity 3.6 thì cần thêm bản xuất 3.6 (sẽ thành một task mới).
- Cho phép dùng Unity MCP để chép file vào `Assets/BoneworkCheck/` và mở scene thử, hay bạn tự kiểm theo danh sách.

- [ ] **Step 3: Kiểm tra**

Với ít nhất `enemy_tako` (nhiều anim), `gameover_anim` (có mesh) và `character` (13 skin; nhập từ 3.6):
1. spine-unity nhận file và tạo SkeletonDataAsset, console không lỗi.
2. Mọi anim chạy được.
3. Ảnh chụp vài khung hình khớp với bản xuất gốc của Spine.

- [ ] **Step 4: Ghi kết quả**

Ghi vào `docs/verification/m1-unity-check.md`: file nào, anim nào, đạt hay không, ảnh chụp nếu có. Commit:

```bash
git add scripts docs/verification && git commit -m "docs: record M1 Unity verification" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Lộ trình sau M1 (mỗi bước một plan riêng)

- **M2:** vỏ Electron (electron-vite, preload `window.bonework` bọc `FileAccess`), renderer WebGL2 dùng `poseAt`/`attachmentWorldVertices`, viewport chỉ xem, mở file cũ, đổi skin, phát anim; build thử trên Mac.
- **M3:** `DocStore` (Immer + undo), cây Hierarchy, Properties, công cụ Setup, khoá xương/slot theo `collectPreservedRefs`.
- **M4:** chế độ Animate, tự đặt key, timeline dopesheet, ô chỉnh curve.
- **M5:** hộp thoại Export và Settings, backup tự động, electron-builder (Windows NSIS + portable, macOS dmg universal), GitHub Actions, test giao diện bằng Playwright, đo hiệu năng.
