# Bonework bản 1: editor hoạt hình xương 2D cho Windows và macOS

- Ngày: 2026-10-25
- Trạng thái: chờ duyệt
- Tên `Bonework` là tên tạm, đổi được.

## 1. Mục tiêu

Bonework thay Spine Editor trong quy trình làm anim cho game Unity của studio, chạy được trên cả Windows lẫn macOS từ cùng một bộ code.

Bản 1 xuất ra đúng bộ file Spine 3.8 (`.json`, file atlas, `.png`) mà spine-unity 3.8 đang đọc, nên game không phải sửa code. Runtime Unity riêng (bỏ hẳn Spine) là dự án 2, làm sau, không thuộc spec này.

**Nguyên tắc:** không dịch ngược phần mềm Spine. Bonework được viết từ đầu, dựa trên toán biến đổi affine 2D tiêu chuẩn và định dạng JSON/atlas mà Esoteric công bố công khai.

**Lưu ý license:** runtime spine-unity thuộc Spine Runtimes License, nên game dùng runtime đó vẫn cần license Spine. Dự án 2 sẽ gỡ sự phụ thuộc này.

### Tiêu chí thành công

1. Mở được cả 34 file JSON Spine hiện có trên máy (bản 3.6.50 và 3.8.75) và phát đúng mọi anim.
2. Xuất lại các file đó: spine-unity 3.8 chạy giống bản gốc (kiểm tra trong Unity).
3. Dựng mới một con enemy từ thư mục PNG mà không cần Spine: xương, slot, đổi hình theo frame, màu/độ mờ, draw order, 3–5 anim. Xuất ra dùng được trong Unity.
4. Cùng một bộ code build ra bản Windows (`.exe`) và macOS (`.dmg`).

## 2. Dữ liệu thực tế đang dùng

Quét 34 file JSON xuất từ Spine trên ổ E: và `Documents\Codex\spine-tako-work`:

| Hạng mục | Thực tế |
|---|---|
| Phiên bản | 3.8.75 (17 file), 3.6.50 (14 file), không ghi (3 file) |
| Kiểu kế thừa xương | 100% `normal` |
| Blend của slot | 100% `normal` |
| Attachment | 604 ảnh thường (region), 10 mesh (đều có trọng số xương) |
| Timeline xương | rotate 621, translate 700, scale 854, shear 98 |
| Timeline slot | attachment 1.339, color 287 |
| Draw order | 115 anim có key draw order |
| Curve | stepped 2.936, bezier 2, còn lại linear |
| Skin | 33 file chỉ có `default`, 1 file có 13 skin |
| Không dùng | IK, transform/path constraint, event, deform, clipping |
| Atlas | 6/7 trang premultiplied alpha, không vùng nào bị xoay |
| Con nặng nhất | `character.json`: 39 xương, 27 slot, 31 anim |

## 3. Phạm vi

### Có trong bản 1

- Tạo project từ thư mục PNG, theo dõi thư mục để cập nhật ảnh tự động.
- Xương: tạo, chọn, di chuyển, xoay, scale, shear (bằng tay nắm hoặc gõ số), đổi cha, đổi tên, xoá, chỉnh độ dài và màu.
- Slot và attachment ảnh: kéo ảnh vào xương để tạo slot, nhiều ảnh trong một slot, đặt ảnh đang hiện, chỉnh vị trí/xoay/scale của ảnh trong slot.
- Màu và độ mờ slot; draw order của setup pose.
- Skin: xem, đổi skin đang hiển thị, tạo (nhân bản), đổi tên, xoá. Thêm/xoá attachment trong skin đang chọn.
- Mesh có sẵn: hiển thị và biến dạng đúng theo trọng số xương, giữ nguyên khi xuất. Không sửa.
- Animate: danh sách anim (tạo, đổi tên, nhân bản, xoá); tự đặt key; timeline dạng dopesheet; curve linear/stepped/bezier; phát, lặp, tua, chỉnh tốc độ; fps mặc định 30.
- Undo/redo mọi thao tác; tự lưu backup.
- Nhập JSON Spine 3.6/3.7/3.8 (kèm thư mục ảnh, hoặc tự cắt từ atlas).
- Xuất JSON Spine 3.8 + atlas + PNG, có kiểm tra lỗi trước khi xuất.
- Lệnh dòng lệnh `bonework` để nhập/xuất/kiểm tra hàng loạt.
- Bản cài Windows và macOS.

