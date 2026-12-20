# M2-STATION-LINK — Trạng thái

Nhánh: `plan12/m2-station-link`. Ngày: 2026-12-20. Vòng sửa: 0/2 (lần kiểm đầy đủ đầu tiên xanh, chưa dùng vòng sửa nào). Commit cục bộ, chưa push, không merge, không đổi nhánh.

## Ghi chú phạm vi trước khi sửa

- `tasks/M2-STATION-LINK/brief.json`: `PLAN-2026-12.md` không có dòng mã `M2-STATION-LINK`, nên preflight từ chối mã này (`Preflight: Đặc tả thiếu mục M2-STATION-LINK.`). Theo tiền lệ `M1-HARDEN`, brief dùng hai mã yêu cầu gốc có trong kế hoạch: `M1-FUNCTIONS` (route `POST /api/station/events`) và `M2-STATION` (trạm 3D qua `TrafficTransport`).
- Các tệp test mới và test sửa đặt tên đích danh trong `writablePaths` (preflight không nhận ký tự `*`):
  - `outputs/hcmc-poc/test/station-link-32.test.mjs` (test queue/client với stub fetch 200/409/422/500 và body sự kiện);
  - `outputs/hcmc-poc/test/station-bundle-drift-32.test.mjs` (gọi `node scripts/build-transport-esm.mjs --check`);
  - các tệp `station-*.test.mjs` hiện có được cập nhật theo body/path mới.
- Test tích hợp emulator đặt ở `tasks/M2-STATION-LINK/test/station-emulator.test.mjs` (thư mục `outputs/hcmc-poc/test/` chạy trong `SIM-REGRESSION` không có emulator).
- Dùng lại `firebase.station-test.json` hiện có (Auth 9299, Firestore 8380, Database 9300, hub 4700, logging 4800) theo chỉ đạo cổng riêng; không tạo/sửa tệp cấu hình ở gốc repo.
- `node_modules` của worktree là junction tới `F:/File/FileLapTrinhF/SaiGon_SMTF/node_modules` (giống các worktree khác, bị git bỏ qua, không commit) để chạy esbuild/test.

## Tệp đã đổi

- `outputs/hcmc-poc/transport-bridge-32.js`:
  - `STATION_BATCH_PATH_32 = '/api/station/events'`, thêm alias `STATION_EVENTS_PATH_32`.
  - `createOfflineRequestHandler32`: nhận `POST /station/events`, đọc `body.events` (vẫn nhận `violations` cũ nếu có) và trả `{ ok, offline, accepted, created, skipped, first_seq, last_seq, items }` để client đánh dấu đã gửi.
  - Thêm `writeRtdbPatch32(transport, path, patch, { update })`: ghi RTDB qua `transport.writeRtdb` (nếu có), `loadedSharedModule32.writeRtdbPath32` (bundle trình duyệt), hoặc `firebase/database` (Node); bản memory/không có DB trả `false`, không ném; tăng `transport.metrics.rtdbWrites` khi ghi được.
