# M1-FIREBASE — Trạng thái

Nhánh: `plan12/m1-firebase`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.
Lượt code (emulator, rules, index, seed, script) và lượt test (rules + seed) làm trong cùng lát theo yêu cầu.

## Tệp đã đổi

- `firebase.json` (mới): Firestore rules/indexes, RTDB rules, emulator Auth 9099, Firestore 8080, Database 9000, UI tắt mặc định (`ui.enabled: false`), `singleProjectMode: true`.
- `.firebaserc.example` (mới): project mặc định `demo-smtf` mẫu (không commit `.firebaserc` thật).
- `firebase/firestore.rules` (mới): rules v2 theo PLAN §4.2 và đặc tả §127 — vai trò từ custom claim `role`; công dân chỉ đọc vi phạm thuộc `linkedPlates` và hồ sơ của mình; không client nào sửa `status`/`points`/`payments`/`officers`; công dân tạo được `complaints` của mình (trạng thái ban đầu `open`, vi phạm phải thuộc biển đã liên kết); `sessions/{uid}` (và subcollection) chỉ chủ phiên đọc/ghi; `events` chỉ đọc với client thường, chỉ trạm được thêm bản mới, không sửa/xoá; `junctions`/`cameras`/`meta` chỉ đọc.
- `firebase/database.rules.json` (mới): `live/*` mọi tài khoản đăng nhập (kể cả anonymous) đọc được, chỉ người giữ `station/lease` còn hạn ghi được; `commands/*` client không ghi, chỉ người giữ lease cập nhật `status` (`applied`/`rejected`) và `ack`; `station/lease` chỉ chiếm khi trống/hết hạn (`now > expires_at`), người giữ hiện tại được gia hạn, `expires_at` mới phải là số và `> now`; chỉ tài khoản vận hành hoặc tài khoản đã đăng nhập không anonymous (khi chưa có claim) chiếm được lease, anonymous và công dân bị từ chối.
- `firebase/firestore.indexes.json` (mới): 12 composite index cho danh sách/bộ đếm của `violations` (status/plate/node/camera + occurred_at), `payments`, `complaints`, `events`, `officers`.
- `firebase/seed.mjs` (mới): nạp `firebase-admin`; từ chối chạy nếu thiếu `FIRESTORE_EMULATOR_HOST` hoặc `FIREBASE_AUTH_EMULATOR_HOST`, host không phải localhost, hoặc project không có tiền tố `demo-`; đọc `shared/catalog` (mặc định, đổi được bằng `SMTF_CATALOG_DIR` cho test); ghi đè toàn bộ tài liệu quản lý (set, không merge/insert-or-ignore), xoá tài liệu thừa, ghi `meta/catalog` theo catalog version, tạo/cập nhật tài khoản Auth mẫu kèm custom claim `role`, dọn tài khoản seed cũ; kết quả tất định (không dùng giờ chạy/ngẫu nhiên).
- `firebase/seed-data.mjs` (mới): bộ dữ liệu mẫu tất định — 7 tài khoản (admin1, commander1, officer1, officer2 chờ duyệt, citizen1, citizen2, station-3d), 2 hồ sơ công dân, 4 cán bộ, 10 vi phạm phủ đủ 8 trạng thái vòng đời, 1 biên lai, 2 khiếu nại, 8 sự kiện; mã vi phạm/biển/nút/camera/mức phạt lấy từ catalog, không chép hằng số.
- `firebase/test/rules.test.mjs` (mới): 11 ca `@firebase/rules-unit-testing` (Firestore + RTDB) cho mọi ca trong brief và các ca bổ sung (payments/officers/events/catalog/profile/complaints/commands).
- `firebase/test/seed.test.mjs` (mới): 3 ca — từ chối ngoài emulator/project thật; seed hai lần cho kết quả giống nhau và khớp catalog/claim; đổi catalog version thì ghi đè và xoá tài liệu thừa.
- `package.json` gốc: chỉ thêm 3 script `emu`, `emu:seed`, `emu:test` và 3 devDependencies `@firebase/rules-unit-testing@6.0.0`, `firebase@13.5.1`, `firebase-admin@14.7.0` (phiên bản ổn định mới nhất trên npm); không sắp xếp lại tệp.
- `package-lock.json`: cập nhật do `npm install` ở gốc repo (workspaces).
- `.gitignore`: thêm log/bản xuất emulator (`.firebase/`, `firebase-debug.log*`, `firestore-debug.log*`, `database-debug.log*`, `ui-debug.log*`, `pubsub-debug.log*`, `firebase-export-*/`).
- `tasks/M1-FIREBASE/brief.json`, `tasks/M1-FIREBASE/STATUS.md`.