### Không có trong bản 1

- Tạo/sửa mesh, vẽ trọng số.
- IK, transform constraint, path constraint, event, clipping, linked mesh, deform: không chỉnh sửa được. Khi có trong file nhập vào thì được giữ nguyên lúc xuất (xem 5.4).
- Kiểu kế thừa xương khác `normal`: giữ nguyên khi xuất, nhưng hiển thị như `normal` và có cảnh báo.
- Chọn nhiều xương cùng lúc để biến đổi (bản 1 chọn một; timeline thì chọn được nhiều key).
- Graph editor đầy đủ, onion skin, nhập PSD, xuất video/GIF/chuỗi PNG, xuất `.skel` nhị phân, xuất Spine 4.x.
- Ký số và notarize bản macOS.

## 4. Kiến trúc

Một package npm, chia theo thư mục. Phần `core`, `io`, `cli` biên dịch với tsconfig riêng không có thư viện DOM, nên chạy được trong Node và test không cần mở app.

```
bonework/
  src/core/      mô hình dữ liệu, tính pose, lấy mẫu anim, biến dạng mesh
  src/io/        JSON Spine, atlas, đóng gói texture, PNG, file project
  src/render/    WebGL vẽ ảnh/mesh + lớp Canvas vẽ xương và tay nắm
  src/ui/        giao diện React (viewport, cây, thuộc tính, timeline)
  src/main/      Electron main process + preload
  src/cli/       lệnh dòng lệnh bonework
  tests/         unit test + test vòng lặp nhập/xuất
  e2e/           kịch bản thao tác giao diện (Playwright cho Electron)
```

Chiều phụ thuộc: `ui → render → core`, `ui → io → core`, `cli → io → core`. `main` không import `ui`. `core` không phụ thuộc gì khác.

Công cụ: TypeScript, React 18, electron-vite (build main/preload/renderer), electron-builder (đóng gói), Vitest, Playwright, Immer, fast-png (codec PNG thuần JS dùng chung cho app và CLI để hai bên xuất ra file giống hệt nhau).

### 4.1 core

**Mô hình dữ liệu.** Mọi đối tượng có `id` ổn định (không đổi khi đổi tên). Tham chiếu giữa các đối tượng dùng `id`; tên chỉ dùng khi nhập/xuất.

```ts
interface SkeletonDoc {
  bones: Bone[];             // thứ tự cha trước con
  slots: Slot[];             // thứ tự mảng = draw order của setup pose
  skins: Skin[];             // skins[0] là "default"
  animations: Animation[];
  fps: number;               // mặc định 30
  extras: PreservedData;     // dữ liệu giữ nguyên, xem 5.4
}
interface Bone { id; name; parentId: Id | null; length; x; y; rotation; scaleX; scaleY;
                 shearX; shearY; transformMode: 'normal' | string; color: RGBA }
interface Slot { id; name; boneId; color: RGBA; darkColor: RGBA | null;
                 attachmentName: string | null; blend: 'normal' | 'additive' | 'multiply' | 'screen' }
interface Skin { id; name; attachments: Record<SlotId, Record<string, Attachment>> }
type Attachment = RegionAttachment | MeshAttachment | PreservedAttachment;
interface RegionAttachment { type: 'region'; name; path?; x; y; rotation; scaleX; scaleY;
                             width; height; color: RGBA }
interface MeshAttachment { type: 'mesh'; name; path?; uvs; triangles; vertices; hull;
                           edges?; width?; height?; color: RGBA }   // vertices giữ mã hoá gốc của Spine
interface PreservedAttachment { type: 'preserved'; spineType: string; raw: unknown }
interface Animation {
  id; name;
  bones: Record<BoneId, { rotate?: Key<{ angle }>[]; translate?: Key<{ x; y }>[];
                          scale?: Key<{ x; y }>[]; shear?: Key<{ x; y }>[] }>;
  slots: Record<SlotId, { attachment?: { time; name: string | null }[];
                          color?: Key<{ color: RGBA }>[] }>;
  drawOrder?: { time; order: SlotId[] | null }[];   // null = về setup
  preserved: Record<string, unknown>;              // timeline chưa hỗ trợ
}
type Key<V> = V & { time: number; curve: Curve };  // time tính bằng giây
type Curve = { type: 'linear' } | { type: 'stepped' }
           | { type: 'bezier'; cx1; cy1; cx2; cy2 };
```

