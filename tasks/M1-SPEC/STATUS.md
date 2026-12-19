# M1-SPEC — Trạng thái

Nhánh: `plan12/m1-spec`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Tệp đã đổi

- `docs/agent/PUBLIC-DEMO-SPEC.md`: viết lại đặc tả v2 (`plan-2026-12`), bỏ Cloudflare Pages/FastAPI khỏi hạ tầng public; giữ và cập nhật `USER-01`, `CAM-01`, `SIM-01`, `SIM-A1`, `AI-01`, `PERF-01`, `PUB-01`, `DATA-01`, `DOCKER-01`; thêm `SYNC-01`, `CATALOG-01`, `QUOTA-01`, `INTEG-01`; cập nhật bảng profile `ci`/`release` và thêm heading cho `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`, `CATALOG-DRIFT`, `ASSET-BUDGET`, `AGENT-DOCS`.
- `docs/agent/CONTRACT-PUBLIC-DEMO.md`: hợp đồng v2; `TrafficTransport` thêm `snapshot()`, `sinceSeq`, `acquireStation()`/`releaseStation()`; bảng ánh xạ route và quyền sang Vercel Function, Firestore §4.2, RTDB §4.3; thêm lỗi quota/lease và 8 mã `reason_code` mới.
- `docs/agent/RULES.md`: phần nhận việc theo `tasks/<ID>/`, `npm run agent:start <ID>`, `npm run check`, brief `plan-2026-12`; giới hạn song song tối đa 5 worker DeepSeek và 3 worker loại khác, không ghi chung tệp; Sonnet review cuối mỗi phase.
- `docs/deploy-public.md`: viết lại cho Vercel Hobby (build từ GitHub) + Firebase Spark, biến môi trường Firebase, Git LFS nếu cần; ghi rõ **chưa triển khai ở đợt này** (thuộc `M5-DEPLOY`); bỏ Cloudflare Pages.
- `docs/architecture.md`: kiến trúc đích 12/2026 (catalog → codegen → web/3D, Firestore, RTDB, Auth, Vercel Functions, Security Rules, đồng bộ `seq`/lease, khe Nhóm B).
- `docs/agent/HANDOFF.md`: thay phần hiện trạng chi tiết bằng trỏ tới `PLAN-2026-12` và `tasks/<ID>/`.
- `tasks/M1-SPEC/brief.json`: tạo từ `tasks/_template/brief.json` (`role: docs`, `baseSha: 3f7583637b545496a599c902daab980536dfccc9`, `round: 0`, `writablePaths` theo phạm vi ghi của brief).
- `tasks/M1-SPEC/STATUS.md`: tệp này.

Không sửa `scripts/hardtest/`, mã nguồn hay `docs/agent/PLAN-2026-12.md`.

## Kiểm giới hạn gói Spark (đã tra ngày 20/12/2026)

Nguồn: trang chính thức [https://firebase.google.com/pricing](https://firebase.google.com/pricing) và [Realtime Database limits](https://firebase.google.com/docs/database/usage/limits) (tra bằng WebFetch).

| Tài nguyên | Giới hạn Spark đã kiểm | Ghi chú |
|---|---|---|
| Realtime Database — lưu trữ | 1 GB | Quota tính theo project |
| Realtime Database — tải xuống | 10 GB/tháng | Khớp dự kiến trong PLAN §3 |
| Realtime Database — kết nối đồng thời | 100 | Trang limits xác nhận cùng số |
| Cloud Storage | "Not applicable" trên Spark cho cả bucket `*.appspot.com` cũ và `*.firebasestorage.app`/bucket thêm | Không có hạn mức miễn phí dùng được; kế hoạch không dựa vào |

**Bảng PLAN §3 đề nghị điều phối viên sửa (không sửa PLAN trong lát này):**

| Tài nguyên | Giới hạn miễn phí (đề nghị) | Ngân sách đợt này |
|---|---|---|
| RTDB | 1 GB lưu trữ, 10 GB/tháng tải xuống, 100 kết nối đồng thời (đã kiểm 20/12/2026, firebase.google.com/pricing) | Mỗi client một kết nối; KPI ghi ≤ 1 lần/2 giây |
| Cloud Storage | Không có hạn mức dùng được trên gói Spark ("Not applicable", đã kiểm 20/12/2026, firebase.google.com/pricing) | Không dựa vào. Ảnh bằng chứng là ảnh mẫu tĩnh trong bản build |

Các số Firestore và Vercel trong PLAN §3 giữ nguyên, không thuộc yêu cầu kiểm lại của lát này.

## Quyết định

- Nhãn phiên bản: đặc tả/hợp đồng v2 dùng `specVersion: "plan-2026-12"`; fixture giữ `public-demo-v1` để không đổi tệp fixtures ngoài phạm vi.
- Mọi ID trong bảng profile `ci`/`release` đều có heading `## <ID> <tên>` trong `PUBLIC-DEMO-SPEC.md` (đã đối chiếu bằng script, không thiếu/không trùng).
- `API-REGRESSION` còn trong profile `ci` kèm ghi chú tạm thời tới khi `M1-FUNCTIONS` đưa FastAPI vào tag `archive/fastapi-2026-12`, sau đó thay bằng `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`.
- `reason_code` giữ nguyên 6 nhóm cũ, thêm 5 mã: `QUOTA_SESSION_LIMIT`, `QUOTA_BUDGET_EXCEEDED`, `LEASE_REQUIRED`, `LEASE_EXPIRED`, `LEASE_LOST`. Mã lỗi HTTP v2 thêm `QUOTA_EXCEEDED` (429), `LEASE_REQUIRED` (409), `LEASE_CONFLICT` (409).
- Không dùng Cloud Storage: ảnh mẫu/bằng chứng là tệp tĩnh trong bản build; ảnh camera sống chỉ đi qua transport của phiên.

## Kết quả lệnh kiểm

- `npm run agent:start M1-SPEC`: in `READY M1-SPEC`, mã biên nhận `0ce73d9d16af1c0df81df73cc3bdc48ce01bb67c2ebf5963011edfc86a66f46e`.
- `npm run check:docs`: `check-docs: 50 tệp .md, 115 link tương đối, 0 lỗi.`
- `node --test scripts/agent/preflight.test.mjs`: `tests 7, pass 7, fail 0, cancelled 0, skipped 0`.
- `node --test scripts/hardtest/*.test.mjs`: `tests 22, pass 22, fail 0, cancelled 0, skipped 0`.
- Đối chiếu ID profile với heading `## <ID>`: 28/28 ID có heading, 0 thiếu, 0 trùng.
- Không chạy lại suite sim nặng `outputs/hcmc-poc/test` trong lát chỉ sửa tài liệu này (tránh tranh máy với agent song song); lát không đụng mã hay hash 31A.

## Trạng thái

`ready` — đã đủ tài liệu v2, chờ chủ repo duyệt và `M5-GATE` viết suite theo bảng profile mới.