- `outputs/hcmc-poc/station-client-32.js`:
  - `toViolationBody32(rec, { now })`: chỉ lấy trường được phép; luôn có `id` (giữ `rec.id` hợp lệ, nếu thiếu sinh tất định `ST-<hash>` từ khoá `vehicle_id|node_id|cycle_id|violation_code` qua `violationIdOf32`), luôn có `occurred_at` (điền ISO nếu thiếu/null), bỏ mọi trường tiền (`fine_vnd`, `points`, `penalty`, `amount_vnd`, `penalty_vnd`, ...), bỏ trường giao diện (`status`, `review`, `violation_label`, ...).
  - Thêm `buildStationEventsBody32` → `{ events: [{ violation }] }`.
  - `createStationClient32` gửi lô vi phạm tới `POST /api/station/events` với `body { events: [{ violation }] }` (bỏ `station_id/t/mode/violations/segments/metrics/frames` cũ).
    - 200: đọc `items` + `skipped` (id chuỗi hoặc `{ id }`), đánh dấu đã gửi; nếu 200 kèm `items/skipped` mà còn bản ghi không được nhắc tới thì coi là ack thiếu và thử lại cả lô (server dedup); tăng `violationsSent`/`violationsSkipped`/`batchesSent`.
    - 409 (`LEASE_REQUIRED` hoặc mã `LEASE*`/409 không mã): `handleLeaseLost({ reason_code })` → chuyển `viewer` ("Đang xem"), dừng gửi, giữ hàng đợi; trả kết quả `{ deferred: true }` cho queue để không tính lỗi/backoff.
    - 422 (và 4xx vĩnh viễn khác, trừ 401/403/408/409/429): bản ghi lỗi vào `deadLetters` kèm `status`, `code`, `reason_code`, `reason/message`, `violation`, `at`; đọc chỉ số "Bản ghi N" trong thông báo để chỉ bỏ bản ghi lỗi rồi gửi lại phần còn tốt; không thử lại vô hạn. Mở `client.deadLetters()`.
    - 5xx/mất mạng: ném lỗi cho queue trả lô về hàng đợi, thử lại backoff 1 → 2 → ... → 30 s.
  - Metrics/số liệu đoạn (`sendMetrics`, `sendHeat`, `sendSegments`): gom trong bộ đệm theo khoá (`metrics`, `heat`, hoặc id đoạn) rồi `update` một lần vào RTDB `live/segments` (patch `{ [khoá]: { ...payload, updated_at, station_id } }`); tối đa 1 lượt ghi mỗi 5 giây (`METRICS_WRITE_MIN_MS = 5000`), **không** gọi `transport.request`/Function; chỉ ghi khi `role === 'writer'` (giữ lease); bản memory/ngoại tuyến không có RTDB thì bỏ qua (`metricsSkipped`), lỗi ghi giữ lại thử sau 5 giây; thêm `stats.metricsWrites/metricsErrors/metricsSkipped/metricsSent` và `flushSegments()`.
  - `sendFrame`: không còn đưa vào lô Function (route chỉ nhận events) — trả `true`, không gửi mạng/RTDB.
  - `flush()` gọi cả `batchQueue.flush()` và nhịp ghi segments; `stop()`/`attachTransport()` xoá timer segments; `sendViolation` trả `id` đã cấp.
  - Xuất lại `STATION_BATCH_PATH_32`, `STATION_EVENTS_PATH_32`; thêm `errorStatus32/errorCode32/isLeaseRequiredError32` phục vụ phân loại lỗi.
- `outputs/hcmc-poc/station-queue-32.js`:
  - `createBatchQueue32` nhận thêm kết quả `send`: `{ deferred: true }` → trả lô về đầu hàng đợi, không tăng `failedBatches`, không backoff; `{ sent, deadLetters }` → cập nhật `sentRecords/deadLetters/deadLetters` và chỉ tăng `sentBatches` khi có bản ghi gửi; lỗi vĩnh viễn không còn tính `sentBatches/sentRecords`.
- `outputs/hcmc-poc/smart-app-32.js`: chỉ cập nhật chú thích luồng ghi (`/api/station/events` + RTDB `live/segments`); giữ nguyên chữ ký `installStation32`, `installHud32`, kpi-panel gọi `sendMetrics` → RTDB.
- `scripts/build-transport-esm.mjs`: thêm `writeRtdbPath32` vào `ENTRY_SOURCE` (bundle dùng `update`/`set` của `firebase/database`), thêm `--check` (build trong bộ nhớ, so từng byte với bundle hiện có, thoát khác 0 khi lệch/thiếu), tách `checkTransportEsm32`, tham số `write` cho `buildTransportEsm32`.
- `outputs/hcmc-poc/vendor/transport-v2-32.js`: sinh lại bằng `node scripts/build-transport-esm.mjs` (782.839 byte, có `readRtdbPath32` + `writeRtdbPath32`).
- Test:
  - `outputs/hcmc-poc/test/station-link-32.test.mjs` (mới): 8 ca — body events/trường bắt buộc/id tất định/không trường tiền; 200 items+skipped; 409 LEASE_REQUIRED giữ hàng đợi rồi gửi tiếp khi nhận lại lease; 422 dead-letter kèm lý do (cả lô nhiều bản ghi chỉ bỏ bản ghi lỗi); 5xx + mất mạng backoff 1→2 s; metrics RTDB `live/segments` gộp 5 giây không gọi Function, viewer không ghi; queue `{deferred}`/`{sent, deadLetters}`; offline handler events.
  - `outputs/hcmc-poc/test/station-bundle-drift-32.test.mjs` (mới): 2 ca — `--check` xanh trên bundle thật, `--check` đỏ trên bundle cũ/thiếu.
  - `outputs/hcmc-poc/test/station-client-32.test.mjs`: cập nhật ca ngoại tuyến theo body `events` và metrics không đi Function.
  - `outputs/hcmc-poc/test/station-budget-32.test.mjs`: cập nhật sang `POST /api/station/events`, thêm `writeRtdb` giả đếm lượt ghi `live/segments`, kiểm không lẫn vào request Function và ngân sách quy đổi.
  - `tasks/M2-STATION-LINK/test/station-emulator.test.mjs` (mới): tích hợp emulator `firebase.station-test.json` + dev API 8910, project `demo-smtf-station-link`.
