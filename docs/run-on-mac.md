# Chạy Bonework trên macOS

Bước 2 chưa có file cài `.dmg` (đóng gói thuộc bước 5). App chạy trực tiếp từ mã nguồn bằng Node.

## Cài một lần

1. Cài Node.js 22.12 trở lên. Cách đơn giản nhất là qua Homebrew:

   ```bash
   brew install node
   node -v
   ```

2. Lấy mã nguồn: chép nguyên thư mục `bonework` từ máy Windows sang (bỏ qua `node_modules/` và `out/`, Mac sẽ tự cài lại), hoặc `git clone` nếu đã đưa lên GitHub.

3. Cài thư viện (lệnh này tải luôn Electron bản cho Mac):

   ```bash
   cd bonework
   npm ci
   ```

## Chạy app

```bash
npm run build
npm run app
```

Muốn mở thẳng một file (sau `npm run build`; `npm run app` không chuyển tên file cho app):

```bash
npm start -- "/Users/<tên bạn>/Desktop/enemies/tako/enemy_tako.json"
```

Trong app:
- `File › Open…` hoặc `Cmd+O`: mở file Spine `.json` (3.6–3.8) hoặc project `.bonework`.
- Chọn anim ở cột phải; `Space` để phát hoặc dừng; ô `Skin` để đổi skin.
- Kéo thả file `.json` hoặc `.bonework` vào cửa sổ để mở.
- Lăn chuột hoặc chụm/mở hai ngón trên trackpad để zoom quanh con trỏ; kéo chuột phải, chuột giữa hoặc giữ `Option` rồi kéo chuột trái để di chuyển; `F` hoặc nút `Fit` để căn lại cho vừa.

Lần đầu mở file trong `Desktop`, `Documents` hoặc `Downloads`, macOS có thể hỏi quyền cho Electron đọc thư mục đó. Chọn **OK**.

## Kiểm tra

```bash
npm test
npm run test:e2e
```

Kết quả mong đợi: mọi test qua (các test dùng dữ liệu thật tự bỏ qua vì chưa đặt biến môi trường).

## Kết quả chạy trên Mac

_(Ghi lại sau khi chạy: phiên bản macOS, chip Apple hay Intel, kết quả `npm test` / `npm run test:e2e`, mở thử con enemy nào, có lỗi gì.)_
