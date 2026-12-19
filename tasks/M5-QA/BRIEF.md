# M5-QA — Kiểm trình duyệt toàn luồng và soak

Kế hoạch: [PLAN-2026-12 §9 M5](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Chạy sau M5-DEPLOY, trên bản cục bộ (`npm run dev` với emulator). Người làm: Haiku (`browser-qa`, chỉ đọc).

## Phạm vi ghi

`tasks/M5-QA/` (báo cáo, ảnh PNG nhỏ hơn 300 KB), `work/qa/` (không commit).

## Việc

1. Ghi lại SHA đang kiểm và URL cục bộ.
2. **Luồng công dân:**
   - tra biển; hồ sơ; đổi hồ sơ mẫu; vi phạm;
   - nộp VietQR khi `notified`; biên lai; khiếu nại;
   - bản đồ; né kẹt; "Xem trên 3D".
3. **Luồng cán bộ:**
   - đăng ký → admin duyệt;
   - duyệt vi phạm: web công dân đổi trong ≤ 2 giây, không reload;
   - lệnh đèn `pending → applied`;
   - SOS; trang NĐ 13.
4. **3D:** Lite và High mở được; có số FPS từ `bench:3d`; lease hai tab.
5. **Chụp màn hình:**
   - mobile 375 px và desktop 1440 px;
   - console không lỗi;
   - network không gọi ra ngoài origin.
6. **Soak 30 phút:** trạm chạy cùng 3 tab xem; đếm đọc/ghi emulator, quy đổi theo ngày, so với PLAN §3.
7. **Báo cáo** `tasks/M5-QA/REPORT.md`: bảng luồng → kết quả → ảnh; lỗi kèm bước tái hiện. Không sửa mã.

## Nghiệm thu

- Báo cáo đủ luồng, có ảnh.
- Quota một ngày demo nằm trong ngân sách, hoặc ghi rõ vượt ở đâu.
