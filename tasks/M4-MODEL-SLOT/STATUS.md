# M4-MODEL-SLOT — Trạng thái

Nhánh: `plan12/m4-model-slot`. Ngày: 2026-12-20. Vòng sửa: 0/2. Commit cục bộ, chưa push.

## Tệp đã đổi

- `models/README.md`: cấu trúc `models/<tên>/model.onnx` + `manifest.json`, schema, cách thả mô hình mới, `model:fetch`, `model:eval`, trạng thái lỗi runtime, lưu ý `.wasm` tự phục vụ.
- `models/manifest.schema.json`: JSON Schema draft 2020-12 cho manifest (`name`, `version`, `task: detect`, `input` w/h/layout/chuẩn hoá/letterbox, `classes` ánh xạ catalog, `output` yolox/yolov8/yolo11, `sha256`, `license`, `source`, `trainedBy`).
- `models/yolox-nano/manifest.json`: mặc định theo AI-01 — SHA-256 `c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d`, 416×416, NCHW, letterbox padValue 114, đầu ra YOLOX strides 8/16/32, 80 lớp COCO ánh xạ `car`/`motorcycle`→`motorbike`/`bus`/`truck` (còn lại `null`), Apache-2.0, nguồn release `0.1.1rc0`.
- `models/.gitattributes`: LFS `**/*.onnx filter=lfs diff=lfs merge=lfs -text` cho mọi tệp `.onnx` dưới `models/` (đã kiểm `git check-attr` cho `models/yolox-nano/model.onnx`).
- `models/gt/README.md`: quy ước bộ ground truth độc lập (ảnh PNG + nhãn JSON chuẩn hoá), các nhóm ca bắt buộc (có xe, trống, sát biên, ánh sáng khác, crop/letterbox), mô tả 3 ảnh tổng hợp.
- `models/gt/{vehicles-day,empty-night,edge-letterbox}.{png,json}`: 3 ảnh tổng hợp nhỏ (922/463/554 byte, < 50 KB) — vòng qua biên + đệm đen, 0 hộp, xe sát biên; nhãn độc lập theo toạ độ vẽ.
- `shared/ai/detector.ts`: interface `Detector` (`load(manifest, bytes)`, `detect(imageData, { frameId })`, `dispose()`), `DetectorError` với mã `MODEL_MISSING`/`BAD_MANIFEST`/`BAD_IMAGE`/`BAD_OUTPUT`/`NOT_LOADED`/`TIMEOUT`/`WORKER_ERROR`; `validateManifest`/`assertValidManifest`; `computeInputTransform`/`unletterboxBox`; `decodeYolox`/`decodeYoloV8` (YOLOv8/YOLO11 chấp nhận cả kênh-trước và hàng-trước); `iou`/`nms` theo lớp; `postProcess` lọc catalog, NMS, gỡ letterbox về toạ độ chuẩn hoá ảnh gốc, gắn `frameId`; `preprocessImage` (letterbox + chuẩn hoá, NCHW/NHWC); `createWorkerDetector` — mỗi lúc một inference, khung mới trả khung cũ `status: 'dropped'`, 0 phát hiện là `status: 'empty'`, timeout/lỗi worker/thiếu bytes rõ ràng.
- `shared/ai/onnx-worker.ts`: Web Worker chạy ONNX Runtime Web bản WASM (dynamic import `onnxruntime-web`), tiền xử lý + chạy session + hậu xử lý, hàng đợi chỉ giữ khung mới nhất khi đang bận, `wasmPaths`/`numThreads` truyền qua lúc nạp.
- `scripts/model/eval.mjs`: CLI `model:eval <tên>` dùng `onnxruntime-node` (chỉ nạp khi có ảnh GT), đọc `models/gt/` (PNG + JSON), in mAP@0.5, Precision, Recall, thời gian trung bình; `--compare <tên khác>`; thiếu `model.onnx` in `chưa có mô hình, xem models/README.md` thoát mã 2; thiếu/sai manifest mã 2; SHA lệch mã 1; GT rỗng báo `0 ảnh` thoát mã 0.
- `scripts/model/metrics.mjs`: khớp theo lớp, AP nội suy mọi điểm, mAP/precision/recall thuần JS.
- `scripts/model/png.mjs`: đọc/ghi PNG 8-bit RGB/RGBA không dependency (zlib sẵn có) cho GT và eval.
- `scripts/model/make-gt-fixtures.mjs`: sinh 3 ảnh tổng hợp + nhãn JSON vào `models/gt/` (tái tạo byte giống hệt).
- `scripts/model/fetch-yolox.mjs`: tải `yolox_nano.onnx` từ release chính thức GitHub Megvii-BaseDetection, chỉ chấp nhận nguồn `https://github.com/Megvii-BaseDetection/YOLOX/releases/`, kiểm SHA-256 khớp manifest trước khi ghi; **không chạy** theo brief.
- `shared/ai/detector.test.mjs`, `scripts/model/eval.test.mjs`, `scripts/model/metrics.test.mjs`: 36 test Node (decode, NMS, letterbox, preprocess, manifest sai, client worker, eval CLI, GT mẫu, metrics, PNG).
- `package.json`: thêm script `model:eval`, `model:fetch`, `model:gt` và devDependency `onnxruntime-node` 1.31.1, `onnxruntime-web` 1.31.1.
- `tasks/M4-MODEL-SLOT/brief.json`: tạo từ `tasks/_template/brief.json` (`baseSha: 4b7ac8d5f4e6ff4c4ceb5152b0d5a063c19ae342`, `round: 0`).
- `tasks/M4-MODEL-SLOT/STATUS.md`: tệp này.

