# M2-LOOP — Một vòng lặp, nhãn không thrash

Kế hoạch: [PLAN-2026-12 §6](../../docs/agent/PLAN-2026-12.md). Người làm: DeepSeek. Nhánh `plan12/m2-loop`. Vòng sửa: 0/2.

## Phạm vi ghi

- `outputs/hcmc-poc/frame-scheduler-32.js` (mới).
- `outputs/hcmc-poc/webgpu-materials-24.js`: **chỉ** vùng vòng lặp `render()`, trần FPS và `updateLabels()` (khoảng dòng 1200–1300). Không sửa vùng khởi tạo renderer và bóng (dòng 1–120), vì lát M2-QUALITY sửa vùng đó.
- `outputs/hcmc-poc/traffic-signals-32.js`, `kpi-panel-32.js`, `flood-ui-25.js`.
- `outputs/hcmc-poc/smart-app-32.js`: **chỉ** resource monitor (khoảng dòng 549) và vòng heat (khoảng dòng 325). Không sửa dòng 140–300.
- Test mới `outputs/hcmc-poc/test/frame-scheduler-32.test.mjs`, `tasks/M2-LOOP/`.

## Việc

1. `frame-scheduler-32.js`: một scheduler duy nhất chạy trong `renderer.setAnimationLoop`. Cho đăng ký tác vụ theo tầng:
   - `every-frame`;
   - `hz:N`, ví dụ 4 Hz hoặc 1 Hz;
   - `idle`, chạy khi còn ngân sách thời gian trong khung.
   Có ngân sách ms cho mỗi khung, hạ nhịp khi `document.hidden`, có `dispose()`. Thuần JS, test được trong Node bằng đồng hồ giả.
2. Chuyển 4 vòng `requestAnimationFrame` riêng sang scheduler:
   - `traffic-signals-32.js:312`
   - `kpi-panel-32.js:129`
   - `flood-ui-25.js:140-142`: không xoá và vẽ canvas mưa khi không mưa
   - `smart-app-32.js:549`
   Vòng heat dùng `setTimeout` 250 ms ở `smart-app-32.js:325` cũng chuyển sang tầng `hz:4`. Trần FPS hiện có (`webgpu-materials-24.js:1234-1240`) nằm trong scheduler.
3. `updateLabels()` (`webgpu-materials-24.js:1213-1232`):
   - bỏ `getComputedStyle` và `getBoundingClientRect` lặp lại;
   - cache kích thước nhãn, chỉ đo lại khi nội dung đổi;
   - chiếu vị trí bằng toán;
   - ghi DOM theo lô bằng `transform: translate3d`;
   - ẩn bằng `visibility` hoặc `opacity`, không đổi `display` rồi đo lại.
4. Chế độ cổ điển 31A (mở `webgpu-materials-24.html` không có `app=smart`) phải chạy như cũ. Hash 31A `c05ce91e` giữ nguyên.
5. Kiểm:
   - `node --test "outputs/hcmc-poc/test/*.test.mjs"` xanh.
   - Mở trang trên Chrome qua server tĩnh (`python outputs/hcmc-poc/serve.py`, cổng riêng 8841) và kiểm console không lỗi. Có thể dùng script nhỏ qua CDP hoặc `chrome --headless=new --dump-dom`.
   - `grep -n "requestAnimationFrame" outputs/hcmc-poc/*-32.js outputs/hcmc-poc/flood-ui-25.js` chỉ còn trong scheduler, hoặc có giải thích trong STATUS.
6. Ghi `tasks/M2-LOOP/STATUS.md`, rồi commit cục bộ: `Một scheduler khung cho 3D, nhãn không layout thrash (M2-LOOP)`.
