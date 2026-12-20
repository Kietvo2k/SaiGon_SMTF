# M5-DEPLOY — Trạng thái

Nhánh: `plan12/m5-deploy`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Tệp đã đổi

- `tasks/M5-DEPLOY/brief.json`: tạo brief từ mẫu (vai trò `code`, base SHA `ee2b4a2f1a682179172fad197546bef7f9998ed6`, phạm vi ghi đúng brief).
- `vercel.json`: build SPA + gom gói qua `scripts/release/build-public.mjs`, output `dist/public-demo`; rewrite `/api/(.*)` → `/api` và SPA → `/index.html`; header cache `immutable` cho `/assets/(.*)`; CSP chỉ origin mình + Firebase (gồm `wss://*.firebaseio.com`, `*.firebasedatabase.app`); giữ cron `/api/cron/cleanup`.
- `.env.example`: biến web `VITE_FIREBASE_*`, `VITE_API_BASE=/api/v1`, `VITE_3D_BASE_URL`, Function (`FIREBASE_SERVICE_ACCOUNT_JSON` một biến, `SMTF_ALLOWED_ORIGINS`, `SMTF_CRON_SECRET`/`CRON_SECRET`), cờ adapter Nhóm B mặc định tắt (`SMTF_ENABLE_EXTERNAL_ADAPTERS=false`, `SMTF_RUNTIME=public`).
- `.firebaserc.example`: thêm alias `production` dạng chỗ trống, giữ `default: demo-smtf`.
- `firebase/deploy.json`: cấu hình chỉ deploy Firestore rules/index và RTDB rules (đường dẫn tính theo thư mục `firebase/`).
- `scripts/release/build-public.mjs`: build web bằng Vite, lấy đúng allowlist `public-manifest.json` qua `scripts/perf/asset-budget.mjs`, chép web dist ra gốc gói, `outputs/hcmc-poc/*` → `/hcmc-poc/*`, `shared/*` giữ đường dẫn; từ chối con trỏ Git LFS; ghi `work/smtf-agent/release/release-manifest.json` (bị gitignore, ngoài thư mục phục vụ).
- `scripts/release/preflight.mjs`: kiểm `vercel.json`, `.env.example`, ngân sách ≤ 80 MB (gồm đối chiếu gói `dist/public-demo`), khoá bí mật + con trỏ LFS, network tới domain ngoài allowlist, test Security Rules trên emulator với cổng riêng 8850–8899, và `npm run check` (bỏ qua bằng `--skip-check`).
- `scripts/release/preflight.test.mjs`: test các hàm kiểm khoá bí mật, allowlist domain và network trong HTML/CSS/JS.
- `scripts/release/bootstrap-firebase.mjs`: nạp catalog tham chiếu (`junctions`, `cameras`, `meta`), tuỳ chọn `--with-demo-data`, tạo admin đầu tiên (custom claim `role: admin` + `officers/{uid}` đã duyệt) cho project thật; từ chối project `demo-*` và biến emulator; có `--dry-run`.
- `docs/RUNBOOK-DEPLOY.md`: các bước chủ repo tự làm (tạo project Spark, bật Auth ẩn danh + email, deploy rules/index, nạp catalog/tạo admin, nối Vercel + biến môi trường, kiểm sau deploy, quay lui, chẩn đoán).
- `README.md`: viết lại cho kiến trúc Vercel + Firebase, bỏ phần cũ; trỏ về `AGENTS.md`, runbook và `.env.example`.

## Quyết định

