# M1-HARDEN — Trạng thái

Nhánh: `plan12/m1-harden`. Ngày: 2026-12-20. Vòng sửa: 0/2 (xanh lần kiểm đầu, chưa dùng vòng sửa nào). Commit cục bộ, chưa push.

## Ghi chú phạm vi trước khi sửa

- `tasks/M1-HARDEN/brief.json`: `PLAN-2026-12.md` không có dòng mã `M1-HARDEN`, nên preflight từ chối mã này. Brief dùng hai mã yêu cầu gốc `M1-FUNCTIONS`, `M1-TRANSPORT` (đúng hai lát mà review tạo ra lát này). Cũng theo quy ước preflight (không nhận ký tự `*`), `writablePaths` liệt kê đích danh các tệp test transport và thêm `shared/test/transport-snapshot.test.mjs`, `shared/test/transport-index.test.mjs`.
- Ngoài danh sách "Phạm vi ghi" gốc của `BRIEF.md` nhưng được việc trong brief yêu cầu trực tiếp hoặc cần để cổng kiểm chạy được:
  - `firebase.harden-test.json`: cấu hình emulator riêng theo chỉ đạo điều phối (Auth 9399, Firestore 8480, Database 9400, hub 4900, logging 5000, UI tắt 4950) để không đụng emulator mặc định đang chạy.
  - `firebase/seed.mjs`: việc 1 yêu cầu seed lưu `fine_vnd`/`points` đã chuẩn hoá.
  - `package.json`: việc 4 yêu cầu thêm script `typecheck:api`.
  - `shared/rules/lifecycle.ts`, `shared/rules/penalty.ts`, `shared/rules/plates.ts`: chỉ sửa kiểu TypeScript (không đổi código chạy) để `tsc --noEmit` qua được; đã kiểm `gen-rules.mjs --check` vẫn khớp `outputs/hcmc-poc/plate-gen.js` và `penalty-gen.js`, không chạm `outputs/hcmc-poc/`.
- Biến môi trường mới cho điều phối viên chuyển vào `.env.example` (ngoài phạm vi lát này): `FIREBASE_SERVICE_ACCOUNT` (JSON service account cho production; khi có `FIRESTORE_EMULATOR_HOST` thì không cần).

## Tệp đã đổi