**Tính pose (kiểu kế thừa `normal`).** Hệ toạ độ y hướng lên. Góc tính bằng độ. Với mỗi xương, theo thứ tự cha trước con:

```
rx = rotation + shearX
ry = rotation + 90 + shearY
la = cos(rx)·scaleX   lb = cos(ry)·scaleY
lc = sin(rx)·scaleX   ld = sin(ry)·scaleY

Xương gốc:  a = la  b = lb  c = lc  d = ld   worldX = x   worldY = y
Xương con (cha có pa, pb, pc, pd, pwx, pwy):
  a = pa·la + pb·lc   b = pa·lb + pb·ld
  c = pc·la + pd·lc   d = pc·lb + pd·ld
  worldX = pa·x + pb·y + pwx   worldY = pc·x + pd·y + pwy
```

Điểm `(lx, ly)` trong hệ của xương ra thế giới: `(a·lx + b·ly + worldX, c·lx + d·ly + worldY)`.

**Đỉnh của attachment.**
- Ảnh thường: hình chữ nhật `width × height` có tâm ở gốc, scale theo `scaleX/scaleY`, xoay `rotation`, dời `(x, y)` trong hệ của xương chứa slot, rồi ra thế giới. UV phủ toàn bộ ảnh gốc.
- Mesh không trọng số (`vertices.length == uvs.length`): các cặp `(x, y)` trong hệ của xương chứa slot.
- Mesh có trọng số: mỗi đỉnh gồm `n`, rồi `n` bộ `(boneIndex, x, y, weight)`. Toạ độ thế giới là tổng theo trọng số của `(x, y)` biến đổi qua từng xương.
- UV của mesh tính trên toàn bộ ảnh gốc (chưa cắt viền).

**Lấy mẫu anim** (một anim, áp lên setup pose, khớp cách spine-unity 3.8 phát một track):

| Timeline | Trước key đầu | Giữa hai key | Sau key cuối |
|---|---|---|---|
| rotate | góc setup | setup + nội suy theo đường ngắn nhất (chênh lệch đưa về [-180, 180]) | setup + góc key cuối |
| translate | vị trí setup | setup + nội suy | setup + key cuối |
| scale | scale setup | setup × giá trị nội suy | setup × key cuối |
| shear | shear setup | setup + nội suy | setup + key cuối |
| color | màu setup | nội suy từng kênh RGBA | màu key cuối |
| attachment | ảnh setup | giữ theo key bên trái (bậc thang) | key cuối |
| drawOrder | thứ tự setup | giữ theo key bên trái | key cuối |

- **Curve:** curve của key bên trái quyết định đoạn tới key kế tiếp.
  - `stepped`: giữ giá trị trái.
  - `bezier`: đường cong từ (0,0) tới (1,1) với điểm điều khiển (cx1, cy1), (cx2, cy2). Lấy mẫu 10 đoạn rồi nội suy tuyến tính trong đoạn, giống cách runtime 3.8 xấp xỉ, để preview khớp với game.
- **Độ dài anim** = thời điểm key muộn nhất trong mọi timeline của anim. Khi phát lặp: `time mod độ dài`.

**Draw order.** Trong project, mỗi key lưu đầy đủ thứ tự slot. Khi xuất, quy ra định dạng `offsets` của Spine:
1. Các slot giữ nguyên thứ tự tương đối = dãy con tăng dài nhất theo chỉ số setup.
2. Các slot còn lại ghi `offset = vị trí mới − vị trí setup`.

Sau khi mã hoá, giải mã lại và so khớp. Không khớp là lỗi chặn xuất.

### 4.2 io