- `tasks/M2-STATION-LINK/brief.json`, `tasks/M2-STATION-LINK/STATUS.md`.

## Quyết định quan trọng

- **Mã yêu cầu:** dùng `M1-FUNCTIONS`, `M2-STATION` vì PLAN không có dòng `M2-STATION-LINK`; giữ nguyên nội dung lát theo `BRIEF.md`.
- **Định danh vi phạm:** id tất định từ khoá nhận diện (`ST-<hash>`), giữ `rec.id` nếu hợp lệ `^[A-Za-z0-9_-]{1,120}$`; gửi lại cùng vi phạm cho cùng id nên server trả `skipped`, không tạo trùng; id nằm trong event và trong `items`/`skipped` để ack.
- **Body sự kiện:** chỉ `{ events: [{ violation }] }`, vi phạm có đủ `id, violation_code, plate, vehicle_class, occurred_at, node_id, camera_id` (điền `id`/`occurred_at` nếu thiếu), không gửi tiền (`fine_vnd`, `points`, `penalty`, `amount_vnd`, ...) hay trường giao diện; server tự chuẩn hoá tiền/điểm/`needs_review`.
- **Lỗi lô:** `409 LEASE_REQUIRED` là mất quyền ghi (không phải lỗi dữ liệu): chuyển "Đang xem", giữ hàng đợi và không backoff; `422` (hoặc 4xx vĩnh viễn) vào dead-letter có lý do, lô bị 422 chỉ bỏ bản ghi lỗi (theo "Bản ghi N") rồi gửi lại phần tốt; 5xx/mất mạng thử lại backoff 1→30 s; 200 ack thiếu `items/skipped` thử lại cả lô (idempotent).
- **Metrics/số liệu đoạn:** ghi thẳng RTDB `live/segments` (một `update` vào gốc với con `metrics`/`heat`/`<id đoạn>`), tối đa một lượt ghi mỗi 5 giây, gộp giá trị mới nhất, không gọi Function; chỉ tab giữ lease (writer) mới ghi. Rules hiện tại (`firebase/database.rules.json`: `live` cho phép người giữ `station/lease` ghi) đã đủ quyền — đã xác nhận bằng emulator (`live/segments` ghi được). Lát `M1-QUOTA` khi siết rules `live` cần giữ `live/segments` cho trạm giữ lease ghi và người xem đọc; nếu không, client sẽ không ghi được (lỗi ghi được đếm `metricsErrors`, không phá vòng sim).
- **Khung camera:** `POST /api/station/events` chỉ nhận vi phạm và không có Cloud Storage/route frames; `sendFrame` giữ chữ ký nhưng không gửi mạng (tránh 422/404 rác), đã ghi rủi ro.
- **Tương thích queue:** mở rộng kết quả `send` của `createBatchQueue32` theo hướng không phá test cũ; `deferred` và `{sent, deadLetters}` không tính lỗi/sent sai.
- **Bundle:** `--check` build lại bộ nhớ và so byte với `vendor/transport-v2-32.js`; test drift chạy trong `SIM-REGRESSION` nên bắt được bundle cũ khi `shared/transport` đổi.

## Kết quả lệnh kiểm

- `npm run agent:start M2-STATION-LINK`: `READY M2-STATION-LINK · mã yêu cầu: M1-FUNCTIONS, M2-STATION · ca biên: Trạm giữ lease gửi 25 vi phạm (2 lô 20 + 5) tới POST /api/station/events: seq liên tục, gửi lại cùng id bị skipped không trùng; 409 LEASE_REQUIRED chuyển sang 'Đang xem' và giữ hàng đợi; 422 vào dead-letter; metrics/số liệu đoạn ghi thẳng RTDB live/segments mỗi 5 giây không gọi Function. · lệnh kiểm đầu tiên: node --test outputs/hcmc-poc/test/station-link-32.test.mjs ...`; biên nhận `06aabb27b91d67ba45c25ea918fa579e2299ed9768402be570bb71ae0b5f4e29`.
- Test trạm (đơn vị, không cần emulator): `node --test outputs/hcmc-poc/test/station-link-32.test.mjs outputs/hcmc-poc/test/station-bundle-drift-32.test.mjs outputs/hcmc-poc/test/station-queue-32-batch.test.mjs outputs/hcmc-poc/test/station-client-32.test.mjs outputs/hcmc-poc/test/station-budget-32.test.mjs outputs/hcmc-poc/test/station-url-32.test.mjs outputs/hcmc-poc/test/station-queue-32.test.mjs` → `tests 55`, `pass 55`, `fail 0`, `skipped 0`.
- Test tích hợp emulator (cấu hình cổng riêng `firebase.station-test.json`: Auth 9299, Firestore 8380, Database 9300, hub 4700, logging 4800; dev API 8910):
  `firebase emulators:exec --config firebase.station-test.json --project demo-smtf-station-link "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON tasks/M2-STATION-LINK/test/station-emulator.test.mjs"` → `EMU-LINK-01` xanh: 2 lô [20, 5], seq liên tục, gửi lại `created 0`, `skipped [20, 5]`, không thêm event, metrics vào `live/segments/metrics` và không tăng lượt gọi Function; `tests 1`, `pass 1`, `fail 0`, `duration_ms 4582.2738`; emulator tự tắt.
