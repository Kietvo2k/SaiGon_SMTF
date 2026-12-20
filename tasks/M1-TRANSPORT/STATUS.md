# M1-TRANSPORT — Trạng thái

Nhánh: `plan12/m1-transport`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Ghi chú phạm vi trước khi sửa

- Brief ghi phạm vi `shared/test/transport-*.test.mjs`, nhưng preflight (`scripts/agent/preflight.mjs`) chỉ nhận đường dẫn khớp `^[\w./-]+$` (không có ký tự `*`). Vì vậy `tasks/M1-TRANSPORT/brief.json` liệt kê đích danh 3 tệp test: `shared/test/transport-memory.test.mjs`, `shared/test/transport-firebase.test.mjs`, `shared/test/transport-quota.test.mjs`.
- Theo chỉ đạo điều phối (tránh đụng emulator mặc định 9099/8180/9000 mà lát M1-FUNCTIONS đang dùng), tạo thêm `firebase.transport-test.json` ở gốc repo — ngoài mục "Phạm vi ghi" của `BRIEF.md`. Tệp chỉ là cấu hình emulator riêng cho test transport: Auth 9199, Firestore 8280, Database 9100, UI tắt (cổng 4410). Cổng `hub` 4500 và `logging` 4600 trong chỉ đạo đang bận trên máy (TCP 4500 do tiến trình khác LISTENING), nên theo quy ước "cổng bận thì đổi cổng trong cấu hình test tạm" đã dùng **hub 4510, logging 4610**. Ghi lý do tại đây trước khi tạo tệp và commit cùng lát.

## Tệp đã đổi

- `shared/transport/types.ts` (mới): interface `TrafficTransport` v2 (`request`, `subscribe`, `readMedia`, `snapshot`, `acquireStation`, `releaseStation`, `sendCommand`), các kiểu `RequestInput`, `EventEnvelope`, `Snapshot` (kèm `counters`), `StationLease`, `CommandInput/CommandResult`, `PublicSession`, `ApiError`, `TransportMetrics`; hằng số hợp đồng (`TRANSPORT_SNAPSHOT_VERSION`, `LEASE_RENEW_MS=5000`, `LEASE_TTL_MS=15000`, `COMMAND_TIMEOUT_MS=10000`); tiện ích lưu `last seq` vào `sessionStorage` bọc try/catch, lọc topic, abort, holder tab.
- `shared/transport/firebase.ts` (mới): `createFirebaseTransport` (Firebase JS SDK modular: Auth, Firestore, RTDB) và `openPublicSession`.
  - `snapshot()`: catalog từ `shared/catalog` + trạng thái sống RTDB (`live/junctions`, `live/kpi`, `live/cameras`, `live/station`, `live/simulation`, `live/routes`, `station/lease`) + `last_seq` + bộ đếm vi phạm bằng `count()`/`sum()` (không tải cả danh sách); camera gắn `junction_id` theo cụm logic.
  - `subscribe()`: query `events` với `seq > cursor`, `orderBy('seq')`; lưu `last seq` vào bộ nhớ + `sessionStorage`; resync từ seq đã lưu khi listener lỗi/mất kết nối/tab mở lại; chống lặp theo `seq`; nguồn reset thì bỏ seq cũ theo `snapshot()`.
  - Lease: transaction RTDB trên `station/lease`, `expires_at = now + 15s`, gia hạn mỗi 5s, nhả khi `pagehide`; chống tranh chấp hai tab cùng tài khoản bằng trường `tab_id`.
  - Lệnh: `POST /api/commands` (kèm bearer ID token) rồi nghe `commands/{id}` tới `applied`/`rejected`; tự trả `expired` sau 10s hoặc ngay nếu lệnh đã quá hạn (`created_at`/`expires_at`); ghi `ack` trước `status` để listener thấy `reason_code`/`applied_t_sim`; `ackCommand()` cho trạm giữ lease.
  - Phiên public: `signInAnonymously`, ghi Firestore `sessions/{uid}` (merge), giới hạn lượt ghi mỗi phút (cửa sổ trượt 60s, mặc định 20, vượt trả `ApiError` 429 `QUOTA_EXCEEDED`/`QUOTA_SESSION_LIMIT`).
  - Kết nối emulator khi `useEmulator` trong tham số cấu hình hoặc biến `import.meta.env` (`VITE_USE_FIREBASE_EMULATOR`, `VITE_FIREBASE_USE_EMULATOR`, `VITE_USE_EMULATOR`); cổng mặc định theo `firebase.json` chính (Auth 9099, Firestore 8180, Database 9000), `databaseURL` emulator dùng namespace `<projectId>-default-rtdb`.
