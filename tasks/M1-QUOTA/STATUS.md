# M1-QUOTA — Trạng thái

Nhánh: `plan12/m1-quota`. Ngày: 2026-12-20. Vòng sửa: 0/2 (xanh ngay lần kiểm đầy đủ đầu tiên, chưa dùng vòng sửa nào). Commit cục bộ, chưa push, không merge, không đổi nhánh.

## Ghi chú phạm vi

- `firebase.quota-test.json` (mới): ngoài danh sách "Phạm vi ghi" gốc của `BRIEF.md` nhưng do chỉ đạo điều phối yêu cầu sao `firebase.harden-test.json` với cổng riêng (Auth 9499, Firestore 8580, Database 9500, hub 5100, logging 5200, UI tắt 5150) để chạy emulator không tranh cổng với agent song song; đã ghi vào `tasks/M1-QUOTA/brief.json` `writablePaths` và giữ trong commit của lát như tiền lệ `firebase.harden-test.json` của M1-HARDEN.
- `tasks/M1-QUOTA/brief.json`: tạo từ template; `writablePaths` liệt kê đích danh các tệp `shared/test/transport-*.test.mjs` (preflight không nhận ký tự `*`) và thêm `firebase.quota-test.json`. `PLAN-2026-12.md` là tài liệu bắt buộc trong biên nhận preflight nhưng brief của lát yêu cầu cập nhật §3 và §5 nên băm tài liệu này sẽ khác biên nhận ban đầu.
- `PLAN-2026-12.md`: chỉ cập nhật §3 (bảng ngân sách + quy tắc `shared/transport/budget.ts`, quy đổi ×16) và §5 (đồng bộ `live/events`, `live/summary`, ghi theo lô, `GET /api/live`); đồng thời thêm một dòng lát `M1-QUOTA` ở §9 để preflight nhận mã yêu cầu (đã commit riêng trước khi preflight).
- Không sửa `outputs/hcmc-poc/` (M2-STATION-LINK chạy song song); không chạy test sim 3D; không đụng project Firebase thật; không đổi service Windows. Mọi emulator tự mở bằng `firebase emulators:exec --config firebase.quota-test.json` và đã tự tắt.

## Tệp đã đổi

