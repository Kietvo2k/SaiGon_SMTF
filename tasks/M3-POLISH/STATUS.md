# M3-POLISH — Trạng thái

Nhánh: `plan12/m3-polish`. Ngày: 2026-12-20. Vòng sửa đã dùng: 1/2. Commit cục bộ, chưa push.

## Luồng → trước → sau → bằng chứng

| Luồng | Trước | Sau | Bằng chứng |
|---|---|---|---|
| Công dân: "Nộp phạt VietQR" ở vi phạm Đã thông báo | Mở chi tiết nhưng giữ vị trí cuộn cũ, người dùng phải cuộn qua 3 ảnh bằng chứng mới thấy QR | Cuộn thẳng tới khung nộp phạt; mọi chuyển màn trong tab cuộn về đầu | `citizen-pay-mobile-before/after.png` |
| Công dân: nội dung chuyển khoản | QR ghi `NP VI S01 01`, biên lai ghi `NOP PHAT VI-S01-01` (hai số khác nhau) | Cùng một chuỗi `NP VI S01 01` ở QR và biên lai (`data/citizen.ts`) | Bước: nộp VI-S01-01, mở biên lai |
| Công dân: biên lai → quay về hồ sơ | Banner "Đã ghi nhận thanh toán…" còn mãi trên trang chủ | Banner xóa khi quay về | Bước thao tác |
| Công dân: khung Thông báo (1440 px) | Khung trống kéo cao bằng khung Biển số | `items-start`, khung chỉ cao đúng nội dung | `citizen-notif-desktop-before/after.png` |
| Công dân: bản đồ né kẹt | Không có lối vào từ giao diện (chỉ gõ URL) | Nút "Bản đồ né kẹt" ở đầu trang công dân | Bước: bấm nút, tới /citizen/map |
| Cán bộ: hàng đợi vi phạm (375 px) | Bảng ép cột, chữ "Lỗi" rớt 12 dòng, nút Xác nhận bị cắt mép | Mỗi dòng xếp thành thẻ, nút đủ chỗ | `officer-violations-mobile-before/after.png` |
| Cán bộ: bảng đèn (375 px) | Cột hẹp, "Xanh (nhóm 0)" rớt dòng | Xếp thành thẻ | `officer-controls-mobile-before/after.png` |
| Cán bộ: chữ thừa | "(needs_review)" lộ ra ở mô tả và bộ lọc; câu "Chỉ hiện thao tác hợp lệ" lặp 2 lần; thẻ bản mẫu có tiêu đề trùng nút | Bỏ mã kỹ thuật, bỏ câu lặp, tiêu đề thẻ là "Dùng thử bản mẫu" | Văn bản màn hình |
| Tab (dự báo +15/+30/+60) | Cao 28 px | Tối thiểu 32 px (`components/ui/tabs.tsx`) | Kiểm tự động |

Kiểm tự động ở 375 và 1440 px (trang chủ, công dân, cán bộ bản mẫu, admin, bản đồ, NĐ 13): không tràn ngang, không nút dưới 32 px, trừ nhãn HX-xx trên bản đồ (do MapLibre vẽ). Console không lỗi (CDP).

## Chưa đi được hoặc còn lại

- Tra biển số, cảnh báo giao thông, đăng nhập/đăng ký công dân và cán bộ thật gọi API `127.0.0.1:8900`; nhánh này không có backend và không có Firebase CLI, nên các màn này chỉ hiện thông báo lỗi kết nối rõ ràng (không treo). Cần kiểm lại khi API Firebase nối vào.
- Luồng đăng ký cán bộ → admin duyệt: màn admin dùng dữ liệu mẫu và hiển thị đúng ở 375/1440 px; chưa đi trọn luồng nối hai màn.
- Bản đồ 2D: khung bản đồ chừa nhiều khoảng trắng quanh vùng dữ liệu ở 375 px (do cách fit bounds, nằm trong `routes/citizen/map/`, không sửa). Chưa thử "Xem trên 3D" và bố cục sáng/EN từng màn.
- Chưa kiểm hết chế độ sáng và EN từng màn.

## Kết quả lệnh kiểm

- `npm run agent:start M3-POLISH`: đã in READY.
- web: `tsc --noEmit` sạch; `vitest run` 21 tệp, 116 test xanh; `vite build` xanh.

## Trạng thái

`ready` (phần đã làm); các mục "Chưa đi được" ghi ở trên.
