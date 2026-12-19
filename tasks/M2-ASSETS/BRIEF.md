# M2-ASSETS — Chỉ khu Bắc, tải bất đồng bộ, ngân sách 80 MB

Kế hoạch: [PLAN-2026-12 §6](../../docs/agent/PLAN-2026-12.md), đặc tả v2 `PUB-01`, `PERF-01`, `ASSET-BUDGET`. Người làm: DeepSeek. Nhánh `plan12/m2-assets`. Vòng sửa: 0/2.

## Hiện trạng

- `webgpu-materials-24.html:219-227` nạp đồng bộ bằng thẻ `<script>`: `data/scene.js` (29 MB), `road-graph-31.js` (12 MB), `street-furniture-31.js`, `signature-registry-31.js`, `bridge-corrections-31.js`. Mỗi tệp có thêm bản `.json` trùng nội dung.
- Ứng dụng dựng toàn thành phố rồi mới khoá vào khu Bắc, sau đó prewarm `compileAsync` cho mọi khu (`webgpu-materials-24.js:1312-1320`).
- `data/tiles-18/` có 758 tệp `.glb` (176 MB) nhưng không có JS nào tham chiếu.
- `assets/` chứa khoảng 52 MB texture.
- Khu Bắc được định nghĩa ở `outputs/hcmc-poc/city-region-31.js`.

## Phạm vi ghi

- `outputs/hcmc-poc/scripts/build-bac-assets.mjs` (mới, chạy offline).
- `outputs/hcmc-poc/data/bac/` (mới, tệp sinh ra).
- `outputs/hcmc-poc/asset-loader-32.js` (mới).
- `outputs/hcmc-poc/webgpu-materials-24.html`: **chỉ** khối thẻ script dữ liệu (dòng 210–230).
- `outputs/hcmc-poc/webgpu-materials-24.js`: **chỉ** chỗ đọc biến dữ liệu toàn cục khi khởi tạo cảnh, và đoạn prewarm ở dòng 1300–1326. Không sửa vùng dòng 1–120 hay 1200–1290, vì lát khác đang sửa.
- `scripts/perf/asset-budget.mjs` và `.test.mjs` (mới).
- `public-manifest.json` (mới, ở gốc).
- `.gitattributes` nếu cần thêm LFS cho tệp nhị phân lớn.
- `tasks/M2-ASSETS/`.

## Việc

1. **Script build offline.** Lọc theo đa giác khu Bắc: cảnh (nhà, đất, nước), road graph, chi tiết đường phố, signature, cầu.
   - Giữ các đoạn nối và cầu biên cần cho tuyến hợp lệ (PUB-01).
   - Kiểm không còn cạnh, nút, camera hay ô nào tham chiếu ID đã lọc mất.
   - Xuất ra `data/bac/` theo ô: JSON đã rút gọn số thập phân, hoặc nhị phân (`Float32Array` + JSON chỉ mục). Chọn định dạng nhỏ hơn và parse nhanh hơn, ghi lý do vào STATUS.
   - Sinh manifest gồm đường dẫn, kích thước, SHA-256.
2. **`asset-loader-32.js`.** Khi `app=smart`: `fetch` bất đồng bộ dữ liệu khu Bắc, ưu tiên ô gần camera trước, parse trong Worker nếu dữ liệu > 1 MB, báo tiến độ lên màn hình tải. Cảnh bắt đầu hiện khi có lớp cơ bản (đường + nhà gần), các lớp chi tiết tải dần sau.
3. **Không phá chế độ cổ điển 31A.** Mở trang không có `app=smart` vẫn dùng đường nạp cũ, toàn thành phố. Khi `app=smart`, bỏ prewarm các khu khác.
4. **Sim.** Node test và hash 31A dùng road graph đầy đủ như cũ. Không đổi tệp `road-graph-31.*`. Trong trình duyệt ở chế độ smart, sim chạy trên graph khu Bắc. Đo xem KPI A/B (`scripts/kpi-ab-32.mjs` nếu có) trên graph khu Bắc có còn hợp lệ không, ghi vào STATUS. Phần này không bắt buộc đạt, chỉ cần báo đúng.
5. **Texture.** Nén texture dùng trong khu Bắc (WebP chất lượng 82 hoặc KTX2 nếu có công cụ; được thêm devDependency `sharp` vào `package.json` gốc nếu cần). Bỏ texture không dùng ra khỏi manifest public, không xoá khỏi repo.
6. **`public-manifest.json`.** Danh sách cho phép (allowlist) các tệp thuộc bản public:
   - web build;
   - 3D chế độ smart: html, js, vendor three, data khu Bắc, texture đã nén;
   - KHÔNG gồm `data/tiles-18`, dữ liệu toàn thành phố, `Proj_SmartTraffic`, `research`.
   `scripts/perf/asset-budget.mjs` cộng kích thước và báo lỗi nếu vượt 80 MB; tính trên tệp nguồn có sẵn, riêng web build tính khi đã có `dist`. Kèm test.
7. **Đo.** Thời gian vào cảnh trước và sau, dùng `scripts/perf/bench-3d.mjs` nếu nhánh `plan12/m2-bench` đã có trên `main`; nếu chưa có thì đo bằng `performance.now()` qua một lần mở Chrome headless. Ghi số vào STATUS.

## Nghiệm thu

- `node --test "outputs/hcmc-poc/test/*.test.mjs"` xanh, hash 31A giữ nguyên.
- `node scripts/perf/asset-budget.mjs` báo ≤ 80 MB.
- Mở `?app=smart` thì cảnh khu Bắc hiện, console không lỗi.
- Mở trang không có `app` thì 31A cổ điển vẫn chạy.
- Commit cục bộ: `Dữ liệu khu Bắc tải bất đồng bộ, ngân sách 80 MB (M2-ASSETS)`.
