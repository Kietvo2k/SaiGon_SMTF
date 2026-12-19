# M2-QUALITY — Preset Lite và High

Kế hoạch: [PLAN-2026-12 §6](../../docs/agent/PLAN-2026-12.md). Người làm: DeepSeek. Nhánh `plan12/m2-quality`. Vòng sửa: 0/2.

## Phạm vi ghi

- `outputs/hcmc-poc/quality-preset-32.js` (mới).
- `outputs/hcmc-poc/city-visual-runtime-30.js`.
- `outputs/hcmc-poc/webgpu-materials-24.js`: **chỉ** vùng khởi tạo renderer, DPR và bóng (khoảng dòng 1–120), thêm một lời gọi áp preset. Không sửa vùng `render()` hay `updateLabels()` (khoảng dòng 1200–1300), vì lát M2-LOOP sửa vùng đó.
- `outputs/hcmc-poc/city-traffic-31.js`: **chỉ** phần vẽ (InstancedMesh, cull, LOD). Không đụng sim.
- `outputs/hcmc-poc/city-density-31.js`: chỉ LOD cây và chi tiết đô thị.
- Test `outputs/hcmc-poc/test/quality-preset-32.test.mjs`, `tasks/M2-QUALITY/`.

## Việc

1. `quality-preset-32.js`: định nghĩa 2 preset và chế độ tự chọn.
   - **Lite:**
     - DPR 1; độ phân giải render động 0,6–0,75×, tự hạ hoặc nâng theo FPS trượt, có hysteresis;
     - tắt GTAO, tắt bóng đổ, tắt mưa canvas;
     - trần xe vẽ khoảng 600 xe gần camera nhất, xe xa vẽ dạng hộp đơn giản hoặc bỏ;
     - LOD cây và chi tiết thấp.
   - **High:** chất lượng hiện tại hoặc cao hơn, dồn việc sang GPU; DPR tối đa 1,5.
   - **auto:** chọn theo adapter (iGPU hoặc phần mềm thì Lite) và FPS đo được trong 5 giây đầu.
   - Chọn qua `?quality=lite|high|auto`, mặc định `auto`, lưu lựa chọn người dùng vào `localStorage` (bọc try/catch).
2. Áp preset vào `city-visual-runtime-30.js` (GTAO ở dòng 173–177 phải tắt hẳn ở Lite), renderer và bóng (`webgpu-materials-24.js:69-70`), phần vẽ xe (`city-traffic-31.js:229,297`) và LOD (`city-density-31.js:247,373`).
3. **Bất biến:** sim (số xe mô phỏng 3600, tốc độ, luật đèn, vi phạm) KHÔNG đổi theo preset. Hash 31A `c05ce91e` giữ nguyên. Camera vẫn chụp đủ độ phân giải ở mọi preset.
4. Test Node cho logic chọn preset, hysteresis độ phân giải động và chọn 600 xe gần nhất (hàm thuần).
5. Kiểm `node --test "outputs/hcmc-poc/test/*.test.mjs"` xanh. Mở trang `?app=smart&quality=lite` và `?quality=high` qua server tĩnh (cổng 8842), console không lỗi.
6. Ghi `tasks/M2-QUALITY/STATUS.md`, rồi commit cục bộ: `Preset Lite/High và độ phân giải động cho 3D (M2-QUALITY)`.
