# Đặc tả phát hành SaiGon SMTF Public Demo v2

**Phiên bản đặc tả:** `plan-2026-12` (v2) · **Fixture:** `public-demo-v1` · **Kế hoạch gốc:** [PLAN-2026-12](PLAN-2026-12.md) · **Mốc khảo sát trước đợt:** `3f8e31e`.

Các mục dưới đây quy định hành vi phải đạt trước khi phát hành. [Hợp đồng UI và lõi](CONTRACT-PUBLIC-DEMO.md) quy định giao diện tại biên. [Bàn giao](HANDOFF.md) trỏ tới kế hoạch và `tasks/<ID>/`. Khi v2 khác v1, tài liệu này và kế hoạch 12/2026 thắng.

## 1. Mục tiêu và phạm vi

Một bản public chạy trên **Vercel Hobby (build từ GitHub)** và **Firebase gói Spark**, không có Cloudflare Pages và không chạy FastAPI. FastAPI/SQLite vào tag `archive/fastapi-2026-12` ở lát `M1-FUNCTIONS`; Cloud Functions không dùng. Mọi dev và test chạy trên Firebase Emulator; không lát nào ghi vào project Firebase thật trừ `M5-DEPLOY`.

Một SPA Vite + React 18 + TypeScript phục vụ bốn lối vào cùng origin: `/citizen`, `/officer`, `/admin`, `/3d` (mở trạm hoặc nhúng). Bản public dùng dữ liệu mô phỏng khu Bắc TP.HCM và tài khoản mẫu. Một khách mở 3D bằng phiên ẩn danh, dữ liệu phiên tách khỏi tài khoản vận hành. Các tab cùng origin cùng hồ sơ trình duyệt thấy cùng dữ liệu qua luồng sự kiện, không polling.

| Lối vào | Nội dung |
|---|---|
| `/citizen` | Tra cứu biển, hồ sơ công dân, bản đồ và dự báo, nộp phạt VietQR mẫu, khiếu nại, thông báo. |
| `/officer` | Vi phạm, khiếu nại, thống kê, bản đồ nhiệt, điều khiển, nhật ký, đăng ký cán bộ, duyệt tài khoản và trang chính sách dữ liệu. |
| `/admin` | Người dùng mẫu, vai trò, duyệt cán bộ, lưu trữ và nhật ký. |
| `/3d` | Trạm 3D khu Bắc, mở trực tiếp hoặc nhúng; giữ lease trạm mới được ghi `live/*`, `commands/*` và `station/lease`. |

Nguồn dữ liệu chung là `shared/catalog`; dữ liệu sống ở Firebase Realtime Database; hồ sơ có vòng đời ở Firestore; chuyển trạng thái cần quyền đi qua Vercel Function. Luật nghiệp vụ viết một lần bằng TypeScript trong `shared/rules/`. Ứng dụng trên trình duyệt chỉ gọi origin Vercel của bản đang chạy, domain Firebase Auth/Firestore/RTDB và Emulator khi chạy local.

## USER-01 Luồng người dùng và trạng thái lỗi

### Bốn nhóm tính năng

1. **Hồ sơ công dân.** Thẻ định danh mẫu, điểm GPLX `/12` theo Luật 2024, biểu phạt NĐ 168 lấy từ catalog, trạng thái hồ sơ theo vòng đời, biên lai, VI/EN. Mức phạt chỉ đọc từ catalog nên không thể lệch với biểu phạt; biên lai đếm từ `payments`.
2. **Bản đồ và dự báo.** Bản đồ nhiệt, cảnh báo kẹt `+15/+30/+60` phút từ forecast worker sẵn có, lộ trình né kẹt trên road graph khu Bắc (phút tiết kiệm, CO₂), điểm an toàn. Mọi con số kẹt xe cùng lấy từ `live/segments` và một hàm dự báo.
3. **Nộp phạt VietQR.** QR theo chuẩn VietQR sinh cục bộ, tài khoản thụ hưởng là tài khoản kho bạc mẫu trong catalog, xác nhận ghi `payments` qua Function. Không bao giờ dùng tài khoản cá nhân; không form thẻ.
4. **Cán bộ.** Đăng ký kèm số định danh, chờ admin duyệt trong app, SOS 115 (liên kết `tel:`), trang chính sách dữ liệu NĐ 13. Không gửi ảnh hoặc dữ liệu cá nhân ra dịch vụ ngoài.

Các chức năng hiện có chuyển sang SPA vẫn giữ hành vi, trừ chỗ đổi sang luồng sự kiện: tra biển, cảnh báo, hồ sơ, gắn/bỏ biển, vi phạm, khiếu nại, thông báo; phía cán bộ: vi phạm, khiếu nại, thống kê, bản đồ nhiệt, điều khiển, nhật ký, quản trị. Bỏ polling 5, 15, 30 giây; polling chỉ còn làm dự phòng khi listener lỗi.

Ràng buộc trình bày theo [DECISIONS §6](DECISIONS.md) vẫn giữ: không dùng logo hoặc tên miền của cơ quan, ngân hàng hay cổng dịch vụ thật.

### Vòng đời vi phạm

