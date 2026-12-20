# M3-MAP-LIVE — Bản đồ 2D đọc số liệu trực tiếp của trạm

Kế hoạch: [PLAN-2026-12 §5](../../docs/agent/PLAN-2026-12.md). Hợp đồng: `docs/agent/CONTRACT-PUBLIC-DEMO.md` (`live/segments/{id}` là nguồn bản đồ nhiệt). Người làm: Sonnet, vừa làm vừa dùng thật trên trình duyệt. Vòng sửa: 0/2.

## Vấn đề

- Bản đồ nhiệt 2D (`src/data/traffic.ts`, `src/shared/map/`, `src/routes/citizen/map/`) vẫn dùng dữ liệu tĩnh.
- Trạm 3D đã ghi RTDB `live/segments` (`outputs/hcmc-poc/station-client-32.js`, `enqueueSegment32`):
  - khoá `heat` lấy từ `sendHeat`, payload từ `heat-live-32.js` (`onPayload` trong `smart-app-32.js`);
  - khoá `metrics` lấy từ `kpi-panel-32.js`;
  - gộp tối đa mỗi 5 giây; mỗi giá trị có `updated_at` và `station_id`.
- Rules cho phép mọi người đọc `live/segments`.
- Trên mobile, bản đồ còn khoảng trắng do fit-bounds (ghi trong STATUS của M3-POLISH).

## Phạm vi ghi

- `outputs/smart-traffic/web/src/data/traffic.ts` cùng adapter hoặc test mới trong `src/data/` cho live segments. Không sửa `citizen-firebase.ts` hay `officer-firebase.ts`: lát M3-ROUTES đang sửa.
- `outputs/smart-traffic/web/src/shared/map/` và `src/routes/citizen/map/`.
- Màn bản đồ nhiệt của cán bộ (`/officer/heat` hoặc tương đương) nếu đang dùng chung nguồn tĩnh.
- `src/i18n/messages.ts`: chỉ thêm khoá mới, đặt thành một khối riêng có chú thích `// M3-MAP-LIVE`.
- `tasks/M3-MAP-LIVE/`.

**Không** sửa:
- `shared/` (transport chỉ import; thiếu hàm thì đọc RTDB bằng SDK firebase của web, dùng lại instance database sẵn có);
- `server/`, `firebase/`, `outputs/hcmc-poc/`.

## Việc

1. **Đọc hình dạng thật.**
   - Đọc `heat-live-32.js` để biết payload `heat`.
   - Chạy 3D có trạm (`webgpu-materials-24.html?app=smart&region=bac` với emulator) hoặc ghi một bản mẫu đúng hình dạng vào RTDB emulator bằng Admin SDK. Bản mẫu là script trong `tasks/M3-MAP-LIVE/`, không commit vào `scripts/`.
   - Ghi hình dạng vào STATUS.
2. **Adapter:**
   - Nghe `onValue` trên `live/segments`, chỉ một listener cho cả app và hủy khi rời trang.
   - Chuyển dữ liệu thành lớp nhiệt trên bản đồ GeoJSON hiện có.
   - Dữ liệu cũ hơn 60 giây, hoặc không có trạm, thì hiện nhãn "Chưa có số liệu trực tiếp" và giữ lớp tĩnh có nhãn "Dữ liệu mẫu".
   - Chế độ mẫu cục bộ (không backend) giữ như cũ.
   - Không polling Firestore.
3. **Mobile 375×812:** bản đồ lấp khung, không có khoảng trắng; fit-bounds đúng vùng khu Bắc.
4. **Dùng thật:**
   - `npm run dev`, cùng trạm 3D hoặc script mẫu.
   - Đổi giá trị trong RTDB thì bản đồ đổi trong 5 giây, không cần tải lại.
   - Chụp desktop 1440×900 và mobile cả trước lẫn sau, ảnh dưới 300 KB, lưu vào `tasks/M3-MAP-LIVE/shots/`. Tắt mọi tiến trình khi xong.
   - Ảnh 3D chụp bằng Chrome headed qua CDP vì khung Browser của app bị ẩn.
5. **Test:** Vitest cho bộ chuyển đổi (payload đúng, sai, cũ, rỗng) và cho việc hủy listener. Giữ xanh `tsc --noEmit`, `vitest run` và `vite build` của web.
6. **STATUS:** hình dạng dữ liệu, ước tính quota RTDB (lượt tải mỗi người xem mỗi phút) và bảng luồng → ảnh.

## Nghiệm thu

- Bản đồ đổi theo `live/segments` thật.
- Dữ liệu cũ hoặc rỗng có nhãn rõ.
- Mobile không có khoảng trắng.
- Kiểm xanh.
- Commit cục bộ: `Bản đồ 2D đọc số liệu trực tiếp live/segments (M3-MAP-LIVE)`.
