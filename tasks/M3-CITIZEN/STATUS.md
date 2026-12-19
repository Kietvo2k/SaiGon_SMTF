# M3-CITIZEN — Trạng thái

Nhánh: `plan12/m3-citizen`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Tệp đã đổi

- `outputs/smart-traffic/web/src/routes/citizen/`: giao diện mới bằng Tailwind + shadcn trong AppShell, tách thành `CitizenApp`, `DashboardContent`, `ProfileCard`, `Counters`, `PlatesPanel`, `NotificationsPanel`, `ViolationsSection`, `ViolationDetail`, `PaymentPanel`, `ReceiptView`, `PenaltySchedule`, `LookupPanel`, `AlertsPanel`, `AuthPanel`, `AccountSection`, `QrCode`, `labels.ts`, `types.ts`; thêm cầu nối `payment-qr-bridge.mjs` + `payment-qr-bridge.d.mts`; test `__tests__/citizen.test.tsx`.
- `outputs/smart-traffic/web/src/data/citizen.ts`: adapter `CitizenDataPort` (hồ sơ, biển liên kết, vi phạm, thanh toán, khiếu nại, thông báo), `computeCounters()`, `resolveCatalogPenalty()`, `payableAmount()`, `penaltyScheduleRows()`, adapter hồ sơ mẫu cục bộ và adapter API cũ qua `lib/api.ts`, tra cứu công khai/cảnh báo công khai.
- `outputs/smart-traffic/web/src/routes/citizen.tsx`: route công dân trỏ sang `CitizenApp`, bỏ import `citizen.css` (tệp này thuộc danh sách router tôi đã ghi vào `brief.json`; không sửa `src/app/router.tsx`).
- `outputs/smart-traffic/web/src/entries/citizen/`: xoá toàn bộ mã cũ, `citizen.css`, `main.tsx`, `App.test.tsx` (đã chuyển và viết lại thành giao diện trong `routes/citizen/`).
- `outputs/smart-traffic/web/src/i18n/messages.ts`: thêm chuỗi VI/EN đầy đủ cho mọi chuỗi mới (tabs, hồ sơ mẫu, bộ đếm, trạng thái, biển số, vi phạm, VietQR, biên lai, khiếu nại, biểu phạt, tra cứu, cảnh báo, tài khoản; nhãn EN cho mã vi phạm/loại bằng chứng/khiếu nại).
- `tasks/M3-CITIZEN/`: `brief.json`, `STATUS.md`, `qa-web.json`, 5 ảnh QA (`qa-desktop-home.png`, `qa-desktop-payment-qr.png`, `qa-desktop-receipt.png`, `qa-mobile-home.png`, `qa-mobile-needs-review.png`).

Không sửa `src/data/traffic.ts`, `src/shared/map/`, `outputs/hcmc-poc`, backend hay tệp ngoài phạm vi ghi.

## Quyết định

- **Bỏ header trùng:** trang công dân chỉ còn header của `AppShell`; giao diện mới không còn `public-header`/`topbar`/`citizen.css`.
- **Adapter và bộ đếm:** mọi component chỉ dùng `CitizenDataPort`. Hồ sơ mẫu dùng kho cục bộ trong bộ nhớ (3 hồ sơ `profile-01..03`, đổi hồ sơ đổi toàn bộ số); tài khoản đăng nhập dùng `createApiCitizenAdapter` gọi API cũ qua `lib/api.ts` (kèm WebSocket sự kiện như bản cũ). Bộ đếm tập trung duy nhất ở `computeCounters()` với `TODO(M1-RULES)` trỏ tới `shared/rules/counters` (hiện `main` chưa có `shared/rules`).
- **Bộ đếm:** `need_pay` = vi phạm `notified`; `pending_review` = `needs_review`; `completed` = số bản ghi `payments`; `total_amount` = tổng mức thu của vi phạm `notified`; điểm GPLX trừ tính cho `confirmed/notified/paid/disputed/appealed/upheld`, không trừ `needs_review`/`dismissed`/`cancelled`, còn lại trên `/12`.
- **`needs_review`:** hiển thị đúng chữ "Chờ cán bộ xác minh", không render khối nộp phạt/nút "Đã chuyển khoản" cả ở danh sách lẫn chi tiết.
- **Biểu phạt và mức thu:** nhãn, mức phạt, điểm, căn cứ đọc từ `shared/gen/catalog` (sinh từ `shared/catalog`). Khi nộp VietQR, số tiền thu bằng `vnd_min` của khung phạt đã xác minh; khung chưa xác minh không tạo QR và không cho nộp. Biểu phạt NĐ 168 hiển thị bảng theo Ô tô/Xe máy, gồm các bậc tốc độ.
- **VietQR:** dùng `PaymentQR` cục bộ trong `shared/ports`, tài khoản thụ hưởng lấy từ `TREASURY_ACCOUNT` trong catalog, vẽ QR thành `<svg>` nội tuyến. Vì `shared/ports/payment-qr.ts` import `./qr.ts` sẽ lỗi TS5097 khi `tsconfig` web chưa bật `allowImportingTsExtensions`, tôi thêm cầu nối ESM nhỏ `payment-qr-bridge.mjs` + khai báo kiểu `payment-qr-bridge.d.mts` trong phạm vi `routes/citizen/` để Vite nạp trực tiếp cổng dùng chung mà không sửa `tsconfig.json` ngoài phạm vi.
- **Thanh toán và biên lai:** nút "Đã chuyển khoản" gọi `adapter.payViolation`; hồ sơ mẫu ghi bản ghi thanh toán + chuyển `paid` cục bộ, tài khoản đăng nhập gọi API cũ `/citizen/violations/{id}/pay` (có `TODO(M1-FUNCTIONS)` đổi sang `POST /api/payments`). Biên lai chỉ sinh từ `data.payments`, `completed = payments.length`, nên số biên lai luôn khớp bộ đếm "Hoàn tất"; adapter API cũ chưa có endpoint liệt kê payments nên suy ra bản ghi từ vi phạm `paid` cho tới khi có Function.
- **Dữ liệu mẫu và nhãn:** ba hồ sơ mẫu dùng biển trong `SCENARIO_PLATES` và mã đăng ký mẫu tất định; ảnh bằng chứng là SVG `data:` nội tuyến cùng origin; không dùng tên/logo VNeID, không dùng từ cấm ở DECISIONS §6, không dùng tài khoản cá nhân.
- **QA trình duyệt:** build mặc định, `vite preview` cổng riêng 8867, Chrome headless CDP cổng 9347; kiểm desktop 1440×900 và mobile 375×812, đổi hồ sơ 1→2, nộp VietQR và mở biên lai, danh sách biên lai bằng bộ đếm, chuyển VI→EN→VI, tab tra cứu và tài khoản. Đã tắt preview và Chrome sau khi chạy.

