# M2-LOOP — Trạng thái bàn giao

- Nhánh: `plan12/m2-loop`
- Worktree: `F:\File\FileLapTrinhF\SaiGon_SMTF-wt\plan12-m2-loop`
- Brief: `tasks/M2-LOOP/BRIEF.md`
- Vòng sửa đã dùng: **1/2** (lần kiểm đầu: 1 ca kỳ vọng sai trong test đồng hồ giả đã sửa; sau QA trình duyệt bổ sung neo `left/top` một lần cho nhãn trước khi định vị bằng `translate3d`). Không sửa mô phỏng/luật/đèn.
- Trạng thái: **ready** — toàn bộ suite Node xanh, QA trình duyệt cổ điển 31A và smart chạy được.

## Đã đổi

1. `outputs/hcmc-poc/frame-scheduler-32.js` (mới, thuần JS):
   - `createFrameScheduler32(options)`: tầng `every-frame`, `hz:N` (ví dụ `hz:4`, `hz:1`), `idle`; ngân sách `frameBudgetMs` (mặc định 6 ms) chỉ chạy `idle` khi còn thời gian; `add()` trả hàm huỷ; `configure()`; `dispose()`; lỗi một tác vụ không làm dừng khung.
   - Tab ẩn (`isHidden()` / `document.hidden`): `every-frame` hạ còn 1 Hz, `hz:N` giãn khoảng ×4 (`hz:4` → 1 s, `hz:1` → 4 s), `idle` dừng.
   - Trần FPS: tác vụ đăng ký `{ draw: true }` chịu `getCap()` trả `{fps, waitMs}`/số FPS; scheduler tính `drawDt` kẹp `drawDtClampS` (0,25 s cho app smart). Các tác vụ `every-frame` khác vẫn chạy mỗi khung để đo thời gian khung/đèn/mưa như cũ.
   - `getSharedFrameScheduler32()`: một instance dùng chung, gắn listener `visibilitychange`, đặt `globalThis.__smtfFrameScheduler32`, gỡ listener khi `dispose()`.
   - Không dùng `requestAnimationFrame` trực tiếp: scheduler được `renderer.setAnimationLoop(frameScheduler.frame)` gọi.
2. Gộp 4 vòng rAF + heat vào scheduler:
   - `traffic-signals-32.js`: `installSignals32` đăng ký `every-frame`; `signals.dispose` huỷ đăng ký.
   - `kpi-panel-32.js`: bộ đếm khung của HUD đăng ký `every-frame`; `panel.dispose` huỷ.
   - `flood-ui-25.js`: `renderRain` đăng ký `every-frame`; khi `!rainPlaying && rainMm <= 0` không `clearRect`/`fillRect` (chỉ xoá đúng một lần nếu trước đó đã vẽ).
   - `smart-app-32.js`: `installHeat32` chạy `heatTick` ở `hz:4`; `installResourceMonitor32` đo `onFrame` ở `every-frame`; cả hai gỡ bằng hàm huỷ trong `dispose()`.
   - `webgpu-materials-24.js`: `render` là tác vụ `every-frame` `{draw:true}`; trần FPS smart nằm trong scheduler qua `getCap`; chế độ cổ điển 31A giữ `dt = min(0,05, …)` như cũ, app smart lấy `drawDt` kẹp 0,25 s từ scheduler.
3. `updateLabels()` (`webgpu-materials-24.js`, trong vùng 1200–1300):
   - Cache rect các bảng UI che nhãn; làm mới khi resize / pointerup / keyup / thuộc tính `hidden,class,style` của bảng đổi (MutationObserver), không đo lại mỗi nhịp 120 ms.
   - Cache kích thước nhãn (`offsetWidth/offsetHeight`) theo `textContent`, chỉ đo lại khi nội dung đổi.
   - Chiếu vị trí bằng toán (`pos.clone().project(camera)`), kiểm chồng lấn bằng rect tính từ kích thước cache.
   - Ghi DOM theo lô sau pha đọc: `transform: translate3d(x, y, 0) translate(-50%, -50%)`, ẩn/hiện bằng `visibility` + `opacity`, không đổi `display`.

## Kiểm chứng

