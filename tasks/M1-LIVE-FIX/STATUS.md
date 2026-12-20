# M1-LIVE-FIX — Trạng thái

Nhánh: `plan12/m1-live-fix`. Ngày: 2026-12-20. Vòng sửa: 0/2 (lần kiểm đầy đủ cuối cùng xanh, chưa dùng vòng sửa nào). Commit cục bộ, chưa push, chưa merge, không đổi nhánh.

## Ghi chú phạm vi trước khi sửa

- `tasks/M1-LIVE-FIX/brief.json` (mới): tạo từ template. `PLAN-2026-12.md` chưa có mã lát `M1-LIVE-FIX`, nên theo tiền lệ `M1-RULES-FIX` dùng `requirements: ["M1-TRANSPORT", "M1-FUNCTIONS"]`; không sửa `PLAN-2026-12.md`. `writablePaths` liệt kê đích danh các tệp `shared/test/transport-*.test.mjs` và `outputs/hcmc-poc/test/station-*.test.mjs` (preflight không nhận ký tự `*`).
- `firebase.livefix-test.json` (mới, ngoài danh sách "Phạm vi ghi" gốc của `BRIEF.md`): theo chỉ đạo điều phối, sao `firebase.quota-test.json` với cổng riêng Auth 9699, Firestore 8780, Database 9700, hub 5500, logging 5600 (UI tắt 5650) để chạy emulator không tranh cổng với agent song song. Ghi lý do ở đây trước khi tạo; giữ trong commit của lát như tiền lệ `firebase.quota-test.json` (M1-QUOTA).
- `vercel.json` (ngoài "Phạm vi ghi" gốc của `BRIEF.md`): việc 4 yêu cầu "cron hằng ngày, cùng một route `GET /api/live/reconcile` cho admin"; Vercel chỉ gọi cron đã khai báo trong `vercel.json`. Chỉ thêm một mục cron `{ "path": "/api/live/reconcile", "schedule": "15 3 * * *" }`, giữ nguyên mục `/api/cron/cleanup` hiện có. Ghi lý do trước khi sửa.
- Không sửa `scripts/hardtest/` (M5-GATE chạy song song). Không đụng project Firebase thật, chỉ emulator cổng riêng. Không đổi service Windows. Không mở server tĩnh 3D. `node_modules` của worktree là junction cục bộ tới `F:/File/FileLapTrinhF/SaiGon_SMTF/node_modules`, không commit.

## Tệp đã đổi

- `shared/transport/live.ts`:
  - `buildLiveEventSummary` chỉ còn danh sách trắng `seq`, `type`, `code`, `node` (nhận `node_id` hoặc `node`), `at`; `id` chỉ có mặt khi khớp mẫu `VIO-...` (`LIVE_EVENT_ID_PATTERN`), bỏ hẳn uid/id cán bộ/id lệnh; bỏ biển số/hồ sơ.
  - `normalizeLiveSummary` không ép số âm về 0: giữ giá trị (kể cả `last_seq` âm), log cảnh báo và trả `dirty: true`; thêm `dirty` vào `LiveSummary`/`emptyLiveSummary`.
  - `liveSummaryDelta` dùng đúng `fineAmountOf`/`licensePointsUsed` (và các trạng thái vòng đời) từ `shared/rules`, không tự đọc `fine_vnd`/`points_deducted`; xử lý đúng `points_deducted = 0`, thiếu trường, `amount_vnd`.
  - Thêm hằng `STATION_VIOLATION_ID_PATTERN = /^VIO-[A-Za-z0-9_-]{6,80}$/` dùng chung cho server và client.
