# Hướng dẫn tích hợp Nhóm B

Tài liệu cho Nhóm B (Codex, Antigravity, OpenCode) nối dịch vụ ngoài và mô hình vào các khe Nhóm A chừa sẵn. Đọc kèm [AGENTS.md](../AGENTS.md) và [PLAN-2026-12](agent/PLAN-2026-12.md) mục 8. Đặc tả liên quan: `INTEG-01` trong [PUBLIC-DEMO-SPEC.md](agent/PUBLIC-DEMO-SPEC.md).

## Bốn cổng

Mã nguồn ở `shared/ports/`. Mỗi cổng có một interface và một bản cục bộ mặc định **không gọi mạng**, không đọc tệp và không dùng LLM. Bản cục bộ dùng để chạy demo, test hợp đồng và làm bản dự phòng khi tắt adapter ngoài.

### `RouteProvider` — `shared/ports/route.ts`

```ts
type RouteProvider = {
  route(request: {
    from: string;
    to: string;
    mode?: 'car' | 'motorbike' | 'bicycle' | 'walk';
    avoid?: string[]; // ID đoạn đường hoặc ID nút cần né
  }): Promise<RouteResult>;
};

type RouteResult = {
  found: boolean;
  from: string;
  to: string;
  mode: string;
  segments: Array<{ edgeId: string; from: string; to: string; distanceM: number; durationS: number; density: number }>;
  distanceM: number;
  durationS: number;
  co2Grams: number;
  reason?: 'NO_ROUTE' | 'UNKNOWN_NODE';
};
```

- Bản cục bộ: `createLocalRouteProvider(graph)` chạy Dijkstra trên đồ thị đường truyền vào dạng tham số (`{ nodes?, edges }`, không tự đọc tệp). Trọng số là `durationS × (1 + 3 × density)` nên đoạn có mật độ cao bị né dù ngắn hơn. `from === to` trả tuyến rỗng `found: true`; không có đường trả `found: false` và các số bằng 0. `avoid` nhận ID đoạn (ưu tiên) hoặc ID nút; đoạn `blocked: true` luôn bị bỏ qua.
- CO₂: `car` 120 g/km, `motorbike` 40 g/km, `bicycle` và `walk` 0 g/km.

### `PaymentQR` — `shared/ports/payment-qr.ts`

```ts
type PaymentQR = {
  create(request: {
    amount: number; // VND, số nguyên dương
    ref: string;    // nội dung chuyển khoản
    account: { bankBin: string; accountNumber: string; bankName?: string; holderName?: string };
  }): Promise<PaymentQRResult>;
};

type PaymentQRResult = {
  payload: string;        // chuỗi EMVCo/VietQR, kết thúc bằng CRC 4 ký tự hex
  crc: string;
  normalizedRef: string;
  amount: number;
  account: PaymentAccount;
  qr: { version: number; size: number; ecc: 'M'; mask: number; modules: boolean[][] };
};
```

- Bản cục bộ: `createLocalPaymentQR()` tự dựng TLV kiểu VietQR (tag 00, 01, 38 với GUID `A000000727` và dịch vụ `QRIBFTTA`, 53 = 704, 54 số tiền, 58 = VN, 62.08 nội dung, 63 CRC16-CCITT đa thức `0x1021` khởi tạo `0xFFFF`) và tự mã hoá QR byte mode mức M (phiên bản 1–15) trong `shared/ports/qr.ts`. **Không dùng package QR ngoài.**
- Số tiền 0, âm, không nguyên bị từ chối bằng `PaymentQRError` mã `INVALID_AMOUNT`.
- Nội dung `ref` được chuẩn hoá bằng `normalizeRef()`: bỏ dấu tiếng Việt (đ → D), in hoa, chỉ giữ `A–Z`, `0–9`, khoảng trắng, gộp khoảng trắng, tối đa 25 ký tự. Nội dung không còn ký tự hợp lệ bị từ chối `INVALID_REF`.
- Adapter ngoài tự gọi dịch vụ VietQR/ngân hàng nếu cần nhưng vẫn phải trả payload + ma trận QR đúng hợp đồng, hoặc bọc bản cục bộ và chỉ thay nguồn xác nhận.

### `Notifier` — `shared/ports/notifier.ts`

```ts
type Notifier = {
  send(request: {
    to: string;
    channel: string;      // 'inbox' | 'email' | 'telegram' | 'sms' | ...
    template: string;     // hỗ trợ chỗ trống {{tên_trường}} lấy từ data
    data?: Record<string, unknown>;
    key?: string;         // khoá idempotency
  }): Promise<NotificationResult>;
};
```