- `shared/transport/firebase.ts`: `snapshot()` bỏ hai truy vấn tải danh sách hiệu chỉnh (`SPEED`, `penalty.verified == false`), chỉ còn 8 `count()` theo trạng thái + 4 `sum('fine_vnd' | 'points')` + 1 truy vấn `last_seq` = 13 lượt đọc cố định; `subscribe()` khi không có `sinceSeq` và mốc lưu thì lấy `seq` cuối bằng một truy vấn `limit(1)` giảm dần rồi mới gắn listener; listener chỉ tính lượt đọc cho tài liệu mới; `waitForCommand` gọi `GET /api/commands/:id` khi client tự đánh `expired`; `openPublicSession` ghi `updatedAt: serverTimestamp()`; sửa lỗi đếm lượt đọc listener.
- `server/lib/amounts.ts` (mới): `normalizeViolationAmounts()` tính `fine_vnd`/`points` bằng `shared/rules` (`penaltyOfViolation`, `fineAmountOf`, `pointsOfViolation`), chưa xác minh thì 0.
- `server/lib/metrics.ts` (mới): bộ đếm `firestoreOps` của phía Function cho QUOTA-01.
- `server/lib/transactions.ts` (mới): `runTransactionWithRetry()` thử lại khi `ABORTED`, tối đa 3 lần.
- `server/lib/firebase.ts`: đọc `FIREBASE_SERVICE_ACCOUNT` (JSON) và dùng `cert()`; có `FIRESTORE_EMULATOR_HOST` thì không cần; thiếu/sai cấu hình production ném `HttpError(503, 'SERVICE_UNAVAILABLE')` với thông báo rõ.
- `server/lib/auth.ts`: `verifyIdToken(token, true)` (kiểm thu hồi) cho mọi route có token; thêm `anonymous` vào `Actor`.
- `server/lib/events.ts`: đếm đọc/ghi Firestore; `writeEventInTransaction` có tuỳ chọn ghi bộ đếm một lần cho cả lô; `appendEvent` dùng retry ABORTED.
- `server/routes/station.ts` (mới): `POST /api/station/events`.
- `server/routes/violations.ts`: chặn `appealed → upheld | cancelled` qua `/transition` (409 `COMPLAINT_ENDPOINT_REQUIRED`); vào `appealed` thì tìm complaint mở hoặc tạo `CMP-<violationId>` trong cùng transaction; cập nhật `fine_vnd`/`points` khi ghi.
- `server/routes/complaints.ts`: cập nhật `fine_vnd`/`points`; đếm metrics.
- `server/routes/payments.ts`: id tài liệu `${uid}_${transaction_id}`; từ chối `fine_vnd <= 0` (422 `FINE_ZERO`); đếm metrics; cập nhật `fine_vnd`/`points`.
- `server/routes/officers.ts`: chặn token ẩn danh (403 `ANONYMOUS_FORBIDDEN`); mỗi uid đăng ký tối đa 1 lần/10 phút (429 `RATE_LIMITED`); custom claim đặt sau khi transaction commit, thử lại 3 lần, lỗi thì trả hồ sơ về `pending` và trả 503.
- `server/routes/commands.ts`: whitelist `type` (`signal.phase`, `signal.plan`, `vms.message`, `lane.restrict`), `payload` ≤ 2048 byte.
- `server/routes/cron.ts`: xoá phiên quá cũ, thiếu mốc hoặc mốc tương lai; xoá phiên và đánh expired lệnh theo lô song song giới hạn 8; đếm metrics.
- `server/router.ts`: thêm tuyến `/station/events`.
- `firebase/firestore.rules`: bỏ quyền `create` của `station` trên `events` (chỉ Function ghi); `sessions/{uid}` và subcollection bắt `updatedAt == request.time`, cập nhật cách nhau ≥ 2 giây so `resource.data.updatedAt`; `validViolationCreate` bắt buộc `fine_vnd`/`points` số không âm và cho phép `excess_kmh`, `signal`.
- `firebase/database.rules.json`: trạm chỉ ghi `commands/$id/status` (applied/rejected) và `ack` khi lệnh còn hạn (`expires_at > now`).
- `firebase/firestore.indexes.json`: thêm composite index `violations(status, fine_vnd)`, `violations(status, points)`, `violations(ownerUid, status)`, `complaints(violation_id, status)`.
- `firebase/seed.mjs`: lưu `fine_vnd`/`points` chuẩn hoá và giữ `excess_kmh`/`signal` của vi phạm mẫu để `shared/rules` tính lại đúng.
- `api/tsconfig.json`, `server/tsconfig.json` (mới): `allowImportingTsExtensions: true` + `noEmit: true`.
- `package.json`: thêm script `typecheck:api`.
- `firebase.harden-test.json` (mới): cấu hình emulator riêng của lát.
- `shared/rules/lifecycle.ts`, `shared/rules/penalty.ts`, `shared/rules/plates.ts`: sửa kiểu TypeScript thuần (ép kiểu mảng vai trò; `PenaltyTieredRule extends PenaltyPolicyResult`; alias cùng độ dài cho tham số `ownersOrSalt` để bản strip giữ nguyên).
- Test: `server/test/functions.test.mjs`, `firebase/test/rules.test.mjs`, `firebase/test/seed.test.mjs`, `shared/test/transport-firebase.test.mjs`, `shared/test/transport-quota.test.mjs`, `shared/test/transport-index.test.mjs` (mới).
- `tasks/M1-HARDEN/brief.json`, `tasks/M1-HARDEN/STATUS.md`.

## Quyết định quan trọng