- `shared/transport/memory.ts` (mới): `createMemoryTransport` cùng interface (event seq, resync khi offline, lease 5s/15s + pagehide, `sendCommand` + `ackCommand`/`autoAckNextCommand`/expired, media, bộ đếm bằng `shared/rules/counters.summarizeCounters`, metrics) và `createMemoryPublicSession` (giới hạn lượt ghi mỗi phút).
- `shared/transport/index.ts` (mới): điểm vào tái xuất types/firebase/memory.
- `shared/test/transport-memory.test.mjs` (mới): 9 ca Node test (không cần emulator) cho bộ nhớ: bộ đếm, subscribe/resync, topic, sessionStorage lỗi, lease/expiry/gia hạn/pagehide, command ack/rejected/expired, request/readMedia, phiên public.
- `shared/test/transport-firebase.test.mjs` (mới): 6 ca trên emulator: snapshot count()/sum() khớp `shared/rules/counters` trên đúng bộ vi phạm seed chuẩn + 20 bản thêm (đếm ít lượt đọc), events resync không mất/không lặp (kể cả `disableNetwork`/`enableNetwork`), hai tab tranh lease + công dân/anonymous bị từ chối + gia hạn 5s + mất lease, `sendCommand` ack applied/rejected/lỗi quyền trả ngay/lệnh quá hạn/expired đúng 10s ±1s, phiên public ẩn danh + giới hạn lượt + chỉ đọc session của mình, nguồn reset.
- `shared/test/transport-quota.test.mjs` (mới): 1 ca QUOTA-01 trên emulator (30 phút nén: 20 người xem gọi `snapshot()` rồi `subscribe()`, 20 phiên public ghi `sessions/{uid}`, trạm giữ lease ghi 6 mốc vi phạm + sự kiện mỗi 5 phút), đo bằng bộ đếm bọc quanh SDK dùng chung, quy đổi ×48 theo ngày.
- `package.json` gốc: chỉ thêm 2 script: `test:transport` (`node --test shared/test/transport-memory.test.mjs`) và `test:transport:emu` (`firebase emulators:exec --config firebase.transport-test.json --project demo-smtf-transport "node --test --test-concurrency=1 shared/test/transport-firebase.test.mjs shared/test/transport-quota.test.mjs"`).
- `firebase.transport-test.json` (mới, ngoài phạm vi brief theo chỉ đạo điều phối): cấu hình emulator riêng cho test transport, `singleProjectMode: true`.
- `tasks/M1-TRANSPORT/brief.json`, `tasks/M1-TRANSPORT/STATUS.md`.

## Quyết định quan trọng

