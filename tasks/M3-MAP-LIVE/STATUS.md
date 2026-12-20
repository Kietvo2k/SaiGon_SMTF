# M3-MAP-LIVE — trạng thái

Nhánh `plan12/m3-map-live`. Vòng sửa dùng: 0/2. Trạng thái: `ready`. Commit cục bộ, chưa push.

## Hình dạng dữ liệu `live/segments`

Trạm 3D ghi bằng `enqueueSegment32(key, payload)` (gộp tối đa 5 giây, `update` theo khoá). Mỗi khoá có `updated_at` (ISO) và `station_id`. Bản đồ chỉ đọc khoá `heat`.

```
live/segments/heat    = { t_sim, levels: [[edge, level], ...], alerts: [{edge, prob, reliability, horizon_min, level}],
                          updated_at, station_id }
live/segments/metrics = { kpi, fps, signal_states, ..., updated_at, station_id }   (bản đồ không đọc)
```

- `levels` chỉ liệt kê cạnh có mức >= 0,05 (`POST_MIN_LEVEL_32`), mức làm tròn 3 chữ số; cạnh vắng mặt là thông thoáng. Id cạnh trùng `edge` của `public/map/heat.json` và `roads.geojson`.
- Nguồn: `heat-live-32.js` (`post()` mỗi 10 giây sim) qua `sendHeat` rồi `enqueueSegment32('heat', ...)`; `metrics` từ `kpi-panel-32.js` mỗi 5 giây.
- Quy tắc RTDB: `live/segments` cho mọi người đọc, chỉ người giữ lease ghi. Web không cần đăng nhập để đọc.
- Không chạy được trang 3D thật trong lát này (cần GPU và Chrome headed qua CDP). Dữ liệu thử do `tasks/M3-MAP-LIVE/seed-live-segments.mjs` ghi đúng hình dạng trên, đọc cạnh từ `heat.json`. Cần xác nhận với trạm 3D thật khi gộp.

## Mã mới

- `src/data/live-heat.ts` (thuần): `parseLiveHeat` (đúng, sai, cũ, rỗng; mảng thưa của RTDB; kẹp mức 0..1; bỏ cặp lỗi), `reage`, `mergeLiveSegments` (cạnh trạm không báo là mức 0), `createLiveHeatStore` (đếm tham chiếu: một listener cho cả app, gắn khi có người xem đầu tiên, huỷ khi người cuối rời; tick 5 giây để tự chuyển sang "cũ").
- `src/data/live-heat-rtdb.ts`: `onValue(ref(transport.databaseInstance(), 'live/segments'))` bằng instance database sẵn có của `getTransport()`; hook `useLiveHeat(enabled)` (`useSyncExternalStore`, `subscribe` ổn định nên không gắn lại mỗi lần render). Chế độ mẫu cục bộ (`enabled=false`): không gắn listener.
- `src/routes/citizen/map/LiveHeatBadge.tsx`: nhãn nguồn.
- `MapPage.tsx`: `useDataMode()` là `firebase` thì nghe live; số liệu còn mới thì thay lớp nhiệt (cũng đi vào tính tuyến né kẹt); ngược lại giữ lớp tĩnh. Không polling Firestore.
- `MapView.tsx`: `fitNorthBounds` (khung dưới 640 px: phóng cho vùng lấp kín khung và khoá kéo trong vùng khu Bắc; refit khi đổi cỡ khung nếu người dùng chưa kéo). `MapPage`: khung bản đồ mobile thấp hơn (`min(56vw, 52vh)`, tối thiểu 280 px).
- `i18n/messages.ts`: khối `// M3-MAP-LIVE` (12 khoá, vi và en), đặt sau `citizen.live.failed` để không đụng cuối bảng.
- Màn bản đồ của cán bộ: không có màn nhiệt riêng dùng chung nguồn tĩnh trong web, không sửa.

## Nhãn theo trạng thái (chế độ có máy chủ)

| Trạng thái | Nhãn | Lớp nhiệt |
|---|---|---|
| Đang kết nối | "Đang kết nối số liệu trực tiếp…" | tĩnh |
| Mới (<= 60 giây) | "Số liệu trực tiếp từ trạm X · cập nhật N giây trước" | thật |
| Cũ (> 60 giây) | "Số liệu trực tiếp đã cũ (hơn 60 giây)" + "Dữ liệu mẫu" | tĩnh |
| Không có khoá heat / sai hình dạng | "Chưa có số liệu trực tiếp" + "Dữ liệu mẫu" | tĩnh |
| Lỗi đọc RTDB | "Chưa đọc được số liệu trực tiếp" + "Dữ liệu mẫu" | tĩnh |
| Chế độ mẫu cục bộ (không backend) | không nhãn, như cũ | tĩnh |