- **Đọc JSON Spine** (bản 3.6, 3.7, 3.8; đọc `skeleton.spine` để biết bản):
  - Chuẩn hoá curve cũ dạng mảng `[cx1, cy1, cx2, cy2]` và dạng 3.8 (`curve`, `c2`, `c3`, `c4`).
  - Chuẩn hoá skin dạng object (3.6/3.7) và dạng mảng (3.8).
  - Điền giá trị mặc định cho các trường bị bỏ trống.
  - Bản < 3.6 hoặc ≥ 4.0: báo lỗi rõ ràng.
  - Trả về `SkeletonDoc` kèm danh sách cảnh báo.
- **Ghi JSON Spine 3.8:**
  - `skeleton.spine = "3.8.99"` (Không ghi "3.8.75": runtime spine-unity 3.8 chính thức từ chối đúng chuỗi phiên bản này.), `images = "./images/"`, `width/height/x/y` theo khung bao của setup pose.
  - `hash` = SHA-1 (base64) của nội dung file khi chưa có trường `hash`, để cùng dữ liệu luôn ra cùng hash.
  - Bỏ các trường đang mang giá trị mặc định (như Spine).
  - Số làm tròn 6 chữ số thập phân (Spine ghi tới 5 chữ số cho UV và trọng số, nên 4 sẽ làm mất độ chính xác khi nhập rồi xuất).
  - Curve ghi theo dạng 3.8; skin ghi dạng mảng.
  - Ghi lại dữ liệu giữ nguyên (5.4).
- **Đọc atlas** (định dạng văn bản 3.x):
  - Nhiều trang; mỗi vùng có `rotate`, `xy`, `size`, `orig`, `offset`, `index`.
  - Chấp nhận cả `Linear,Linear` lẫn `Linear, Linear`.
  - Hỗ trợ `rotate: true` (xoay 90°).
- **Ghi atlas:** dòng trống đầu file, rồi `size`, `format: RGBA8888`, `filter: Linear,Linear`, `repeat: none`. Mỗi vùng có `rotate: false`, `xy`, `size`, `orig`, `offset` (tính từ góc dưới-trái của ảnh gốc), `index: -1`.
- **Đóng gói texture:**
  - Thuật toán MaxRects (best short side fit), không xoay.
  - Cắt viền trong suốt (tuỳ chọn).
  - Padding mặc định 2 px. Trang tối đa mặc định 2048×2048, tuỳ chọn ép lũy thừa của 2.
  - Nhiều trang khi không vừa.
  - Thứ tự xếp cố định (cao giảm dần, rồi theo tên) để hai lần xuất cho cùng kết quả.
- **Premultiplied alpha:**
  - Khi xuất: nhân RGB với alpha trên trang PNG (bật mặc định).
  - Khi cắt atlas lúc nhập: gỡ premultiply nếu người dùng chọn atlas là premultiplied (mặc định bật). App tự tắt tuỳ chọn này nếu phát hiện pixel có RGB > alpha, vì như vậy chắc chắn không phải premultiplied.
- **Scale khi xuất:** nhân toạ độ (vị trí xương, độ dài, vị trí/kích thước attachment, đỉnh mesh, key translate) và thu/phóng ảnh cùng hệ số. Không đụng góc xoay và key scale.
- **Cắt atlas ra ảnh rời khi nhập** (khi không tìm thấy thư mục ảnh):
  - Dựng lại ảnh kích thước `orig`, đặt vùng đã pack vào đúng `offset`, xoay lại nếu `rotate: true`.
  - Ghi ra `images/<tên vùng>.png`.
- **Thứ tự tìm ảnh khi nhập:**
  1. Thư mục trong `skeleton.images`.
  2. `images/` cạnh file JSON.
  3. Cắt từ atlas cạnh file.
  4. Không có thì dùng ô thay thế màu hồng và cảnh báo.
- **File project `.bonework`:**
  - Dạng JSON: `{ format: "bonework", version: 1, imagesDir, doc, exportSettings, editor }`.
  - Đường dẫn tương đối, dùng dấu `/`.
  - Ghi an toàn: ghi file tạm rồi đổi tên.
- **Thư viện ảnh:**
  - Quét đệ quy `imagesDir` lấy `.png`. Tên ảnh = đường dẫn tương đối bỏ đuôi.
  - Kích thước đọc từ header PNG.
  - Cảnh báo khi tên trong project khác chữ hoa/thường so với tên file thật.

### 4.3 render