Không chạy `fetch-yolox.mjs`, không tải `.onnx` hay dữ liệu lớn. Không sửa `outputs/`, không tạo `shared/package.json`.

## Quyết định

- LFS đặt ở `models/.gitattributes` (phạm vi ghi không gồm `.gitattributes` gốc); mẫu `**/*.onnx` tính tương đối theo thư mục chứa tệp nên phủ `models/**/*.onnx`, đã xác nhận bằng `git check-attr`.
- Không tạo `shared/package.json`; `detector.ts` chạy trực tiếp trên Node 24 bằng type stripping. Script npm `model:eval` thêm `--disable-warning=MODULE_TYPELESS_PACKAGE_JSON` để gọn đầu ra; gọi `node scripts/model/eval.mjs` trực tiếp vẫn chạy (chỉ có cảnh báo loại module).
- Công thức chuẩn hoá chốt trong schema/README/code: `(pixel - mean[kênh]) / std[kênh] * scale`, pixel RGB 0–255; YOLOX-Nano scale 1, mean 0, std 1.
- YOLOX decode theo `demo_postprocess` chính thức: lưới strides 8/16/32 (ô ngoài theo hàng, trong theo cột), `cx=(x+gx)*stride`, `cy=(y+gy)*stride`, `w=exp(w)*stride`, `h=exp(h)*stride`, điểm = `objectness * lớp tốt nhất`; YOLOv8/YOLO11 không objectness, tự nhận bố cục `[1, 4+nc, N]` hay `[1, N, 4+nc]`.
- Kết quả `detect`: `{ frameId, status: 'ok' | 'empty' | 'dropped', detections, timingMs }`, hộp `{ label, score, frameId, box: { x, y, w, h } }` chuẩn hoá 0–1 trong ảnh gốc; khung cũ bị bỏ trả `status: 'dropped'` (không ném lỗi), ảnh hợp lệ 0 hộp là `status: 'empty'`.
- `model:eval` chỉ hỗ trợ ảnh PNG 8-bit RGB/RGBA (không cần thư viện ảnh ngoài); nhãn JSON theo một ảnh: `{ image, width?, height?, boxes: [{ label, box: [x1,y1,x2,y2] }] }`, toạ độ chuẩn hoá 0–1. Thư mục GT rỗng là hợp lệ (mã 0), thiếu `model.onnx`/manifest hoặc manifest sai là mã 2, SHA lệch/lỗi khác là mã 1.
- Không chạy `npm run check` đầy đủ: profile `ci` gọi WEB-TYPECHECK/WEB-TEST/WEB-BUILD và API-REGRESSION cần cài `node_modules` web/pytest không có trong worktree này (ngoài phạm vi lát), và SIM-REGRESSION rất nặng khi nhiều agent chạy song song. Đã chạy `npm run check:docs`, toàn bộ test của lát và đúng test hash 31A `sim-state-32.test.mjs` một lần.
- `npm install --no-package-lock` cài 2 devDependency vào `node_modules/` gốc (không tạo `package-lock.json`); `node_modules/` được ignore cục bộ qua `.git/info/exclude` (không commit).

