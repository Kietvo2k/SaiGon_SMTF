# Kiến trúc SaiGon SMTF — đích 12/2026 (v2)

Đích hạ tầng theo [PLAN-2026-12](agent/PLAN-2026-12.md): **Vercel Hobby (build từ GitHub)** cùng **Firebase gói Spark** (Firestore, Realtime Database, Auth, Vercel Functions, Security Rules). Không còn Cloudflare Pages, không chạy FastAPI/SQLite và không dùng Cloud Functions. FastAPI/SQLite hiện có được chuyển vào tag `archive/fastapi-2026-12` ở lát `M1-FUNCTIONS`. [Đặc tả v2](agent/PUBLIC-DEMO-SPEC.md) · [Hợp đồng v2](agent/CONTRACT-PUBLIC-DEMO.md) · [Runbook triển khai](deploy-public.md)

## Sơ đồ đích

```text
shared/catalog/*.json  ──codegen──►  shared/gen/catalog.ts (+ catalog-gen.js cho 3D)
        │                                   │
        ▼                                   ▼
 seed emulator / prod          web SPA (/citizen /officer /admin /3d)
                                     │            │
                         TrafficTransport (Firebase adapter)
                                     │            │
 outputs/hcmc-poc (3D = trạm) ───────┘            │
        │ gom lô ghi                              │
        ▼                                         ▼
 Firebase RTDB: live/*, commands/*, station/lease   Firestore: violations, payments,
                                                     complaints, profiles, officers, events
        ▲                                         ▲
        └──── Vercel Functions (Admin SDK): chuyển trạng thái nhạy cảm, duyệt cán bộ ────┘
```

- **Một nguồn dữ liệu chung:** nút giao, cụm, camera, mã vi phạm, mức phạt, điểm GPLX, VMS, vai trò, chuỗi giao diện VI/EN, tài khoản kho bạc mẫu và vòng đời vi phạm nằm ở `shared/catalog/*.json` kèm JSON Schema và `version.json`. Codegen sinh `shared/gen/catalog.ts` cho web/Functions và `outputs/hcmc-poc/catalog-gen.js` (ESM) cho 3D; chép hằng số tay ra ngoài là lỗi chặn merge (`CATALOG-01`, `CATALOG-DRIFT`).
- **Luật nghiệp vụ một lần:** máy trạng thái vi phạm, tính phạt, điểm GPLX `/12`, sinh biển số và bộ đếm viết bằng TypeScript trong `shared/rules/`; Function, web và 3D cùng import. Không còn bản Python song song.
- **Firestore (hồ sơ có vòng đời):** `violations`, `payments`, `complaints`, `profiles`, `officers`, `events` (chỉ thêm, `seq` tăng dần), `sessions/{uid}` cho phiên public. Trạm chỉ tạo `violations` ở `needs_review`; chuyển trạng thái, ghi `payments`, giải quyết khiếu nại và duyệt cán bộ đi qua Function.
- **Realtime Database (trạng thái sống):** `live/junctions/{id}`, `live/kpi`, `live/segments/{id}`, `commands/{command_id}`, `station/lease`. Tính theo băng thông nên hợp dữ liệu ghi dày; trạm gom lô và KPI ghi ≤ 1 lần/2 giây.
- **Firebase Auth:** vai trò `citizen`, `officer`, `commander`, `admin` trong custom claims; chỉ Vercel Function đặt claim. Khách public dùng Anonymous Auth, sim chạy cục bộ, ghi `sessions/{uid}` có giới hạn lượt; chỉ tài khoản vận hành được giữ lease trạm dùng chung.
- **Vercel Functions:** một function `fetch` ở `api/` (rewrite `/api/(.*)` → `/api`), xác thực ID token, gọi `shared/rules/`. Security Rules chặn client ghi trực tiếp trường trạng thái (`status`, `points`, `payments`, `officers`); `events` client chỉ đọc; `live/*` chỉ người giữ `station/lease` được ghi.
- **Đồng bộ (`SYNC-01`):** snapshot + sự kiện `seq`; client mới lấy snapshot rồi nghe `sinceSeq`; mất kết nối resync từ `seq` đã lưu; bỏ polling 5/15/30 giây. Lệnh có `command_id`, `pending` → `applied`/`rejected`/`expired` sau 10 giây; chỉ một tab 3D giữ lease trạm (gia hạn 5 giây, hết hạn 15 giây).
- **Web 2D:** một SPA Vite + React 18 + TypeScript, `react-router` với `/citizen`, `/officer`, `/admin`, `/3d`; Tailwind + shadcn/ui, recharts, MapLibre GL + PMTiles khu Bắc tự host. Dữ liệu và quy tắc cùng lấy từ catalog và transport.
- **3D:** three.js r186 WebGPU, tự chuyển WebGL2; một scheduler khung duy nhất; preset Lite/High; chỉ tải khu Bắc. Hash hồi quy 31A `c05ce91e` (sim 300 bước, không tham số) giữ nguyên.
- **Khe Nhóm B (`INTEG-01`):** `models/<tên>/` cho mô hình ONNX kèm manifest và `npm run model:eval`; `shared/ports/` cho cổng `RouteProvider`, `PaymentQR`, `Notifier`, `Assistant` với bản cục bộ không gọi mạng; adapter thật ở `integrations/<tên>/`, bật bằng biến môi trường, khoá API chỉ ở Function. Bản public tắt mọi adapter ngoài.