- **Vẽ:** WebGL2, mỗi ảnh trong thư viện là một texture lúc chỉnh sửa (atlas chỉ tạo khi xuất).
  - Mỗi khung hình: duyệt slot theo draw order, gom tam giác (ảnh thường = 2 tam giác, mesh = theo `triangles`).
  - Chỉ vẽ lại khi đổi texture hoặc kiểu blend.
- **Màu:** texture nạp dạng premultiplied. Shader nhân với màu slot × màu attachment (đã premultiply). Hỗ trợ blend normal, additive, multiply, screen.
- **Lớp Canvas 2D phía trên:** lưới và trục gốc; xương (hình thoi thon có màu, xương đang chọn nổi bật); khung bao attachment đang chọn; tay nắm của công cụ hiện tại.
- **Camera:** y hướng lên, pan, zoom quanh con trỏ. Chỉ vẽ lại khi có thay đổi hoặc đang phát.

### 4.4 Giao diện

- **Ngôn ngữ:** tiếng Anh với thuật ngữ quen thuộc (Bone, Slot, Skin, Draw Order…). Chuỗi chữ để trong một bảng riêng để sau này thêm tiếng Việt.
- **Bố cục:**
  - Thanh trên: menu, công tắc Setup/Animate, công cụ.
  - Giữa: viewport.
  - Bên phải: cây Hierarchy ở trên, Properties ở dưới.
  - Dưới: timeline (chế độ Animate).
  - Các vùng kéo đổi kích thước được.
- **Kho dữ liệu:**
  - `DocStore` giữ `SkeletonDoc`. Mọi thay đổi là một lệnh có tên, chạy qua Immer `produceWithPatches`.
  - Lịch sử lưu patch thuận/nghịch, tối đa 500 bước.
  - Thao tác kéo chuột gộp thành một bước (giao dịch begin/commit).
  - `UiStore` giữ phần không cần undo: chế độ, công cụ, đối tượng đang chọn, thời điểm hiện tại, đang phát, lặp, tốc độ, camera, skin và anim đang mở.
- **Cây Hierarchy:**
  - Skeleton → các xương lồng nhau; slot nằm dưới xương; attachment nằm dưới slot (chấm tròn đánh dấu ảnh đang hiện).
  - Các nút Draw Order, Images (ảnh trong thư mục, kéo thả được), Skins, Animations.
- **Properties:** ô số và màu cho đối tượng đang chọn (xương, slot, attachment, anim, key).
- **Công cụ và phím tắt:**
  - V chọn, R xoay, T di chuyển, S scale, H shear, B tạo xương.
  - Kéo chuột giữa hoặc chuột phải để pan; lăn chuột để zoom.
  - Space phát/dừng.
  - Ctrl/Cmd+Z undo; Ctrl/Cmd+Shift+Z hoặc Ctrl+Y redo.
  - Ctrl/Cmd+C/V copy/paste key; Delete xoá.
  - Ctrl/Cmd+S lưu.
- **Tạo xương:** chọn xương cha, dùng công cụ B kéo từ điểm đầu tới điểm cuối. Xương mới có độ dài và góc theo hướng kéo.
- **Gắn ảnh:**
  - Kéo ảnh từ Images thả vào viewport: tạo slot mới (tên theo ảnh) trên xương đang chọn (không chọn thì là xương gốc), attachment đặt tại điểm thả.
  - Thả lên một slot trong cây Hierarchy: thêm ảnh vào slot đó, đặt cùng vị trí với ảnh đang hiện của slot.
- **Ảnh của attachment** = `path` nếu có, không thì `name`.
- **Tự đặt key (chế độ Animate):** thay đổi thuộc tính sẽ ghi key tại frame hiện tại, giá trị lưu tương đối so với setup:
  - rotate = góc hiện tại − góc setup
  - translate = hiện tại − setup
  - scale = hiện tại ÷ setup (setup bằng 0 thì báo lỗi, không ghi)
  - shear = hiện tại − setup
  - attachment và color ghi giá trị trực tiếp
  - draw order ghi cả thứ tự
