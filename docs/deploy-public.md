# Runbook triển khai Vercel và Firebase Spark

Runbook này là hướng dẫn bàn giao để triển khai **plan-2026-12 (v2)** theo [đặc tả](agent/PUBLIC-DEMO-SPEC.md) và [hợp đồng](agent/CONTRACT-PUBLIC-DEMO.md). Chạy local theo [runbook cục bộ](runbook.md) và môi trường dùng Firebase Emulator.

> **Trạng thái đợt này:** **chưa triển khai.** Đợt 12/2026 chỉ chốt đặc tả, hợp đồng và kế hoạch; không lát nào ghi vào project Firebase thật hay đẩy bản public lên Vercel. Việc tạo project, nhập biến môi trường và phát hành thuộc lát `M5-DEPLOY`; mọi lát trước đó chỉ dùng Firebase Emulator (`demo-smtf`).

## Kiến trúc triển khai

| Nơi phục vụ | Nội dung | Địa chỉ |
|---|---|---|
| Vercel Hobby (build từ GitHub) | Một SPA tĩnh tại `/citizen`, `/officer`, `/admin`, `/3d`; landing, JS/CSS, worker ONNX, ảnh mẫu, model trong `models/`, giấy phép. | `https://<project>.vercel.app` |
| Vercel Functions | Một function `fetch` trong `api/`, rewrite `/api/(.*)`; xác thực ID token Firebase; chuyển trạng thái vi phạm, ghi `payments`, giải quyết khiếu nại, duyệt cán bộ và đặt claim, tạo `commands/{id}`, cron dọn `sessions/{uid}`. | Cùng origin Vercel |
| Firebase gói Spark | Firestore (`violations`, `payments`, `complaints`, `profiles`, `officers`, `events`, `sessions/{uid}`), Realtime Database (`live/*`, `commands/*`, `station/lease`), Firebase Auth (custom claim `role`). | Domain Firebase của project |
| Trình duyệt khách | Mô phỏng cục bộ khu Bắc, ONNX inference trong worker, phiên ẩn danh ghi `sessions/{uid}` có giới hạn lượt. | Tất cả cùng origin Vercel |

Không còn Cloudflare Pages, không còn FastAPI/SQLite và không dùng Cloud Functions. Toàn bộ tài nguyên cảnh, ảnh mẫu và model nằm trong gói tĩnh do Vercel phục vụ, tổng ≤ 80 MB. Mọi hồ sơ, ảnh, đội ngũ và tài khoản là mẫu.

## Chuẩn bị trước khi triển khai (việc của `M5-DEPLOY`)

1. **Project Firebase thật trên gói Spark**, tách khỏi project emulator `demo-smtf`. Deploy Security Rules Firestore/RTDB, index và seed từ `shared/catalog` đúng phiên bản catalog; chỉ Function đặt custom claim `role`.
2. **Biến môi trường Firebase trên Vercel** (đặt trong phần Environment Variables của project Vercel, không commit vào repo):
   - Phía client (tiền tố `VITE_`): API key, auth domain, project ID, database URL RTDB, app ID của Firebase web. Các giá trị này không phải bí mật nhưng vẫn đặt theo môi trường.
   - Phía Vercel Function: thông tin xác thực Admin SDK (service account đọc từ biến môi trường, không lưu tệp JSON trong repo). Khoá API của adapter ngoài (nếu Nhóm B bật) chỉ nằm ở Vercel Function, không bao giờ lộ ra bản build client.
   - Bản public mặc định tắt mọi adapter ngoài (`INTEG-01`).
3. **Nối repo GitHub với project Vercel Hobby:** bản preview theo pull request, bản production theo nhánh phát hành đã chốt. Vercel build từ GitHub đúng commit; không upload thủ công từ máy. Kiểm lại cấu hình output tĩnh và rewrite `/api/(.*)` → `/api` ở `vercel.json` khi lát `M1-FUNCTIONS` chốt.
4. **Tệp lớn và Git LFS (nếu dùng):** model ONNX, texture hoặc gói dữ liệu nhị phân nên đưa vào Git LFS để repo gọn. Phải kiểm ở `M5-DEPLOY` rằng Vercel lấy được nội dung LFS khi build (nếu môi trường build không tự kéo LFS thì thêm bước build thích hợp hoặc chuyển về tệp thường trong hạn mức). Giữ tổng gói public ≤ 80 MB bất kể cách lưu.
5. **Không đưa lên bản public:** runtime DB, tệp cấu hình cục bộ, dump, ảnh bằng chứng thật, thư mục `work/`, `var/`, kết quả agent, khoá riêng. Bundler dùng danh sách cho phép và `ASSET-BUDGET` chặn gói vượt 80 MB.

## Quy trình preview và phát hành (khi tới `M5-DEPLOY`)

Các lệnh đóng gói hiện có (`scripts/package-public-demo.mjs`, manifest hai gói Pages/Vercel) thuộc hợp đồng v1; `M5-GATE` và `M5-DEPLOY` thay bằng quy trình một gói Vercel theo đặc tả v2. Khi đó:

1. Chạy `npm run check` trên checkout sạch của SHA cần phát hành; mọi ID profile `ci` phải `PASS` đúng SHA đó, gồm `CATALOG-DRIFT`, `ASSET-BUDGET`, `AGENT-DOCS`, `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST` và test ngân sách `QUOTA-01`.
2. Build gói public một lần từ commit (Vercel build từ GitHub); sinh manifest ghi commit, `contractDigest` là SHA-256 của `docs/agent/CONTRACT-PUBLIC-DEMO.md`, `specDigest` của `docs/agent/PUBLIC-DEMO-SPEC.md`, danh sách tệp `{path, bytes, sha256}` và tổng byte ≤ 80 MB.
3. Tạo preview Vercel từ đúng commit, rồi agent `browser-qa` thao tác luồng thật trên preview sạch: ghi SHA/URL, trace, ảnh, kích cỡ tải, nguồn network. Network từ browser sạch chỉ tới origin Vercel của bản đang chạy và các domain Firebase Auth/Firestore/RTDB cần cho phiên; không gọi Cloudflare Pages, FastAPI hay dịch vụ ngoài. [Kịch bản QA](qa-public-demo.md)
4. Chạy cổng `release` trên đúng commit với manifest và evidence thực thi; sau đó mới promote preview thành production. Ghi SHA, URL Vercel, hash manifest và hash evidence vào bàn giao.
5. Khi rollback, quay lại deployment Vercel trước (Vercel giữ lịch sử deployment) và giữ nguyên dữ liệu Firebase tương thích; xác nhận dữ liệu mẫu còn dùng được hoặc hiện thông báo tạo lại khi schema không tương thích.

## Chạy cổng kiểm phát hành

`HARDTEST_RELEASE_MANIFEST` trỏ tới manifest JSON của bản build v2 (commit, `contractDigest`, `specDigest`, `artifacts.vercel` gồm `totalBytes` và `files: [{path, bytes, sha256}, ...]`). `HARDTEST_RELEASE_EVIDENCE` trỏ tới hồ sơ QA kèm artifact thật. Cổng kiểm ghi hash của cả hai tệp trong `report.json`; profile `release` chỉ chạy khi checkout sạch đúng commit.

```powershell
$env:HARDTEST_RELEASE_MANIFEST = (Resolve-Path 'dist/public-demo/release-manifest.json').Path
$env:HARDTEST_RELEASE_EVIDENCE = (Resolve-Path 'work/smtf-agent/release/evidence.json').Path
node scripts/hardtest/run.mjs --profile release
```

Sinh evidence từ cùng ứng viên và đặt `releaseManifestDigest` đúng SHA-256 của manifest. Danh sách ID `CAM-01`, `USER-01`, `PERF-01` (và các ID v2 do `M5-GATE` viết suite) có mỗi ID đúng một lần. Mỗi mục `artifacts` có ít nhất một `{path, sha256}`, đường dẫn tương đối bên dưới thư mục evidence và tệp thật có nội dung. Kiểm bằng `Get-FileHash -Algorithm SHA256` hoặc `sha256sum`, ghi hash chữ thường. [Nội dung evidence và kiểm thử](qa-public-demo.md)

## Cổng tải gói lên nền tảng

Agent triển khai xây builder và lệnh phát hành theo v2. Trước khi đưa lên production, kiểm lại commit, hash hợp đồng, hash manifest, hash bằng chứng, danh sách check và byte từng artifact khớp đúng gói đã nghiệm thu. Chỉ deploy qua Vercel kết nối GitHub trên đúng commit; không tải thủ công một gói khác.

## Chẩn đoán

- **Trang trắng, 404 asset hoặc `.wasm` lỗi:** so SHA gói với manifest Vercel, kiểm rewrite `/api/(.*)` và đường dẫn worker; kiểm biến môi trường Firebase client rỗng đúng cách. `GATE-RELEASE-INPUTS` bị chặn khi manifest hoặc evidence thiếu/sai SHA.
- **Có web, không có camera:** kiểm tab 3D đang giữ `station/lease`, lease còn hiệu lực (`expires_at`), `captured_at`, camera đang chọn và trạng thái ảnh (`missing`/`stale`). Tài khoản mẫu vẫn dùng được hồ sơ khi không có render 3D.
- **Đèn không đổi sau khi bấm:** đọc trạng thái `commands/{command_id}` và `command.updated`. Nếu `expired`, kiểm heartbeat và lease của tab trạm, rồi gửi lệnh mới khi lease hợp lệ.
- **Lỗi `LEASE_REQUIRED`/`LEASE_CONFLICT` khi đổi pha:** chỉ một tab giữ lease; tab khác phải bấm **"Nhận quyền trạm"** sau khi lease cũ hết hạn (15 giây không gia hạn).
- **Lỗi `QUOTA_EXCEEDED` hoặc người dùng đột ngột bị giới hạn:** kiểm `sessions/{uid}` và ngân sách ở `DATA-01`; chạy lại `QUOTA-01` trên emulator, không nới ngưỡng.
- **Người dùng mở bản cũ:** kiểm `build_id`, deployment Vercel và yêu cầu tải lại để dùng bundle mới. Rollback cần đúng SHA và giữ dữ liệu Firebase tương thích.