- `shared/transport/budget.ts` (mới): một nguồn hằng số ngân sách — `DEMO_DAY_HOURS=8`, `QUOTA_MEASUREMENT_MINUTES=30`, `DEMO_DAY_WINDOWS=16`, `DEMO_VIEWERS=20`, `DEMO_VIEW_SESSIONS=50`, `LIVE_EVENTS_LIMIT=200`, `LIVE_PUBLIC_EVENTS=50`, `LIVE_POLL_MS=10_000`, `RTDB_MAX_CONNECTIONS=100`, `QUOTA_BUDGET`/`BUDGET` (đọc 30.000, ghi 8.000, Function 3.000, RTDB 100 kết nối, tải 300 MB/ngày, lưu Firestore 200 MB, gói tĩnh 80 MB) và `dailyFrom30Min()`.
- `shared/transport/live.ts` (mới): kiểu `LiveEventSummary` (chỉ id, seq, type, code, node, at), `LiveSummary`, `buildLiveEventSummary()` loại bỏ biển số/hồ sơ, `liveEventList()`, `normalizeLiveSummary()`, `countersFromLiveSummary()`, `liveSummaryDelta()` / `mergeLiveSummaryDeltas()` theo đúng cờ trạng thái của `shared/catalog/violation-lifecycle.json`.
- `shared/transport/types.ts`: thêm `rtdbBytesDownloaded`, `rtdbConnectionsPeak` vào `TransportMetrics`; thêm `ListQueryInput`, `ListPage` và `list()` vào `TrafficTransport`.
- `shared/transport/firebase.ts`:
  - `snapshot()` đọc `live/summary` từ RTDB (cùng các `live/*` hiện có); khi có summary thì **0 lượt đọc Firestore**, chỉ rơi về `count()`/`sum()` Firestore (13 lượt) khi summary thiếu hoặc lỗi quyền; `maxSeq` lấy từ `summary.last_seq`.
  - `subscribe()` nghe RTDB `live/events` bằng `onChildAdded` thay cho listener Firestore `events`; resync theo `seq` trong vòng đệm N=200; khoảng hở `maxSeq - cursor > 200` gọi `snapshot()` một lần rồi phát phần còn lại; mặc định không có `sinceSeq`/mốc lưu thì bắt đầu từ `seq` cuối; topic filter giữ nguyên; lưu seq vào bộ nhớ/sessionStorage.
  - Chế độ `?lite=1` (đọc `location.search`, hoặc `config.lite`, `config.urlSearch`) và khi RTDB từ chối kết nối (lỗi listener hoặc quá `rtdbConnectTimeoutMs`, mặc định 2000 ms) tự chuyển sang poll `GET /api/live` mỗi 10 giây; `snapshot()` ở chế độ lite cũng lấy summary/last_seq từ `GET /api/live` và không mở RTDB/Firestore.
  - `list()` đọc Firestore cho cán bộ/công dân đã đăng nhập: `where`, `orderBy`, `limit` mặc định 20 tối đa 100, con trỏ `startAfter` + `nextCursor`/`hasMore` (mặc định `occurred_at` cho vi phạm, `created_at` cho hồ sơ khác, `seq` cho events; dùng đúng index sẵn có).
  - Đếm `rtdbReads/rtdbWrites/rtdbBytesDownloaded/rtdbConnectionsPeak`; đếm kết nối đồng thời dùng `WeakMap` theo object `metrics` để nhiều transport dùng chung `metrics` (kịch bản quota) vẫn cộng đúng đỉnh.
