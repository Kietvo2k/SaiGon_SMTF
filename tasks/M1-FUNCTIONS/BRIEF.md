# M1-FUNCTIONS — Vercel Function cho thao tác cần quyền

Kế hoạch: [PLAN-2026-12 §2, §4, §5](../../docs/agent/PLAN-2026-12.md). Chạy sau M1-RULES và M1-FIREBASE. Người làm: DeepSeek (code), Haiku (test). Vòng sửa: 0/2.

## Phạm vi ghi

`api/` (mới), `server/` (mới: route và tiện ích dùng chung, nằm ngoài `api/`), `scripts/dev/api-dev.mjs`, `vercel.json`, `package.json` gốc, `tasks/M1-FUNCTIONS/`. Sau khi test xanh: chuyển `outputs/smart-traffic/backend/` vào tag (xem việc 6).

## Hình dạng đã kiểm theo tài liệu Vercel (20/12/2026)

- Dự án không dùng Next: mỗi tệp trong `api/` ở gốc là một function.
- Vercel khuyên gom về **một** function dùng chuẩn web:
  ```ts
  export default { async fetch(request: Request) { … } }
  ```
  rồi định tuyến theo `pathname`, kèm rewrite `/api/(.*)` sang function đó.
- Tiện ích dùng chung đặt ngoài `api/` và import vào.
- Runtime Node.js hỗ trợ TypeScript trong `api/`.

## Việc

1. `api/index.ts`: một `fetch` handler.
   - Xác thực bằng Firebase ID token (header `Authorization: Bearer`) qua `firebase-admin`.
   - Định tuyến sang `server/routes/*.ts`.
   - `vercel.json` có rewrite `/api/(.*)` → `/api`.
2. **Route**, tất cả dùng `shared/rules` (không viết lại luật):
   - `POST /api/violations/:id/transition`: chuyển trạng thái theo vòng đời, ghi `events` với `seq` tăng bằng transaction trên một bộ đếm.
   - `POST /api/payments`: chỉ khi `notified`; tạo `payments`, chuyển `paid`.
   - `POST /api/complaints/:id/resolve`.
   - `POST /api/officers/register` và `POST /api/officers/:uid/approve`: đặt custom claim; chỉ `admin` được duyệt.
   - `POST /api/commands`: tạo `commands/{id}` trên RTDB ở trạng thái `pending`, hết hạn sau 10 giây.
   - `GET /api/cron/cleanup`: dọn `sessions/*` cũ hơn 24 giờ. Đăng ký cron hằng ngày trong `vercel.json`.
3. Ngân sách: mỗi route ghi ít document nhất có thể. Ghi ước tính đọc/ghi mỗi route vào STATUS.
4. `scripts/dev/api-dev.mjs`: server `node:http` chuyển request sang `Request` rồi gọi cùng handler, chạy trên cổng 8900. Kết hợp với emulator, đây là môi trường dev cục bộ không cần `vercel dev`. Thêm script `dev:api`, và script `dev` chạy emulator, seed, API và web cùng lúc (dùng `node:child_process`, không thêm dependency như `concurrently` nếu tránh được).
5. **Lượt Haiku:** `server/test/*.test.mjs` chạy dưới `firebase emulators:exec`:
   - mọi chuyển trạng thái hợp lệ và không hợp lệ;
   - nộp khi chưa `notified` thì bị từ chối;
   - không có token thì 401, sai vai trò thì 403;
   - `seq` tăng liên tục khi có ghi đồng thời;
   - lệnh hết hạn được đánh `expired`.
6. Khi toàn bộ test xanh:
   - gắn tag `archive/fastapi-2026-12` trên commit nền;
   - `git rm -r outputs/smart-traffic/backend` (KHÔNG xoá `.venv` trên đĩa, chỉ gỡ tệp đang theo dõi);
   - bỏ `API-REGRESSION` khỏi profile `ci` trong `scripts/hardtest/run.mjs` và thêm `RULES-TEST`, `FIREBASE-RULES`, `FUNCTIONS-TEST`;
   - cập nhật `compose.yaml` và `docker/` để chạy emulator + API dev + web thay cho FastAPI.
   Phần này được phép sửa ngoài phạm vi ghi ở trên.

## Nghiệm thu

- `npm run check` xanh, gồm 3 ID mới.
- `npm run dev` dựng đủ môi trường cục bộ.
- Commit cục bộ: `Vercel Function cho thao tác cần quyền, thay FastAPI (M1-FUNCTIONS)`.
