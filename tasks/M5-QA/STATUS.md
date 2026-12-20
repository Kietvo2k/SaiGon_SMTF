# M5-QA — Trạng thái

Nhánh: `plan12/m5-qa`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2 (vai trò `browser-qa` chỉ đọc mã, không sửa mã). Commit cục bộ, chưa push.

## Tệp đã đổi

- `tasks/M5-QA/REPORT.md`: báo cáo QA trình duyệt, 3D/FPS, request ngoài origin, console, soak 30 phút và quota, danh sách lỗi theo mức.
- `tasks/M5-QA/STATUS.md`: tệp này.
- `tasks/M5-QA/shots/`: 35 ảnh JPEG (mỗi ảnh < 300 KB): 28 ảnh có sẵn từ lượt trước + 7 ảnh mới (`m03`, `c06`, `c07`, `o08`, `o09`, `o10`, `p-3d-lease-hai-tab-viewer`).

## Kết quả lệnh kiểm

- `node scripts/agent/preflight.mjs --task M5-QA --role browser-qa`: thoát mã 1 — "Preflight: Vai trò chỉ đọc phải có phạm vi ghi trống." do `tasks/M5-QA/brief.json` có `writablePaths: ["tasks/M5-QA/"]` (lỗi cấu hình brief, mục L2 trong REPORT; không sửa brief vì ngoài phạm vi giao).
- `npm run check`: không chạy (lát chỉ đọc, không thay đổi mã nguồn; không có gì để cổng ci xác nhận thêm ngoài mã đang kiểm tại SHA `f165da8730523f5c9c78f3cfe31db6b3e5d68708`).
- Kiểm thực tế bằng trình duyệt (Chrome headless 2D + Chrome headed 3D, CDP) và soak 30 phút trên Firebase Emulator `demo-smtf`: kết quả chi tiết trong `tasks/M5-QA/REPORT.md`; log thô trong `work/qa/` (không commit).

## Trạng thái

`blocked` — hồ sơ QA đã đủ nhưng nghiệm thu sản phẩm chưa đạt:

1. **Chặn B1:** lệnh điều khiển đèn `pending → applied` không chạy với trạm 3D thật (trạm nhận sự kiện `command.created` không có `command_id`, báo `rejected · COMMAND_UNSUPPORTED`; cán bộ thấy lệnh hết hạn 10 s). Người xử lý gợi ý: M2-STATION / M1-TRANSPORT / M3-OFFICER (`outputs/hcmc-poc/station-client-32.js`, `shared/transport/firebase.ts`, `shared/transport/live.ts`, `server/routes/commands.ts`).
2. **Nặng N3:** quota ngày demo 8 giờ vượt ngân sách PLAN §3 trong soak 30 phút + 3 tab xem: Firestore ghi 19.344/8.000 (96,7 % giới hạn cứng 20.000), Function gọi 5.408/3.000 (toàn bộ `POST /api/station/events`, gom lô 1,63 bản ghi/lô), RTDB tải xuống ~483–617 MiB/300 MB (tab bản đồ nghe cả `live/segments` gồm `metrics`). Cần gom lô vi phạm dài hơn/lớn hơn và chỉ nghe `live/segments/heat`.
3. **Nặng N1/N2:** 3D mặc định tự bật "Tiết kiệm tài nguyên" và hạ Lite + 15 FPS trên RTX 3060 (chỉ số GPU proxy luôn vượt 70 %); vào cảnh High lần đầu 28,8–35,2 s (> 20 s ngưỡng `PERF-01` v2).

Luồng đạt: bản đồ 2D đọc số liệu trực tiếp từ trạm 3D thật (badge "Số liệu trực tiếp từ trạm STATION-3D-01", ô Trạng thái trực tiếp "Trạm 3D đang hoạt động"), nộp VietQR + biên lai, khiếu nại công dân, duyệt vi phạm cập nhật tab công dân 1.878 ms không reload, SOS 115, lease hai tab 3D, các luồng công dân/cán bộ/admin có sẵn ảnh, 0 lỗi console và 0 request ra ngoài origin.
