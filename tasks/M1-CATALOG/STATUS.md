# M1-CATALOG — Trạng thái

Nhánh: `plan12/m1-catalog`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.
Lượt code (dựng catalog, schema, codegen, thay hằng số) và lượt test (test catalog/drift) làm trong cùng lát theo yêu cầu.

## Ghi chú phạm vi trước khi sửa

- `outputs/hcmc-poc/webgpu-materials-24.js` dòng 843 còn một lần `fetch('../smart-traffic/backend/app/seed/cameras.json')` (nằm trong entrypoint 3D, ngoài danh sách tệp của brief). Brief yêu cầu "Bỏ chỗ 3D đọc JSON seed từ thư mục backend"; `smart-app-32.js` đã bỏ `fetch` node_map/cameras, nhưng entrypoint vẫn tự đọc cameras.json nên buộc phải sửa đúng một dòng đó (dùng `smartPrep.cameras`, không chạm các vùng M2-LOOP/M2-QUALITY/M2-CAPTURE đang sửa). Đã ghi thêm đường dẫn này vào `tasks/M1-CATALOG/brief.json` (`writablePaths`) để phản ánh đúng phạm vi thực tế; lý do ghi tại đây trước khi sửa.

## Tệp đã đổi

- `shared/catalog/` (mới): 11 tệp dữ liệu `version.json`, `junctions.json`, `cameras.json`, `violations.json`, `penalties.json`, `vms.json`, `roles.json`, `ui-strings.json`, `scenarios.json`, `treasury-account.json`, `endpoints.json`.
- `shared/catalog/schema/` (mới): 11 JSON Schema Draft 2020-12, mỗi tệp catalog một schema (`<tên>.schema.json`).
- `shared/scripts/gen-catalog.mjs` (mới): kiểm schema bằng validator tối giản, kiểm quan hệ giữa các tệp (ID trùng, camera ↔ nút, cụm ↔ nút, 12 mã ↔ bảng phạt, ký hiệu `∩` sót), sinh `shared/gen/catalog.ts` và `outputs/hcmc-poc/catalog-gen.js`; hỗ trợ `--ts`, `--js`, `--check`, chỉ dùng Node chuẩn.
- `shared/scripts/schema-validator.mjs` (mới): validator JSON Schema tối giản (type, const, enum, required, properties, additionalProperties, items, uniqueItems, pattern, min/max, `$ref` nội bộ, anyOf/oneOf/allOf/not).
- `shared/gen/catalog.ts` (mới, tệp sinh): dữ liệu catalog có kiểu cho web và functions.
- `outputs/hcmc-poc/catalog-gen.js` (mới, tệp sinh): ESM thuần cho 3D, kèm projection `NODE_MAP_32` / `CAMERAS_32` giữ dạng `nodeMap`/`camera` cũ (`node_id` = `junction_id`).
- `shared/package.json` (mới): gói workspace `@smtf/shared` để khớp `workspaces` ở `package.json` gốc.
- `package.json` gốc: thêm `workspaces: ["shared", "outputs/smart-traffic/web"]`, script `gen:catalog`, `test:shared`; nối `npm run test:shared` vào `npm run check`.
- `shared/test/catalog.test.mjs` (mới, 7 ca): schema hợp lệ, validator bắt lỗi, phiên bản, ID không trùng, camera ↔ nút hai chiều, ca biên nút không camera và camera trỏ nút lạ, 12 mã vi phạm, mức phạt hai nhóm xe, dữ liệu VMS/vai trò/chuỗi/kịch bản/kho bạc, tên nút thống nhất.
- `shared/test/drift.test.mjs` (mới, 4 ca): codegen ra thư mục tạm khớp tệp đã commit, `--check` xanh, dòng đầu TỆP SINH TỰ ĐỘNG, grep không còn khai báo `VMS_IDS`/`RESTRICTED_NODE_IDS_32`/`CAMERA_ID = 'CAM-`/danh sách 10–12 mã viết tay, 3D/web dùng tệp sinh và 3D không đọc JSON seed backend.
- `outputs/hcmc-poc/test/catalog-32.test.mjs` (mới, 5 ca): kế hoạch đèn, 12 mã/nhãn 3D, mức phạt, nút cấm rẽ/VMS/API mặc định/nút kịch bản, `prepareSmart32` không gọi mạng.
- `outputs/hcmc-poc/signal-plan-32.js`: bỏ mảng `SIGNAL_PLAN_32` viết tay, import từ `catalog-gen.js`.
- `outputs/hcmc-poc/violation-rules-32.js`: bỏ danh sách nhóm mã, nhãn và bảng phạt viết tay; lấy mã/nhãn/nút cấm rẽ/tiers phạt từ catalog; giữ `BEHAVIOR_IDX_32` suy theo thứ tự nhóm behavior.
- `outputs/hcmc-poc/station-client-32.js`: chỉ thay `VMS_IDS_32` và `DEFAULT_API_32` bằng import từ catalog.
- `outputs/hcmc-poc/scenarios-32.js`: chỉ thay `BLOCK_HX_NODE_32` bằng import từ catalog.
- `outputs/hcmc-poc/smart-app-32.js`: chỉ thay 3 dòng `fetch` seed JSON trong `prepareSmart32` bằng `NODE_MAP_32`/`CAMERAS_32`.
- `outputs/hcmc-poc/webgpu-materials-24.html`: chỉ thêm `import './catalog-gen.js?v=1'` trong script module.
- `outputs/hcmc-poc/webgpu-materials-24.js`: chỉ sửa 1 dòng đọc `cameras.json` (lý do ghi ở trên), dùng `smartPrep.cameras`.
- `outputs/smart-traffic/web/src/lib/labels.ts`: nhãn mã vi phạm, trạng thái, khiếu nại, vai trò, bằng chứng lấy từ `shared/gen/catalog.ts`; `displayNodeLabel` dùng `JUNCTION_NAME_SEPARATOR`.
- `outputs/smart-traffic/web/src/lib/types.ts`: `Penalty`/kiểu dùng chung dựa trên `PenaltyPolicy`, tái xuất `RoleId`, `ViolationCode`, `PenaltyPolicy`.
- `outputs/smart-traffic/web/src/entries/officer/ViolationsTab.tsx`: chỉ thay `CAMERA_ID = 'CAM-HX-001'` bằng `DEFAULT_CAMERA_ID` từ catalog.
- `tasks/M1-CATALOG/brief.json`, `tasks/M1-CATALOG/STATUS.md`.

