# M3-CITIZEN — Hồ sơ công dân đầy đủ và nộp phạt VietQR

Kế hoạch: [PLAN-2026-12 §4.1, §7.2](../../docs/agent/PLAN-2026-12.md), nhóm tính năng 1 và 3. Chạy sau M3-SHELL. Người làm: DeepSeek (code), Haiku (test + QA). Vòng sửa: 0/2.

## Phạm vi ghi

- `outputs/smart-traffic/web/src/routes/citizen/` (trừ `map/`, thuộc M3-MAP).
- `outputs/smart-traffic/web/src/entries/citizen/` (được viết lại hoặc chuyển vào `routes/citizen`).
- `outputs/smart-traffic/web/src/data/citizen.ts`.
- `outputs/smart-traffic/web/src/i18n/` (thêm chuỗi).
- Router: chỉ thêm route con.
- `tasks/M3-CITIZEN/`.

**Không** sửa `src/data/traffic.ts` hay `src/shared/map/` (thuộc M3-MAP).

## Việc

1. **Bỏ trùng header:** trang công dân cũ có header riêng và CSS `citizen.css` đè lên AppShell (thấy rõ ở ảnh mobile 375 px của M3-SHELL). Viết lại giao diện bằng Tailwind + shadcn trong AppShell, rồi gỡ `citizen.css` khi không còn dùng.
2. **Adapter `src/data/citizen.ts`:** hồ sơ, biển liên kết, vi phạm, thanh toán, khiếu nại, thông báo.
   - Bây giờ gọi API cũ qua `lib/api.ts`.
   - Interface phải đủ để đổi sang `TrafficTransport` và Vercel Function sau này mà không sửa component.
   - Mọi bộ đếm tính bằng `shared/rules/counters` nếu đã có trên `main`. Nếu chưa có thì tính tại một hàm duy nhất `computeCounters()` và ghi TODO trỏ M1-RULES.
3. **Trang chủ công dân**, ngang chức năng trang tham chiếu nhưng không lặp lỗi của họ (PLAN §7.2):
   - **Thẻ định danh mẫu:** dữ liệu mẫu, có thể đổi giữa 2–3 hồ sơ mẫu. Không dùng tên hay logo VNeID.
   - **Điểm GPLX `/12`:** tính từ vi phạm `confirmed` trở đi. Không có ghi tay.
   - **Biển số liên kết:** thêm hoặc bỏ đúng chức năng biển số (lỗi tham chiếu: nút "Đổi" lại mở modal CCCD).
   - **Bộ đếm:** cần nộp, chờ xác minh, hoàn tất, tổng tiền. Tất cả đều là truy vấn.
   - **Danh sách hồ sơ vi phạm:**
     - có ảnh, điều luật và mức phạt lấy từ catalog;
     - trạng thái theo vòng đời; `needs_review` hiển thị "Chờ cán bộ xác minh", không có nút nộp;
     - có chi tiết và khiếu nại.
   - **Biểu phạt NĐ 168:** đọc từ catalog. Mức phạt hiển thị và mức thu phải khớp biểu phạt.
4. **Nộp phạt VietQR (nhóm 3):**
   - Dùng `PaymentQR` cục bộ trong `shared/ports`, vẽ QR thành SVG.
   - Tài khoản thụ hưởng là kho bạc mẫu trong catalog. Không bao giờ dùng tài khoản cá nhân.
   - Chỉ nộp được khi vi phạm ở trạng thái `notified`.
   - Bấm "Đã chuyển khoản" thì gọi adapter (tạm thời qua API cũ hoặc trạng thái cục bộ; sau này là `POST /api/payments`).
   - Biên lai sinh từ bản ghi thanh toán, nên trang Biên lai luôn khớp bộ đếm "Hoàn tất".
5. **VI/EN đầy đủ** cho mọi chuỗi mới.
6. **Lượt Haiku:**
   - Test Vitest:
     - bộ đếm khớp danh sách;
     - không có nút nộp khi chưa `notified`;
     - biên lai bằng số `paid`;
     - QR có CRC đúng;
     - đổi hồ sơ thì mọi số đổi theo.
   - QA trình duyệt (`vite preview`, cổng riêng): chụp desktop và mobile; console không lỗi; không gọi ra ngoài origin, trừ API cục bộ.

## Nghiệm thu

- typecheck, test và build xanh.
- Ảnh mobile không còn hai header.
- Commit cục bộ: `Hồ sơ công dân đầy đủ và nộp phạt VietQR (M3-CITIZEN)`.
