# M2-CAPTURE — Trạng thái

- Trạng thái: **done** (vòng sửa đã dùng: 0/2).
- Nhánh: `plan12/m2-capture`. Base: `85f7db3ec3e856e392405dd4bf2fba16ee30c688`.

## Đã thay đổi

- `outputs/hcmc-poc/camera-capture-32.js`
  - Thêm `createCaptureScheduler32` (thuần toán, chạy Node với đồng hồ giả): một hàng đợi chụp duy nhất.
    - Lịch gửi trạm: mỗi camera 1 khung / 5 s, lệch pha nửa khe (0,25 s; 0,75 s; …) nên không có 2 camera chụp cùng khung.
    - Camera đang xem: 2–5 fps theo preset (`window.__quality.streamFps`, mặc định 2), kẹp trong [2, 5].
    - `next(now, frameKey, { hidden, fps })` trả tối đa 1 camera / khung render (cùng `frameKey` → `null`).
    - Tab ẩn: bỏ lượt chụp camera đang xem, nhịp trạm giãn ×4; FPS dưới 24 (đọc `window.__quality?.fps` nếu có) giãn lịch thêm.
  - Thay 10 `setInterval` bằng một vòng rAF/timer trong `createCameraCapture32`; `setStream` / `setViewer` đăng ký camera đang xem; `setStationSchedule` bật lịch trạm; `dispose` hủy vòng và thu hồi URL.
  - Ảnh chụp: readback bất đồng bộ (`readRenderTargetPixelsAsync` khi có), nén JPEG trong Web Worker bằng `OffscreenCanvas.convertToBlob`; không có `OffscreenCanvas`/Worker thì fallback main-thread bằng `canvas.toBlob`.
  - Bỏ hoàn toàn `toDataURL`; khung trả về `{ blob, url, seq, t, w, h }`, có `URL.createObjectURL` và thu hồi khi khung trượt khỏi `latest`/`buffer` hoặc khi `dispose`. Độ phân giải giữ 1280×720.
  - `captureEvidence` vẫn render + chụp ngay (không xếp sau lịch trạm); ảnh bằng chứng kèm `blob` và chuỗi data URL cho transport hiện có, ghi chú chưa dùng object URL cho bằng chứng.
  - Biến đếm debug: `window.__captureDebug32` (và `capture.stats()`) gồm `captures`, `evidence`, `scheduled`, `captureErrors`, `byCamera`.
- `outputs/hcmc-poc/camera-encode-worker-32.js` (mới): nhận pixel RGBA, lật hàng khi backend WebGL, `OffscreenCanvas.convertToBlob` → Blob `image/jpeg`, trả về main thread.
- `outputs/hcmc-poc/station-client-32.js` (trong `startStationLoop32`, vùng stream/lịch gửi khung; không sửa dòng 1–60 và 430–450):
  - `streamAllOn` gọi `capture.setStationSchedule(on, ROT_GAP_MS)` thay cho 10 interval 1 fps; vẫn giữ lời gọi `setStream(id, on, 1)` để tương thích hợp đồng cũ (capture coi `fps < 2` là không tạo lượt chụp riêng).
  - Camera đang mở trong `streamAll` dùng `capture.setViewer(..., 2)` (fallback nếu stub không có).
  - `sendFrameTick` đổi Blob → base64 khi gửi trạm (vẫn nhận `f.jpeg` kiểu cũ cho test/stub), có cờ `sending` tránh chồng lượt.
  - Bỏ vòng chụp "trước vạch" 1 fps/camera trong `tick`; `latestFrame` do hàng đợi chụp cung cấp.
- `outputs/hcmc-poc/smart-app-32.js` (chỉ chú thích `streamAll`, dòng ~289–291): mô tả lịch gửi 1 khung / 5 s / camera + camera đang mở 2 fps; giữ `streamAll: true`.
- `outputs/hcmc-poc/test/camera-capture-32.test.mjs`: cập nhật stub `toBlob`, kiểm khung là Blob + object URL + thu hồi; thêm 6 test bộ lập lịch/nguồn.

## Kiểm chứng

- `node --test outputs/hcmc-poc/test/camera-capture-32.test.mjs`: 18/18 pass (gồm scheduler 60 s × 10 camera = 120 lần chụp, 1 camera xem 2 fps cộng thêm 120, tối đa 1 lần/khung, tab ẩn giảm ×4, FPS thấp giãn lịch, không `toDataURL`, worker `convertToBlob`).
- `node --test outputs/hcmc-poc/test/station-client-32.test.mjs`: 17/17 pass.
- `node --test "outputs/hcmc-poc/test/*.test.mjs"`: **271/271 pass, 0 fail, exit 0**; hash 31A `c05ce91e` giữ nguyên (các test `a1-metric-32`, `m5a-32`, `sim-state-32` pass).
- Lần chạy song song đầu có 1 lỗi tầng tệp `perception-32.test.mjs` (không test con nào đỏ); chạy riêng file đó 5/5 pass và lần chạy lại toàn bộ 271/271 pass.

### Đo trong trình duyệt thật (`?app=smart`, cổng 8843)

- Server tĩnh: `PORT=8843 python outputs/hcmc-poc/serve.py`; Chromium headless (Playwright), backend WebGPU, URL `http://127.0.0.1:8843/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac`.
- Vì máy không có backend trạm 8900, lần đo chính dùng route giả lập REST/WS cục bộ 8900 của Playwright để console sạch; không sửa repo/server.
- Kết quả ghi ở `tasks/M2-CAPTURE/qa-smart-8843.json`:
  - `captures` trên `window.__captureDebug32` trong 30 s: **112** (lần đầu không giả lập backend: 116). `scheduled` 112, `captureErrors` 0, `evidence` tự động 27.
  - Theo camera: `CAM-HX-001` 58 lần (đang xem 2 fps + lượt trạm), 9 camera còn lại mỗi camera 6 lần (1 khung / 5 s).
  - `consoleErrors` 0, `pageErrors` 0 (chỉ còn cảnh báo WebGPU/nền có sẵn, không phải lỗi).
  - Kiểm worker riêng: `camera-encode-worker-32.js?v=32a` được nạp làm Worker; `captureFrame('CAM-HX-002')` trả `blob` `image/jpeg` 60 018 byte, `w=1280`, `h=720`, URL `blob:http://…`, không có trường data URL.
- Đã tắt server tĩnh và trình duyệt sau khi đo (cổng 8843 trống).

## Giới hạn / rủi ro còn lại

- `outputs/hcmc-poc/scripts/qa-capture-32.cjs` (ngoài phạm vi lát) vẫn đọc `frame.jpeg` dạng data URL; cần cập nhật sang `blob`/`url` ở lát QA sau.
- Ảnh bằng chứng vẫn xuất thêm chuỗi data URL cho `transport.sendViolation` (hợp đồng `dataUrlToBlob32` nằm ngoài vùng được sửa của `station-client-32.js`); phần mã hóa chính đã bỏ `toDataURL`.
- Khi `streamAll` bật, `station-client` vẫn gọi `setStream(id, on, 1)` cho mọi camera để giữ test cũ; `camera-capture-32` bỏ qua `fps < 2` nên không tạo 10 interval/1 fps.
- Nhịp đo trong trình duyệt phụ thuộc GPU/tải máy; sai số 112–116 lần/30 s do các lượt đến hạn trùng trong lúc một lần chụp đang chạy.
