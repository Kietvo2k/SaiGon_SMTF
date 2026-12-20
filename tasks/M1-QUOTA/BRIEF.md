# M1-QUOTA — Đưa đọc/ghi một ngày demo vào ngân sách Spark

Kế hoạch: [PLAN-2026-12 §3, §5](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Lát sửa sau số đo QUOTA-01 của M1-HARDEN. Người làm: DeepSeek (code), Sonnet (review). Vòng sửa: 0/2.

## Số đo hiện tại

M1-HARDEN đo 30 phút với trạm tạo 200 vi phạm theo lô, 20 người xem và 20 phiên public:

| Loại | Đo được |
|---|---|
| Đọc Firestore | 4.524 (transport 4.280, Function 244) |
| Ghi Firestore | 433 |
| Function | 11 lượt |
| RTDB | 141 đọc, 2 ghi |

Nếu một ngày demo là 8 giờ trạm chạy (16 cửa sổ 30 phút) thì đọc khoảng 72.000, vượt ngân sách 30.000 đọc mỗi ngày của PLAN §3. Phần lớn lượt đọc đến từ việc mỗi người xem nghe `events` trên Firestore, nên mỗi sự kiện bị đọc lại 20 lần.

## Mục tiêu

Một ngày demo gồm 8 giờ trạm chạy, 20 người xem đồng thời và 50 lượt người xem vào ra:

- đọc Firestore ≤ 30.000;
- ghi Firestore ≤ 8.000;
- Function ≤ 3.000 lượt;
- RTDB ≤ 100 kết nối, tải xuống ≤ 300 MB.

Ngân sách viết thành hằng số trong một tệp cấu hình (catalog hoặc `shared/transport/budget.ts`); test đọc từ đó.

## Phạm vi ghi

- `server/`, `api/`, `shared/transport/`.
- `firebase/database.rules.json`, `firebase/firestore.rules`, `firebase/firestore.indexes.json`, `firebase/test/`.
- `shared/test/transport-*.test.mjs`, `server/test/`.
- `docs/agent/PLAN-2026-12.md` (chỉ cập nhật §3 và §5 cho khớp thiết kế mới).
- `tasks/M1-QUOTA/`.

**Không** sửa `outputs/hcmc-poc/`: lát M2-STATION-LINK đang chạy song song.

## Việc

1. **Luồng sống cho người xem qua RTDB:**
   - Function ghi vi phạm thì cùng lúc đẩy bản tóm tắt sự kiện (id, `seq`, loại, mã, nút, thời điểm; **không** có biển số hay dữ liệu cá nhân) vào RTDB `live/events`, dạng vòng đệm giữ N = 200 mục cuối, cắt theo `seq`.
   - Function cập nhật `live/summary` (bộ đếm theo trạng thái, tổng tiền) bằng phép tăng (`ServerValue.increment`).
   - `subscribe()` cho người xem công khai nghe `live/events` thay cho Firestore `events`. Resync theo `seq` trong vòng đệm; nếu khoảng hở vượt N thì gọi `snapshot()` một lần.
   - Cán bộ và công dân đã đăng nhập vẫn đọc Firestore cho danh sách của mình, có `limit` và phân trang.
2. **`snapshot()` cho người xem đọc `live/summary`** (1 lượt đọc RTDB). Firestore `count()`/`sum()` chỉ dùng cho cán bộ, hoặc khi `live/summary` thiếu.
3. **Ghi ít hơn:**
   - đánh giá bỏ tài liệu `events` riêng: ghi `seq` vào chính tài liệu vi phạm và chỉ ghi `counters/events` một lần mỗi lô;
   - nếu cần giữ `events` cho nhật ký kiểm toán thì ghi một tài liệu mỗi lô (mảng ≤ 20 mục), không phải một tài liệu mỗi sự kiện;
   - ghi lựa chọn vào STATUS.
4. **Rules:** `live/events` và `live/summary` chỉ Function (admin SDK) ghi; ai cũng đọc được. `live/segments`: trạm giữ lease ghi được, ai cũng đọc được.
5. **Quá 100 kết nối RTDB:** `GET /api/live` trả `summary` cùng 50 sự kiện cuối với header `Cache-Control: s-maxage=5, stale-while-revalidate=25` (CDN Vercel gánh). Client tự chuyển sang poll endpoint này mỗi 10 giây khi RTDB từ chối kết nối, hoặc khi đặt cờ `?lite=1`.
6. **QUOTA-01 đo lại**, cùng kịch bản của M1-HARDEN cộng 50 lượt vào ra. Báo số đo 30 phút, quy đổi ra ngày demo 8 giờ, và so với ngân sách. Test đỏ nếu quy đổi vượt ngân sách.
7. **Cập nhật PLAN §3 và §5** theo thiết kế mới (ngắn gọn).
8. **Kiểm cuối:** `npm run test:shared`, `test:functions`, `test:transport`, `test:transport:emu`, `emu:test`, `typecheck:api`. Emulator dùng cấu hình cổng riêng (xem prompt).

## Nghiệm thu

- Mọi test xanh; QUOTA-01 quy đổi một ngày demo nằm trong ngân sách.
- Commit cục bộ: `Người xem đọc RTDB, ghi theo lô, quota ngày demo trong ngân sách (M1-QUOTA)`.