## Quyết định đặt tên và dữ liệu

- Tên nút: `name` lấy từ `node_map.json` (`label`) đã đổi ký hiệu nối đường `∩` thành `×`; `shortName` lấy tên ngắn 3D trong `signal-plan-32.js`. Camera giữ `camera_id` và thêm `junction_id` theo `cameras.json`; nhãn camera cũng đổi `∩` → `×`. Catalog không còn ký tự `∩`.
- `junction.cameraIds` suy từ `cameras.json` (mọi nút hiện có 1–2 camera; schema cho phép mảng rỗng); `generator` kiểm hai chiều `junction.cameraIds` ↔ `camera.junction_id`.
- Mã vi phạm: giữ thứ tự 10 mã 3D cũ rồi nối thêm `STOP-LINE`, `NO-PRIORITY` (đủ 12); nhãn lấy đúng `schemas.py` (sửa `NO-SEATBELT` thành "Không thắt dây đai an toàn khi lái xe" cho khớp backend/web). Nhóm mới `signal` (RED-LIGHT, STOP-LINE), `priority` (NO-PRIORITY); nhóm cũ `agent`/`behavior`/`trait` giữ nguyên.
- Mức phạt: chép từ `penalties.py` (nguồn điều khoản NĐ 168/2024), mỗi mã đủ hai nhóm `car` (gồm bus/truck) và `motorbike`; `SPEED` dùng `tiers` `{min_excess_kmh, exclusive}`; chỗ chưa xác minh để `verified: false`, `STOP-LINE`/`NO-PRIORITY` chưa có điều khoản nên hai nhóm đều `verified: false`, tiền/điểm `null`. `penaltyOf32` giữ kết quả cũ cho các cặp hợp lệ; riêng `NO-HELMET`/ô tô và `NO-SEATBELT`/xe máy theo `penalties.py` trả chưa xác minh (perception không phát sinh hai cặp này).
- Biển số kịch bản: 6 mục từ `SCENARIO_PLATES` (JS và `seed_plates.py` khớp nhau) đưa vào `scenarios.json`; `laneBlockJunctionId = HX-01`.
- Tài khoản kho bạc mẫu: tên trung tính "Trung tâm Xử phạt Giao thông Mẫu", ngân hàng mẫu, BIN `000000`, số tài khoản `0000000001`, `isSample: true`.
- `version.json` bắt đầu `version: 1` (`updatedAt: 2026-12-20`); dòng sinh ghi rõ phiên bản, tăng số khi đổi dữ liệu catalog.
- `RED_RATE_32` và các hằng ngưỡng hành vi sim vẫn ở `violation-rules-32.js` (là tham số luật, không thuộc danh sách dữ liệu dùng chung của brief); `STATION_LOGIN_32` để lại cho M2-STATION; `SCENARIO_PLATES_32` trong `violation-perception-32.js` ngoài phạm vi brief này.