- `node --test outputs/hcmc-poc/test/frame-scheduler-32.test.mjs`: **13/13 PASS** (đồng hồ giả; tầng, nhịp, tab ẩn, ngân sách, trần FPS/dt, lỗi, huỷ, dispose, singleton).
- Các suite liên quan chạy cùng: `traffic-signals`, `smart-app`, `heat-live`, `perf-2`, `resource-monitor`: **41/41 PASS**.
- `node --test "outputs/hcmc-poc/test/*.test.mjs"`: **278/278 PASS, 0 FAIL, EXIT=0** (các file `violation-32`/`violation-natural-32` nặng nên một lượt chạy bị giới hạn thời gian công cụ cắt giữa chừng; lượt chạy lại với thời hạn dài hơn hoàn tất xanh). Các lượt bị cắt không ghi nhận lỗi sản phẩm.
- Hash cổ điển 31A `c05ce91e`: đã xanh trong lượt chạy toàn bộ — `sim-state-32` ("hash cổ điển 31A không đổi (không truyền gì, sau 300 bước): c05ce91e"), `a1-metric-32`, `demand-respawn-32`, `m5a-32` ("hạn chế làn không đổi hash cổ điển … c05ce91e"); không chạm `city-traffic-sim-31.js` hay dữ liệu mô phỏng.
- Trình duyệt (Chrome headless qua CDP, server tĩnh `PORT=8841 python outputs/hcmc-poc/serve.py`, đã tắt khi xong):
  - Cổ điển `?v=31a&view=overview`: `state=ready`; scheduler 2 tác vụ (render + mưa); 20 nhãn (6 hiện), định vị `translate3d`, `labelDisplaySet=0`; trong 1,5 s nghỉ đo được **0** lần gọi `getComputedStyle`, **0** lần `getBoundingClientRect` (số đếm lấy trước khi QA tự đọc nhãn); `consoleErrors=[]`.
  - Smart `?v=32a&app=smart&view=overview`: `state=ready`; scheduler 6 tác vụ (render, mưa, đèn, HUD, heat `hz:4`, monitor); 13 module smart đủ, `__perf2_monitor` có; 11 nhãn (3 hiện), `translate3d`, `labelDisplaySet=0`; 1,5 s nghỉ: **0** `getComputedStyle`, **0** `getBoundingClientRect`; không có exception/pageerror JS.
  - Ghi chú console smart: 6 dòng `ERR_CONNECTION_REFUSED http://127.0.0.1:8900/api/v1/auth/login` do backend trạm không chạy trong QA tĩnh (ngoài phạm vi lát), không phải lỗi mã. Headless phần mềm chạy ~1–11 FPS nên bộ tiết kiệm tài nguyên tự chuyển Lite và trang tải lại theo luồng sẵn có.
  - Nút mưa: bật mưa có `clearRect/fillRect` trên `#rainFx` (lượt đo sớm 2 lần trong 900 ms ở ~3 FPS), sau khi đưa mưa về 0 và dừng: 0 lần xoá/vẽ trong 900 ms.
- `grep -n "requestAnimationFrame" outputs/hcmc-poc/*-32.js outputs/hcmc-poc/flood-ui-25.js`: **rỗng** — không còn rAF trực tiếp; chỉ còn một `renderer.setAnimationLoop(frameScheduler.frame)` trong `webgpu-materials-24.js:1332`. Scheduler không tự gọi `requestAnimationFrame` mà do `setAnimationLoop` dẫn khung.

## Lệnh tái hiện

```powershell
node --test outputs/hcmc-poc/test/frame-scheduler-32.test.mjs
node --test "outputs/hcmc-poc/test/*.test.mjs"
# QA trình duyệt: chạy server cổng 8841 rồi tải
# http://127.0.0.1:8841/hcmc-poc/webgpu-materials-24.html?v=31a&view=overview
# http://127.0.0.1:8841/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&view=overview
# và tắt server/Chrome sau khi xong.
```

## Rủi ro và giới hạn còn lại

- `smart-app-32.js` chỉ được sửa trong vùng heat (~dòng 325) và resource monitor (~dòng 549) theo brief; hai vòng này lấy scheduler dùng chung qua `globalThis.__smtfFrameScheduler32` (module scheduler được nạp trước bởi flood-ui/main trong trình duyệt). Nếu gọi `installHeat32`/`installResourceMonitor32` đơn lẻ ở Node không có scheduler thì tác vụ không được đăng ký (không có rAF thay thế).
- Heat đổi từ `tabHidden32.hidden` sang `document.hidden` của scheduler (cùng nguồn sự kiện trong trình duyệt); khi ẩn tab nhịp heat là 1 Hz như trước.
- `smartFrame.lastDraw()`/`setLastDraw()` còn trong đối tượng smart nhưng vòng vẽ không dùng nữa (trần FPS và mốc vẽ nằm trong scheduler).
- Nhãn ẩn dùng `visibility/opacity` thay vì `display:none`: không còn bị loại khỏi layout, nhưng `#labels` đã `aria-hidden` và `pointer-events:none`; kích thước cache đo bằng `offsetWidth/offsetHeight`.
- Không chạy được preflight: thiếu `work/smtf-agent/briefs/M2-LOOP.json` trong worktree (lệnh báo ENOENT); đã đối chiếu `tasks/M2-LOOP/BRIEF.md`, `AGENTS.md`, `RULES.md`, `HANDOFF.md` và mục 6 kế hoạch.
- QA smart không chạy backend trạm (cổng 8900) nên có log mạng bị từ chối; cần backend khi nghiệm thu luồng trạm đầy đủ.

## Cập nhật kết quả toàn bộ suite

- `node --test "outputs/hcmc-poc/test/*.test.mjs"` → `ℹ tests 278`, `ℹ pass 278`, `ℹ fail 0`, `EXIT=0`.
- Đã tắt server tĩnh cổng 8841 và Chrome QA; kiểm `netstat` cổng 8841 không còn listener.