- **Một nguồn số tiền/điểm:** `normalizeViolationAmounts()` là chỗ duy nhất chuẩn hoá `fine_vnd`/`points`; Function (transition/payment/complaint/station/seed) đều ghi hai trường này. `snapshot()` chỉ còn `count()` + `sum('fine_vnd')` + `sum('points')`, 13 lượt đọc cố định với 1 hay 500 vi phạm.
- **Index và test tĩnh:** `shared/test/transport-index.test.mjs` quét `query(...)`, `getAggregateFromServer(... firestoreSum)`, chuỗi `db.collection(...).where/orderBy` trong `server/**` và `shared/transport/*.ts`; truy vấn một trường (kể cả `events` theo `seq`) dùng index đơn tự động, truy vấn nhiều trường phải có composite index khớp trong `firebase.indexes.json`. Index `violations(ownerUid, status)` được thêm theo yêu cầu dù mã hiện chưa có truy vấn dùng tới.
- **Service account:** production bắt buộc `FIREBASE_SERVICE_ACCOUNT`; emulator bỏ qua. Route Function trả JSON 503 thay vì lỗi chưa bắt (đã test qua `GET /api/cron/cleanup` khi bỏ `FIRESTORE_EMULATOR_HOST`).
- **Cách chọn cho việc 4:** giữ đuôi `.ts` và chọn nhánh `tsconfig.json` + `allowImportingTsExtensions` + `noEmit` + `tsc --noEmit` (script `typecheck:api`), vì Node 24 chạy trực tiếp test cần đuôi `.ts` còn bỏ đuôi sẽ vỡ import ESM khi test. `npm run typecheck:api` xanh.
- **Interface `POST /api/station/events` cho M2-STATION:**
  - Xác thực `Authorization: Bearer <ID token Firebase>` với claim `role = station`; phải giữ `station/lease` (`holder === auth.uid` và `expires_at > now`), không giữ thì `409 { error: { code: 'LEASE_REQUIRED', detail: { reason_code: 'LEASE_REQUIRED' } } }`.
  - Body JSON: `{ "events": [ { "violation": { ... }, "type"?: "violation.created", "at"?: "<ISO>", "payload"?: <object> } ] }` (chấp nhận cả `records` và bản ghi thô có `id` ở đầu mục). Tối đa 20 bản ghi/lô; lô rỗng/sai/ >20 trả 422.
  - Trường `violation` bắt buộc: `id` (`^[A-Za-z0-9_-]{1,120}$`), `violation_code`, `plate`, `vehicle_class`, `occurred_at`, `node_id`, `camera_id`; tuỳ chọn: `plate_format`, `vehicle_color`, `vehicle_id`, `cycle_id`, `owner_name`, `owner_phone`, `is_scenario_plate`, `node_osm_id`, `node_label`, `confidence`, `penalty`, `sim`, `excess_kmh`, `signal`. Server ép `status = 'needs_review'`, tự đặt `created_at`/`updated_at`, tự tính `fine_vnd`/`points` (chưa xác minh = 0), bỏ qua mọi giá trị tiền client gửi.
  - Response 200: `{ ok: true, created: <n>, skipped: [<id đã tồn tại>], first_seq, last_seq, items: [{ id, seq }] }`. Gửi lại cùng id là idempotent (bỏ qua, không cấp seq mới); mỗi vi phạm mới sinh một event `violation.created` với `actor = auth.uid`, `role = 'station'`.
  - Transaction dùng chung `counters/events`, thử lại khi `ABORTED` tối đa 3 lần. Trạm không còn ghi trực tiếp `events` hay `violations` qua Rules.
- **Cán bộ:** claim đặt sau commit; đua hai admin thì một thắng (test); lỗi Auth sau 3 lần thử trả hồ sơ về `pending` và trả 503 (sự kiện `officer.approved` đã ghi vẫn còn — xem rủi ro).
- **Khiếu nại:** `/transition` từ chối `upheld`/`cancelled`; `notified → appealed` tự tìm complaint `open` cùng `violation_id` hoặc tạo `CMP-<id>` với `user_id = actor.uid`, `kind = 'other'`; trả `complaint_id` trong response.
- **Thanh toán:** id tài liệu `${uid}_${transaction_id}`; `transaction_id` không còn là id tài liệu; response trả `id` là id tài liệu và `transaction_id` gốc. `fine_vnd = 0` trả 422 `FINE_ZERO`.
- **Lệnh:** whitelist 4 loại; payload ≤ 2 KB; rules RTDB chặn ack khi `now > expires_at`; client gọi `GET /api/commands/:id` (bỏ qua lỗi mạng) khi tự đánh expired.
- **Phiên public:** client dùng `serverTimestamp()`; rules bắt `updatedAt == request.time` và cách nhau 2 giây trên cả `sessions/{uid}` và subcollection; cron xoá cả phiên thiếu mốc/mốc tương lai.
- **Token:** `verifyIdToken(token, true)` toàn cục thay vì chỉ admin/cán bộ (chặt hơn yêu cầu, đã test thu hồi token 401); không làm chậm đáng kể trên emulator.
- **QUOTA-01:** kịch bản 30 phút nén: 10 lô × 20 = 200 vi phạm qua `POST /api/station/events`, 20 người xem `snapshot()` + `subscribe()`, 20 phiên public ghi `sessions/{uid}`, 1 lượt `GET /api/cron/cleanup` xoá 3 phiên cũ. Đo trực tiếp (không nhân ×48) theo "ghi số đo, không suy diễn": **đọc 4.524** (transport 4.280 + Function 244), **ghi 433** (transport 20 + Function 413), **Function 11 lượt**, **RTDB 141 đọc / 2 ghi**; ngân sách ngày 30.000 đọc / 8.000 ghi / 3.000 Function.

## Kết quả lệnh kiểm

