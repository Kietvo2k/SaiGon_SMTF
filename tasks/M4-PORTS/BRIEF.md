# M4-PORTS — Cổng tích hợp cho Nhóm B

Kế hoạch: [PLAN-2026-12 §8](../../docs/agent/PLAN-2026-12.md), đặc tả v2 `INTEG-01`. Người làm: DeepSeek (code), Haiku (test). Nhánh `plan12/m4-ports`. Vòng sửa: 0/2.

## Phạm vi ghi

`shared/ports/` (mới), `integrations/README.md` (mới), `docs/INTEGRATION.md` (mới), `tasks/M4-PORTS/`.

**Không** tạo `shared/package.json` (lát M1-CATALOG làm). Không sửa web hay 3D; việc nối vào web làm ở M3.

## Việc

1. **Bốn cổng**, viết TypeScript chỉ dùng cú pháp erasable (không `enum` và `namespace`):
   - `RouteProvider.route({ from, to, mode, avoid })`: trả lộ trình gồm đoạn, thời gian, khoảng cách, CO₂ ước tính. **Bản cục bộ:** Dijkstra hoặc A* trên road graph khu Bắc, nhận vào dưới dạng tham số (không tự đọc tệp), có trọng số theo mật độ đoạn để né kẹt.
   - `PaymentQR.create({ amount, ref, account })`: trả chuỗi EMVCo/VietQR và dữ liệu để vẽ QR. **Bản cục bộ:** tự sinh payload VietQR, có CRC16-CCITT đúng chuẩn, dùng tài khoản kho bạc mẫu truyền vào. Không gọi mạng. Thêm hàm vẽ QR ra ma trận bit (tự viết encoder QR byte mode, hoặc dùng một package nhỏ không phụ thuộc mạng; ghi tên package vào STATUS).
   - `Notifier.send({ to, channel, template, data })`. **Bản cục bộ:** ghi vào hộp thư trong app; không gửi Telegram hay email.
   - `Assistant.ask({ question, context })`. **Bản cục bộ:** trả lời theo luật từ snapshot (kẹt xe, mức phạt, trạng thái hồ sơ), không dùng LLM.
2. `shared/ports/registry.ts`: chọn adapter theo cấu hình (biến môi trường hoặc tham số). Mặc định là bản cục bộ. Adapter ngoài chỉ bật khi có cấu hình, và khoá API chỉ đọc phía Vercel Function.
3. **Test hợp đồng** cho mỗi cổng, viết dạng hàm `runContractTests(adapter)` để Nhóm B gọi lại với adapter của họ. Chạy với bản cục bộ.
   - `RouteProvider`: tuyến tồn tại, né đoạn bị chặn.
   - `PaymentQR`: CRC đúng, số tiền và nội dung đúng; dùng vector mẫu của chuẩn VietQR nếu có.
   - `Notifier`: idempotent theo khoá.
   - `Assistant`: không bịa số ngoài snapshot.
4. `docs/INTEGRATION.md`: hướng dẫn Nhóm B, ngắn gọn.
   - Interface từng cổng.
   - Cách viết adapter trong `integrations/<tên>/`.
   - Cách chạy test hợp đồng.
   - Biến môi trường.
   - Ràng buộc: bản public mặc định tắt adapter ngoài; tuân NĐ 13; không gửi dữ liệu cá nhân thật ra ngoài.
   - Cách thả mô hình vào `models/` (trỏ sang `models/README.md`, do lát M4-MODEL-SLOT viết).
5. **Lượt Haiku:** chạy và bổ sung test hợp đồng, thêm ca biên:
   - `RouteProvider`: điểm đi trùng điểm đến; không có đường.
   - `PaymentQR`: số tiền 0 hoặc âm bị từ chối; nội dung có dấu tiếng Việt được chuẩn hoá đúng quy định.

## Nghiệm thu

- `node --test shared/ports/*.test.mjs` xanh.
- `docs/INTEGRATION.md` qua `npm run check:docs`.
- Commit cục bộ: `Bốn cổng tích hợp và test hợp đồng cho Nhóm B (M4-PORTS)`.
