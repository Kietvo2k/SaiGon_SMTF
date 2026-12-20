# M2-STATION — Trạng thái

Nhánh: `plan12/m2-station`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2 (lần chạy `npm run check` đầu tiên xanh toàn bộ; sau lần kiểm có chỉnh 2 dòng nội bộ trong `createBatchQueue32` — flush nốt các lô còn lại và không đếm trùng bản ghi dead-letter là "đã gửi" — rồi chạy lại các ca trạm + hash 31A + drift, không đổi hành vi sim/luật). Commit cục bộ, chưa push.

## Ghi chú phạm vi trước khi sửa

Ngoài các tệp đã nêu trong `BRIEF.md`, lát thêm các tệp sau (ghi lý do trước khi tạo/sửa):

- `outputs/hcmc-poc/vendor/transport-v2-32.js` + `scripts/build-transport-esm.mjs` (mới): trang 3D không bundler không import trực tiếp được `shared/transport/*.ts` (TypeScript + gói `firebase` modular). Theo mục "Phạm vi ghi" của brief (cho phép script build ESM và cầu nối), script sinh một bản ESM gói sẵn `shared/transport` + Firebase SDK vào `vendor/`; `transport-bridge-32.js` nạp bản này trong trình duyệt, còn Node nạp trực tiếp `shared/transport` để test. Bản bundle 780.620 byte, sinh bằng esbuild 0.28.2, tái tạo bằng `node scripts/build-transport-esm.mjs`.
- `outputs/hcmc-poc/test/station-client-32.test.mjs`: gỡ assertion vào tài khoản trạm hardcode (`STATION_LOGIN_32`) và thêm 7 ca cho client v2 (bridge/ngoại tuyến, gom lô, lease hai tab, UI "Đang xem"/"Nhận quyền trạm", lệnh/ack/quá 10 giây, router `{type, payload}`, không còn hardcode); giữ nguyên các ca REST/WS cũ qua `createTransport32` (legacy).
- `outputs/hcmc-poc/test/station-queue-32-batch.test.mjs`, `outputs/hcmc-poc/test/station-budget-32.test.mjs` (mới): test Node cho gom lô/thử lại/không trùng và ngân sách 30 phút theo "Lượt Haiku" của brief; chạy trong `SIM-REGRESSION` (không emulator, không skip).
- `firebase.station-test.json` (mới): cấu hình emulator riêng của lát theo chỉ đạo điều phối (Auth 9299, Firestore 8380, Database 9300, hub 4700, logging 4800, UI tắt cổng 4431), không dùng cổng mặc định của gate khác.
- `tasks/M2-STATION/test/station-emulator.test.mjs` (mới): test tích hợp trên emulator (cán bộ gửi lệnh → trạm ack → `pending → applied`), chạy thủ công vì cần emulator; không đặt trong `outputs/hcmc-poc/test` để `SIM-REGRESSION` không có ca skip.

## Tệp đã đổi

- `outputs/hcmc-poc/station-queue-32.js`:
  - Giữ nguyên `createQueue32` (FIFO IndexedDB), `createMemoryStore32`, `createIndexedDbStore32`.
  - Thêm `createBatchQueue32`: gom lô tối đa `BATCH_MAX_RECORDS = 20` hoặc `BATCH_MAX_AGE_MS = 2000` ms; tuần tự một lô bay tại một thời điểm; khoá nhận diện (`keyOf`) chế độ `drop` (không gửi trùng) hoặc `replace` (giữ bản mới nhất cho metrics/số liệu đoạn/khung); gửi lỗi trả bản ghi về đầu hàng đợi đúng thứ tự, thử lại backoff 1 → 30 s; lỗi vĩnh viễn (4xx trừ 401/403/408/409/429) vào dead-letter; `pause()/resume()` để chỉ ghi khi giữ lease; `flush()` gửi hết các lô đang chờ; `stats()`, `stop()`.
