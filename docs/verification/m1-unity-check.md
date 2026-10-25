# Milestone 1: kiểm tra Bonework trong Unity

Ngày: 2026-10-25. Kết luận ngắn: **29/29 skeleton Bonework export ra nạp được bằng spine-unity 3.8 chính thức (không vá), và 8/8 cặp so với bản gốc của Spine giống hệt nhau (chênh lệch tối đa 0).**

## Đã kiểm tra gì và bằng cách nào

- **Môi trường:** Unity 6000.4.1f1, project 2D mới `C:\Users\LENOVO\Unity\BoneworkCheck` (Built-In RP). Cài package chính thức `spine-unity-3.8-2021-11-10.unitypackage`: biên dịch 0 lỗi, 0 patch (chỉ có cảnh báo API cũ CS0618).
- **Export:** `scripts/export-all.sh` quét `E:/` và `spine-tako-work`, export được **29/34** skeleton của studio. 5 skeleton không export được vì thiếu ảnh nguồn:
  - `editor-saved_enemy_tako`, `spine-tako-work_enemy_tako`, `spine-tako-work_tako-preview`, `spine-tako-work_tako-with-bounce`: thiếu ảnh `Layer 1` (slot `tako1`).
  - `seaweed_enemy_tako_nigiri`: thiếu ảnh `light` (slot `light`).
- **Cách so sánh:** với mỗi skeleton có bản gốc (8 cặp, tức những bản gốc còn đủ ảnh page), cả hai phía đều nạp qua `SkeletonData` của spine-unity. Với mọi skin × animation, lấy mẫu mỗi 1/30 giây cộng thêm thời điểm cuối, rồi so:
  - world transform của bone, world vertices của attachment, attachment đang bật, draw order, màu slot, event;
  - ngưỡng: 0.01 px (vị trí, vertex), 1e-4 (ma trận bone);
  - kèm phép đối chứng lệch 1 frame: kết quả phải khác 0, để chắc chắn bộ so sánh thực sự phân biệt được hai skeleton (đều đạt, ví dụ banner 61.6, tako 22.4);
  - thêm: chạy xuyên suốt bằng `AnimationState` và so pixel của mọi atlas region được dùng.
- 21 skeleton còn lại không có bản gốc đủ ảnh để so: kiểm tra riêng phía Bonework (nạp, lấy mẫu hết skin × animation, chạy `AnimationState`, không lỗi, không giá trị NaN/vô cực).

## Kết quả (chạy lại với version 3.8.99)

| Skeleton | Nạp stock | Importer | So sánh |
|---|---|---|---|
| banner_gameover_anim | có | có | cặp, chênh 0 |
| captain_sushi_enemy_captain_sushi | có | có | cặp, chênh 0 |
| dancing_riceball_enemy_dancing_riceball | có | có | cặp, chênh 0 |
| laser_sushi_enemy_laser_sushi | có | có | cặp, chênh 0 |
| shield_sushi_enemy_shield_sushi | có | có | cặp, chênh 0 |
| tako_boss__1__enemy_tako | có | có | cặp, chênh 0 |
| tako_boss_enemy_tako | có | có | cặp, chênh 0 |
| character | có | có | chỉ Bonework (gốc 3.6.50 không nạp được); 13 skin × 31 animation chạy không lỗi, 117 region khớp pixel |
| egg_enemy_egg, egg_enemy_egg-2 | có | có | chỉ Bonework, đạt |
| gummybear_enemy_gummybear, -2 | có | có | chỉ Bonework, đạt |
| invisible_enemy_mochi, -2 | có | có | chỉ Bonework, đạt |
| riceball_enemy_riceball, -2 | có | có | chỉ Bonework, đạt |
| salmon_egg_enemy_salmon_egg, -2 | có | có | chỉ Bonework, đạt |
| salmon_egg_sushi_enemy_salmon_egg_sushi | có | có | chỉ Bonework, đạt |
| salmon_enemy_salmon | có | có | chỉ Bonework, đạt |
| spiral_enemy_kakigori | có | một phần: gắn nhầm atlas của bản `-2` | chỉ Bonework, đạt về dữ liệu |
| spiral_enemy_kakigori-2 | có | có | chỉ Bonework, đạt |
| tako_enemy_tako_nigiri | có | có | chỉ Bonework, đạt |
| teleport_enemy_sakura, -2 | có | có | chỉ Bonework, đạt |
| uni_enemy_uni | có | có | chỉ Bonework, đạt |
| nuoc-spine-export-20261019-claude_nuoc | có | có | chỉ Bonework, đạt |
| nuoc-spine-export-20261019_nuoc | có | có | chỉ Bonework, đạt |
| tako_boss__1__Untitl2ed-1 | có | có | chỉ Bonework, đạt |

Tổng: nạp stock **29/29**; importer tạo SkeletonDataAsset nạp được **29/29** (gắn đúng atlas 28/29, xem ghi chú spiral); cặp **8/8 giống hệt** (bone, ma trận, vertex, màu, attachment, draw order, event, AnimationState đều chênh 0; không region nào lệch pixel quá 2/255). Tổng cộng so khoảng 6.700 frame lấy mẫu và 1.900 bước `AnimationState` trên các cặp.

## Phát hiện và thay đổi đã làm

- Runtime spine-unity 3.8 chính thức **từ chối đúng chuỗi version `"3.8.75"`** (`SkeletonJson.cs`: "Unsupported skeleton data, please export with a newer version of Spine"; `SkeletonBinary.cs` có kiểm tra tương tự). Lần chạy đầu Bonework ghi `3.8.75` nên không file nào nạp được.
- **Đã sửa:** Bonework nay ghi `"3.8.99"` (commit `ddc634d`). Kết quả bảng trên là từ export mới với version này, nạp thẳng bằng spine-unity không chỉnh gì.
- Bản gốc 3.8.75 của chính Spine cũng bị runtime này từ chối, nên phía bản gốc chỉ so sánh được qua việc đổi chuỗi version trong bộ nhớ (không sửa file, không sửa runtime). Dữ liệu hai phía không có khác biệt nào về animation hay hình học.

## Ghi chú cho studio

- **Premultiplied alpha:** Bonework mặc định xuất PMA, khớp với material mặc định của spine-unity. Bản gốc của `banner_gameover_anim` và `character` là straight alpha. Hai ảnh giống nhau khi vẽ ra; nếu dùng ảnh straight alpha thì bật "Straight Alpha Texture" trong material, hoặc export bằng `--no-pma`.
- **Trim atlas:** Spine cắt cả các pixel biên mờ (alpha ≤ 3), Bonework chỉ cắt pixel trong suốt hoàn toàn. Khung region khác nhau chút, pixel vẽ ra giống nhau; phần dư của Bonework chỉ là pixel alpha ≤ 3 (không nhìn thấy). Atlas banner của Bonework chia 2 page, bản gốc 1 page.
- **`character`:** bản gốc là Spine 3.6, spine-unity 3.8 không nạp được. Bản Bonework export nạp và chạy đủ 13 skin × 31 animation.
- **Importer của spine-unity:** nếu import hai bản export giống hệt nhau có cùng tên atlas trong cùng một lượt (trường hợp spiral), importer có thể gắn chéo atlas. Ở đây vô hại vì hai bản byte-identical, nhưng trong project thật nên import từng bản một. Ngoài ra importer dừng toàn bộ lượt khi gặp file lỗi đầu tiên, nên một file không nạp được sẽ chặn các SkeletonDataAsset còn lại trong lượt đó.