```text
needs_review ─► confirmed ─► notified ─► paid
     │              │             └────► appealed ─► upheld ─► (quay lại notified, cho nộp)
     └► dismissed   └► dismissed                   └► cancelled
```

- Bảng chuyển trạng thái, vai trò được phép và hiệu ứng phụ nằm trong `shared/catalog/violation-lifecycle.json`; Function đọc bảng này để từ chối chuyển trạng thái sai.
- Chỉ trừ điểm GPLX khi `confirmed`. Hoàn điểm khi `cancelled`.
- Chỉ nộp phạt được khi `notified`. Biên lai là bản ghi `payments`, không phải cờ trên vi phạm.
- Nút "Phát sinh vi phạm thử" chỉ tạo bản ghi ở trạng thái `needs_review`; không có đường tắt sang `confirmed`.
- Mọi bộ đếm trên UI (cần nộp, chờ xác minh, đã hoàn tất, điểm GPLX, tổng tiền) là truy vấn tổng hợp `count()`/`sum()` trên Firestore, không lưu riêng.

### Tra cứu và hồ sơ công dân

1. Khách tra biển chuẩn hoặc viết liền. Cổng hiển thị kết quả rỗng khi biển hợp lệ và chưa có bản ghi công khai. Cổng hiện lỗi tại ô nhập khi sai định dạng. Chỉ trả trường công khai và hồ sơ được phép theo Security Rules và hợp đồng v2.
2. Tài khoản công dân mẫu có sẵn một biển gắn với hồ sơ có thể thao tác. Người dùng đăng ký mẫu, đăng nhập, gắn hoặc bỏ biển bằng mã đăng ký mẫu, lọc và mở hồ sơ, gửi khiếu nại, theo dõi kết quả và đánh dấu thông báo đã đọc. Nộp phạt mẫu tạo bản ghi `payments` qua Function khi trạng thái là `notified`. Form chỉ yêu cầu thông tin mẫu. Hai lần gửi cùng hồ sơ phải cho kết quả nhất quán, với nhật ký `events` liên quan và dedup theo định danh giao dịch.
3. Trang phân biệt màn hình đang tải, biển không hợp lệ, không tìm thấy, kết quả chưa cập nhật, kho lưu trữ gặp lỗi và lỗi ảnh. Thao tác bằng bàn phím, focus rõ, thông báo có chữ thay vì chỉ đổi màu.

### Cán bộ, chỉ huy và quản trị

1. Cán bộ đăng nhập tài khoản mẫu, lọc và xem bảng/ảnh vi phạm, xác nhận, yêu cầu xác minh, gỡ, thông báo, giải quyết khiếu nại và xem thống kê/nhật ký phù hợp với quyền. Bản ghi bị đổi trong tab khác cập nhật khi có sự kiện hoặc khi lấy lại focus.
2. Chỉ huy và quyền được phép chuyển đèn cố định/thích ứng, ghi đè pha, chọn kịch bản cao điểm/chặn làn/ngập/xe ưu tiên và đặt VMS qua lệnh ghi `commands/{command_id}`. UI luôn đọc trạng thái đã áp dụng từ trạm. Khi trạm chưa mở hoặc không giữ lease, chỉ rõ cần mở 3D và giữ các chức năng hồ sơ dùng được. Lệnh hết hạn, bị từ chối hoặc trạm mất kết nối có trạng thái riêng.
3. Quản trị viên xem người dùng mẫu, xem lưu trữ, duyệt cán bộ đăng ký, bật/tắt tài khoản và đổi các vai trò mà Function cho phép. Người dân và cán bộ không nâng quyền qua form, URL hay thông điệp sự kiện. Vai trò nằm ở custom claims và chỉ Vercel Function được đặt; Security Rules chặn client ghi trường trạng thái.
4. Trang chính sách dữ liệu NĐ 13 và liên kết SOS `tel:115` hiện rõ trên khu vực cán bộ; không gửi ảnh hoặc dữ liệu cá nhân ra dịch vụ ngoài.

## CAM-01 Góc nhìn 3D và camera

1. Bản đồ mở ở góc toàn khu. Mỗi nút có nút **Tới nút giao**, góc cao thấy các vạch dừng và các hướng tiếp cận, nút **Về toàn khu** và **Góc chuẩn**. Chọn lại góc sau resize, fullscreen hoặc đổi Lite giữ cùng nút đang xem. Cảnh được phép cuộn/phóng bằng chuột và chạm, UI có thao tác bàn phím thay thế.
2. Một bảng điều khiển chính có thể thu gọn, không phủ đối tượng đang thao tác ở viewport 390, 768 và 1440 px. Bản đồ, đèn, tuyến, camera và bảng quyết định dùng cùng `junction_id` và nhãn giao lộ. Cán bộ nhìn ảnh đủ khung ở fullscreen, thấy nguồn, thời gian và trạng thái khung cũ. Giữ mã camera cũ, thêm ít nhất một góc quan sát cho mỗi cụm mới.
3. Khi WebGPU không khả dụng, mở bằng WebGL2 nếu có. Nếu không có WebGL2, hiện lý do, đường về hai web, ảnh mẫu có ghi nguồn và nội dung thuyết trình đã đo. Tách quyền dùng các form nghiệp vụ khỏi khả năng render 3D.
4. Ảnh camera, ảnh mẫu và ảnh bằng chứng nằm trong bản build tĩnh; không phụ thuộc Cloud Storage hay backend. Ảnh khung sống đi qua transport trong phiên hiện tại, không lưu vĩnh viễn.

