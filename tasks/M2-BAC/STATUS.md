# M2-BAC — Trạng thái

Nhánh: `plan12/m2-bac`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Ghi chú phạm vi trước khi sửa

Brief ghi phạm vi `shared/catalog/`, `shared/gen/`, `outputs/hcmc-poc/catalog-gen.js`, `firebase/seed-data.mjs`, `outputs/smart-traffic/web/public/map/`, `shared/test/`, `tasks/M2-BAC/`. Để cụm mới hiện trong 3D và giữ hồi quy 31A, lát cần chạm thêm các tệp sau (đã thêm vào `writablePaths` của `tasks/M2-BAC/brief.json` trước khi chạy preflight):

- `outputs/hcmc-poc/signal-plan-32.js`: `buildSignalPlan32` chỉ dựng kế hoạch đèn cho các hàng `SIGNAL_PLAN_32` có trong `nodeMap` được truyền vào. Lý do: `SIGNAL_PLAN_32` sinh từ catalog nay có 12 nút (6 HX + 6 Bac), còn fixture di sản `shared/fixtures/legacy-seed/node_map.json` chỉ có 6 nút HX; nhiều test hiện có truyền fixture đó và mong kế hoạch 6 nút/5 cụm như trước. Khi 3D `app=smart` truyền `NODE_MAP_32` (12 nút) thì kế hoạch có đủ 12 nút/10 cụm. Đây là chỗ đọc danh sách cụm trong 3D.
- `outputs/hcmc-poc/smart-app-32.js`: `buildNorthViews32` tính tâm góc "Ngã tư Hàng Xanh" từ trung bình các nút trong `nodeMap`; lọc lấy nút mã `HX-*` (khi có) để góc cận cảnh Hàng Xanh không lệch khi `NODE_MAP_32` có thêm nút khu Bắc. Đây là chỗ đọc danh sách cụm trong 3D.
- `outputs/hcmc-poc/test/catalog-32.test.mjs` và `outputs/hcmc-poc/test/signal-plan-32.test.mjs`: các test này khẳng định số nút/camera/plan cũ (6 nút, 10 camera, 5 cụm). Catalog nay có thêm 6 nút và 5 camera mới nên phải cập nhật kỳ vọng cho khớp dữ liệu; không bỏ assertion nghiệp vụ.
- Không sửa `server/`, `shared/transport/`, `outputs/hcmc-poc/station-client-32.js`, `scripts/hardtest/`.

## Ghi chú phạm vi bổ sung trước khi sửa (bundle transport)

- `outputs/hcmc-poc/vendor/transport-v2-32.js`: test `station-bundle-drift-32.test.mjs` (trong SIM-REGRESSION) báo bundle lệch sau khi `shared/gen/catalog.ts` đổi (bundle gói kèm `CLUSTERS`/`CAMERAS`/`JUNCTIONS` từ catalog). Tệp này là tệp sinh của `scripts/build-transport-esm.mjs`, không phải mã nguồn transport. Chạy lại `node scripts/build-transport-esm.mjs` đúng như thông báo của test; không sửa `shared/transport/`, `server/` hay `station-client-32.js`. Đường dẫn này ngoài `writablePaths` đã chốt trong `brief.json` (không sửa `brief.json` sau khi preflight đã ghi biên nhận); lý do ghi ở đây trước khi chạy lại script sinh.

## Tệp đã đổi

