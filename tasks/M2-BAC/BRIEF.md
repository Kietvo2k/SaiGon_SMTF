# M2-BAC — Năm cụm nút giao khu Bắc `Bac-01..05` vào catalog

Đặc tả: [PUBLIC-DEMO-SPEC](../../docs/agent/PUBLIC-DEMO-SPEC.md) mục `SIM-01` (bảng cụm khu Bắc, dòng 77–81) và `CAM-01`. Lát bổ sung sau M5-GATE (SIM-01 FAIL). Người làm: DeepSeek (code + test). Vòng sửa: 0/2.

## Vấn đề

- Catalog (`shared/catalog/junctions.json`) chỉ có cụm `HX-C1..C5`, quanh Hàng Xanh.
- Đặc tả yêu cầu 5 cụm khu Bắc, mỗi cụm gắn OSM ID nút giao:

  | Cụm | Nút giao | OSM ID |
  |---|---|---|
  | `Bac-01` | Phan Đăng Lưu × Lê Quang Định | `12310895540`, `2351201590` |
  | `Bac-02` | Ung Văn Khiêm × Nguyễn Gia Trí | `366376129` |
  | `Bac-03` | Ung Văn Khiêm × Nguyễn Văn Thương | `366416151` |
  | `Bac-04` | Điện Biên Phủ × Nguyễn Văn Thương | `7975327079` |
  | `Bac-05` | Điện Biên Phủ × Nguyễn Hữu Cảnh | `2028465981` |

- Theo M5-GATE, đồ thị đường đã chứa đủ 6 OSM ID này.

## Phạm vi ghi

- `shared/catalog/` (cụm, nút giao, camera, kèm schema nếu cần), `shared/gen/`, `outputs/hcmc-poc/catalog-gen.js` (chỉ sinh lại bằng `npm run gen:catalog`).
- `firebase/seed-data.mjs` (nếu seed liệt kê cụm cứng).
- `outputs/smart-traffic/web/public/map/` (sinh lại bằng `scripts/build-map-geojson.mjs`).
- Test drift và catalog trong `shared/test/`.
- `tasks/M2-BAC/`.

**Không** sửa `server/`, `shared/transport/`, `outputs/hcmc-poc/station-client-32.js`: M1-LIVE-FIX đang chạy. Không sửa `scripts/hardtest/`.

## Việc

1. **Thêm `Bac-01..05` vào catalog:**
   - tên tiếng Việt, OSM ID, toạ độ lấy từ road graph theo OSM ID (không gõ tay);
   - mỗi cụm có ít nhất một camera mới, ID theo quy ước sẵn có, hướng nhìn vào nút;
   - giữ nguyên `HX-C1..C5`.
2. **Sinh lại:** `npm run gen:catalog`, `npm run gen:rules -- --check`, `scripts/build-map-geojson.mjs`. Bản đồ 2D hiện 5 cụm mới; nút "Xem trên 3D" dùng đúng ID.
3. **3D:**
   - mở `?app=smart&region=bac` thì 5 cụm mới có camera và nhãn (dữ liệu đọc từ `catalog-gen.js`; nếu 3D cần sửa mã để hiện thì chỉ sửa chỗ đọc danh sách cụm, ghi rõ vào STATUS);
   - sim mặc định không tham số phải giữ hash 31A `c05ce91e`; nếu cụm mới làm đổi sim thì chỉ bật cho `app=smart`.
4. **Test:**
   - test catalog: đủ 5 cụm, OSM ID khớp đặc tả, mỗi cụm có camera, ID duy nhất;
   - chạy `node --test scripts/hardtest/release/SIM-01.test.mjs` và `CAM-01.test.mjs` (chỉ chạy, không sửa); ghi kết quả vào STATUS;
   - chạy test sim nặng (hash 31A) một lần ở cuối.

## Nghiệm thu

- SIM-01 phần mã PASS; hash 31A giữ nguyên; web build xanh.
- Commit cục bộ: `Năm cụm khu Bắc Bac-01..05 vào catalog, camera và bản đồ (M2-BAC)`.
