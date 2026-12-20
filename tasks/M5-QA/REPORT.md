# M5-QA — Báo cáo kiểm trình duyệt và soak

Ngày kiểm: 20/12/2026 (giờ Việt Nam, UTC+7). Vai trò: `browser-qa` (chỉ đọc mã; chỉ ghi trong `tasks/M5-QA/`).
Máy kiểm: Intel Core i5-12400F (6 nhân/12 luồng), NVIDIA GeForce RTX 3060 (driver 32.0.16.1062), 16 GB RAM, Windows 11, Chrome 159.0.8154.112 (headed và headless).

## 1. SHA và URL

- **SHA kiểm:** `f165da8730523f5c9c78f3cfe31db6b3e5d68708` — nhánh `plan12/m5-qa`, commit đầu `f165da8` "Cập nhật brief M5-QA theo luồng mới" (brief.json ghi nền `e28190aa65ae2cebd63768c03fea32d6838b53ce`). Chưa push, chưa merge; chỉ commit cục bộ báo cáo và ảnh trong `tasks/M5-QA/`.
- **URL cục bộ đã dùng:**
  - Web SPA (Vite dev): `http://127.0.0.1:5173` — các route `/`, `/citizen`, `/citizen/map`, `/officer`, `/officer/policy`, `/admin`, `/3d`.
  - API dev (cùng handler Vercel Function): `http://127.0.0.1:8900`, web gọi qua proxy cùng origin `http://127.0.0.1:5173/api/...`.
  - 3D tĩnh: `http://127.0.0.1:8090/outputs/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac` (phục vụ bằng `work/qa/static.mjs`; 3D không nằm trong bundle Vite dev).
  - Firebase Emulator project `demo-smtf`: Auth `127.0.0.1:9099`, Firestore `127.0.0.1:8180`, RTDB `127.0.0.1:9000` (dựng bằng `npm run dev` có `--import work/qa/ops-preload.mjs`; bộ đếm `firestoreOps` và số request `/api` ở `http://127.0.0.1:8901`).
  - Không dùng project Firebase thật, không `firebase login`/deploy, không Vercel.
- **Cách vận hành trình duyệt:** mọi trang 2D chạy trên một cửa sổ Chrome headless (`--remote-debugging-port=9334`, profile sạch `work/qa/profile-hl3`), dùng lại nhóm tab trong cửa sổ đó; 3D chạy trong đúng một cửa sổ Chrome headed (`--remote-debugging-port=9333`, profile `work/qa/profile-3d`); tab thứ hai cho phép thử lease mở trong cùng cửa sổ headed rồi đóng. Không dùng khung Browser của app.
- **Ghi chú preflight:** `node scripts/agent/preflight.mjs --task M5-QA --role browser-qa` thoát mã 1 với dòng "Preflight: Vai trò chỉ đọc phải có phạm vi ghi trống." vì `tasks/M5-QA/brief.json` khai `writablePaths: ["tasks/M5-QA/"]`. Việc báo cáo vẫn thực hiện theo chỉ đạo của chủ repo; không sửa mã, không sửa brief (xem lỗi nhẹ L2).

## 2. Bảng luồng → kết quả → ảnh

Ảnh nằm trong `tasks/M5-QA/shots/`, tất cả là JPEG dưới 300 KB (lớn nhất 106 KB). Ghi chú chung: các luồng chạy lại trong lượt này (đánh dấu **mới**) trên emulator seed sạch; các luồng có sẵn ảnh từ lượt trước được kiểm lại bằng log cũ/ảnh, không chụp lại.

