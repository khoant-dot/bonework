# Bonework M2 (Electron + render + viewport chỉ xem) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App desktop Bonework (Electron) mở file Spine cũ (`.json`) hoặc project `.bonework`, vẽ đúng bằng WebGL, đổi skin, phát mọi anim, chạy được trên Windows và macOS.

**Architecture:** Electron main (`src/main`) giữ quyền đọc/ghi file và mở hộp thoại; preload (`src/preload`) đưa ra một API nhỏ `window.bonework` (FileAccess qua IPC). Renderer gồm `src/render` (camera, dựng danh sách vẽ, WebGL, lớp Canvas vẽ xương — phần logic là hàm thuần, test bằng Vitest) và `src/ui` (React: tải tài liệu, phát anim, bố cục). `src/core` và `src/io` của bước 1 được dùng nguyên, không thêm phụ thuộc Node/DOM.

**Tech Stack:** Electron 45, electron-vite 6, Vite 8, React 19, TypeScript, Vitest 5, Playwright 1.64 (`_electron`), fast-png (đã có).

**Spec:** `docs/superpowers/specs/2026-10-25-bonework-editor-design.md` — plan này làm **bước 2** ở §8 (“Vỏ Electron + render + viewport chỉ xem — mở mọi file cũ, đổi skin, phát mọi anim đúng; chạy được trên Mac”), dựa trên §4.3, §4.4 (phần chỉ xem), §4.5.

## Global Constraints

