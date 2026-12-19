# M2-STATION — Trạm 3D nói chuyện qua TrafficTransport

Kế hoạch: [PLAN-2026-12 §5, §9 M2, §10](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Chạy sau M1-TRANSPORT và M1-FUNCTIONS. Người làm: DeepSeek (code), Haiku (test), Sonnet (review). Vòng sửa: 0/2.

## Phạm vi ghi

- `outputs/hcmc-poc/station-client-32.js`, `smart-app-32.js`, `station-queue-32.js`.
- `outputs/hcmc-poc/transport-bridge-32.js` (mới): cầu nối từ trang không bundler sang `shared/transport`. Dùng bản build ESM sinh bằng script, hoặc import trực tiếp qua importmap; ghi cách chọn vào STATUS.
- `scripts/build-transport-esm.mjs` (nếu cần bundle cho 3D).
- `tasks/M2-STATION/`.

**Không** sửa `shared/transport/` (M1-TRANSPORT) hay `api/` (M1-FUNCTIONS). Nếu thiếu API thì ghi vào STATUS.

## Việc

1. **Bỏ nguồn lệch** (PLAN §10):
   - `STATION_LOGIN_32` và tài khoản trạm hardcode → đăng nhập trạm bằng Firebase Auth (emulator) với vai trò `station`;
   - `DEFAULT_API_32` → cấu hình một chỗ;
   - `VMS_IDS`, `RESTRICTED_NODE_IDS_32`, `BLOCK_HX_NODE_32`, `SCENARIO_PLATES_32` → đọc từ `catalog-gen.js` hoặc `shared/rules`;
   - trạm không còn đọc JSON từ `outputs/smart-traffic/backend/`. Seed camera và `node_map` lấy từ catalog.
2. **Gom lô ghi:** vi phạm và số liệu đoạn gửi theo lô (tối đa mỗi 2 giây hoặc 20 bản ghi), qua `request` của transport. Tôn trọng ngân sách PLAN §3.
3. **Lệnh và ack:** trạm nghe `commands`, áp dụng (ví dụ đổi pha đèn), rồi ack `applied` hoặc `rejected`. Lệnh quá 10 giây bỏ qua.
4. **Lease:** chỉ tab giữ lease mới ghi. Tab thứ hai hiển thị "Đang xem" (chỉ đọc). Giải phóng lease khi `pagehide`.
5. **Chế độ không mạng:** không có emulator hoặc API thì trạm vẫn chạy sim cục bộ bằng bản `memory` của transport, có nhãn "Ngoại tuyến".
6. **Lượt Haiku:**
   - test Node cho `station-queue-32.js`: gom lô, thử lại, không trùng;
   - test tích hợp trên emulator: cán bộ gửi lệnh thì UI đi `pending → applied`;
   - test ngân sách: 30 phút trạm chạy, số lượt ghi nằm trong ngân sách;
   - chạy `SIM-REGRESSION` (hash 31A `c05ce91e`).

## Nghiệm thu

- `npm run check` xanh; hash 31A giữ nguyên.
- `grep` không còn tài khoản hardcode hay hằng số ở PLAN §10 trong 3 tệp trên.
- Commit cục bộ: `Trạm 3D dùng TrafficTransport, gom lô ghi, ack lệnh, lease (M2-STATION)`.
