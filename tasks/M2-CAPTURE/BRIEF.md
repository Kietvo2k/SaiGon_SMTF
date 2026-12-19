# M2-CAPTURE — Chụp camera theo nhu cầu

Kế hoạch: [PLAN-2026-12 §6](../../docs/agent/PLAN-2026-12.md). Người làm: DeepSeek. Nhánh `plan12/m2-capture`. Vòng sửa: 0/2.

## Phạm vi ghi

- `outputs/hcmc-poc/camera-capture-32.js`.
- `outputs/hcmc-poc/camera-encode-worker-32.js` (mới).
- `outputs/hcmc-poc/station-client-32.js`: **chỉ** phần stream và lịch gửi khung (khoảng dòng 470–520). Không sửa dòng 1–60 và dòng 430–450, vì lát M1-CATALOG sửa ở đó.
- `outputs/hcmc-poc/smart-app-32.js`: **chỉ** dòng khoảng 285–295 (`streamAll`).
- Test `outputs/hcmc-poc/test/camera-capture-32.test.mjs`, `tasks/M2-CAPTURE/`.

## Hiện trạng

Chế độ smart đặt `streamAll: true` (`smart-app-32.js:290`), bật `setStream(id,true,1)` cho cả 10 camera (`station-client-32.js:503`), và mỗi camera có một `setInterval` (`camera-capture-32.js:371`). Kết quả là khoảng 10 lần render toàn cảnh 1280×720 mỗi giây, mỗi lần đều readback và `toDataURL` JPEG trên main thread. Trong khi đó chỉ gửi 1 khung mỗi 5 giây mỗi camera (`station-client-32.js:483`).

## Việc

1. Một hàng đợi chụp duy nhất thay cho 10 `setInterval`.
   - Một camera chỉ được chụp khi:
     - (a) đến lượt gửi khung lên trạm (mỗi camera 1 khung / 5 giây, trải đều để không bao giờ chụp 2 camera trong cùng một khung hình); hoặc
     - (b) camera đang được người xem mở, khi đó 2–5 khung/giây theo preset.
   - Tối đa 1 lần chụp mỗi khung render.
2. Readback bất đồng bộ (dùng API async readback có sẵn của three r186 WebGPU). Nén JPEG trong worker bằng `OffscreenCanvas.convertToBlob`. Có fallback main-thread khi không có `OffscreenCanvas`. Bỏ `toDataURL`; dùng Blob và object URL, thu hồi URL đúng lúc.
3. Khi tab ẩn: chỉ giữ lịch gửi trạm, nhịp giảm ×4. Khi FPS tụt dưới ngưỡng (đọc từ `window.__quality?.fps` nếu có, không bắt buộc): giãn lịch.
4. Bất biến:
   - độ phân giải camera giữ 1280×720;
   - ảnh bằng chứng vi phạm (`captureEvidence`) vẫn chụp ngay khi có vi phạm, không qua hàng đợi chậm;
   - hash 31A `c05ce91e` giữ nguyên.
5. Test Node cho bộ lập lịch (đồng hồ giả):
   - trong 60 giây với 10 camera và không ai xem: đúng khoảng 120 lần chụp (±10%), không có 2 lần chụp trong cùng một khung;
   - có 1 camera đang xem ở 2 khung/giây: cộng thêm khoảng 120.
6. Kiểm `node --test "outputs/hcmc-poc/test/*.test.mjs"` xanh. Mở `?app=smart` qua server tĩnh (cổng 8843), console không lỗi, đếm số lần chụp trong 30 giây bằng biến đếm debug và ghi vào STATUS.
7. Ghi `tasks/M2-CAPTURE/STATUS.md`, rồi commit cục bộ: `Chụp camera theo nhu cầu, nén JPEG trong worker (M2-CAPTURE)`.
