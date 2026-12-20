# M3-WIRE — Nối web 2D vào Firebase và Vercel Function mới

Kế hoạch: [PLAN-2026-12 §2, §5, §7](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Lát nối sau M1 (Function, Transport, Live) và M3 (giao diện). Người làm: Sonnet, vừa nối vừa dùng thật trên trình duyệt. Vòng sửa: 0/2.

## Vấn đề

- Web gọi `http://127.0.0.1:8900/api/v1/*`, tức API FastAPI cũ (`src/lib/api.ts`). FastAPI đã vào tag `archive/fastapi-2026-12`.
- Backend mới:
  - Vercel Function `api/index.ts` cùng `server/routes/*`, đường dẫn `/api/...` không có `v1`;
  - Firebase Emulator (Auth 9099, Firestore 8180, RTDB 9000, project `demo-smtf`) có seed: 7 người dùng có claim, cùng vi phạm mẫu;
  - `shared/transport` (`snapshot`, `subscribe`, lệnh, lease, `GET /api/live`).
- Vì vậy tra biển, cảnh báo, đăng nhập, đăng ký cán bộ và thao tác cán bộ chưa chạy thật. Adapter `src/data/citizen.ts`, `officer.ts` và `traffic.ts` đang dùng dữ liệu mẫu cục bộ hoặc API cũ.

## Phạm vi ghi

- `outputs/smart-traffic/web/src/` (adapter `src/data/*`, `src/lib/*`, phần đăng nhập, chỗ component cần đổi theo adapter).
- `outputs/smart-traffic/web/.env.example` và `vite.config.ts` (proxy `/api` khi dev).
- `server/routes/` và `server/test/`: chỉ thêm route đọc tối thiểu nếu web thật sự cần và Firestore Rules không cho đọc trực tiếp (ví dụ tra biển công khai). Mỗi route mới có test và ước tính quota trong STATUS.
- `firebase/firestore.rules` và `firebase/test/`: chỉ khi cần mở quyền đọc đúng chủ sở hữu, kèm test.
- `tasks/M3-WIRE/`.

**Không** sửa `outputs/hcmc-poc/` (M2-DECLUTTER đang chạy) hay `shared/transport/` (chỉ import). Lỗi trong transport thì ghi vào STATUS.

## Việc

1. **Cấu hình một chỗ:** `VITE_API_BASE` (mặc định cùng origin `/api`) và `VITE_FIREBASE_*`. Có `VITE_USE_EMULATOR=1` để nối emulator. Không có backend thì chuyển chế độ **mẫu cục bộ** có nhãn rõ "Dữ liệu mẫu" (giữ hành vi hiện tại để demo tĩnh vẫn chạy).
2. **Đăng nhập:** Firebase Auth.
   - Khách là ẩn danh.
   - Công dân, cán bộ và admin đăng nhập bằng tài khoản seed (email/mật khẩu trong `firebase/seed-data.mjs`, chỉ dùng trên emulator).
   - Vai trò lấy từ custom claim.
   - Mọi request gửi `Authorization: Bearer <ID token>`.
3. **Adapter:**
   - **Công dân:** hồ sơ và vi phạm của mình đọc Firestore theo rules hiện có. Nộp phạt gọi `POST /api/payments`, khiếu nại gọi route khiếu nại hiện có. Bộ đếm dùng `shared/rules`.
   - **Cán bộ:** hàng đợi đọc Firestore có `limit`. Chuyển trạng thái gọi `POST /api/violations/:id/transition`. Lệnh đèn gọi `POST /api/commands` rồi theo dõi `pending → applied/expired` qua transport.
   - **Đăng ký cán bộ → admin duyệt:** route `officers`.
   - **Người xem công khai và bản đồ:** `snapshot()` và `subscribe()` (RTDB `live/*`), không polling Firestore.
4. **Dùng thật end-to-end:**
   - Chạy `npm run dev` ở gốc repo: emulator, seed, API 8900 và web. Kiểm script hỗ trợ cổng nào; nếu cần thì chạy riêng `npm run emu`, `npm run emu:seed`, `npm run dev:api` và `vite`.
   - Đi hết các luồng:
     - khách xem cảnh báo và bản đồ;
     - công dân đăng nhập → thấy vi phạm của mình → nộp VietQR → biên lai → bộ đếm đổi;
     - khiếu nại;
     - cán bộ xác nhận một vi phạm `needs_review` → tab công dân thấy đổi trong ≤ 2 giây, không reload;
     - đăng ký cán bộ mới → admin duyệt → vai trò đổi;
     - lệnh đèn `pending → applied` (chưa có trạm thì `expired` sau 10 giây, hiển thị đúng).
   - Dùng công cụ Browser của app (`mcp__Claude_Browser__*`); khung ẩn thì chụp bằng Chrome qua CDP.
5. **Test:**
   - Vitest cho adapter dùng transport `memory` và mock fetch đúng hợp đồng route;
   - giữ xanh `tsc`, `vitest` và `build` của web, cùng `npm run test:functions` và `npm run emu:test` nếu có đổi server hoặc rules.
6. **STATUS:** bảng luồng → kết quả → ảnh; route mới (nếu có) kèm quota.

## Nghiệm thu

- Các luồng ở việc 4 chạy thật trên emulator.
- Không còn gọi `/api/v1`.
- Typecheck, test và build xanh.
- Commit cục bộ: `Nối web 2D vào Firebase và Vercel Function (M3-WIRE)`.
