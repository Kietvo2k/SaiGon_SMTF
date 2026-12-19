# M1-CATALOG — Một nguồn cho dữ liệu dùng chung

Kế hoạch: [PLAN-2026-12 §2, §9 M1, §10](../../docs/agent/PLAN-2026-12.md). Chủ: Nhóm A. Người làm: DeepSeek (code), Haiku (test). Vòng sửa: 0/2.

## Mục tiêu

Nút giao, cụm, camera, mã vi phạm, mức phạt và điểm GPLX, VMS, vai trò, biển số kịch bản, tài khoản kho bạc mẫu chỉ được định nghĩa một lần trong `shared/catalog/`. 3D và web dùng code sinh ra từ đó.

## Phạm vi ghi

- `shared/` (mới)
- `package.json` gốc: thêm `"workspaces": ["shared", "outputs/smart-traffic/web"]` và script `gen:catalog`.
- `outputs/hcmc-poc/catalog-gen.js` (tệp sinh ra; 3D không có bundler nên dùng ESM thuần).
- Trong `outputs/hcmc-poc/`, chỉ những tệp đang giữ hằng số lặp:
  - `signal-plan-32.js`
  - `violation-rules-32.js`
  - `station-client-32.js` (chỉ `VMS_IDS`, `DEFAULT_API_32`)
  - `scenarios-32.js` (chỉ `BLOCK_HX_NODE_32`)
  - `smart-app-32.js` (chỉ chỗ đọc JSON seed từ thư mục backend)
  - `webgpu-materials-24.html` (chỉ thêm import)
- Trong `outputs/smart-traffic/web/src/`: `lib/labels.ts`, `lib/types.ts`, `entries/officer/**/ViolationsTab.tsx` (chỉ `CAMERA_ID`), cùng các tệp import liên quan.
- Test mới trong `shared/test/` và `outputs/hcmc-poc/test/catalog-*.test.mjs`.

**Không sửa** `outputs/smart-traffic/backend/` (FastAPI sẽ vào tag lưu trữ ở M1-FUNCTIONS) và không sửa logic sim trong `city-traffic-sim-31.js`.

## Việc (lượt DeepSeek)

1. **Dựng catalog từ dữ liệu hiện có.**
   - Nguồn: `outputs/smart-traffic/backend/app/seed/{node_map,cameras,accounts}.json`, `backend/app/schemas.py` (12 mã vi phạm), `backend/app/penalties.py` (mức phạt), `backend/app/vms.py`, `signal-plan-32.js`, `violation-rules-32.js`.
   - **Tên nút:** lấy tên trong `node_map.json` làm `name`; tên ngắn ở 3D làm `shortName`.
   - **Ký hiệu nối tên đường:** dùng một ký hiệu duy nhất, `×`.
   - **Mỗi camera có `junction_id`.** Gán theo `cameras.json`; nút không có camera thì mảng rỗng.
   - **Mã vi phạm:** đủ 12 mã, gồm `STOP-LINE` và `NO-PRIORITY` mà 3D đang thiếu.
   - **Mức phạt:** ghi nguồn điều khoản NĐ 168/2024. Chỗ nào chưa xác minh thì ghi `"verified": false`.
   - **Tài khoản kho bạc mẫu:** tên trung tính, số tài khoản mẫu, không trùng tài khoản thật.
2. **Viết JSON Schema** cho mỗi tệp catalog trong `shared/catalog/schema/`. Thêm `shared/catalog/version.json` (số phiên bản tăng khi đổi dữ liệu).
3. **Viết `shared/scripts/gen-catalog.mjs`** (chỉ dùng Node chuẩn, không thêm dependency). Script kiểm schema bằng một validator tối giản tự viết hoặc kiểm thủ công các trường bắt buộc, rồi sinh hai tệp:
   - `shared/gen/catalog.ts` (có kiểu) cho web và functions;
   - `outputs/hcmc-poc/catalog-gen.js` (ESM) cho 3D.
   Cả hai tệp sinh đều có dòng đầu "TỆP SINH TỰ ĐỘNG — sửa shared/catalog rồi chạy npm run gen:catalog".
4. **Thay hằng số chép tay** ở 3D và web bằng import từ tệp sinh. Bỏ chỗ 3D đọc JSON seed từ thư mục backend. Không đổi hành vi, ngoại trừ: 3D giờ biết 12 mã vi phạm, và tên nút thống nhất.
5. **Chạy kiểm:**
   - `node --test "outputs/hcmc-poc/test/*.test.mjs"` phải xanh, hash 31A `c05ce91e` giữ nguyên.
   - Trong `outputs/smart-traffic/web`: `npm run typecheck` và `npm test` phải xanh.

## Việc (lượt Haiku)

- `shared/test/catalog.test.mjs`: schema hợp lệ; ID không trùng; mọi camera trỏ nút có thật; 12 mã có mức phạt.
- `shared/test/drift.test.mjs`: chạy lại codegen ra thư mục tạm rồi so với tệp đã commit; grep để chắc không còn khai báo `VMS_IDS`, `RESTRICTED_NODE_IDS_32`, `CAMERA_ID = 'CAM-`, danh sách 10 hoặc 12 mã vi phạm viết tay trong `outputs/hcmc-poc` và `web/src`.
- Thêm script `test:shared` vào `package.json` gốc, và nối nó vào `npm run check`.

## Nghiệm thu

- `npm run check` xanh.
- `npm run gen:catalog` chạy lại không tạo diff.
- Ghi `tasks/M1-CATALOG/STATUS.md`: các tệp đã đổi, các quyết định đặt tên, kết quả kiểm.
- Commit cục bộ: `Catalog dùng chung và codegen cho 3D, web (M1-CATALOG)`.