- **Lease và Security Rules M1-FIREBASE:** rules RTDB hiện có bắt `holder = auth.uid` và `expires_at > now` khi ghi `station/lease`, nên không thể ghi ID tab vào `holder` hay xoá/rỗng holder. Bản cài đặt ghi `holder = uid`, thêm trường `tab_id` để phân biệt hai tab cùng tài khoản (giao dịch cục bộ huỷ khi `tab_id` khác và lease còn hạn); `StationLease` trả `holder` (uid) kèm `tab_id`. Nhả lease khi `pagehide`: giữ `holder = uid` và đẩy `expires_at` tới `now + 250ms` (hạn ngắn nhất rules cho phép) rồi tab khác chiếm được sau mốc này. Trước transaction có đọc tươi `station/lease` từ server để tránh cache cục bộ cũ làm tab thua huỷ giao dịch mãi. Khách anonymous bị chặn ở client (`FORBIDDEN`, `reasonCode: LEASE_REQUIRED`, 403) và citizen bị rules RTDB từ chối (map thành `FORBIDDEN`/`LEASE_REQUIRED`). `ackCommand()` kiểm tra client đang giữ lease (`LEASE_REQUIRED`, 409) vì rules không phân biệt được hai tab cùng `auth.uid`.
- **Lệnh và hạn 10 giây:** mốc hết hạn là `min(thời điểm gọi + timeout, created_at + timeout, expires_at)`; nghe RTDB bằng `onValue`; ghi `ack` trước rồi `status` sau để tránh listener đọc trạng thái cuối thiếu `reason_code`; listener cũng kiểm `visibilitychange` và lần đọc RTDB đầu để lệnh đã quá hạn trả `expired` ngay khi tab quay lại; không tự đánh dấu `ok` giả. Lỗi HTTP/quyền ném `ApiError` ngay, không chờ 10 giây.
- **Bộ đếm snapshot:** `count()` cho từng trạng thái vòng đời (8 truy vấn) + `sum('penalty.vnd_min')` cho tổng/cần nộp/đã nộp + `sum('penalty.license_deduction_points')` cho điểm GPLX; thêm hai truy vấn phụ chỉ đọc nhóm `violation_code == 'SPEED'` và `penalty.verified == false` để hiệu chỉnh cho đúng `shared/rules/counters` (seed chuẩn có 2 vi phạm SPEED lưu sẵn mức phạt theo kịch bản nhưng thiếu số đo tốc độ nên `shared/rules` tính 0; `PARK` motorbike lưu `verified: false` có `vnd_min` 400k nhưng không được tính tiền). Tổng cộng 15 lượt đọc/snapshot, không tải cả danh sách vi phạm. Hạn chế: tài liệu thiếu trường `penalty` hoặc lưu `penalty` lệch catalog với mã đã xác minh sẽ lệch so với cách tính lại của `shared/rules/counters`.
- **Events và resync:** con trỏ `lastSeq` lưu bộ nhớ + `sessionStorage` (bọc try/catch, an toàn khi storage ném lỗi); mỗi listener giữ con trỏ riêng, bỏ qua `seq <= cursor`; topic lọc callback nhưng vẫn tiến con trỏ toàn luồng; `snapshot()` phát hiện nguồn reset khi `seq` lưu > `seq` lớn nhất hiện có, bỏ seq cũ và đặt lại con trỏ listener.
- **Emulator và namespace RTDB:** `firebase emulators:exec --config firebase.transport-test.json` nạp rules RTDB cho instance `<project>-default-rtdb`; nếu dùng `?ns=<project>` rules sẽ không áp dụng (đã phát hiện khi thử và sửa). Test dùng chung project `demo-smtf-transport` và chạy tuần tự (`--test-concurrency=1`) vì Auth Emulator dùng một project theo cờ `--project`; cấu hình mặc định của transport vẫn theo cổng chính 9099/8180/9000 khi không truyền `emulators`.
- **Phiên public:** tách `sessions/{uid}` theo anonymous uid, mỗi lần ghi kiểm giới hạn cửa sổ 60 giây trượt; tên hàm/API chính `openPublicSession`, kèm bí danh `transport.signInAnonymously()`.
- **Tắt sạch tiến trình Node:** `dispose()` gọi `signOut` (dừng timer tự làm mới token Auth ~55 phút), `goOffline`, `terminateFirestore` rồi `deleteApp`; nhờ vậy `node --test` thoát tự nhiên, không cần `--test-force-exit`.
- **Chạy trong `npm run test:shared`:** `shared/test/*.test.mjs` gồm cả test emulator; khi không có biến môi trường emulator các ca Firebase/QUOTA-01 được đánh dấu skip kèm lý do rõ ràng để `npm run test:shared` không vỡ; chạy `npm run test:transport:emu` thì tất cả 7 ca thực thi, 0 skip.
- **Không đụng mã 3D/luật:** không sửa `shared/rules`, `firebase/`, `outputs/hcmc-poc`; hash hồi quy 31A `c05ce91e` không đổi (không chạy lại SIM-REGRESSION nặng theo chỉ đạo vì lát không chạm mã 3D).

