# M3-ROUTES — trạng thái

Nhánh `plan12/m3-routes`, nền `034129d`. Vòng sửa dùng: 0/2. Trạng thái: xong, chờ review.

## Route → test → ảnh

| Route | Test server (`server/test/functions.test.mjs`) | Test adapter (`wire.test.ts`) | Ảnh |
|---|---|---|---|
| `POST /api/citizens/register` `{ display_name }` | Đúng (hồ sơ, claim `citizen`, điểm 12, sự kiện), thiếu token 401, ẩn danh 403, vai trò khác 409, hồ sơ cán bộ chờ duyệt 409, đầu vào sai 422, gọi lại idempotent (không ghi đè) | gọi đúng đường dẫn và body | `03-tu-dang-ky-cong-dan.jpg` |
| `POST /api/citizens/plates` `{ plate }` | Đúng, chuẩn hoá (`51k33333` → `51K-333.33`, xe máy có dấu cách), biển đã gắn 409, biển của người khác (cả biển seed) 409, quá 5 biển 409, sai vai trò 403, ẩn danh 403, biển sai 422, hai người gắn song song chỉ một thắng, live công khai không lộ uid/biển | gọi POST chỉ với `plate`, đọc lại hồ sơ; biển sai không gọi máy chủ | `01-gan-bien.jpg` |
| `DELETE /api/citizens/plates/:plate` | Đúng, biển xe máy qua đường dẫn mã hoá `%20`, chỉ chủ biển (người khác và biển chưa gắn: 404 không lộ chủ), biển seed của người khác 404, bỏ hai lần 404, sai vai trò 403, biển sai 422, bỏ gắn xong người khác gắn được | gọi DELETE có mã hoá đường dẫn | `02-bo-gan-bien.jpg` |
| `POST /api/officers/:uid/reject` `{ reason }` | Chỉ admin (officer, commander, citizen, ẩn danh: 403), thiếu lý do hoặc quá 500 ký tự 422, không có hồ sơ 404, đã `rejected` hoặc `approved` 409, trạng thái `rejected`, không cấp claim, sự kiện `officer.rejected`, người bị từ chối không dùng được route cán bộ | gọi `/reject` kèm lý do (mặc định `DEFAULT_REJECT_REASON`) | `05-admin-tu-choi.jpg`, `04-can-bo-cho-duyet.jpg`, `06-can-bo-bi-tu-choi.jpg` |

Web không còn `NOT_SUPPORTED` (đã bỏ các khoá `citizen.error.NOT_SUPPORTED` và `officer.error.NOT_SUPPORTED`).

## Dùng thật (`npm run dev`, emulator `demo-smtf`, Browser của app)

- citizen1 (tài khoản mẫu) gắn `51K-123.45` (2/5), bỏ gắn lại (1/5).
- Người dùng mới tự đăng ký bằng email và mật khẩu: vào thẳng trang công dân, điểm 12/12, 0/5 biển.
- Đăng ký cán bộ mới (Chờ duyệt) → admin1 bấm Từ chối → tab cán bộ tự đổi sang "Đăng ký đã bị từ chối" (qua sự kiện live); token của người đó không có claim `role`.
- Phát hiện khi dùng thật: nút Từ chối bị ẩn ở chế độ Firebase (`canReject={!firebase}` trong `AdminApp.tsx`). Đã bỏ cờ này.

## Quyết định thiết kế

- Quyền sở hữu biển suy ra từ `profiles.linkedPlates` (truy vấn `array-contains` ngay trong transaction), không thêm collection chỉ mục: không đổi Rules, không cần chỉ mục mới, tính được cả biển seed. Tính duy nhất dựa vào khoá của transaction Firestore (kiểm trên emulator bằng test song song).
- Giới hạn số biển: catalog chưa có, dùng 5 (`MAX_LINKED_PLATES` trong `server/routes/citizens.ts`, khớp `MAX_PLATES` của adapter web).
- Điểm GPLX ban đầu hồ sơ mới: 12 (`INITIAL_LICENSE_POINTS`).
- Chuẩn hoá biển dùng `PLATE_PATTERNS` và `plateLookupCandidates` của `shared/rules`; nhập viết liền mơ hồ giữa ô tô và xe máy thì 422.
- Gắn biển không còn yêu cầu loại xe và mã đăng ký: giao diện Firebase ẩn hai trường đó (`requiresRegistrationCode: false`); bản "Dữ liệu mẫu" giữ nguyên.
- Từ chối không đụng claim; người bị từ chối đăng ký lại được sau 10 phút (cooldown của `/officers/register`) và đăng ký công dân được ngay.
- Sự kiện công khai (`citizen.registered`, `citizen.plate_linked`, `citizen.plate_unlinked`, `officer.rejected`) có `code` và `node` rỗng, không mang uid hay biển; `payload.reason` của `officer.rejected` chỉ nằm ở Firestore `events`.

