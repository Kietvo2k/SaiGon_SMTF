# M5-GATE — Trạng thái

Nhánh: `plan12/m5-gate`. Ngày: 2026-12-20. Base: `fe7832a3e6da67f10c1e141e149df7c0811293a5`. Vòng sửa: 0/2 (không sửa mã sản phẩm; lỗi sản phẩm ghi dưới đây, không vá). Commit cục bộ, chưa push, không merge, không đổi nhánh.

## Ghi chú phạm vi

- Mọi thay đổi nằm trong `scripts/hardtest/` và `tasks/M5-GATE/`. Không sửa `outputs/`, `shared/`, `server/`, `firebase/`, `docs/`.
- `npm ci` ở gốc để cài dependency theo lockfile (worktree mới chưa có `node_modules`; thiếu gói `firebase` làm hai suite transport lỗi). `node_modules/` không commit.
- Emulator dùng cổng riêng theo yêu cầu: Auth 9599, Firestore 8680, Database 9600, hub 5300, logging 5400, UI tắt. Gate khác chạy cổng mặc định không bị ảnh hưởng.
- Tệp `scripts/hardtest/firebase.m5-gate.json` chỉ chứa khối `emulators`. `emulator-exec.mjs` ghi cấu hình tạm ở gốc repo (rules trỏ `firebase/...`), chạy, rồi xoá. Lý do: Firebase CLI từ chối đường dẫn rules nằm ngoài thư mục cấu hình.
- Không chạy `server/test/emulator-runner.mjs` (luôn dùng cổng mặc định của `firebase.json`). Thay bằng `scripts/hardtest/emulator-exec.mjs`, đọc `HARDTEST_FIREBASE_CONFIG`; không đặt biến thì hành vi như cũ.
- `tasks/M5-GATE/brief.json`: tạo từ template, `baseSha` là SHA đầy đủ của HEAD lúc bắt đầu.

## Tệp đã đổi

- `scripts/hardtest/run.mjs`: thêm `CATALOG-DRIFT`, `ASSET-BUDGET`, `AGENT-DOCS` vào profile `ci` (đặc tả §6 yêu cầu, runner trước đây thiếu); thêm `SYNC-01`, `CATALOG-01`, `QUOTA-01`, `INTEG-01` vào `releaseIds`; emulator chạy qua `emulator-exec.mjs`.
- `scripts/hardtest/emulator-exec.mjs` (mới): như `emulator-runner.mjs`, thêm `HARDTEST_FIREBASE_CONFIG`; bỏ `NODE_TEST_CONTEXT` cho tiến trình con.
- `scripts/hardtest/firebase.m5-gate.json` (mới): cổng riêng.
- `scripts/hardtest/catalog-drift.test.mjs` (mới): `CATALOG-DRIFT`, 3 ca (có ca META).
- `scripts/hardtest/release/`: `DATA-01`, `SIM-01`, `AI-01`, `CAM-01`, `USER-01`, `PERF-01`, `DOCKER-01`, `SYNC-01`, `CATALOG-01`, `QUOTA-01`, `INTEG-01` (`.test.mjs`, mỗi suite có ca META); `evidence-helpers.mjs` (đọc evidence thủ công); `tap.mjs` (tóm tắt TAP và `childEnv`, dùng chung).
- `tasks/M5-GATE/brief.json` (mới), `tasks/M5-GATE/STATUS.md` (tệp này).

## Bảng truy vết (mã yêu cầu → suite → trạng thái)

Trạng thái theo lượt chạy ngày 2026-12-20. `PASS` = đạt ngay trên mã hiện tại. `FAIL` = lỗi sản phẩm, ghi nguyên nhân. `BLOCKED` = cần máy, dịch vụ hoặc evidence thật.

