# M1-FUNCTIONS — Trạng thái

Nhánh: `plan12/m1-functions`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2 (`npm run check` lần đầu xanh). Commit cục bộ, chưa push.
Trong lúc phát triển trước lần kiểm đầu tiên có chạy `npm run test:functions` nhiều lần để sửa lỗi transaction RTDB (cache cục bộ trả `null` khi chưa có listener) và lỗi tiến trình test không thoát vì app Admin SDK không được xoá; sau khi sửa mới chạy `npm run check` lần đầu.

## Ghi chú phạm vi trước khi sửa ngoài danh sách gốc

Mục "Phạm vi ghi" của `BRIEF.md` cho phép sửa `compose.yaml`, `docker/`, `scripts/hardtest/run.mjs` ở việc 6. Khi gỡ `outputs/smart-traffic/backend/` theo việc 6, một số test và script hiện đọc trực tiếp tệp seed cũ của FastAPI trong `outputs/smart-traffic/backend/app/seed/` (`node_map.json`, `cameras.json`, `owners.json`, `seed_plates.py`, `accounts.json`). Để `npm run check` xanh mà không sửa test sai lệch, đã thêm vào `writablePaths` của `brief.json`:

- `shared/fixtures/legacy-seed/`: nơi giữ bản sao nguyên văn các tệp fixture seed cũ (`node_map.json`, `cameras.json`, `owners.json`, `seed_plates.py`, `accounts.json`) để test hồi quy 3D và luật tiếp tục đối chiếu được sau khi FastAPI vào tag `archive/fastapi-2026-12`.
- `shared/test/rules-plates.test.mjs`, `outputs/hcmc-poc/test/`: chỉ đổi đường dẫn đọc fixture cũ sang `shared/fixtures/legacy-seed/`; test `seed-plates-32` ghi `plates.json` tạm vào thư mục tmp thay vì vào cây repo.
- `outputs/hcmc-poc/scripts/build-bac-assets.mjs`, `scripts/kpi-ab-32.mjs`, `scripts/perf-soak-32.cjs`, `scripts/export_north_roads_32.py`: chỉ đổi đường dẫn fixture cũ.
- `outputs/smart-traffic/web/src/lib/labels.test.ts`: test cũ đọc `backend/app/schemas.py` (đã gỡ theo việc 6); đổi sang đọc nguồn một lần `shared/catalog/violations.json` mà `labels.ts` đang dùng.
- `public-manifest.json`: đổi hai đường dẫn seed camera/node_map sang `shared/fixtures/legacy-seed/` để `ASSET-BUDGET` không báo thiếu tệp.
- `scripts/hardtest/meta.test.mjs`: cập nhật danh sách ID bắt buộc của profile `ci` (thay `API-REGRESSION` bằng `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`) đúng thay đổi ở `scripts/hardtest/run.mjs`.

## Tệp đã đổi