- **Timeline (dopesheet):**
  - Thước đo theo frame. Một dòng tổng; mỗi xương một dòng (mở ra được rotate/translate/scale/shear); mỗi slot một dòng (attachment/color); một dòng draw order.
  - Key hình thoi, màu theo loại. Chọn bằng click/shift/kéo khung. Kéo để dời (bắt theo frame).
  - Copy/paste tại thời điểm hiện tại, xoá. Menu chuột phải để chọn curve.
  - Ô chỉnh bezier: 2 tay nắm và vài mẫu dựng sẵn (ease in, ease out, ease in-out).
- **Thời gian:** key lưu theo giây (giữ nguyên giá trị khi nhập). Giao diện hiện số frame theo fps của project; key mới bắt theo frame.
- **Hộp thoại:**
  - New Project (chọn thư mục PNG và nơi lưu).
  - Import Spine JSON (tuỳ chọn premultiplied cho atlas, chọn thư mục project đích).
  - Export (các tuỳ chọn ở 4.2, đuôi atlas `.atlas.txt` hoặc `.atlas`).
  - Settings (fps, màu nền).

### 4.5 Vỏ Electron

- `contextIsolation` bật, `sandbox` bật. Renderer không chạm Node.
- Preload mở API `window.bonework` có kiểu: hộp thoại mở/lưu/chọn thư mục, đọc/ghi file, liệt kê thư mục, theo dõi thư mục (chokidar), tạo thư mục, kiểm tra tồn tại.
- Menu gốc (có menu ứng dụng riêng của macOS). Phím tắt dùng `CmdOrCtrl`.
- Hỏi lưu khi đóng mà còn thay đổi chưa lưu.
- Tự lưu backup mỗi 2 phút vào `.bonework-backups/` (giữ 10 bản). Khi mở project mà backup mới hơn file thì hỏi khôi phục.

### 4.6 Lệnh dòng lệnh

```
bonework export <project.bonework | skeleton.json> <thư mục ra> [--scale n] [--padding n]
                [--max-size n] [--pot] [--no-pma] [--no-trim] [--atlas-ext .atlas.txt|.atlas]
bonework import <skeleton.json> <thư mục project> [--atlas-straight]
bonework check  <project.bonework | skeleton.json>
```

Dùng chung code `io` với app. Mã thoát khác 0 khi có lỗi.

## 5. Xử lý lỗi

1. **Nhập:** JSON hỏng hoặc sai bản thì báo lỗi rõ ràng và dừng. Thiếu ảnh thì dùng ô thay thế và cảnh báo. Tính năng chưa hỗ trợ thì giữ nguyên và cảnh báo. Kiểu kế thừa khác `normal` thì hiển thị như `normal` và cảnh báo.
2. **Trước khi xuất:**
   - Lỗi (chặn xuất): tên xương/slot trùng; tên attachment trùng trong cùng slot và skin; thiếu ảnh; key trỏ tới đối tượng đã xoá; mã hoá draw order không khớp.
   - Cảnh báo (vẫn xuất): ảnh không dùng; slot trống.
3. **Lưu:** ghi an toàn; có backup tự động; hỏi khôi phục sau sự cố.
4. **Dữ liệu giữ nguyên** (IK, constraint, event, deform, clipping, attachment loại khác):
   - Lưu nguyên văn trong `extras`/`preserved` và ghi lại khi xuất.
   - Xương/slot mà dữ liệu đó tham chiếu sẽ bị khoá đổi tên và xoá (cây hiện biểu tượng khoá và lý do).
5. **Thư mục ảnh thay đổi:** ảnh bị xoá thì hiện ô thay thế và cảnh báo. Attachment không bị xoá theo.

## 6. Kiểm thử

- **Unit test (Vitest):**
  - Công thức pose: xương lồng nhau có xoay, scale âm, shear.
  - Biến đổi điểm, đỉnh ảnh thường, mesh có/không trọng số.
  - Curve linear/stepped/bezier.
  - Từng loại timeline ở các mốc trước key đầu, giữa key, sau key cuối; rotate đi đường ngắn nhất.
  - Mã hoá/giải mã draw order (kể cả trường hợp ngẫu nhiên).
  - Đọc/ghi atlas; đóng gói (không chồng lấn, trong giới hạn trang, kết quả lặp lại được); premultiply/gỡ premultiply; cắt atlas có xoay.
