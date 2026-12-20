# M2-STATION-LINK — Nối trạm 3D vào `POST /api/station/events`

Kế hoạch: [PLAN-2026-12 §5](../../docs/agent/PLAN-2026-12.md). Nhãn `critical`. Lát nối sau khi gộp M2-STATION và M1-HARDEN. Người làm: DeepSeek. Vòng sửa: 0/2.

## Vấn đề

- Trạm (M2-STATION) gửi lô tới `/api/station/batch` (`STATION_BATCH_PATH_32` trong `transport-bridge-32.js`) với body `{ violations: [...] }`. Route này không tồn tại, nên gửi thật sẽ nhận 404 và rơi vào dead-letter.
- M1-HARDEN đã làm `POST /api/station/events`. Interface đầy đủ nằm trong `tasks/M1-HARDEN/STATUS.md` mục "Interface `POST /api/station/events` cho M2-STATION". Tóm tắt:
  - body `{ events: [ { violation: {...} } ] }`, tối đa 20 bản ghi mỗi lô;
  - cần lease trạm, không có thì trả 409 `LEASE_REQUIRED`;
  - lô sai trả 422;
  - trả 200 `{ created, skipped, first_seq, last_seq, items }`;
  - gửi lại cùng id thì idempotent.
- `vendor/transport-v2-32.js` là bundle của `shared/transport`, được sinh trước khi M1-HARDEN sửa transport.

## Phạm vi ghi

- `outputs/hcmc-poc/transport-bridge-32.js`, `station-client-32.js`, `station-queue-32.js`, `smart-app-32.js` (chỉ phần gửi lô và metrics).
- `outputs/hcmc-poc/vendor/transport-v2-32.js` (sinh lại bằng `scripts/build-transport-esm.mjs`).
- `outputs/hcmc-poc/test/station-*.test.mjs`.
- `scripts/build-transport-esm.mjs` (thêm cờ `--check` nếu chưa có).
- `tasks/M2-STATION-LINK/`.

**Không** sửa `server/`, `api/`, `shared/transport/`, `firebase/`: lát M1-QUOTA đang sửa song song.

## Việc

1. **Đổi đường dẫn và body:**
   - đường dẫn `/api/station/events`, body `{ events: [{ violation }] }` với đủ trường bắt buộc (`id`, `violation_code`, `plate`, `vehicle_class`, `occurred_at`, `node_id`, `camera_id`);
   - không gửi trường tiền.
2. **Xử lý phản hồi:**
   - 200: đánh dấu đã gửi theo `items` và `skipped`;
   - 409 `LEASE_REQUIRED`: dừng gửi, chuyển sang "Đang xem", giữ hàng đợi;
   - 422: đưa bản ghi lỗi vào dead-letter kèm lý do;
   - 5xx hoặc lỗi mạng: thử lại có backoff.
3. **Metrics:** số liệu đoạn mỗi 5 giây **không** gọi Function. Ghi thẳng RTDB `live/segments` (trạm giữ lease có quyền theo rules hiện có; nếu rules chưa cho thì ghi rõ vào STATUS để M1-QUOTA bổ sung), gộp tối đa mỗi 5 giây.
4. **Bundle:**
   - sinh lại `vendor/transport-v2-32.js` từ `shared/transport` hiện tại;
   - thêm `node scripts/build-transport-esm.mjs --check` để phát hiện bundle cũ;
   - thêm test drift gọi `--check`.
5. **Test:**
   - test queue và client với stub fetch trả 200, 409, 422 và 500;
   - test tích hợp emulator: trạm giữ lease gửi 25 vi phạm thì 2 lô, `seq` liên tục, gửi lại không trùng. Dùng cấu hình cổng riêng, có thể sao `firebase.station-test.json`; dev API cổng 8910.
   - Chạy test sim nặng (hash 31A `c05ce91e`) một lần ở cuối.

## Nghiệm thu

- Test trạm và test emulator xanh; hash 31A giữ nguyên; `--check` của bundle xanh.
- Commit cục bộ: `Trạm 3D gửi lô qua /api/station/events, metrics qua RTDB (M2-STATION-LINK)`.