- `server/lib/live.ts`:
  - `readLiveBaseline` chuyển hẳn sang `count()`/`sum()` (8 count theo trạng thái + 7 sum tiền/điểm + 1 đọc seq cuối, hằng 16 lượt đọc, không quét danh sách vi phạm); điểm GPLX dùng đúng ngữ nghĩa `licensePointsUsed` (ưu tiên `points_deducted`, kể cả 0, thiếu trường thì dùng `points`).
  - Thêm `rebuildLiveSummary` (ghi đè `live/summary`, xoá `dirty`) và `markLiveSummaryDirty` (bật `live/summary/dirty = true`).
  - Thêm `syncLiveAfterCommit` bọc publish `live/events` + increment `live/summary` sau commit trong `try`; lỗi thì log và đánh dấu dirty, không ném lỗi/không trả 500.
  - `applyDeltaToSummary` không ép số âm về 0 nữa; giữ `publishLiveEvents`/`readLiveFeed`.
- `server/lib/events.ts`: `liveSummaryOf` không rơi về `target_id` (tránh uid cán bộ/id lệnh), chỉ đặt `id` khi có `live.id` (sau đó `buildLiveEventSummary` vẫn kiểm mẫu VIO).
- `server/routes/officers.ts`: bỏ uid khỏi `live` của sự kiện `officer.registered`/`officer.approved` và khỏi item publish `live/events`; đồng bộ sau commit qua `syncLiveAfterCommit`.
- `server/routes/station.ts`:
  - `parseItem`/`sanitizeViolation` bắt lỗi từng bản ghi, mọi lỗi kiểm tra trả 422 kèm `detail.index`, `detail.field`, `detail.message`.
  - Chỉ nhận `violation.id` khớp `^VIO-[A-Za-z0-9_-]{6,80}$`.
  - Đồng bộ `live/events` + `live/summary` sau commit qua `syncLiveAfterCommit`.
- `server/routes/violations.ts`, `payments.ts`, `complaints.ts`, `commands.ts`: thay publish/increment sau commit bằng `syncLiveAfterCommit` (lỗi RTDB chỉ log + dirty, route vẫn 200 khi Firestore đã commit); bỏ id cán bộ/lệnh khỏi tóm tắt công khai.
- `server/routes/live.ts`: thêm `reconcileLive` (`GET /api/live/reconcile`), xác thực bằng `CRON_SECRET`/`SMTF_CRON_SECRET` hoặc ID token admin, dựng lại summary bằng `rebuildLiveSummary` (count/sum, không quét toàn bộ).
- `server/routes/cron.ts`: đổi `authorizeCleanup` thành `authorizeCronOrAdmin` dùng chung cho cron cleanup và reconcile.
- `server/router.ts`: thêm tuyến `GET /api/live/reconcile` (cùng `/api/v1/live/reconcile` nhờ chuẩn hoá path), giữ `GET /api/live`.
- `vercel.json`: thêm cron hằng ngày `/api/live/reconcile` (`15 3 * * *`), giữ `/api/cron/cleanup`.
- `firebase/firestore.rules`: bỏ quyền `station` tạo trực tiếp `violations` (chuyển sang `allow write: if false`, bỏ `validViolationCreate`); mọi vi phạm đi qua Function.
- `shared/transport/firebase.ts`:
  - Người xem ẩn danh `snapshot()` cold path (thiếu `live/summary`) gọi `GET /api/live` thay vì `count()`/`sum()` Firestore; 0 lượt đọc Firestore; khi có summary vẫn đọc RTDB 1 lượt.
  - Subscribe RTDB có bộ đệm sắp xếp theo `seq`: sự kiện đến lệch thứ tự (`seq > con trỏ + 1`) được giữ, phát theo thứ tự khi đủ, chờ tối đa `resyncDelayMs` (mặc định 2 s) rồi resync; không mất/không lặp.
  - Bỏ logic coi `previous > maxSeq` là reset trong `applySnapshotSeq`: con trỏ seq chỉ tiến, không tua ngược; dọn buffer/timer khi huỷ subscribe/dispose.