- `api/index.ts` (mới): một Vercel Function chuẩn web `export default { async fetch(request) }`; bọc CORS/OPTIONS, gọi `server/router.ts`, trả lỗi thống nhất `{ error: { code, message, detail? } }`.
- `server/router.ts` (mới): định tuyến theo pathname, nhận cả `/api/...` lẫn `/api/v1/...`; 404 tuyến lạ, 405 sai phương thức.
- `server/lib/http.ts` (mới): `HttpError`, `json`, `errorResponse`, `readJson`, `requireString`, `optionalString`, `stripUndefined`.
- `server/lib/firebase.ts` (mới): khởi tạo `firebase-admin` (Firestore/Auth/RTDB) tên riêng `smtf-functions`; từ chối trộn biến `*_EMULATOR_HOST` với project không phải `demo-*`.
- `server/lib/auth.ts` (mới): xác thực `Authorization: Bearer` bằng `verifyIdToken`, đọc vai trò từ custom claim `role`; thiếu/sai token 401, sai vai trò 403.
- `server/lib/events.ts` (mới): bộ đếm `counters/events` cập nhật bằng transaction cùng chỗ ghi `events/{seq}` (id đệm 4 chữ số như seed, trường đúng `validEventCreate`); nếu bộ đếm chưa có thì lấy `seq` lớn nhất từ `events` làm mốc.
- `server/routes/violations.ts` (mới): `POST /api/violations/:id/transition` dùng `shared/rules.applyTransition` (không viết lại luật); citizen phải sở hữu biển trong `profiles.linkedPlates`; từ chối `to='paid'` (409, phải qua `/api/payments`); ghi violation + `events/{seq}` + bộ đếm trong một transaction; sai cạnh 409, sai vai trò 403.
- `server/routes/payments.ts` (mới): `POST /api/payments` chỉ `citizen`, kiểm chủ sở hữu biển và `canPay` (`notified`), tạo `payments/{id}` (id = `transaction_id`/`payment_id`/`Idempotency-Key` hoặc tự sinh), chuyển `paid`, ghi event, dedup theo định danh giao dịch; số tiền lấy từ `shared/rules.fineAmountOf` + tiền tệ `TREASURY_ACCOUNT` trong catalog.
- `server/routes/complaints.ts` (mới): `POST /api/complaints/:id/resolve` cho officer/commander/admin; `confirm` → vi phạm `appealed → upheld`, khiếu nại `rejected`; `dismiss` → `appealed → cancelled` (hoàn điểm theo `shared/rules`), khiếu nại `resolved`; lý do bắt buộc; cập nhật complaint + violation + event trong một transaction.
- `server/routes/officers.ts` (mới): `POST /api/officers/register` tạo/ cập nhật hồ sơ `pending` luôn `role: 'officer'` (bỏ qua `role` client gửi); `POST /api/officers/:uid/approve` chỉ `admin`, chỉ cấp `officer`/`commander`, đặt custom claim `role` (giữ claim cũ), cập nhật `officers/{uid}` + event.
- `server/routes/commands.ts` (mới): `POST /api/commands` cho commander/admin, yêu cầu `station/lease` còn hạn (thiếu → 409 `STATION_UNAVAILABLE`), ghi RTDB `commands/{command_id}` trạng thái `pending`, `expires_at = created_at + 10000 ms`; trùng `command_id` trả kết quả đã lưu không ghi event; ghi `command.created`. `GET /api/commands/:id` cho staff, lazy đánh `expired` + `reason_code: COMMAND_EXPIRED` khi quá 10 giây mà chưa ack, ghi `command.updated`.
- `server/routes/cron.ts` (mới): `GET /api/cron/cleanup` cần `CRON_SECRET` (`SMTF_CRON_SECRET`/`CRON_SECRET`) hoặc ID token `admin`; xoá đệ quy `sessions/*` cũ hơn 24 giờ (đọc `updated_at`/`created_at`/… dạng ISO, số ms/giây hoặc Timestamp), giữ phiên mới và phiên thiếu mốc thời gian, đồng thời đánh `expired` lệnh pending quá hạn trên RTDB.
- `vercel.json` (mới): rewrite `/api/(.*)` → `/api`, cron hằng ngày `0 3 * * *` gọi `/api/cron/cleanup`.
- `scripts/dev/api-dev.mjs` (mới): server `node:http` chuyển request sang Web `Request` rồi gọi cùng handler `api/index.ts`, mặc định `127.0.0.1:8900`; mode `--all` dựng emulator (đọc cổng từ `firebase.json` hoặc `SMTF_FIREBASE_CONFIG`), seed, API dev và web Vite bằng `node:child_process`, tắt cây tiến trình khi dừng.
- `package.json` gốc: thêm script `dev:api`, `dev`, `test:functions` (không sắp xếp lại tệp).
- `server/test/functions.test.mjs` (mới): 10 ca trên emulator cho mọi route (401/403/404/405, vòng đời hợp lệ và không hợp lệ, trừ/hoàn điểm một lần, nộp phạt khi chưa `notified`, chủ sở hữu biển, dedup giao dịch, khiếu nại confirm/dismiss, đăng ký/duyệt cán bộ + custom claim, `seq` liên tục khi 6 giao dịch đồng thời, lệnh cần lease/trùng id/hết hạn sau 10 giây, cron sessions 24 giờ + lệnh quá hạn, api-dev HTTP + CORS).
- `server/test/emulator-runner.mjs` (mới): chạy bộ test dưới `firebase emulators:exec --project demo-smtf` và chỉ in lại phần TAP sạch cho cổng hardtest.
- `scripts/hardtest/run.mjs`: bỏ `API-REGRESSION` và helper `pythonExecutable`, thêm `RULES-TEST` (5 tệp `shared/test/rules-*.test.mjs`), `FIREBASE-RULES` (`firebase/test/rules.test.mjs` + `seed.test.mjs`), `FUNCTIONS-TEST` (`server/test/functions.test.mjs`) qua `emulator-runner.mjs`.
- `scripts/hardtest/meta.test.mjs`: đổi danh sách ID bắt buộc `API-REGRESSION` → `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`.
- `compose.yaml`: còn một service `dev` chạy emulator + seed + API dev + web Vite thay FastAPI; ánh xạ 8900/5173/8180/9099/9000, healthcheck `/api/health`.
- `docker/dev.Dockerfile` (mới): Node 24 + OpenJDK 17 + `firebase-tools@15.40.0`, cài dependency rồi chạy `scripts/dev/api-dev.mjs --all`.
- `docker/firebase.docker.json` (mới): cấu hình emulator riêng cho container (`host: 0.0.0.0`, cổng mặc định, UI tắt).
- Gỡ tệp FastAPI cũ: `docker/backend.Dockerfile`, `docker/backend-entrypoint.py`, `docker/requirements.lock`, `docker/web.Dockerfile`, `docker/nginx.conf`, `docker/smoke.py`, `docker/index.html`.
- `outputs/smart-traffic/backend/`: gỡ toàn bộ tệp đang theo dõi (`git rm -r`); đã gắn tag `archive/fastapi-2026-12` trên commit nền `04bc4fae563473ed81f662f468552afa01071931`.
- `shared/fixtures/legacy-seed/` (mới): bản sao nguyên văn `node_map.json`, `cameras.json`, `owners.json`, `seed_plates.py`, `accounts.json` từ tag archive.
- `shared/test/rules-plates.test.mjs`, `outputs/hcmc-poc/test/*.test.mjs` (15 tệp), `outputs/hcmc-poc/scripts/build-bac-assets.mjs`, `scripts/kpi-ab-32.mjs`, `scripts/perf-soak-32.cjs`, `scripts/export_north_roads_32.py`, `public-manifest.json`: đổi đường dẫn fixture cũ sang `shared/fixtures/legacy-seed/`; `seed-plates-32.test.mjs` ghi `plates.json` vào thư mục tmp có dọn dẹp.
- `outputs/smart-traffic/web/src/lib/labels.test.ts`: đọc nhãn từ `shared/catalog/violations.json`.
- `tasks/M1-FUNCTIONS/brief.json`, `tasks/M1-FUNCTIONS/STATUS.md`.

