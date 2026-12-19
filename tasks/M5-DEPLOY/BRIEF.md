# M5-DEPLOY — Chuẩn bị phát hành Vercel + Firebase

Kế hoạch: [PLAN-2026-12 §2, §3, §9 M5](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Người làm: DeepSeek (cấu hình), Sonnet (review). Vòng sửa: 0/2.

## Ràng buộc

Lát này **chỉ chuẩn bị**. Không `vercel deploy`, không `firebase deploy`, không `firebase login`, không tạo project thật. Chủ repo tự chạy runbook khi sẵn sàng.

## Phạm vi ghi

- `vercel.json`, `.env.example`, `.firebaserc.example`.
- `firebase/` (chỉ thêm cấu hình deploy).
- `docs/RUNBOOK-DEPLOY.md` (mới).
- `scripts/release/` (mới).
- `README.md`.
- `tasks/M5-DEPLOY/`.

## Việc

1. **`vercel.json`:**
   - build SPA web (`outputs/smart-traffic/web`), xuất ra thư mục output;
   - phát `outputs/hcmc-poc` tĩnh dưới `/hcmc-poc/`, chỉ các tệp có trong `public-manifest.json`;
   - rewrite SPA (mọi route web → `index.html`) và `/api/(.*)` → `/api`;
   - header cache cho tài sản có hash, CSP chỉ cho origin của mình cùng Firebase.
2. **`.env.example`:** đủ biến cho
   - web (`VITE_FIREBASE_*`);
   - Function (service account dạng JSON trong một biến, không có tệp khoá);
   - cờ bật adapter Nhóm B (mặc định tắt).
3. **`scripts/release/preflight.mjs`:** kiểm trước khi deploy:
   - tổng public ≤ 80 MB (dùng lại `scripts/perf/asset-budget.mjs`);
   - không có khoá bí mật trong bundle;
   - không gọi domain ngoài danh sách cho phép;
   - rules Firebase đã qua test;
   - `npm run check` xanh.
4. **`docs/RUNBOOK-DEPLOY.md`:** các bước chủ repo tự làm.
   - Tạo project Firebase (gói Spark), bật Auth ẩn danh và email.
   - Deploy rules và index; tạo admin đầu tiên.
   - Nối Vercel với GitHub; đặt biến môi trường.
   - Kiểm sau deploy; quay lui.
5. **`README.md`:** viết lại cho kiến trúc mới. Bỏ Cloudflare và FastAPI; giữ ngắn; trỏ về `AGENTS.md` và runbook.
6. **Kiểm cục bộ:** `vercel build` nếu chạy được không cần đăng nhập; nếu không thì `npm run build` cộng preflight.

## Nghiệm thu

- `node scripts/release/preflight.mjs` xanh trên máy.
- Commit cục bộ: `Chuẩn bị phát hành Vercel + Firebase, runbook (M5-DEPLOY)`.
