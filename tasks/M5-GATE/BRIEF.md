# M5-GATE — Đủ suite release cho đặc tả v2

Kế hoạch: [PLAN-2026-12 §9 M5](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Chạy sau khi M1–M3 đã gộp. Người làm: Haiku (viết test), Sonnet (review). Vòng sửa: 0/2.

## Phạm vi ghi

`scripts/hardtest/`, `tasks/M5-GATE/`.

## Việc

1. **Bảng truy vết:** lập bảng mọi mã yêu cầu trong `docs/agent/PUBLIC-DEMO-SPEC.md` v2 → suite → trạng thái (`PASS`, `FAIL`, `BLOCKED`). Ghi bảng vào `tasks/M5-GATE/STATUS.md`.
2. **Suite còn thiếu:** viết trong `scripts/hardtest/release/`.
   - Test đọc mã và dữ liệu thật, không giả kết quả.
   - Mỗi suite có ít nhất một ca lỗi có kiểm soát (meta) để chứng minh test biết đỏ.
3. **Profile release:** `node scripts/hardtest/run.mjs --profile release` không còn `BLOCKED` vì thiếu suite.
   - `BLOCKED` vì cần máy hoặc dịch vụ thật (ví dụ đo FPS trên HD 520) thì ghi rõ lý do và lệnh tái hiện.
4. **Không sửa mã sản phẩm.** Thấy lỗi thì ghi vào STATUS kèm mã yêu cầu.

## Nghiệm thu

- `npm run check` xanh; profile `release` chạy hết.
- Commit cục bộ: `Đủ suite release cho đặc tả v2 (M5-GATE)`.
