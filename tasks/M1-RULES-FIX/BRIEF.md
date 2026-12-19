# M1-RULES-FIX — Sửa theo review Sonnet của M1-RULES

Kế hoạch: [PLAN-2026-12 §4.1, §10](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Lát sửa sau review M1-RULES (đã gộp vào `main`). Người làm: DeepSeek (code). Vòng sửa: 0/2.

## Phạm vi ghi

- `shared/rules/`, `shared/catalog/` (thêm hằng số biển số), `shared/scripts/gen-rules.mjs`, `shared/scripts/gen-catalog.mjs`, `shared/gen/`.
- `shared/test/rules-*.test.mjs`.
- Tệp sinh trong `outputs/hcmc-poc/` (`penalty-gen.js`, `plate-gen.js`, `catalog-gen.js`): chỉ sinh lại bằng script.
- `tasks/M1-RULES-FIX/`.

**Không** sửa `api/`, `server/`, `shared/transport/` (hai lát M1-FUNCTIONS và M1-TRANSPORT đang chạy song song và import `shared/rules`). Giữ nguyên chữ ký hàm export.

## Việc

Quyết định điều phối (chủ repo duyệt sau): chọn hướng an toàn, không đổi sim.

1. **Tổng tiền** (`counters.ts` quanh 74–78):
   - `sumFineAmounts` chỉ cộng vi phạm có hiệu lực: `confirmed`, `notified`, `paid`, `appealed`, `upheld`.
   - Không cộng `needs_review`, `dismissed`, `cancelled`.
   - Sửa test `rules-counters.test.mjs:57` (hiện khẳng định hành vi sai) và thêm ca cho từng trạng thái bị loại.
2. **Một đường tính phạt** (`penalty.ts` quanh 135–136): `penaltyOfViolation` luôn kiểm lớp xe và ngưỡng > 5 km/h, dù có `excess_kmh` hay không. Thêm ca test:
   - SPEED `excess_kmh: 0` → unverified;
   - RED-LIGHT lớp xe lạ có `excess_kmh` → unverified;
   - xoá nhánh cũ thì test phải đỏ.
3. **Ca "không thể bị ghi đè"** (`rules-penalty.test.mjs` quanh 63–82): viết lại để có thể đỏ.
   - Mức phạt tính từ catalog, bỏ qua mọi trường `penalty` hay `fine` do client gửi trong bản ghi vi phạm.
   - Nếu tầng lưu và API chưa có thì ghi "chưa phủ, thuộc M1-FUNCTIONS" vào STATUS.
4. **Hoàn điểm** (`rules-lifecycle.test.mjs` quanh 204–210):
   - assert bằng đúng số điểm đã trừ (đọc từ catalog, không ghi cứng 4);
   - thêm ca chuyển hai lần chứng minh chỉ hoàn một lần;
   - thay các chỗ ghi cứng "4 điểm" bằng giá trị đọc từ catalog.
5. **Hằng số biển số:** chuyển `SEED_PLATES` (31031), `PLATE_SERIES`, `PLATE_COLORS` vào `shared/catalog/` (có schema), sinh ra TS và JS.
   - Kết quả sinh biển phải giữ nguyên từng ký tự: ca chéo với `seed_plates.py` vẫn xanh.
   - Không sửa `city-traffic-sim-31.js`; ghi vào STATUS rằng `SEED` của sim trùng giá trị.
6. **`canTransition`** (`lifecycle.ts` quanh 96–98): thêm ca test đầu vào lạ (null, số, chuỗi rỗng) trả `false`.
7. **Ca chéo Python** (`rules-plates.test.mjs` quanh 77–90): nếu không tìm thấy Python có module cần thiết thì `skip` kèm lý do, không đỏ vì môi trường.
8. **Kiểm cuối:**
   - `node --test shared/test/*.test.mjs`;
   - `gen:catalog --check`, `gen:rules --check`;
   - một lần `node --test "outputs/hcmc-poc/test/*.test.mjs"` (hash 31A `c05ce91e`).

## Nghiệm thu

- Mọi test xanh; hash 31A giữ nguyên.
- Commit cục bộ: `Sửa luật theo review: tổng tiền, một đường tính phạt, hằng số biển số (M1-RULES-FIX)`.
