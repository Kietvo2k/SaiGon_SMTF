# M3-ROUTES — Ba route còn thiếu sau M3-WIRE

Kế hoạch: [PLAN-2026-12 §5, §7](../../docs/agent/PLAN-2026-12.md). Lát nối tiếp M3-WIRE. Người làm: Sonnet, vừa làm vừa dùng thật trên trình duyệt. Vòng sửa: 0/2.

## Vấn đề

Sau M3-WIRE, web báo `NOT_SUPPORTED` ở ba chỗ vì máy chủ chưa có route (xem `tasks/M3-WIRE/STATUS.md` mục "Rủi ro"):

1. **Công dân gắn hoặc bỏ gắn biển số:** `src/data/citizen-firebase.ts` dòng khoảng 232, `canManagePlates:false`.
2. **Admin từ chối đơn đăng ký cán bộ:** `src/data/officer-firebase.ts` dòng khoảng 448. Hiện chỉ có `/api/officers/:uid/approve`.
3. **Người dân tự đăng ký tài khoản:** hiện chỉ đăng nhập được bằng tài khoản mẫu của emulator.

## Phạm vi ghi

- `server/routes/`, `server/router.ts`, `server/test/`.
- `firebase/firestore.rules`, `firebase/test/`: chỉ khi thật cần, kèm test.
- `outputs/smart-traffic/web/src/data/citizen-firebase.ts`, `officer-firebase.ts`, `wire.test.ts`, các adapter hoặc test liên quan trong `src/data/`.
- `outputs/smart-traffic/web/src/i18n/messages.ts`: chỉ sửa hoặc bỏ khoá `*.NOT_SUPPORTED`, và thêm khoá mới cho đăng ký hoặc từ chối.
- Component đăng nhập, tài khoản và duyệt cán bộ trong `outputs/smart-traffic/web/src/routes/` khi cần nút hoặc form.
- `tasks/M3-ROUTES/`.

**Không** sửa:
- `src/data/traffic.ts`, `src/shared/map/`, `src/routes/citizen/map/`: lát M3-MAP-LIVE đang chạy song song.
- `shared/`, `outputs/hcmc-poc/`.

## Việc

1. **Route.** Viết theo mẫu `server/routes/officers.ts`: xác thực Bearer, kiểm vai trò bằng claim, ghi Firestore trong transaction, ghi sự kiện. Mã lỗi theo hợp đồng `docs/agent/CONTRACT-PUBLIC-DEMO.md`.
   - **Gắn biển:** `POST /api/citizens/plates` body `{ plate }`.
     - Chuẩn hoá biển theo hàm sẵn có. Tìm trong `shared/rules`; không có thì viết trong route, không chép hằng số ra ngoài `shared/catalog`.
     - Một biển chỉ thuộc một chủ: biển đã có chủ khác thì trả 409.
     - Giới hạn số biển mỗi người: lấy từ catalog nếu có, không có thì 5 và ghi vào STATUS.
   - **Bỏ gắn biển:** `DELETE /api/citizens/plates/:plate`. Chỉ chủ của biển được bỏ gắn.
   - **Từ chối đơn cán bộ:** `POST /api/officers/:uid/reject` body `{ reason }`.
     - Chỉ admin được gọi; đơn phải đang `pending`.
     - Đổi đơn thành `rejected`, không cấp claim.
     - Ghi sự kiện `officer.rejected`.
   - **Tự đăng ký:**
     - Web tạo người dùng bằng Firebase Auth email và mật khẩu (emulator), sau đó gọi `POST /api/citizens/register` body `{ display_name }`.
     - Route cấp claim `role=citizen` và tạo hồ sơ.
     - Người đã có vai trò khác thì trả 409. Tài khoản ẩn danh thì trả 403.
     - Web làm mới ID token để nhận claim mới.
2. **Test.**
   - `server/test` cho mỗi route: ca đúng, sai vai trò, trùng hoặc xung đột, và đầu vào sai.
   - Vitest adapter: thay các ca `NOT_SUPPORTED` trong `wire.test.ts` bằng ca gọi đúng route.
3. **Dùng thật** với `npm run dev` ở gốc (emulator, seed, API 8900, web 5173):
   - công dân gắn một biển mới rồi bỏ gắn;
   - một người dùng mới tự đăng ký, thấy trang công dân;
   - đăng ký cán bộ rồi admin từ chối, người đó không có vai trò cán bộ.
   Chụp ảnh JPG hoặc PNG dưới 300 KB vào `tasks/M3-ROUTES/shots/`. Tắt `npm run dev` khi xong.
4. **Giữ xanh:**
   - `npm run test:functions` và `npm run typecheck:api`;
   - trong `outputs/smart-traffic/web`: `tsc --noEmit`, `vitest run`, `vite build`;
   - `npm run emu:test` nếu có sửa rules.
5. **STATUS:** bảng route → test → ảnh, và ước tính số lượt đọc/ghi Firestore cho mỗi lần gọi.

## Nghiệm thu

- Ba thao tác chạy thật trên emulator; web không còn `NOT_SUPPORTED`.
- Mọi kiểm ở việc 4 xanh.
- Commit cục bộ: `Thêm route gắn biển, từ chối cán bộ, tự đăng ký (M3-ROUTES)`.