## Quyết định quan trọng

- **Một hàm, định tuyến theo pathname:** `api/index.ts` là function duy nhất; `vercel.json` rewrite `/api/(.*)` → `/api`; router nhận cả tiền tố `/api` và `/api/v1` để web/transport gọi được cả hai.
- **Không viết lại luật:** mọi cạnh chuyển, vai trò, trừ/hoàn điểm, `canPay`, `fineAmountOf` lấy từ `shared/rules`; tiền tệ lấy `TREASURY_ACCOUNT` từ `shared/gen/catalog.ts`.
- **Biên lai và nộp phạt:** mọi lần `notified → paid` đi qua `POST /api/payments`; `POST /api/violations/:id/transition` từ chối `to='paid'` (409) để không có trạng thái `paid` thiếu bản ghi `payments`. Dedup theo `transaction_id`/`payment_id`/`Idempotency-Key` trả lại biên lai cũ, không ghi thêm event.
- **Điểm GPLX:** `applyTransition` ghi `points_deducted` trên bản ghi vi phạm đúng một lần (trừ khi `confirmed`, hoàn khi `dismissed`/`cancelled`); không sửa `profiles.points` vì PLAN §4.1 quy định bộ đếm/điểm GPLX trên UI là truy vấn tổng hợp, không lưu riêng. Nếu lát sau cần đồng bộ `profiles.points`, thêm một bước cập nhật theo `linkedPlates`.
- **Khiếu nại:** ánh xạ theo vòng đời v2 — `confirm` = giữ vi phạm (`appealed → upheld`, khiếu nại `rejected`); `dismiss` = gỡ (`appealed → cancelled`, khiếu nại `resolved`); vi phạm không ở `appealed` trả 409.
- **Cán bộ:** đăng ký không bao giờ nâng quyền (bỏ qua `role` client, luôn `officer`/`pending`); duyệt chỉ `admin`, chỉ cấp `officer`/`commander`, đặt custom claim sau khi kiểm hồ sơ `pending` và giữ các claim khác. `officer2` sau khi duyệt có claim `officer`; mã độc/không hợp lệ bị từ chối trước khi phát lệnh.
- **Lệnh RTDB và hết hạn:** tạo `pending` cần `station/lease` còn hạn (`holder` + `expires_at > now`), nếu không trả 409 `STATION_UNAVAILABLE`; TTL 10 giây; `GET /api/commands/:id` đánh `expired` theo kiểu lazy khi đọc sau hạn (transaction có kiểm trạng thái để không ghi đè ack đến muộn), cron hằng ngày dọn thêm lệnh pending quá hạn. Lưu ý: transaction RTDB của Admin SDK gọi callback với cache cục bộ có thể `null`; đã dùng bản đọc trước làm giá trị khởi đầu để server kiểm CAS.
- **Cron cleanup:** cho phép `Authorization: Bearer <CRON_SECRET>` (Vercel Cron) hoặc ID token `admin`; thiếu token 401, vai trò khác 403. Đọc toàn bộ collection `sessions` (mỗi phiên một lần đọc mỗi ngày), xoá đệ quy phiên có mốc thời gian cũ hơn 24 giờ, bỏ qua phiên thiếu mốc để không xoá nhầm.
- **Fixture seed cũ:** giữ nguyên văn trong `shared/fixtures/legacy-seed/` thay vì viết lại test 3D; đây là di sản của tag `archive/fastapi-2026-12`, có thể chuyển hẳn sang đọc `shared/catalog` ở lát dọn dẹp sau.
- **Docker dev:** một container chạy `scripts/dev/api-dev.mjs --all` với cấu hình `docker/firebase.docker.json` để emulator nghe `0.0.0.0`; không còn FastAPI/nginx/SQLite.

