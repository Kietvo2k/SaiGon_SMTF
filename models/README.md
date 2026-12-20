# Khe cắm mô hình nhận diện (`models/`)

Hợp đồng khe Nhóm B theo [PLAN-2026-12 §8](../docs/agent/PLAN-2026-12.md) và đặc tả
`AI-01`, `INTEG-01` trong [PUBLIC-DEMO-SPEC](../docs/agent/PUBLIC-DEMO-SPEC.md). Mô hình mặc định
là YOLOX-Nano 416×416; mô hình khác chỉ được đặt mặc định khi thắng YOLOX-Nano trên bộ
ground truth độc lập [`models/gt/`](gt/README.md). Hiện chưa có `model.onnx` trong khe này: đó là trạng thái chờ mô hình Nhóm B, và nhận diện mặc định là bản code.

## Cấu trúc một mô hình

```
models/
  <tên>/
    model.onnx        trọng số ONNX (Git LFS, không commit vào git thường)
    manifest.json     mô tả mô hình, theo manifest.schema.json
  gt/                 bộ ground truth độc lập (ảnh PNG + nhãn JSON)
  manifest.schema.json
  .gitattributes      LFS cho models/**/*.onnx
```

Tên `<tên>` viết thường `[a-z0-9._-]` và trùng trường `name` trong manifest. Tệp `.onnx`
không commit vào git thường: [`.gitattributes`](.gitattributes) đặt `filter=lfs` cho
`models/**/*.onnx`; chạy `git lfs install` một lần trên máy trước khi thêm hoặc kéo mô hình.
Với bản public, tổng gói kể cả tệp LFS vẫn phải ≤ 80 MB (PUB-01, kiểm ở `M5-DEPLOY`).

## Manifest (`models/<tên>/manifest.json`)

Lược đồ JSON đầy đủ ở [`manifest.schema.json`](manifest.schema.json); validator thuần
TypeScript ở [`shared/ai/detector.ts`](../shared/ai/detector.ts) (`validateManifest`) kiểm cùng
các luật mà không cần thư viện schema.

| Trường | Ý nghĩa |
|---|---|
| `name` | Tên mô hình, trùng tên thư mục. |
| `version` | Phiên bản mô hình hoặc bản release gốc. |
| `task` | Chỉ nhận `detect`. |
| `input.width`, `input.height` | Kích thước đầu vào cố định (số nguyên 32–4096). |
| `input.layout` | `NCHW` hoặc `NHWC`. |
| `input.normalization` | `scale`, `mean[3]`, `std[3]`; giá trị đưa vào mô hình = `(pixel - mean[kênh]) / std[kênh] * scale`, pixel gốc 0–255 theo thứ tự RGB. |
| `input.letterbox` | `enabled` (giữ tỉ lệ và đệm viền hay kéo giãn), `padValue` (0–255 trước chuẩn hoá), `center` mặc định `true`. |
| `classes` | Mảng `{ index, name, catalog }`, `index` liền mạch từ 0. `catalog` là mã loại xe trong `shared/catalog` (`car`, `motorbike`, `bus`, `truck`) hoặc `null` nếu lớp không phải xe (bị bỏ khi lọc hộp). |
| `output.format` | `yolox` (đầu ra `[1, N, 5 + nc]`, có objectness, toạ độ lưới + offset), `yolov8` hoặc `yolo11` (không objectness, `[1, 4 + nc, N]` hoặc `[1, N, 4 + nc]`). |
| `output.strides` | Chỉ dùng cho `yolox`; mặc định `[8, 16, 32]`. |
| `output.inputName`, `output.outputName` | Tên tensor ONNX (tuỳ chọn; bỏ trống thì lấy `inputNames[0]` / `outputNames[0]`). |
| `sha256` | SHA-256 chữ thường của `model.onnx`; `model:eval` từ chối tệp không khớp. |
| `license` | Giấy phép trọng số. Mô hình Ultralytics (AGPL) phải ghi rõ ở đây. |
| `source` | URL hoặc nguồn gốc chính thức của tệp `model.onnx`. |
| `trainedBy` | Tổ chức/cá nhân và dữ liệu huấn luyện. |

Các mã ánh xạ `catalog` hiện dùng đúng tên loại xe của mô phỏng (`motorbike`, `car`, `bus`,
`truck`), sinh từ `shared/catalog` khi lát `M1-CATALOG` hoàn tất.

## Thả một mô hình mới vào

1. Tạo `models/<tên>/`, đặt `model.onnx` (qua Git LFS) và viết `manifest.json`.
2. Tính SHA-256 tệp trọng số và điền `sha256`; ghi rõ `license` (AGPL nếu là Ultralytics),
   `source`, `trainedBy`.
