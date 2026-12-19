# M1-SPEC — Đặc tả và hợp đồng v2

Kế hoạch: [PLAN-2026-12](../../docs/agent/PLAN-2026-12.md), toàn bộ. Chủ: Nhóm A. Người làm: DeepSeek. Review: Sonnet. Vòng sửa: 0/2.

Đây là mốc chung: mọi lát M1–M5 sau đó dùng `specVersion: "plan-2026-12"`.

## Phạm vi ghi

- `docs/agent/PUBLIC-DEMO-SPEC.md`
- `docs/agent/CONTRACT-PUBLIC-DEMO.md`
- `docs/agent/RULES.md`
- `docs/deploy-public.md`
- `docs/architecture.md`
- `docs/agent/HANDOFF.md`
- `tasks/M1-SPEC/STATUS.md`

Không sửa code, không sửa `scripts/hardtest/` (lát M5-GATE làm). Danh sách ID mới phải khớp để M5-GATE viết test theo.

## Việc

1. **Đặc tả v2** (giữ cấu trúc mỗi mã yêu cầu là một heading `## <ID> <tên>` để preflight đọc được):
   - **Mục 1 Mục tiêu và phạm vi:** Vercel Hobby (build từ GitHub) + Firebase Spark, bỏ Cloudflare Pages và FastAPI.
   - **USER-01:** thêm 4 nhóm tính năng (PLAN §7.2) và vòng đời vi phạm (PLAN §4.1). Nêu rõ các lỗi phải tránh ở cột phải của bảng §7.2.
   - **CAM-01, SIM-01, SIM-A1:** giữ nguyên nội dung, chỉ sửa chỗ nhắc backend cũ.
   - **AI-01:** giữ YOLOX-Nano, thêm khe `models/` + manifest + `model:eval` (PLAN §8).
   - **PERF-01:** thay bằng ngưỡng mới ở PLAN §6.
   - **PUB-01:** chỉ Vercel; ngân sách ≤ 80 MB; bỏ Pages.
   - **DATA-01:** Firestore, RTDB, Auth, Vercel Functions, Security Rules, phiên public `sessions/{uid}`, ngân sách quota (PLAN §3).
   - **DOCKER-01:** đổi thành Firebase Emulator làm môi trường dev/test, Docker là lớp bọc tuỳ chọn.
   - **Thêm mã mới:**
     - `SYNC-01`: snapshot, `seq`, resync, lệnh/ack, khoá trạm (PLAN §5).
     - `CATALOG-01`: một nguồn, codegen, test drift (PLAN §2, §10).
     - `QUOTA-01`: test ngân sách trên emulator.
     - `INTEG-01`: khe cắm và cổng cho Nhóm B (PLAN §8).
   - **Bảng profile `ci` và `release`:** `API-REGRESSION` ghi là "giữ tới khi FastAPI vào tag lưu trữ ở M1-FUNCTIONS, sau đó thay bằng `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`". Thêm `CATALOG-DRIFT`, `ASSET-BUDGET`, `AGENT-DOCS`.
2. **Hợp đồng v2:** `TrafficTransport` giữ `request`, `subscribe`, `readMedia`; thêm `snapshot()`, `sinceSeq`, `acquireStation()`. Ánh xạ route và quyền sang Vercel Function và đường dẫn Firestore/RTDB (bảng PLAN §4.2, §4.3). Bảng `reason_code` giữ nguyên, thêm mã cho lỗi quota và lỗi lease.
3. **Kiểm giới hạn gói Spark** của Realtime Database (lưu trữ, tải xuống/tháng, kết nối đồng thời) và Cloud Storage. Tra bằng Context7 (`/websites/firebase_google`) hoặc trang chính thức `firebase.google.com/pricing`. Ghi số đã kiểm kèm nguồn vào DATA-01, và sửa bảng PLAN §3 trong `STATUS.md` (không sửa PLAN, điều phối viên sửa).
4. **RULES.md:** cập nhật phần nhận việc (brief trong `tasks/<ID>/`, `npm run agent:start`, `npm run check`). Giới hạn song song mới: tối đa 5 worker DeepSeek, 3 worker loại khác, không ghi chung tệp. Sonnet review cuối mỗi phase.
5. **deploy-public.md:** viết lại cho Vercel (build từ GitHub, biến môi trường Firebase, Git LFS nếu cần), ghi rõ "chưa triển khai ở đợt này".
6. **HANDOFF.md:** thay phần hiện trạng bằng trỏ tới PLAN và `tasks/`.

## Nghiệm thu

- `node scripts/agent/preflight.test.mjs` và `node --test scripts/hardtest/*.test.mjs` vẫn xanh.
- `npm run check:docs` xanh.
- Mọi ID trong bảng profile đều có heading tương ứng.
- Commit cục bộ: `Đặc tả và hợp đồng v2 theo kế hoạch 12/2026 (M1-SPEC)`.