## Kết quả lệnh kiểm

- `npm run agent:start M3-CITIZEN`: in `READY M3-CITIZEN` (mã yêu cầu `M3-CITIZEN`, ca biên đổi hồ sơ / needs_review / chỉ notified nộp và biên lai bằng số paid, biên nhận `bf1420b25da40f27d28d734023ec0d7c8e00a4419503696be00e8d0c93d4f387`).
- `node ../../../node_modules/typescript/bin/tsc --noEmit` (trong `outputs/smart-traffic/web`): thoát mã 0, không lỗi.
- `node ../../../node_modules/vitest/vitest.mjs run` (trong `outputs/smart-traffic/web`):

```text
 Test Files  16 passed (16)
      Tests  85 passed (85)
```

- `node ../../../node_modules/vite/bin/vite.js build` (trong `outputs/smart-traffic/web`): `✓ built in 2.20s`; có `dist/index.html`, `dist/index-citizen.html`, `dist/index-officer.html` và chunk `citizen-*.js`.
- `npm run check:docs`: `check-docs: 69 tệp .md, 143 link tương đối, 0 lỗi.`
- `npm run test:shared`:

```text
ℹ tests 84
ℹ pass 84
ℹ fail 0
```

- Không chạy `npm run check` đầy đủ theo phân công (không cần test sim 3D; worktree không có `.venv`/pytest nên cổng hardtest sẽ dừng ở `API-REGRESSION`). Các phần web của cổng (`WEB-TYPECHECK`, `WEB-TEST`, `WEB-BUILD`) đã chạy tương đương ở trên và xanh.
- QA trình duyệt (`tasks/M3-CITIZEN/qa-web.json`): `consoleErrors: []`, `externalRequests: []`, `localApiRequests: []`; desktop và mobile `headerCount: 1`, `publicHeaderCount: 0`, `overflowX: false` (mobile `innerWidth = scrollWidth = 375`); hồ sơ 1 hiển thị `4/12` và bộ đếm `1/1/1/18.000.000 đ`, hồ sơ 2 đổi thành `0/12` và `2/0/2/600.000 đ`; chi tiết `needs_review` không có "Nộp phạt VietQR"/"Đã chuyển khoản"; nộp VietQR tạo biên lai `PM-S01-02` 18.000.000 đ, danh sách biên lai `2 biên lai` khớp bộ đếm Hoàn tất `2`; EN đổi đủ chuỗi mới (`To pay`, `Awaiting officer verification`, `Decree 168/2024 penalty schedule`).

## Trạng thái

`ready`. Rủi ro còn lại: adapter API cũ chưa chạy thử với backend/test pytest trong worktree này (thiếu môi trường `.venv`); `needs_review` và danh sách hồ sơ mẫu hiện đến từ kho mẫu cục bộ cho tới khi `M1-TRANSPORT`/Firestore thay vào; bản ghi thanh toán từ API cũ được suy ra từ vi phạm `paid` vì chưa có endpoint liệt kê `payments`; cầu nối `payment-qr-bridge.mjs` có thể gỡ khi `tsconfig` web được bật `allowImportingTsExtensions`.
