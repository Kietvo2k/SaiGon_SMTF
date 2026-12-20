# M2-PERF — Trạng thái

Nhánh: `plan12/m2-perf`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Ghi chú trước khi sửa (lệch phạm vi có kiểm soát)

- `npm run agent:start M2-PERF` in `Preflight: Đặc tả thiếu mục M2-PERF.` vì `docs/agent/PLAN-2026-12.md` không có dòng tiêu đề/mục bảng `M2-PERF` (lát bổ sung sau M2; chỉ `tasks/M2-PERF/BRIEF.md` nhắc tên). Không sửa `docs/` vì ngoài phạm vi ghi của brief; giữ `requirements: ["M2-PERF"]` đúng chỉ dẫn.
- `outputs/hcmc-poc/webgpu-materials-24.js`: ngoài các dòng nối trần FPS/monitor quanh 1263, 1387, 1393, đã chèn thêm `frameScheduler.mark(...)` cho bốn tác vụ `camera`, `sim`, `nhãn`, `vẽ` trong `render()` (quanh 1335–1371) để đạt mục 4 của brief (`performance.mark`/`measure` cho từng tác vụ scheduler và `window.__perf32.summary()`). Tệp này đã nằm trong phạm vi ghi của brief; chỉ thêm lời gọi đo, không đổi logic vẽ.

## Tệp đã đổi

- `outputs/hcmc-poc/frame-scheduler-32.js`: lịch tích luỹ `nextDue += interval` (bám lại khi lỡ quá một khung, neo lại khi đổi trần); `mark(name, fn)` đo bằng `performance.mark`/`measure` (tự dọn entry cũ, bộ đệm không phình); `stats()` / `resetStats()` trả FPS, p95 khung, tác vụ nặng nhất.
- `outputs/hcmc-poc/smart-app-32.js`: trần FPS theo preset (`smartFpsCap32({preset, fpsParam, savePower, idleMs})`), hằng số FPS mới, `parseSmartFpsParam32`; monitor tính `cpuPct` theo tổng thời lượng long-task trong cửa sổ 2 s, trễ 3 s/5 s theo thời gian, chưa `renderer-ready` không tự bật (mọi preset), High thêm 15 s sau `renderer-ready`, High thủ công chỉ gợi ý; `stats()` đếm số lần bật/gợi ý.
- `outputs/hcmc-poc/resource-monitor-32.js`: `resourceSample32` nhận `longTaskMs`/`windowMs`; GPU khi không trần tham chiếu 60 Hz; `createResourceWatch32` có `overMs=3000`, `underMs=5000`, `dtMs`, `isWarmup`, `canAutoSave`, `onSuggest`.
- `outputs/hcmc-poc/webgpu-materials-24.js`: nối `smartFpsCap32` theo preset hiện tại + `?fps=`; nối monitor (`presetOf`, `manualHigh`); `frameScheduler.mark` cho `camera`, `sim`, `nhãn`, `vẽ`; `window.__perf32.summary()` / `reset()`.
- `outputs/hcmc-poc/test/frame-scheduler-32.test.mjs`: thêm test nhịp tích luỹ rAF 60/100/144 Hz × trần 30/15/60/120/không trần, ca 100 Hz–30 FPS, hitch 500 ms bám lại, `stats()` + `performance.mark/measure`.
- `outputs/hcmc-poc/test/resource-monitor-32.test.mjs`: cập nhật công thức CPU theo thời lượng, trễ theo thời gian, làm nóng, High thủ công chỉ gợi ý, `installResourceMonitor32` làm nóng trước/sau ready.
- `outputs/hcmc-poc/test/perf-2-32.test.mjs`: cập nhật test trần FPS theo preset và `?fps=`.
- `tasks/M2-PERF/brief.json`: tạo từ template, `requirements: ["M2-PERF"]`, `round: 0`.
- `tasks/M2-PERF/STATUS.md`: tệp này.

## Quyết định

- **Trần theo preset:** High mặc định `Infinity` (`waitMs: 0`, vẽ mỗi rAF), High chỉ nhận `?fps=60` hoặc `?fps=120` (giá trị khác bỏ qua); Lite 30; `savePower` hoặc rảnh ≥ 60 s → 15 (thắng preset). `legacy` (quality cũ) xử như High không trần. Giữ tên `SMART_FPS_DEFAULT_32 = 30` làm alias của Lite cho tương thích.
- **Nhịp khung:** `nextDue += interval`; khi `t - nextDue >= interval` (lỡ quá một khung) đặt `nextDue = t + interval` để không bắn dồn; đổi trần thì neo `nextDue = lastDraw + interval`. Tab ẩn vẫn kẹp tối thiểu 1000 ms như cũ. Đo 100 Hz–trần 30 cho 29–30 FPS (test cố định).
- **Monitor:** làm nóng trước `renderer-ready` áp cho **mọi** preset (không chỉ High) vì giai đoạn biên dịch pipeline làm long-task/frame-time vượt ngưỡng; lần bench Lite đầu tiên bị tự bật Tiết kiệm ngay lúc nạp và kẹt 15,2 FPS, sau khi chặn trước ready thì đạt 34 FPS. Sau ready: High chờ thêm 15 s, Lite xét ngay. `manualHigh` = `qualityChoice.choice === 'high'` và nguồn `url`/`storage` (không tính `default`/`auto`).
- **Gợi ý High thủ công:** monitor không gọi `set(true)`, gọi `onSuggest` một lần mỗi đợt vượt và hiện dòng `.save-hint` trong `#smartHud32`; ẩn khi hết vượt hoặc khi Tiết kiệm đang bật.
- **Đo:** `scheduler.mark` gọi `performance.mark`/`measure` tên `perf32:<tác vụ>:start|end` và measure `perf32:<tác vụ>`, xoá entry cũ trước mỗi lần đo; `stats()` giữ vòng 240 mẫu. `window.__perf32.summary()` trả `fps`, `p95Ms`/`p95FrameMs`, `heaviestTask`, `tasks`, `saverActivations`, `saverSuggestions`, `saverActive`, `preset`, `capFps` (Infinity hiện là `Infinity` trong JS / `null` khi JSON), `manualHigh`.

