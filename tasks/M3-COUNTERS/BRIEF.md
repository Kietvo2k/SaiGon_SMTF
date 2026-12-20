# M3-COUNTERS — Web dùng chung bộ đếm `shared/rules`

Kế hoạch: [PLAN-2026-12 §7.2](../../docs/agent/PLAN-2026-12.md). Lát sửa sau QA ảnh ngày 20/12. Người làm: DeepSeek (code + test). Vòng sửa: 0/2.

## Vấn đề thấy trên ảnh

- Trang `/citizen`, hồ sơ mẫu 1: ô "Tổng tiền" ghi 18.000.000 đ với chú thích "Tổng mức thu của vi phạm chờ nộp", trong khi "Cần nộp" chỉ có 1.
- Web công dân vẫn tính bằng `computeCounters()` cục bộ (TODO trỏ M1-RULES). `shared/rules/counters` đã sửa xong (M1-RULES-FIX: tổng tiền chỉ tính vi phạm còn hiệu lực).
- QA không tìm thấy nút nộp VietQR ở vi phạm "Đã thông báo" của hồ sơ mẫu 2.

## Phạm vi ghi

- `outputs/smart-traffic/web/src/data/citizen.ts`, `src/data/officer.ts`.
- `outputs/smart-traffic/web/src/routes/citizen/` (trừ `map/`), `src/routes/officer/`.
- `outputs/smart-traffic/web/src/i18n/`.
- `outputs/smart-traffic/web/tsconfig*.json`, `vite.config.ts` (chỉ khi cần để import `shared/rules`).
- `tasks/M3-COUNTERS/`.

## Việc

1. **Một nguồn bộ đếm:** thay `computeCounters()` và mọi phép đếm hay cộng tiền trong web bằng `shared/rules/counters`.
   - Cách import: qua package `@smtf/shared` (thêm export `./rules` vào `shared/package.json` nếu cần; được phép sửa tệp này) hoặc alias Vite.
   - Bỏ cầu nối `.mjs` nếu không còn cần.
2. **Nhãn đúng nghĩa:**
   - "Tổng tiền" = tổng phạt của vi phạm còn hiệu lực;
   - "Cần nộp" kèm số tiền cần nộp (`sumDueAmount`);
   - "Hoàn tất" = số biên lai.

   Chuỗi VI/EN rõ ràng.
3. **Nút nộp:** vi phạm `notified` của hồ sơ mẫu có nút "Nộp phạt VietQR" mở được QR. Kiểm dữ liệu mẫu có ít nhất một vi phạm `notified` có mức phạt đã xác minh.
4. **Test Vitest:**
   - bộ đếm web bằng đúng `shared/rules` trên cùng dữ liệu mẫu (cả 3 hồ sơ);
   - vi phạm `cancelled` hoặc `dismissed` không vào tổng tiền;
   - hồ sơ mẫu có vi phạm `notified` thì có nút nộp và QR có CRC đúng.
5. **Kiểm:** typecheck, vitest và build của web; chụp lại `/citizen` desktop và mobile vào `tasks/M3-COUNTERS/` (PNG nhỏ hơn 300 KB).

## Nghiệm thu

- typecheck, test và build xanh; số trên ảnh khớp `shared/rules`.
- Commit cục bộ: `Web dùng chung bộ đếm shared/rules, nhãn và nút nộp đúng (M3-COUNTERS)`.