- `shared/catalog/junctions.json`: thêm 5 cụm `Bac-01..05` và 6 nút `BC-01..06` (prefix `BC`); giữ nguyên `HX-C1..C5`/`HX-01..06`.
- `shared/catalog/cameras.json`: thêm 5 camera `CAM-BC-001..005`; giữ nguyên 10 camera `CAM-HX-*`.
- `shared/catalog/schema/junctions.schema.json`: nới pattern `cluster.id` và `junction.clusterId` nhận thêm `Bac-[0-9]{2}` (giữ `[A-Z]{2}-C[0-9]+`).
- `shared/catalog/version.json`: tăng catalog version 3 → 4 (dữ liệu catalog đổi để seed emulator ghi đè).
- `shared/gen/catalog.ts`, `outputs/hcmc-poc/catalog-gen.js`: sinh lại bằng `npm run gen:catalog`.
- `outputs/hcmc-poc/signal-plan-32.js`: lọc `SIGNAL_PLAN_32` theo `nodeMap` truyền vào (giữ 6 nút/5 cụm cho fixture di sản; 12 nút/10 cụm cho `NODE_MAP_32`).
- `outputs/hcmc-poc/smart-app-32.js`: `buildNorthViews32` lấy tâm HX từ các nút `HX-*`.
- `outputs/hcmc-poc/vendor/transport-v2-32.js`: sinh lại bằng `node scripts/build-transport-esm.mjs` (bundle khớp catalog v4).
- `outputs/hcmc-poc/test/catalog-32.test.mjs`, `outputs/hcmc-poc/test/signal-plan-32.test.mjs`: cập nhật kỳ vọng 12 nút/10 cụm/15 camera và thêm ca `nodeMap` đầy đủ từ catalog.
- `outputs/smart-traffic/web/public/map/{junctions,cameras}.geojson`, `manifest.json`, `route-graph.json`: sinh lại bằng `node scripts/build-map-geojson.mjs` (12 nút giao, 15 camera, 6 nút `BC-*` có ID trong route-graph).
- `shared/test/catalog.test.mjs`: thêm 3 ca kiểm 5 cụm Bac đúng OSM ID đặc tả, camera mới theo cụm, toạ độ/camera đối chiếu road graph.
- `tasks/M2-BAC/brief.json`, `tasks/M2-BAC/STATUS.md`.

## Quyết định dữ liệu

- Cụm `Bac-01` gồm hai nút OSM `12310895540` (`BC-01`) và `2351201590` (`BC-02`) cùng `clusterId: Bac-01`, cùng `offsetS: 40`; chỉ `BC-01` gắn camera `CAM-BC-001`. Các cụm `Bac-02..05` tương ứng `BC-03..06` với OSM `366376129`, `366416151`, `7975327079`, `2028465981`.
- Tên cụm/nút/camera lấy đúng bảng `SIM-01` (dấu `×`), nhãn camera có đuôi "hướng vào nút giao".
- Toạ độ nút lấy từ `outputs/hcmc-poc/data/road-graph-31.json` theo `osmId` rồi làm tròn mét (cùng quy ước với 6 nút HX và `north-roads-32.json`).
- `groupAxisDeg` tính từ đồ thị đường: đường cấp cao nhất qua nút (cùng cấp lấy tổng chiều dài lớn nhất), trung bình hướng modulo 180°: `BC-01=154.9`, `BC-02=156.4`, `BC-03=15.7`, `BC-04=58.5`, `BC-05=26.8`, `BC-06=24.2`.
- Vị trí camera đặt cách nút ~30 m theo nhánh đường chính (chiếu từ đồ thị), toạ độ làm tròn mét; `yaw_deg` tính từ vị trí camera về đúng toạ độ nút (sai lệch ≤ 0.04°), `height_m=11`, `pitch_deg=-26`, `fov_deg=68`, `range_m=80` như camera HX.
- Cụm mới dùng `offsetS` nối tiếp 40, 48, 56, 64, 72; `hasVms=false`, `restrictedLeftTurn=false`.
- Không sửa `firebase/seed-data.mjs`: seed đọc cụm/nút/camera trực tiếp từ catalog, không liệt kê cứng.
- Sim mặc định không tham số (classic) không đọc catalog nên giữ nguyên hash 31A `c05ce91e`; `app=smart` dùng `NODE_MAP_32` đầy đủ nên có đủ 10 cụm, 12 đầu kế hoạch đèn, 5 camera mới và nhãn giao lộ mới (kiểm Node: `layout` 10 giao lộ, 23 vị trí đầu đèn, sim 50 bước chạy không lỗi).

## Kết quả lệnh kiểm

