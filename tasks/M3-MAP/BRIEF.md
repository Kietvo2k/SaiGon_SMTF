# M3-MAP — Bản đồ nhiệt, dự báo kẹt, lộ trình né kẹt

Kế hoạch: [PLAN-2026-12 §7](../../docs/agent/PLAN-2026-12.md), nhóm tính năng 2. Chạy sau M3-SHELL. Người làm: DeepSeek (code), Haiku (test + QA trình duyệt). Vòng sửa: 0/2.

## Thay đổi so với PLAN §7.1

PLAN ghi "PMTiles khu Bắc tự host". Dựng PMTiles cần tải dữ liệu OSM lớn và công cụ ngoài. Vì vậy lát này dùng **MapLibre GL với lớp GeoJSON sinh từ dữ liệu của chính repo**: road graph khu Bắc, đường bao khu, nút giao và camera từ catalog. Không có nền tile ngoài: nền là màu trơn, kèm lớp nước và mảng xanh nếu trích được từ dữ liệu cảnh. Cách này không gọi mạng và gói nhẹ. Ghi rõ thay đổi này vào STATUS.

## Phạm vi ghi

- `outputs/smart-traffic/web/src/routes/citizen/map/`.
- `outputs/smart-traffic/web/src/shared/map/`.
- `outputs/smart-traffic/web/src/data/` (adapter dữ liệu, xem việc 1).
- `outputs/smart-traffic/web/public/map/` (GeoJSON sinh ra).
- `outputs/smart-traffic/web/package.json` (thêm `maplibre-gl`).
- Router (`src/app/routes.tsx` hoặc tệp tương đương): chỉ thêm route.
- `scripts/build-map-geojson.mjs`.
- `tasks/M3-MAP/`.

## Việc

1. **Adapter dữ liệu tạm** `src/data/traffic.ts` với hook `useLiveSegments()`, `useForecast()`, `useJunctions()`.
   - Bây giờ đọc từ `heat` và forecast hiện có: API cũ, hoặc tính trên client từ dữ liệu tĩnh.
   - Sau này đổi sang `TrafficTransport` (M1-TRANSPORT) mà không phải sửa component.
   - Ghi interface rõ ràng trong tệp.
2. **`scripts/build-map-geojson.mjs`:**
   - Chuyển road graph khu Bắc (tệp đã có ở `outputs/hcmc-poc` hoặc `web/public/north-roads-32.json`) từ toạ độ cảnh sang lon/lat. Tìm gốc toạ độ và phép chiếu trong `outputs/hcmc-poc/scripts/prepare_scene.py`, hoặc trong tệp có ghi origin.
   - Xuất `public/map/roads.geojson`, `junctions.geojson`, `cameras.geojson`, `boundary.geojson`. Mỗi đặc trưng mang cùng ID với 3D và catalog.
   - Tổng kích thước < 3 MB.
3. **Trang `/citizen/map`:**
   - Bản đồ nhiệt: màu đoạn theo mật độ.
   - Chọn điểm đi và điểm đến (bấm trên bản đồ hoặc chọn nút giao).
   - Lộ trình né kẹt dùng `RouteProvider` cục bộ trong `shared/ports` (đã có), hiển thị phút tiết kiệm và CO₂ so với tuyến ngắn nhất.
   - Cảnh báo kẹt +15/+30/+60 phút cho top nút.
   - Bấm một nút giao thì có nút "Xem trên 3D", mở `/3d` với tham số focus là ID nút.
   - Mobile-first; dùng component shadcn đã có.
4. **3D nhận tham số focus.** Nếu 3D đã hỗ trợ tham số chọn nút hoặc camera trên URL thì dùng; nếu chưa thì chỉ ghi vào STATUS, không sửa `outputs/hcmc-poc` ở lát này.
5. **Lượt Haiku:**
   - test Vitest cho chuyển toạ độ, cho adapter (dữ liệu giả), và cho trang (render, chọn tuyến);
   - QA trình duyệt bằng `vite preview` cổng riêng: chụp desktop và mobile, console không lỗi, network không gọi ra ngoài origin.

## Nghiệm thu

- typecheck, test và build của web xanh.
- Bản đồ hiện đủ lớp; tuyến né kẹt khác tuyến ngắn nhất khi có đoạn kẹt.
- Commit cục bộ: `Bản đồ nhiệt, dự báo và né kẹt bằng MapLibre (M3-MAP)`.