- Bản cục bộ: `createLocalNotifier()` ghi vào hộp thư trong ứng dụng (`inbox(to?)` để đọc lại); không gửi Telegram/email, không gọi mạng. Gửi lại cùng `key` trả cùng `id`, không thêm bản ghi (`deduplicated: true`).
- Adapter thật gửi Telegram/email phải giữ idempotent theo `key` và không gửi dữ liệu cá nhân thật ra ngoài (xem ràng buộc dưới).

### `Assistant` — `shared/ports/assistant.ts`

```ts
type Assistant = {
  ask(request: {
    question: string;
    context?: Record<string, unknown> | null; // snapshot: traffic/junctions, penalties, application
  }): Promise<{ answer: string; intent: 'traffic' | 'penalty' | 'application' | 'unknown'; grounded: boolean; sources: string[] }>;
};
```

- Bản cục bộ: `createLocalAssistant()` trả lời theo luật từ snapshot (kẹt xe, mức phạt, trạng thái hồ sơ), không dùng LLM, không gọi mạng. Câu trả lời chỉ chứa số liệu có trong `context`; thiếu dữ liệu thì `grounded: false` và không bịa số. `context` có thể để khoá trực tiếp hoặc lồng trong `context.snapshot`.
- Adapter ngoài (kể cả khi dùng mô hình ngôn ngữ) **bắt buộc** trả lời dựa trên `context` đã truyền: không bịa số ngoài snapshot, chỉ rõ `sources`, và trả `grounded: false` khi snapshot thiếu dữ liệu.

### Bộ chọn adapter — `shared/ports/registry.ts`

```ts
const ports = resolvePorts({
  env: process.env,
  routeGraph,               // đồ thị đường khu Bắc cho bản cục bộ
  adapters: { route, paymentQr, notifier, assistant }, // chỉ truyền ở phía Vercel Function
});
```

- Mặc định mọi cổng là bản cục bộ. `sources` cho biết cổng nào đang là `local`/`external`; `ignoredExternal` liệt kê cổng yêu cầu ngoài nhưng bị hạ về local do chưa bật cờ.
- Adapter ngoài chỉ bật khi `SMTF_ENABLE_EXTERNAL_ADAPTERS=true` (hoặc `1`/`yes`) **và** cổng được chọn `external`. Ở trình duyệt hoặc khi `SMTF_RUNTIME=browser|public`, cờ bị bỏ qua. Bật cờ mà thiếu adapter đăng ký thì `resolvePorts` ném `PortConfigError` mã `MISSING_EXTERNAL_ADAPTER`.
- `assertPublicDefaults(registry)` dùng ở cổng kiểm để chặn bản public bật adapter ngoài (`EXTERNAL_ENABLED_IN_PUBLIC`).

## Viết adapter trong `integrations/<tên>/`

Mỗi tích hợp một thư mục riêng, xem [integrations/README.md](../integrations/README.md). Tối thiểu:

```text
integrations/<tên>/
  index.mjs        # export create<Port>Adapter(config), trả object đúng interface
  README.md        # biến môi trường, giấy phép, chi phí/quota, cách gọi
  <tên>.contract.test.mjs  # gọi runContractTests(adapter) trên adapter thật
```

- Adapter chỉ được import từ `shared/ports/` (interface, kiểu, hàm phụ) và tệp trong thư mục của mình. Không sửa `shared/ports/`, `shared/catalog`, `shared/rules`.
- Không hardcode khoá API. Đọc khoá từ `process.env` **chỉ trong mã chạy phía Vercel Function** (server); không nhúng khoá vào mã public, gói tĩnh hay trả về client.
- Đăng ký adapter ở Function bằng cách truyền vào `resolvePorts({ adapters: { ... } })` sau khi đọc biến môi trường và kiểm tra `assertPublicDefaults` cho bản public.
- Không ghi đè dữ liệu thật ngoài phạm vi của mình; tuân Nghị định 13/2023/NĐ-CP và quy tắc dữ liệu trong `AGENTS.md`.

## Chạy test hợp đồng

Mỗi cổng có hàm `runContractTests(adapter, options?)` trong tệp `*.contract.ts` tương ứng. Hàm chạy các phép kiểm độc lập với bản cục bộ và trả `{ port, cases }`; lỗi ném ra ghi rõ tên ca.

