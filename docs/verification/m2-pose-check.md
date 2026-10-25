# Kiểm tra bước 2: pose của Bonework so với spine-csharp

Ngày: 2026-10-25

## Mục đích

Kiểm tra cái bạn thấy trong viewer của Bonework (hàm `poseAt` của chính Bonework) có giống hệt cái game sẽ chạy hay không. Đối chiếu từng khung hình với runtime spine-csharp của spine-unity 3.8.

## Cách làm

1. Bộ file Bonework xuất ra cho 29 skeleton của studio (`out/unity-check/`, `"spine": "3.8.99"`) được nạp trong project Unity 6 `C:\Users\LENOVO\Unity\BoneworkCheck` có spine-unity 3.8 bản chính thức.
2. Script `tools/unity/BoneworkDump.cs` dùng chính spine-csharp tính pose cho mọi skin × mọi anim, lấy mẫu mỗi 1/30 giây và thêm điểm cuối anim. Script nạp với scale 1, không phải 0,01 mặc định của spine-unity, để cùng đơn vị với Bonework. Mỗi mẫu ghi lại:
   - ma trận và vị trí thế giới của mọi xương;
   - attachment đang hiện của mọi slot;
   - thứ tự vẽ.
3. Test `tests/user-data/unity-pose.test.ts` đọc cùng file JSON đó bằng Bonework, gọi `poseAt` ở đúng các thời điểm đó rồi so.

Chạy lại:

```bash
unity run C:/Users/LENOVO/Unity/BoneworkCheck --editor-version 6000.4.1f1 -- -executeMethod BoneworkDump.Run -dumpDir C:/Users/LENOVO/Unity/_dumps -logFile C:/Users/LENOVO/Unity/_dumps/log.txt
BONEWORK_UNITY_DUMPS=C:/Users/LENOVO/Unity/_dumps npx vitest run tests/user-data/unity-pose.test.ts
```

## Kết quả

| Chỉ số | Ngưỡng | Kết quả |
|---|---|---|
| Số skeleton | — | 29 |
| Số mẫu (skin × anim × khung) | — | 9.381 |
| Vị trí thế giới (xương), lệch lớn nhất | ≤ 0,01 | 0,00013 (`character`) |
| Ma trận a, b, c, d, lệch lớn nhất | ≤ 1e-4 | 9,4·10⁻⁷ (`teleport_enemy_sakura`) |
| Attachment đang hiện của từng slot | giống hệt | giống hệt ở mọi mẫu |
| Thứ tự vẽ | giống hệt | giống hệt ở mọi mẫu |

Phần lệch còn lại là sai số làm tròn số thực 32 bit (spine-csharp) so với 64 bit (Bonework).

## Kết luận

Viewer của Bonework hiển thị đúng pose mà spine-unity 3.8 sẽ chạy trong game, cho toàn bộ dữ liệu hiện có của studio.