3. Chạy `npm run model:eval <tên>` trên [`models/gt/`](gt/README.md). Mô hình chỉ thành mặc định
   khi thắng YOLOX-Nano trên bộ này (`--compare yolox-nano` để so trực tiếp).
4. Không chép hằng số dùng chung hay ánh xạ lớp ra ngoài manifest/catalog.

## YOLOX-Nano mặc định

[`models/yolox-nano/manifest.json`](yolox-nano/manifest.json) theo `AI-01`: YOLOX-Nano ONNX
416×416 từ release `0.1.1rc0` của Megvii-BaseDetection, SHA-256
`c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d`, giấy phép Apache-2.0,
80 lớp COCO (lọc `car`, `motorcycle` → `motorbike`, `bus`, `truck`).

Tệp `models/yolox-nano/model.onnx` **không** nằm trong repo. Chủ repo duyệt việc tải rồi chạy
`npm run model:fetch` ([`scripts/model/fetch-yolox.mjs`](../scripts/model/fetch-yolox.mjs)); script
chỉ tải từ release chính thức trên GitHub, kiểm SHA-256 khớp manifest rồi mới ghi tệp.

Thiếu `model.onnx` là trạng thái bình thường của repo sạch: `npm run model:eval yolox-nano`
in `chưa có mô hình, xem models/README.md` và thoát mã 2.

## Đánh giá: `npm run model:eval`

```powershell
npm run model:eval yolox-nano
npm run model:eval <tên> --compare yolox-nano
npm run model:eval <tên> --gt <thư-mục> --models-dir <thư-mục> --conf 0.25 --iou 0.5
```

- Chạy `onnxruntime-node` (devDependency trong `package.json`) trên từng ảnh PNG trong bộ
  ground truth, in `mAP@0.5`, `Precision`, `Recall` (tại ngưỡng `--conf`) và thời gian trung bình
  mỗi ảnh. `--compare` chấm hai mô hình trên cùng bộ rồi in bảng so sánh.
- Bộ ground truth rỗng (0 ảnh) không phải lỗi: script in thông báo `0 ảnh` và thoát mã 0.
- Thiếu `manifest.json`, manifest sai hoặc thiếu `model.onnx`: in thông báo rõ và thoát mã 2.
- SHA-256 lệch manifest, lỗi ảnh/nhãn hoặc lỗi ONNX: thoát mã 1.

## Chạy trong trình duyệt

- [`shared/ai/detector.ts`](../shared/ai/detector.ts): interface `Detector` (`load(manifest, bytes)`,
  `detect(imageData, { frameId })`), tiền xử lý letterbox/chuẩn hoá, hậu xử lý thuần TS cho YOLOX
  và YOLOv8/YOLO11, NMS theo lớp, gỡ letterbox về toạ độ chuẩn hoá 0–1 trong ảnh gốc; cùng hàm
  `validateManifest` và client `createWorkerDetector`.
- [`shared/ai/onnx-worker.ts`](../shared/ai/onnx-worker.ts): Web Worker chạy ONNX Runtime Web
  bản WASM. Mỗi lúc chỉ một inference; khung mới tới khi worker đang bận thì khung chờ cũ bị bỏ
  (kết quả trả về `status: 'dropped'`).
- Kết quả `detect` gồm `{ frameId, status, detections, timingMs }`, mỗi hộp có `label` (mã
  catalog), `score`, `frameId` và `box { x, y, w, h }` chuẩn hoá trong ảnh gốc.
- Trạng thái lỗi rõ ràng bằng `DetectorError.code`: `MODEL_MISSING` (thiếu `model.onnx`/bytes),
  `TIMEOUT` (quá thời gian nạp hoặc nhận diện), `WORKER_ERROR` (lỗi/đóng worker),
  `BAD_MANIFEST`, `BAD_IMAGE`, `NOT_LOADED`. Ảnh hợp lệ không có xe là `status: 'empty'` với
  `detections: []`, không phải lỗi. Khung hợp lệ không khớp camera/frame hiện tại không được vẽ
  (xử lý ở lớp nối UI khi tích hợp).
- Tệp `.wasm` của `onnxruntime-web` phải được gói cùng bản build và tự phục vụ từ chính origin
  (PUB-01: không gọi CDN ngoài); truyền `wasmPaths` khi gọi `createWorkerDetector({ wasmPaths })`
  nếu bundler không tự chép. Việc nối khe vào camera 3D và web thuộc lát `M2-STATION`/`M3`.

## Ground truth và ảnh tổng hợp

[`models/gt/README.md`](gt/README.md) ghi quy ước nhãn. [`scripts/model/make-gt-fixtures.mjs`](../scripts/model/make-gt-fixtures.mjs)
sinh 3 ảnh tổng hợp nhỏ (< 50 KB) kèm nhãn để test pipeline eval mà không cần ảnh thật.