- `shared/transport/memory.ts`: cùng bộ đệm thứ tự + chờ tối đa `resyncDelayMs` (mặc định 2 s) cho sự kiện realtime, bỏ logic reset `previous > maxSeq`, dọn timer khi huỷ.
- `outputs/hcmc-poc/station-client-32.js`:
  - `VIOLATION_ID_PATTERN_32 = /^VIO-[A-Za-z0-9_-]{6,80}$/`; `violationIdOf32` sinh `VIO-<hash>` từ `(khoá nhận diện, thời điểm sim t_sim/t_ms/ms/step, bộ đếm phiên trạm)`; thêm `nextStationSession32`, mỗi `createStationClient32` một `sessionId`; giữ id hợp lệ `VIO-...` đã cấp.
  - `violationErrorIndex32` đọc `detail.index` (cùng `body.error.detail.index`/`error.index` dự phòng), bỏ dò chữ trong message; `sendBatch32` chỉ dead-letter đúng bản ghi lỗi rồi gửi lại phần còn tốt.
  - Khoá chống trùng trong hàng đợi của `sendViolation` dùng chính `body.id` (cùng bản ghi gửi lại vẫn bị bỏ; cùng xe/nút khác thời điểm sim là hai vi phạm khác nhau).
- `outputs/hcmc-poc/vendor/transport-v2-32.js`: sinh lại bằng `node scripts/build-transport-esm.mjs` sau thay đổi `shared/transport` (798.896 byte), khớp `--check` theo byte.
- Test:
  - `server/test/functions.test.mjs`: cập nhật id trạm sang `VIO-...`; thêm ca 422 `detail.index`/`detail.field` cho mọi lỗi kiểm tra + id sai mẫu; ca tích hợp gọi **dev API thật trên emulator** (cổng 8940–8949) với station-client chỉ dead-letter bản ghi hỏng và gửi lại phần tốt (không mock thông điệp lỗi); ca quét mọi loại sự kiện công khai trên `live/events` và `GET /api/live` không lộ uid/biển số/tên/số điện thoại; ca `GET /api/live/reconcile` (401/403/200 admin + CRON_SECRET, count/sum không quét toàn bộ, xoá dirty, khớp bộ đếm shared/rules); đổi dải cổng dev API sang 8940–8949.
  - `firebase/test/rules.test.mjs`: trạm ghi thẳng `violations` bị từ chối; không client nào tạo/sửa trực tiếp.
  - `shared/test/transport-live.test.mjs`: ca `buildLiveEventSummary` whitelist + loại uid/id lạ + nhận `node_id`; ca `normalizeLiveSummary` giữ số âm, log cảnh báo, `dirty`; ca `liveSummaryDelta` khớp `shared/rules` với `points_deducted = 0`, thiếu trường, `amount_vnd`.
  - `shared/test/transport-memory.test.mjs`: ca đảo thứ tự seq 6 trước 5 không mất/không lặp; ca snapshot seq nhỏ hơn mốc đã lưu không reset.
  - `shared/test/transport-firebase.test.mjs`: ca subscribe RTDB đảo thứ tự seq 6 trước 5 phát `[5, 6]` không mất/lặp; ca snapshot seq nhỏ không reset; ca người xem ẩn danh cold path gọi `/api/live`, 0 lượt đọc Firestore; cập nhật seed id VIO-...
  - `shared/test/transport-quota.test.mjs`: ca QUOTA-01 người xem ẩn danh 0 lượt đọc Firestore kể cả cold path; ca 5 và 20 người xem cùng số lượt đọc Firestore (0).
  - `outputs/hcmc-poc/test/station-link-32.test.mjs`: cập nhật mẫu id VIO-, ca cùng xe/nút khác thời điểm sim khác id và khác phiên trạm, ca 422 đọc `detail.index` từ server thật (không mock message).
- `firebase.livefix-test.json`, `tasks/M1-LIVE-FIX/brief.json`, `tasks/M1-LIVE-FIX/STATUS.md`.

## Quyết định quan trọng

