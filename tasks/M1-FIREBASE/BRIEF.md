# M1-FIREBASE — Emulator, Security Rules, seed

Kế hoạch: [PLAN-2026-12 §2–§5](../../docs/agent/PLAN-2026-12.md). Chạy sau M1-CATALOG, song song với M1-RULES. Người làm: DeepSeek (code), Haiku (test rules). Vòng sửa: 0/2.

## Phạm vi ghi

`firebase.json`, `.firebaserc.example`, `firebase/` (mới: rules, index, seed, script), `package.json` gốc (devDependencies và script), `.gitignore` (log emulator), `tasks/M1-FIREBASE/`.

## Môi trường đã có

- Node 24, Java 25, `firebase-tools` 15.40 cài global.
- Không đăng nhập Firebase, không tạo project thật.
- Project ID cho emulator: `demo-smtf`. Tiền tố `demo-` khiến emulator không gọi ra mạng.

## Việc

1. `firebase.json`: emulator Auth 9099, Firestore 8080, Database 9000, UI tắt mặc định (bật bằng cờ). Trỏ `firestore.rules`, `firestore.indexes.json`, `database.rules.json` trong `firebase/`.
2. **Firestore rules** theo PLAN §4.2:
   - client chỉ đọc dữ liệu được phép theo vai trò (custom claim `role`);
   - công dân chỉ đọc vi phạm thuộc biển đã liên kết và hồ sơ của chính mình;
   - client KHÔNG được ghi trường `status`, `points`, `payments`, `officers`;
   - công dân tạo được `complaints` của mình;
   - `sessions/{uid}` chỉ chủ phiên đọc/ghi, có giới hạn kích thước;
   - `events` chỉ đọc.
3. **RTDB rules** theo PLAN §4.3:
   - `live/*`: mọi người đã đăng nhập (kể cả anonymous) được đọc; chỉ người giữ `station/lease` được ghi;
   - `commands/*`: client không ghi; ghi qua Function, trạm chỉ cập nhật trạng thái ack;
   - `station/lease`: chỉ được ghi khi lease trống hoặc đã hết hạn (`now > expires_at`), hoặc người giữ hiện tại gia hạn.
4. `firestore.indexes.json` cho các truy vấn bộ đếm và danh sách.
5. `firebase/seed.mjs`: dùng `firebase-admin`, nạp dữ liệu từ `shared/catalog` và bộ dữ liệu mẫu (hồ sơ công dân mẫu, vi phạm mẫu ở nhiều trạng thái, cán bộ mẫu kèm claim). Ghi đè theo `catalog version`, không dùng kiểu "insert or ignore". Chỉ chạy khi có biến `FIRESTORE_EMULATOR_HOST`; từ chối chạy khi không ở emulator.
6. **Scripts trong `package.json` gốc:**
   - `emu`: `firebase emulators:start --project demo-smtf`;
   - `emu:seed`;
   - `emu:test`: `firebase emulators:exec --project demo-smtf "node --test firebase/test/*.test.mjs"`.
   Thêm devDependencies `firebase-admin`, `@firebase/rules-unit-testing`, `firebase` (phiên bản ổn định mới nhất trên npm), cài bằng `npm install`, commit `package-lock.json`.
7. **Lượt Haiku:** `firebase/test/rules.test.mjs` dùng `@firebase/rules-unit-testing`, gồm các ca:
   - công dân không đổi được `status`;
   - công dân không đọc được vi phạm của biển khác;
   - anonymous ghi `sessions/{uid}` của mình được, của người khác thì không;
   - tab không giữ lease không ghi được `live/`;
   - lease hết hạn thì tab khác chiếm được.
   Có thêm `firebase/test/seed.test.mjs`: seed hai lần cho kết quả giống nhau; đổi catalog version thì ghi đè.

## Nghiệm thu

- `npm run emu:test` xanh.
- `npm run emu` lên trong dưới 30 giây và seed chạy được.
- Commit cục bộ: `Firebase Emulator, Security Rules và seed từ catalog (M1-FIREBASE)`.