- `shared/transport/memory.ts`: cùng ngữ nghĩa vòng đệm N=200, hở quá N gọi `snapshot()` một lần, chế độ `lite` poll `GET /api/live` qua `requestHandler`, `list()` phân trang trong bộ nhớ, metrics mới.
- `server/lib/live.ts` (mới): đẩy `live/events` bằng transaction (khoá theo `seq`, cắt còn 200 mục cuối), khởi tạo `live/summary` một lần từ Firestore (8 `count()` + 3 `sum('fine_vnd')` + đọc đúng điểm GPLX theo `shared/rules/penalty.ts` + `seq` cuối) rồi cập nhật bằng `ServerValue.increment` cho `byStatus/<trạng thái>`, `totalAmount`, `dueAmount`, `paidAmount`, `licensePointsUsed`; `last_seq` cập nhật Monotonic bằng transaction; đọc feed `summary` + sự kiện cho `/api/live`.
- `server/lib/events.ts`: `events` ghi **một tài liệu mỗi lô** (`{ seq, seq_max, count, events: [≤20 mục], created_at }`, id là seq đầu pad 4), `counters/events` ghi một lần mỗi lô; `writeEventsInTransaction()` cho cả lô, wrapper `writeEventInTransaction()` cho lệnh đơn; `liveSummaryOf()` dựng tóm tắt công khai từ sự kiện; `prepareEventCounter()` đọc đúng `seq_max` của tài liệu lô.
- `server/lib/metrics.ts`: thêm `rtdbReads`, `rtdbWrites`, `rtdbBytesDownloaded` vào `firestoreOps` và các hàm cộng tương ứng.
- `server/routes/station.ts`: ghi `seq` vào chính tài liệu vi phạm, một tài liệu `events` cho cả lô ≤20, một lần ghi `counters/events`, sau commit đẩy tóm tắt `live/events` (không biển số) và tăng `live/summary` theo delta; gọi `ensureLiveSummary()` trước transaction để số nền phản ánh trạng thái trước lô.
- `server/routes/violations.ts`, `complaints.ts`, `payments.ts`: ghi `seq` vào tài liệu vi phạm, publish `live/events` (id vi phạm, mã, nút, không biển số), áp delta bộ đếm/tổng tiền/điểm GPLX vào `live/summary`; `ensureLiveSummary()` trước transaction.
- `server/routes/commands.ts`, `officers.ts`: publish sự kiện tương ứng (`command.created`, `command.updated`, `officer.registered`, `officer.approved`) vào `live/events` và cập nhật `last_seq` để trạm/người xem nhận qua RTDB.
- `server/routes/live.ts` (mới) + `server/router.ts`: `GET /api/live` công khai trả `{ summary, events: 50 sự kiện cuối, last_seq }` với header `Cache-Control: s-maxage=5, stale-while-revalidate=25`.
- `firebase/database.rules.json`: `live/events` và `live/summary` chỉ Function (admin SDK) ghi (`.write: false`), mọi người kể cả chưa đăng nhập đọc được; `live/segments` ai cũng đọc, trạm đang giữ `station/lease` ghi được; các nhánh `live/junctions|kpi|cameras|station|simulation|routes` vẫn chỉ trạm giữ lease ghi, đọc sau đăng nhập; nhánh lạ không còn được lease ghi bừa.
- `firebase/firestore.rules`: cho phép trường `seq` (int > 0) trong `validViolationCreate`; quyền client trên `events` vẫn chỉ đọc.
- Test: `server/test/functions.test.mjs` (cập nhật flatten sự kiện theo lô, thêm kiểm lô 1 tài liệu/mảng 3 mục, `seq` trên vi phạm, `live/events` không biển số, `live/summary` khớp Firestore qua tạo/xác nhận/thông báo/nộp, `GET /api/live` header + 50 sự kiện, cổng dev API 8930–8939), `firebase/test/rules.test.mjs` (thêm ca rules `live/events|summary|segments`), `shared/test/transport-firebase.test.mjs` (subscribe RTDB, hở quá 200 gọi snapshot một lần, chế độ summary 0 Firestore, list phân trang cán bộ/công dân), `shared/test/transport-quota.test.mjs` (viết lại QUOTA-01 theo kịch bản mới + quy đổi ×16, đọc ngân sách từ `budget.ts`), `shared/test/transport-live.test.mjs` (mới: tóm tắt không PII, delta bộ đếm, lite bộ nhớ/Firebase, `?lite=1`, RTDB từ chối kết nối chuyển poll).
- `docs/agent/PLAN-2026-12.md`: §3 và §5 cập nhật theo thiết kế mới; §9 thêm dòng `M1-QUOTA` cho preflight.
- `firebase.quota-test.json`: cấu hình emulator cổng riêng của lát.
- `tasks/M1-QUOTA/brief.json`, `tasks/M1-QUOTA/STATUS.md`.

## Quyết định quan trọng