- **Không lộ uid/id lạ công khai:** `buildLiveEventSummary` chỉ có id khi khớp `VIO-...`; khi không khớp thì bỏ hẳn khoá `id` (không ghi chuỗi rỗng). `liveSummaryOf` không rơi về `target_id`; sự kiện cán bộ/lệnh bỏ id ở cả `live` lẫn item publish.
- **422 theo bản ghi:** server trả `detail.index` + `detail.field` cho mọi lỗi kiểm tra trong `rawList.map`; client đọc `detail.index` thay cho dò message tiếng Việt; test tích hợp dùng dev API thật trên emulator.
- **Đối soát summary:** mọi publish/increment sau commit đi qua `syncLiveAfterCommit` (bắt lỗi, log, đặt `live/summary/dirty = true`, không trả 500); cron/admin `GET /api/live/reconcile` dựng lại summary bằng `count()`/`sum()` hằng 16 lượt đọc, không quét danh sách vi phạm; `readLiveBaseline` dùng cùng cách; `normalizeLiveSummary` giữ số âm + cảnh báo + `dirty`.
- **Điểm GPLX ở baseline:** dùng 4 sum (`points_deducted` với `>= 0`, `points` với `>= 0`, `points` với `< 0`, `points` toàn bộ) để tái tạo đúng `licensePointsUsed` (ưu tiên `points_deducted` kể cả 0, kẹp âm 0, thiếu trường rơi về `points`) mà không tải tài liệu.
- **Thứ tự sự kiện:** listener realtime giữ đệm theo `seq`, phát liên tục khi đủ, chờ tối đa 2 s rồi resync (bỏ qua khoảng trống nếu vòng đệm không còn sự kiện thiếu); bỏ reset `previous > maxSeq` ở cả bản Firebase và bộ nhớ; danh sách resync/poll vẫn phát trực tiếp theo thứ tự để không phá nhịp poll lần đầu.
- **Người xem ẩn danh:** nhận diện qua `credentials.anonymous` hoặc `isAnonymous`; cold path gọi `GET /api/live` không gọi `count()`/`sum()`; test 5 và 20 người xem cùng 0 lượt đọc Firestore.
- **Id vi phạm:** khoá băm gồm `(vehicle_id|node_id|cycle_id|code, thời điểm sim, bộ đếm phiên trạm)`; queue dedup dùng `body.id`; server chỉ nhận `^VIO-[A-Za-z0-9_-]{6,80}$`.

## Kết quả lệnh kiểm