## Kết quả lệnh kiểm

- `npm run agent:start M4-MODEL-SLOT`: in `READY M4-MODEL-SLOT · mã yêu cầu: M4-MODEL-SLOT · ...`, biên nhận `b95bc11e0f71c11d3e779f04608a298abcabce03bae0154b0ce8075b765da8ad`.
- `npm run check:docs`: `check-docs: 59 tệp .md, 135 link tương đối, 0 lỗi.`
- `node --test shared/ai/*.test.mjs scripts/model/*.test.mjs` (đúng lệnh nghiệm thu brief): `tests 36`, `pass 36`, `fail 0`, `cancelled 0`, `skipped 0`, EXIT=0.
- `npm run model:eval yolox-nano`: in `Mô hình yolox-nano: chưa có mô hình, xem models/README.md (thiếu models/yolox-nano/model.onnx).`, thoát mã 2.
- `npm install --no-package-lock` (devDependency `onnxruntime-node@1.31.1`, `onnxruntime-web@1.31.1`): `added 34 packages`, exit 0; `import('onnxruntime-node')` xác nhận `InferenceSession.create` là hàm; `onnx-worker.ts` nạp được trong Node (chỉ đăng ký handler).
- `node --test outputs/hcmc-poc/test/sim-state-32.test.mjs` (một lần): `tests 5`, `pass 5`, `fail 0`; có ca `hash cổ điển 31A không đổi (không truyền gì, sau 300 bước): c05ce91e`.
- `git check-attr filter diff merge -- models/yolox-nano/model.onnx`: cả ba đều `lfs`; `models/yolox-nano/model.onnx` không tồn tại trong repo.

## Trạng thái

`ready` — đủ khe mô hình (manifest/schema/LFS/README), worker ONNX Runtime Web WASM + hậu xử lý thuần TS có test, `model:eval` có `--compare`, GT tổng hợp + quy ước, script tải YOLOX-Nano chưa chạy.

## Rủi ro và giới hạn còn lại

- Chưa chạy inference YOLOX-Nano thật vì không tải `.onnx` theo brief; nhánh chạy session ONNX thật trong `model:eval` và `onnx-worker.ts` sẽ được kiểm khi chủ repo duyệt tải (`npm run model:fetch`) và chạy `npm run model:eval yolox-nano`. API `ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] })` của onnxruntime-web 1.31.1 và `{ executionProviders: ['cpu'] }` của onnxruntime-node cần được xác nhận lần chạy thật đó.
- `onnx-worker.ts` chưa được nạp trong trình duyệt/Web Worker thật (lát này không nối vào UI; việc nối camera 3D/web thuộc M2-STATION/M3). Khi tích hợp cần chép tài nguyên `.wasm` của `onnxruntime-web` vào gói tĩnh và truyền `wasmPaths` (PUB-01 cấm CDN ngoài).
- Gói `onnxruntime-node` cài bằng `npm install` bị npm chặn postinstall script (`install-scripts`), nhưng thư mục `bin/napi-v6` có sẵn nên `import()` chạy; nếu môi trường khác thiếu binary thì cần `npm install-scripts approve onnxruntime-node` — lỗi sẽ hiện rõ trong thông báo `model:eval`.
- 3 ảnh GT tổng hợp chỉ để test pipeline; bộ GT thật (ảnh có xe, đêm, crop/letterbox thực tế) còn cần bổ sung trước khi dùng để chọn mô hình mặc định.
