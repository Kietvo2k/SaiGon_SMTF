# M3-OFFICER — Cán bộ, admin và nhóm tính năng 4

Kế hoạch: [PLAN-2026-12 §7.2](../../docs/agent/PLAN-2026-12.md), nhóm 4. Chạy sau M3-SHELL. Người làm: DeepSeek (code), Haiku (test + QA). Vòng sửa: 0/2.

## Phạm vi ghi

- `outputs/smart-traffic/web/src/routes/officer/`, `src/routes/admin/`.
- `outputs/smart-traffic/web/src/entries/officer/` (được viết lại hoặc chuyển vào `routes/officer`).
- `outputs/smart-traffic/web/src/data/officer.ts` (adapter).
- `outputs/smart-traffic/web/src/i18n/` (thêm chuỗi).
- Router: chỉ thêm route con.
- `tasks/M3-OFFICER/`.

**Không** sửa `src/routes/citizen/`, `src/data/citizen.ts`, `src/data/traffic.ts`, `src/shared/map/`.

## Việc

1. **Bỏ trùng header** như M3-CITIZEN: viết lại bằng Tailwind + shadcn trong AppShell, gỡ CSS riêng khi không còn dùng.
2. **Adapter `src/data/officer.ts`:** danh sách vi phạm, chuyển trạng thái, khiếu nại, thống kê, điều khiển, nhật ký.
   - Bây giờ gọi API cũ qua `lib/api.ts`.
   - Interface đủ để đổi sang `TrafficTransport` (luồng sự kiện, không polling) và Vercel Function mà không sửa component.
   - Ghi TODO chỗ còn polling, trỏ sang M1-TRANSPORT.
3. **Trang cán bộ:**
   - hàng đợi vi phạm theo vòng đời (`needs_review` → xác nhận hoặc bác);
   - khiếu nại;
   - thống kê (recharts);
   - điều khiển đèn và VMS;
   - nhật ký.

   Mức phạt và mã vi phạm lấy từ catalog.
4. **Nhóm 4:**
   - đăng ký cán bộ kèm số định danh mẫu → trạng thái "Chờ duyệt";
   - trang `/admin`: danh sách chờ duyệt, nút duyệt hoặc từ chối (tạm thời bằng trạng thái cục bộ; sau này là `POST /api/officers/:uid/approve`);
   - nút SOS 115 dạng liên kết `tel:115`;
   - trang chính sách dữ liệu theo NĐ 13: dữ liệu mẫu, không gửi ảnh ra ngoài, quyền của chủ thể dữ liệu.

   Không dùng tên hay logo cơ quan thật (DECISIONS §6).
5. **VI/EN đầy đủ** cho mọi chuỗi mới.
6. **Lượt Haiku:**
   - test Vitest:
     - chuyển trạng thái chỉ hiện nút hợp lệ;
     - đăng ký → admin duyệt → vai trò đổi;
     - thống kê khớp danh sách.
   - QA trình duyệt (`vite preview`, cổng riêng):
     - chụp desktop và mobile;
     - console không lỗi;
     - không gọi ra ngoài origin, trừ API cục bộ.

## Nghiệm thu

- typecheck, test và build xanh.
- Ảnh mobile không còn hai header.
- Commit cục bộ: `Cán bộ, admin, đăng ký và chính sách dữ liệu (M3-OFFICER)`.
