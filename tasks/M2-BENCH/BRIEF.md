# M2-BENCH — Đo hiệu năng 3D

Kế hoạch: [PLAN-2026-12 §6](../../docs/agent/PLAN-2026-12.md). Người làm: Haiku. Nhánh `plan12/m2-bench`. Vòng sửa: 0/2.

## Phạm vi ghi

`scripts/perf/` (mới), `tasks/M2-BENCH/`.

## Việc

1. Viết `scripts/perf/bench-3d.mjs`, **không dependency**: chỉ dùng Node 24 chuẩn, `WebSocket` global và `child_process`.
   - Tự khởi động server tĩnh: dùng `python outputs/hcmc-poc/serve.py` với `PORT` riêng, hoặc tự viết server tĩnh bằng `node:http` phục vụ gốc repo. Ưu tiên server Node để không phụ thuộc Python.
   - Mở Chrome (`C:/Program Files/Google/Chrome/Application/chrome.exe`, cho phép ghi đè bằng biến `CHROME`) với `--remote-debugging-port`, `--user-data-dir` tạm, cờ GPU `--enable-unsafe-webgpu --enable-gpu --ignore-gpu-blocklist --use-angle=d3d11`, kích cỡ cửa sổ theo tham số. Mặc định headless mới (`--headless=new`), có cờ `--headed`.
   - Điều khiển qua CDP: `Page.navigate`, `Runtime.evaluate`.
   - URL mặc định: `/outputs/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac`. Tham số `--url`, `--quality lite|high|auto` (thêm `&quality=` vào URL), `--width`, `--height`, `--warmup 20`, `--window 60`.
   - **Đo:**
     - thời gian vào cảnh: từ lúc điều hướng tới khi `window.__smartApp` hoặc canvas đã vẽ khung đầu; tìm dấu hiệu sẵn sàng trong code 3D, ghi rõ dùng dấu hiệu nào;
     - sau warmup, thu khoảng thời gian giữa các khung bằng `requestAnimationFrame` trong trang suốt cửa sổ đo;
     - tính median FPS, p95 frame time, số khung > 100 ms, `performance.memory.usedJSHeapSize` nếu có;
     - tên GPU qua `navigator.gpu.requestAdapter().info` hoặc WebGL `WEBGL_debug_renderer_info`; backend WebGPU hay WebGL2.
   - Ghi JSON vào `--out` (mặc định `work/perf/bench-<thời gian>.json`) kèm commit SHA, tham số, phần cứng. In bảng tóm tắt.
   - Luôn dọn Chrome và server khi xong hoặc lỗi.
2. Viết `scripts/perf/bench-3d.test.mjs`: test các hàm thuần (tính median, p95, đếm khung chậm, dựng URL), không mở trình duyệt.
3. **Chạy thực tế** trên máy này (RTX 3060) để lấy baseline cho hai lần: `--quality high --width 1920 --height 1080` và `--width 1366 --height 768`. Nếu chế độ headless không có GPU thật (tên adapter là SwiftShader), chạy lại với `--headed`. Ghi cả hai kết quả vào `tasks/M2-BENCH/STATUS.md`. `quality` hiện chưa được hỗ trợ trong app (lát M2-QUALITY làm), cứ truyền vào.
4. Chạy `node --test scripts/perf/bench-3d.test.mjs`, rồi commit cục bộ: `Script đo hiệu năng 3D không dependency (M2-BENCH)`.