| Nhóm | Luồng | Kết quả | Bằng chứng / ghi chú | Ảnh |
|---|---|---|---|---|
| Khung | Trang chủ `/` desktop + mobile | Đạt | Mở được, không tràn ngang, 0 lỗi console (kiểm lại sau soak) | `p-trang-chu-desktop.jpg`, `p-trang-chu-mobile.jpg` |
| Khung | Công dân `/citizen` desktop + mobile | Đạt | Mở được, khách thấy tab tra cứu/cảnh báo/tài khoản | `p-cong-dan-desktop.jpg`, `p-cong-dan-mobile.jpg`, `c01-trang-cong-dan-khach-desktop.jpg` |
| Khung | Bản đồ `/citizen/map` desktop + mobile | Đạt | MapLibre + GeoJSON cùng origin; mobile 375 px không còn khoảng trắng, có chú giải + bottom nav | `p-ban-do-desktop.jpg`, `p-ban-do-mobile.jpg` |
| Khung | Quản trị `/admin` desktop + mobile | Đạt | Mở được trang đăng nhập quản trị | `p-admin-desktop.jpg`, `p-admin-mobile.jpg` |
| Khung | Chính sách dữ liệu NĐ 13 `/officer/policy` desktop + mobile | Đạt | Nội dung chính sách hiển thị, không tràn ngang | `p-nd13-desktop.jpg`, `p-nd13-mobile.jpg` |
| Khung | Cửa vào 3D `/3d` desktop + mobile | Đạt | Trang giới thiệu 3D, nút "Mở tab mới" / "Hiện khung nhúng"; không tự nhúng khi chưa bấm | `p-3d-desktop.jpg`, `p-3d-mobile.jpg` |
| Công dân | Tra cứu biển khách (`GET /api/public/lookup`) | Đạt | Tab "Tra cứu biển số" khi chưa đăng nhập: nhập `51K-888.88` → "4 kết quả" (gồm VIO-SEED-001 "Đã nộp phạt", VIO-SEED-003 "Đã xác nhận", VIO-SEED-004 "Đang kháng cáo", VIO-SEED-008 "Đã gỡ"), không cần đăng nhập; không tràn ngang, 0 lỗi console; trang khách ở `c01-trang-cong-dan-khach-desktop.jpg` | `c01-trang-cong-dan-khach-desktop.jpg` |
| Công dân | Đăng nhập citizen1, hồ sơ, vi phạm | Đạt | `Đang đăng nhập: Nguyễn Văn A`, điểm GPLX 6/12, 5 hồ sơ vi phạm | `c03-gan-bien-desktop.jpg` (ảnh chứa cả hồ sơ đã đăng nhập) |
| Công dân | Gắn biển rồi bỏ gắn biển | Đạt | Gắn `51K-123.45` → 2/5, thông báo "Đã gắn biển…"; bỏ gắn → về 1/5; API `POST /api/citizens/plates`, `DELETE /api/citizens/plates/51K-123.45`; 0 lỗi console (lượt trước, `fa.out`) | `c03-gan-bien-desktop.jpg`, `c04-bo-gan-bien-desktop.jpg` |
| Công dân | Tự đăng ký tài khoản mới | Đạt | Tạo tài khoản mới → vào thẳng hồ sơ, điểm 12/12; gắn/bỏ biển `51K-777.77` về 0/5 (lượt trước, `fa.out`) | `c05-tu-dang-ky-desktop.jpg` |
| Công dân | Nộp phạt VietQR khi `notified` + biên lai (**mới**) | Đạt | VIO-SEED-001 (51K-888.88, đèn đỏ) sau bước xác nhận + gửi thông báo: khung "Nộp phạt VietQR" hiện QR SVG 224×224 (nhãn "Mã QR VietQR cho khoản nộp phạt VIO-SEED-001"), số tiền 18.000.000 đ, nội dung `NP VIO SEED 001`, CRC `445B`, tài khoản thụ hưởng mẫu lấy từ catalog (Trung tâm Xử phạt Giao thông Mẫu / Ngân hàng Mẫu / BIN 000000 / STK 0000000001), không có form thẻ. Bấm "Đã chuyển khoản" → `POST /api/payments` → biên lai `citizen1_TX-MXVMW1J811VUYS`, 18.000.000 đ, phương thức VietQR, trạng thái "Đã ghi nhận", người nộp Nguyễn Văn A. 0 lỗi console, 0 request ngoài origin. | `c06-bien-lai-vietqr-desktop.jpg` |
| Công dân | Khiếu nại phía công dân (**mới**) | Đạt | VIO-SEED-004 (`notified`, làn đường) → gửi khiếu nại loại "Sai biển số, không phải xe của tôi", lý do + mô tả; hệ quả: vi phạm chuyển `appealed` ("Đang kháng cáo"), khiếu nại `CMP-VIO-SEED-004-MXVMWJZ9` hiện "Đang chờ cán bộ xử lý"; ghi Firestore `complaints` + `POST /api/violations/VIO-SEED-004/transition`. 0 lỗi console, 0 request ngoài origin. | `c07-khieu-nai-congdan-desktop.jpg` |
| Công dân | Bản đồ, chọn nút giao, né kẹt | Đạt | Chọn điểm đi/đến; tuyến né kẹt BC-03 → HX-05: 3,1 phút / 1,45 km so tuyến ngắn nhất 3,4 phút / 1,40 km (nhãn "Khác tuyến ngắn nhất"); khi chưa có trạm, badge ghi rõ "Chưa có số liệu trực tiếp" + "Dữ liệu mẫu" | `m01-ban-do-chon-nut-desktop.jpg`, `m01-ban-do-ne-ket-desktop.jpg`, `m02-ne-ket-desktop.jpg` |
| Công dân | "Xem trên 3D" từ chi tiết nút giao | Đạt | Bấm nút `HX-01` trên bản đồ → panel "Cầu vượt Hàng Xanh × Điện Biên Phủ — HX-01 · Ngã tư Hàng Xanh", 2 camera (CAM-HX-001, CAM-HX-003), nút **"Xem trên 3D"** trỏ tới `/3d?focus=HX-01`; 0 lỗi console, 0 request ngoài origin (cùng ID nút với 3D/catalog) | `m01-ban-do-chon-nut-desktop.jpg` |
| Công dân | **Bản đồ 2D đọc số liệu trực tiếp từ trạm 3D thật** (**mới**, trọng tâm) | **Đạt** | Xem chi tiết mục 3 bên dưới | `m03-ban-do-tram-that-desktop.jpg` |
| Cán bộ | Đăng ký cán bộ → ở màn chờ duyệt | Đạt | Đăng ký với số định danh mẫu `079088001234` → ghi nhận hồ sơ chờ duyệt (`fb.out` lượt trước) | `o02-can-bo-cho-duyet-desktop.jpg`, `o01-admin-hang-doi-desktop.jpg` |
| Cán bộ/Admin | Admin duyệt → tab cán bộ tự vào app, không reload | Đạt | Đổi vai trò sau 0,5 s, không reload (`fb.out`) | `o03-can-bo-duoc-duyet-desktop.jpg` |
| Cán bộ/Admin | Admin từ chối → tab cán bộ báo bị từ chối | Đạt | Admin báo "Đã từ chối hồ sơ…; vai trò giữ nguyên là công dân"; tab cán bộ đổi sang màn từ chối sau 0,5 s (`fb.out`) | `o04-admin-tu-choi-desktop.jpg`, `o05-can-bo-bi-tu-choi-desktop.jpg` |
| Cán bộ | Hàng đợi vi phạm, khiếu nại, thống kê, điều khiển (officer1) | Đạt | Officer1 xem hàng đợi vi phạm, khiếu nại chờ xử lý, thống kê 10 vi phạm và biểu đồ giờ; tab Điều khiển hiện đúng thông báo chỉ xem đối với vai trò cán bộ xử lý | `o06-can-bo-hang-doi-desktop.jpg`, `o07-dieukhiển-desktop.jpg`, `o07-khieunại-desktop.jpg`, `o07-thongkê-desktop.jpg` |
| Cán bộ | **Duyệt vi phạm: tab công dân đổi trong ≤ 2 giây, không reload** (**mới**) | **Đạt** | Officer1 bấm "Xác nhận" VIO-SEED-001 (`needs_review → confirmed`): officer nhận phản hồi sau 444 ms; tab citizen1 (không reload, marker JS còn nguyên) đổi thẻ từ "Chờ cán bộ xác minh" sang "Đã xác nhận" sau **1.878 ms** (≤ 2.000 ms, biên 122 ms). | `o08-duyet-vipham-congdan-desktop.jpg` |
| Cán bộ | **Lệnh đèn `pending → applied` khi có trạm** (**mới**) | **KHÔNG ĐẠT — lỗi chặn B1** | Trạm 3D thật đang giữ lease ("Đang ghi") nhưng trạm từ chối lệnh `COMMAND_UNSUPPORTED`; cán bộ nhận "Trạm không phản hồi trong 10 giây (lệnh hết hạn)…". Chi tiết ở mục 8 (B1). | `o10-lenh-den-bi-tram-tu-choi-3d.jpg` |
| Cán bộ | **SOS 115** (**mới**) | Đạt | Liên kết `href="tel:115"`, `aria-label="Gọi cấp cứu 115"`, nút hiện ở góc phải header trang cán bộ; bấm sẽ gọi ứng dụng điện thoại (không kích hoạt cuộc gọi trong QA). 0 lỗi console, 0 request ngoài origin. | `o09-sos-desktop.jpg` |
| 3D | Lite và High mở được; số FPS | Đạt (xem mục 4) | Lite 30 FPS (headed + bench), High 73 FPS (headed) / 60,2 FPS (bench); có phát hiện phụ về tự bật tiết kiệm (N1) và thời gian vào cảnh High (N2) | `p-3d-desktop.jpg`, `p-3d-mobile.jpg`, `p-3d-lease-hai-tab-viewer.jpg` |
| 3D | **Lease hai tab 3D** (**mới**) | Đạt | Tab 1 giữ lease `station-3d` (writer, "Đang ghi"); tab 2 mở trong cùng cửa sổ headed ở chế độ xem: "Trạm: Đang xem", nút "Nhận quyền trạm" hiện và bấm được, `lease: null`, `leaseAcquired: 0`, `violationsSent: 0`, `batchesSent: 0`, `metricsSent: 0`; đóng tab 2, tab 1 vẫn "Đang ghi". 0 lỗi console, 0 request ngoài origin. | `p-3d-lease-hai-tab-viewer.jpg` |

