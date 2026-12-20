# Runbook phát hành Vercel + Firebase (Spark)

Runbook này là các bước **chủ repo tự chạy** khi phát hành bản public lên Vercel Hobby (build từ GitHub) và Firebase gói Spark theo [PLAN-2026-12](agent/PLAN-2026-12.md) và [đặc tả v2](agent/PUBLIC-DEMO-SPEC.md). Lát `M5-DEPLOY` chỉ chuẩn bị cấu hình, script và tài liệu; không tự tạo project, không đăng nhập, không deploy.

## 0. Chuẩn bị trên máy

- Node 22.12+ (hoặc 24), npm, Git; cài Firebase CLI: `npm install -g firebase-tools`.
- Repo đã đẩy lên GitHub; tài khoản Vercel Hobby và Firebase Console của chủ repo.
- Không commit khoá: `.env`, `.firebaserc`, tệp service account JSON để ngoài repo.
- Cài dependency và kiểm cục bộ trước khi phát hành:

```sh
npm ci
node scripts/release/build-public.mjs
node scripts/release/preflight.mjs
```

`build-public.mjs` build SPA, lấy đúng tệp trong allowlist `public-manifest.json` (≤ 80 MB) và ghi `work/smtf-agent/release/release-manifest.json` (ngoài thư mục gói phục vụ, không theo dõi Git). `preflight.mjs` kiểm `vercel.json`, `.env.example`, ngân sách gói, khoá bí mật, domain ngoài allowlist, test Security Rules trên Firebase Emulator với cổng riêng và `npm run check` (dùng `--skip-check` khi muốn bỏ qua `npm run check`).

> **Lưu ý trước khi phát hành:** `server/lib/firebase.ts` hiện khởi tạo Admin SDK bằng application default và **chưa đọc** biến `FIREBASE_SERVICE_ACCOUNT_JSON`. Biến này đã có trong `.env.example`; cần một lát nhỏ bổ sung `credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))` cho Function trước khi bản public ghi được Firestore/Auth/RTDB thật (ghi chú trong [tasks/M5-DEPLOY/STATUS.md](../tasks/M5-DEPLOY/STATUS.md)).

## 1. Tạo project Firebase (gói Spark)

1. Vào Firebase Console → **Add project**. Tắt Google Analytics để giữ gói Spark. Project ID không bắt đầu bằng `demo-` (tiền tố đó dành cho emulator).
2. **Build → Authentication → Get started:**
   - bật **Anonymous** (khách public xem và dùng phiên ẩn danh);
   - bật **Email/Password** (công dân, cán bộ, admin).
3. **Build → Firestore Database → Create database:** chọn chế độ production và region (ví dụ `asia-southeast1`). Chưa cần thêm dữ liệu bằng tay.
4. **Build → Realtime Database → Create database:** chọn region và ghi lại URL, dạng `https://<project>-default-rtdb.firebaseio.com` hoặc `https://<project>-default-rtdb.asia-southeast1.firebasedatabase.app`.
5. **Project settings → General → Your apps → Web app:** tạo app web, sao chép `apiKey`, `authDomain`, `projectId`, `databaseURL`, `appId`.

Tuỳ chọn: chép `.firebaserc.example` thành `.firebaserc` rồi điền `production`, nhưng **không commit**; các lệnh dưới đây luôn truyền `--project <project-id>` nên không bắt buộc.

## 2. Deploy Security Rules, index; nạp catalog và tạo admin đầu tiên

```sh
firebase login
firebase deploy --config firebase/deploy.json --project <project-id> \
  --only firestore:rules,firestore:indexes,database
```

`firebase/deploy.json` chỉ phát Rules Firestore, index và Rules Realtime Database (đường dẫn tính theo thư mục `firebase/`); không đụng Hosting, Functions hay emulator. Kiểm lại trong Console: tab **Rules** của Firestore và Realtime Database đã hiện nội dung mới.

Tạo service account để nạp catalog và tạo admin:

1. Firebase Console → **Project settings → Service accounts → Generate new private key**. Lưu tệp JSON ngoài repo.
2. Nạp toàn bộ JSON vào **một biến môi trường** (một dòng, không tạo tệp khoá trong repo):

```powershell
# PowerShell
$env:FIREBASE_SERVICE_ACCOUNT_JSON = (Get-Content -Raw C:\keys\<project>.json).Trim()
```