## Quota RTDB (ước tính)

- Một `onValue` cho mỗi tab; RTDB chỉ gửi phần thay đổi. Mỗi tab một kết nối (Spark: 100 kết nối đồng thời).
- Tải xuống mỗi người xem mỗi phút: khoá `heat` đổi tối đa 6 lần/phút (10 giây sim, thực tế không quá 12) và `metrics` 12 lần/phút. `heat` nặng khoảng 1 KB khi thông thoáng (khoảng 55 cạnh ở 08:00 theo dữ liệu tĩnh) đến khoảng 11 KB nếu gần 1000 cạnh vượt 0,05 (đo bằng bản mẫu xấu nhất: 965 cặp, 11.144 byte). Tính xấu nhất: 12 x 11 KB, khoảng 130 KB/phút/người, khoảng 8 MB/giờ/người, nên 10 GB/tháng đủ cho khoảng 1.200 giờ xem. Thực tế dưới mức này vì `metrics` và `heat` đổi ít hơn.
- Số lượt tải (lệnh đọc): 0 lượt `get`; chỉ luồng `onValue`, không gọi Function, không đọc Firestore.
- Tick kiểm độ cũ chạy cục bộ, không tốn lượt tải.

## Luồng, ảnh (thư mục `shots/`, mỗi ảnh dưới 300 KB)

| Luồng | Kết quả | Ảnh |
|---|---|---|
| Trước: chưa có số liệu, lớp tĩnh, desktop 1440x900 | Nhãn "Chưa có số liệu trực tiếp / Dữ liệu mẫu" | `desktop-1-truoc-tinh.jpg` |
| Trước: mobile 375x812 | Dữ liệu chỉ chiếm khoảng 40% chiều cao khung, phần còn lại trống (khung 326x422, vùng 326x178) | `mobile-1-truoc-khoang-trang.jpg` |
| Ghi mẫu `jam`, trang đang mở | Bản đồ đổi sang lớp thật không tải lại; nhãn "từ trạm STATION-3D-01" | `mobile-2-sau-live-jam.jpg` |
| Ghi mẫu `calm` | Màu đổi về xanh sau chưa đến 3 giây, không tải lại | `mobile-3-sau-live-calm.jpg` |
| Ghi `mix` rồi dừng ghi | Sau 60 giây tự chuyển "đã cũ" + "Dữ liệu mẫu", về lớp tĩnh (không cần dữ liệu mới) | `desktop-2-sau-live.jpg`, `desktop-3-sau-so-lieu-cu.jpg` |
| Xoá `live/segments`, mobile | "Chưa có số liệu trực tiếp", bản đồ lấp khung | `mobile-4-sau-chua-co-so-lieu.jpg` |

Môi trường: `firebase.livefix-test.json` (Auth 9699, Firestore 8780, RTDB 9700), project `demo-smtf`, API 8910, Vite 5183; đã tắt hết sau khi xong. Ảnh chụp bằng Playwright (Chromium), không phải trang 3D.

## Kiểm

- `tsc --noEmit` sạch; `vitest run` 25 tệp, 153 test xanh (mới: `live-heat.test.ts` 18 ca gồm đúng, sai, cũ, rỗng, hủy listener, một listener cho nhiều người đăng ký, tự chuyển cũ; `LiveHeatBadge.test.tsx` 5 ca); `vite build` xanh; `check:docs` 0 lỗi.

## Rủi ro và việc còn lại

- Chưa thử với trang 3D thật ghi vào RTDB (chỉ bản mẫu đúng hình dạng); nếu trạm đổi tên trường `levels`, `updated_at` thì nhãn rơi về "sai hình dạng" nên vẫn an toàn.
- Độ cũ tính theo `updated_at` của trạm so với đồng hồ máy xem: máy lệch hơn 60 giây sẽ thấy "cũ" sai (mốc ở tương lai được kẹp về tuổi 0).
- Fit "lấp khung" ở khung hẹp cắt bớt hai bên vùng khu Bắc (khoảng 35% chiều rộng ở 375 px), người dùng kéo được trong vùng; desktop giữ fit cũ, còn dải trống trên dưới khung 620 px.
- Chưa kiểm sáng/tối và EN từng màn; `en` mới chỉ có chuỗi, chưa chụp.
- `messages.ts` cùng tệp với lát M3-ROUTES; khối của lát này nằm giữa bảng nên ít xung đột, nhưng vẫn cần gộp tay nếu cả hai thêm khoá gần nhau.
- Ảnh trong `.playwright-mcp/` của kho chính là rác của công cụ chụp, không thuộc lát.
