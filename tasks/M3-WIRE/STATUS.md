# M3-WIRE — trạng thái

Nhánh `plan12/m3-wire`, nền `c5032bc`. Vòng sửa dùng: 0/2.

## Luồng đã chạy thật (Chrome + Firebase Emulator `demo-smtf` + Function dev)

| Luồng | Kết quả | Ảnh |
|---|---|---|
| Khách xem cảnh báo và bản đồ | Chạy; chế độ Firebase hiện dòng "Dữ liệu trực tiếp từ Firebase Emulator"; thiếu máy chủ thì rơi về dữ liệu mẫu có biểu ngữ | (kiểm bằng trang) |
| Công dân đăng nhập, xem vi phạm của mình | Chạy (citizen2: 6/12 điểm, 1 cần nộp 4.000.000 đ) | `shots/01-cong-dan-ho-so.jpg` |
| Cán bộ chỉ huy xem hàng đợi `needs_review` | Chạy (2 vi phạm seed) | `shots/02-can-bo-hang-doi.jpg` |
| Cán bộ xác nhận, tab công dân đổi không tải lại | Chạy, đo thực tế khoảng 0,3 s (nhỏ hơn 2 s) | `shots/03-cong-dan-doi-trang-thai.jpg` |
| Nộp VietQR, biên lai, bộ đếm đổi | Chạy: biên lai `citizen2_TX-…`, "Cần nộp" 1 -> 0, biên lai 1 -> 2 | `shots/04-…`, `05-cong-dan-bien-lai.jpg`, `06-…` |
| Khiếu nại | Đủ đường mã (Firestore `complaints` + route transition `appealed`), có test `wire.test.ts`; chưa chụp ảnh | — |
| Đăng ký cán bộ, admin duyệt | Qua route `/api/officers/register`, `/approve`; chạy bằng test Function, chưa chụp ảnh | — |
| Lệnh đèn `pending -> applied/expired` | Không có trạm: 409 ngay; có lease nhưng không ack: hết hạn sau 10 s; cả hai hiện đúng trên UI. Trạm giả chỉ để thử, không commit | — |

## Mã mới

- `GET /api/public/lookup?plate=` (`server/routes/public.ts`): cần token (ẩn danh được), một truy vấn `plate ==`, giới hạn 50, chỉ trả bản ghi đã xác nhận trở đi và trường công khai. Hạn mức: tối đa 50 lượt đọc Firestore và 1 lần gọi Function mỗi lần tra.
- Không đổi `firestore.rules`. Web chỉ gọi `/api/...` (không `/api/v1`); `no-legacy-api.test.ts` giữ điều này.

## Kiểm

`tsc --noEmit` xanh; `vitest run` 130/130; `vite build` xanh; `test:functions` 23/23; `typecheck:api` xanh; `check:docs` 0 lỗi. `emu:test` không chạy lại vì không đổi rules.

## Rủi ro và việc còn lại

- Chưa có route: người dân gắn/bỏ biển số (UI báo NOT_SUPPORTED, `canManagePlates:false`), cán bộ từ chối hồ sơ, người dân tự đăng ký (đăng nhập bằng tài khoản mẫu emulator).
- Danh sách vi phạm cán bộ giới hạn 100 mỗi bộ lọc, chưa có chỉ mục tổ hợp (tệp chỉ mục ngoài phạm vi).
- Seed không khởi tạo `live/summary` ở RTDB nên lần đầu có khoảng trống seq; web gọi `snapshot()` trước khi nghe để tránh chờ 2 s. Transport vẫn chờ 2 s khi có khoảng trống (ghi cho người giữ `shared/transport`).
- Đoạn `live/segments` chưa đọc (chưa rõ hình dạng); bản đồ giữ dữ liệu nhiệt tĩnh.
- Kịch bản điều khiển ánh xạ vào `signal.plan`; ngữ nghĩa payload phía trạm là giả định.
- Thông báo công dân suy ra từ trạng thái vi phạm, trạng thái đã đọc lưu localStorage.
- Gói firebase ~780 KB.
- `npm run dev` (scripts/dev/api-dev.mjs, ngoài phạm vi) đặt `VITE_API_BASE` có `/api/v1` và không bật emulator: cần `.env.local` với `VITE_USE_EMULATOR=1` (xem `.env.example`).
- Đề nghị cho người viết test: thêm ca vào `copy.test.ts` cho phép từ "demo" trong ID dự án emulator thay vì ghép chuỗi; thêm test e2e cho khiếu nại và đăng ký cán bộ.