- **Dữ liệu test:**
  - Bộ file tổng hợp nhỏ nằm trong repo.
  - 34 file thật của bạn chỉ đọc qua biến môi trường `BONEWORK_USER_FIXTURES`, không chép vào repo.
  - File mẫu đi kèm bộ cài Spine dùng cục bộ qua `BONEWORK_SPINE_EXAMPLES`, để kiểm tra cắt vùng atlas có xoay: so với ảnh gốc trong `images/`, lệch tối đa 1 đơn vị màu do làm tròn premultiply.
- **Vòng lặp trên 34 file thật:**
  - Nhập → xuất → nhập lại. So từng xương, slot, skin, attachment, key (sai số số học ≤ 1e-4).
  - Lấy mẫu mọi anim ở từng frame (1/30 s): vị trí thế giới của mọi xương và đỉnh attachment giữa bản gốc và bản xuất lệch ≤ 0,01 px.
- **Unity:** đưa các file xuất vào project Unity có spine-unity 3.8, chạy từng anim, so với bản cũ. Làm qua Unity MCP nếu bạn cho phép, không thì theo danh sách kiểm tra mình gửi.
- **Giao diện (Playwright cho Electron):** project mới từ thư mục PNG → tạo 3 xương → gắn ảnh → anim có key xoay, đổi ảnh, đổi màu → xuất → `bonework check` file ra không lỗi; undo/redo toàn bộ chuỗi.
- **Hiệu năng:** `character.json` phát ở 1920×1080, mỗi khung hình dưới 16 ms.
- **Hai hệ điều hành:** unit test chạy trên cả Windows và macOS (GitHub Actions dùng ma trận hai máy).

## 7. Đóng gói và giao bản

- **Windows:** electron-builder ra bộ cài NSIS và bản portable x64. Build ngay trên máy này.
- **macOS:** `.dmg` universal (Apple Silicon + Intel).
  - Build trên Mac bằng `npm ci && npm run dist:mac`, hoặc tự động qua GitHub Actions.
  - Chưa ký số: lần đầu mở bằng chuột phải → Open. Hướng dẫn đi kèm.
- **Phiên bản đầu:** `0.1.0`. App id: `app.bonework.editor`.
- **Giao kèm:** mã nguồn, hướng dẫn build hai nền tảng bằng tiếng Việt, hướng dẫn sử dụng ngắn.

## 8. Thứ tự làm

Bước nào xong thì mới sang bước sau:

| Bước | Nội dung | Xong khi |
|---|---|---|
| 1 | `core` + `io` + CLI | Test vòng lặp trên 34 file đạt; `bonework export` ra bộ file mà Unity đọc được (kiểm tra sớm ở đây) |
| 2 | Vỏ Electron + render + viewport chỉ xem | Mở mọi file cũ, đổi skin, phát mọi anim đúng; chạy được trên Mac |
| 3 | Công cụ Setup + cây + Properties + undo | Dựng được một con enemy từ thư mục PNG |
| 4 | Animate + timeline + curve | Làm đủ các loại key của các con hiện tại |
| 5 | Hộp thoại xuất, backup, đóng gói Win/Mac, test giao diện | Đạt đủ 4 tiêu chí thành công |

## 9. Rủi ro và cách giảm

- **Preview lệch với spine-unity** (curve, xoay, draw order): kiểm tra trong Unity ngay sau bước 1 với các file thật, trước khi làm giao diện.
- **Hướng xoay của vùng atlas có `rotate: true`:** kiểm bằng file mẫu có ảnh gốc để so.
- **Nhận diện premultiplied alpha:** để thành tuỳ chọn rõ ràng, có tự phát hiện trường hợp chắc chắn không phải premultiplied.
- **Bản Mac chỉ build được trên Mac:** script một lệnh + GitHub Actions.
- **Phụ thuộc license spine-unity:** đã nêu ở mục 1; dự án 2 xử lý.

## 10. Quyết định đã chốt

| Câu hỏi | Chọn |
|---|---|
| Mục đích | Game |
| Engine | Unity (spine-unity) |
| Runtime | Xuất Spine 3.8 trước, runtime Unity riêng làm dự án 2 |
| Mesh | Giữ và hiển thị mesh có sẵn, chưa sửa |
| Nguồn ảnh | Thư mục PNG |
| Công nghệ | Electron + TypeScript |
| Thiết kế 4 phần | Đã duyệt trong buổi trao đổi |