- `npm run agent:start M1-LIVE-FIX`: `READY M1-LIVE-FIX · mã yêu cầu: M1-TRANSPORT, M1-FUNCTIONS · ca biên: GET /api/live và live/events không lộ uid/biển số/tên/SĐT; 422 trả detail.index của đúng bản ghi hỏng và client chỉ đưa bản ghi đó vào dead-letter; người xem ẩn danh không phát sinh lượt đọc Firestore kể cả khi live/summary thiếu. · lệnh kiểm đầu tiên: npm run test:shared`; biên nhận `8e7f9d3f1d3273991c8f0138c4d71126376bd3b57ffa73c6a9ffd427042caa50`.
- `npm run test:shared`: `tests 161`, `pass 146`, `fail 0`, `skipped 15` (15 ca emulator tự skip khi không có env emulator).
- `npm run test:transport`: `tests 11`, `pass 11`, `fail 0`, `skipped 0` (nhánh đảo thứ tự seq 6 trước 5 và snapshot seq nhỏ không reset xanh).
- Test functions trên emulator (tương đương `npm run test:functions` nhưng dùng cấu hình cổng riêng để không tranh cổng): `firebase emulators:exec --config firebase.livefix-test.json --project demo-smtf "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-reporter=tap server/test/functions.test.mjs"` → `# tests 22`, `# pass 22`, `# fail 0` (gồm 16, 19, 20, 21, 22 mới).
- Test transport Firebase trên emulator (tương đương `npm run test:transport:emu`, truyền `SMTF_AUTH_PORT=9699 SMTF_FIRESTORE_PORT=8780 SMTF_RTDB_PORT=9700`): `firebase emulators:exec --config firebase.livefix-test.json --project demo-smtf-transport "node --test --test-concurrency=1 shared/test/transport-firebase.test.mjs shared/test/transport-quota.test.mjs"` → `tests 15`, `pass 15`, `fail 0`. Dòng đo QUOTA-01: `{"scenario":"30 phút, 200 vi phạm qua 10 lô × 20, 20 người xem, 50 lượt vào ra, cron 1 lượt",...,"measured30Min":{"firestoreReads":520,"firestoreReadsTransport":260,"firestoreReadsFunction":260,"firestoreWrites":243,"firestoreWritesTransport":20,"firestoreWritesFunction":223,"functionCalls":11,"rtdbReads":14721,"rtdbWrites":33,"rtdbBytesDownloaded":3064506,"rtdbConnectionsPeak":21},"dailyDemo8h":{"firestoreReads":8320,"firestoreWrites":3888,"functionCalls":176,"rtdbDownloadBytes":49032096,"rtdbConnectionsPeak":21}}`; ca ẩn danh 5/20 người xem cùng 0 lượt đọc Firestore xanh.
- Test rules + seed trên emulator (tương đương `npm run emu:test`): `firebase emulators:exec --config firebase.livefix-test.json --project demo-smtf "node --test firebase/test/rules.test.mjs firebase/test/seed.test.mjs"` → `tests 16`, `pass 16`, `fail 0`.
- `npm run typecheck:api`: thoát 0, không lỗi.
- `node --test outputs/hcmc-poc/test/station-*.test.mjs`: `tests 56`, `pass 56`, `fail 0`.
- `node scripts/build-transport-esm.mjs --check`: `khớp .../outputs/hcmc-poc/vendor/transport-v2-32.js (798896 byte)`, thoát 0.
- `npm run check:docs`: `check-docs: 99 tệp .md, 157 link tương đối, 0 lỗi.`
- Test sim nặng chạy một lần ở cuối: `node --test outputs/hcmc-poc/test/sim-state-32.test.mjs` → `tests 5`, `pass 5`, `fail 0`, gồm `hash cổ điển 31A không đổi (không truyền gì, sau 300 bước): c05ce91e`.
- Đã kiểm không còn tiến trình lắng nghe trên các cổng riêng 9699/8780/9700/5500/5600/8940–8949 sau khi chạy.

## Trạng thái

`ready`.

## Rủi ro còn lại

- `vercel.json` và `firebase.livefix-test.json` nằm ngoài danh sách "Phạm vi ghi" gốc của `BRIEF.md`, đã ghi lý do trước khi sửa; nếu nhánh `M5-DEPLOY` cũng sửa mục `crons` của `vercel.json` thì khi gộp có thể cần gộp tay (giữ thêm cron `/api/live/reconcile`).
- Truy vấn baseline điểm GPLX dùng `status in ...` kết hợp `points_deducted >= 0 / < 0`; emulator chạy đúng, nếu Firestore production đòi composite index thì cần bổ sung index ở lát triển khai (không sửa `firebase/firestore.indexes.json` trong lát này vì ngoài phạm vi).
- Cron Vercel gọi `/api/live/reconcile` cần `CRON_SECRET` (hoặc `SMTF_CRON_SECRET`) đã cấu hình ở project như `/api/cron/cleanup`; nếu thiếu thì cron bị 401 như lát trước.
- Bộ đệm thứ tự chờ tối đa 2 s chỉ áp cho listener realtime (`onChildAdded`/`emit`); nhánh poll/resync phát danh sách đã sắp xếp trực tiếp (có thể bỏ qua khoảng trống đầu kỳ khi vòng đệm đã cắt).
- Gói `vendor/transport-v2-32.js` tăng từ 782.839 lên 798.896 byte do `shared/transport/live.ts` kéo thêm dữ liệu luật phạt từ `shared/rules` cho `fineAmountOf`/`licensePointsUsed`; vẫn trong ngân sách gói tĩnh 80 MB.
- Chưa có kiểm trình duyệt (browser QA) cho luồng trạm/người xem trong lát này; các kiểm chứng là unit, emulator và dev API thật.