## Kết quả lệnh kiểm

- `npm run agent:start M2-PERF`: `Preflight: Đặc tả thiếu mục M2-PERF.` (thiếu mục trong PLAN-2026-12, xem ghi chú; không sửa `docs/`).
- `npm run check`: `check-docs: 77 tệp .md, 149 link tương đối, 0 lỗi.`; `test:shared` 92/92 đạt; hardtest ci: `AGENT-PREFLIGHT` 7 ca đạt, `GATE-META` 17 ca đạt, `GATE-CROSS` 5 ca đạt, `SIM-REGRESSION` 309 ca đạt (gồm hash 31A `c05ce91e` trong `sim-state-32.test.mjs`), `WEB-TYPECHECK`/`WEB-TEST`/`WEB-BUILD` đỏ vì worktree thiếu `outputs/smart-traffic/web/node_modules/{typescript,vitest,vite}`, `API-REGRESSION` đỏ vì Python hệ thống không có `pytest` (`No module named pytest`). Các lỗi đỏ là thiếu phụ thuộc môi trường, không thuộc tệp của lát; cổng ci chưa xanh toàn phần.
- Test mục tiêu sau sửa cuối: `node --test outputs/hcmc-poc/test/frame-scheduler-32.test.mjs outputs/hcmc-poc/test/resource-monitor-32.test.mjs outputs/hcmc-poc/test/perf-2-32.test.mjs` → tests 38, pass 38, fail 0.
- `npm run bench:3d -- --quality high --width 1920 --height 1080` (headless-new, GPU ANGLE NVIDIA RTX 3060 D3D11, tải CPU máy khi đo 32% → 31%, có 4 agent khác chạy song song): median **103,1 FPS**, p95 **10,3 ms**, khung > 100 ms: **0**, số khung 5960, vào cảnh 23918 ms, Tiết kiệm tài nguyên đầu/cuối cửa sổ `false`, heap 170,3 MB. Đạt ngưỡng High ≥ 50 FPS.
- `npm run bench:3d -- --quality lite --width 1366 --height 768` (headless-new, RTX 3060, tải CPU khi đo 45% → 33%): median **34 FPS**, p95 **39,4 ms**, khung > 100 ms: **0**, số khung 1987, vào cảnh 10942 ms, Tiết kiệm đầu/cuối cửa sổ `false`, heap 159,7 MB. Đạt ngưỡng Lite ≥ 30 FPS. (Lần chạy trước khi chặn làm nóng trước ready: 15,2 FPS, Tiết kiệm `true` — đã sửa.)
- `window.__perf32.summary()` (script tạm ngoài repo, server tĩnh cổng 8867, High 1920×1080, 25 s làm nóng + 15 s đo, tải CPU 46% → 42%): `fps 100.526`, `p95Ms 10.2`, `heaviestTask = vẽ` (avg 7.905 ms, p95 9.4 ms, max 11.3 ms), `sim` avg 0.628 / p95 2 ms, `camera` avg 0.043 / p95 0.1 ms, `nhãn` avg 0.034 / p95 0.1 ms (118 mẫu), `saverActivations 0`, `saverActive false`, `manualHigh true`.
- `window.__perf32.summary()` (Lite 1366×768, cùng script/cổng 8867): `fps 30.031`, `p95Ms 39.4`, `heaviestTask = vẽ` (avg 2.259 ms, p95 2.8 ms), `sim` avg 1.002 / p95 2.1 ms, `camera` avg 0.043 ms, `nhãn` avg 0.026 ms, `saverActivations 0`, `saverActive false`, `preset lite`, `capFps 30`.
- Bất biến: sim và hash 31A `c05ce91e` không đổi (không sửa `city-traffic-sim-31.js`; `SIM-REGRESSION` đạt).

## Trạng thái

`ready` cho phần lát (mã, test mục tiêu và số bench đạt); cổng `npm run check` còn đỏ ở `WEB-TYPECHECK`/`WEB-TEST`/`WEB-BUILD`/`API-REGRESSION` do thiếu `node_modules` của web và `pytest` trong môi trường worktree — người xử lý: điều phối viên cài phụ thuộc web/pytest hoặc chạy cổng ở môi trường có sẵn các phụ thuộc đó. Ngoài ra `npm run agent:start M2-PERF` cần bổ sung mục `M2-PERF` vào `docs/agent/PLAN-2026-12.md` (ngoài phạm vi brief) nếu muốn preflight xanh.