- **Giữ `events` làm nhật ký kiểm toán nhưng ghi một tài liệu mỗi lô** (mảng `events` ≤20 mục, `seq` đầu/cuối, `count`), thay vì bỏ hẳn: giữ được audit cho mọi thay đổi (kể cả lệnh/cán bộ) mà mỗi lô 20 vi phạm chỉ tốn 20 ghi vi phạm + 1 ghi `events` + 1 ghi bộ đếm = 22 thay vì 41; `seq` vẫn ghi kèm vào tài liệu vi phạm. Kết quả đo: 30 phút chỉ 243 ghi Firestore.
- **`live/summary` khởi tạo một lần rồi tăng bằng `ServerValue.increment`**: lần ghi đầu sau khi seed đọc số nền Firestore (count/sum + đọc đúng `licensePointsUsed` theo `shared/rules`) để bộ đếm khớp `shared/rules/counters`; các lần sau chỉ đọc 1 lần `live/summary` trên RTDB rồi `update()` các khoá `byStatus/<status>` và tổng tiền bằng increment; `last_seq` cập nhật bằng transaction monotonic. Điểm GPLX nền đọc tài liệu theo trạng thái có trừ điểm để ưu tiên `points_deducted` giống `summarizeCounters` (bằng `sum('points')` có thể lệch khi test ghi tay `points_deducted`).
- **`snapshot()` ưu tiên `live/summary` cho mọi vai trò, chỉ rơi về Firestore khi summary thiếu**: đáp ứng "count()/sum() chỉ dùng cho cán bộ hoặc khi thiếu"; người xem tốn 0 lượt đọc Firestore khi summary có.
- **Khoảng hở quá N=200** so theo `maxSeq - cursor > 200` (với `maxSeq = max(seq cuối vòng đệm, live/summary.last_seq)`); gọi `snapshot()` một lần, sau đó chỉ phát các mục trong vòng đệm có `seq` lớn hơn mốc snapshot để không mất/lặp.
- **Poll dự phòng**: `GET /api/live` là route công khai không cần token, `Cache-Control` đúng brief; client dùng khi `?lite=1`/`config.lite`, khi listener RTDB lỗi, hoặc khi lấy vòng đệm RTDB quá hạn chờ `rtdbConnectTimeoutMs` (mặc định 2000 ms, chỉnh được qua `resyncDelayMs`/`rtdbConnectTimeoutMs`). Ở lite, `snapshot()` lấy summary từ `/api/live` và trả mặc định catalog cho phần trạng thái sống, không mở kết nối RTDB/Firestore.
- **Danh sách Firestore cho cán bộ/công dân**: thêm `list()` trên transport với `limit` (mặc định 20, tối đa 100) và con trỏ `startAfter` + `nextCursor`/`hasMore`; mặc định sắp xếp theo `occurred_at` (vi phạm), `created_at` (hồ sơ khác), `seq` (events) để dùng index có sẵn; Security Rules vẫn quyết định phạm vi dữ liệu công dân (lọc theo biển liên kết).
- **Rules RTDB**: `live` không còn quyền ghi chung; khai báo từng nhánh có tên (`events`, `summary`, `segments`, `junctions`, `kpi`, `cameras`, `station`, `simulation`, `routes`) để `live/events` và `live/summary` khoá `.write: false` đúng nghĩa (không bị nhánh cha cấp quyền tràn xuống).

## Đo QUOTA-01 (30 phút → ngày demo 8 giờ, ×16)

Kịch bản: 30 phút, trạm 200 vi phạm qua 10 lô × 20, 20 người xem `snapshot()` + `subscribe()`, **50 lượt vào ra** (5 transport pool mở/đóng `subscribe` và `snapshot`), 20 phiên public ghi `sessions/{uid}`, 1 lượt cron dọn phiên.

| Chỉ số | Đo 30 phút | Quy đổi ngày 8 giờ (×16) | Ngân sách | Kết quả |
|---|---|---|---|---|
| Firestore đọc | 524 (transport 260, Function 264) | 8.384 | 30.000 | 27,9% |
| Firestore ghi | 243 (transport 20, Function 223) | 3.888 | 8.000 | 48,6% |
| Function | 11 lượt | 176 | 3.000 | 5,9% |
| RTDB đọc / ghi | 14.721 / 33 | — | không tính quota theo lượt | đo được |
| RTDB tải xuống | 3.062.980 byte (~2,92 MiB) | 49.007.680 byte (~46,74 MiB) | 300 MiB (314.572.800 byte) | 15,6% |
| RTDB kết nối đồng thời (đỉnh) | 21 | 21 | 100 | trong ngân sách |

So với số đo M1-HARDEN (30 phút: đọc 4.524, ghi 433, Function 11): đọc giảm 86% (chủ yếu bỏ 200 sự kiện × 20 người xem đọc lại Firestore), ghi giảm 44% (events một tài liệu mỗi lô thay mỗi sự kiện) dù thêm 50 lượt vào ra. Test QUOTA-01 đỏ nếu bất kỳ chỉ số quy đổi nào vượt ngân sách trong `shared/transport/budget.ts`.

