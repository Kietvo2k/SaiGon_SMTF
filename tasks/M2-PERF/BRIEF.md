# M2-PERF — Nhịp khung theo preset và chế độ Tiết kiệm không bật nhầm

Kế hoạch: [PLAN-2026-12 §6](../../docs/agent/PLAN-2026-12.md), `PERF-01` v2. Lát bổ sung sau khi đo tích hợp M2 (High 1920 chỉ đạt 25,8 FPS trên RTX 3060). Người làm: DeepSeek (code), Sonnet (review). Vòng sửa: 0/2.

## Chẩn đoán đã có

Số đo nằm ở `work/perf/integ-m2-report.md` trên máy điều phối; tóm tắt:

- **Trần 30 FPS:** `SMART_FPS_DEFAULT_32 = 30` (`smart-app-32.js` quanh dòng 399).
  - Scheduler chỉ vẽ khi đã qua ≥ 32,3 ms từ lần vẽ trước. Với rAF ~10 ms (màn 100 Hz), cứ 4 nhịp mới vẽ một lần, tức 40 ms, ra 25 FPS.
  - High và Lite cùng 25,6–25,8 FPS: trần chặn trước, không phải GPU.
- **Tiết kiệm tự bật nhầm:** `resource-monitor-32.js` tính `cpuPct = longTasksPerSec × 20`, nên 4 long task mỗi giây đã vượt 80% và bật Tiết kiệm (Auto 1366 kẹt ở 15 FPS). Probe High bật, tắt, rồi bật lại trong 80 giây.

## Phạm vi ghi

- `outputs/hcmc-poc/smart-app-32.js` (phần `smartFpsCap32` và hằng số FPS).
- `outputs/hcmc-poc/resource-monitor-32.js`.
- `outputs/hcmc-poc/frame-scheduler-32.js` (hoặc tệp scheduler M2-LOOP đã tạo).
- `outputs/hcmc-poc/webgpu-materials-24.js`: chỉ các dòng nối trần FPS và monitor (quanh 1263, 1387, 1393).
- Test tương ứng trong `outputs/hcmc-poc/test/`.
- `tasks/M2-PERF/`.

## Việc

1. **Trần theo preset:**
   - High: mặc định không trần (vẽ mỗi rAF), hoặc trần 60/120 tuỳ tham số `?fps=`;
   - Lite: trần 30;
   - Tiết kiệm: 15;
   - khi rảnh (không thao tác) được giảm như cũ.
2. **Nhịp khung đúng:** dùng lịch tích luỹ (`nextDue += interval`, bám lại khi lệch quá một khung) thay cho so sánh "đã qua ≥ X ms". Với rAF 100 Hz và trần 30, FPS thực phải ở khoảng 28–30, không phải 25. Viết test thuần Node mô phỏng rAF 60/100/144 Hz cho mỗi trần.
3. **Monitor không bật nhầm:**
   - `cpuPct` tính theo tổng thời lượng long task trong cửa sổ 2 giây (ms bận / ms cửa sổ), không phải số lượng × 20;
   - có trễ: bật khi vượt ngưỡng 3 giây liên tục, tắt khi dưới ngưỡng 5 giây;
   - High không tự bật Tiết kiệm trong 15 giây đầu sau `renderer-ready` (giai đoạn biên dịch pipeline);
   - người dùng chọn High thủ công thì không tự hạ, chỉ hiện gợi ý.
4. **Đo được:**
   - `performance.mark`/`measure` cho từng tác vụ của scheduler (sim, nhãn, camera, vẽ);
   - `window.__perf32.summary()` trả FPS, p95, tác vụ nặng nhất, số lần bật Tiết kiệm.
5. **Bất biến:** sim và hash 31A `c05ce91e` không đổi theo preset hay trần (sim chạy bước cố định, tách khỏi tần số vẽ).
6. **Kiểm thật:** chạy `npm run bench:3d -- --quality high --width 1920 --height 1080` và `npm run bench:3d -- --quality lite --width 1366 --height 768` trên máy này, ghi số vào STATUS. Mục tiêu High ≥ 50 FPS trên RTX 3060. Nếu chưa đạt thì ghi tác vụ nặng nhất từ `__perf32.summary()`.

## Nghiệm thu

- `npm run check` xanh; test nhịp khung và monitor mới xanh.
- Số bench High và Lite trong STATUS.
- Commit cục bộ: `Nhịp khung theo preset, Tiết kiệm không bật nhầm (M2-PERF)`.