- `outputs/hcmc-poc/station-client-32.js`:
  - Bỏ `STATION_LOGIN_32` và tài khoản trạm hardcode; `loginStation32` đăng nhập Firebase Auth (emulator) kiểm custom claim `role === 'station'` (vẫn từ chối host ngoài loopback trước mọi việc). Token/mật khẩu không ghi vào thông báo lỗi.
  - `resolveApiBase32` uỷ quyền `resolveApiConfig32` của bridge; địa chỉ API lấy một chỗ từ `DEFAULT_API_BASE` (`catalog-gen.js` ← `shared/catalog/endpoints.json`).
  - Giữ `createTransport32` REST/WS cũ (legacy, cho test/hợp đồng cũ) và `startStationLoop32`, `vehiclePose32`, `buildSignalStates32`, v.v.
  - `createCommandRouter32` nhận cả `{event, data}` cũ lẫn `{type, payload}` của `commands/{id}`; thêm `signal_mode` (đổi chế độ đèn) và `signal_override`/`signal_phase`/`change_phase`/`set_phase` (ghi đè pha đèn); giữ nguyên kết quả `cmd.scenario`/`cmd.vms` cũ; `VMS_LINE_MAX_32 = VMS_TEXT_MAX` từ catalog.
  - Thêm `createStationClient32` trên TrafficTransport v2: gom lô vi phạm + số liệu đoạn + metrics + khung gửi bằng `transport.request({method:'POST', path:'/api/station/batch', body:{station_id,t,mode,violations,segments,metrics,frames}})`, tối đa 20 bản ghi/2 s; chỉ tab giữ lease (writer) mới gửi lô và ack, tab không giữ lease là viewer-only; mất lease → chuyển "Đang xem"; nhả lease khi `pagehide`; nghe `command.created`/`cmd.*`, đọc `commands/{id}` nếu thiếu payload, bỏ qua lệnh đã quá 10 giây hoặc đã kết thúc, áp dụng rồi `ackCommand(applied|rejected, {reason_code?, applied_t_sim?})`, ghi `commandLog` `pending → applied/rejected/expired`; hỗ trợ vòng đời gắn transport muộn (`attachTransport`) cho trang 3D dựng đồng bộ; chế độ `offline` dùng bản memory của transport với nhãn `Ngoại tuyến`.
  - Thêm `mountStationModeUi32`: gắn nhãn `Trạm: Đang ghi / Đang xem / Ngoại tuyến`, nút `Nhận quyền trạm` (hiện khi không giữ lease) và dòng trạng thái lệnh `#stationCommandStatus32` (`pending` → `applied`/`rejected`).
- `outputs/hcmc-poc/smart-app-32.js`:
  - `installStation32` mặc định `cameras`/`nodeMap` từ `catalog-gen.js` (`CAMERAS_32`, `NODE_MAP_32`), tạo `createStationClient32` + `mountStationModeUi32`, HUD và vòng trạm dùng client mới; async gọi `createStationTransport32`, rơi về transport memory offline nếu lỗi, rồi `station.start()`; trả `{transport, station, perception, loop, hud, ui, ready}`.
  - Ngữ cảnh lệnh đọc muộn (`ctx` getters) để lệnh `scenario`/`vms`/đổi pha dùng các module gắn sau (scenarios, vms, controller).
  - `installScenarios32` không đăng ký listener `onCommand` cũ khi transport tự định tuyến lệnh (`handlesCommands32`) để tránh áp dụng hai lần.
  - Xuất lại `DEFAULT_API_BASE` từ `catalog-gen.js` (vẫn một nguồn cấu hình).
- `outputs/hcmc-poc/transport-bridge-32.js` (mới): `resolveApiConfig32`/`resolveStationConfig32` (URL `?api=`, `stationEmail/stationPassword`, `globalThis.__SMTF_STATION_AUTH__`, storage `smtf:station:auth`; tham số cổng emulator; mặc định emulator 127.0.0.1:9099/8180/9000 khớp `firebase.json`); `probeStationBackend32` thử `/api/health` + cổng Auth emulator; `createStationTransport32` tạo Firebase transport (xác minh role `station`) hoặc rơi về memory + nhãn `Ngoại tuyến`; `createOfflineRequestHandler32` nhận lô ghi ngoại tuyến; `readCommandFromTransport32` đọc RTDB `commands/{id}`; tải bundle ESM trong trình duyệt / TS trực tiếp trong Node.
- `scripts/build-transport-esm.mjs` (mới): đóng gói `shared/transport/index.ts` + helper `readRtdbPath32` bằng esbuild ra `outputs/hcmc-poc/vendor/transport-v2-32.js`.
- `outputs/hcmc-poc/vendor/transport-v2-32.js` (mới, sinh tự động, 780.620 byte).
- `outputs/hcmc-poc/test/station-client-32.test.mjs`: cập nhật import/assert bỏ hardcode; thêm các ca M2-STATION.
- `outputs/hcmc-poc/test/station-queue-32-batch.test.mjs` (mới): 7 ca gom lô/thử lại/không trùng/dead-letter.
- `outputs/hcmc-poc/test/station-budget-32.test.mjs` (mới): 1 ca ngân sách 30 phút quy đổi ngày.
- `tasks/M2-STATION/test/station-emulator.test.mjs` (mới): 1 ca tích hợp emulator (đăng nhập trạm role station, lease, tab hai "Đang xem", lệnh đổi pha `pending → applied`, lệnh lạ rejected).
- `firebase.station-test.json` (mới).
- `tasks/M2-STATION/brief.json`, `tasks/M2-STATION/STATUS.md`.

