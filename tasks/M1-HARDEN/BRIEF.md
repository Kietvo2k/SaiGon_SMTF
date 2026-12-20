# M1-HARDEN — Sửa theo review cuối phase M1 (Functions, Transport, Rules)

Kế hoạch: [PLAN-2026-12 §3–§5](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Lát sửa sau review Sonnet của M1-FUNCTIONS và M1-TRANSPORT. Người làm: DeepSeek (code), Sonnet (review). Vòng sửa: 0/2.

## Phạm vi ghi

- `api/`, `server/`, `shared/transport/`.
- `firebase/firestore.rules`, `firebase/database.rules.json`, `firebase/firestore.indexes.json`, `firebase/test/`.
- `shared/test/transport-*.test.mjs`, `server/test/`.
- `tasks/M1-HARDEN/`.

**Không** sửa `outputs/hcmc-poc/` (M2-STATION đang chạy), `vercel.json`, `.env.example`, `README.md`, `docs/RUNBOOK-DEPLOY.md` (M5-DEPLOY đang chạy). Biến môi trường mới thì ghi vào STATUS để điều phối viên chuyển vào `.env.example`.

## Việc

### Chặn

1. **Snapshot không tải danh sách** (`shared/transport/firebase.ts` quanh 562–563):
   - bỏ hai truy vấn đọc toàn bộ vi phạm `SPEED` và `penalty.verified == false`;
   - mọi chỗ ghi vi phạm (Function, seed) lưu sẵn `fine_vnd` và `points` đã chuẩn hoá bằng `shared/rules` (chưa xác minh thì 0);
   - `snapshot()` chỉ dùng `count()` và `sum('fine_vnd')`, `sum('points')` theo trạng thái;
   - seed cập nhật tương ứng;
   - test: số lượt đọc của `snapshot()` không đổi khi có 1 hay 500 vi phạm.
2. **Index:** thêm composite index trong `firestore.indexes.json` cho mọi truy vấn tổng hợp và lọc mà mã dùng (`status in` / `==` kèm `sum`, `ownerUid` kèm `status`, `events` theo `seq`). Thêm test đối chiếu danh sách truy vấn trong mã với tệp index (phân tích tĩnh).
3. **Service account:** `server/lib/firebase.ts` đọc `FIREBASE_SERVICE_ACCOUNT` (JSON trong một biến) dùng `cert()`.
   - Emulator (có `FIRESTORE_EMULATOR_HOST`) thì không cần.
   - Thiếu cấu hình ở production thì trả 503 với thông báo rõ, không ném lỗi chưa bắt.
4. **Import đuôi `.ts`:** `api/index.ts` và `server/**` import không dùng đuôi `.ts`.
   - Hoặc thêm `tsconfig.json` cho `api/` và `server/` với `allowImportingTsExtensions` kèm `noEmit`, và kiểm bằng `tsc --noEmit`.
   - Ghi cách chọn vào STATUS. Mục tiêu là builder Node của Vercel biên dịch được.
   - Thêm script `typecheck:api`.

### Nên sửa

5. **Một nguồn `seq` cho `events`:**
   - bỏ quyền `create` của `station` trên `events` trong `firestore.rules`;
   - thêm `POST /api/station/events` nhận một lô (≤ 20 bản ghi) từ trạm giữ lease, cấp `seq` bằng cùng bộ đếm `counters/events` trong transaction, ghi vi phạm `needs_review` với `fine_vnd` chuẩn hoá;
   - thử lại khi transaction `ABORTED` (tối đa 3 lần);
   - ghi interface vào STATUS để M2-STATION nối vào.
6. **Duyệt cán bộ** (`officers.ts`):
   - đặt claim **sau** khi transaction commit, thử lại nếu lỗi;
   - chặn token ẩn danh gọi `register`;
   - mỗi uid chỉ đăng ký 1 lần mỗi 10 phút.
7. **Khiếu nại:** chặn `appealed → upheld | cancelled` qua `/transition`, chỉ cho qua `complaints/resolve`. Vào `appealed` thì phải tạo complaint.
8. **Thanh toán:**
   - id tài liệu là `${uid}_${transaction_id}`;
   - từ chối khi `fine_vnd` bằng 0;
   - test hai thanh toán song song cho một vi phạm: chỉ một cái thành công.
9. **Lệnh:**
   - `type` theo whitelist (`signal.phase`, `signal.plan`, `vms.message`, `lane.restrict`), `payload` ≤ 2 KB;
   - `database.rules.json` chặn trạm ack khi `now > expires_at`;
   - client gọi `GET /api/commands/:id` (thêm route nếu chưa có) khi tự đánh `expired`.
10. **Phiên public:**
    - rules bắt `updatedAt == request.time` và giới hạn ghi tối thiểu cách nhau 2 giây (so `resource.data.updatedAt`);
    - cron dọn cả phiên thiếu mốc hoặc mốc tương lai;
    - cron xoá theo lô song song có giới hạn.
11. **`subscribe()`:** khi không có `sinceSeq` hay mốc lưu thì bắt đầu từ `seq` cuối (một truy vấn `limit(1)` giảm dần), không đọc cả lịch sử.
12. **Token:** `verifyIdToken(token, true)` (kiểm thu hồi) cho các route của admin và cán bộ.
13. **Test mới:** token ẩn danh và role rỗng; hai thanh toán song song; claim bị thu hồi; đua duyệt cán bộ; trạm ack lệnh đã hết hạn; snapshot với nhiều vi phạm.
14. **QUOTA-01:** đo lại với kịch bản trạm 30 phút sinh ≥ 200 vi phạm theo lô, 20 người xem, cộng route Function và cron. Ghi số đo, không suy diễn.

## Kiểm cuối

- `npm run emu:test`, `npm run test:functions`, `npm run test:transport`, `npm run test:transport:emu`, `npm run test:shared`.
- Chạy emulator bằng cấu hình cổng riêng (xem prompt), không dùng cổng mặc định.

## Nghiệm thu

- Mọi test xanh; QUOTA-01 có số đo.
- Commit cục bộ: `Cứng hoá Functions, Transport và Rules theo review M1 (M1-HARDEN)`.
