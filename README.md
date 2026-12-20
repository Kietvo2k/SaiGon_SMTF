# SaiGon SMTF · Mô phỏng giao thông khu Bắc TP.HCM

Mô phỏng giao thông khu Bắc: cảnh 3D (`outputs/hcmc-poc`), SPA 2D cho người dân, cán bộ và quản trị (`outputs/smart-traffic/web`), Vercel Function cho thao tác cần quyền (`api/`, `server/`) và dữ liệu Firebase (Firestore, Realtime Database, Auth). Dữ liệu xe, biển số và nhận diện là dữ liệu mô phỏng.

## Kiến trúc

- **Một nguồn dữ liệu chung:** `shared/catalog` chứa nút giao, camera, mã vi phạm, mức phạt, điểm GPLX, vai trò, chuỗi giao diện; codegen sinh TS/JS cho web và 3D.
- **Luật nghiệp vụ một lần:** `shared/rules` (máy trạng thái vi phạm, tính phạt, điểm GPLX, biển số) dùng chung cho Function, web và 3D.
- **Đồng bộ:** `shared/transport` (`TrafficTransport`) có hai adapter: Firebase (mặc định) và bộ nhớ cho test.
- **Dữ liệu:** Firestore lưu hồ sơ có vòng đời (vi phạm, thanh toán, khiếu nại, hồ sơ, cán bộ, sự kiện, phiên public); Realtime Database lưu trạng thái sống (`live/*`, `commands/*`, `station/lease`); Firebase Auth giữ vai trò trong custom claims, chỉ Function được đặt.
- **Vercel Function:** một handler `fetch` ở `api/index.ts` định tuyến `server/`, nhận `/api/(.*)` qua rewrite; Vercel Cron dọn phiên hằng ngày.
- **3D:** three.js r186 WebGPU/WebGL2, preset Lite/High; giữ hash hồi quy 31A `c05ce91e` (sim 300 bước, không tham số).

Chi tiết: [AGENTS.md](AGENTS.md) (quy tắc cho mọi agent), [PLAN-2026-12](docs/agent/PLAN-2026-12.md), [đặc tả](docs/agent/PUBLIC-DEMO-SPEC.md), [kiến trúc](docs/architecture.md), [bàn giao](docs/agent/HANDOFF.md).

## Chạy cục bộ

Cần Node 22.12+ và Firebase CLI (`npm install -g firebase-tools`). Mọi dev và test dùng **Firebase Emulator** với project `demo-smtf`; không ghi vào project Firebase thật.

```sh
npm ci
npm run dev          # emulator + seed + API dev cổng 8900 + web Vite cổng 5173
```

Hoặc chạy từng phần:

| Lệnh | Việc |
|---|---|
| `npm run emu` | Dựng Firebase Emulator (Auth 9099, Firestore 8180, RTDB 9000) |
| `npm run emu:seed` | Nạp catalog và dữ liệu mẫu vào emulator |
| `npm run emu:test` | Test Security Rules và seed trên emulator |
| `npm run test:functions` | Test Vercel Function trên emulator |
| `npm run dev:api` | Chỉ API dev (cổng 8900), dùng cùng handler với `api/` |
| `npm run check` | `check:docs` + `test:shared` + cổng `node scripts/hardtest/run.mjs --profile ci` |

Biến môi trường mẫu: [`.env.example`](.env.example). Web đọc `VITE_*`; Function đọc biến server (service account JSON trong một biến, không có tệp khoá). Bản public mặc định tắt adapter Nhóm B; xem [docs/INTEGRATION.md](docs/INTEGRATION.md) để nối adapter.

## Phát hành (Vercel Hobby + Firebase Spark)

Bản public là một gói tĩnh ≤ 80 MB trên Vercel (build từ GitHub), một Function `api/` cùng origin, và Firebase gói Spark. Chủ repo tự chạy theo [RUNBOOK-DEPLOY](docs/RUNBOOK-DEPLOY.md).

- `node scripts/release/build-public.mjs`: build web, gom đúng tệp trong allowlist `public-manifest.json` ra `dist/public-demo`, ghi `work/smtf-agent/release/release-manifest.json`.
- `node scripts/release/preflight.mjs`: kiểm `vercel.json`, `.env.example`, ngân sách 80 MB (qua `scripts/perf/asset-budget.mjs`), khoá bí mật trong bundle, domain ngoài allowlist (chỉ origin mình + Firebase), test Rules trên emulator và `npm run check` (`--skip-check` để bỏ qua bước cuối).
- `node scripts/release/bootstrap-firebase.mjs`: nạp catalog và tạo admin đầu tiên cho project thật (có `--dry-run`).

## Thư mục

| Đường dẫn | Nội dung |
|---|---|
| `outputs/hcmc-poc/` | Cảnh 3D khu Bắc, dữ liệu khu Bắc, test sim |
| `outputs/smart-traffic/web/` | SPA React + Vite + TypeScript |
| `api/`, `server/` | Vercel Function và các route xử lý |
| `shared/` | `catalog`, `rules`, `transport`, `ports`, fixture |
| `firebase/` | Security Rules, index, seed emulator, cấu hình deploy |
| `scripts/` | `agent`, `hardtest`, `release`, `perf`, `dev`, `model` |
| `docs/` | Kế hoạch, quy tắc, đặc tả, runbook |
| `tasks/<ID>/` | Brief, brief JSON và trạng thái từng lát việc |

## Dữ liệu và giấy phép

Nguồn gồm OpenStreetMap, Overture, EOX/Copernicus, Google Open Buildings, Three.js, Earcut, Poly Haven. Giữ giấy phép và ghi công nguồn khi đóng gói; xem [GIT-DATA-PACKAGING.md](GIT-DATA-PACKAGING.md). Repository không chứa khoá bí mật; không commit `.env`, `.firebaserc`, service account hay dữ liệu runtime.