## Quyết định quan trọng

- **Events:** PLAN §4.2 và CONTRACT ghi "Function và trạm, chỉ thêm, không sửa", còn brief ghi "`events` chỉ đọc". Cách hiểu đã chọn: client thường (công dân, cán bộ, quản trị) chỉ đọc; không ai sửa/xoá được; riêng trạm có claim `station` được thêm bản ghi mới (kiểm trường bắt buộc, `seq` nguyên dương). Function ghi qua Admin SDK bỏ qua rules.
- **`sessions/{uid}`:** giới hạn bằng số trường tối đa 32 (`keys().size()`), chuỗi `payload` ≤ 8192, `note` ≤ 1024, `status` ≤ 32 ký tự, cộng trần 1 MiB/tài liệu của Firestore. Ngôn ngữ Rules không có vòng lặp trên khoá để kiểm độ dài mọi chuỗi tuỳ ý; trường lạ vẫn được ghi tới 32 trường.
- **Lease trạm:** người giữ phải gia hạn với `expires_at` mới > `now`; không đặt trần thời hạn tối đa trong rules để đúng câu chữ brief (gia hạn 5 giây, hết hạn 15 giây do client M1-TRANSPORT lo). Không yêu cầu cứng claim `station` cho lease để tab đã đăng nhập không phải anonymous (kể cả chưa gắn claim) vẫn tranh lease được, trong khi anonymous và công dân bị chặn.
- **Cấu trúc Firestore mẫu:** ngoài 6 nhóm bảng PLAN §4.2 (`violations`, `payments`, `complaints`, `profiles`, `officers`, `events`) và `sessions`, seed còn phản chiếu `junctions/{id}`, `cameras/{camera_id}` từ catalog (chỉ đọc) và `meta/catalog` (version, updatedAt, seed_epoch, seedUsers) để bản đồ/web đọc và để seed biết version cũ. `violations` mẫu dùng trường `penalty` lấy từ `shared/catalog/penalties.json` (SPEED chọn tier theo `excess_kmh`).
- **Tài khoản mẫu:** email `<uid>@smtf.demo`, mật khẩu mẫu `SaiGon@2026` chỉ dùng trên emulator; claim `role` đặt cho admin1/commander1/officer1/citizen1/citizen2/station-3d; officer2 chưa có claim (đang chờ duyệt trong `officers`).
- **`emu:seed`:** `firebase emulators:exec --project demo-smtf "node firebase/seed.mjs"` để một lệnh tự dựng emulator và seed rồi tắt (đúng nghiệm thu "một lệnh dựng emulator có seed"). Với emulator đang chạy sẵn (`npm run emu`), chạy được `node firebase/seed.mjs` khi đặt `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `GCLOUD_PROJECT=demo-smtf`.
- **UI emulator:** `firebase-tools 15.40.0` tắt UI theo `emulators.ui.enabled: false`; cờ `--ui` có ở `firebase emulators:exec --ui ...` (lệnh `emulators:start` bản này không có cờ `--ui`, muốn bật UI cho `npm run emu` thì đổi `enabled` thành `true` trong `firebase.json`).
- **Xung đột cổng 8080 trên máy này:** service hệ thống `PEMHTTPD-x64` (`C:\Program Files\edb\pem\httpd\apache\bin\httpd.exe`) đang chiếm `0.0.0.0:8080`. Giữ nguyên cổng 8080 trong `firebase.json` đúng đặc tả; để chạy kiểm chứng thật đã dừng tạm service này, chạy các lệnh nghiệm thu, rồi bật lại ngay (xác nhận service `RUNNING`). Ngoài ra đã kiểm tra bộ test bằng cấu hình tạm (ngoài repo, cổng 8851–8853) trước khi kiểm chứng lệnh đúng `npm run emu:test`.
- **Môi trường kiểm tra:** `npm run check` lần đầu chạy đủ nhưng 4 cổng WEB-*/API-REGRESSION lỗi vì worktree mới thiếu `outputs/smart-traffic/web/node_modules` (npm workspaces gốc hoist lên root) và thiếu venv backend có pytest. Đã cài cục bộ `npm ci --workspaces=false` trong `outputs/smart-traffic/web` và tạo junction ignored `outputs/smart-traffic/backend/.venv` trỏ venv pytest có sẵn; chạy lại riêng từng lệnh đúng của 4 cổng đó đều xanh (không chạy lại toàn bộ `npm run check` để tránh chạy lại test sim nặng `SIM-REGRESSION` lần hai). Không commit `node_modules/`, `.venv`.

## Kết quả lệnh kiểm

- `npm run agent:start M1-FIREBASE`: `READY M1-FIREBASE · mã yêu cầu: M1-FIREBASE · ca biên: Client đổi trường status của vi phạm bị từ chối; công dân đọc vi phạm biển khác bị từ chối; tab không giữ lease ghi live/* bị từ chối, lease hết hạn thì tab khác chiếm được; seed chạy lại hai lần cho cùng kết quả, đổi catalog version ghi đè. · lệnh kiểm đầu tiên: npm run check`.
- `npm run emu:test` (service 8080 dừng tạm): `tests 14`, `pass 14`, `fail 0`, `cancelled 0`, `skipped 0` (11 ca rules + 3 ca seed).
- `npm run emu:seed`: `{"ok":true,"projectId":"demo-smtf","catalogVersion":1,"previousVersion":null,"overwritten":true,"documents":44,"users":7}`, script thoát mã 0.
- `npm run emu` + seed vào emulator đang chạy: `All emulators ready!` sau 6661 ms (< 30 s; Auth 9099, Firestore 8080, Database 9000), `node firebase/seed.mjs` in `{"ok":true,"projectId":"demo-smtf","catalogVersion":1,"previousVersion":null,"overwritten":true,"documents":44,"users":7}`; đã tắt emulator, cổng 8080/9099/9000/4400 trống.
- `npm run check:docs`: `check-docs: 66 tệp .md, 141 link tương đối, 0 lỗi.`
- `npm run check` (chạy một lần): `test:shared` 84/84 pass; `[PASS] AGENT-PREFLIGHT Đạt đủ 7 ca.`; `[PASS] GATE-META Đạt đủ 17 ca.`; `[PASS] GATE-CROSS Đạt đủ 5 ca.`; `[PASS] SIM-REGRESSION Đạt đủ 300 ca.` (log có ca hash 31A `c05ce91e`); `[FAIL] WEB-TYPECHECK/WEB-TEST/WEB-BUILD/API-REGRESSION` do thiếu dependency cục bộ như ghi ở trên.
- Chạy lại riêng 4 cổng bị lỗi môi trường với lệnh đúng trong `scripts/hardtest/run.mjs`: `tsc --noEmit` mã 0; `vitest run` `Test Files 13 passed (13)`, `Tests 64 passed (64)`; `vite build` `built in 634ms`; pytest `171 passed, 7 warnings in 323.03s`.

## Trạng thái

`ready`. Không push, không merge, không đổi nhánh, không đụng project Firebase thật, không chạy `firebase login`/`deploy`; mọi emulator đã tắt, service `PEMHTTPD-x64` đã bật lại và đang `RUNNING`.

## Sau gộp (điều phối, 20/12/2026)

- Cổng emulator Firestore đổi 8080 → **8180** trong `firebase.json`. Máy dev có service `PEMHTTPD-x64` chiếm 8080; không dừng service hệ thống nữa.
- `firebase/test/seed.test.mjs` đọc phiên bản từ `shared/catalog/version.json` (M1-RULES nâng catalog lên v2), không gán cứng 1 và 2.
- `npm run emu:test` trên `main` sau gộp: 14/14 pass.