## Ước tính Firestore mỗi lần gọi (đo bằng `firestoreOps` trong test)

| Route | Đọc | Ghi | Ghi chú |
|---|---|---|---|
| `citizens/register` | ≤ 6 (ước 4) | ≤ 3 (ước 3) | counter sự kiện, hồ sơ, hồ sơ cán bộ; ghi hồ sơ, lô sự kiện, counter. Gọi lại: không ghi |
| `citizens/plates` (POST) | 4 | 3 | counter ×2, hồ sơ, truy vấn chủ biển (1 tài liệu hoặc 1 phần đọc rỗng) |
| `citizens/plates/:plate` (DELETE) | 3 | 3 | counter ×2, hồ sơ |
| `officers/:uid/reject` | 3 | 3 | counter ×2, hồ sơ cán bộ |

Mỗi lần gọi thêm 1 lần gọi Function và vài thao tác RTDB (`live/events`, `live/summary`) như các route cũ. Web đọc lại hồ sơ sau gắn/bỏ gắn: tối đa 1 + số biển + 2 truy vấn đọc như `loadDashboard`.

## Kiểm

| Lệnh | Kết quả |
|---|---|
| `npm run test:functions` | 28/28 (5 test mới) |
| `npm run typecheck:api` | xanh |
| web `tsc --noEmit` | xanh |
| web `vitest run` | 132/132 |
| web `vite build --outDir <tạm>` | xanh |
| `npm run check:docs` | 0 lỗi |
| `npm run emu:test` | không chạy: không sửa `firestore.rules` |

## Rủi ro và việc còn lại

- CORS: `api/index.ts` (ngoài phạm vi) chỉ cho `GET, POST, OPTIONS`. `DELETE` bỏ gắn biển chỉ chạy khi web và `/api` cùng nguồn (proxy của `npm run dev`, Vercel). Nếu web đặt `VITE_API_BASE` sang nguồn khác thì cần thêm `DELETE` vào `access-control-allow-methods`. Đề nghị cho người giữ `api/`.
- `callApi` trong `src/lib/backend.ts` (ngoài phạm vi) chỉ nhận `GET|POST`; adapter gọi `transport.request({ method: 'DELETE' })` trực tiếp. Nên mở rộng kiểu khi có lát chạm `lib/`.
- Giao diện từ chối dùng lý do mặc định "Hồ sơ chưa đủ điều kiện duyệt"; chưa có ô nhập lý do. Route đã nhận `reason` tuỳ ý.
- Tự đăng ký: nếu `createUserWithEmailAndPassword` xong mà `POST /api/citizens/register` lỗi (503 đặt claim), tài khoản đã tồn tại không có vai trò; đăng ký lại báo "email đã có tài khoản". Hồ sơ hoặc claim chưa có thì gọi lại route với token của tài khoản đó là hoàn tất (route idempotent), nhưng web chưa có nút "thử lại".
- Cột "Gắn lúc" của biển mới trong hồ sơ vẫn lấy `createdAt` của hồ sơ vì `linkedPlates` là mảng chuỗi chưa lưu thời điểm gắn (hiển thị 01/12/2026 cho biển mới của citizen1).
- Không có chống lạm dụng riêng cho gắn/bỏ gắn (không rate limit); mỗi lần ghi một sự kiện. Cần lát hạn mức nếu mở công khai.
- Test `functions.test.mjs` xin thêm ca cho người viết test: kiểm `officer.rejected` với `payload.reason` không lọt ra `live/events` (hiện chỉ kiểm gián tiếp qua `code`/`node` rỗng), và ca e2e trình duyệt cho tự đăng ký.
