# Adapter tích hợp Nhóm B

Thư mục này chứa adapter thật cho bốn cổng trong `shared/ports/`: `RouteProvider`, `PaymentQR`, `Notifier`, `Assistant`. Bản public mặc định chỉ dùng bản cục bộ; adapter ở đây chỉ chạy khi được bật bằng biến môi trường ở phía Vercel Function.

Hướng dẫn đầy đủ về interface, biến môi trường, test hợp đồng và ràng buộc (bản public tắt adapter ngoài, NĐ 13, không gửi dữ liệu cá nhân thật) nằm ở [docs/INTEGRATION.md](../docs/INTEGRATION.md).

## Quy ước thư mục

Mỗi tích hợp một thư mục con:

```text
integrations/<tên>/
  index.mjs                 # export hàm dựng adapter, ví dụ createRouteAdapter(config)
  README.md                 # dịch vụ, biến môi trường, giấy phép, quota, cách bật
  <tên>.contract.test.mjs   # gọi runContractTests(adapter) từ shared/ports/*.contract.ts
```

## Mẫu nối vào registry

```js
import { resolvePorts } from '../../shared/ports/registry.ts';
import { createRouteAdapter } from './ban-do/index.mjs';

const ports = resolvePorts({
  env: process.env,
  routeGraph,
  adapters: {
    route: createRouteAdapter({ apiKey: process.env.BAN_DO_API_KEY }),
  },
});
```

- Không đặt khoá API trong mã, tệp mẫu `.env.example` hay gói tĩnh; chỉ đọc `process.env` ở mã server của Vercel Function.
- Chạy `node --test shared/ports/*.test.mjs` cho bản cục bộ và `node --test integrations/<tên>/*.test.mjs` cho adapter của bạn.
- Không sửa `shared/ports/`, `shared/catalog`, `shared/rules`, `docs/` hay mã 3D/web trong lát của Nhóm B; mở brief riêng nếu cần đổi hợp đồng.
- Đọc `models/README.md` (lát `M4-MODEL-SLOT`) trước khi thả mô hình `.onnx` vào `models/<tên>/`; không tự tải mô hình nặng khi chưa được duyệt.
