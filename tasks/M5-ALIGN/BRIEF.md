# M5-ALIGN — Đặc tả DOCKER-01 khớp repo

Đặc tả: [PUBLIC-DEMO-SPEC `DOCKER-01`](../../docs/agent/PUBLIC-DEMO-SPEC.md). Lát nhỏ sau M5-GATE (DOCKER-01 FAIL). Người làm: Haiku. Vòng sửa: 0/2.

## Quyết định điều phối (ngày 20/12/2026)

- **Cổng Firestore emulator là 8180, không phải 8080.** Máy dev có service hệ thống chiếm 8080, và agent không được dừng service hệ thống. Đặc tả đổi theo repo.
- **Docker là lớp bọc tuỳ chọn** (đặc tả đã ghi như vậy), đặt ở `docker/dev.Dockerfile` cùng `compose.yaml`, không có `Dockerfile` ở gốc. Test kiểm đúng các tệp này.

## Phạm vi ghi

- `docs/agent/PUBLIC-DEMO-SPEC.md` (mục DOCKER-01).
- `docs/agent/DECISIONS.md` (thêm 2 quyết định trên vào mục ngày 19–20/12/2026).
- `scripts/hardtest/release/DOCKER-01.test.mjs`.
- `tasks/M5-ALIGN/`.

## Việc

1. Đặc tả DOCKER-01: đổi Firestore 8080 thành 8180, nêu lý do ngắn; ghi rõ đường dẫn `docker/dev.Dockerfile` và `compose.yaml`.
2. Test DOCKER-01:
   - kiểm `docker/dev.Dockerfile` và `compose.yaml` tồn tại;
   - compose không còn FastAPI hay SQLite;
   - cổng trong `firebase.json` khớp đặc tả.

   Phần smoke container thật vẫn để `BLOCKED` nếu không có Docker trên máy, kèm lệnh tái hiện. Test phải có ca lỗi có kiểm soát (ví dụ đặc tả và `firebase.json` lệch cổng thì đỏ).
3. Chạy `npm run check:docs` và `node --test scripts/hardtest/release/DOCKER-01.test.mjs`.

## Nghiệm thu

- check-docs xanh; DOCKER-01 phần tĩnh PASS.
- Commit cục bộ: `Đặc tả DOCKER-01 khớp repo: cổng 8180, docker/dev.Dockerfile (M5-ALIGN)`.
