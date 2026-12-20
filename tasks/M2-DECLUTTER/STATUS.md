# M2-DECLUTTER — Trạng thái

Nhánh: `plan12/m2-declutter`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push, không merge, không đổi nhánh.

## Việc đã làm (theo ý chủ repo)

1. **Bỏ hết khối nhà trắng.** Các khối trắng là `lock32.boxes`: một `InstancedMesh` hộp xám `#a9aaa3` dựng cho các nhà thường có tâm cách tim đường trunk/primary/secondary ≤ 40 m. Đã bỏ vẽ hộp trong `app=smart` **và** bỏ luôn nhà thường khỏi dữ liệu (`build-bac-assets.mjs`): 28.629 nhà thường trong ô bị loại, `data/bac` còn 25 công trình.
   - **Giữ lại và vì sao:** 11 bản ghi của Landmark 81 (id `622296615`: 1 mặt bằng OSM + 9 khối tháp + 1 đỉnh), vì nút "Landmark 81" ở bảng trái và nhãn trỏ tới nó, và nó là công trình signature duy nhất trong khu Bắc (bất biến F). Giữ thêm 14 công trình neo (`hero-corridor-*`, `identity-facade-*`, ở khu trung tâm, nằm ngoài ô, không vẽ): `city-lock-32.js` cần chúng để nhận ra và ẩn các module dựng cố định ở khu trung tâm.
2. **Ô chữ nhật khu Bắc.** `NORTH_SQUARE_32` (`city-lock-32.js`, nguồn duy nhất) = x −3000…1720, z −3200…−900 (4720 × 2300 m), căn trục, ghi vào `manifest.json` (`square`).
   - Nền, đường, nước, cây, xe, đèn đều bị cắt đúng mép ô bằng `ClippingGroup` (WebGPURenderer r186 không có `renderer.clippingPlanes`); nước và cây còn được cắt sẵn trong dữ liệu. Mặt nạ khóa khu tính giải tích trong shader (không còn texture 1024²). Ngoài ô là nền trơn một màu (`#bfccd2` ngày). Viền ô là dải 14 m nằm trong mép.
   - Sim chỉ chạy trong ô (`lockNorthRegion32(traffic, squarePolygon32(), {})`, biên 0, bỏ ngoại lệ cầu Sài Gòn): audit trực tiếp `vehiclesOutside = 0`, `vehiclesOnBridgeOutside = 0` (3.881 xe đang chạy), `buildingsOutside = 0`, `treesOutside = 0`.
   - Dữ liệu sinh lại theo ô: 4.498 đường, 8.880 cạnh, 7.028 nút (trước: 4.005 đường, 7.878 cạnh, 6.279 nút); `data/bac` 14,30 → 7,43 MB, gói public 31,47 → 26,86 MB.
   - Camera "Toàn khu Bắc" nhìn trọn ô (`NORTH_BAC_VIEW_32`: tâm ô lệch +300 m đông, −250 m bắc, cao 4700 m, nhìn thẳng trục).
3. **Bố cục giao diện** (`smart-shell-32.js` mới, `webgpu-materials-24.css`, `webgpu-materials-24.js`):
   - Trái trên: logo SMART TRAFFIC nằm trong khối điều hướng (thu gọn được); nút ẩn giao diện đứng cạnh khối.
   - Phải: một bảng `#smartHud32` có tab Vận hành / Đèn & dự báo / Thử & spawn, cao tối đa 70 % màn hình, cuộn bên trong, nút "Thu gọn bảng / Mở bảng điều khiển" (nhớ lựa chọn; màn < 1400 px mặc định thu gọn).
   - Đáy: một thanh trạng thái mảnh: FPS · mesh · tam giác · khu · "🔒 3 khu khác đang khóa" · nút "Đồ họa" (popover chứa mục "Hiệu năng đồ họa"). Hai huy hiệu khóa nổi trong cảnh đã bỏ.
   - Nhãn cảnh quan: `#smartHud32` và hai nút/popover mới được đưa vào danh sách vật cản của nhãn, nên "LANDMARK 81" bị bảng che thì tự ẩn.
   - Chức năng 31A không dùng trong smart đã ẩn bằng CSS ở `app=smart` (ngập đô thị, độ thực hoá, mật độ, khu mô phỏng, so sánh khối nền, gợi ý "hạ mật độ chi tiết"); chế độ cổ điển vẫn có.
4. **Màn nạp.** Chỉ ẩn khi khung đầu tiên đã vẽ (dự phòng 10 s); hiện đồng hồ và thanh tiến theo ước lượng biên dịch pipeline ("… 12 s (lần đầu khoảng 20/40 s)"). Chỉ áp dụng ở `app=smart`.