## Kết quả lệnh kiểm

- `npm run agent:start M1-CATALOG`: `READY M1-CATALOG · mã yêu cầu: M1-CATALOG · ca biên: Nút không có camera có cameraIds rỗng và camera trỏ junction_id không tồn tại bị chặn; mã STOP-LINE/NO-PRIORITY có nhãn tiếng Việt đầy đủ, mức phạt chưa xác minh ghi verified false. · lệnh kiểm đầu tiên: npm run check`.
- `npm run test:shared` (`node --test shared/test/*.test.mjs`): tests 15, pass 15, fail 0, cancelled 0, skipped 0.
- `node --test outputs/hcmc-poc/test/catalog-32.test.mjs`: tests 5, pass 5, fail 0.
- `npm run gen:catalog`: chạy lại hai lần, `git diff` rỗng trên `shared/gen/catalog.ts` và `outputs/hcmc-poc/catalog-gen.js`; `npm run gen:catalog -- --check`: `khớp` cả hai tệp.
- Trong `outputs/smart-traffic/web`: `node node_modules/typescript/bin/tsc --noEmit` (mã 0), `vitest run` 13 tệp / 64 ca pass, `vite build` thành công.
- `npm run check` (chạy một lần cuối, mã thoát 0): `check-docs: 51 tệp .md, 103 link tương đối, 0 lỗi.`; `AGENT-PREFLIGHT` PASS 7 ca; `GATE-META` PASS 17 ca; `GATE-CROSS` PASS 5 ca; `SIM-REGRESSION` PASS 270 ca (gồm các ca hash 31A `c05ce91e`); `WEB-TYPECHECK` PASS; `WEB-TEST` PASS 64 ca; `WEB-BUILD` PASS; `API-REGRESSION` PASS 171 ca. Báo cáo: `C:\Users\Admin\AppData\Local\Temp\smtf-hardtest-mMiE8K\report.json`.
- Sau lần kiểm đầy đủ, chỉnh `gen-catalog.mjs --check` và `drift.test.mjs` so khớp văn bản sau chuẩn hoá CRLF/LF (phòng checkout Windows `core.autocrlf=true`), không đổi dữ liệu sinh; chạy lại `npm run test:shared` 15/15, `node --test outputs/hcmc-poc/test/catalog-32.test.mjs` 5/5, `npm run gen:catalog -- --check` khớp cả hai tệp.

## Trạng thái

`ready`. Không mở server/Chrome/emulator, không đụng Firebase thật, không push/merge/đổi nhánh.