## SIM-01 Lõi giao thông và hình học

### Mở rộng mạng

Giữ sáu mã nút bố trí thành năm giao lộ logic hiện tại. Thêm năm cụm theo bảng. Xác minh lại cụm và các vạch dừng trên đồ thị làn trước khi phát hành. Các mã `Bac-*` dưới đây là ID phân phối cho UI và cấu hình, khác với OSM ID. Các nhánh của cùng cụm ở cao độ khác nhau phải có cấu hình tuyến phù hợp, tránh nối tắt xuyên cầu hoặc ngược chiều.

| ID cụm mới | Giao lộ | OSM ID |
|---|---|---|
| `Bac-01` | Phan Đăng Lưu × Lê Quang Định | `12310895540`, `2351201590` |
| `Bac-02` | Ung Văn Khiêm × Nguyễn Gia Trí | `366376129` |
| `Bac-03` | Ung Văn Khiêm × Nguyễn Văn Thương | `366416151` |
| `Bac-04` | Điện Biên Phủ × Nguyễn Văn Thương | `7975327079` |
| `Bac-05` | Điện Biên Phủ × Nguyễn Hữu Cảnh | `2028465981` |

Nguồn kiểm lần đầu là `outputs/hcmc-poc/data/road-graph-31.json`. Kiểm đồ thị có hướng đã thấy đường đi hai chiều tới Hàng Xanh cho các ứng viên. Nghiệm thu ở cấp làn cần ảnh mỗi hướng, đường vào/ra hợp lệ, phép chiếu camera, cao độ, quan hệ xung đột và phép thử xe qua. Nếu không đạt, ghi rõ nguyên nhân và sửa cấu hình cụm trước khi đóng mục. Vạch dừng nằm trên làn vào, đầu đèn đúng bên và đứng ngoài đường xe chạy. Đo và hiệu chỉnh khoảng chuyển làn, bán kính rẽ, khoảng trống quay và vị trí vạch dừng. Cùng hình học đó cấp dữ liệu cho mô phỏng và bản vẽ. Tách đầu đèn giao thông khỏi đèn trang trí khi kiểm ảnh.

### Tuyến, điều tiết và công cụ chẩn đoán

- Sinh chuyến từ cổng/đoạn xuất phát đến một điểm đích theo seed. Danh sách demo gồm chuyến qua Hàng Xanh tới trục Điện Biên Phủ – Nguyễn Hữu Cảnh và chuyến tới Ung Văn Khiêm – Nguyễn Văn Thương. Giải tuyến theo đồ thị có hướng và phép rẽ hợp lệ. Chi phí gồm thời gian đi, hàng chờ và khả năng tiếp nhận; sự cố khóa cạnh làm cạnh bị loại khỏi tuyến. Giữ tuyến khi chênh lệch không đáng kể để tránh đánh võng. Tính lại tại nút có lối hợp lệ và ghi lý do khi đổi hoặc không tìm được tuyến.
- Lõi mô phỏng bước cố định 0,1 giây, độc lập FPS. Kịch bản chạy được với cùng seed ở Node và trình duyệt. Guardrail gồm vùng xung đột, giữ khoảng cách xe, hạn chế đưa xe vào lối ra đầy, tối thiểu/tối đa xanh theo bộ điều khiển và phục vụ nhóm chờ đủ lâu. Khi chuyển nhóm xanh, đi qua vàng 3 giây, đỏ chung 2 giây. Xác minh cả ghi đè và xe ưu tiên tôn trọng luồng chuyển này. Hai chế độ dùng cùng topology và phân bố nhu cầu theo seed.
- Chỉ thay mật độ khi kịch bản yêu cầu. Đếm xe chưa được nhận vào mạng, chờ lối ra, hoàn tất chuyến, phiên phục hồi kẹt, và thời gian kẹt theo nút. Phục hồi phải có sự kiện, nguyên nhân và ID xe. Khi xuất kết quả, phân biệt xe qua vạch hoặc đến đích với xe bị thu hồi/tái sinh.
- Công cụ chẩn đoán có tạm dừng/chạy tiếp, bước 0,1 giây, lọc theo xe/nút và xuất JSON. Mỗi mẫu nêu build ID, seed, kịch bản, thời điểm sim, nút, hướng, số xe chờ, sức chứa lối ra, pha và nguyên nhân dừng. Mã lý do chuẩn trong [hợp đồng](CONTRACT-PUBLIC-DEMO.md). Chế độ gỡ lỗi bật theo yêu cầu và nằm ngoài luồng chấm thi mặc định.
- Hash hồi quy 31A `c05ce91e` (sim 300 bước, không tham số) giữ nguyên qua mọi lát và mọi preset đồ họa.

## SIM-A1 Đối chứng và minh bạch quyết định