## Tệp đã đổi

- `outputs/hcmc-poc/webgpu-materials-24.js` (phần smart: bỏ hộp nhà, ô, cắt cảnh, nền trơn, nhãn, màn nạp), `webgpu-materials-24.css` (khối cuối "M2-DECLUTTER"), `webgpu-materials-24.html` (đổi `?v`, dự phòng nạp lại `earcut`).
- `outputs/hcmc-poc/city-lock-32.js` (thêm `NORTH_SQUARE_32` và hàm ô), `smart-app-32.js` (`lockNorthRegion32` nhận `bridgeOpts`, góc `bac` theo ô), `smart-shell-32.js` (mới).
- `outputs/hcmc-poc/scripts/build-bac-assets.mjs` + `outputs/hcmc-poc/data/bac/` (sinh lại; `manifest.json` có `square`, `counts.ordinaryBuildingsDropped`, SHA từng tệp).
- `outputs/hcmc-poc/test/declutter-32.test.mjs` (mới, 7 ca).
- `tasks/M2-DECLUTTER/` (ảnh `after-*`, `STATUS.md`, `brief.json`, ảnh `before-*` của worker trước).
- Không chạm `station-client-32.js`, `transport-bridge-32.js`, `vendor/`, `catalog-gen.js`, `shared/`, mã sim.

## Quyết định

- **Ô chữ nhật, không vuông tuyệt đối.** Phạm vi dữ liệu thành phố là x ±3007, z ±3206; khu Bắc nằm ở dải phía bắc nên bao nó cần 4720 × 2300 m (tỉ lệ 2,05:1, hợp màn 16:9). Ô vuông 4720 m phải kéo thêm ba khu đang khóa vào cảnh, trái ý "ngoài ô là nền trơn". Chủ repo nói "hoặc chữ nhật gần vuông": nếu cần vuông hơn, đổi `NORTH_SQUARE_32` rồi chạy lại script build (một nguồn).
- **Vùng đa giác khu Bắc nằm ngoài ô** (đỉnh x < −3000) không có dữ liệu thành phố nên không mất gì; phần ô nằm ngoài đa giác (dải phía nam ô, cạnh khu trung tâm) giờ coi là khu Bắc cho bộ lọc khóa khu (`squareRegionOf32`) và mô-đun mật độ (`regionOfSmart`).
- **Cắt cảnh bằng `ClippingGroup`** bọc mọi đối tượng thêm vào `scene` sau bước khóa khu (ghi đè `scene.add`/`scene.remove`); đèn đặt trước đó không bị cắt.
- **Thanh Đồ họa** là popover từ thanh trạng thái (không thêm tab thứ tư, giữ ba tab theo brief).

## Số đo trước/sau

Đo bằng Chrome có cửa sổ + GPU (RTX 3060, D3D11) qua CDP, kịch bản `?app=smart&region=bac`, có thao tác con trỏ để không rơi vào trần 15 FPS khi nghỉ; FPS = trung vị 30 mẫu `#fps` (mỗi giây). **`npm run bench:3d -- --headed` thất bại trong môi trường này** ("Cửa sổ đo có dưới 2 khung": script mở Chrome bằng `windowsHide:true` nên cửa sổ bị ẩn, trang không vẽ) — đã chạy, ghi nhận và thay bằng phép đo CDP trên.

| | Mesh | Tam giác | FPS (trung vị / thấp nhất) |
|---|---|---|---|
| Trước · Lite 1366×768 | 437 | 216 K | 30 / 29 (trần Lite 30) |
| Sau · Lite 1366×768 | 409 | 232 K | 30 / 29 (trần Lite 30) |
| Trước · High 1920×1080 | 437 | 850 K | 97 / 74 |
| Sau · High 1920×1080 | 409 | 1,3 M | 96 / 93 |

FPS không giảm. Tam giác tăng vì camera "Toàn khu Bắc" nay nhìn trọn ô lớn hơn đa giác cũ (thêm đường trong nêm phía nam và ven rìa; bỏ hộp nhà chỉ giảm mesh). Dữ liệu và thời gian nạp giảm (tải 7,4 MB thay vì 14,3 MB).

## Ảnh sau (JPEG < 400 KB)

`tasks/M2-DECLUTTER/after-lite-{1920x1080,1366x768,1280x720}.jpg`, `after-high-{1920x1080,1366x768,1280x720}.jpg` (mặc định: bảng mở ở 1920, thu gọn ở màn hẹp) và `after-{lite,high}-{1366x768,1280x720}-panel.jpg` (bảng mở). Ảnh trước: `before-*`.