## Ước tính đọc/ghi Firestore và RTDB mỗi route

(Chưa tính lượt gọi Function; bộ đếm `counters/events` chỉ tốn thêm 1 lần đọc `events` khi chưa tồn tại.)

| Route | Firestore đọc | Firestore ghi | RTDB |
|---|---|---|---|
| `POST /api/violations/:id/transition` | 2 (staff) / 3 (citizen: thêm `profiles/{uid}`), +1 đọc bộ đếm | 3 (violation, event, counter) | 0 |
| `POST /api/payments` | 4 (violation, profile, payment id, counter) | 4 khi tạo mới (violation, payment, event, counter); 0 khi dedup | 0 |
| `POST /api/complaints/:id/resolve` | 3 (complaint, violation, counter) | 4 (violation, complaint, event, counter) | 0 |
| `POST /api/officers/register` | 2 (officer, counter) | 3 (officer, event, counter) | 0 |
| `POST /api/officers/:uid/approve` | 3 (officer ngoài tx, officer trong tx, counter) | 3 (officer, event, counter) | 0 |
| `POST /api/commands` | 1 (counter) khi tạo mới; 0 khi trùng id | 2 (event, counter) khi tạo mới; 0 khi trùng | 1 lần đọc lease + 1 lần ghi transaction |
| `GET /api/commands/:id` | 0 (1 đọc bộ đếm + 2 ghi event/counter chỉ khi vừa chuyển `expired`) | 0 thường; 2 khi vừa hết hạn | 1 lần đọc + 1 transaction ghi khi hết hạn |
| `GET /api/cron/cleanup` | N đọc `sessions` (N = số phiên hiện có, mỗi ngày 1 lần) | 1 lần xoá đệ quy mỗi phiên cũ (kèm tài liệu con) | 1 lần đọc `commands` + 1 transaction mỗi lệnh pending quá hạn |

