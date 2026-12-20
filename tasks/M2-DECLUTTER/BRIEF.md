# M2-DECLUTTER — Dọn cảnh và giao diện 3D khu Bắc

Yêu cầu chủ repo ngày 20/12/2026, sau khi xem ảnh 3D `?app=smart&region=bac`. Người làm: DeepSeek (code). Sonnet giám sát bằng cách dùng thật trên trình duyệt và chấm khắt khe, không chỉ đọc mã. Vòng sửa: 0/2.

Skill cần đọc trước khi làm:

- `F:/agent-skills/pool/fe/game-ui-ux/SKILL.md`: HUD bám góc, một chính sách scale, safe area, kiểm bằng chạy thật.
- `F:/agent-skills/pool/fe/unslop-ui/SKILL.md`: cắt chữ và trang trí thừa, giữ chữ người dùng cần để thao tác.

## Ý chủ repo

1. **Bỏ hết khối nhà trắng.** Các khối hộp trắng dọc đường trong cảnh khu Bắc nhìn xấu và có thể gây lag.
   - Xoá chúng khỏi chế độ `app=smart`.
   - Giữ công trình nhận diện có nút điều hướng riêng (Landmark 81), vì nút "Landmark 81" ở bảng trái trỏ tới nó.
   - Ghi rõ vào STATUS đã giữ cái gì và vì sao.
2. **Vùng hiển thị vuông vức.** Hiện nền vệ tinh, đường và nước bị cắt theo đa giác khu Bắc lởm chởm, xung quanh là mảng nhạt trống.
   - Cắt cảnh `app=smart` thành một ô vuông (hoặc chữ nhật gần vuông) bao khu Bắc, căn theo trục, mép gọn: nền, đường, nước và cây đều kết thúc ở mép ô.
   - Ngoài ô là nền trơn sạch.
   - Camera "Toàn khu Bắc" nhìn trọn ô vuông.
3. **Giao diện không chen chúc.** Chức năng cũ và mới đang đè lên nhau:
   - bảng phải dài, nhiều mục;
   - nhãn "LANDMARK 81" bị bảng che;
   - hai huy hiệu "Khu vực đang khóa" ở đáy;
   - thanh FPS ở giữa đáy;
   - chức năng 31A cũ (ngập đô thị, mật độ, khu mô phỏng, độ thực hoá…) lẫn với chức năng smart.

## Phạm vi ghi

- `outputs/hcmc-poc/webgpu-materials-24.html`, `webgpu-materials-24.css`, `webgpu-materials-24.js` (chỉ phần UI, danh sách nhà và cắt vùng cho `app=smart`).
- `outputs/hcmc-poc/smart-app-32.js` (chỉ phần UI và bảng).
- `outputs/hcmc-poc/city-lock-32.js`, `asset-loader-32.js`.
- `outputs/hcmc-poc/scripts/build-bac-assets.mjs` cùng `outputs/hcmc-poc/data/bac/` (sinh lại bằng script; nhớ cập nhật `manifest.json` SHA).
- Tệp CSS hoặc UI `*-32.js` khác chỉ phục vụ giao diện smart.
- `outputs/hcmc-poc/test/`.
- `tasks/M2-DECLUTTER/`.

**Không** sửa:

- `station-client-32.js`, `transport-bridge-32.js`, `vendor/` (M1-LIVE-FIX đang chạy);
- `catalog-gen.js`, `shared/` (M2-BAC đang chạy);
- mã sim (`city-traffic-*.js`, `road-graph-31.*`).

Chế độ cổ điển (không `app=smart`) giữ nguyên hành vi.

## Việc

1. **Nhà trắng:**
   - lọc ở bước build dữ liệu khu Bắc (`build-bac-assets.mjs`), hoặc ở bộ nạp cho `app=smart`;
   - đo trước và sau: số mesh, số tam giác, FPS Lite 1366×768 và High 1920×1080 (`npm run bench:3d`); ghi vào STATUS.
2. **Ô vuông:**
   - tính một bbox vuông bao khu Bắc, ghi vào manifest dữ liệu;
   - cắt nền vệ tinh, nước, cây và đường theo bbox (đường chạm mép thì cắt tại mép);
   - sim trên đồ thị khu Bắc vẫn chạy; xe không chạy ra ngoài ô.
   - Đồ thị đầy đủ và hash 31A `c05ce91e` của chế độ cổ điển không đổi.
3. **Bố cục giao diện smart** (mốc 1920×1080; kiểm cả 1366×768 và 1280×720):
   - Trái trên: logo cùng menu điều hướng gọn (các điểm tham quan, ánh sáng) trong một khối thu gọn được.
   - Phải: **một** bảng có tab (Vận hành, Đèn & dự báo, Thử & spawn), chiều cao tối đa 70% màn hình, cuộn bên trong, thu gọn được về một nút. Không che nhãn cảnh quan trọng: nhãn bị che thì ẩn, hoặc bảng tránh vùng nhãn.
   - Đáy: một thanh trạng thái mảnh duy nhất (FPS, mesh, khu). Gộp hai huy hiệu "Khu vực đang khóa" vào thanh này hoặc vào chú thích nhỏ.
   - Chức năng 31A không dùng trong smart (ngập đô thị, độ thực hoá, mật độ, khu mô phỏng, so sánh khối nền…) **ẩn** ở `app=smart`; chế độ cổ điển vẫn có. Gom "Hiệu năng đồ hoạ" vào tab hoặc menu phụ.
   - Không phần tử nào chồng lên nhau ở ba độ phân giải; chữ không tràn; nút tối thiểu 32 px.
4. **Màn nạp:** chỉ ẩn khi khung đầu tiên đã vẽ, không chỉ khi `state === 'ready'`. Hiện tiến độ biên dịch pipeline (High lần đầu mất khoảng 40 giây trên RTX 3060; Lite khoảng 20 giây).
5. **Tự kiểm bằng chạy thật:**
   - Chrome có cửa sổ và GPU qua CDP; có thể dùng lại `C:/Users/Admin/AppData/Local/Temp/claude/98e1fb7ed7344ea6/f25e552c-4f13-4d50-86ab-0a761312f432/scratchpad/shot3d.mjs` làm mẫu.
   - Server: `python outputs/hcmc-poc/serve.py` (đọc biến `PORT`, dùng cổng 8861), URL `http://localhost:8861/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac` (thêm `&quality=lite` cho Lite).
   - Chụp 1920×1080, 1366×768 và 1280×720 cả Lite lẫn High; lưu JPEG nhỏ hơn 400 KB vào `tasks/M2-DECLUTTER/` (đặt tên `before-*` và `after-*`).
   - Console không lỗi.
6. **Chạy test:** test sim nặng (hash 31A) một lần ở cuối; `node scripts/perf/asset-budget.mjs`.

## Nghiệm thu

Sonnet kiểm thật trên trình duyệt; DeepSeek tự kiểm chưa đủ.

- Không còn khối nhà trắng.
- Cảnh vuông vức.
- Không chồng lấn ở 3 độ phân giải.
- FPS không giảm.
- Hash 31A giữ nguyên.
- Commit cục bộ: `Dọn cảnh và giao diện 3D khu Bắc: bỏ nhà trắng, ô vuông, bố cục gọn (M2-DECLUTTER)`.
