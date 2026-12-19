# M2-QUALITY — Trạng thái

Nhánh: `plan12/m2-quality`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Tệp đã đổi

- `outputs/hcmc-poc/quality-preset-32.js` (mới): preset `lite`/`high`/`legacy`; chọn theo URL > `mode=lite` > `localStorage` > `auto`; lưu lựa chọn vào `localStorage` bọc try/catch; phân loại adapter + đo FPS 5 giây cho `auto`; độ phân giải động có hysteresis/cooldown; collector 600 xe gần nhất; áp DOM ẩn canvas mưa ở Lite; trạng thái preset dùng chung + listener cho pipeline/renderer.
- `outputs/hcmc-poc/city-visual-runtime-30.js`: thêm hồ sơ `lite`/`high`; `resolveVisualQuality` nhận `lite`/`high`/`auto` (giữ nhánh legacy `performance`/`balanced`/`presentation`); GTAO/bloom tắt hẳn ở Lite (profile không dựng `aoPass`/`bloomPass`, listener hạ thêm khi đổi preset lúc chạy); `createCityShadowSystem` trả chế độ `off` khi Lite; `createAdaptiveQuality` dùng `createDynamicResolution32` theo preset.
- `outputs/hcmc-poc/webgpu-materials-24.js`: nhận diện adapter, khởi tạo preset và trạng thái `materialStatus.quality`; `renderer.shadowMap.enabled`/`sun.castShadow` theo preset; nghe đổi preset (auto hạ Lite sau 5 giây FPS thấp) để đồng bộ bóng/DOM/status. Không sửa vùng `render()`/`updateLabels()`.
- `outputs/hcmc-poc/city-traffic-31.js`: chỉ phần vẽ — khi preset có trần xe (Lite, 600) chọn các xe gần camera nhất bằng `createNearestVehicles32` rồi vẽ; High/legacy giữ vòng vẽ cũ. Không đụng sim.
- `outputs/hcmc-poc/city-density-31.js`: chỉ LOD — nhân bán kính `nearM`/`protectM` theo `treeLodScale`/`detailLodScale` (Lite 0,5 cây / 0,35 chi tiết; High/legacy 1) và reset trạng thái ô khi preset đổi.
- `outputs/hcmc-poc/test/quality-preset-32.test.mjs` (mới): test Node logic chọn preset/lưu trữ, adapter/auto 5 giây, hysteresis độ phân giải động, chọn 600 xe gần nhất, DOM mưa, trạng thái preset chung.
- `tasks/M2-QUALITY/brief.json`, `tasks/M2-QUALITY/STATUS.md` (và `BRIEF.md` có sẵn trong worktree).

## Quyết định chính

- **Ánh xạ với `PROFILES` cũ (bench):** Lite tương đương hoặc thấp hơn `performance` — TAA/GTAO/bloom đều tắt, bóng tắt (0 cascade so với 1), DPR 0,6–0,75 so với 0,82–1,15, sharpen 1,24 so với 1,42. High tương đương `presentation` — GTAO 0,55/8 mẫu, TRAA, bloom 0,075, 3 cascade 2048, shadowFar 3400, sharpen 1,18 — chỉ khác trần DPR 1,5 theo brief (presentation cũ 1,55). Trên WebGL2, High dùng `high-webgl` kế thừa hành vi fallback của `balanced-webgl` (TAA/GTAO tắt, 1 cascade, bóng bật).
- Giá trị cũ `?quality=performance|balanced|presentation` đi đường `legacy`, giữ nguyên hồ sơ cũ và trần xe/LOD/bóng/mưa như trước; không ghi đè lựa chọn trong `localStorage`.
- Bất biến: không sửa `city-traffic-sim-31.js`; preset chỉ tác động vẽ/LOD/DOM. Sim 3600 xe, tốc độ, luật đèn, vi phạm không đổi; test hash 31A `c05ce91e` vẫn xanh trong bộ đầy đủ. Camera vẽ vẫn dùng đủ độ phân giải của preset, không bị cắt theo trần xe (trần chỉ lọc lúc vẽ mesh).
- `auto`: iGPU/phần mềm → Lite ngay; GPU rời/không rõ → High và đo FPS thực 5 giây đầu, nếu < 26 FPS thì hạ Lite một lần (ngưỡng 26 thấp hơn trần 30 FPS của app smart).
- Mưa canvas: Lite ẩn `#rainFx` (`hidden`, `display:none`, `aria-hidden`), `body.dataset.rainCanvas='off'`.
- Không chạy được `npm run agent:start M2-QUALITY` trong worktree này vì nền nhánh `85f7db3` chưa có `package.json`/`scripts/agent/start.mjs` (các tệp đó ở `main` sau này); đã tạo `tasks/M2-QUALITY/brief.json` theo mẫu `main:tasks/_template/brief.json` với `specVersion: "plan-2026-12"`, `baseSha` là HEAD hiện tại, phạm vi ghi theo BRIEF.

## Kết quả lệnh kiểm

- `node --test outputs/hcmc-poc/test/quality-preset-32.test.mjs`: tests 11, pass 11, fail 0, skipped 0, duration 108,69 ms (exit 0).
- `node --test outputs/hcmc-poc/test/*.test.mjs`: tests 276, pass 276, fail 0, cancelled 0, skipped 0, duration 667451 ms (exit 0). Có các test hash 31A `c05ce91e` (vd. `a1-metric-32`, `m5a-32`, `sim-state-32`) xanh.
- `node --check` trên 5 tệp JS đã sửa/mới: OK cả 5.
- Server tĩnh `outputs/hcmc-poc/serve.py` cổng ngẫu nhiên 8872 + Chrome headless CDP (WebGL2/SwiftShader vì headless không có WebGPU adapter):
  - `?app=smart&quality=lite`: ready, `qualityBody=lite`, `qualityPreset=lite`, `preset=lite`, `profile=lite`, `maxVehicles=600`, `shadows=false`, `shadows.type=off`, `rainCanvas=off`, `#rainFx` hidden/display none, `pixelRatio=0.75`; console error 0, page error 0, request lỗi 0.
  - `?app=smart&quality=high`: ready, `qualityBody=high-webgl`, `qualityPreset=high`, `preset=high`, `profile=high-webgl`, `maxVehicles=Infinity`, `shadows=true`, `shadows.type=single`, `rainCanvas=on`, `pixelRatio=1`; console error 0, page error 0, request lỗi 0.
  - Cảnh báo console còn lại là của môi trường/headless và baseline: WebGPU không khả dụng → WebGL2, cảnh báo `Mật độ 31E: registry signature chưa hiển thị đủ Object`, cảnh báo driver GL; không có `console.error`.
  - Đã tắt server và Chrome sau khi kiểm.

## Trạng thái

`ready`.
