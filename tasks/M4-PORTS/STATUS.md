# M4-PORTS — Trạng thái

Trạng thái: `ready` · Vòng 0/2 · Nhánh `plan12/m4-ports` · Base SHA `4b7ac8d5f4e6ff4c4ceb5152b0d5a063c19ae342`

## Tệp đã đổi

- `shared/ports/route.ts`, `route.contract.ts`, `route.test.mjs` — cổng `RouteProvider`, Dijkstra trên đồ thị truyền vào, trọng số theo mật độ.
- `shared/ports/payment-qr.ts`, `payment-qr.contract.ts`, `payment-qr.test.mjs` — cổng `PaymentQR`, payload VietQR + CRC16-CCITT, chuẩn hoá nội dung.
- `shared/ports/qr.ts` — encoder QR byte mode mức sửa lỗi M (phiên bản 1–15), tự viết, không phụ thuộc package ngoài.
- `shared/ports/notifier.ts`, `notifier.contract.ts`, `notifier.test.mjs` — cổng `Notifier`, hộp thư trong app, idempotent theo khoá.
- `shared/ports/assistant.ts`, `assistant.contract.ts`, `assistant.test.mjs` — cổng `Assistant` theo luật từ snapshot, không bịa số.
- `shared/ports/registry.ts`, `registry.test.mjs` — chọn adapter theo biến môi trường/tham số, mặc định bản cục bộ, chặn bật ngoài ở public/trình duyệt.
- `shared/ports/index.ts` — barrel xuất cổng và contract theo namespace.
- `integrations/README.md`, `docs/INTEGRATION.md` — hướng dẫn Nhóm B viết adapter, chạy test hợp đồng, biến môi trường, ràng buộc.
- `tasks/M4-PORTS/brief.json`, `tasks/M4-PORTS/STATUS.md`.

## Quyết định

- **QR:** tự viết `encodeQrMatrix` (byte mode, ECC M, v1–15, chọn mask theo điểm phạt, Reed–Solomon GF(256), format/version BCH). Không dùng package QR ngoài nên không thêm dependency, không cần `npm install`. Đã kiểm chứng độc lập bằng bộ giải mã thử ngoài repo: đọc format/version bits, giải xen kẽ khối, syndrome RS = 0 và giải ngược đúng nội dung cho các phiên bản 1, 7, 8, 13.
- **VietQR:** tag 00 `01`, 01 `12`, 38 (`00` `A000000727`, `01` BIN + số tài khoản, `02` `QRIBFTTA`), 53 `704`, 54 số tiền, 58 `VN`, 62.08 nội dung, 63 CRC16-CCITT (`0x1021`, init `0xFFFF`). Số tiền 0/âm/không nguyên bị từ chối `INVALID_AMOUNT`; `ref` bỏ dấu (đ → D), in hoa, chỉ giữ `A–Z 0–9` và khoảng trắng, tối đa 25 ký tự.
- **Route:** tham số `{ from, to, mode, avoid }`; đồ thị truyền vào nhà máy `createLocalRouteProvider(graph)`. Trọng số `durationS × (1 + 3 × density)`; `from === to` trả tuyến rỗng `found: true`; không có đường/không có nút trả `found: false` với số bằng 0. CO₂: car 120, motorbike 40, bicycle/walk 0 g/km. `avoid` nhận ID đoạn hoặc ID nút.
- **Notifier:** bản cục bộ chỉ ghi hộp thư (`inbox(to?)`), không gọi mạng; `key` idempotent trả cùng `id` và `deduplicated: true`.
- **Assistant:** luật từ snapshot (`traffic`/`penalties`/`application`, hoặc lồng trong `context.snapshot`), chỉ dùng số trong snapshot, có `sources`, `grounded: false` khi thiếu dữ liệu/ngoài phạm vi.
- **Registry:** mặc định `local`; adapter ngoài chỉ dùng khi `SMTF_ENABLE_EXTERNAL_ADAPTERS=true` và `SMTF_PORT_* = external`; `SMTF_RUNTIME=browser|public` luôn tắt; thiếu adapter ngoài đã đăng ký ném `PortConfigError`; `assertPublicDefaults` chặn bản public bật ngoài.
- Không đụng hằng số catalog/3D/web, không tạo `shared/package.json`, không tải mô hình/dữ liệu lớn, không gọi mạng, không đụng project Firebase thật.

## Kết quả lệnh kiểm

`node --test shared/ports/*.test.mjs` (đã chạy lại sau các sửa đổi):

```text
ℹ tests 26
ℹ suites 0
ℹ pass 26
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

`npm run check:docs`:

```text
check-docs: 59 tệp .md, 125 link tương đối, 0 lỗi.
```

`npm run check` (chạy một lần ở cuối; `check:docs` xanh và các bộ liên quan đều xanh; 4 mục đỏ do worktree thiếu dependency sẵn có, không phải lỗi mã của lát):

```text
check-docs: 59 tệp .md, 125 link tương đối, 0 lỗi.
[PASS] AGENT-PREFLIGHT Đạt đủ 7 ca.
[PASS] GATE-META Đạt đủ 17 ca.
[PASS] GATE-CROSS Đạt đủ 5 ca.
[PASS] SIM-REGRESSION Đạt đủ 284 ca. (hash 31A giữ nguyên)
[FAIL] WEB-TYPECHECK Lệnh kết thúc với mã 1. — Cannot find module ...outputs\smart-traffic\web\node_modules\typescript\bin\tsc
[FAIL] WEB-TEST Lệnh kết thúc với mã 1. — Cannot find module ...outputs\smart-traffic\web\node_modules\vitest\vitest.mjs
[FAIL] WEB-BUILD Lệnh kết thúc với mã 1. — Cannot find module ...outputs\smart-traffic\web\node_modules\vite\bin\vite.js
[FAIL] API-REGRESSION Lệnh kết thúc với mã 1. — python.exe: No module named pytest
```

Driver chạy `npm run check` trả mã khác 0 vì 4 mục trên; nguyên nhân là `outputs/smart-traffic/web/node_modules/` chưa cài trong worktree này và Python hệ thống không có `pytest`. Lát này không thêm dependency nên không cài/không sửa `package.json` hay `requirements`.

## Rủi ro còn lại

- Chưa có bộ giải mã QR thật (điện thoại/ZXing) trong môi trường để quét thử bằng ảnh; đã đối chiếu cấu trúc + giải mã độc lập trong Node. Nên quét thử bằng thiết bị thật ở bước nghiệm thu UI.
- Hợp đồng `RouteProvider` dùng điểm/đoạn mẫu `A,B,C,D,X,Y`; adapter ngoài cần truyền `options` (điểm đi/đến, `avoid`, cặp không có đường) khớp vùng dữ liệu của họ hoặc ánh xạ các ID này.
- Cổng `INTEG-01` ở profile `release` chưa có suite riêng trong `scripts/hardtest/release/` (ngoài phạm vi ghi của lát này); registry đã có `assertPublicDefaults` và test hợp đồng cho Nhóm B gọi lại.
