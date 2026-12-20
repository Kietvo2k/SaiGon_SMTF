# M4-AI-CODE — Nhận diện bằng code là mặc định khi chưa có mô hình Nhóm B

Đặc tả: [PUBLIC-DEMO-SPEC `AI-01`](../../docs/agent/PUBLIC-DEMO-SPEC.md), [PLAN-2026-12 §8](../../docs/agent/PLAN-2026-12.md). Lát nhỏ sau M5-GATE (AI-01 FAIL vì thiếu `models/yolox-nano/model.onnx`). Người làm: Haiku. Vòng sửa: 0/2.

## Quyết định của chủ repo (ngày 20/12/2026)

- Mô hình YOLO do Nhóm B (bạn chủ repo) train và thả vào khe `models/<tên>/`. Nhóm A **không** tải YOLOX về.
- Trong lúc chờ, nhận diện vật thể trên web 3D dùng **bản code**: đọc trực tiếp xe, biển số và vị trí từ cảnh hoặc sim (ground truth của cảnh). Bản này là mặc định và chạy không cần mô hình.

## Phạm vi ghi

- `docs/agent/DECISIONS.md` (thêm quyết định trên).
- `docs/agent/PUBLIC-DEMO-SPEC.md` (mục AI-01: thêm "bản code là mặc định; mô hình ONNX là tuỳ chọn khi Nhóm B thả vào khe").
- `docs/INTEGRATION.md`, `models/README.md` (một câu về trạng thái chờ).
- `scripts/hardtest/release/AI-01.test.mjs`.
- `tasks/M4-AI-CODE/`.

**Không** sửa mã sản phẩm. Nếu bản code chưa có đường chọn rõ ràng thì ghi vào STATUS.

## Việc

1. Tìm bản nhận diện bằng code hiện có (`outputs/hcmc-poc/violation-perception-32.js` và các tệp liên quan) cùng cơ chế chọn detector (`shared/ai`, worker ONNX của M4-MODEL-SLOT). Ghi vào STATUS: đường chọn detector, mặc định hiện tại, cờ hoặc tham số đổi sang ONNX.
2. Sửa test AI-01:
   - khe `models/` không có `.onnx` thì phần mô hình là `BLOCKED` với lý do "chờ mô hình Nhóm B", **không** `FAIL`;
   - phần bản code vẫn kiểm thật: detector mặc định là bản code, chạy trên cảnh mẫu cho ra phát hiện có biển số và vị trí, không gọi mạng;
   - giữ ca lỗi có kiểm soát (meta), ví dụ manifest hỏng thì đỏ.
3. Cập nhật tài liệu theo quyết định; chạy `npm run check:docs`.
4. Chạy `node --test scripts/hardtest/release/AI-01.test.mjs` và ghi kết quả.

## Nghiệm thu

- AI-01 không còn `FAIL` vì thiếu tệp; phần bản code PASS; check-docs xanh.
- Commit cục bộ: `Nhận diện bằng code là mặc định, mô hình Nhóm B tuỳ chọn (M4-AI-CODE)`.