## Kết quả lệnh kiểm

- `npm run agent:start M1-TRANSPORT`: in `READY M1-TRANSPORT · mã yêu cầu: M1-TRANSPORT · ca biên: Tab không giữ lease không ghi được; ...; lệnh kiểm đầu tiên: npm run test:transport:emu`, biên nhận `6e36c638641807ab0cc744e6a633f2307d2b658f6a8428060c808f9c95d60a9c`.
- `npm run test:transport`: `tests 9`, `pass 9`, `fail 0`, `skipped 0`.
- `npm run test:transport:emu`: `tests 7`, `pass 7`, `fail 0`, `skipped 0`, `duration_ms 30060`, `Script exited successfully (code 0)`; các ca: snapshot counters, subscribe/resync, lease hai tab, sendCommand (expired đo được ~10s), phiên public, nguồn reset, QUOTA-01.
  - QUOTA-01 (đo thật trên emulator): `firestoreReads30min=440`, `firestoreWrites30min=32` (20 phiên + 12 ghi trạm), quy đổi ×48: **đọc 21.120/ngày ≤ 30.000**, **ghi 1.536/ngày ≤ 8.000**; RTDB đếm thêm 141 lượt đọc, 1 lượt ghi trong kịch bản.
- `npm run test:shared` (không có emulator): `tests 140`, `pass 133`, `fail 0`, `skipped 7` (7 ca emulator skip có lý do).
- `npm run check:docs`: `check-docs: 81 tệp .md, 149 link tương đối, 0 lỗi.`
- Không chạy lại toàn bộ `npm run check` (gồm `SIM-REGRESSION` nặng và `API-REGRESSION` pytest thuộc môi trường M1-FUNCTIONS) vì lát không chạm mã 3D và theo chỉ đạo chỉ chạy test sim nặng một lần ở cuối hoặc bỏ qua khi không chạm 3D; đã chạy riêng `check:docs`, `test:shared`, `test:transport`, `test:transport:emu` ở trên.
- Mọi emulator test đã tắt sau khi chạy; cổng 9199/8280/9100/4510/4610 trống; không chạm service hệ thống Windows và không chạm emulator mặc định của lát khác.

## Trạng thái

`ready`. Không push, không merge, không đổi nhánh, không đụng project Firebase thật.

## Rủi ro còn lại

- **Băng thông RTDB** chưa được đo bằng byte trong QUOTA-01 (mới đếm lượt đọc/ghi và Firestore); test ngân sách RTDB đầy đủ (1 GB lưu, 10 GB/tháng tải) nên giao tiếp ở `M2-STATION` khi trạm ghi `live/*`, hoặc bổ sung bộ đếm byte khi có ghi thật.
- **Lease khi hai tab cùng một tài khoản:** rules hiện có không phân biệt tab (chỉ so `auth.uid`); transport tự chặn bằng `tab_id` và lệnh ack kiểm lease phía client, nhưng client cố tình sửa mã vẫn có thể ghi cùng `auth.uid`. Muốn rules chặn tuyệt đối thì cần đổi `firebase/database.rules.json` ở lát khác (ngoài phạm vi).
- **Nhả lease có độ trễ ngắn 250ms** do rules không cho xoá/đặt rỗng holder; tab khác chiếm được ngay sau ~250ms thay vì tức thì.
- **Bộ đếm tổng hợp** phụ thuộc dữ liệu `penalty` lưu trong tài liệu vi phạm: đúng với seed chuẩn và Function/trạm ghi `penalty` nhất quán catalog; tài liệu thiếu `penalty` hoặc lệch catalog sẽ lệch `shared/rules/counters`.
- **`firebase.transport-test.json`** ngoài `writablePaths` của brief (theo chỉ đạo điều phối); khi chạy preflight `--verify` điều phối viên cần chấp nhận/bổ sung đường dẫn này vào brief hoặc giữ ngoài commit khi gộp (tệp chỉ dùng cho test, cổng hub/logging đã đổi 4510/4610 do 4500 bận).
