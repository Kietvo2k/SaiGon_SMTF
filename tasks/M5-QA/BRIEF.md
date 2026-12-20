# M5-QA — Kiểm trình duyệt toàn luồng và soak

Kế hoạch: [PLAN-2026-12 §9 M5](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Chạy sau M5-DEPLOY, trên bản cục bộ (`npm run dev` với emulator). Người làm: Sonnet (`browser-qa`, chỉ đọc, không sửa mã). Cập nhật 20/12/2026 sau M3-WIRE, M3-ROUTES, M3-MAP-LIVE.

## Phạm vi ghi

`tasks/M5-QA/` (báo cáo, ảnh PNG nhỏ hơn 300 KB), `work/qa/` (không commit).

## Việc

1. Ghi lại SHA đang kiểm và URL cục bộ.
2. **Luồng công dân:**
   - tra biển (khách, `GET /api/public/lookup`); hồ sơ; vi phạm;
   - tự đăng ký tài khoản mới; gắn biển rồi bỏ gắn;
   - nộp VietQR khi `notified`; biên lai; khiếu nại;
   - bản đồ; né kẹt; "Xem trên 3D";
   - **bản đồ đọc số liệu trực tiếp từ trạm 3D thật** (chưa ai kiểm): mở 3D `?app=smart&region=bac` giữ trạm, bản đồ 2D phải hiện nhãn "Số liệu trực tiếp từ trạm" và ô "Trạng thái trực tiếp" phải khớp nhãn đó.
3. **Luồng cán bộ:**
   - đăng ký → admin duyệt; đăng ký → admin từ chối;
   - duyệt vi phạm: web công dân đổi trong ≤ 2 giây, không reload;
   - lệnh đèn `pending → applied`;
   - SOS; trang NĐ 13.
4. **3D:** Lite và High mở được; có số FPS từ `bench:3d` (lưu ý: `--headed` bị ẩn cửa sổ nên không vẽ khung; đo FPS bằng Chrome headed qua CDP nếu cần); lease hai tab. Khung Browser của app bị ẩn thì rAF dừng, dùng Chrome headed qua CDP.
5. **Chụp màn hình:**
   - mobile 375 px và desktop 1440 px;
   - console không lỗi;
   - network không gọi ra ngoài origin.
6. **Soak 30 phút:** trạm chạy cùng 3 tab xem; đếm đọc/ghi emulator, quy đổi theo ngày, so với PLAN §3.
7. **Báo cáo** `tasks/M5-QA/REPORT.md`: bảng luồng → kết quả → ảnh; lỗi kèm bước tái hiện. Không sửa mã.

## Nghiệm thu

- Báo cáo đủ luồng, có ảnh.
- Quota một ngày demo nằm trong ngân sách, hoặc ghi rõ vượt ở đâu.
