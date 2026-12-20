# M5-ALIGN · trạng thái

- Vai trò: docs (Haiku, theo chỉ dẫn điều phối). Nhánh `plan12/m5-align`.
- Mã yêu cầu: `M5-GATE` (PLAN-2026-12 không có mã `M5-ALIGN`, dùng `M5-GATE` theo chỉ dẫn; không sửa PLAN).
- Base SHA: `98107492f28d395385f79c71bfd35cf91b668fc3`.
- Brief: `tasks/M5-ALIGN/brief.json` (sha256 `7c132ca2a9d55abae6ea103f8b10b1816ac38d1cb1be0d339b2b58686512ab9d`).
- Biên nhận preflight: `061186baec08862ad88921b4fd5fca9aec753cbc6dab92c7c0ccdbe7a2e3ae68`.
- Spec: `plan-2026-12`. Hash 31A `c05ce91e` không chạy lại: lát chỉ sửa docs và test tĩnh, không đụng mã sim.

## Vòng

- Vòng 0 (kiểm đầu tiên): `node --test scripts/hardtest/release/DOCKER-01.test.mjs` đỏ, đúng như brief dự đoán: `cổng firestore 8180 ≠ 8080` và thiếu `Dockerfile` ở gốc.
- Vòng 1 (sửa): đổi đặc tả và test, kiểm lại xanh. Còn dư 1 vòng.

## Tệp đã đổi

- `docs/agent/PUBLIC-DEMO-SPEC.md`: mục DOCKER-01 đổi Firestore 8080 → 8180, nêu lý do ngắn, ghi `docker/dev.Dockerfile` và `compose.yaml`.
- `docs/agent/DECISIONS.md`: thêm mục "Bổ sung ngày 20/12/2026 (M5-ALIGN)" với 2 quyết định (cổng 8180; Docker đặt ở `docker/dev.Dockerfile`).
- `scripts/hardtest/release/DOCKER-01.test.mjs`: cổng Firestore 8180; kiểm `docker/dev.Dockerfile` và `compose.yaml`; compose không chạy FastAPI/SQLite; hai ca META có chủ đích (Firestore 8080 bị bắt; thiếu Dockerfile và compose có FastAPI bị bắt).
- `tasks/M5-ALIGN/brief.json` (mới) và `tasks/M5-ALIGN/STATUS.md`.

## Quyết định

- Chỉ kiểm dòng cấu hình của compose, bỏ dòng comment. Lý do: `compose.yaml` có comment "thay FastAPI" làm test đỏ giả. `compose.yaml` không nằm trong phạm vi ghi của brief nên không sửa tệp đó.
- Mục "ngày 19–20/12/2026" trong brief không tồn tại trong DECISIONS.md. Thêm tiểu mục "Bổ sung ngày 20/12/2026" dưới mục 19/12.
- Brief.json dùng mã `M5-GATE`, `requiredReads` thêm `tasks/M5-ALIGN/BRIEF.md`.

## Kết quả lệnh kiểm

- `npm run check:docs`: `check-docs: 101 tệp .md, 159 link tương đối, 0 lỗi.` (exit 0)
- `node --test scripts/hardtest/release/DOCKER-01.test.mjs`: `tests 3 · pass 3 · fail 0` (exit 0)
- Smoke container thật: **BLOCKED**. Docker CLI 29.7.2 có, nhưng daemon không chạy (`open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`). Lệnh tái hiện khi có Docker: `docker compose up -d --build`, rồi `docker compose stop && docker compose start`, kiểm volume giữ dữ liệu và `curl http://127.0.0.1:8900/api/health`.

## Không làm

- Không chạy `npm run check` đầy đủ và không chạy test sim 3D (brief không yêu cầu).
- Không build image Docker (cài Java, npm ci nặng; ngoài acceptance tĩnh).