Bảng quyết định hiển thị nhóm đang xanh, hàng chờ và sức chứa theo nhóm, điểm hai nhóm, giới hạn an toàn đang áp dụng và lý do giữ/chuyển. Nhãn **Đo đang chạy** lấy từ phiên hiện tại. Nhãn **Đối chứng theo seed** lấy từ kết quả cặp cố định/thích ứng có commit, seed, nhu cầu và cửa sổ đo. Dùng seed `31031–31035`, `300–1800 s` từ script A/B hiện có. Mục tiêu `SIM-A1`: trung bình của các mức giảm trễ theo cặp ≥ 15%, lưu lượng qua nút giảm ≤ 5% trên từng seed. Mẫu đối chứng thiếu một cặp, không có xe qua hoặc chứa số không hợp lệ là dữ liệu cần sửa. Công bố cả hàng chờ biên, số chuyến hoàn tất, số xe phục hồi và số đo toàn mạng để nhìn thấy việc dời ùn tắc giữa các nút. [Nghiên cứu áp lực có xét sức chứa](https://arxiv.org/abs/1309.6484)

## AI-01 Nhận diện ảnh

- **Mặc định (M4-AI-CODE):** bản code là mặc định; mô hình ONNX là tuỳ chọn khi Nhóm B thả vào khe `models/`. Không có mô hình thì phần ONNX ở trạng thái BLOCKED (chờ mô hình Nhóm B), không tính là FAIL; bản code vẫn phải PASS.
- YOLOX-Nano ONNX 416×416 từ bản `0.1.1rc0`, trọng số `yolox_nano.onnx` có SHA-256 `c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d` và kèm giấy phép. ONNX Runtime Web dùng WASM trong Web Worker. Đầu vào lấy từ khung màu chưa vẽ overlay, thay đổi kích cỡ có lưu tọa độ của vùng ảnh thật. Lọc nhãn xe, score và NMS. Trả khung theo tọa độ chuẩn hóa trong ảnh gốc và gắn `frame_id`. Chỉ vẽ hộp khi frame và camera khớp ảnh đang xem. Mất model, hết thời gian, lỗi worker hoặc ảnh hợp lệ với 0 phát hiện phải hiển thị đúng trạng thái. Kiểm ground truth được gắn nhãn độc lập, gồm có xe, trống, xe sát biên, ánh sáng khác và ảnh bị crop/letterbox. Khi trả ảnh mẫu, vẫn chạy inference thật nếu chọn **Thử nhận diện**. [YOLOX-Nano từ upstream](https://github.com/Megvii-BaseDetection/YOLOX/releases/expanded_assets/0.1.1rc0) · [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)
- **Khe mô hình `models/`:** mỗi mô hình nằm ở `models/<tên>/model.onnx` kèm `manifest.json` ghi lớp, kích thước đầu vào, tiền xử lý, SHA-256, giấy phép và nguồn train. `npm run model:eval <tên>` chấm trên bộ ground truth độc lập `models/gt/`. Mô hình chỉ được đặt mặc định khi thắng YOLOX-Nano trên bộ này; mô hình Ultralytics (AGPL) phải ghi rõ giấy phép trong manifest.
- UI chỉ nói bộ điều phối dùng dữ liệu mô phỏng. AI nhận diện hình ảnh chạy riêng. Lớp người dùng thấy thể hiện ảnh đầu vào, nhãn, confidence, hộp, thời gian xử lý, lúc chưa tải và lỗi. Khung bao hình học gỡ lỗi bật riêng, gắn nhãn rõ và giữ ngoài ảnh bằng chứng.

## PERF-01 Hiệu năng và tải tài nguyên

- Giữ three.js r186 WebGPU, tự chuyển WebGL2 khi cần. Một scheduler khung duy nhất theo tầng (khung, 4 Hz, 1 Hz); hạ nhịp khi tab ẩn; huỷ timer, listener, worker, object URL và giải phóng tài nguyên khi rời trang. Tốc độ sim và luật đèn không đổi theo preset.
- **Preset Lite:** độ phân giải động 0,6–0,75× tự hạ khi FPS tụt; sim vẫn chạy đủ 3600 xe nhưng chỉ vẽ tối đa khoảng 600 xe gần nhất, xe xa vẽ dạng hộp; chỉ tải khu Bắc, nhà xa dùng LOD thấp; tắt GTAO, bóng và mưa canvas; không cắt camera.
- **Preset High:** dồn tải sang GPU (bóng, GTAO, mật độ cao), main thread không vượt 8 ms mỗi khung; DPR tối đa 1,5.
- **Ngưỡng nghiệm thu:**
  - Lite trên GPU tích hợp Intel HD 520, RAM 8 GB, độ phân giải 1366×768: median FPS ≥ 30.
  - High trên RTX 3060, 1920×1080: median FPS ≥ 50, không khung nào > 100 ms sau làm nóng.
  - Vào cảnh < 8 giây khi đã có cache, < 20 giây lần đầu.
- **Đo:** `npm run bench:3d` ghi median FPS, p95 frame time, số khung > 100 ms, thời gian vào cảnh và heap trong cửa sổ 60 giây sau 20 giây làm nóng. Kết quả máy thật lưu kèm tên phần cứng, driver và commit; kết quả headless chỉ để tái hiện, không thay kết quả máy thật.

## PUB-01 Đóng gói và phát hành

- Một bản public duy nhất trên **Vercel Hobby**, build từ GitHub đúng commit; không còn Cloudflare Pages. Tài nguyên cảnh, texture, model, ảnh mẫu và giấy phép nằm cùng gói hoặc tệp tĩnh do chính origin Vercel phục vụ.
- Tổng gói tĩnh public ≤ 80 MB (dưới hạn tải tệp tĩnh 100 MB của Vercel Hobby); có test chặn `ASSET-BUDGET`. Manifest theo commit ghi relative path, kích thước, SHA-256 và nguồn tài nguyên. Bundler dùng danh sách cho phép. Giữ giấy phép và ghi công nguồn cần thiết.
- Lọc cảnh khu Bắc từ đa giác và đoạn nối cần thiết, giữ các cầu biên có tuyến hợp lệ. Cùng quy trình sinh graph, bản đồ đường, bảng camera/đèn và chỉ mục dự báo. Kiểm không có cạnh, junction, camera hoặc tile tham chiếu ID đã lọc. Loại runtime DB, thông tin đăng nhập cục bộ, dump, ảnh bằng chứng thật và thư mục kết quả agent khỏi gói.
- Trên bản public, kiểm network từ browser sạch chỉ tới origin Vercel của bản đó và các domain Firebase (Auth, Firestore, RTDB) cần cho phiên; không gọi storage ngoài, không gọi Pages hay FastAPI.
- Tệp nhị phân lớn nếu dùng Git LFS phải được Vercel lấy về được khi build; kiểm ở `M5-DEPLOY` và giữ ngân sách 80 MB. Chi tiết triển khai ở [runbook](../deploy-public.md).

## DATA-01 Dữ liệu Firebase, quyền và ngân sách

- **Firestore** (hồ sơ có vòng đời): `violations/{id}`, `payments/{id}`, `complaints/{id}`, `profiles/{uid}`, `officers/{uid}`, `events/{seq}` (chỉ thêm, không sửa), `sessions/{uid}/…` (không gian riêng mỗi phiên public, dọn hằng ngày). Trạm chỉ tạo `violations` ở `needs_review`; chuyển trạng thái, thanh toán, duyệt hồ sơ và duyệt cán bộ đi qua Vercel Function.
- **Realtime Database** (trạng thái sống tần suất cao): `live/junctions/{id}`, `live/kpi`, `live/segments/{id}`, `commands/{command_id}`, `station/lease`. Mỗi client một kết nối; KPI ghi ≤ 1 lần/2 giây; trạm gom lô ghi.
- **Firebase Auth:** vai trò `citizen`, `officer`, `commander`, `admin` lưu ở custom claims; chỉ Vercel Function được đặt claim. Khách public dùng Anonymous Auth, sim chạy cục bộ, ghi vào `sessions/{uid}` với giới hạn lượt; chỉ tài khoản vận hành giữ lease trạm dùng chung.
- **Security Rules:** client chỉ đọc dữ liệu được phép theo vai trò; công dân chỉ đọc vi phạm thuộc biển đã liên kết và hồ sơ của mình; client không ghi được trường trạng thái (`status`, `points`, `payments`, `officers`); `events` chỉ đọc với client; `live/*` đọc được sau đăng nhập, chỉ người giữ `station/lease` được ghi; `commands/*` do Function ghi, trạm chỉ cập nhật ack.
- **Luật nghiệp vụ** (mức phạt, điểm GPLX, máy trạng thái) viết một lần bằng TypeScript trong `shared/rules/`; Function, web và 3D cùng import.
- **Ngân sách quota (PLAN §3):** Firestore đọc ≤ 30.000/ngày (giới hạn miễn phí 50.000), ghi ≤ 8.000/ngày (20.000), lưu trữ ≤ 200 MB (1 GiB); Vercel Function ≤ 3.000 lượt/ngày (1 triệu/tháng); gói public ≤ 80 MB; không lưu ảnh trong Firestore và không dùng TTL delete (dọn bằng Vercel Cron hằng ngày).
- **Giới hạn Firebase gói Spark đã kiểm ngày 20/12/2026** tại [firebase.google.com/pricing](https://firebase.google.com/pricing):
  - **Realtime Database:** 1 GB lưu trữ, 10 GB tải xuống mỗi tháng, 100 kết nối đồng thời. Quota tính theo project, không theo app hay tài nguyên.
  - **Cloud Storage:** gói Spark ghi "Not applicable" cho cả bucket `*.appspot.com` cũ và `*.firebasestorage.app`/bucket thêm; không có hạn mức miễn phí dùng được. Kế hoạch không dựa vào Cloud Storage; ảnh bằng chứng là ảnh mẫu tĩnh trong bản build.
- Mọi lát có ghi dữ liệu ghi ước tính đọc/ghi trong `tasks/<ID>/BRIEF.md`; test `QUOTA-01` chạy trong `npm run check`.

## DOCKER-01 Môi trường dev và test Firebase Emulator

- **Firebase Emulator** là môi trường dev/test mặc định: Auth 9099, Firestore 8180, Realtime Database 9000 với project `demo-smtf` (tiền tố `demo-` ngăn gọi ra mạng). Firestore đổi từ 8080 sang 8180 theo repo (20/12/2026): máy dev có service hệ thống chiếm 8080 và agent không được dừng service đó; `firebase.json` là nguồn cổng. Một lệnh dựng emulator có seed từ `shared/catalog`; seed ghi đè theo catalog version, không dùng kiểu chèn bỏ qua. Không lát nào ghi vào project Firebase thật trừ `M5-DEPLOY`.
- Docker là **lớp bọc tuỳ chọn** quanh emulator, API dev và web, đặt ở `docker/dev.Dockerfile` cùng `compose.yaml` ở gốc repo (không có `Dockerfile` ở gốc); không chứa FastAPI hay SQLite nữa. FastAPI/SQLite đã vào tag `archive/fastapi-2026-12`; test pytest nghiệp vụ được chuyển thành test TypeScript tương ứng.
- Bản chạy local giữ hash hồi quy 31A `c05ce91e` (sim 300 bước, không tham số). Smoke Docker tắt và chạy lại container với volume test xác minh trạng thái không mất; dùng dữ liệu và volume tạo riêng cho lần kiểm.
- Script phải có trong `package.json`: `npm run emu` (dựng emulator), `npm run emu:seed`, `npm run emu:test` (chạy test trên emulator), `npm run dev` (emulator + seed + API dev + web). Chi tiết triển khai ở các lát `M1-FIREBASE`, `M1-FUNCTIONS`, `M1-TRANSPORT`.

## SYNC-01 Đồng bộ, sự kiện, lệnh và lease trạm

- **Sự kiện có `seq`:** mọi thay đổi có ý nghĩa ghi một bản `events` với `seq` tăng dần (bộ đếm transaction) trong Firestore; client nghe theo `seq > last`.
- **Snapshot và resync:** client mới vào đọc snapshot (catalog + truy vấn tổng hợp hiện trạng + `last_seq`), rồi nghe sự kiện từ `seq` cuối. Mất kết nối thì resync từ `seq` đã lưu (bộ nhớ, và `sessionStorage` khi có, bọc try/catch) không mất và không lặp sự kiện. Bỏ hết polling 5, 15, 30 giây; polling chỉ còn làm dự phòng khi listener lỗi. Nguồn reset thì bỏ `seq` cũ và đồng bộ lại bằng snapshot.
- **Lệnh điều khiển:** lệnh có `command_id`, ghi `commands/{command_id}` ở `pending`. UI hiện `pending` cho tới khi trạm ack `applied` hoặc `rejected`, hoặc quá 10 giây thì `expired` (kể cả khi tab quay lại sau đó). Không trả `ok` giả trước ack. Lệnh trùng `command_id` trả kết quả đã lưu; ack terminal tới trễ bị bỏ qua; lệnh lỗi có `reason_code`.
- **Lease trạm:** chỉ tab 3D giữ `station/lease` (transaction RTDB, `holder`, `expires_at`) mới được ghi `live/*`, ack `commands/*`. Gia hạn mỗi 5 giây, hết hạn sau 15 giây nếu không gia hạn. Tab khác hiện chế độ xem và nút **"Nhận quyền trạm"**; lease được nhả khi đóng/crash hoặc `pagehide`.
- **Phiên public:** khách dùng Anonymous Auth, sim chạy cục bộ, ghi vào `sessions/{uid}` với giới hạn số lượt; chỉ tài khoản vận hành được giữ lease trạm dùng chung. Mục đích: một trăm khách cùng mở 3D không làm cháy quota.

## CATALOG-01 Một nguồn dữ liệu dùng chung

- Mọi dữ liệu dùng chung (nút giao, cụm, camera, mã vi phạm, mức phạt, điểm GPLX, VMS, vai trò, chuỗi giao diện VI/EN, tài khoản kho bạc mẫu, vòng đời vi phạm, biển số kịch bản) chỉ định nghĩa trong `shared/catalog/*.json` kèm JSON Schema và `version.json`. Chép hằng số tay sang nơi khác là lỗi chặn merge.
- **Codegen:** `npm run gen:catalog` đọc catalog, kiểm schema, sinh `shared/gen/catalog.ts` cho web/Functions và `outputs/hcmc-poc/catalog-gen.js` (ESM) cho 3D. Tệp sinh có dòng đầu "TỆP SINH TỰ ĐỘNG — sửa shared/catalog rồi chạy npm run gen:catalog". Chạy lại codegen không tạo diff.
- **Kiểm lệch (`CATALOG-DRIFT`):** sinh lại ra thư mục tạm rồi so với tệp đã commit; grep không còn hằng số trùng hoặc danh sách mã vi phạm viết tay trong 3D và web. Nguồn lệch cần xoá theo PLAN §10: tên nút, 10/12 mã vi phạm, mức phạt tính hai lần, bộ sinh biển số, `VMS_IDS`, `RESTRICTED_NODE_IDS_32`, `CAMERA_ID`, `BLOCK_HX_NODE_32`, `DEFAULT_API_32`, tài khoản trạm hardcode, camera/nút, ba bản road graph.
- Seed emulator đọc cùng catalog; đổi `version.json` thì seed ghi đè dữ liệu cũ.

## QUOTA-01 Kiểm ngân sách quota trên emulator

- Test ngân sách chạy trên Firebase Emulator (hoặc bộ đếm bọc quanh SDK), kịch bản 30 phút trạm chạy cộng 20 người xem, đếm lượt đọc/ghi Firestore và băng thông RTDB, rồi quy đổi theo ngày so với ngân sách ở `DATA-01`.
- Kết quả phải nằm dưới ngưỡng: Firestore đọc ≤ 30.000/ngày, ghi ≤ 8.000/ngày, lưu trữ ≤ 200 MB; RTDB trong 1 GB lưu trữ, 10 GB/tháng tải xuống và 100 kết nối đồng thời; Vercel Function ≤ 3.000 lượt/ngày; gói tĩnh ≤ 80 MB.
- `npm run check` gồm test ngân sách này; vượt ngân sách là đỏ, không được nới ngưỡng để làm xanh. Mỗi lát có ghi dữ liệu ghi ước tính đọc/ghi trong `tasks/<ID>/BRIEF.md`.

## INTEG-01 Khe cắm và cổng cho Nhóm B

- **Mô hình nhận diện** (`models/<tên>/`): `model.onnx` cùng `manifest.json` gồm lớp, kích thước đầu vào, tiền xử lý, SHA-256, giấy phép và nguồn train; `npm run model:eval <tên>` chấm trên bộ ground truth độc lập `models/gt/`. Mô hình chỉ được đặt mặc định khi thắng YOLOX-Nano trên bộ này.
- **Dịch vụ ngoài** (`shared/ports/`): bốn cổng `RouteProvider`, `PaymentQR`, `Notifier`, `Assistant`. Mỗi cổng có bản cục bộ mặc định không gọi mạng. Adapter thật đặt ở `integrations/<tên>/`, bật bằng biến môi trường; khoá API chỉ nằm ở Vercel Function. Bản public mặc định tắt mọi adapter ngoài.
- **Tài liệu và cổng:** `docs/INTEGRATION.md` ghi interface, test hợp đồng cho mỗi cổng và cách bật; Nhóm B chỉ cần đọc tệp này cùng [AGENTS.md](../../AGENTS.md). Cổng kiểm chặn adapter ngoài bật trong bản public và chặn thiếu test hợp đồng.

## 6. Điều kiện đóng hạng mục

Mỗi hạng mục có dòng truy vết yêu cầu → test ID → suite chính hoặc chéo → kết quả đỏ có chủ đích → kết quả sạch đúng SHA → bằng chứng và người review. Phần hiện trạng đỏ do thiếu chức năng phải hiện nguyên nhân cụ thể. Lệnh chính là `node scripts/hardtest/run.mjs --profile ci` và `node scripts/hardtest/run.mjs --profile release`. Đọc cách phân tích bằng chứng, thứ tự agent và giới hạn hai lần sửa trong [quy tắc điều phối](RULES.md). Đọc cách chạy như người dùng thật trong [kịch bản nghiệm thu](../qa-public-demo.md). Đây là điều kiện đạt định lượng, không dùng trạng thái “đã triển khai” của subagent làm kết quả cuối.

| Profile | Test ID phải hiện đúng một lần trong báo cáo | Điều kiện |
|---|---|---|
| `ci` | `SIM-REGRESSION`, `WEB-TYPECHECK`, `WEB-TEST`, `WEB-BUILD`, `API-REGRESSION`, `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`, `CATALOG-DRIFT`, `ASSET-BUDGET`, `AGENT-DOCS`, `AGENT-PREFLIGHT`, `GATE-META`, `GATE-CROSS` | Hồi quy hiện hành, kiểm runner và phép kiểm độc lập của kết quả. `API-REGRESSION` giữ tới khi FastAPI vào tag lưu trữ ở `M1-FUNCTIONS`, sau đó thay bằng `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`. |
| `release` | Mọi ID của `ci`, cộng `GATE-RELEASE-INPUTS`, `PUB-01`, `DATA-01`, `SIM-01`, `SIM-A1`, `AI-01`, `CAM-01`, `USER-01`, `PERF-01`, `DOCKER-01`, `SYNC-01`, `CATALOG-01`, `QUOTA-01`, `INTEG-01` | Kiểm hành vi chạy thật theo từng mục ở trên. Thiếu suite hoặc bằng chứng thực thi của đúng commit tương ứng với `BLOCKED`. |

`SIM-A1` tính lại ngưỡng từ từng cặp số đo, kể cả nếu báo cáo nguồn đã có cờ đạt. Profile `release` cần browser flow và hiệu năng có bằng chứng độc lập theo tài liệu QA. Các mẫu fixture trong docs và các test xanh của profile `ci` chứng minh phần hiện trạng tương ứng.

## SIM-REGRESSION Hồi quy Node

Chạy `node --test "outputs/hcmc-poc/test/*.test.mjs"`, có test hash 31A `c05ce91e` (sim 300 bước, không tham số) và thực thi giao thông theo seed. Hash không đổi qua mọi lát.

## WEB-TYPECHECK Kiểu dữ liệu web

Chạy `npm run typecheck` trong `outputs/smart-traffic/web` sau cài dependencies theo lockfile.

## WEB-TEST Hồi quy web

Chạy `npm test` trong `outputs/smart-traffic/web`, ghi số ca thực sự chạy.

## WEB-BUILD Build web

Chạy `npm run build` trong `outputs/smart-traffic/web`, kiểm bốn lối vào `/citizen`, `/officer`, `/admin`, `/3d`.

## API-REGRESSION Hồi quy FastAPI (tạm thời)

Chạy pytest với môi trường Python 3.11 đã cài requirements, lấy DB và media tạm của test. Suite này giữ tới khi FastAPI vào tag lưu trữ ở `M1-FUNCTIONS`, sau đó bỏ khỏi profile `ci` và thay bằng `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`.

## RULES-TEST Luật nghiệp vụ TypeScript

Chạy test cho `shared/rules/`: máy trạng thái vi phạm, tính phạt, điểm GPLX `/12`, sinh biển số và bộ đếm. Có ca chuyển trạng thái sai vai trò, nộp khi chưa `notified`, hoàn điểm khi `cancelled`, điểm không âm; đối chiếu với các ca pytest nghiệp vụ cũ đã chuyển sang TypeScript.

## FIREBASE-RULES Kiểm Security Rules

Chạy test rules trên Firebase Emulator: client không ghi được trường trạng thái, công dân không đọc vi phạm của biển khác, phiên `sessions/{uid}` chỉ chủ phiên đọc/ghi, chỉ người giữ lease ghi được `live/*`, lease hết hạn thì tab khác chiếm được. Seed hai lần cho kết quả giống nhau; đổi catalog version thì seed ghi đè.

## FUNCTIONS-TEST Kiểm Vercel Functions

Chạy test trên Firebase Emulator cho mọi route Function: chuyển trạng thái hợp lệ/không hợp lệ, nộp khi chưa `notified` bị từ chối, thiếu token 401, sai vai trò 403, `seq` tăng liên tục khi ghi đồng thời, lệnh không ack hết hạn sau 10 giây, cron dọn `sessions/*` cũ hơn 24 giờ. `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST` thay `API-REGRESSION` sau `M1-FUNCTIONS`.

## CATALOG-DRIFT Kiểm lệch catalog

Chạy `npm run gen:catalog` rồi so tệp sinh với bản đã commit không diff; kiểm schema, ID không trùng, mọi camera trỏ nút có thật, đủ mã vi phạm kèm mức phạt; grep không còn hằng số dùng chung chép tay ngoài catalog trong 3D và web.

## ASSET-BUDGET Kiểm ngân sách gói tĩnh

Tính tổng byte gói public từ manifest theo danh sách cho phép, chặn khi vượt 80 MB; kiểm có giấy phép và ghi công nguồn, không có runtime DB, thông tin đăng nhập cục bộ, dump, ảnh bằng chứng thật hay thư mục kết quả agent trong gói, không có tài nguyên trỏ ra ngoài origin Vercel và domain Firebase.

## AGENT-DOCS Kiểm tài liệu và chỉ dẫn agent

Chạy `npm run check:docs`: link Markdown tương đối trỏ tới tệp có thật, `CLAUDE.md`/`GEMINI.md` trỏ về `AGENTS.md`, `opencode.json` không tham chiếu tệp không tồn tại; kiểm mọi ID trong bảng profile có heading tương ứng trong đặc tả và không còn nhắc Cloudflare Pages/FastAPI như hạ tầng public v2.

## AGENT-PREFLIGHT Kiểm công cụ nhận việc

Chạy test của `scripts/agent/preflight.mjs`. Kiểm brief đúng và sai, receipt hết hiệu lực khi tài liệu thay đổi, chế độ chỉ đọc, phạm vi diff, kết quả cần đúng HEAD và trường hợp thiếu xác nhận `READY`.

## GATE-META Kiểm chính runner

Agent độc lập kiểm exit code, báo cáo, tiêu chí đủ ID, từ chối thiếu log hoặc kết quả sai SHA. Ca lỗi có chủ đích phải làm runner fail và ghi nguyên nhân đúng. Test script và runner cần được kiểm trên cùng commit.

## GATE-CROSS Kiểm chéo

Agent độc lập viết bộ kiểm gần tương đương từ đặc tả, dùng dữ liệu và cách tính độc lập. Đối chiếu kết quả giữa hai bộ trên ứng viên sạch và ca đỏ có chủ đích. Với yêu cầu critical, ghi ca tối thiểu có khả năng bắt lỗi của từng bộ.

## GATE-RELEASE-INPUTS Đầu vào phát hành

Cổng xác minh `HARDTEST_RELEASE_MANIFEST` và `HARDTEST_RELEASE_EVIDENCE` cùng SHA và hash hợp đồng trước khi chạy profile `release`. Bằng chứng ghi thêm `releaseManifestDigest` của chính manifest ứng viên. Từng tệp bằng chứng phải tồn tại, có nội dung và đúng SHA-256. [Cách chuẩn bị tệp](../deploy-public.md#chạy-cổng-kiểm-phát-hành)