## 3. Bản đồ 2D đọc số liệu trực tiếp từ trạm 3D thật (trọng tâm)

- **Bước làm:** mở 3D trong cửa sổ headed `9333` với URL `http://127.0.0.1:8090/outputs/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac`, đăng nhập tài khoản trạm `station-3d@smtf.demo` (chỉ emulator), chờ HUD "Đang ghi" và lease `holder: station-3d`. Sau đó mở `http://127.0.0.1:5173/citizen/map` ở cửa sổ headless `9334`, viewport 1440×900.
- **Kết quả đo (in đậm là điều kiện đạt):**
  - Trạm 3D: `role=writer`, nhãn "Đang ghi", lease `{"holder":"station-3d","expires_at":…,"renew_every_ms":5000,"ttl_ms":15000,"tab_id":"tab-209d8fba"}`.
  - Sau 2,0 s kể từ khi mở bản đồ, badge nhiệt đạt `data-live-status="live"`: **"Số liệu trực tiếp từ trạm STATION-3D-01 — cập nhật 2 giây trước"**; không có nhãn "Dữ liệu mẫu" (`data-testid="live-heat-sample"` vắng mặt).
  - Ô **"Trạng thái trực tiếp"** (`data-testid="live-status"`, `data-station="active"`): "**Trạm 3D đang hoạt động**", bộ đếm "Vi phạm: 4 chờ xác minh, 1 cần nộp, 3 đã hoàn tất", "Cập nhật 16:09:47".
  - Sau 7 s: bộ đếm đổi thành "7 chờ xác minh, 1 cần nộp, 3 đã hoàn tất", giờ cập nhật đổi thành 16:09:57; badge "cập nhật 8 giây trước" — dữ liệu trực tiếp tiếp tục chảy.
  - **Không còn chuỗi "Chưa có trạm 3D hoạt động"** trên trang (`hasMissing=false`); nhãn "Số liệu trực tiếp từ trạm" có mặt (`hasLiveLabel=true`).
  - Không có lỗi console; không request ra ngoài origin; transport của trang bản đồ: `firestoreReads: 0`, `firestoreWrites: 0`, `rtdbReads: 58`, `rtdbWrites: 0`, `rtdbBytesDownloaded: 3063`, `rtdbConnectionsPeak: 1` (đúng hướng "người xem đọc RTDB, không đọc Firestore").
- **Ảnh:** `tasks/M5-QA/shots/m03-ban-do-tram-that-desktop.jpg` (1424×805, 81,7 KB) — thấy badge xanh "Số liệu trực tiếp từ trạm STATION-3D-01", ô Trạng thái trực tiếp "Trạm 3D đang hoạt động" và bản đồ nhiệt tô theo số liệu trạm.
- **Kết luận:** Đạt điều kiện nghiệm thu chính của brief.

## 4. 3D và FPS

Máy đo có GPU rời RTX 3060; không có máy HD 520 để kiểm ngưỡng Lite trên HD 520, nên số Lite dưới đây là trên RTX 3060 (chỉ xác nhận mức trần và tính ổn định), không thay cho phép đo HD 520 của `PERF-01`.

**Đo bằng Chrome headed qua CDP** (cửa sổ 1500×1000, viewport 1484×849, WebGL `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)`, có mô phỏng `pointermove` mỗi 0,8 s để không rơi vào chế độ rỗi, tắt "Tiết kiệm tài nguyên"; cửa sổ 15 mẫu × 1 s sau làm nóng):