- `src/core`, `src/io` không import `node:*`/DOM (giữ `tsconfig.lib.json`). `src/render` và `src/ui` không import `node:*` hay `electron`; chỉ dùng `window.bonework`.
- Electron: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`. Preload build ra CommonJS (yêu cầu của preload sandbox).
- Hệ toạ độ thế giới y hướng lên; màn hình y hướng xuống. Mặc định 30 fps.
- Texture nạp dạng premultiplied: ảnh RGBA thẳng được `premultiply()` (src/io/image) trước khi upload; shader nhân với tint đã premultiply `(r·a, g·a, b·a, a)` của màu slot × màu attachment.
- Blend: normal `ONE, ONE_MINUS_SRC_ALPHA`; additive `ONE, ONE`; multiply `DST_COLOR, ONE_MINUS_SRC_ALPHA`; screen `ONE, ONE_MINUS_SRC_COLOR`.
- Ảnh thiếu vẽ bằng ô thay thế màu hồng, tint premultiplied `[0.6, 0, 0.6, 0.6]`, kèm cảnh báo; không bao giờ làm app dừng.
- Chuỗi giao diện bằng tiếng Anh. Phím tắt `CmdOrCtrl`. Tiêu đề cửa sổ: `Bonework` hoặc `<tên file> — Bonework`.
- Node ≥ 22.12. Commit cuối mỗi task kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Dữ liệu thật chỉ đọc qua biến môi trường (`BONEWORK_USER_FIXTURES`, `BONEWORK_UNITY_DUMPS`), không commit.

## Review Focus

1. **File thiếu ảnh hoặc lỗi định dạng** (bản 4.x, JSON hỏng): app hiện thông báo rõ trong giao diện, vẫn chạy, không màn hình trắng. Test: Task 8 (load-document), Task 9 (e2e mở file hỏng).
2. **Khung bao rỗng hoặc cực lớn** (skeleton không có ảnh nào hiện, hoặc rộng hàng chục nghìn px): “fit” không chia cho 0, zoom bị kẹp trong [0.01, 100]. Test: Task 3.
3. **Đổi kích thước cửa sổ và màn hình HiDPI** (devicePixelRatio 2 trên Mac Retina): canvas nét, toạ độ chuột khớp (camera làm việc bằng px CSS, chỉ renderer nhân dpr). Test: Task 6 (`resize(64, 64, 2)` → backing 128×128), Task 9 (e2e resize).
4. **Mở file thứ hai khi đang phát**: trạng thái phát, skin, anim được đặt lại; texture cũ được giải phóng. Test: Task 6 (giải phóng texture), Task 9 (e2e mở liên tiếp).
5. **Đường dẫn tiếng Việt có dấu cách, và file mở bằng tham số dòng lệnh / Finder**: mở được như bình thường. Test: Task 2 (fileFromArgv), Task 9 (e2e mở file trong thư mục tiếng Việt).

---

## Cấu trúc file (M2)

```
electron.vite.config.ts      build main / preload / renderer
tsconfig.web.json            src/render + src/ui (DOM, JSX)
playwright.config.ts         e2e Electron
src/shared/api.ts            BoneworkApi, FS_METHODS, kênh IPC
src/main/main.ts             cửa sổ, vòng đời app, mở file từ argv/Finder
src/main/ipc.ts              registerFsHandlers, registerDialogHandlers
src/main/menu.ts             buildMenuTemplate
src/main/argv.ts             fileFromArgv
src/preload/preload.ts       contextBridge → window.bonework
src/render/camera.ts         Camera, worldToScreen, screenToWorld, zoomAt, fitBounds
src/render/draw-list.ts      buildDrawList → DrawCommand[]
src/render/gl-renderer.ts    WebGL2: shader, texture, vẽ DrawCommand
src/render/overlay.ts        boneOutline, gridLines, drawOverlay (Canvas 2D)
src/ui/index.html, main.tsx  điểm vào renderer
src/ui/bridge-fs.ts          rendererFs(): FileAccess qua window.bonework
src/ui/load-document.ts      loadDocument(fs, path) → LoadedDocument
src/ui/playback.ts           Playback, tick, seek, frameOf
src/ui/App.tsx, Viewport.tsx, Sidebar.tsx, PlaybackBar.tsx, app.css
src/cli/node-fs.ts           (giữ nguyên; main import lại)
tools/unity/BoneworkDump.cs  xuất pose từng khung từ spine-csharp
tests/render/*, tests/ui/*, tests/main/*, tests/user-data/unity-pose.test.ts
e2e/*.spec.ts, e2e/fixtures.ts
docs/run-on-mac.md
```

---

### Task 1: Khung Electron + Vite + React và bài test khói e2e

**Files:**
- Create: `electron.vite.config.ts`, `tsconfig.web.json`, `playwright.config.ts`, `src/shared/api.ts`, `src/main/main.ts`, `src/preload/preload.ts`, `src/ui/index.html`, `src/ui/main.tsx`, `src/ui/App.tsx`, `src/ui/app.css`, `e2e/fixtures.ts`, `e2e/smoke.spec.ts`
- Modify: `package.json` (scripts, deps), `tsconfig.node.json` (thêm `src/main`, `src/preload`, `e2e`), `.gitignore` (`out/`, `test-results/`, `playwright-report/`)

**Interfaces:**
- Produces:
```ts
// src/shared/api.ts
import type { FileAccess } from '../io/file-access';
export const FS_METHODS = ['readText', 'readBytes', 'writeText', 'writeBytes', 'exists', 'isDirectory',
  'listFiles', 'listDir', 'mkdirp', 'rename'] as const;
export type FsMethod = (typeof FS_METHODS)[number];
export const CHANNELS = { fs: (m: FsMethod) => `fs:${m}`, openDialog: 'dialog:open', openFile: 'app:open-file' } as const;
export interface BoneworkApi {
  fs: FileAccess;
  openDialog(): Promise<string | null>;          // đường dẫn đã chọn, hoặc null khi huỷ
  onOpenFile(cb: (path: string) => void): () => void;   // main gửi khi mở từ menu/argv/Finder; trả hàm huỷ đăng ký
  platform: 'win32' | 'darwin' | 'linux';
}
declare global { interface Window { bonework: BoneworkApi } }
// e2e/fixtures.ts
export function launchApp(args?: string[]): Promise<{ app: ElectronApplication; page: Page }>;  // chạy out/main/index.js
```

- [ ] **Step 1: Cài đặt và cấu hình**

```bash
npm install -D electron electron-vite vite @vitejs/plugin-react react react-dom @types/react @types/react-dom @playwright/test
npm pkg set main=out/main/index.js scripts.dev="electron-vite dev" scripts.build="electron-vite build" scripts.app="electron-vite preview" scripts.test:e2e="electron-vite build && playwright test" scripts.typecheck="tsc -p tsconfig.lib.json --noEmit && tsc -p tsconfig.node.json --noEmit && tsc -p tsconfig.web.json --noEmit"
```

- `electron.vite.config.ts`: main entry `src/main/main.ts`; preload entry `src/preload/preload.ts` với `build.rollupOptions.output.format: 'cjs'`; renderer `root: 'src/ui'`, plugin React.
- `tsconfig.web.json`: extends base, `lib: ["ES2022", "DOM", "DOM.Iterable"]`, `jsx: "react-jsx"`, `types: []`, include `src/ui`, `src/render`, `src/shared`, `src/core`, `src/io`.
- `main.ts`: một `BrowserWindow` 1280×800, `title: 'Bonework'`, `backgroundColor: '#1e1e1e'`, `webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false }`; thoát khi đóng hết cửa sổ (trừ macOS).
- `preload.ts` ở task này chỉ đưa `platform` lên `window.bonework` (fs và dialog ở Task 2).
- `App.tsx` hiện chữ `Open a Spine .json or a .bonework project` ở giữa.

- [ ] **Step 2: Viết test khói (sẽ fail)**

```ts
// e2e/smoke.spec.ts
import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';
test('app starts with an isolated renderer', async () => {
  const { app, page } = await launchApp();
  await expect(page).toHaveTitle('Bonework');
  await expect(page.getByText('Open a Spine .json or a .bonework project')).toBeVisible();
  expect(await page.evaluate(() => typeof (window as any).require)).toBe('undefined');
  expect(await page.evaluate(() => typeof (window as any).process)).toBe('undefined');
  expect(await page.evaluate(() => window.bonework.platform)).toBe(process.platform);
  await app.close();
});
```

- [ ] **Step 3: Chạy và xác nhận fail**

Run: `npm run test:e2e`
Expected: FAIL (chưa có app / chưa build được).

- [ ] **Step 4: Viết các file theo mô tả ở Step 1**

- [ ] **Step 5: Chạy lại**

Run: `npm run test:e2e && npx vitest run && npm run typecheck`
Expected: e2e PASS; 329 unit test cũ vẫn PASS; typecheck sạch cả 3 cấu hình.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat(app): Electron, Vite and React scaffold with e2e smoke test" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Cầu nối file qua IPC, hộp thoại mở, menu, mở file từ argv/Finder

**Files:**
- Create: `src/main/ipc.ts`, `src/main/menu.ts`, `src/main/argv.ts`, `src/ui/bridge-fs.ts`
- Modify: `src/main/main.ts`, `src/preload/preload.ts`
- Test: `tests/main/ipc.test.ts`, `tests/main/menu.test.ts`, `tests/main/argv.test.ts`, `e2e/bridge.spec.ts`

**Interfaces:**
- Consumes: `FileAccess`, `createNodeFs` (src/cli/node-fs.ts), `FS_METHODS`, `CHANNELS`, `BoneworkApi` (Task 1), `toPosix` (src/io/path.ts).
- Produces:
```ts
// src/main/ipc.ts
export interface IpcLike { handle(channel: string, fn: (event: unknown, ...args: any[]) => unknown): void }
export function registerFsHandlers(ipc: IpcLike, fs: FileAccess): void;   // một handler cho mỗi FS_METHODS
// src/main/argv.ts
export function fileFromArgv(argv: readonly string[]): string | null;     // tham số đầu tiên đuôi .json/.bonework (không phân biệt hoa thường), không bắt đầu bằng '-'; trả về qua toPosix
// src/main/menu.ts
export interface MenuActions { open(): void }
export function buildMenuTemplate(platform: string, actions: MenuActions): MenuItemConstructorOptions[];
// src/ui/bridge-fs.ts
export function rendererFs(): FileAccess;   // = window.bonework.fs
```

Hành vi:
- `openDialog` trong main: `dialog.showOpenDialog` với `filters: [{ name: 'Spine JSON or Bonework project', extensions: ['json', 'bonework'] }]`, trả đường dẫn (qua `toPosix`) hoặc `null`.
- Main gửi `CHANNELS.openFile` khi: menu File › Open… chọn được file; app khởi động với `fileFromArgv(process.argv)`; macOS sự kiện `open-file` (gửi ngay nếu cửa sổ đã sẵn sàng, không thì nhớ lại và gửi khi `did-finish-load`).
- Menu: trên `darwin` có menu ứng dụng (`role: 'appMenu'`) đứng đầu; luôn có `File` gồm `Open…` (`CmdOrCtrl+O`) và `role: 'quit'` (macOS: `close`); `View` gồm `reload`, `toggleDevTools`, `togglefullscreen`.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/main/ipc.test.ts
import { expect, test } from 'vitest';
import { registerFsHandlers } from '../../src/main/ipc';
import { FS_METHODS } from '../../src/shared/api';
import { MemoryFs } from '../helpers/memory-fs';
test('every FileAccess method is served over IPC', async () => {
  const handlers = new Map<string, (e: unknown, ...a: any[]) => unknown>();
  registerFsHandlers({ handle: (c, fn) => void handlers.set(c, fn) }, new MemoryFs({ '/p/a.txt': 'xin chào' }));
  expect([...handlers.keys()].sort()).toEqual(FS_METHODS.map(m => `fs:${m}`).sort());
  expect(await handlers.get('fs:readText')!(null, '/p/a.txt')).toBe('xin chào');
  expect(await handlers.get('fs:listDir')!(null, '/p')).toEqual(['a.txt']);
});
// tests/main/argv.test.ts
import { expect, test } from 'vitest';
import { fileFromArgv } from '../../src/main/argv';
test('fileFromArgv', () => {
  expect(fileFromArgv(['electron.exe', '.', 'E:\\thư mục\\Hero.JSON'])).toBe('E:/thư mục/Hero.JSON');
  expect(fileFromArgv(['app', '--inspect', 'x.bonework'])).toBe('x.bonework');
  expect(fileFromArgv(['app', '-psn_0_123'])).toBeNull();
  expect(fileFromArgv(['app', 'notes.txt'])).toBeNull();
});
// tests/main/menu.test.ts
import { expect, test } from 'vitest';
import { buildMenuTemplate } from '../../src/main/menu';
test('menu has File > Open with CmdOrCtrl+O and a macOS app menu', () => {
  let opened = 0;
  const mac = buildMenuTemplate('darwin', { open: () => opened++ });
  expect(mac[0].role).toBe('appMenu');
  const file = mac.find(m => m.label === 'File')!;
  const open = (file.submenu as any[]).find(i => i.label === 'Open…');
  expect(open.accelerator).toBe('CmdOrCtrl+O');
  open.click(); expect(opened).toBe(1);
  expect(buildMenuTemplate('win32', { open() {} })[0].label).toBe('File');
});
```

```ts
// e2e/bridge.spec.ts
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp } from './fixtures';
test('renderer reads files through window.bonework.fs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-e2e-'));
  writeFileSync(join(dir, 'a.txt'), 'xin chào');
  const { app, page } = await launchApp();
  const posix = dir.replace(/\\/g, '/');
  expect(await page.evaluate(p => window.bonework.fs.readText(p + '/a.txt'), posix)).toBe('xin chào');
  expect(await page.evaluate(p => window.bonework.fs.listDir(p), posix)).toEqual(['a.txt']);
  await app.close();
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/main && npm run test:e2e`
Expected: FAIL.

- [ ] **Step 3: Viết `ipc.ts`, `argv.ts`, `menu.ts`, `bridge-fs.ts`; nối vào `main.ts` và `preload.ts`**

Preload: `fs` là object có đúng các phương thức trong `FS_METHODS`, mỗi phương thức `(...a) => ipcRenderer.invoke(CHANNELS.fs(m), ...a)`; `openDialog` gọi `CHANNELS.openDialog`; `onOpenFile` đăng ký `ipcRenderer.on(CHANNELS.openFile, …)` và trả hàm `removeListener`.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run && npm run test:e2e && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(app): file access over IPC, open dialog, menu and open-file routing" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Camera

**Files:**
- Create: `src/render/camera.ts`
- Test: `tests/render/camera.test.ts`

**Interfaces:**
- Consumes: `Bounds` (src/core/bounds.ts).
- Produces:
```ts
export interface Camera { x: number; y: number; zoom: number }          // tâm nhìn (toạ độ thế giới) và số px/đơn vị
export interface Viewport { width: number; height: number }             // px CSS
export const MIN_ZOOM = 0.01; export const MAX_ZOOM = 100;
export function worldToScreen(c: Camera, v: Viewport, x: number, y: number): [number, number];  // [w/2 + (x−cx)·z, h/2 − (y−cy)·z]
export function screenToWorld(c: Camera, v: Viewport, sx: number, sy: number): [number, number];
export function zoomAt(c: Camera, v: Viewport, sx: number, sy: number, factor: number): Camera; // điểm thế giới dưới con trỏ đứng yên; zoom kẹp [MIN, MAX]
export function panBy(c: Camera, dxScreen: number, dyScreen: number): Camera;
export function fitBounds(b: Bounds, v: Viewport, margin?: number): Camera;   // margin mặc định 0.1
export function clipTransform(c: Camera, v: Viewport): Float32Array;          // [sx, sy, tx, ty]: clip = (x·sx + tx, y·sy + ty)
```

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/render/camera.test.ts
import { expect, test } from 'vitest';
import { clipTransform, fitBounds, MAX_ZOOM, MIN_ZOOM, panBy, screenToWorld, worldToScreen, zoomAt } from '../../src/render/camera';
const v = { width: 200, height: 100 };
test('world <-> screen with y up', () => {
  const c = { x: 0, y: 0, zoom: 2 };
  expect(worldToScreen(c, v, 10, 5)).toEqual([120, 40]);
  expect(screenToWorld(c, v, 120, 40)).toEqual([10, 5]);
});
test('zoomAt keeps the point under the cursor and clamps', () => {
  const c = { x: 3, y: -4, zoom: 1.5 };
  const before = screenToWorld(c, v, 150, 30);
  const z = zoomAt(c, v, 150, 30, 2);
  const after = screenToWorld(z, v, 150, 30);
  expect(after[0]).toBeCloseTo(before[0], 9); expect(after[1]).toBeCloseTo(before[1], 9);
  expect(z.zoom).toBe(3);
  expect(zoomAt(c, v, 0, 0, 1e9).zoom).toBe(MAX_ZOOM);
  expect(zoomAt(c, v, 0, 0, 1e-9).zoom).toBe(MIN_ZOOM);
});
test('panBy moves opposite to the drag in world units', () => {
  expect(panBy({ x: 0, y: 0, zoom: 2 }, 10, 10)).toEqual({ x: -5, y: 5, zoom: 2 });
});
test('fitBounds centres and scales with margin; empty and huge bounds are safe', () => {
  expect(fitBounds({ x: -50, y: 0, width: 100, height: 200 }, { width: 400, height: 400 })).toEqual({ x: 0, y: 100, zoom: 1.8 });
  expect(fitBounds({ x: 7, y: 9, width: 0, height: 0 }, { width: 400, height: 400 })).toEqual({ x: 7, y: 9, zoom: 1 });
  expect(fitBounds({ x: 0, y: 0, width: 1e7, height: 1 }, { width: 400, height: 400 }).zoom).toBe(MIN_ZOOM);
});
test('clipTransform maps the viewport corners to clip space', () => {
  const t = clipTransform({ x: 10, y: 5, zoom: 2 }, v);
  const [sx, sy, tx, ty] = Array.from(t);
  const clip = (x: number, y: number) => [x * sx + tx, y * sy + ty];
  expect(clip(10, 5)).toEqual([0, 0]);
  expect(clip(10 + 50, 5 + 25)).toEqual([1, 1]);   // nửa viewport = 100px / zoom 2 = 50 đơn vị; 50px / 2 = 25
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/render/camera.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `camera.ts`**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/render/camera.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(render): camera math" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Danh sách vẽ

**Files:**
- Create: `src/render/draw-list.ts`
- Test: `tests/render/draw-list.test.ts`

**Interfaces:**
- Consumes: `SkeletonDoc`, `Skin`, `BlendMode`, `findAttachment`, `imageNameOf`, `attachmentWorldVertices`, `REGION_UVS`, `REGION_TRIANGLES`, `Pose` (core).
- Produces:
```ts
export const FLOATS_PER_VERTEX = 8;                        // x, y, u, v, r, g, b, a (tint đã premultiply)
export const PLACEHOLDER_TINT: readonly [number, number, number, number];   // [0.6, 0, 0.6, 0.6]
export interface DrawCommand { texture: string | null; blend: BlendMode; vertices: Float32Array; indices: Uint16Array }
export function buildDrawList(doc: SkeletonDoc, pose: Pose, skin: Skin, hasTexture: (image: string) => boolean): DrawCommand[];
```

Quy tắc:
- Duyệt slot theo `pose.drawOrder`. Bỏ qua slot không có attachment đang hiện, attachment không tìm thấy, attachment `preserved`.
- Đỉnh: `attachmentWorldVertices`; UV: `REGION_UVS` cho ảnh thường, `att.uvs` cho mesh; tam giác: `REGION_TRIANGLES` hoặc `att.triangles`.
- Tint = màu slot trong pose × màu attachment (từng kênh), rồi premultiply.
- Ảnh có texture: `texture = tên ảnh`. Ảnh không có texture: `texture = null`, tint = `PLACEHOLDER_TINT` (bỏ qua màu slot).
- Gộp liên tiếp các phần có cùng `texture` và `blend` vào một lệnh, cộng dồn chỉ số đỉnh; tách lệnh mới khi số đỉnh vượt 65535.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/render/draw-list.test.ts
import { expect, test } from 'vitest';
import { createSetupPose, updateWorldTransforms } from '../../src/core/pose';
import { parseColor } from '../../src/core/color';
import { WHITE, type MeshAttachment } from '../../src/core/model';
import { buildDrawList, FLOATS_PER_VERTEX, PLACEHOLDER_TINT } from '../../src/render/draw-list';
import { buildDoc } from '../helpers/build';

const make = () => {
  const doc = buildDoc({
    bones: [['root', null]],
    slots: [['s1', 'root', { attachmentName: 'a', color: parseColor('ff000080') }], ['s2', 'root', { attachmentName: 'b' }], ['s3', 'root', { attachmentName: 'a' }]],
    regions: [['s1', 'a', { width: 2, height: 2 }], ['s2', 'b', { width: 2, height: 2 }], ['s3', 'a', { width: 2, height: 2 }]],
  });
  const pose = createSetupPose(doc); updateWorldTransforms(doc, pose);
  return { doc, pose };
};

test('first vertex carries position, uv and premultiplied tint', () => {
  const { doc, pose } = make();
  const [cmd] = buildDrawList(doc, pose, doc.skins[0], n => n === 'a');
  const a = 128 / 255;
  expect(Array.from(cmd.vertices.slice(0, FLOATS_PER_VERTEX))).toEqual([-1, -1, 0, 1, a, 0, 0, a].map(Math.fround));
  expect(Array.from(cmd.indices.slice(0, 6))).toEqual([0, 1, 2, 2, 3, 0]);
});
test('missing texture becomes a placeholder; commands split on texture change', () => {
  const { doc, pose } = make();
  const cmds = buildDrawList(doc, pose, doc.skins[0], n => n === 'a');
  expect(cmds.map(c => c.texture)).toEqual(['a', null, 'a']);
  expect(Array.from(cmds[1].vertices.slice(4, 8))).toEqual(PLACEHOLDER_TINT.map(Math.fround));
});
test('consecutive slots with the same texture merge with offset indices', () => {
  const { doc, pose } = make();
  pose.drawOrder = [0, 2, 1];
  const cmds = buildDrawList(doc, pose, doc.skins[0], () => true);
  expect(cmds.map(c => c.texture)).toEqual(['a', 'b']);
  expect(Array.from(cmds[0].indices)).toEqual([0, 1, 2, 2, 3, 0, 4, 5, 6, 6, 7, 4]);
});
test('blend change splits, hidden and preserved attachments are skipped, meshes use their own uvs', () => {
  const { doc, pose } = make();
  doc.slots[2].blend = 'additive';
  pose.slots[1].attachmentKey = null;
  const mesh: MeshAttachment = { type: 'mesh', name: 'm', color: WHITE, uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], vertices: { weighted: false, xy: [0, 0, 1, 0, 0, 1] }, hull: 3 };
  doc.skins[0].entries.push({ slotId: doc.slots[1].id, key: 'm', attachment: mesh });
  const cmds = buildDrawList(doc, pose, doc.skins[0], () => true);
  expect(cmds.map(c => [c.texture, c.blend])).toEqual([['a', 'normal'], ['a', 'additive']]);
  pose.slots[1].attachmentKey = 'm';
  const withMesh = buildDrawList(doc, pose, doc.skins[0], () => true);
  const m = withMesh.find(c => c.texture === 'm')!;
  expect(Array.from(m.indices)).toEqual([0, 1, 2]);
  expect(Array.from(m.vertices.slice(2, 4))).toEqual([0, 0]);
});
```

Lưu ý: test cuối sửa `doc` sau khi đã gọi hàm core trên doc khác (mỗi test tự dựng doc bằng `make()`), nên không vi phạm quy tắc bất biến; riêng `doc.slots[2].blend` và entry mesh được sửa trước lần gọi `buildDrawList` đầu tiên của test đó.

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/render/draw-list.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `draw-list.ts`**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/render && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(render): draw list from pose" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Lớp phủ (xương, lưới, trục)

**Files:**
- Create: `src/render/overlay.ts`
- Test: `tests/render/overlay.test.ts`

**Interfaces:**
- Consumes: `Camera`, `Viewport`, `worldToScreen` (Task 3), `BoneWorld`, `transformPoint` (core).
- Produces:
```ts
export const BONE_HALF_WIDTH_PX = 5;
export function boneOutline(w: BoneWorld, length: number, c: Camera, v: Viewport): [number, number][] | null;
  // [gốc, cạnh 1, đầu, cạnh 2] (px màn hình); cạnh ở 15% chiều dài, lệch vuông góc halfWidth = min(5, 0.15·độ dài trên màn hình); độ dài 0 → null
export function gridLines(c: Camera, v: Viewport, targetSpacingPx?: number): { x: number[]; y: number[]; step: number };
  // bước lưới thế giới là 1, 2 hoặc 5 × 10^k gần nhất sao cho khoảng cách trên màn hình ≥ targetSpacingPx (mặc định 50); trả toạ độ màn hình các đường
export interface OverlayOptions { showBones: boolean; showGrid: boolean; selectedBone: number | null }
export function drawOverlay(ctx: CanvasRenderingContext2D, doc: SkeletonDoc, pose: Pose, c: Camera, v: Viewport, o: OverlayOptions): void;
```

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/render/overlay.test.ts
import { expect, test } from 'vitest';
import { boneOutline, gridLines } from '../../src/render/overlay';
const v = { width: 200, height: 200 }, cam = { x: 0, y: 0, zoom: 1 };
const ID = { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 };
test('bone outline is a diamond from origin to tip', () => {
  expect(boneOutline(ID, 100, cam, v)).toEqual([[100, 100], [115, 95], [200, 100], [115, 105]]);
  expect(boneOutline(ID, 0, cam, v)).toBeNull();
  const short = boneOutline(ID, 10, cam, v)!;            // độ dài 10px → halfWidth = 1.5
  expect(short[1]).toEqual([101.5, 98.5]);
});
test('grid step snaps to 1, 2 or 5 times a power of ten', () => {
  expect(gridLines({ x: 0, y: 0, zoom: 1 }, v).step).toBe(50);
  expect(gridLines({ x: 0, y: 0, zoom: 3 }, v).step).toBe(20);
  expect(gridLines({ x: 0, y: 0, zoom: 0.01 }, v).step).toBe(5000);
  const g = gridLines({ x: 0, y: 0, zoom: 1 }, v);
  expect(g.x).toContain(100); expect(g.y).toContain(100);   // trục gốc ở giữa
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/render/overlay.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `overlay.ts`**

`drawOverlay`: lưới màu `rgba(255,255,255,0.06)`, trục X/Y qua gốc thế giới `rgba(255,255,255,0.25)`; xương: viền `#e0e0e0`, nền màu xương với alpha 0.35, xương được chọn viền `#4fc3f7`; khớp xương là chấm tròn bán kính 3px. Không có test pixel cho hàm này (e2e ở Task 9 chụp toàn cảnh).

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/render && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(render): bone, grid and axis overlay" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Renderer WebGL2

**Files:**
- Create: `src/render/gl-renderer.ts`
- Test: `e2e/render.spec.ts` (+ trang thử `src/ui/render-test.html` được build kèm, chỉ dùng cho e2e)

**Interfaces:**
- Consumes: `DrawCommand`, `FLOATS_PER_VERTEX` (Task 4), `clipTransform` (Task 3), `RgbaImage`, `premultiply` (io).
- Produces:
```ts
export class GlRenderer {
  constructor(canvas: HTMLCanvasElement);              // WebGL2, premultipliedAlpha: true, antialias: true; ném Error('WebGL2 is not available') nếu không có
  setTextures(images: ReadonlyMap<string, RgbaImage>): void;   // xoá mọi texture cũ rồi upload ảnh mới (đã premultiply), LINEAR, CLAMP_TO_EDGE
  hasTexture(name: string): boolean;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;   // kích thước backing = css × dpr
  render(commands: readonly DrawCommand[], clip: Float32Array, background: readonly [number, number, number]): void;
  textureCount(): number;                                // cho test giải phóng
  dispose(): void;
}
```

Blend theo Global Constraints. Lệnh có `texture === null` dùng texture trắng 1×1 nội bộ.

- [ ] **Step 1: Viết test e2e (sẽ fail)**

Trang `render-test.html` + `render-test.ts` (cùng thư mục `src/ui`) dựng một `GlRenderer` 64×64 (dpr 1), đưa lên `window.__renderTest = { draw(kind) }` với các ca:
- `'normal'`: ảnh `red` 2×2 đỏ đặc, một quad phủ toàn viewport, nền đen.
- `'tint'`: như trên nhưng tint premultiplied `[0.5, 0.5, 0.5, 0.5]` (trắng 50%) trên ảnh trắng, nền đen.
- `'additive'`: hai quad đỏ 50% chồng nhau với blend additive, nền đen.
- `'placeholder'`: quad `texture: null` tint `PLACEHOLDER_TINT`, nền đen.
- `'swap'`: gọi `setTextures` hai lần (3 ảnh rồi 1 ảnh) và trả `textureCount()`.
- `'dpr'`: gọi `resize(64, 64, 2)` và trả `[canvas.width, canvas.height]`, rồi đặt lại `resize(64, 64, 1)`.

```ts
// e2e/render.spec.ts
import { expect, test } from '@playwright/test';
import { decodePng } from '../src/io/png';
import { getPixel } from '../src/io/image';
import { launchApp } from './fixtures';
const centre = async (page: any) => {   // ảnh chụp có kích thước 64 × devicePixelRatio, nên lấy tâm theo kích thước thật
  const img = decodePng(new Uint8Array(await page.locator('canvas').screenshot()));
  return getPixel(img, img.width >> 1, img.height >> 1);
};
test('webgl renderer blends and tints as specified', async () => {
  const { app, page } = await launchApp(['--render-test']);
  for (const [kind, want] of [['normal', [255, 0, 0]], ['tint', [128, 128, 128]], ['additive', [255, 0, 0]], ['placeholder', [153, 0, 153]]] as const) {
    await page.evaluate(k => (window as any).__renderTest.draw(k), kind);
    const [r, g, b] = await centre(page);
    expect(Math.abs(r - want[0]) <= 2 && Math.abs(g - want[1]) <= 2 && Math.abs(b - want[2]) <= 2, `${kind}: ${[r, g, b]}`).toBe(true);
  }
  expect(await page.evaluate(() => (window as any).__renderTest.draw('swap'))).toBe(1);
  expect(await page.evaluate(() => (window as any).__renderTest.draw('dpr'))).toEqual([128, 128]);   // resize(64, 64, 2) → backing 128×128
  await app.close();
});
```

Main: khi có cờ `--render-test`, tải `render-test.html` thay vì `index.html`.

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npm run test:e2e -- render.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `gl-renderer.ts`, trang thử, nhánh `--render-test` trong main**

Shader đỉnh: `gl_Position = vec4(aPos * uClip.xy + uClip.zw, 0, 1)`; shader điểm ảnh: `outColor = texture(uTex, vUv) * vTint`. Upload bằng `texImage2D` với `UNPACK_PREMULTIPLY_ALPHA_WEBGL = false` (ảnh đã premultiply sẵn).

- [ ] **Step 4: Chạy lại**

Run: `npm run test:e2e && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(render): WebGL2 renderer with premultiplied blending" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Trạng thái phát anim

**Files:**
- Create: `src/ui/playback.ts`
- Test: `tests/ui/playback.test.ts`

**Interfaces:**
- Produces:
```ts
export interface Playback { time: number; playing: boolean; loop: boolean; speed: number }
export const SPEEDS: readonly number[];                      // [0.25, 0.5, 1, 1.5, 2]
export function initialPlayback(): Playback;                 // { time: 0, playing: false, loop: true, speed: 1 }
export function tick(p: Playback, dt: number, duration: number): Playback;
export function seek(p: Playback, time: number, duration: number): Playback;   // kẹp [0, duration]
export function frameOf(time: number, fps: number): number;  // Math.round(time·fps)
```

`tick`: không phát → trả nguyên `p`; `duration ≤ 0` → time 0; lặp → `t % duration`; không lặp và `t ≥ duration` → `time = duration`, `playing = false`.

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/ui/playback.test.ts
import { expect, test } from 'vitest';
import { frameOf, initialPlayback, seek, tick } from '../../src/ui/playback';
const playing = { ...initialPlayback(), playing: true };
test('tick advances by dt × speed and wraps when looping', () => {
  expect(tick({ ...playing, speed: 2 }, 0.25, 2).time).toBe(0.5);
  expect(tick({ ...playing, time: 1.9 }, 0.2, 2).time).toBeCloseTo(0.1, 9);
});
test('tick stops at the end without loop, ignores paused, handles empty animations', () => {
  expect(tick({ ...playing, loop: false, time: 1.9 }, 0.2, 2)).toMatchObject({ time: 2, playing: false });
  expect(tick({ ...initialPlayback(), time: 0.3 }, 1, 2).time).toBe(0.3);
  expect(tick({ ...playing, time: 0.3 }, 1, 0).time).toBe(0);
});
test('seek clamps; frameOf rounds', () => {
  expect(seek(playing, -1, 2).time).toBe(0); expect(seek(playing, 5, 2).time).toBe(2);
  expect(frameOf(0.0333, 30)).toBe(1); expect(frameOf(1.5, 30)).toBe(45);
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/ui/playback.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `playback.ts`**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run tests/ui && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(ui): playback state" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Tải tài liệu (file Spine hoặc project)

**Files:**
- Create: `src/ui/load-document.ts`
- Test: `tests/ui/load-document.test.ts`

**Interfaces:**
- Consumes: `FileAccess`, `loadSpineSkeleton`, `openProject`, `decodeImages`, `imageNameOf`, `SpineFormatError`, `ProjectFormatError`, `basenamePath`.
- Produces:
```ts
export interface LoadedDocument { path: string; name: string; doc: SkeletonDoc; images: Map<string, RgbaImage>; warnings: string[] }
export async function loadDocument(fs: FileAccess, path: string): Promise<LoadedDocument>;
```

Quy tắc:
- `.json` (không phân biệt hoa thường) → `loadSpineSkeleton(fs, path, { atlasPremultiplied: true })`.
- `.bonework` → `openProject`; đọc `<imagesDir>/<tên>.png` cho mỗi ảnh mà skin dùng và có trong `imageNames`; ảnh không có → cảnh báo `Missing image '<tên>'.`
- Giải mã bằng `decodeImages`; ảnh hỏng → thêm cảnh báo của nó (không ném).
- Đuôi khác → ném `Error('Bonework opens Spine .json files and .bonework projects.')`. Lỗi định dạng của reader/project được ném nguyên (giao diện hiện thông báo).

- [ ] **Step 1: Viết test (sẽ fail)**

```ts
// tests/ui/load-document.test.ts
import { expect, test } from 'vitest';
import { createProject, saveProject } from '../../src/io/project';
import { writeSpineJson } from '../../src/io/spine-json/write';
import { loadDocument } from '../../src/ui/load-document';
import { heroDoc, heroImages } from '../helpers/hero';
import { MemoryFs } from '../helpers/memory-fs';
const withImages = () => { const i = heroImages(); return new MemoryFs({ '/p/hero.json': writeSpineJson(heroDoc()), '/p/images/a.png': i.get('a')!, '/p/images/b.png': i.get('b')! }); };
test('opens a Spine json with decoded images', async () => {
  const d = await loadDocument(withImages(), '/p/hero.json');
  expect(d.name).toBe('hero'); expect([...d.images.keys()].sort()).toEqual(['a', 'b']);
  expect(d.images.get('b')).toMatchObject({ width: 4, height: 4 }); expect(d.warnings).toEqual([]);
});
test('opens a .bonework project', async () => {
  const fs = new MemoryFs(); await saveProject(fs, '/proj/hero.bonework', createProject(heroDoc()), heroImages());
  const d = await loadDocument(fs, '/proj/hero.bonework');
  expect(d.name).toBe('hero'); expect(d.images.size).toBe(2);
});
test('missing and broken images become warnings, not failures', async () => {
  const fs = withImages(); fs.delete('/p/images/b.png');
  await fs.writeBytes('/p/images/a.png', new Uint8Array([1, 2, 3]));
  const d = await loadDocument(fs, '/p/hero.json');
  expect(d.images.size).toBe(0);
  expect(d.warnings).toEqual(expect.arrayContaining(["Missing image 'b'.", expect.stringContaining("Image 'a' could not be read")]));
});
test('wrong extension and unsupported versions are errors', async () => {
  await expect(loadDocument(new MemoryFs({ '/x.txt': '' }), '/x.txt')).rejects.toThrow('Bonework opens Spine .json files and .bonework projects.');
  await expect(loadDocument(new MemoryFs({ '/v4.json': JSON.stringify({ skeleton: { spine: '4.1.20' }, bones: [{ name: 'root' }] }) }), '/v4.json'))
    .rejects.toThrow('Spine 4.1.20 is not supported (3.6–3.8 only).');
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npx vitest run tests/ui/load-document.test.ts`
Expected: FAIL.

- [ ] **Step 3: Viết `load-document.ts`**

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(ui): load Spine files and projects for viewing" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Giao diện xem: viewport, skin, anim, thanh phát

**Files:**
- Create: `src/ui/Viewport.tsx`, `src/ui/Sidebar.tsx`, `src/ui/PlaybackBar.tsx`
- Modify: `src/ui/App.tsx`, `src/ui/app.css`
- Test: `e2e/viewer.spec.ts` (+ tạo dữ liệu thử trong `e2e/fixtures.ts`: `writeHeroFixture(dir)` ghi `hero.json` + `images/a.png`, `images/b.png` bằng heroDoc/heroImages/writeSpineJson; một anim `move` 1 giây xoay `body` từ 0 tới 90°)

**Interfaces:**
- Consumes: Tasks 2–8.
- Produces (cho e2e và Task 10):
```ts
// đưa lên window, chỉ đọc
interface BoneworkDebug {
  state(): { path: string | null; skin: string | null; animation: string | null; time: number; playing: boolean; warnings: string[]; error: string | null };
  frameStats(): { frames: number; avgMs: number; maxMs: number };   // thời gian dựng + vẽ mỗi khung, 120 khung gần nhất
}
declare global { interface Window { __boneworkDebug: BoneworkDebug } }
```

**Bố cục** (spec §4.4, phần chỉ xem):
- Thanh trên: nút `Open…`, tên file, ô chọn `Skin`, công tắc `Bones`, `Grid`, nút `Fit` (phím `F`).
- Giữa: `Viewport` — một canvas WebGL + một canvas 2D phủ lên; theo dõi kích thước bằng `ResizeObserver` và `devicePixelRatio`; lăn chuột zoom quanh con trỏ (`zoomAt`, hệ số 1.1 mỗi nấc); kéo chuột giữa hoặc chuột phải để pan; tự `fitBounds(setupBounds(doc))` khi mở file.
- Bên phải: danh sách `Animations` (chọn một mục để xem; mục đầu là `Setup pose`), khung `Warnings` liệt kê cảnh báo khi tải.
- Dưới: `Play/Pause` (phím Space), `Loop`, chọn tốc độ (`SPEEDS`), thanh kéo thời gian, chữ `frame N / M` theo `doc.fps`.
- Mỗi khung hình: `tick` → `poseAt(doc, anim, time)` → `buildDrawList(..., renderer.hasTexture)` → `renderer.render` → `drawOverlay`. Chỉ vẽ lại khi đang phát hoặc có thay đổi.
- Lỗi khi mở (định dạng, đuôi file): hiện hộp thông báo đỏ trong viewport với nội dung lỗi; app vẫn dùng được.
- Mở file mới: đặt lại phát (`initialPlayback`), skin về `default`, anim về `Setup pose`, `renderer.setTextures` với ảnh mới; tiêu đề cửa sổ `<tên> — Bonework`.

- [ ] **Step 1: Viết test e2e (sẽ fail)**

```ts
// e2e/viewer.spec.ts
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, writeHeroFixture } from './fixtures';
const state = (page: any) => page.evaluate(() => window.__boneworkDebug.state());

test('opens from argv in a Vietnamese folder, plays, switches animation', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'bonework-')), 'thư mục thử'); mkdirSync(dir, { recursive: true });
  const json = writeHeroFixture(dir);
  const { app, page } = await launchApp([json]);
  await expect(page).toHaveTitle('hero — Bonework');
  expect(await state(page)).toMatchObject({ skin: 'default', animation: null, error: null, warnings: [] });
  await page.getByRole('listitem').filter({ hasText: 'move' }).click();
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  const s = await state(page); expect(s.animation).toBe('move'); expect(s.playing).toBe(true); expect(s.time).toBeGreaterThan(0.1);
  await app.close();
});
test('a broken file shows an error and the app keeps working', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  writeFileSync(join(dir, 'v4.json'), JSON.stringify({ skeleton: { spine: '4.1.20' }, bones: [{ name: 'root' }] }));
  const { app, page } = await launchApp([join(dir, 'v4.json')]);
  await expect(page.getByText('Spine 4.1.20 is not supported (3.6–3.8 only).')).toBeVisible();
  const ok = writeHeroFixture(dir);
  await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:open-file', p), ok.replace(/\\/g, '/'));
  await expect(page).toHaveTitle('hero — Bonework');
  expect((await state(page)).error).toBeNull();
  await app.close();
});
test('missing images are listed and drawn as placeholders; resize keeps rendering', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonework-'));
  const json = writeHeroFixture(dir, { withoutImage: 'b' });
  const { app, page } = await launchApp([json]);
  await expect(page.getByText("Missing image 'b'.")).toBeVisible();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 600));
  await page.waitForTimeout(200);
  expect((await page.evaluate(() => window.__boneworkDebug.frameStats())).frames).toBeGreaterThan(0);
  await app.close();
});
```

- [ ] **Step 2: Chạy và xác nhận fail**

Run: `npm run test:e2e -- viewer.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Viết các component và nối vào `App.tsx`**

- [ ] **Step 4: Chạy lại toàn bộ**

Run: `npx vitest run && npm run test:e2e && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Kiểm bằng mắt trên file thật**

Run: `npm run build && npm start -- "E:/new enemy/captain_sushi/enemy_captain_sushi.json"` (corrected after the final review: `npm run app` does not pass the file on)
Chụp màn hình viewport (setup pose và giữa anim `captain_sushi_hit`) lưu vào `.superpowers/` (không commit) để reviewer xem.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat(ui): read-only viewer with skins, animations and playback" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Hiệu năng và mở mọi file thật

**Files:**
- Test: `e2e/real-files.spec.ts`

**Interfaces:**
- Consumes: `window.__boneworkDebug` (Task 9), `findSpineJsonFiles` (tests/helpers/find-skeletons.ts).

- [ ] **Step 1: Viết test (bỏ qua khi thiếu `BONEWORK_USER_FIXTURES`)**

- Với mỗi file JSON thật: mở bằng `app:open-file`, chờ `state().path` khớp, `state().error` là `null`; chọn lần lượt từng anim, phát 0,3 giây; không có lỗi console (`page.on('console')` loại `error`).
- Riêng `character.json` (39 xương, 27 slot): phát anim dài nhất 3 giây ở cửa sổ 1920×1080; `frameStats().avgMs < 16`.

- [ ] **Step 2: Chạy**

Run: `BONEWORK_USER_FIXTURES="E:/;C:/Users/LENOVO/Documents/Codex/spine-tako-work" npm run test:e2e -- real-files.spec.ts`
Expected: PASS cho 34 file (file thiếu ảnh vẫn mở được, có cảnh báo); `character.json` avgMs < 16.

- [ ] **Step 3: Nếu fail**

Viết unit test tái hiện ở module sở hữu (draw-list, camera, load-document…), sửa ở đó, chạy lại. Không nới ngưỡng.

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "test(e2e): open every studio file and check frame time" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: So pose của Bonework với spine-csharp

**Files:**
- Create: `tools/unity/BoneworkDump.cs`, `tests/user-data/unity-pose.test.ts`, `docs/verification/m2-pose-check.md`

**Interfaces:**
- Consumes: `readSpineJson`, `poseAt`, `animationDuration`, `findAttachment` (core/io).

**Định dạng dump** (một file `<folder>.json` cho mỗi skeleton):
```json
{ "skeleton": "<folder>", "fps": 30,
  "samples": [ { "skin": "default", "animation": "idle", "time": 0.0333,
    "bones": [ { "name": "root", "a": 1, "b": 0, "c": 0, "d": 1, "x": 0, "y": 0 } ],
    "slots": [ { "name": "body", "attachment": "body" } ],
    "drawOrder": [ "shadow", "body" ] } ] }
```

- [ ] **Step 1: Viết `BoneworkDump.cs`**

Editor script `-executeMethod BoneworkDump.Run` cho project `C:\Users\LENOVO\Unity\BoneworkCheck` (đã có spine-unity 3.8 và các thư mục `Assets/BoneworkCheck/<folder>/bonework/`): với mỗi skeleton Bonework, mỗi skin và mỗi anim, lấy mẫu `t = f/30` (f = 0..ceil(duration·30)) và `t = duration`: `skeleton.SetToSetupPose()`, `animation.Apply(skeleton, 0, t, false, null, 1, MixBlend.Setup, MixDirection.In)`, `skeleton.UpdateWorldTransform()`; ghi dump vào thư mục lấy từ tham số `-dumpDir`.

- [ ] **Step 2: Viết test (bỏ qua khi thiếu `BONEWORK_UNITY_DUMPS`)**

Với mỗi dump: đọc `out/unity-check/<folder>/<name>.json` bằng `readSpineJson`; với mỗi mẫu: `poseAt(doc, anim, time)` (skin theo tên) và so:
- `a, b, c, d` lệch ≤ 1e-4; `worldX/worldY` lệch ≤ 0,01;
- tên attachment đang hiện của từng slot và `drawOrder` (theo tên slot) giống hệt.

- [ ] **Step 3: Chạy**

```bash
unity run C:/Users/LENOVO/Unity/BoneworkCheck --editor-version 6000.4.1f1 -- -executeMethod BoneworkDump.Run -dumpDir C:/Users/LENOVO/Unity/_dumps -logFile C:/Users/LENOVO/Unity/_dumps/log.txt
BONEWORK_UNITY_DUMPS=C:/Users/LENOVO/Unity/_dumps npx vitest run tests/user-data/unity-pose.test.ts
```
Expected: PASS cho cả 29 skeleton. Lệch nào cũng phải truy tới gốc (viết unit test ở core rồi sửa), không nới ngưỡng.

- [ ] **Step 4: Ghi kết quả** vào `docs/verification/m2-pose-check.md` (số skeleton, số mẫu, độ lệch lớn nhất), rồi commit:

```bash
git add tools/unity docs/verification tests/user-data/unity-pose.test.ts && git commit -m "test: compare Bonework poses with spine-csharp frame by frame" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Chạy trên Mac

**Files:**
- Create: `docs/run-on-mac.md`

- [ ] **Step 1: Viết hướng dẫn** (tiếng Việt): cài Node ≥ 22.12 (`brew install node`), chép thư mục `bonework` (hoặc `git clone`), `npm ci`, `npm run build` rồi `npm start -- <đường dẫn file>`, `npm test`, `npm run test:e2e`; cách mở file bằng `File › Open…` và phím `Cmd+O`; ghi chú cửa sổ đầu tiên trên Mac có thể hỏi quyền đọc thư mục Downloads/Desktop.

- [ ] **Step 2: Commit**

```bash
git add docs/run-on-mac.md && git commit -m "docs: run Bonework on macOS" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 3: Người dùng chạy trên Mac (dừng ở đây cho tới khi có kết quả)**

Nhờ người dùng làm theo `docs/run-on-mac.md`: `npm test` và `npm run test:e2e` qua; mở một con enemy, đổi skin, phát anim, zoom bằng trackpad. Ghi kết quả (kèm ảnh chụp nếu có) vào cuối `docs/run-on-mac.md` và commit.

---

## Lộ trình sau M2

- **M3:** `DocStore` (Immer + undo), cây Hierarchy, Properties, công cụ Setup, project từ thư mục PNG (theo dõi thư mục), khoá xương/slot theo `collectPreservedRefs`, kiểm thứ tự cha–con khi ghi.
- **M4:** Animate, tự đặt key, timeline dopesheet, ô chỉnh curve.
- **M5:** hộp thoại Export/Settings, backup, electron-builder (NSIS + portable, dmg universal), GitHub Actions hai hệ điều hành.
