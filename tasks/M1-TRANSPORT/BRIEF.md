# M1-TRANSPORT — TrafficTransport trên Firebase

Kế hoạch: [PLAN-2026-12 §5](../../docs/agent/PLAN-2026-12.md), hợp đồng v2. Chạy sau M1-FIREBASE, song song với M1-FUNCTIONS. Người làm: DeepSeek (code), Haiku (test). Vòng sửa: 0/2.

## Phạm vi ghi

`shared/transport/`, `shared/test/transport-*.test.mjs`, `package.json` gốc (script), `tasks/M1-TRANSPORT/`.

## Việc

1. `shared/transport/types.ts`: interface `TrafficTransport` theo hợp đồng v2:
   - `request`, `subscribe`, `readMedia`;
   - `snapshot()`;
   - `subscribe(topic, { sinceSeq })`;
   - `acquireStation()` / `releaseStation()`;
   - `sendCommand()` trả promise kết thúc ở `applied | rejected | expired`.
2. `shared/transport/firebase.ts`: bản cài đặt bằng Firebase JS SDK (modular).
   - `snapshot()` dùng truy vấn tổng hợp `count()`/`sum()` cho bộ đếm, không tải cả danh sách.
   - Nghe `events` theo `seq > last`.
   - Lưu `last seq` vào bộ nhớ, và vào `sessionStorage` khi có (bọc try/catch).
   - Khi mất kết nối thì resync từ `seq` đã lưu.
   - Lease trạm: transaction RTDB, gia hạn mỗi 5 giây, hết hạn sau 15 giây; giải phóng khi `pagehide`.
   - Lệnh: gọi `POST /api/commands`, rồi nghe `commands/{id}` cho tới trạng thái cuối, hoặc tự đánh `expired` sau 10 giây.
   - Kết nối emulator khi `import.meta.env` hoặc tham số cấu hình có `useEmulator`.
3. `shared/transport/memory.ts`: bản trong bộ nhớ, cùng interface, dùng cho test đơn vị của web và 3D.
4. Phiên public: `signInAnonymously`, ghi vào `sessions/{uid}` với giới hạn lượt ghi mỗi phút.
5. **Lượt Haiku:** test chạy trên emulator (`firebase emulators:exec`):
   - mất kết nối rồi resync không mất sự kiện và không lặp;
   - hai client tranh lease thì đúng một bên thắng, bên kia nhận được khi lease hết hạn;
   - lệnh không có ack thì thành `expired` đúng 10 giây (±1 giây);
   - `snapshot` khớp bộ đếm tính bằng `shared/rules/counters`;
   - test ngân sách (QUOTA-01): mô phỏng 30 phút trạm chạy cùng 20 người xem, đếm số lượt đọc/ghi Firestore qua emulator hoặc bằng bộ đếm bọc quanh SDK, rồi so với PLAN §3 quy đổi theo ngày.

## Nghiệm thu

- Test transport và test quota xanh.
- Commit cục bộ: `TrafficTransport trên Firebase với seq, lease và ack (M1-TRANSPORT)`.