## Quyết định quan trọng

- **Cầu nối không bundler:** chọn bản ESM đóng gói sẵn (`vendor/transport-v2-32.js`, sinh bằng `scripts/build-transport-esm.mjs`) thay vì importmap Firebase/CDN rời: trang 3D giữ nguyên cơ chế import thuần + `?v=`, không thêm mạng ngoài origin, không đổi `index.html`/`webgpu-materials-24.html` (ngoài phạm vi). Node test nạp thẳng `shared/transport/index.ts`; nếu thiếu gói `firebase` thì rơi về `shared/transport/memory.ts`.
- **Cấu hình một chỗ:** API base vẫn là `shared/catalog/endpoints.json` → `catalog-gen.js:DEFAULT_API_BASE`; bridge là nơi duy nhất ghép cấu hình (API, emulator, tài khoản trạm). Không hardcode tài khoản/mật khẩu trạm trong mã sản phẩm; thông tin đăng nhập phải do người vận hành truyền (`?stationEmail=…&stationPassword=…`, `globalThis.__SMTF_STATION_AUTH__`, hoặc storage `smtf:station:auth`). Thiếu tài khoản trong chế độ online → chỉ đọc ("Đang xem"), không giữ lease.
- **Chế độ ngoại tuyến:** probe hỏi `/api/health` và cổng Auth emulator; thiếu emulator hoặc API, hoặc Firebase/đăng nhập lỗi → tạo `createMemoryTransport` với `requestHandler` nhận lô ghi, nhãn `Ngoại tuyến`; vòng sim/perception/HUD vẫn chạy. Probe dùng timeout 1,5 s để không treo khi cổng đóng.
- **Gom lô:** một hàng đợi lô duy nhất cho vi phạm (dedupe `drop` theo `violationKey32`), metrics/số liệu đoạn/khung (dedupe `replace` giữ bản mới nhất, khung theo từng camera); lô `POST /api/station/batch`; tối đa 20 bản ghi hoặc 2 giây; thử lại có backoff 1→2→…→30 s, giữ nguyên thứ tự, không gửi trùng; 4xx nghiệp vụ (trừ 401/403/408/409/429) đưa dead-letter để không lặp vô hạn. Khi viewer/không có lease hàng đợi tạm dừng nhưng giữ bản ghi.
- **Lệnh và ack:** chỉ writer xử lý và ack; lệnh quá 10 giây (`expires_at` hoặc `created_at + 10000`) bị bỏ qua, không ack; lệnh đã ở trạng thái cuối bị bỏ qua; trùng `command_id` không áp dụng/ack lần hai; áp dụng lỗi hoặc loại lạ → ack `rejected` kèm `reason_code` (`COMMAND_UNSUPPORTED`, `COMMAND_REJECTED`, hoặc lý do cụ thể); `applied` kèm `applied_t_sim`. Trạm đọc `commands/{id}` từ RTDB qua SDK (rules cho phép `auth != null` đọc `commands`) vì nhận sự kiện `command.created` chỉ có `command_id`/`type`.
- **Lease:** dùng `acquireStation()`/`releaseStation()` của TrafficTransport; trùng lease (tab hai cùng tài khoản khác `tab_id`, hoặc tài khoản khác) → `LEASE_CONFLICT` → viewer, hiện `Đang xem` + nút `Nhận quyền trạm`; `pagehide` gọi `releaseStation()` (kèm listener `onLeaseLost` của transport chuyển viewer); `stop()/dispose()` cũng nhả lease.
- **Hạn lệnh / API thiếu:** `api/` không có tuyến `POST /api/station/batch` (và không thuộc phạm vi lát này), ghi nhận theo brief: trạm gọi đúng hợp đồng lô qua `request`; khi API trả 404, hàng đợi đưa lô vào dead-letter thay vì lặp vô hạn. Cần một lát `api/` bổ sung tuyến nhận lô (hoặc chuyển trạm ghi thẳng Firestore/RTDB) để vi phạm online tới được kho.
- **Không đụng `shared/transport/`, `api/`, sim/luật/đèn:** bất biến hash 31A `c05ce91e` giữ nguyên.

## Kết quả lệnh kiểm