- Gói public chỉ chứa tệp trong allowlist `public-manifest.json`; manifest phát hành (`work/smtf-agent/release/release-manifest.json`) để **ngoài** `dist/public-demo` và ngoài `outputs/smart-traffic/web/dist` (thư mục bị asset-budget tính trọn) để gói phục vụ tĩnh không có tệp thừa và không tạo tệp untracked ngoài phạm vi brief.
- CSP dùng danh sách domain Firebase cụ thể (không wildcard `*`); preflight dùng cùng allowlist để chặn domain lạ.
- Test Rules trong preflight dựng Firebase config tạm với cổng ngẫu nhiên trống trong 8850–8899 (hub/logging/ui riêng), project `demo-smtf-rules`, nên không đụng emulator cổng mặc định 9099/8180/9000/4400/4500 của gate khác.
- `vercel build` bị bỏ qua: không có Vercel CLI trên máy và không đăng nhập; dùng `node scripts/release/build-public.mjs` (build Vite thật + gom gói) cộng `preflight --skip-check`. Không chạy `vercel deploy/login`, `firebase deploy/login`, không tạo project thật.
- Không chạy `npm run check` đầy đủ theo chỉ dẫn điều phối viên (gate riêng chạy); preflight nhận `--skip-check` và ghi rõ đã bỏ qua.
- **Cần follow-up ngoài phạm vi ghi:** `server/lib/firebase.ts` khởi tạo Admin SDK bằng application default, chưa đọc `FIREBASE_SERVICE_ACCOUNT_JSON`. `.env.example` và runbook đã đặt tên biến service-account-JSON-một-biến; trước khi Function ghi project thật cần lát nhỏ bổ sung `cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))` (không sửa `server/` trong lát này).

## Kết quả lệnh kiểm

- `npm run agent:start M5-DEPLOY`: đã in `READY M5-DEPLOY` kèm mã yêu cầu, ca biên và lệnh kiểm đầu tiên (`node scripts/release/preflight.mjs --skip-check`).
- `node scripts/release/build-public.mjs`: `BUILD-PUBLIC OK · 197 tệp · 34.67 MB / 80.00 MB · dist/public-demo`.
- `node --test scripts/release/preflight.test.mjs`: `tests 3`, `pass 3`, `fail 0`.
- `node scripts/release/preflight.mjs --skip-check`:
  `[PASS] VERCEL-CONFIG` · `[PASS] ENV-EXAMPLE` · `[PASS] PUBLIC-BUDGET · 197 tệp · 34.67 MB / 80.00 MB · gói dựng 197 tệp 34.67 MB` · `[PASS] BUNDLE-SECRETS · 197 tệp (157 văn bản) từ dist/public-demo · không có khoá bí mật/con trỏ LFS` · `[PASS] BUNDLE-DOMAINS` · `[PASS] RULES-TEST · rules.test.mjs trên emulator (project demo-smtf-rules, cổng riêng auth:8893 firestore:8892 database:8855) · pass 11, fail 0` · `[SKIP] NPM-CHECK · bỏ qua theo --skip-check` · **`PREFLIGHT OK · 6 đạt · 1 bỏ qua`**.
- Ca biên có kiểm soát (chèn thử `-----BEGIN PRIVATE KEY-----` và `fetch("https://evil.example/x")` vào một asset trong `dist/public-demo`, rồi dựng lại): preflight đỏ đúng `[FAIL] BUNDLE-SECRETS` và `[FAIL] BUNDLE-DOMAINS`, `PREFLIGHT FAIL · 4 đạt · 2 lỗi · 1 bỏ qua`; sau đó `build-public.mjs` dựng lại sạch và preflight xanh trở lại.
- `node scripts/release/bootstrap-firebase.mjs ... --dry-run`: JSON `ok:true, dryRun:true, catalogVersion:3, collections:{junctions:6,cameras:10,meta:1}`; từ chối project `demo-*` và từ chối khi có biến emulator (đã thử).
- `node scripts/agent/check-docs.mjs`: 88 tệp .md, 153 link tương đối, 0 lỗi (chạy lại sau khi có STATUS).
- `node scripts/perf/asset-budget.mjs`: `ASSET-BUDGET OK · 281 tệp · 32.57 MB / 80.00 MB` (khi chưa có web dist; khi có dist thì 197 tệp, 34.67 MB trong preflight).
- Không đụng mã 3D/sim nên hash 31A `c05ce91e` giữ nguyên; không commit `work/`, `var/`, `node_modules/`, `dist/`, `.env*`.

## Trạng thái

`ready` (chờ điều phối viên chạy `npm run check` đầy đủ và review; follow-up đọc `FIREBASE_SERVICE_ACCOUNT_JSON` trong `server/lib/firebase.ts` nằm ngoài phạm vi lát).