## Kiểm bằng chạy thật (Chrome có cửa sổ, 3 độ phân giải × Lite/High, ba tab của bảng)

- Không chồng lấn giữa khối điều hướng, nút ẩn giao diện, nút bảng, bảng phải, thanh trạng thái và nhãn đang hiện (script đo `getBoundingClientRect`): 0 cặp chồng, 0 khối ra ngoài màn, 0 chữ tràn.
- Nút trong khối điều hướng/bảng/thanh trạng thái ≥ 32 px (sau khi sửa hàng nút đồng hồ 29 → 32 px). Bảng phải ≤ 70 % chiều cao (cuộn bên trong).
- Console: không lỗi (chỉ cảnh báo có sẵn: `Mật độ 31E`, `heat-history-32`, quyền trạm 401 khi ngoại tuyến).
- Chế độ cổ điển (không `app=smart`): vào cảnh bình thường, `#controls` còn hiện, không có `__smartApp`, 0 lỗi console, 1,3 M tam giác.

## Kết quả lệnh kiểm

- `npm run agent:start M2-DECLUTTER`: `READY M2-DECLUTTER · mã yêu cầu: M2-QUALITY, M2-ASSETS`.
- `node outputs/hcmc-poc/scripts/build-bac-assets.mjs`: exit 0, vòng khứ giải mã khớp.
- `node scripts/perf/asset-budget.mjs`: `ASSET-BUDGET OK · 268 tệp · 26.86 MB / 80.00 MB`; `node --test scripts/perf/asset-budget.test.mjs`: 8/8.
- `node --test outputs/hcmc-poc/test/declutter-32.test.mjs`: 7/7.
- `node --test "outputs/hcmc-poc/test/*.test.mjs"` (một lần, gồm hash hồi quy 31A `c05ce91e`): 341 ca, 339 đạt, 2 hỏng. Hai ca hỏng đều ở `station-bundle-drift-32` do worktree thiếu `node_modules` (`Cannot find package 'esbuild'`), không liên quan lát này (không đổi `vendor/`, `shared/`). Các ca hash `c05ce91e` đạt.
- `node scripts/agent/check-docs.mjs`: 0 lỗi.

## Rủi ro và việc còn lại

- Lỗi `window.earcut is not a function` xuất hiện **một lần** ở lần tải đầu của một phiên chụp (không tái hiện sau đó); đã thêm dự phòng nạp lại `vendor/earcut.min.js` trước khi nhập module chính ở `app=smart`. Nên theo dõi.
- `scene.add`/`scene.remove` bị ghi đè ở smart để đưa đối tượng vào `ClippingGroup`; mô-đun nào gọi `scene.children` trực tiếp sẽ chỉ thấy `ClippingGroup` (đã grep: không có).
- Bật/tắt `ClippingGroup.enabled` lúc chạy gây biên dịch lại pipeline (đứng hình vài giây); `lock32.setClip` chỉ dành cho QA, không gắn vào giao diện.
- Cây ở nêm phía nam trong ô có thể thưa hơn khu Bắc cũ (dữ liệu cây sinh theo công viên/đường; không thêm dữ liệu mới).
- `lockMaskGrid32` và `LOCK_MASK_32` còn trong `city-lock-32.js` cho test cũ nhưng runtime smart không dùng nữa.

## Đề nghị cho người viết test (hardtest)

- Thêm ca chấp nhận từ đặc tả M2-DECLUTTER: (1) `manifest.square.bbox` khớp `NORTH_SQUARE_32` và mọi đỉnh nước/cây nằm trong ô; (2) dữ liệu `data/bac` không còn nhà thường (số công trình ≤ 40, có Landmark 81); (3) `lockNorthRegion32(traffic, squarePolygon32(), {})` ép mọi `setRegion` về ô, không có `bridgeMargin`; (4) kiểm giao diện bằng trình duyệt thật ở 1920×1080, 1366×768, 1280×720 (script đo chồng lấn, chữ tràn, nút ≥ 32 px trong thư mục `tasks/M2-DECLUTTER/` hoặc tương đương) thay cho ảnh chụp tay.
- Ca test hiện có `city-lock-32.test.mjs` (mặt nạ 1024², nhãn khóa nổi) mô tả hành vi cũ; nên đánh dấu là kiểm hàm thuần, không phải hành vi smart hiện hành.
- `bench-3d.mjs --headed` cần bỏ `windowsHide` (hoặc thêm `--window-position`) để đo được trên Windows có cửa sổ ẩn; đề nghị người sở hữu script sửa.
