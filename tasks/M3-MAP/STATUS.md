# M3-MAP — Trạng thái

Nhánh: `plan12/m3-map`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Thay đổi so với PLAN §7.1

- Thay PMTiles tự host bằng **MapLibre GL với lớp GeoJSON sinh từ dữ liệu của chính repo**:
  road graph khu Bắc (`north-roads-32.json`), đường bao khu, nước/xanh trích từ `outputs/hcmc-poc/data/scene.json`, nút giao và camera từ `shared/catalog`. Nền là màu trơn, không tile ngoài, không glyph/sprite nên không gọi mạng ngoài origin.
- Dữ liệu bản đồ sinh bởi `scripts/build-map-geojson.mjs` vào `outputs/smart-traffic/web/public/map/`, tổng **618,6 KB** (< 3 MB):
  `roads.geojson` (1096 đường, feature id = edge ID 3D), `junctions.geojson` (6 nút `HX-01…06`), `cameras.geojson` (10 camera `CAM-HX-001…010`), `boundary.geojson`, `water.geojson`, `green.geojson`, `heat.json` (mức nhiệt 24 giờ cho 1096 cạnh lấy từ `heat-history-32.json`), `route-graph.json` (983 nút, 1086 cạnh thuộc thành phần liên thông lớn nhất), `manifest.json`.
- Phép chiếu lấy từ `outputs/hcmc-poc/scripts/prepare_scene.py` (`lon0=106.7115, lat0=10.779, sx=111320·cos(lat0), sy=110574`): script đọc trực tiếp dòng hằng số trong tệp Python để không chép tay; `src/shared/map/projection.ts` dùng cùng công thức và test đối chiếu với GeoJSON đã sinh.

## Ghi chú ra ngoài phạm vi (ghi trước khi làm)

- `package-lock.json` gốc: thêm `maplibre-gl@^6.23.0` vào `outputs/smart-traffic/web/package.json` rồi chạy `npm install` ở gốc workspace (được phép trong giao việc) cập nhật khoá gốc để bản cài sạch có cùng dependency.
- `outputs/smart-traffic/web/src/app/router.test.tsx`: test liệt kê cứng danh sách route; đã thêm đúng một phần tử `'citizen/map'` vào danh sách mong đợi, không đổi ý nghĩa test.

## Tệp đã đổi

- `scripts/build-map-geojson.mjs`: sinh GeoJSON, heat, route graph và manifest; kiểm tổng kích thước < 3 MB và đủ nút giao catalog.
- `outputs/smart-traffic/web/public/map/*`: dữ liệu bản đồ đã sinh (9 tệp).
- `outputs/smart-traffic/web/src/shared/map/projection.ts`, `projection.test.ts`: chuyển toạ độ cảnh ↔ lon/lat, bbox, khoảng cách; test khứ hồi và đối chiếu dữ liệu sinh.
- `outputs/smart-traffic/web/src/shared/map/types.ts`: kiểu dữ liệu bản đồ, segment, dự báo.
- `outputs/smart-traffic/web/src/shared/map/forecast.ts`: nội suy mức nhiệt theo giờ, xác suất logistic, gộp top nút cho +15/+30/+60 phút.
- `outputs/smart-traffic/web/src/shared/map/routing.ts`, `routing.test.ts`: dựng `RouteGraph` cho `RouteProvider`, tính tuyến né kẹt và tuyến ngắn nhất, phút tiết kiệm, chênh CO₂, ánh xạ điểm bấm về nút gần nhất.
- `outputs/smart-traffic/web/src/shared/map/links.ts`: đường dẫn `/3d?focus=<ID>`.
- `outputs/smart-traffic/web/src/shared/map/geo.ts`: nạp hình học đường để vẽ tuyến.
- `outputs/smart-traffic/web/src/data/traffic.ts`, `traffic.test.ts`: adapter dữ liệu tạm với interface rõ ràng (`loadLiveSegments`, `loadForecast`, `loadJunctions`, `loadRouteGraph`), hook `useLiveSegments`, `useForecast`, `useJunctions`, `useRouteGraph`, `setTrafficDataSource` để thay bằng `TrafficTransport` sau này; test bằng fetcher giả.
- `outputs/smart-traffic/web/src/routes/citizen/map/MapPage.tsx`: trang `/citizen/map` mobile-first (bản đồ nhiệt, chọn điểm đi/đến bằng nút giao hoặc bấm bản đồ, phương tiện, lộ trình né kẹt, cảnh báo +15/+30/+60, chi tiết nút và nút "Xem trên 3D").
- `outputs/smart-traffic/web/src/routes/citizen/map/MapView.tsx`: khởi tạo MapLibre GL (lazy import), 6 lớp GeoJSON, tô nhiệt bằng feature-state, marker nút giao offset tránh đè, vẽ hai tuyến.
- `outputs/smart-traffic/web/src/routes/citizen/map/RouteSummary.tsx`, `CongestionAlerts.tsx`, `JunctionDetail.tsx`, `MapPage.test.tsx`.
- `outputs/smart-traffic/web/src/app/router.tsx`: thêm đúng một dòng route `citizen/map`.
- `outputs/smart-traffic/web/src/app/router.test.tsx`: cập nhật danh sách route mong đợi (ghi chú trên).
- `outputs/smart-traffic/web/package.json`, `package-lock.json`: thêm `maplibre-gl`.
- `tasks/M3-MAP/brief.json`, `tasks/M3-MAP/STATUS.md`.

