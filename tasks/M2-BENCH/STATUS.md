# M2-BENCH · Trạng thái

Brief: [BRIEF.md](BRIEF.md). Kế hoạch: [PLAN-2026-12 §6](../../docs/agent/PLAN-2026-12.md).
Nhánh `plan12/m2-bench`, base `85f7db3`. Vòng sửa: 1/2 đã dùng (xem mục Lần kiểm và sửa).

## Kết quả

Đã làm: `scripts/perf/bench-3d.mjs` (đo CDP, không dependency), `scripts/perf/bench-3d.test.mjs` (7 test hàm thuần, xanh), hai lần đo thật trên RTX 3060 của máy này.

| Cấu hình | Vào cảnh | Median FPS (khung app vẽ thật) | p95 khung | Khung >100 ms | Heap JS |
|---|---|---|---|---|---|
| `--quality high --width 1920 --height 1080` | 35,9 s | 19,8 | 89,8 ms | 60 / 1211 | 540 MB |
| `--width 1366 --height 768` (không truyền quality) | 30,6 s | 25,3 | 97,0 ms | 60 / 1204 | 1036 MB |

Cả hai lần: backend WebGPU, adapter `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 …, D3D11)`, Chrome 159.0.8154.112, headless `--headless=new`, không phải SwiftShader nên không cần `--headed`. Cửa sổ đo 60 s sau 20 s làm nóng. JSON đầy đủ (không commit): `work/perf/m2-bench-high-1920-headless.json`, `work/perf/m2-bench-1366-headless.json`.

So với ngưỡng `PERF-01` v2 trong PLAN §6:

| Ngưỡng | Kết quả | Đạt? |
|---|---|---|
| High, RTX 3060, 1920×1080: median ≥ 50 FPS | 19,8 FPS | Không |
| High, 1920×1080: không khung > 100 ms sau làm nóng | 60 khung | Không |
| Vào cảnh < 20 s lần đầu | 35,9 s (1366: 30,6 s) | Không |
| Lite, HD 520, 1366×768: median ≥ 30 FPS | Chưa đo | Chưa có máy HD 520; app chưa có preset Lite (M2-QUALITY) |

Đây là baseline trước các lát M2-ASSETS/LOOP/QUALITY, không phải kết quả đạt ngưỡng.

## Phát hiện từ phép đo

- **Trần FPS của app.** Ở chế độ smart, `render()` bỏ khung để giới hạn FPS (`smartFpsCap32`: 30, hoặc 15 khi tiết kiệm / không thao tác ≥ 60 s). Nhịp rAF đo được gần 100 FPS trong headless và không phản ánh số khung vẽ. Vì vậy script đếm khung vẽ thật bằng cách bọc `GPUQueue.submit`, và dùng số này làm FPS chính.
- **Tiết kiệm tài nguyên tự bật.** `installResourceMonitor32` tự bật "Tiết kiệm" khi thời gian khung vượt ngân sách 3 s liên tiếp. Cả hai lần đo, ô này đều bật từ đầu đến cuối cửa sổ, nên số liệu là của chế độ tiết kiệm/Lite do app tự chọn dưới tải này, không phải profile High sạch. Nếu cần số High sạch, phải đo lại sau khi tối ưu chính.
- **Giá trị `quality` chưa hợp lệ.** `PROFILES` trong `city-visual-runtime-30.js` chỉ có `performance`, `balanced`, `presentation`. `high` và `lite` rơi về `presentation`. Brief đã nói việc này; script vẫn truyền tham số như yêu cầu.
- **Nhàn rỗi bị hạ FPS.** Không có thao tác trong 60 s thì app hạ trần còn 15 FPS. Vì vậy mặc định script phát `pointermove` mỗi 2 s để mô phỏng người đang dùng. Có cờ `--idle` để tắt. Cả hai lần đo chạy với mô phỏng thao tác (`activity: true` trong JSON).
- **Thời gian vào cảnh.** Mỗi lần dùng một hồ sơ Chrome tạm mới, nên đây là số "lần đầu, không cache". Trường hợp đã có cache chưa đo.

## Lần kiểm và sửa

1. Lần đo đầu tiên thất bại: hết 180 s chưa có `citylab:renderer-ready`. Chẩn đoán bằng script riêng (`scratchpad/diag.mjs`) cho thấy trang chỉ nạp xong (`loading` = `done`) sau ~126 s, và app tự bật tiết kiệm. Đây là vòng sửa 1.
2. Sửa: tăng thời gian chờ mặc định lên 300 s; đếm khung vẽ thật; mô phỏng thao tác; ghi trạng thái tiết kiệm đầu/cuối cửa sổ. Lần đo sau thành công.

## Hạn chế và việc còn lại

- **Preflight không chạy được.** `scripts/agent/preflight.mjs --task M2-BENCH --role code` báo `ENOENT … work\smtf-agent\briefs\M2-BENCH.json`. Preflight này đọc đặc tả PUBLIC-DEMO (`docs/agent/PUBLIC-DEMO-SPEC.md`), không phải PLAN-2026-12, và cần brief của điều phối viên. Tôi không tự tạo brief đó. Cần điều phối viên quyết định có đưa lát này vào quy trình preflight không.
- **Lỗi nội bộ dọn Chrome.** Chrome giữ tệp trong hồ sơ tạm một lúc sau khi thoát, nên `rmSync` đôi khi báo EPERM dù đã thử lại 15 s. Tiến trình Chrome được dừng đầy đủ (đã kiểm: 0 tiến trình còn sót). Thư mục `%TEMP%\bench3d-*` còn lại phải xoá tay. Tôi đã xoá các thư mục sót từ các lần chạy trước.
- **Chênh lệch chưa giải thích.** Ô "Tiết kiệm" báo bật, trần lý thuyết 15 FPS, nhưng median khung vẽ là 19,8–25,3 FPS. Tôi chưa xác minh được vì sao; cần soi `smartFrame.isSave()` và nhịp draw trước khi kết luận về trần.
- Không có driver GPU trong kết quả: Chrome không cung cấp phiên bản driver qua adapter info.
- Chưa thêm `npm run bench:3d`: repo không có `package.json` gốc, và việc này nằm ngoài phạm vi brief.
- Backend `:8900` không chạy nên trang báo `ERR_CONNECTION_REFUSED` khi đăng nhập. Không ảnh hưởng vòng render; không xử lý trong lát này.

## Kiểm chứng

- `node --test scripts/perf/bench-3d.test.mjs`: 7/7 xanh.
- Hash hồi quy 31A `c05ce91e` (test `outputs/hcmc-poc/test/*.test.mjs`): xem dòng cuối mục này.