## Kết quả lệnh kiểm

- `npm run agent:start M1-QUOTA`: `READY M1-QUOTA · mã yêu cầu: M1-QUOTA · ca biên: RTDB từ chối kết nối hoặc ?lite=1 thì client chuyển sang poll GET /api/live mỗi 10 giây; khoảng hở seq vượt N=200 thì gọi snapshot() một lần. · lệnh kiểm đầu tiên: npm run test:shared`; biên nhận `2a8bc459ad321eec5e75a39774d7b179d34e238b3b7010f100059a9e6e19e4a9`.
- `npm run typecheck:api`: `tsc -p api/tsconfig.json && tsc -p server/tsconfig.json` thoát 0, không lỗi.
- `npm run check:docs`: `check-docs: 95 tệp .md, 156 link tương đối, 0 lỗi.`
- `npm run test:shared`: `tests 154`, `pass 142`, `fail 0`, `skipped 12` (12 ca emulator skip có lý do khi không có biến môi trường emulator).
- `npm run test:transport`: `tests 9`, `pass 9`, `fail 0`, `skipped 0`.
- `npm run test:functions` tương đương (chạy `firebase emulators:exec --config firebase.quota-test.json --project demo-smtf "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-reporter=tap server/test/functions.test.mjs"`): `tests 18`, `pass 18`, `fail 0`, `duration_ms 31063`. Cổng dev API kiểm trong test dùng dải 8930–8939.
- `npm run test:transport:emu` tương đương (chạy `SMTF_AUTH_PORT=9499 SMTF_FIRESTORE_PORT=8580 SMTF_RTDB_PORT=9500 firebase emulators:exec --config firebase.quota-test.json --project demo-smtf-transport "node --test --test-concurrency=1 shared/test/transport-firebase.test.mjs shared/test/transport-quota.test.mjs"`): `tests 12`, `pass 12`, `fail 0`, `skipped 0`.
  - Dòng đo QUOTA-01: `QUOTA-01 {"scenario":"30 phút, 200 vi phạm qua 10 lô × 20, 20 người xem, 50 lượt vào ra, cron 1 lượt","measuredDirectly":true,"measurementMinutes":30,"demoDayHours":8,"conversionFactor":16,"measured30Min":{"firestoreReads":524,"firestoreReadsTransport":260,"firestoreReadsFunction":264,"firestoreWrites":243,"firestoreWritesTransport":20,"firestoreWritesFunction":223,"functionCalls":11,"rtdbReads":14721,"rtdbWrites":33,"rtdbBytesDownloaded":3062980,"rtdbConnectionsPeak":21},"dailyDemo8h":{"firestoreReads":8384,"firestoreWrites":3888,"functionCalls":176,"rtdbDownloadBytes":49007680,"rtdbConnectionsPeak":21},"budget":{"firestoreReadsPerDay":30000,"firestoreWritesPerDay":8000,"functionCallsPerDay":3000,"rtdbConnections":100,"rtdbDownloadBytesPerDay":314572800,"firestoreStorageBytes":209715200,"staticBundleBytes":83886080}}`.
- `npm run emu:test` tương đương (chạy `firebase emulators:exec --config firebase.quota-test.json --project demo-smtf "node --test --test-concurrency=1 firebase/test/rules.test.mjs firebase/test/seed.test.mjs"`): `tests 16`, `pass 16`, `fail 0`, `skipped 0`.
- Không chạy test sim 3D `outputs/hcmc-poc/test` theo chỉ đạo; không đụng `outputs/hcmc-poc/` nên hash 31A `c05ce91e` không đổi. Không đụng service Windows; mọi emulator đóng sau `emulators:exec`.

## Trạng thái

`ready`. Không push, không merge, không đổi nhánh, không đụng project Firebase thật.
