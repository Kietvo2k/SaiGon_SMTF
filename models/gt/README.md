# Bộ ground truth độc lập (`models/gt/`)

Theo `AI-01` và `INTEG-01`: `npm run model:eval <tên>` chấm mô hình trên bộ này; mô hình mới chỉ
được đặt mặc định khi thắng YOLOX-Nano trên bộ này. Nhãn phải **độc lập** với đầu ra mô hình:
gắn nhãn bằng mắt hoặc nguồn đã biết trước, không chép hộp do mô hình sinh ra.

## Quy ước tệp và nhãn

Mỗi mẫu là một cặp trong `models/gt/`:

- `<tên>.png`: ảnh PNG 8-bit RGB hoặc RGBA, không interlace.
- `<tên>.json`: nhãn của ảnh đó.

```json
{
  "image": "vehicles-day.png",
  "width": 320,
  "height": 240,
  "boxes": [
    { "label": "car", "box": [0.125, 0.5, 0.375, 0.75] }
  ]
}
```

- `image`: tên tệp PNG cùng thư mục; chỉ hỗ trợ `.png`.
- `width`, `height` (tuỳ chọn): phải khớp kích thước ảnh thật; lệch là lỗi khi chấm.
- `boxes`: mảng hộp, rỗng `[]` nếu ảnh không có xe (ca trống).
  - `label`: mã loại xe trong catalog (`car`, `motorbike`, `bus`, `truck`).
  - `box`: `[x1, y1, x2, y2]` chuẩn hoá 0–1 theo ảnh gốc, `x1 < x2`, `y1 < y2`. Xe sát biên được
    phép chạm 0 hoặc 1.

Tệp `.json` khác trong thư mục đều được coi là nhãn; đừng để JSON tạm ở đây. Thư mục rỗng là
hợp lệ với `model:eval` (báo `0 ảnh`, thoát mã 0).

## Mẫu bắt buộc phải có

Bộ đầy đủ cần tối thiểu các nhóm ca sau (mỗi nhóm ít nhất một mẫu):

| Nhóm ca | Ý nghĩa |
|---|---|
| Có xe | Một hoặc nhiều xe rõ, nhiều loại nếu được. |
| Khung trống | Ảnh hợp lệ không có xe (`boxes: []`) — mô hình phải trả 0 phát hiện, không lỗi. |
| Xe sát biên | Xe nằm sát/chạm mép ảnh, kể cả bị cắt một phần. |
| Ánh sáng khác | Ban đêm, ngược sáng, độ tương phản thấp. |
| Ảnh crop/letterbox | Ảnh bị cắt hoặc có dải đệm đen trên/dưới; hộp vẫn chuẩn hoá theo ảnh thật. |

Không đưa ảnh có dữ liệu cá nhân nhận dạng được (biển số thật, người thật) vào bản public; bản
công khai dùng ảnh mẫu tĩnh hợp lệ.

## Mẫu tổng hợp hiện có

Ba ảnh dưới đây do [`scripts/model/make-gt-fixtures.mjs`](../../scripts/model/make-gt-fixtures.mjs)
sinh (mỗi ảnh < 50 KB) để test pipeline decode/letterbox/eval khi chưa có ảnh thật:

| Ảnh | Kích thước | Nhãn | Ca |
|---|---|---|---|
| `vehicles-day.png` | 320×240 | 3 hộp: `car`, `motorbike`, `bus` | Có xe, nền sáng. |
| `empty-night.png` | 256×192 | 0 hộp | Khung trống, ánh sáng tối. |
| `edge-letterbox.png` | 300×160 | 2 hộp: `car`, `motorbike` | Xe sát biên + dải đệm đen trên/dưới (letterbox). |

Sinh lại (ghi đè 3 mẫu tổng hợp):

```powershell
node scripts/model/make-gt-fixtures.mjs
```

Thêm ảnh thật vào cùng thư mục theo quy ước trên rồi chạy
`npm run model:eval yolox-nano` (xem [`models/README.md`](../README.md)).