- `npm run agent:start M2-STATION`: in `READY M2-STATION · mã yêu cầu: M2-STATION · ca biên: Tab thứ hai không giữ lease chỉ đọc (hiện 'Đang xem' kèm nút 'Nhận quyền trạm'), không ghi lô và không ack; lệnh quá 10 giây bị bỏ qua; không có emulator hoặc API thì trạm chạy tiếp bằng transport memory với nhãn 'Ngoại tuyến'. · lệnh kiểm đầu tiên: …`; biên nhận `18fe7cc6ea5fab2971aa1672a48fd3f942a71145f6460f833e3544f423bdd5f6`.
- `npm run check` (exit 0):
  - `check-docs: 87 tệp .md, 150 link tương đối, 0 lỗi.`
  - `test:shared`: `tests 143`, `pass 136`, `fail 0`, `skipped 7` (7 ca emulator của M1-TRANSPORT skip có lý do).
  - `AGENT-PREFLIGHT Đạt đủ 7 ca.` · `GATE-META Đạt đủ 17 ca.` · `GATE-CROSS Đạt đủ 5 ca.` · **`SIM-REGRESSION Đạt đủ 324 ca.`** (gồm `hash cổ điển 31A không đổi (không truyền gì, sau 300 bước): c05ce91e`) · `WEB-TYPECHECK Lệnh hoàn tất.` · `WEB-TEST Đạt đủ 113 ca.` · `WEB-BUILD Lệnh hoàn tất.` · `RULES-TEST Đạt đủ 35 ca.` · `FIREBASE-RULES Đạt đủ 14 ca.` · `FUNCTIONS-TEST Đạt đủ 10 ca.` · `Báo cáo …\\report.json` (không có FAIL/BLOCKED).
- Sau chỉnh 2 dòng nội bộ `createBatchQueue32` (flush nốt lô còn lại, không đếm trùng bản ghi dead-letter): `node --test outputs/hcmc-poc/test/station-queue-32-batch.test.mjs station-budget-32.test.mjs station-client-32.test.mjs station-queue-32.test.mjs` → `tests 43, pass 43, fail 0`; `node --test outputs/hcmc-poc/test/sim-state-32.test.mjs` → `tests 5, pass 5` (có `hash cổ điển 31A … c05ce91e`); `shared/test/drift.test.mjs shared/test/catalog.test.mjs` → `tests 15, pass 15`.
- Test tích hợp emulator: `firebase emulators:exec --config firebase.station-test.json --project demo-smtf-station "node tasks/M2-STATION/test/station-emulator.test.mjs"` → `STATION-EMU-01` pass (`tests 1, pass 1, fail 0, skipped 0`), `Script exited successfully (code 0)`; emulator và API dev 8910 đã tắt sau khi chạy.
- Kiểm grep nghiệm thu trong 3 tệp `station-client-32.js`, `smart-app-32.js`, `station-queue-32.js`: không còn `STATION_LOGIN_32`, `SaiGon@2026`, `station-3d`, `DEFAULT_API_32`, `backend/app/seed`, `SCENARIO_PLATES_32`, `BLOCK_HX_NODE_32`, `RESTRICTED_NODE_IDS_32`, khai báo `VMS_IDS` (`GREP-CLEAN`).
- Emulator/API đã tắt; không chạm service Windows, không chạm project Firebase thật.

## Trạng thái

`ready`. Không push, không merge, không đổi nhánh.

## Rủi ro còn lại

- **Thiếu tuyến API nhận lô trạm** (`api/` ngoài phạm vi): online mode gọi `POST /api/station/batch` sẽ nhận 404 từ Function hiện có và lô vào dead-letter; offline/memory nhận bản ghi bình thường. Cần bổ sung tuyến lô (hoặc cơ chế ghi trực tiếp Firestore/RTDB) ở lát `api/`/`M5-*` trước khi demo online có vi phạm thật.
- **Ngân sách Vercel Function với HUD gửi metrics mỗi 5 s:** test ngân sách theo kịch bản nén 6 mốc/30 phút (như QUOTA-01) cho 288 lượt ghi Firestore và 288 lượt Function/ngày, đạt ngân sách; nếu đếm từng lô metrics mỗi 5 s liên tục thì sẽ vượt 3.000 lượt Function/ngày. Cần giãn nhịp gửi metrics hoặc ghi KPI trực tiếp RTDB ở lát sau.
- **Hàng đợi lô trong bộ nhớ:** chưa nối IndexedDB cho `createBatchQueue32`; tải lại trang khi đang ngoại tuyến sẽ mất các bản ghi chưa gửi (hàng đợi FIFO `createQueue32` cũ vẫn còn nhưng không dùng trong luồng mới).
- **Tài khoản trạm phải cấp ngoài:** không có tài khoản mặc định; mở 3D online không kèm `stationEmail/stationPassword` (hoặc `__SMTF_STATION_AUTH__`) sẽ chỉ đọc "Đang xem" và không giữ lease.
- **Bản bundle ESM cần sinh lại khi `shared/transport` đổi:** nhớ chạy `node scripts/build-transport-esm.mjs` sau khi sửa `shared/transport`.