```js
// shared/ports/*.test.mjs hoặc integrations/<tên>/*.contract.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalPaymentQR } from '../../shared/ports/payment-qr.ts';
import { runContractTests } from '../../shared/ports/payment-qr.contract.ts';

test('hợp đồng PaymentQR', async () => {
  const report = await runContractTests(createLocalPaymentQR());
  assert.ok(report.cases.length > 0);
});
```

- Kiểm bản cục bộ: `node --test shared/ports/*.test.mjs` (Node 24 chạy trực tiếp `.ts` cần cú pháp erasable, không `enum`/`namespace`).
- Với adapter của Nhóm B: tạo tệp test trong `integrations/<tên>/` gọi cùng `runContractTests(adapter, options)`. Có thể truyền `options` để đổi điểm đi/đến hoặc cặp không có đường cho vùng dữ liệu của adapter (xem `route.contract.ts`), tài khoản mẫu (`payment-qr.contract.ts`), người nhận (`notifier.contract.ts`).
- Bốn hợp đồng gồm các ca bắt buộc: tuyến tồn tại/né đoạn kẹt/né `avoid`/điểm trùng/không có đường; CRC đúng, số tiền và nội dung đúng, chuẩn hoá tiếng Việt có dấu, từ chối số tiền 0 hoặc âm; idempotent theo khoá; trả lời từ snapshot và không bịa số khi snapshot thiếu.
- Thiếu test hợp đồng cho adapter ngoài là lỗi của `INTEG-01` ở cổng kiểm.

## Biến môi trường

| Biến | Giá trị | Ý nghĩa |
|---|---|---|
| `SMTF_ENABLE_EXTERNAL_ADAPTERS` | `true` / `1` / `yes` | Cờ tổng bật adapter ngoài; mặc định tắt. Không đặt ở bản public/trình duyệt. |
| `SMTF_PORT_ROUTE` | `local` (mặc định) hoặc `external` | Chọn adapter cho `RouteProvider`. |
| `SMTF_PORT_PAYMENT_QR` | `local` hoặc `external` | Chọn adapter cho `PaymentQR`. |
| `SMTF_PORT_NOTIFIER` | `local` hoặc `external` | Chọn adapter cho `Notifier`. |
| `SMTF_PORT_ASSISTANT` | `local` hoặc `external` | Chọn adapter cho `Assistant`. |
| `SMTF_RUNTIME` | `browser` / `public` / khác | Nếu là `browser` hoặc `public`, adapter ngoài luôn tắt. |

Giá trị khác `local`/`external` gây `PortConfigError` mã `INVALID_PORT_SELECTION`. Khoá API của từng dịch vụ (ví dụ `TELEGRAM_BOT_TOKEN`, khoá bản đồ) do adapter trong `integrations/<tên>/` tự đọc phía server; registry không đọc và không trả khoá ra client.

## Ràng buộc

- **Bản public mặc định tắt adapter ngoài:** mọi cổng dùng bản cục bộ; cổng kiểm chặn cấu hình bật adapter ngoài trong bản public.
- **NĐ 13:** chỉ xử lý dữ liệu tối thiểu cần cho chức năng, không gửi dữ liệu cá nhân thật (họ tên, CCCD, biển số thật, số điện thoại, vị trí thật) ra dịch vụ ngoài; dùng dữ liệu mẫu/tổng hợp trong demo.
- **Không gọi mạng từ bản cục bộ:** test kiểm điều này; adapter ngoài chỉ chạy khi được bật rõ ràng ở server.
- **Không sửa ngoài phạm vi lát:** mỗi thay đổi của Nhóm B nằm trong `integrations/<tên>/` (và brief riêng nếu cần).
- **Ghi công và giấy phép:** ghi nguồn, giấy phép của dịch vụ/mô hình dùng trong `integrations/<tên>/README.md`; mô hình Ultralytics (AGPL) phải ghi rõ trong manifest.

## Mô hình nhận diện

Khe mô hình nằm ở `models/<tên>/` (`model.onnx` + `manifest.json`) và được lát `M4-MODEL-SLOT` định nghĩa; đọc `models/README.md` để biết cấu trúc manifest, giấy phép, hash và cách chạy `npm run model:eval <tên>`. Không tải tệp `.onnx` hay dữ liệu lớn tự phát trong buổi làm việc; chờ chủ repo duyệt. Hiện khe `models/yolox-nano/` chưa có `model.onnx` (chờ mô hình Nhóm B); nhận diện mặc định là bản code (xem DECISIONS, mục M4-AI-CODE).