## Quyết định

- **Adapter:** đọc `public/map/heat.json` và `public/map/route-graph.json` cùng origin; nút/camera lấy từ `shared/gen/catalog`; dự báo +15/+30/+60 tính phía client từ chuỗi 24 giờ (nội suy tuyến tính, xác suất logistic tâm 0,7, ngưỡng cảnh báo 0,6, độ tin cậy giảm theo mốc) — ghi rõ đây là bản tạm chờ `TrafficTransport`/forecast worker M1-TRANSPORT, component không phụ thuộc nguồn.
- **Định tuyến:** dùng `RouteProvider` cục bộ trong `shared/ports/route.ts`. Tuyến né kẹt tính trên đồ thị có mật độ; tuyến ngắn nhất tính trên cùng đồ thị bỏ mật độ. Phút hiệu dụng cộng phạt mật độ `(1 + 3·density)` theo mật độ tra từ ID cạnh cho cả hai tuyến (tuyến ngắn nhất mang density 0 trong kết quả provider); CO₂ chênh = CO₂ tuyến né kẹt − CO₂ tuyến ngắn nhất (dương = phát thải thêm, âm = tiết kiệm).
- **Đồ thị đi đường:** chỉ giữ thành phần liên thông lớn nhất của `north-roads-32.json` để mọi điểm bấm đều có tuyến; ID cạnh giữ nguyên số edge của 3D/heat, ID nút giao giữ `HX-xx`.
- **MapLibre 6 worker:** Vite không tự phát worker của `maplibre-gl`; đã import `maplibre-gl/dist/maplibre-gl-worker.mjs?url` và gọi `setWorkerUrl(...)` để worker cùng origin không bị 404 thành `index.html`.
- **Marker nút giao:** 6 nút HX nằm sát nhau; nhãn hiển thị ID ngắn và offset riêng từng nút để bấm được ở mức thu phóng tổng quan trên cả desktop và mobile.
- **3D nhận tham số focus:** đã kiểm `outputs/hcmc-poc/webgpu-materials-24.js` — 3D chỉ đọc `region`, `light`, `api` trên URL, chưa hỗ trợ `focus`. Theo brief không sửa `outputs/hcmc-poc`; nút "Xem trên 3D" mở đúng `/3d?focus=<ID>` (ví dụ `/3d?focus=HX-01`) nhưng route `/3d` hiện có (ngoài phạm vi lát này) chưa chuyển `focus` vào iframe. Cần lát 3D/route sau đọc tham số này.
- Tránh từ bị cấm bởi `copy.test` (không dùng "giả lập/mô phỏng/minh họa…" trong chữ hiển thị web).

## Kết quả lệnh kiểm

- `npm run agent:start M3-MAP`: `READY M3-MAP · mã yêu cầu: M3-MAP · ca biên: Chọn cùng một nút làm điểm đi và điểm đến phải ra tuyến rỗng 0 phút, 0 CO₂; bấm bản đồ ngoài vùng đường vẫn ánh xạ về nút gần nhất thuộc thành phần chính của đồ thị. · lệnh kiểm đầu tiên: cd outputs/smart-traffic/web && npm run typecheck && npm run test && npm run build`
- `node scripts/build-map-geojson.mjs`: `Tổng: 618.6 KB (633490 bytes), giới hạn 3145728 bytes`; đủ 6 nút giao trong `route-graph.json`.
- `cd outputs/smart-traffic/web && npm run typecheck`: thoát 0, không lỗi.
- `cd outputs/smart-traffic/web && npm run test`: `Test Files 20 passed (20)`, `Tests 98 passed (98)` (gồm 21 test mới cho phép chiếu, routing, adapter, trang).
- `cd outputs/smart-traffic/web && npm run build`: `✓ built in 3.44s`; có asset `maplibre-gl-worker-*.mjs`; chỉ còn cảnh báo chunk maplibre > 500 kB (đã lazy-load theo route).
- `npm run check:docs`: `check-docs: 70 tệp .md, 143 link tương đối, 0 lỗi.`
- `npm run test:shared`: `tests 84, pass 84, fail 0`.
- QA trình duyệt (`vite preview` cổng riêng 8874, Playwright Chromium headless, ảnh ở `work/qa-m3-map/desktop.png`, `desktop-viewport.png`, `mobile.png`, `mobile-viewport.png` — `work/` bị bỏ qua bởi Git):
  - Desktop 1366×900 và mobile 390×844: **32/32 PASS**.
  - Đủ 6 marker nút giao và MapLibre canvas; bản đồ nhiệt và lộ trình tải; đủ tab +15/+30/+60; chuyển tab +60; đổi điểm đến cập nhật lộ trình; bấm bản đồ chọn được điểm đi; bấm HX-01 ra nút "Xem trên 3D" với `href="/3d?focus=HX-01"`.
  - Mobile không tràn ngang (`scrollWidth=390`, `innerWidth=390`).
  - Không console error, không pageerror, không request hỏng, không HTTP ≥ 400, không request ra ngoài origin (27 request/trang, tất cả cùng origin hoặc `blob:`).
- Không chạy test sim 3D theo phân công; hash 31A không bị chạm vì không sửa `outputs/hcmc-poc`.
- Server preview đã tắt sau QA.

## Trạng thái

`ready`