| Mã | Suite | Trạng thái | Ghi chú |
|---|---|---|---|
| AGENT-PREFLIGHT | `scripts/agent/preflight.test.mjs` | PASS | 7 ca |
| CATALOG-DRIFT | `scripts/hardtest/catalog-drift.test.mjs` | PASS | 3 ca, gồm META |
| ASSET-BUDGET | `scripts/perf/asset-budget.mjs` | PASS | 33,40 MB / 80 MB |
| AGENT-DOCS | `scripts/agent/check-docs.mjs` | PASS | 97 tệp .md, 0 lỗi |
| GATE-META | `kpi/evidence/meta.test.mjs` | PASS | 17 ca |
| GATE-CROSS | `cross.test.mjs` | PASS | 5 ca |
| SIM-REGRESSION | `outputs/hcmc-poc/test/*.test.mjs` | PASS | 334 ca, gồm hash 31A |
| WEB-TYPECHECK / WEB-TEST / WEB-BUILD | runner | PASS | 116 ca web |
| RULES-TEST | `shared/test/rules-*.test.mjs` | PASS | 35 ca |
| FIREBASE-RULES | `firebase/test/*` (emulator cổng riêng) | PASS | 16 ca |
| FUNCTIONS-TEST | `server/test/functions.test.mjs` (emulator cổng riêng) | PASS | 18 ca |
| PUB-01 | `release/PUB-01.test.mjs` | BLOCKED | cần `HARDTEST_RELEASE_MANIFEST` (manifest bản build v2) |
| GATE-RELEASE-INPUTS | runner | BLOCKED | thiếu manifest và evidence; xem lệnh bên dưới |
| GATE-RELEASE-SOURCE | runner | BLOCKED | worktree còn sửa chưa commit; hết sau khi commit |
| DATA-01 | `release/DATA-01.test.mjs` | PASS | 3 ca, gồm META |
| SIM-01 | `release/SIM-01.test.mjs` | FAIL | **Lỗi sản phẩm**: catalog chưa có cụm `Bac-01..Bac-05` (`shared/catalog/junctions.json` chỉ có `HX-C1..C5`). Đồ thị đường đã chứa đủ 6 OSM ID. |
| SIM-A1 | runner (`kpi-ab-32.mjs`) | BLOCKED | chỉ chạy khi đủ điều kiện release; chưa chạy trong lượt này |
| AI-01 | `release/AI-01.test.mjs` | FAIL | **Thiếu tệp**: `models/yolox-nano/model.onnx` chưa có (chỉ có `manifest.json`). Cần `npm run model:fetch` có mạng. |
| CAM-01 | `release/CAM-01.test.mjs` | BLOCKED | phần mã PASS (mỗi cụm hiện có có camera). Phần evidence thủ công chưa có. Lưu ý: kiểm này chưa bắt được cụm mới thiếu hẳn; SIM-01 đã bắt. |
| USER-01 | `release/USER-01.test.mjs` | BLOCKED | phần mã PASS (4 lối vào, `tel:115`). Evidence trace và nhật ký chưa có. |
| PERF-01 | `release/PERF-01.test.mjs` | BLOCKED | cần số đo thật Lite trên Intel HD 520 (1366×768) và High trên RTX 3060 (1920×1080). Lệnh đo: `npm run bench:3d` trên máy đó. |
| DOCKER-01 | `release/DOCKER-01.test.mjs` | FAIL | **Lỗi sản phẩm**: chưa có `Dockerfile` (`.dockerignore` đã có). `firebase.json` đặt cổng Firestore 8180, đặc tả yêu cầu 8080. Chưa chạy smoke container. |
| SYNC-01 | `release/SYNC-01.test.mjs` | PASS | 3 ca; COMMAND_TTL 10 s, LEASE_RENEW 5 s, LEASE_TTL 15 s; transport memory + live 14 ca |
| CATALOG-01 | `release/CATALOG-01.test.mjs` | PASS | 3 ca, gồm META |
| QUOTA-01 | `release/QUOTA-01.test.mjs` | PASS | `transport-quota` chạy trên emulator 9599/8680/9600 |
| INTEG-01 | `release/INTEG-01.test.mjs` | PASS | 4 cổng; 26 ca cổng; integrations/ không bật adapter |
| HASH-31A | trong SIM-REGRESSION | PASS | `c05ce91e` giữ nguyên |

## Kết quả lệnh kiểm

Ci (`HARDTEST_FIREBASE_CONFIG=scripts/hardtest/firebase.m5-gate.json node scripts/hardtest/run.mjs --profile ci`), một lần chạy cuối:

```
[PASS] AGENT-PREFLIGHT Đạt đủ 7 ca.
[PASS] CATALOG-DRIFT Đạt đủ 3 ca.
[PASS] ASSET-BUDGET Lệnh hoàn tất.
[PASS] AGENT-DOCS Lệnh hoàn tất.
[PASS] GATE-META Đạt đủ 17 ca.
[PASS] GATE-CROSS Đạt đủ 5 ca.
[PASS] SIM-REGRESSION Đạt đủ 334 ca.
[PASS] WEB-TYPECHECK Lệnh hoàn tất.
[PASS] WEB-TEST Đạt đủ 116 ca.
[PASS] WEB-BUILD Lệnh hoàn tất.
[PASS] RULES-TEST Đạt đủ 35 ca.
[PASS] FIREBASE-RULES Đạt đủ 16 ca.
[PASS] FUNCTIONS-TEST Đạt đủ 18 ca.
exit 0
```

