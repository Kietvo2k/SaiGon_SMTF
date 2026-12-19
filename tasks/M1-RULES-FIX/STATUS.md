# M1-RULES-FIX — Trạng thái

Nhánh: `plan12/m1-rules-fix`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Ghi chú phạm vi

- Brief yêu cầu `brief.json` với `requirements: ["M1-RULES-FIX"]`, nhưng preflight đối chiếu `requirements` với hàng bảng trong `docs/agent/PLAN-2026-12.md`; kế hoạch chỉ có mã `M1-RULES` (không có dòng `M1-RULES-FIX`). Đã dùng `requirements: ["M1-RULES"]` để `npm run agent:start M1-RULES-FIX` in READY; tên tác vụ vẫn là `M1-RULES-FIX`.
- `writablePaths` của brief ghi `shared/test/rules-*.test.mjs` (có ký tự `*`), preflight từ chối glob; đã ghi `shared/test/` và chỉ sửa các tệp `rules-*.test.mjs`.
- Không sửa `api/`, `server/`, `shared/transport/`; giữ nguyên chữ ký export của `shared/rules` (chỉ thay phần thân và tái xuất hằng số biển từ catalog). Không sửa `city-traffic-sim-31.js`.

## Tệp đã đổi

- `shared/rules/counters.ts`: `sumFineAmounts` chỉ cộng vi phạm ở trạng thái còn hiệu lực theo catalog (`pointsDeducted = true`: `confirmed`, `notified`, `paid`, `appealed`, `upheld`); bỏ `needs_review`, `dismissed`, `cancelled` và trạng thái lạ.
- `shared/rules/penalty.ts`: gom một đường tính SPEED (`speedPenalty`) luôn kiểm lớp xe và ngưỡng vượt > 5 km/h; `penaltyOfViolation` đi qua cùng đường đó dù bản ghi có `excess_kmh` hay không (bỏ nhánh cũ gọi `penaltyOf`), nên `SPEED excess_kmh: 0` và `RED-LIGHT` lớp xe lạ có `excess_kmh` đều trả `unverified`; bỏ qua trường `penalty`/`fine` client gửi khi bản ghi có mã.
- `shared/rules/plates.ts`: `SEED_PLATES`, `PLATE_SERIES`, `PLATE_COLORS` nhập từ `shared/gen/catalog.ts` (nguồn `shared/catalog/scenarios.json`) và tái xuất giữ nguyên tên; phần sinh biển giữ đúng thuật toán cũ (`% 21`, màu theo độ dài catalog = 12).
- `shared/catalog/scenarios.json`, `shared/catalog/schema/scenarios.schema.json`: thêm `seed` (31031), `series`, `colors` (12 màu) có ràng buộc schema.
- `shared/catalog/version.json`: phiên bản catalog `2` → `3` do thêm hằng số biển.
- `shared/scripts/gen-catalog.mjs`: sinh thêm `SEED_PLATES`, `PLATE_SERIES`, `PLATE_COLORS` vào TS và JS.
- `shared/gen/catalog.ts`, `outputs/hcmc-poc/catalog-gen.js`, `outputs/hcmc-poc/plate-gen.js`, `outputs/hcmc-poc/penalty-gen.js`: sinh lại bằng `npm run gen:catalog` và `npm run gen:rules`.
- `shared/test/rules-counters.test.mjs`: sửa kỳ vọng sai của `sumFineAmounts` (48.000.000), thêm ca cho từng trạng thái được cộng/không cộng, thêm `totalAmount` vào `summarizeCounters`.
- `shared/test/rules-penalty.test.mjs`: viết lại ca "không thể bị ghi đè" để kiểm cả `penaltyFor` lẫn bản ghi vi phạm (`penaltyOfViolation`, `pointsOfViolation`, `fineAmountOf`) với `penalty`/`fine` giả; thêm ca một đường tính phạt (`SPEED excess_kmh: 0/5/7/12`, `RED-LIGHT` lớp xe lạ có `excess_kmh`).
- `shared/test/rules-lifecycle.test.mjs`: đọc điểm RED-LIGHT/car từ `shared/catalog/penalties.json` thay vì ghi cứng 4; viết lại ca hoàn điểm (hoàn đúng số đã trừ, chuyển hai lần từ trạng thái cuối bị từ chối nên chỉ hoàn một lần); thêm ca `canTransition` với null, số, chuỗi rỗng, object.
- `shared/test/rules-legacy.test.mjs`: thay các chỗ ghi cứng 4 điểm bằng giá trị đọc từ `PENALTY_RULES` (gen catalog).
- `shared/test/rules-plates.test.mjs`: tìm Python có các module `argparse, hashlib, json, os` (ưu tiên `HARDTEST_PYTHON`, `PYTHON`, `.venv` backend, lệnh hệ thống); không có thì `skip` kèm lý do thay vì đỏ vì môi trường.
- `tasks/M1-RULES-FIX/brief.json`, `tasks/M1-RULES-FIX/STATUS.md`.