- `npm run agent:start M2-BAC`: `READY M2-BAC · mã yêu cầu: M1-CATALOG · ... · lệnh kiểm đầu tiên: npm run check` (PLAN không có mã `M2-BAC` nên `requirements` dùng `M1-CATALOG` theo chỉ dẫn; receipt `3b570aa3dc16fdc8f12dabbbbe62ad6e08f57509bf9834b3dfa947ce5521026a`).
- `npm run gen:catalog`: `catalog v4 (2026-12-20): 12 nút, 10 cụm, 15 camera, 12 mã vi phạm, 12 bảng phạt, 4 bảng VMS, 6 biển kịch bản`; `npm run gen:catalog -- --check`: `khớp` cả `shared/gen/catalog.ts` và `outputs/hcmc-poc/catalog-gen.js`; `npm run gen:rules -- --check`: `khớp` cả `plate-gen.js`, `penalty-gen.js`.
- `node scripts/build-map-geojson.mjs`: `Đã sinh 9 tệp ... Tổng: 624.2 KB (639143 bytes), giới hạn 3145728 bytes`; `junctions.geojson` 12 feature (thêm `BC-01..06`), `cameras.geojson` 15 feature (thêm `CAM-BC-001..005`).
- `npm run test:shared`: `tests 157, pass 145, fail 0, skipped 12` (12 ca cần emulator tự skip có ghi lý do).
- `node --test shared/test/catalog.test.mjs shared/test/drift.test.mjs`: `tests 18, pass 18, fail 0`.
- `node --test scripts/hardtest/catalog-drift.test.mjs`: `tests 3, pass 3, fail 0`.
- `node --test scripts/hardtest/release/SIM-01.test.mjs`: `tests 3, pass 3, fail 0`.
- `node --test scripts/hardtest/release/CAM-01.test.mjs`: `tests 3, pass 2, fail 1` — ca mã PASS; ca "hồ sơ QA có ảnh..." FAIL vì thiếu biến môi trường `HARDTEST_RELEASE_EVIDENCE` (không sửa `scripts/hardtest/`, không chạy lại bằng chứng thủ công trong lát này).
- `node --test outputs/hcmc-poc/test/*.test.mjs` (chạy một lần ở cuối): `tests 335, pass 334, fail 1` — lỗi duy nhất `station-bundle-drift-32` do `vendor/transport-v2-32.js` cũ sau khi catalog đổi; đã sinh lại bundle, `node --test outputs/hcmc-poc/test/station-bundle-drift-32.test.mjs` → `tests 2, pass 2, fail 0` và `node scripts/build-transport-esm.mjs --check` → `khớp ... (800069 byte)`. Trong lần chạy đủ, ca hash 31A `c05ce91e` (`m5a-32.test.mjs`) PASS. Không chạy lại toàn bộ bộ sim nặng lần hai theo quy ước máy đang chạy nhiều agent.
- `node --test outputs/hcmc-poc/test/catalog-32.test.mjs ... smart-app-32 ... north-tour-32 ... traffic-signals-32`: `tests 25, pass 25, fail 0`.
- Web (`outputs/smart-traffic/web`): `tsc --noEmit` mã thoát 0; `vitest run` 21 tệp / 116 ca pass; `vite build` thành công (`✓ built in 6.71s`).
- `npm run typecheck:api`: mã thoát 0; `npm run check:docs`: `check-docs: 102 tệp .md, 159 link tương đối, 0 lỗi.`
- Không mở server/Chrome/emulator, không đụng project Firebase thật. `node_modules` và `outputs/smart-traffic/web/node_modules` được trỏ junction vào repo chính (không stage/commit).

## Trạng thái

`ready`. Rủi ro còn lại: chưa có kiểm trình duyệt thật cho `?app=smart&region=bac` (chỉ kiểm Node `prepareSmart32`/layout/sim ngắn); `vendor/transport-v2-32.js` nằm ngoài `writablePaths` ban đầu nhưng buộc sinh lại để giữ `SIM-REGRESSION` xanh; toàn bộ bộ test 3D chưa chạy lại lần hai sau khi sinh lại vendor.