`npm run check:docs`: `check-docs: 97 tệp .md, 156 link tương đối, 0 lỗi.`

`npm run test:shared`: exit 0; `ℹ tests 154, pass 142, fail 0, skipped 12` (12 ca bỏ qua là ca cần emulator, không chạy trong lệnh này).

Release (`node scripts/hardtest/run.mjs --profile release`): không còn `missing-suite`. Mọi ID có suite. Toàn bộ check bị `BLOCKED` vì thiếu manifest/evidence và worktree bẩn (lý do và lệnh tái hiện bên dưới):

```
[BLOCKED] GATE-RELEASE-SOURCE dirty-worktree
[BLOCKED] GATE-RELEASE-INPUTS missing-or-invalid-inputs (thiếu HARDTEST_RELEASE_MANIFEST, HARDTEST_RELEASE_EVIDENCE)
[BLOCKED] ... các check còn lại: prerequisites
exit 1
```

## Lệnh tái hiện cho BLOCKED / FAIL

- **Release đủ điều kiện:** theo `docs/deploy-public.md#chạy-cổng-kiểm-phát-hành`: đặt `HARDTEST_RELEASE_MANIFEST` và `HARDTEST_RELEASE_EVIDENCE`, checkout sạch, rồi `node scripts/hardtest/run.mjs --profile release`.
- **AI-01:** `npm run model:fetch` (cần mạng tới GitHub release YOLOX 0.1.1rc0), sau đó `node --test scripts/hardtest/release/AI-01.test.mjs`.
- **PERF-01, CAM-01, USER-01:** evidence thủ công trên máy/trình duyệt thật theo `docs/qa-public-demo.md`. PERF-01 cần `perf/summary.json` với mảng `runs` (`preset`, `hardware`, `resolution`, `medianFps`, `slowFrames`) do `npm run bench:3d` sinh ra.
- **SIM-01:** thêm cụm `Bac-01..05` vào `shared/catalog/junctions.json` rồi `npm run gen:catalog`. Thuộc lát sản phẩm, không thuộc M5-GATE.
- **DOCKER-01:** thêm `Dockerfile` và đặt Firestore 8080 trong `firebase.json` (hoặc ghi lại lý do nếu cổng 8180 là chủ ý của đặc tả).

## Quyết định quan trọng

- Không sửa mã sản phẩm. Các lỗi SIM-01, AI-01, DOCKER-01 để nguyên và ghi FAIL với nguyên nhân; không nới ngưỡng, không xoá ca.
- Thêm `CATALOG-DRIFT`, `ASSET-BUDGET`, `AGENT-DOCS` vào `ci`, vì đặc tả §6 liệt kê chúng ở profile này. Cả ba đều PASS.
- Thêm bốn ID còn thiếu vào `releaseIds` (`SYNC-01`, `CATALOG-01`, `QUOTA-01`, `INTEG-01`), vì đặc tả §6 liệt kê chúng ở profile `release`.
- Test release đọc mã và dữ liệu thật, không giả kết quả. Ba suite thủ công (CAM-01, USER-01, PERF-01) chỉ đọc evidence đã có SHA-256 do cổng kiểm; phần đánh giá nội dung ảnh/trace do người review làm, như `docs/qa-public-demo.md` quy định.
- Suite chạy tiến trình con (SYNC-01, INTEG-01, QUOTA-01) bỏ `NODE_TEST_CONTEXT`. Nếu không, TAP con không có thống kê cuối và suite đỏ giả.

## Rủi ro còn lại

- **Lỗi sản phẩm chưa sửa:** SIM-01 (cụm Bac), AI-01 (model), DOCKER-01 (Dockerfile và cổng Firestore). Ba mã này chặn release.
- **Kiểm CAM-01 mã chưa đủ mạnh:** chỉ kiểm các cụm có trong catalog. Cụm `Bac-*` thiếu hẳn đang được SIM-01 bắt, không phải CAM-01.
- **BLOCKED release chưa được chạy đầy đủ:** PUB-01, SIM-A1, PERF-01, CAM-01, USER-01 chưa có input thật, nên chưa thấy kết quả thật.
- **Cổng `firebase.json`:** Firestore 8180 khác đặc tả 8080. Không thuộc M5-GATE nên chưa đổi.
- **Emulator tạm ở gốc:** `emulator-exec.mjs` xoá tệp tạm sau mỗi lần chạy. Nếu tiến trình bị kill cứng, có thể còn `.hardtest-firebase-<pid>.json` ở gốc repo; cần xoá tay.

## Hash commit

Commit cục bộ: (điền sau khi commit)