- `node scripts/build-transport-esm.mjs --check` → `build-transport-esm: khớp F:\File\FileLapTrinhF\SaiGon_SMTF-wt\plan12-m2-station-link\outputs\hcmc-poc\vendor\transport-v2-32.js (782839 byte)`, exit 0.
- `npm run check:docs` → `check-docs: 96 tệp .md, 156 link tương đối, 0 lỗi.`
- `npm run check` (exit 0, chạy một lần ở cuối):
  - `test:shared`: `tests 146`, `pass 137`, `fail 0`, `skipped 9`.
  - `AGENT-PREFLIGHT Đạt đủ 7 ca.` · `GATE-META Đạt đủ 17 ca.` · `GATE-CROSS Đạt đủ 5 ca.` · **`SIM-REGRESSION Đạt đủ 334 ca.`** (gồm 10 ca trạm mới và ca hash hồi quy 31A `c05ce91e` của `sim-state-32.test.mjs`) · `WEB-TYPECHECK Lệnh hoàn tất.` · `WEB-TEST Đạt đủ 116 ca.` · `WEB-BUILD Lệnh hoàn tất.` · `RULES-TEST Đạt đủ 35 ca.` · `FIREBASE-RULES Đạt đủ 15 ca.` · `FUNCTIONS-TEST Đạt đủ 17 ca.`; báo cáo `C:\Users\Admin\AppData\Local\Temp\smtf-hardtest-yYoUPZ\report.json` (không FAIL/BLOCKED).

## Trạng thái

`ready`. Không push, không merge, không đổi nhánh, không đụng project Firebase thật (chỉ emulator cấu hình cổng riêng), không đổi service Windows.

## Rủi ro còn lại

- **Khung camera:** `sendFrame` hiện không truyền đi đâu (route Function duy nhất là `/api/station/events` cho vi phạm; không có Cloud Storage/route frames). Nếu cần luồng khung online phải có lát API/RTDB riêng; tránh được 422/404 như trước.
- **Rules `live/segments` khi M1-QUOTA siết rules:** hiện `firebase/database.rules.json` cho trạm giữ lease ghi `live/*` nên chạy được; M1-QUOTA phải giữ nhánh `live/segments` cho trạm giữ lease ghi và người xem đọc (nếu chuyển `live` sang chỉ Function ghi sẽ chặn nhầm).
- **Dạng dữ liệu `live/segments`:** đang ghi con `metrics`/`heat`/`<id đoạn>` dưới `live/segments`; bản đồ nhiệt 2D/officer (`/officer/heat`) cần đọc đúng các khoá này khi nối web.
- **Bộ đệm dead-letter/metrics trong bộ nhớ:** dead-letter chưa lưu bền (giữ như M2-STATION); nếu ghi RTDB lỗi liên tục, bộ đệm metrics chỉ giữ giá trị mới nhất theo khoá (không phình vô hạn) và bỏ qua khi ngoại tuyến (đếm `metricsSkipped`).
- **Client cũ trong cache trình duyệt:** các tệp `index.html`/module vẫn dùng query `?v=32a`; trang đã cache bản cũ có thể cần reload cứng hoặc bump query ở lát có phạm vi HTML.
- **Lỗi 401/403 trên `/api/station/events`:** xử lý như lỗi tạm thời (thử lại có backoff) thay vì đưa dead-letter; nếu token/role hỏng lâu dài, hàng đợi giữ bản ghi và thử lại mỗi 30 s (không mất dữ liệu).
