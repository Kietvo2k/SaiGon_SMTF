# M1-LIVE-FIX — Sửa theo review M1-QUOTA và M2-STATION-LINK

Kế hoạch: [PLAN-2026-12 §3, §5](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Lát sửa sau review Sonnet tại `fe7832a`. Người làm: DeepSeek (code), Sonnet (review). Vòng sửa: 0/2.

## Phạm vi ghi

- `server/`, `api/`, `shared/transport/`.
- `firebase/firestore.rules`, `firebase/database.rules.json`, `firebase/test/`.
- `shared/test/transport-*.test.mjs`, `server/test/`.
- `outputs/hcmc-poc/station-client-32.js`, `outputs/hcmc-poc/transport-bridge-32.js`, `outputs/hcmc-poc/test/station-*.test.mjs`.
- `outputs/hcmc-poc/vendor/transport-v2-32.js` (chỉ sinh lại bằng `node scripts/build-transport-esm.mjs`).
- `tasks/M1-LIVE-FIX/`.

**Không** sửa `scripts/hardtest/`: M5-GATE đang chạy.

## Việc

### Chặn

1. **Không lộ uid** (`server/routes/officers.ts` quanh 111, 117, 176, 182):
   - sự kiện cán bộ trên `live/events` không mang uid; dùng id ngẫu nhiên hoặc bỏ hẳn `id`;
   - `buildLiveEventSummary` dùng danh sách trắng trường: `seq`, `type`, `code`, `node_id`, `at`, và `id` chỉ khi khớp mẫu id vi phạm `VIO-...`;
   - test: mọi loại sự kiện công khai không chứa uid, biển số, tên hay số điện thoại; quét cả `GET /api/live`.
2. **422 báo đúng bản ghi:**
   - `server/routes/station.ts` bắt lỗi từng bản ghi trong `rawList.map` và trả `detail.index` (cùng `detail.field`) cho mọi lỗi kiểm tra;
   - `station-client-32.js` đọc `detail.index`, chỉ đưa bản ghi đó vào dead-letter, gửi lại phần còn lại;
   - test tích hợp dùng **server thật** (dev API trên emulator), không mock thông điệp lỗi.

### Nên sửa

3. **Đóng đường ghi thẳng:** bỏ quyền tạo vi phạm trực tiếp của `station` trong `firestore.rules` (quanh 124). Mọi vi phạm đi qua Function. Test rules: trạm ghi thẳng `violations` bị từ chối.
4. **Summary đối soát được:**
   - bọc publish và increment sau commit trong `try`, lỗi thì ghi log và đánh dấu `live/summary/dirty = true`, không trả 500 khi Firestore đã commit;
   - cron hằng ngày, cùng một route `GET /api/live/reconcile` cho admin, dựng lại summary từ `count()`/`sum()` (không quét toàn bộ);
   - `readLiveBaseline` chuyển sang `count()`/`sum()`;
   - bỏ ép số âm về 0 trong `normalizeLiveSummary`, thay bằng log cảnh báo cùng `dirty`.
5. **Một cách tính điểm và tiền:** delta của summary gọi đúng hàm `shared/rules` (`fineAmountOf`, `licensePointsUsed` hoặc tương đương). Không tự đọc `fine_vnd` hay `points_deducted`. Test: delta khớp `shared/rules` với ca `points_deducted = 0`, ca thiếu trường, và ca `amount_vnd`.
6. **Thứ tự sự kiện:**
   - client không bỏ sự kiện có `seq` nhỏ hơn con trỏ khi còn lỗ hổng: giữ bộ đệm sắp xếp, phát theo thứ tự, chờ tối đa 2 giây rồi resync;
   - bỏ logic coi `previous > maxSeq` là reset;
   - test publish đảo thứ tự (seq 6 trước 5) không mất và không lặp.
7. **QUOTA-01 cho người xem công khai:**
   - thêm ca người xem ẩn danh: không đọc Firestore lượt nào, kể cả cold path (summary thiếu thì gọi `GET /api/live`, không `count()`);
   - assertion "đọc Firestore không đổi theo số người xem" (5 và 20 người xem cho cùng số đọc).
8. **Id vi phạm không va:**
   - `station-client-32.js` thêm thời điểm sim (bước hoặc ms) và bộ đếm phiên trạm vào khoá băm;
   - server chỉ nhận id khớp `^VIO-[A-Za-z0-9_-]{6,80}$`;
   - test hai vi phạm cùng xe, cùng nút, khác thời điểm cho hai id khác nhau.
9. **Kiểm cuối:**
   - `npm run test:shared`, `test:functions`, `test:transport`, `test:transport:emu`, `emu:test`, `typecheck:api`;
   - `node --test outputs/hcmc-poc/test/station-*.test.mjs`;
   - `node scripts/build-transport-esm.mjs --check`;
   - test sim nặng (hash 31A `c05ce91e`) một lần ở cuối.

## Nghiệm thu

- Mọi test xanh.
- Commit cục bộ: `Sửa luồng live theo review: không lộ uid, 422 theo bản ghi, đối soát summary (M1-LIVE-FIX)`.