```sh
# Git Bash
export FIREBASE_SERVICE_ACCOUNT_JSON="$(tr -d '\r\n' < /path/to/<project>.json)"
```

3. Chạy thử không ghi gì, rồi chạy thật:

```sh
node scripts/release/bootstrap-firebase.mjs --project <project-id> \
  --admin-email <email-quản-trị> --admin-password '<mật-khẩu≥12-ký-tự>' \
  --admin-name 'Quản trị viên' --dry-run

node scripts/release/bootstrap-firebase.mjs --project <project-id> \
  --admin-email <email-quản-trị> --admin-password '<mật-khẩu≥12-ký-tự>' \
  --admin-name 'Quản trị viên'
```

- Script ghi đè 3 collection tham chiếu từ `shared/catalog`: `junctions`, `cameras`, `meta`; tạo/đặt lại tài khoản admin với custom claim `role: admin` và hồ sơ `officers/{uid}` đã duyệt. Script không xoá tài liệu thừa.
- Thêm `--with-demo-data` nếu bản public cần dữ liệu mẫu (vi phạm, biên lai, khiếu nại, hồ sơ, tài khoản mẫu với mật khẩu `SaiGon@2026`). Dữ liệu mẫu này công khai; cân nhắc đổi/khóa tài khoản mẫu nếu không muốn ai đăng nhập bằng chúng.
- Script từ chối project `demo-*` và mọi biến emulator; seed emulator vẫn dùng `firebase/seed.mjs`.

## 3. Nối Vercel với GitHub và đặt biến môi trường

1. Vercel → **Add New Project** → import repo GitHub. Giữ **Framework Preset: Other** (không cần build mặc định): `vercel.json` đã khai báo `installCommand`, `buildCommand` (`node scripts/release/build-public.mjs`), `outputDirectory` (`dist/public-demo`), rewrite SPA và `/api/(.*)` → `/api`, header cache asset có hash và CSP.
2. Chọn **Node.js Version 22.x** (hoặc 24.x) trong Project Settings.
3. **Project Settings → Environment Variables** — thêm cho Production và Preview theo [`.env.example`](../.env.example):

| Biến | Giá trị |
|---|---|
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_DATABASE_URL`, `VITE_FIREBASE_APP_ID` | Cấu hình web app ở bước 1 |
| `VITE_USE_FIREBASE_EMULATOR` | `false` |
| `VITE_API_BASE` | `/api/v1` (cùng origin Vercel) |
| `VITE_3D_BASE_URL` | `/hcmc-poc/webgpu-materials-24.html` |
| `FIREBASE_PROJECT_ID` | `<project-id>` |
| `FIREBASE_DATABASE_URL` | URL Realtime Database ở bước 1 |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Toàn bộ service account JSON trên một dòng (bí mật, chỉ ở server) |
| `SMTF_ALLOWED_ORIGINS` | `https://<domain>.vercel.app` (thêm domain preview nếu cần, phân tách bằng dấu phẩy) |
| `SMTF_CRON_SECRET` và `CRON_SECRET` | Cùng một chuỗi ngẫu nhiên ≥ 32 ký tự; Vercel Cron gửi `CRON_SECRET` |
| `SMTF_RUNTIME` | `public` |
| `SMTF_ENABLE_EXTERNAL_ADAPTERS` | `false` (bản public tắt adapter Nhóm B) |
| `SMTF_PORT_ROUTE`, `SMTF_PORT_PAYMENT_QR`, `SMTF_PORT_NOTIFIER`, `SMTF_PORT_ASSISTANT` | `local` |

4. Không đặt biến bí mật với tiền tố `VITE_`: mọi biến `VITE_*` bị nhúng vào bundle tải về trình duyệt.
5. **Bản build từ GitHub:** bản preview theo pull request, bản production theo nhánh phát hành đã chốt. Không tải thủ công gói từ máy lên. `vercel.json` đã khai báo cron `/api/cron/cleanup` lúc `0 3 * * *` (giờ UTC).
6. **Git LFS:** gói public không chứa tệp LFS (chỉ `Proj_SmartTraffic/**` nằm ngoài allowlist). `build-public.mjs` và preflight từ chối tệp còn là con trỏ LFS, nên không cần bước kéo LFS riêng; nếu sau này thêm tệp LFS vào allowlist thì phải thêm bước `git lfs pull` vào build.

## 4. Kiểm sau deploy