## Môi trường dev và test

`npm run emu` dựng Firebase Emulator với project `demo-smtf` (Auth 9099, Firestore 8080, RTDB 9000); `npm run emu:seed` nạp dữ liệu từ `shared/catalog` và ghi đè theo catalog version; `npm run emu:test` chạy test trên emulator; `npm run dev` chạy emulator, seed, API dev và web. Docker chỉ là lớp bọc tuỳ chọn. Không lát nào ghi vào project Firebase thật trừ `M5-DEPLOY`. [Runbook cục bộ](runbook.md)

## Ngân sách tài nguyên

Mọi lát có ghi dữ liệu ghi ước tính đọc/ghi trong `tasks/<ID>/BRIEF.md`; `QUOTA-01` chạy trên emulator với kịch bản 30 phút trạm chạy cộng 20 người xem, quy đổi theo ngày: Firestore đọc ≤ 30.000/ngày, ghi ≤ 8.000/ngày, lưu trữ ≤ 200 MB; Vercel Function ≤ 3.000 lượt/ngày; gói tĩnh public ≤ 80 MB. Realtime Database Spark đã kiểm: 1 GB lưu trữ, 10 GB tải xuống/tháng, 100 kết nối đồng thời. Cloud Storage không có hạn mức dùng được trên Spark nên kế hoạch không dựa vào. [Đặc tả DATA-01](agent/PUBLIC-DEMO-SPEC.md)

## Module 3D (giữ từ mã hiện có)

| Vùng | Tệp chính trong `outputs/hcmc-poc/` |
|---|---|
| Mạng đường, hình học, renderer xe | `road-graph-31.js`, `city-traffic-sim-31.js`, `city-traffic-31.js` |
| Đèn/pha/bộ điều khiển | `signal-plan-32.js`, `traffic-controller-32.js`, `traffic-signals-32.js` |
| Camera và perception | `camera-capture-32.js`, `violation-perception-32.js`, `violation-rules-32.js` |
| Gửi trạm và hàng đợi | `station-client-32.js`, `station-queue-32.js` |
| Bản đồ nhiệt và dự báo | `heat-*-32.js`, `forecast-*-32.js`, `data/heat-history-32.json` |
| Kịch bản/đồng hồ | `scenarios-32.js`, `clock-32.js` |
| Xe khẩn cấp | `emergency-32.js` |
| Khu Bắc, giới hạn cảnh | `city-lock-32.js`, `city-region-31.js` |
| Tải tài nguyên theo vùng/LOD | `city-density-31.js` và các module City Lab còn được entry import |

Đèn tín hiệu Smart và cột đèn chiếu sáng là hai hệ khác chức năng. Bốn mặt đèn tại một nút có thể đại diện hai nhóm pha/hướng đối nhau; không xóa theo số lượng nhìn thấy. Các lát M2 thay vòng lặp, chụp camera, preset đồ họa và tài nguyên theo kế hoạch; không đổi stack.

## Ranh giới tin cậy

- Trình duyệt chỉ gọi origin Vercel của bản đang chạy và các dịch vụ Firebase được phép; không gọi Cloudflare Pages, FastAPI hay dịch vụ ngoài.
- Client không tự quyết trạng thái vi phạm, điểm, thanh toán, vai trò hay lệnh: các thay đổi đó do Vercel Function (Admin SDK) thực hiện sau khi kiểm quyền và luật trong `shared/rules/`.
- Trạm 3D ghi dữ liệu sống trực tiếp RTDB chỉ khi đang giữ `station/lease`; số tiền và trạng thái không bao giờ tin từ client.
- Dữ liệu cá nhân theo NĐ 13: bản public chỉ dùng dữ liệu mẫu; không gửi ảnh hoặc giấy tờ ra dịch vụ ngoài. Tên cơ quan, ngân hàng, cổng dịch vụ thật không xuất hiện trên UI (trừ định dạng mã VietQR).