## Kết quả lệnh kiểm

- `npm run agent:start M1-FUNCTIONS`: `READY M1-FUNCTIONS · mã yêu cầu: M1-FUNCTIONS · ca biên: Chuyển trạng thái sai cạnh bị 409, sai vai trò bị 403, thiếu token 401; nộp khi chưa notified bị từ chối; seq tăng liên tục khi ghi đồng thời; lệnh không ack hết hạn sau 10 giây thành expired; cron chỉ xoá sessions/* cũ hơn 24 giờ. · lệnh kiểm đầu tiên: npm run check`.
- `npm run test:functions` (emulator): `# tests 10`, `# pass 10`, `# fail 0`, `# cancelled 0`, `# skipped 0`, `# duration_ms 19404.5`.
- `node server/test/emulator-runner.mjs firebase/test/rules.test.mjs firebase/test/seed.test.mjs`: `# tests 14`, `# pass 14`, `# fail 0`, `# duration_ms 6333.6`.
- `node server/test/emulator-runner.mjs server/test/functions.test.mjs`: `# tests 10`, `# pass 10`, `# fail 0`, `# duration_ms 19480.1`.
- `npm run dev` (chạy thử với `PORT=8880 VITE_PORT=8881` vì cổng 8900 đang do tiến trình agent khác giữ): log in `All emulators ready!`, seed `{"ok":true,"projectId":"demo-smtf","catalogVersion":2,"overwritten":true,"documents":44,"users":7}`, API `health 200`, web Vite `200`, `POST /api/payments` không token `401`; dừng thì toàn bộ emulator/API/Vite đã tắt (không còn cổng 8180/9099/9000/8880/8881 mở).
- `docker compose config`: hợp lệ (một service `dev`, cổng và healthcheck đúng); chưa build/run image trong lát này.
- `npm run check` (chạy một lần ở cuối, mã thoát 0):
  - `check-docs: 80 tệp .md, 149 link tương đối, 0 lỗi.`
  - `test:shared`: `tests 124`, `pass 124`, `fail 0`.
  - `[PASS] AGENT-PREFLIGHT Đạt đủ 7 ca.`
  - `[PASS] GATE-META Đạt đủ 17 ca.`
  - `[PASS] GATE-CROSS Đạt đủ 5 ca.`
  - `[PASS] SIM-REGRESSION Đạt đủ 300 ca.` (log có hash `c05ce91e`)
  - `[PASS] WEB-TYPECHECK Lệnh hoàn tất.`
  - `[PASS] WEB-TEST Đạt đủ 106 ca.`
  - `[PASS] WEB-BUILD Lệnh hoàn tất.`
  - `[PASS] RULES-TEST Đạt đủ 32 ca.`
  - `[PASS] FIREBASE-RULES Đạt đủ 14 ca.`
  - `[PASS] FUNCTIONS-TEST Đạt đủ 10 ca.`

## Trạng thái

`ready`. Không push, không merge, không đổi nhánh, không đụng project Firebase thật (mọi test/dev chỉ dùng emulator `demo-smtf*`); emulator/API/Vite đã tắt sau khi kiểm. Tag `archive/fastapi-2026-12` trỏ commit nền `04bc4fae563473ed81f662f468552afa01071931`.

Rủi ro còn lại: chưa triển khai thử lên Vercel thật (thuộc `M5-DEPLOY`; cần đặt `CRON_SECRET` và thông tin xác thực Admin SDK trên Vercel); `profiles.points` chưa được Function cập nhật (đang theo hướng truy vấn tổng hợp của PLAN §4.1); image Docker mới chỉ kiểm cấu hình compose, chưa build/run thực tế; `npm run dev` mặc định cổng 8900 chưa chạy được trên máy này vì cổng đang bận bởi tiến trình song song, mới kiểm bằng cổng tạm 8880/8881; fixture di sản còn nằm ở `shared/fixtures/legacy-seed/` chờ lát dọn dẹp sau.