- Mở `https://<domain>.vercel.app/`, `/citizen`, `/officer`, `/admin`, `/3d` và `/hcmc-poc/webgpu-materials-24.html`: tải được, không lỗi console. Kiểm `https://<domain>/api/health` trả `{"ok":true,"service":"smtf-functions"}`.
- Đăng nhập admin đầu tiên; thử một luồng chuyển trạng thái vi phạm và xác nhận phía công dân đổi trong ít giây.
- **Network (tab DevTools, hồ sơ trình duyệt sạch):** chỉ có origin Vercel của bản đang chạy và các domain Firebase cần cho phiên (`*.firebaseapp.com`, `*.firebaseio.com`, `*.firebasedatabase.app`, `firestore.googleapis.com`, `identitytoolkit.googleapis.com`, `securetoken.googleapis.com`, `firebaseinstallations.googleapis.com`, `firebaseremoteconfig.googleapis.com`). Không có domain lạ; ảnh/tài nguyên 3D đều cùng origin.
- **Header:** `curl -sI https://<domain>.vercel.app/` có `Content-Security-Policy` chỉ origin mình + Firebase; tài sản `/assets/*` có `Cache-Control: public, max-age=31536000, immutable`.
- **Cron:** xem log deployment của `/api/cron/cleanup` hoặc gọi `curl -H "Authorization: Bearer $SMTF_CRON_SECRET" https://<domain>/api/cron/cleanup`.
- **Rules:** test rules đã chạy trong preflight; trên Console xác nhận Rules Firestore/RTDB đúng bản đã deploy.
- Chạy cổng phát hành trên đúng commit theo [deploy-public.md](deploy-public.md) khi cần manifest và bằng chứng QA (`M5-GATE`, `M5-QA`).

## 5. Quay lui

- **Vercel:** vào **Deployments**, chọn bản phát hành trước rồi **Promote to Production** (hoặc `vercel rollback <url>` nếu đã đăng nhập CLI). Giữ nguyên dữ liệu Firebase tương thích; nếu schema đổi, hiện thông báo tạo lại dữ liệu mẫu.
- **Security Rules:** lấy commit cũ, chạy lại `firebase deploy --config firebase/deploy.json --project <project-id> --only firestore:rules,firestore:indexes,database`.
- **Adapter Nhóm B:** đặt `SMTF_ENABLE_EXTERNAL_ADAPTERS=false`, `SMTF_RUNTIME=public` và biến `SMTF_PORT_*` về `local`, rồi redeploy.
- Không xoá project Firebase hay Database để quay lui; dữ liệu mẫu nằm cùng project.

## 6. Chẩn đoán nhanh

| Hiện tượng | Kiểm gì |
|---|---|
| Preflight đỏ ở `BUNDLE-DOMAINS` | Có `fetch`/`WebSocket`/`src` tới domain ngoài allowlist trong gói; sửa mã hoặc loại tệp khỏi allowlist |
| Preflight đỏ ở `BUNDLE-SECRETS` | Có khoá/private key/con trỏ LFS trong gói; gỡ khỏi allowlist hoặc kéo nội dung LFS |
| Preflight đỏ ở `RULES-TEST` | Firebase CLI chưa cài (`npm i -g firebase-tools`) hoặc Rules/test hỏng; chạy tay `firebase emulators:exec --project demo-smtf "node --test firebase/test/rules.test.mjs"` |
| Trang trắng hoặc 404 asset | So log build Vercel với `work/smtf-agent/release/release-manifest.json`; kiểm rewrite SPA và `/api/(.*)`; kiểm biến `VITE_*` có giá trị |
| Console báo CSP chặn | Chỉ mở thêm domain Firebase cần thiết trong CSP của `vercel.json` và danh sách allowlist của preflight, rồi deploy lại |
| Function trả 500 khi đọc/ghi Firebase | Kiểm `FIREBASE_SERVICE_ACCOUNT_JSON` (một dòng JSON, đúng project) và ghi chú ở mục 0 về `server/lib/firebase.ts` |
| `SMTF_ALLOWED_ORIGINS` chặn gọi Function | Thêm đúng origin HTTPS của Vercel (không có dấu `/` cuối) |

Liên quan: [AGENTS.md](../AGENTS.md) · [RUNBOOK triển khai chi tiết](deploy-public.md) · [QA public](qa-public-demo.md) · [PLAN-2026-12](agent/PLAN-2026-12.md)
