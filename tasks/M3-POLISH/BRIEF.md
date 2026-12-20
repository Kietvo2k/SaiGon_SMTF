# M3-POLISH — Dùng thật web 2D và sửa chỗ vỡ, chen chúc

Yêu cầu chủ repo ngày 20/12/2026: những phần cần UI và thao tác trình duyệt tốt thì Sonnet vừa làm vừa kiểm. Người làm: Sonnet. Vòng sửa: 0/2.

Skill nên đọc:

- `F:/agent-skills/pool/fe/unslop-ui/SKILL.md`
- `F:/agent-skills/pool/fe/frontend-ui-engineering/SKILL.md`
- `F:/agent-skills/pool/fe/webapp-testing/SKILL.md`

## Phạm vi ghi

- `outputs/smart-traffic/web/src/`, trừ `src/data/traffic.ts`, `src/shared/map/` và `src/routes/citizen/map/` (chỉ sửa các tệp này nếu lỗi nằm hẳn trong đó, và ghi lý do vào STATUS).
- `outputs/smart-traffic/web/index.html`.
- `tasks/M3-POLISH/`.

**Không** sửa `shared/`, `server/`, `api/`, `firebase/`, `outputs/hcmc-poc/`: các lát khác đang chạy.

## Việc

1. **Dựng bản xem:**
   - build vào thư mục tạm ngoài repo;
   - `vite preview` cổng 8885: `node node_modules/vite/bin/vite.js preview --outDir <tạm> --port 8885 --strictPort` chạy trong `outputs/smart-traffic/web` (gói nằm ở `node_modules` gốc, đường dẫn tương đối `../../../node_modules/...`).
2. **Dùng thật từng luồng,** ở desktop 1440×900 và mobile 375×812, sáng/tối, VI/EN:
   - **Landing:** ba lối vào.
   - **Công dân:**
     - đổi 3 hồ sơ mẫu;
     - tra biển số, cảnh báo, tài khoản;
     - gắn và bỏ biển;
     - chi tiết vi phạm, khiếu nại;
     - nộp VietQR ở vi phạm "Đã thông báo": QR hiện, bấm "Đã chuyển khoản", biên lai xuất hiện, bộ đếm đổi đúng.
   - **Bản đồ:** chọn điểm đi và điểm đến, tuyến né kẹt, cảnh báo, "Xem trên 3D".
   - **Cán bộ:** hàng đợi xác nhận/bác, khiếu nại, thống kê, điều khiển, nhật ký.
   - **Đăng ký cán bộ → admin duyệt:** SOS 115, trang NĐ 13.
3. **Chấm khắt khe từng màn:**
   - chồng lấn, tràn chữ, nút nhỏ hơn 32 px;
   - khoảng trống vô nghĩa (ví dụ khung "Thông báo" trống to);
   - chữ thừa hoặc trùng;
   - số không khớp nhau giữa các màn;
   - luồng tắc (bấm không có phản hồi);
   - lỗi console.
4. **Sửa ngay,** rồi kiểm lại bằng thao tác thật. Ưu tiên luồng tắc, sau đó tới chồng lấn và tràn, cuối cùng là chữ thừa.
5. **Giữ xanh:** `tsc --noEmit`, `vitest run` và `vite build` của web. Test cũ chỉ sửa khi đổi chữ hiển thị.
6. **Ảnh trước và sau** cho mỗi màn đã sửa: PNG nhỏ hơn 300 KB, lưu vào `tasks/M3-POLISH/`.
7. **STATUS:** bảng luồng → trước → sau → bằng chứng (ảnh hoặc bước).

## Nghiệm thu

- Mọi luồng ở trên đi hết không tắc.
- Không chồng lấn ở 375 và 1440 px; console không lỗi.
- typecheck, test và build xanh.
- Commit cục bộ: `Dùng thật web 2D, sửa luồng tắc và bố cục chen chúc (M3-POLISH)`.