## Quyết định

- **Tổng tiền:** dùng cờ `pointsDeducted` của bảng trạng thái trong `violation-lifecycle.json` làm định nghĩa "còn hiệu lực"; tập trạng thái khớp đúng brief (`confirmed`, `notified`, `paid`, `appealed`, `upheld`), không chép danh sách trạng thái ra ngoài catalog.
- **Một đường tính phạt:** `penaltyOfViolation` không gọi `penaltyOf` (bản legacy cho 3D) nữa; mọi bản ghi có mã đi qua `penaltyFor`/`speedPenalty`. `penaltyOf` giữ nguyên hành vi cho 3D (`penaltyOf32`) để không đổi sim/hash 31A.
- **Hằng số biển:** đặt trong `shared/catalog/scenarios.json` (cùng schema, cùng tệp sinh với `plates` kịch bản) để không thêm tệp catalog ngoài danh sách `NAMES` mà `catalog.test.mjs`/drift test đang kiểm; `plates.ts` tái xuất đúng tên cũ (`SEED_PLATES`, `PLATE_SERIES`, `PLATE_COLORS`), `plate-gen.js` sinh lại vẫn xanh test chéo `seed_plates.py` (từng ký tự giống hệt, 21.600 dòng).
- **`SEED` của sim:** `outputs/hcmc-poc/city-traffic-sim-31.js` giữ nguyên `export const SEED = 31031;` (không sửa theo brief); giá trị trùng với `scenarios.json` `seed: 31031` (và `seed_plates.py` `SEED_PLATES = 31031`). Ghi nhận trùng giá trị, chưa nối sim vào catalog vì ngoài phạm vi lát.
- **Tầng lưu và API:** phạm vi này chỉ chặn ghi đè ở hàm luật thuần (`shared/rules`). Việc chặn client ghi `penalty`/`fine` vào Firestore, sanitize đầu vào API và trường hợp bản ghi thiếu `violation_code` là **chưa phủ, thuộc M1-FUNCTIONS**.
- **Ca chéo Python:** chỉ skip khi không tìm thấy Python có module cần thiết; khi có Python mà lệch dữ liệu thì vẫn đỏ như cũ.

## Kết quả lệnh kiểm

- `npm run agent:start M1-RULES-FIX`: READY M1-RULES-FIX · mã yêu cầu: M1-RULES · ca biên: SPEED với excess_kmh: 0 và RED-LIGHT lớp xe lạ có excess_kmh đều phải trả unverified; sumFineAmounts bỏ needs_review/dismissed/cancelled · lệnh kiểm đầu tiên: `node --test shared/test/*.test.mjs`.
- `npm run gen:catalog -- --check`: `catalog v3 (2026-12-20)...`, `khớp: shared/gen/catalog.ts`, `khớp: outputs/hcmc-poc/catalog-gen.js`.
- `npm run gen:rules -- --check`: `khớp: outputs/hcmc-poc/plate-gen.js`, `khớp: outputs/hcmc-poc/penalty-gen.js`.
- `node --test shared/test/*.test.mjs`: `ℹ tests 50 · ℹ pass 50 · ℹ fail 0 · ℹ cancelled 0 · ℹ skipped 0` (chạy sau khi sửa cả `rules-legacy.test.mjs`).
- `node --test "outputs/hcmc-poc/test/*.test.mjs"`: chạy một lần cuối, `ℹ tests 300 · ℹ pass 300 · ℹ fail 0 · ℹ cancelled 0 · ℹ skipped 0` (gồm các ca hash cổ điển 31A `c05ce91e` của `a1-metric-32`, `m5a-32`, `sim-state-32`, `demand-respawn-32`).

## Trạng thái

`ready`. Không mở server/Chrome/emulator, không đụng project Firebase thật, không push/merge/đổi nhánh.