| Preset | Cấu hình | Mẫu FPS (#fps mỗi giây) | Trung vị | p95 frame | Khung > 100 ms | Ghi chú |
|---|---|---|---|---|---|---|
| Lite | `mode=lite`, trần 30 FPS, saver tắt | 30,30,30,30,30,30,30,30,30,30,30,30,30,30,30 | **30 FPS** | 33,5 ms | 0 | Đúng trần Lite; không tụt |
| High | `quality=high&mode=preview`, `manualHigh=true`, không trần | 70,77,77,74,71,71,77,75,72,69,69,75,74,73,72 | **73 FPS** | 16,8 ms | 0 | `__perf32.summary()`: fps 70,8; `saverSuggestions: 1` (xem N1) |

**Đo bằng `npm run bench:3d`** (headless-new + thao tác mô phỏng, backend webgpu, GPU RTX 3060, commit `f165da873052`, warmup 20 s, cửa sổ 12 s):

| Preset | Kích thước | Vào cảnh | Median FPS | p95 frame | Khung > 100 ms | Heap | Lệnh |
|---|---|---|---|---|---|---|---|
| Lite | 1366×768 | 14.817 ms | **30,0 FPS** | 41,7 ms | 0/407 | 155,7 MB | `node scripts/perf/bench-3d.mjs --quality lite --width 1366 --height 768 --warmup 20 --window 12 --out work/qa/bench-lite20.json` |
| High | 1920×1080 | 28.832 ms | **60,2 FPS** | 24,9 ms | 0/803 | 136,4 MB | `node scripts/perf/bench-3d.mjs --quality high --width 1920 --height 1080 --warmup 20 --window 12 --out work/qa/bench-high20.json` |

- Kết quả bench tham khảo thêm (warmup 5 s): Lite 30 FPS, vào cảnh 17,7 s; High 60,2 FPS, vào cảnh 35,2 s, có 1 khung >100 ms khi làm nóng ngắn. Bản warmup 20 s ở bảng trên là bản dùng trong báo cáo.
- **High đạt ≥ 50 FPS trên RTX 3060 ở 1920×1080** (60,2 FPS bench; 73 FPS headed) và không có khung > 100 ms sau làm nóng.
- **Lite đạt 30 FPS** (đúng trần 30 FPS của preset; 0 khung > 100 ms) trên RTX 3060.
- **Chế độ rỗi/tiết kiệm:** khi không thao tác ≥ 60 s (soak) hoặc khi bật "Tiết kiệm tài nguyên", trần FPS hạ xuống 15 (đúng thiết kế `SMART_IDLE_MS_32 = 60000`); soak vì vậy ghi nhận fps 15 suốt 30 phút.
- **Hai phát hiện cần xử lý** (chi tiết và bước tái hiện ở mục 8): N1 — cơ chế tự bật "Tiết kiệm tài nguyên" kích hoạt sai trên máy mạnh (đưa 3D mặc định về Lite + 15 FPS); N2 — thời gian vào cảnh High lần đầu 28,8–35,2 s, vượt ngưỡng < 20 s lần đầu của `PERF-01` v2.

## 5. Request ra ngoài origin

- Kiểm bằng CDP `Network.requestWillBeSent` cho toàn bộ request `http(s)` không phải `127.0.0.1`/`localhost`:
  - Bản đồ + trạm 3D thật (`q1/q1b`): `[]` — 0 request ngoài origin.
  - Nộp VietQR + biên lai, khiếu nại, duyệt vi phạm (2 tab), SOS (`q4`, `q5`, `q3`): `[]` — 0 request ngoài origin.
  - 3D (trang tĩnh 8090), lệnh đèn, lease hai tab, đo FPS (`q7`, `q7c`, `q8`): `[]` — 0 request ngoài origin.
  - Soak 30 phút (3D + 3 tab xem): `ext.json` = `[]` — 0 request ngoài origin.
  - 14 lượt tải trang tĩnh `p-*` (7 route × desktop/mobile, kiểm lại sau soak): 0 request ngoài origin.
- Mọi tài nguyên dùng trong QA cục bộ đều từ `127.0.0.1`: web Vite 5173, 3D tĩnh 8090, API 8900 (qua proxy `/api` của Vite nên origin vẫn là 5173), Firebase Emulator 9099/8180/9000. Không gọi font, CDN, tile bản đồ hay dịch vụ ngoài nào.

## 6. Lỗi console

- Các luồng chạy lại trong lượt này (bản đồ + trạm thật, duyệt vi phạm, nộp VietQR + biên lai, khiếu nại, SOS, 3D + lệnh đèn, lease hai tab): **0 lỗi `error`/`exception`** trên tab công dân, cán bộ, bản đồ và 3D.
- Soak 30 phút: **0 `error`/`exception`** trên cả 4 tab. Chỉ có 6 cảnh báo (`warning`/`log-warning`) ở tab 3D: `powerPreference option is currently ignored...requestAdapter() on Windows`, 3× `Mật độ 31E: registry signature chưa hiển thị đủ Object`, `heat-history-32: không nạp được lịch sử (sai số cạnh hoặc định dạng)`, `Calling [RenderPassEncoder (unlabeled)].Draw with a vertex count of 0 is unusual`. Ba tab xem không có bản ghi console nào (`[]`).
- Kiểm lại 14 lượt tải trang tại 7 route (`/`, `/citizen`, `/citizen/map`, `/3d`, `/officer/policy`, `/admin`, `/officer`) ở desktop 1440×900 và mobile 375×812: **0 lỗi console**, không tràn ngang (`scrollWidth` ≤ viewport) ở cả 14 lượt.
- Ghi chú: trong lúc dọn các tab cũ tích lũy ở một profile Chrome headless cũ (trước khi khởi động lại profile sạch `profile-hl3`), có thấy lỗi mạng `403 Forbidden` cho `runAggregationQuery` (`getCountFromServer` của bộ lọc cán bộ). Trên profile sạch, các luồng cán bộ (kể cả `listViolations`) không tái hiện lỗi này và console rỗng; ghi lại để theo dõi nếu gặp lại trên nhiều tab/cùng tài khoản.

## 7. Soak và quota so với ngân sách (PLAN-2026-12 §3)

**Thiết lập:** `node work/qa/soak.mjs 30` chạy nền trên đúng 30,00 phút (16:35:27 → 17:05:27 giờ Việt Nam), lấy mẫu mỗi 60 s (30 mẫu, `samples.jsonl` 30 dòng). Trạm 3D thật chạy trong cửa sổ headed (preset High, `quality=high`, URL `…webgpu-materials-24.html?v=32a&app=smart&region=bac&quality=high`, tài khoản `station-3d@smtf.demo`), giữ lease và ghi "Đang ghi" suốt 30/30 mẫu. Ba tab xem trong Chrome headless: `/citizen/map`, `/citizen` (khách), `/citizen/map`. Bộ đếm `firestoreOps` + số request `/api` lấy từ preload phía API dev (`8901`), reset ngay trước mốc `base`; số liệu dưới đây là hiệu `end − base` (`work/qa/soak-analysis.json`). Không có tiến trình nào khác gọi API trong lúc soak.

**Ổn định trong 30 phút:**
- 30/30 mẫu: trạm `writer / Đang ghi`; cả 2 tab `/citizen/map` đều hiện badge "Số liệu trực tiếp từ trạm STATION-3D-01" và ô Trạng thái trực tiếp "Trạm 3D đang hoạt động" (không mẫu nào rơi về "Chưa có trạm 3D hoạt động").
- 3D: FPS 15/15 ở cả 30 mẫu — preset High, `capFps 15` do chế độ rỗi ≥ 60 s (không thao tác); `saverActive: false`. Heap 3D 147 MB đầu → 172 MB → 156 MB cuối; heap tab bản đồ 35,5 MB và 40,7 MB, tab `/citizen` 17,6 MB.
- Trạm: `violationsQueued 550`, `violationsSent 551`, `violationsSkipped 10`, `batchesSent 338`, `batchErrors 0`, `deadLetters 0`, `metricsWrites 360`, `metricsSent 540`, `segmentsSent 540`, `metricsErrors 0`, `leaseLost 0` (giữ lease không rớt lần nào).
- Console/ext: xem mục 5–6 — không lỗi `error`/`exception`, không request ngoài origin.

**Đếm thô 30 phút và quy đổi ngày demo 8 giờ (hệ số ×16 = 480/30):**

| Khoản đo | 30 phút | Quy đổi / ngày 8 giờ | Ngân sách PLAN §3 | Kết luận |
|---|---|---|---|---|
| Firestore đọc (Function) | 1.223 | **19.568** | ≤ 30.000 (giới hạn cứng 50.000) | Đạt (65 % ngân sách) |
| Firestore ghi (Function) | 1.209 | **19.344** | ≤ 8.000 (giới hạn cứng 20.000) | **VƯỢT 2,42× ngân sách; bằng 96,7 % giới hạn cứng/ngày** |
| Function gọi (`/api`) | 338 (toàn bộ là `POST /api/station/events`) | **5.408** | ≤ 3.000 | **VƯỢT 1,80× ngân sách** |
| RTDB tải xuống (ước tính từ byte WebSocket CDP) | 40,42 MB (trạm 9,21 MB + 2 tab bản đồ × 15,61 MB) | **616,8 MiB** | ≤ 300 MB | **VƯỢT ~2,06× ngân sách** |
| RTDB tải lên (trạm, WS tx) | 4,19 MB | 64,0 MiB | (không có ngân sách riêng; giới hạn tải 10 GB/tháng) | Trong giới hạn |
| Kết nối RTDB đồng thời | đỉnh 3 (1 trạm + 2 bản đồ) | — | ≤ 100 | Đạt |
| RTDB đọc/ghi phía Function | đọc 672, ghi 1.002 (91,9 KB tải về) | đọc 10.752, ghi 16.032 (1,4 MiB) | — | Ghi nhận |
| RTDB đọc/gói tin của 2 tab bản đồ (SDK metrics) | 2 × 3.205 lượt đọc, 2 × 192 KB | 102.560 lượt đọc, 5,9 MiB | — | SDK chỉ đếm snapshot, **không đủ** cho listener `onValue` (xem dưới) |

**Vượt ở đâu và vì sao (phân bổ từ log):**
- **Firestore ghi 1.209 = ~533 tài liệu vi phạm mới + 338 tài liệu `events` (1/lô) + 338 lần ghi `counters/events` (1/lô).** Trạm sinh 550 vi phạm trong 30 phút (~18,3/phút) nhưng gom lô rất nhỏ: 338 lô cho 551 bản ghi, trung bình **1,63 bản ghi/lô** dù trần lô là 20; nhịp gửi ~5,3 s/lô. Mỗi lô tốn thêm 2 lượt ghi tài liệu (events + counters) và 1 lượt gọi Function, cộng thêm 1 lượt đọc kiểm trùng + đọc bộ đếm cho từng bản ghi/lô. Việc này kéo Firestore ghi lên gần chạm giới hạn cứng 20.000/ngày (96,7 %) chỉ với 3 tab xem.
- **Function gọi 338/30 phút = 100 % `POST /api/station/events`** (11,3 lượt/phút) do cùng nhịp gom lô ở trên; không có `GET /api/live` nào trong soak (các tab bản đồ nghe RTDB thành công, không phải chuyển sang poll dự phòng). Muốn về ≤ 3.000/ngày cần ≤ 6,25 lô/phút (hiện 11,3) — ví dụ nới thời gian gom lô (≥ 4–5 s hoặc gom đủ N mới gửi), hoặc giảm tần suất sinh vi phạm của trạm.
- **RTDB tải xuống:** đo trực tiếp byte trên WebSocket RTDB (`ws://127.0.0.1:9000/.ws?...`, không tính HMR Vite vì rx = 0 B): một tab `/citizen/map` nhận **374.171 byte trong 60 s ổn định = 365 KB/phút ≈ 171,3 MiB/ngày/tab**. Với 2 tab bản đồ + trạm (9,21 MB/30 phút ≈ 140,5 MiB/ngày): **~483 MiB/ngày theo nhịp ổn định 60 s**, còn số đo cả 30 phút của soak là **616,8 MiB/ngày** (cao hơn do lần nạp đầu và các phút đầu). Cả hai đều vượt ngân sách 300 MB/ngày. Nguyên nhân nghi ngờ: `outputs/smart-traffic/web/src/data/live-heat-rtdb.ts:19` nghe `onValue(ref(db, 'live/segments'))` **cả nhánh gốc**, trong khi trạm ghi kèm `live/segments/metrics` (KPI, fps, signal_states, …) mỗi ~5 s qua `enqueueSegment32`/`flushSegments32` (`station-client-32.js`); bản đồ chỉ cần `heat` nhưng tải cả `metrics`. Lưu ý `getTransport().metrics.rtdbBytesDownloaded` của trình duyệt chỉ cộng 3.369 B/60 s (chỉ tính snapshot/đọc lộ), **không phản ánh** byte của listener `onValue`, nên nếu chỉ nhìn metrics sẽ tưởng đạt ngân sách.
- **Tham chiếu soak rút gọn lượt trước** (`work/qa/soak-previous`, 17 phút, cao 15 FPS, 3 tab xem): writes 655, reads 671, calls 188 → cùng tốc độ (~38,5 ghi/phút, ~11 gọi/phút), khớp với số đo 30 phút này.
- **Ghi chú phạm vi:** số liệu đọc/ghi trên là phía Function (API dev). Trong soak không có công dân/cán bộ đăng nhập nên chưa tính Firestore đọc của các luồng đó (mỗi lần mở hồ sơ công dân đọc theo biển × giới hạn 100, cán bộ đọc danh sách + `count()`); một ngày demo thật có thêm các lượt đó sẽ làm trần đọc/ghi tăng thêm, càng không còn dư địa nếu giữ tốc độ ghi hiện tại.

## 8. Danh sách lỗi theo mức

### Chặn

**B1 — Lệnh điều khiển đèn từ cán bộ không được trạm 3D áp dụng (`pending → rejected COMMAND_UNSUPPORTED`; cán bộ nhận lệnh hết hạn 10 s)**

- **Bước tái hiện:**
  1. Mở 3D `?v=32a&app=smart&region=bac` bằng tài khoản trạm `station-3d@smtf.demo`, chờ HUD "Trạm: Đang ghi" (lease `station-3d`).
  2. Ở tab headless mở `/officer`, đăng nhập `commander1@smtf.demo` (vai trò chỉ huy trực ban), vào tab **Điều khiển** (`#officer-tab-controls`).
  3. Bấm nút **"Ưu tiên nhóm 0"** ở một nút giao (hoặc đổi chế độ đèn / kịch bản).
- **Thực tế:** officer hiện "Đã gửi lệnh, đang chờ trạm xác nhận (tối đa 10 giây)…"; HUD 3D hiện "Lệnh command.created: rejected · COMMAND_UNSUPPORTED"; `commandLog()` của trạm ghi 2 mục: `{command_id:null,type:"command.created",status:"pending"}` rồi `{command_id:null,type:"command.created",status:"rejected",reason_code:"COMMAND_UNSUPPORTED",ack_ok:true}`; `stats.commandsApplied = 0`, `commandsRejected = 1`; trạm không ghi ack vào RTDB `commands/{id}`. Sau 10 s officer báo "Trạm không phản hồi trong 10 giây (lệnh hết hạn). Mở trang 3D để chạy trạm." dù trạm vẫn đang chạy.
- **Kỳ vọng:** lệnh đi `pending → applied`, HUD trạm hiện "Lệnh cmd-…: applied", officer thấy "Đã ghi đè …: ưu tiên nhóm 0 trong 60 giây." (hoặc "Đã gửi lệnh chuyển đèn…").
- **Bằng chứng:** `work/qa/q7-3d-flows.out`, `work/qa/q7b-cmd-check.out`, ảnh `tasks/M5-QA/shots/o10-lenh-den-bi-tram-tu-choi-3d.jpg`; RTDB/UI không có trạng thái `applied`.
- **Nguyên nhân nghi ngờ (đọc mã, không sửa):**
  - `shared/transport/live.ts:67-86` (`buildLiveEventSummary`) chỉ giữ `seq, type, code, node, at` và `id` khi khớp mẫu `VIO-*`; `shared/transport/firebase.ts:361-375` (`toLiveEnvelope`) phát sự kiện `command.created` không có `command_id`/payload lệnh.
  - `server/routes/commands.ts:86-99` ghi event `command.created` và đẩy tóm tắt `live: { code: null, node: null }`, không kèm `command_id`/loại lệnh vào `live/events`.
  - `outputs/hcmc-poc/station-client-32.js:1157-1196` (`handleCommandEvent32`) nhận `event="command.created"` với `data.type="command.created"`, `data.command_id` không có → bỏ qua nhánh đọc `commands/{id}` (`readCommandFromTransport32`); `commandType` rơi về `"command.created"` → router trả `COMMAND_UNSUPPORTED`; vì `commandId` null nên không gọi `ackCommand`, lệnh RTDB giữ `pending` đến khi hết hạn 10 s.
  - Có dấu hiệu lệch hợp đồng giữa `M2-STATION` (trạm nghe sự kiện `command.created` kèm payload/command_id, đọc `commands/{id}`) và `M1-FUNCTIONS`/`M1-TRANSPORT` (chỉ công khai tóm tắt tối thiểu, không dành riêng kênh lệnh cho trạm).
- **Hướng xử lý gợi ý:** thêm kênh nhận lệnh cho trạm — hoặc bổ sung `command_id` (và loại lệnh, không dữ liệu cá nhân) vào tóm tắt `live/events` cho `command.created` để trạm gọi `readCommandFromTransport32(commands/{id})` rồi dispatch + ack; hoặc cho transport của trạm đăng ký listener RTDB `commands/*`. Cần bổ sung test tích hợp 3D thật + officer UI (test hiện tại mới ở mức transport-memory/giả lập ack).
- **Tệp nghi ngờ:** `outputs/hcmc-poc/station-client-32.js`, `shared/transport/firebase.ts`, `shared/transport/live.ts`, `server/routes/commands.ts`. Người xử lý gợi ý: M2-STATION / M1-TRANSPORT / M3-OFFICER.

### Nặng

**N1 — "Tiết kiệm tài nguyên" tự bật / tự hạ 3D xuống Lite + 15 FPS trên máy mạnh (RTX 3060)**

- **Bước tái hiện:**
  1. Dùng profile Chrome mới (không có localStorage `citylab.*`), mở 3D URL mặc định `?v=32a&app=smart&region=bac` (chất lượng auto).
  2. Sau khoảng 15–25 s, trang tự chuyển `mode=lite` (URL có `&mode=lite`), localStorage có `citylab.32i.resourceSaver="true"` và `citylab.31i.mode="lite"`, FPS hiển thị 15.
  3. Cách kiểm trực tiếp chỉ số: mở High `?quality=high&mode=preview` (ép manual High), chạy 73 FPS nhưng `__perf32.summary()` vẫn tăng `saverSuggestions` (quan sát 1 lần trong 15 s) — tức bộ giám sát coi là "quá tải" dù máy dư sức.
- **Nguyên nhân nghi ngờ:**
  - `outputs/hcmc-poc/resource-monitor-32.js:24-36` (`resourceSample32`): `budgetMs = 1000 / capFps`, `gpuPct = frameMs / budgetMs * 100`, ngưỡng 70 %. Khi preset Lite có trần 30 FPS thì `frameMs ≈ 33 ms` = đúng 100 % ngân sách → luôn > 70 %; khi High không trần (`capFps = Infinity`) thì dùng mốc 60 Hz (`RESOURCE_REF_FPS_32 = 60`), 73 FPS → `frameMs ≈ 13,7 ms / 16,67 ms = 82 %` > 70 % → luôn bị coi là vượt GPU. Chỉ số này so thời gian khung với chính trần FPS nên **mọi máy chạy đúng/đủ nhanh đều vượt ngưỡng**.
  - `outputs/hcmc-poc/smart-app-32.js:594-660` (`installResourceMonitor32`) và `:718-726` (`applyResourceSaver32`): sau 15 s làm nóng (High) / ngay (Lite), vượt ngưỡng 3 s → `saver.set(true)` → đặt `resourceSaver=true`, `smartFrame.setSave(true)`, `modeController.choose('lite')` → tải lại trang với mode Lite, trần 15 FPS. Vì vậy trải nghiệm mặc định tự tụt chất lượng và FPS trên máy đủ mạnh, trái mục tiêu `PERF-01` (High ≥ 50 FPS).
  - `outputs/hcmc-poc/webgpu-materials-24.js:1411,1420-1422`: truyền `cap.fps` (Infinity cho High) làm `capFpsOf`, và chỉ đặt `manualHigh` khi URL có `quality=high`; chế độ auto mặc định không được bảo vệ khỏi tự hạ.
- **Bằng chứng:** `work/qa/q1-map-live.out`, `work/qa/q8-fps.out`: High 73 FPS, `saverSuggestions: 1`, `saverActive: false` (do manualHigh); profile mới sau lần mở mặc định có `citylab.32i.resourceSaver: "true"`, `citylab.31i.mode: "lite"`, FPS 15.

**N2 — Vào cảnh High lần đầu 28,8–35,2 s, vượt ngưỡng `PERF-01` v2 (< 20 s lần đầu)**

- **Bước tái hiện:** chạy `node scripts/perf/bench-3d.mjs --quality high --width 1920 --height 1080 --warmup 20 --window 12 --out work/qa/bench-high20.json` (profile tạm mới, cache trống). Kết quả: `Vào cảnh: 28832 ms từ điều hướng (tín hiệu citylab:renderer-ready)`. Lần chạy warmup 5 s: 35234 ms. Lite cùng điều kiện: 14,8–17,7 s (đạt < 20 s).
- **Nguyên nhân nghi ngờ:** thời gian biên dịch pipeline High (GTAO 8 mẫu, TRAA, bloom, bóng cascaded, texture 2048) trong `outputs/hcmc-poc/webgpu-materials-24.js` / `city-visual-runtime-30.js` / `quality-preset-32.js`, cộng thời gian nạp dữ liệu khu Bắc. Cần đo lại trên bản có cache để tách "lần đầu" và "đã có cache"; con số trên là lần đầu thực tế của bench.
- **Tệp nghi ngờ:** `outputs/hcmc-poc/webgpu-materials-24.js` (khởi tạo pipeline/texture), `outputs/hcmc-poc/quality-preset-32.js`, `scripts/perf/bench-3d.mjs`.

**N3 — Quota ngày demo 8 giờ vượt ngân sách §3 khi soak trạm 3D thật 30 phút + 3 tab xem: Firestore ghi 19.344/8.000, Function gọi 5.408/3.000, RTDB tải xuống ~483–617 MiB/300 MB**

- **Bước tái hiện:** dựng `npm run dev` + emulator `demo-smtf` + `static.mjs` (8090) + `ops-preload` (8901); chạy `node work/qa/soak.mjs 30` (trạm 3D headed `quality=high` giữ lease + 2 tab `/citizen/map` + 1 tab `/citizen` khách; mẫu 60 s); chạy `node work/qa/analyze2.mjs` và `node work/qa/q10-ws-bytes.mjs` (đo byte WebSocket theo URL). Kết quả chi tiết ở mục 7.
- **Tóm tắt số vượt:** Firestore ghi 1.209/30 phút → **19.344/ngày** (ngân sách 8.000; giới hạn cứng 20.000 → đã dùng 96,7 %); Function gọi 338/30 phút `POST /api/station/events` → **5.408/ngày** (ngân sách 3.000); RTDB tải xuống **616,8 MiB/ngày** theo số đo WS 30 phút (~483 MiB/ngày theo nhịp ổn định 60 s) so với ngân sách 300 MB (một tab `/citizen/map` nhận 365 KB/phút). Firestore đọc 19.568/ngày nằm trong ngân sách 30.000 nhưng không còn nhiều dư địa; kết nối RTDB đỉnh 3/100 (đạt).
- **Nguyên nhân nghi ngờ:**
  - Gom lô vi phạm quá nhỏ: 338 lô cho 551 bản ghi (~1,63/lô, trần 20) → mỗi lô tốn 1 lượt gọi Function + 2 lượt ghi Firestore (`events` + `counters/events`) + 1 lượt đọc bộ đếm, cộng 1 lượt đọc kiểm trùng + 1 lượt ghi mỗi vi phạm. Tệp: `outputs/hcmc-poc/station-client-32.js` (`BATCH_MAX_AGE_MS`, `createBatchQueue32`/`sendBatch32`, khoảng dòng 28–40 và 916–995), `server/routes/station.ts` (`postStationEvents`, `writeEventsInTransaction` trong `server/lib/events.ts`), `outputs/hcmc-poc/violation-perception-32.js` (tần suất sinh vi phạm ~18,3/phút trên sim khu Bắc).
  - Tải RTDB: `outputs/smart-traffic/web/src/data/live-heat-rtdb.ts:19` nghe `onValue` trên cả `live/segments` thay vì chỉ `live/segments/heat`, nên mỗi tab bản đồ nhận cả `live/segments/metrics` (KPI, fps, signal_states, …) mà trạm ghi mỗi ~5 s (`enqueueSegment32`/`flushSegments32` và payload metrics của `smart-app-32.js`); trạm cũng nhận byte lớn qua `subscribe()` (`live/events`).
- **Ảnh hưởng:** với 3 tab xem đã vượt ngân sách §3 và gần chạm giới hạn cứng Firestore ghi/ngày (20.000); ngày demo đông người xem (20 người xem theo kịch bản ngân sách) RTDB sẽ vượt mạnh hơn nếu vẫn nghe cả `live/segments`. Cần sửa trước khi demo công khai bằng tiền Spark thật.

### Nhẹ

**L1 — VIO-SEED-004 (mã LANE) ở `notified` nhưng mức phạt chưa xác minh → không nộp phạt được; bộ đếm "Cần nộp 1" đi cùng "Số tiền cần nộp: 0 đ"**

- **Bước tái hiện:** đăng nhập `citizen1@smtf.demo` → tab Tài khoản của tôi ngay sau seed: hồ sơ "Đi không đúng phần đường, làn đường" (VIO-SEED-004) ở trạng thái "Đã thông báo", bộ đếm "Cần nộp 1", số tiền cần nộp 0 đ; mở chi tiết hiện "Mức phạt đang cập nhật theo NĐ 168/2024/NĐ-CP", "Điểm GPLX trừ: Chưa chốt" và không có khung nộp VietQR (chỉ báo `PENALTY_UNAVAILABLE`).
- **Đánh giá:** nhiều khả năng là dữ liệu mẫu cố ý (catalog chưa có mức phạt LANE), nhưng dễ gây nhầm khi demo "công dân còn khoản cần nộp mà không nộp được". Luồng nộp VietQR thực tế đã kiểm thành công với VIO-SEED-001 sau khi cán bộ xác nhận + gửi thông báo (mục 2).
- **Tệp nghi ngờ:** `firebase/seed-data.mjs` (VIO-SEED-004), `shared/catalog/penalties.json`, `outputs/smart-traffic/web/src/routes/citizen/ViolationDetail.tsx`, `src/data/citizen.ts` (`payableAmount`/`isDue`).

**L2 — `brief.json` của M5-QA khai `writablePaths` khác vai trò `browser-qa` chỉ đọc làm preflight thoát mã 1**

- **Bước tái hiện:** `node scripts/agent/preflight.mjs --task M5-QA --role browser-qa` → "Preflight: Vai trò chỉ đọc phải có phạm vi ghi trống." (mã thoát 1), do `tasks/M5-QA/brief.json` có `"writablePaths": ["tasks/M5-QA/"]` còn `scripts/agent/preflight.mjs:113` bắt role `browser-qa` phải có phạm vi ghi rỗng. Đây là lỗi cấu hình quy trình, không phải lỗi sản phẩm; cần thống nhất cách cho phép browser-qa ghi báo cáo/ảnh trong `tasks/<ID>/` (hoặc tách thư mục bằng chứng khỏi `writablePaths` mã).

**L3 — Ghi chú vận hành, không tính lỗi:** khi trang 3D mở lại ngay lúc lease cũ (của tab vừa rời) chưa hết hạn 15 s, trang mới vào chế độ xem và không tự nhận lại lease sau khi lease cũ hết hạn; phải bấm nút "Nhận quyền trạm". Hành vi này khớp mô tả PLAN §5 (tab không giữ lease hiện chế độ xem + nút nhận quyền trạm); ghi lại để QA và người dùng biết khi mở lại trang liên tiếp.