- `npm run agent:start M1-HARDEN`: `READY M1-HARDEN · mã yêu cầu: M1-FUNCTIONS, M1-TRANSPORT · ca biên: ... · lệnh kiểm đầu tiên: npm run test:transport && npm run test:shared`.
- `npm run typecheck:api`: `tsc -p api/tsconfig.json && tsc -p server/tsconfig.json` thoát 0, không lỗi.
- `node --disable-warning=ExperimentalWarning shared/scripts/gen-rules.mjs --check`: `khớp: outputs/hcmc-poc/plate-gen.js`; `khớp: outputs/hcmc-poc/penalty-gen.js`.
- `npm run test:transport`: `tests 9`, `pass 9`, `fail 0`, `skipped 0`.
- `npm run test:shared`: `tests 146`, `pass 137`, `fail 0`, `skipped 9` (9 ca emulator skip có lý do khi không có biến môi trường emulator).
- `npm run check:docs`: `check-docs: 88 tệp .md, 151 link tương đối, 0 lỗi.`
- `npm run emu:test` tương đương (chạy `firebase emulators:exec --config firebase.harden-test.json --project demo-smtf "node --test firebase/test/rules.test.mjs firebase/test/seed.test.mjs"`): `tests 15`, `pass 15`, `fail 0`, `skipped 0`, `duration_ms 8176`.
- `npm run test:functions` tương đương (cùng `--config firebase.harden-test.json`, cổng dev API 8920): `tests 17`, `pass 17`, `fail 0`, `skipped 0`, `duration_ms 31319`.
- `npm run test:transport:emu` tương đương (chạy `SMTF_AUTH_PORT=9399 SMTF_FIRESTORE_PORT=8480 SMTF_RTDB_PORT=9400 firebase emulators:exec --config firebase.harden-test.json --project demo-smtf-transport "node --test --test-concurrency=1 shared/test/transport-firebase.test.mjs shared/test/transport-quota.test.mjs"`): `tests 9`, `pass 9`, `fail 0`, `skipped 0`, `duration_ms 41493`.
  - Dòng đo QUOTA-01: `QUOTA-01 {"scenario":"30 phút, 200 vi phạm qua 10 lô × 20, 20 người xem, cron 1 lượt","measuredDirectly":true,"firestoreReads":4524,"firestoreReadsTransport":4280,"firestoreReadsFunction":244,"firestoreWrites":433,"firestoreWritesTransport":20,"firestoreWritesFunction":413,"functionCalls":11,"rtdbReads":141,"rtdbWrites":2,"budgetFirestoreReads":30000,"budgetFirestoreWrites":8000,"budgetFunctionCalls":3000}`.
- Không chạy test sim 3D (`outputs/hcmc-poc/test`) theo chỉ đạo; không đụng service Windows; mọi emulator mở bằng `emulators:exec` đã tự tắt.

## Trạng thái

`ready`. Không push, không merge, không đổi nhánh, không đụng project Firebase thật.

## Rủi ro còn lại

- **QUOTA-01 so với quy đổi ngày:** brief yêu cầu "ghi số đo, không suy diễn" nên test đo trực tiếp kịch bản 30 phút và so với ngân sách ngày. Nếu điều phối viên muốn nhân ×48 như bản cũ thì kịch bản 200 vi phạm/30 phút sẽ vượt ngân sách (đọc 4.524×48 ≈ 217.152/ngày; ghi 433×48 ≈ 20.784/ngày) — cần chốt cách hiểu ngân sách cho kịch bản mới.
- **Builder Node của Vercel:** chưa build/deploy thật (ngoài phạm vi, thuộc M5-DEPLOY); đã chọn nhánh `tsconfig` + `tsc --noEmit` theo brief, phụ thuộc builder chấp nhận import đuôi `.ts` như đặc tả lựa chọn cho phép.
- **Kiểu trong `shared/rules`:** `plates.ts` dùng alias `any` cùng độ dài để giữ nguyên tệp sinh JS; làm lỏng kiểm kiểu nội bộ ở `normalizeOptions`, không đổi hành vi runtime (`gen-rules --check` khớp).
- **Custom claim lỗi sau commit:** hồ sơ được trả về `pending` và trả 503, nhưng event `officer.approved` của transaction trước vẫn còn trong `events` (không rollback event); chưa có test mock lỗi Auth cho nhánh này.
- **Trạm tạo vi phạm trực tiếp qua Rules:** `validViolationCreate` vẫn cho phép trạm tạo `needs_review` nếu gửi `fine_vnd`/`points` số không âm, nhưng Rules không tính lại được mức phạt từ catalog; M2-STATION nên dùng `POST /api/station/events` để bảo đảm chuẩn hoá.
- **Gọi `GET /api/commands/:id` khi tự expired** là best-effort (bỏ qua lỗi mạng); trường hợp tab mất mạng hoàn toàn thì cron hằng ngày/lần đọc sau vẫn đánh expired.
- **Băng thông RTDB theo byte** vẫn chưa đo (chỉ đếm lượt đọc/ghi như bản trước).
- **`firebase.harden-test.json` và sửa kiểu `shared/rules`** nằm ngoài phạm vi gốc của `BRIEF.md`, đã ghi vào `brief.json` và mục ghi chú trên để điều phối viên duyệt khi gộp.
