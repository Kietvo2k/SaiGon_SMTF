# M4-MODEL-SLOT — Khe cắm mô hình nhận diện

Kế hoạch: [PLAN-2026-12 §8](../../docs/agent/PLAN-2026-12.md), đặc tả v2 `AI-01`, `INTEG-01`. Người làm: DeepSeek (code), Haiku (test). Nhánh `plan12/m4-model-slot`. Vòng sửa: 0/2.

## Hiện trạng

Repo chưa có ONNX. Perception hiện tại là bản mô phỏng có quy luật (`outputs/hcmc-poc/violation-perception-32.js`).

## Phạm vi ghi

`models/` (mới), `shared/ai/` (mới), `scripts/model/` (mới), `package.json` gốc (chỉ thêm script và devDependency `onnxruntime-web`, `onnxruntime-node`), `tasks/M4-MODEL-SLOT/`.

**Không** tạo `shared/package.json`, vì lát M1-CATALOG đang tạo tệp đó. **Không** sửa `outputs/`. Việc nối khe vào camera 3D và web làm ở M3 hoặc M2-STATION.

## Việc

1. `models/README.md`: cách thả một mô hình vào.
   - Cấu trúc `models/<tên>/model.onnx` + `manifest.json`.
   - Schema manifest: `name`, `version`, `task` (`detect`), `input` (w, h, layout, chuẩn hoá, letterbox), `classes` (ánh xạ sang mã loại xe trong catalog), `output` (định dạng YOLOX / YOLOv8 / YOLO11), `sha256`, `license`, `source`, `trainedBy`.
   - `models/manifest.schema.json`.
   - `models/<tên>/model.onnx` không commit vào git thường; ghi `.gitattributes` LFS cho `models/**/*.onnx`.
2. `models/yolox-nano/manifest.json`: mặc định theo AI-01.
   - SHA-256 `c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d`, 416×416, giấy phép Apache-2.0.
   - **KHÔNG tự tải tệp `.onnx`.** Người dùng sẽ duyệt việc tải ở buổi sáng. Thêm `scripts/model/fetch-yolox.mjs` để tải từ release chính thức và kiểm SHA, nhưng không chạy nó.
3. `shared/ai/detector.ts`: interface `Detector` với `load(manifest, bytes)`, `detect(imageData, { frameId })` trả các hộp toạ độ chuẩn hoá trong ảnh gốc, kèm `label`, `score`, `frameId` và thời gian xử lý.
   - Hậu xử lý thuần TS: decode YOLOX và YOLOv8/11, NMS, bỏ letterbox. Test được trong Node mà không cần mô hình thật.
   - Bản chạy ONNX Runtime Web trong Web Worker (WASM) ở `shared/ai/onnx-worker.ts`.
   - Mỗi lúc chỉ một inference; khung mới tới thì bỏ khung cũ.
   - Trạng thái lỗi rõ ràng: thiếu mô hình, timeout, lỗi worker, 0 phát hiện.
4. `scripts/model/eval.mjs` (`npm run model:eval <tên>`): chạy `onnxruntime-node` trên bộ ground truth `models/gt/` (ảnh + nhãn JSON), in mAP@0.5, precision, recall, thời gian trung bình.
   - Thiếu `model.onnx` thì in "chưa có mô hình, xem models/README.md" và thoát mã 2, không lỗi khó hiểu.
   - Có `--compare <tên khác>` để so hai mô hình.
5. `models/gt/README.md`: quy ước bộ ground truth độc lập, gồm các ca có xe, khung trống, xe sát biên, ánh sáng khác, ảnh crop/letterbox. Chưa cần ảnh thật; thêm 2–3 ảnh tổng hợp nhỏ (< 50 KB) sinh bằng script để test pipeline.
6. **Lượt Haiku:** test Node cho decode, NMS, letterbox, xử lý manifest sai, thiếu mô hình; `eval.mjs` chạy được với thư mục rỗng và báo đúng.

## Nghiệm thu

- `node --test shared/ai/*.test.mjs scripts/model/*.test.mjs` xanh.
- `npm run model:eval yolox-nano` in đúng thông báo thiếu mô hình.
- Commit cục bộ: `Khe cắm mô hình ONNX, manifest và bộ đánh giá (M4-MODEL-SLOT)`.
