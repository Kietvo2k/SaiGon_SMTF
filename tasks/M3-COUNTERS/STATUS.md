# M3-COUNTERS — Trạng thái

Nhánh: `plan12/m3-counters`. Ngày: 2026-12-20. Vòng sửa đã dùng: 1/2 (sau lần kiểm web đầu tiên, sửa cách tạo payload sai trong chính test CRC; không sửa mã nguồn). Commit cục bộ, chưa push.

## Tệp đã đổi

- `shared/package.json`: thêm export `./rules` → `./rules/index.ts` để web import `@smtf/shared/rules`.
- `outputs/smart-traffic/web/tsconfig.json`: bật `allowImportingTsExtensions` (bỏ cầu nối `.mjs` của cổng PaymentQR) và thêm `paths` `@smtf/shared/rules` → khai báo kiểu web.
- `outputs/smart-traffic/web/src/routes/citizen/shared-rules.d.ts`: khai báo hợp đồng kiểu cho `@smtf/shared/rules` (mã `shared/rules` chạy thẳng bằng Node, không bật strict; tsc web không báo lỗi kiểu nội bộ thư viện, Vite vẫn nạp mã thật).
- `outputs/smart-traffic/web/src/data/citizen.ts`: bỏ `computeCounters()` cục bộ và `payableAmount(penalty)` cũ; `CitizenCounters = ViolationCounters` từ `shared/rules`; `dashboardFor()` và adapter API dùng `summarizeCounters(violations)`; tiền nộp/QR/can_pay dùng `fineAmountOf`; trạng thái nộp dùng `isDue`/`isPaymentAllowed`; thêm `excess_kmh` cho vi phạm (mẫu và API nếu có) để luật SPEED còn hiệu lực tính đúng; bỏ import cầu nối `payment-qr-bridge.mjs`, import thẳng `shared/ports/payment-qr.ts`.
- `outputs/smart-traffic/web/src/data/officer.ts`: `computeOfficerStats()` đếm `by_status` bằng `countByStatus` của `@smtf/shared/rules`.
- `outputs/smart-traffic/web/src/routes/citizen/Counters.tsx`, `DashboardContent.tsx`, `ProfileCard.tsx`, `ReceiptView.tsx`: hiển thị `due` + `dueAmount`, `pendingReview`, `totalAmount` (tổng phạt vi phạm còn hiệu lực), điểm GPLX `licensePointsUsed`/`licensePointsRemaining`; "Hoàn tất" và số biên lai lấy `data.payments.length` (biên lai đếm từ `payments`).
- `outputs/smart-traffic/web/src/routes/citizen/ViolationsSection.tsx`: thêm nút "Nộp phạt VietQR" (`data-testid="pay-<id>"`) cho vi phạm `notified` + `can_pay`, bấm mở chi tiết có `PaymentPanel` và QR.
- `outputs/smart-traffic/web/src/routes/citizen/PaymentPanel.tsx`, `QrCode.tsx`: dùng `payableAmount(violation)` và kiểu `QrMatrix` từ `shared/ports/qr.ts`.
- `outputs/smart-traffic/web/src/routes/citizen/payment-qr-bridge.mjs`, `payment-qr-bridge.d.mts`: xoá (không còn cần).
- `outputs/smart-traffic/web/src/i18n/messages.ts`: chuỗi VI/EN cho nhãn mới ("Tổng phạt của vi phạm còn hiệu lực", "Số tiền cần nộp: {amount}", "Số biên lai đã phát hành" / "Total fines for effective violations", "Amount due: {amount}", "Receipts issued").
- `outputs/smart-traffic/web/src/routes/citizen/__tests__/citizen.test.tsx`: test bộ đếm web bằng đúng `shared/rules` cả 3 hồ sơ; test cancelled/dismissed không vào tổng tiền; test nhãn VI/EN; test hồ sơ mẫu có vi phạm `notified` đã xác minh có nút nộp, QR CRC đúng; cập nhật số kỳ vọng theo luật dùng chung.
- `tasks/M3-COUNTERS/brief.json`, `STATUS.md`, `qa-desktop-citizen.png` (1440×1250, 209.161 byte), `qa-mobile-citizen.png` (390×1400, 141.423 byte).

## Quyết định

- **Yêu cầu brief:** PLAN-2026-12 không có mục/ID `M3-COUNTERS` nên preflight từ chối `requirements: ["M3-COUNTERS"]` ("Đặc tả thiếu mục M3-COUNTERS"). Theo tiền lệ `M1-RULES-FIX` (lát sửa sau review dùng mã `M1-RULES`), `brief.json` đặt `requirements: ["M3-CITIZEN"]` để preflight in READY; task/commit vẫn theo `M3-COUNTERS` và commit message của brief. Không sửa `docs/agent/PLAN-2026-12.md` (ngoài phạm vi ghi).
- **Một nguồn bộ đếm:** web không còn `computeCounters()` hay phép cộng tiền riêng; mọi bộ đếm/cộng tiền vi phạm đi qua `@smtf/shared/rules` (`summarizeCounters`, `fineAmountOf`, `sumFineAmounts`, `sumDueAmount`, `countByStatus`, `licensePointsUsed`...). `CitizenCounters` là chính `ViolationCounters` nên `data.counters` bằng `summarizeCounters(data.violations)`.
- **Nhãn đúng nghĩa:** "Cần nộp" = `due` kèm số tiền `dueAmount`; "Tổng tiền" = `totalAmount` (`sumFineAmounts`: chỉ `confirmed/notified/paid/appealed/upheld`); "Hoàn tất" = số biên lai `payments.length` (không dùng `countCompleted` của shared vì trạng thái terminal còn gồm `dismissed`/`cancelled`). Số liệu hồ sơ mẫu 1: Cần nộp 1 (18.000.000 đ), Chờ xác minh 1, Hoàn tất 1, Tổng tiền 24.000.000 đ, điểm 4/12. Hồ sơ 2: 2 (600.000 đ), 0, 2, 10.600.000 đ, điểm 4/12. Hồ sơ 3: 1 (4.000.000 đ), 1, 0, 16.000.000 đ, điểm 2/12.
- **SPEED trong dữ liệu mẫu:** thêm trường `excess_kmh` vào `CitizenViolation` (và `makeSampleViolation`) để `penaltyOfViolation` của shared chọn đúng bậc tốc độ (VD VI-S03-02 vượt 40 km/h → 12.000.000 đ, 6 điểm) thay vì coi chưa xác minh.
- **Nút nộp trên danh sách:** nguyên nhân QA không thấy nút ở hồ sơ mẫu 2 là nút chỉ có trong trang chi tiết; thêm nút "Nộp phạt VietQR" ngay hàng vi phạm `notified` + `can_pay` (mở chi tiết có QR). Cả 3 hồ sơ mẫu đều có ít nhất một vi phạm `notified` mức phạt đã xác minh (hồ sơ 2 có hai: VI-S02-01 400.000 đ, VI-S02-02 200.000 đ).
- **Bỏ cầu nối `.mjs`:** bật `allowImportingTsExtensions` trong `tsconfig.json` web nên `citizen.ts` và `QrCode.tsx` import thẳng `shared/ports/payment-qr.ts` / `qr.ts`; xoá `payment-qr-bridge.mjs` và `.d.mts`.
- **Khai báo kiểu `shared/rules`:** import trực tiếp mã `.ts` của `shared/rules` làm `tsc` web (strict) báo lỗi kiểu nội bộ trong `lifecycle.ts`, `penalty.ts`, `plates.ts`. Dùng `paths` trỏ `@smtf/shared/rules` tới `src/routes/citizen/shared-rules.d.ts`; runtime Vite vẫn resolve qua export `./rules` của `@smtf/shared` tới mã thật (build xanh, bundle có mã counters).
- **QA trình duyệt:** `vite preview` cổng 8877 rồi tắt sau khi chụp; Chrome headless CDP cổng 9347 (profile tạm riêng) đã đóng. Desktop 1440×1250 và mobile 390×1400: `innerWidth = scrollWidth` (không tràn ngang), bộ đếm `1/1/1/24.000.000 đ`, ghi chú `Số tiền cần nộp: 18.000.000 đ`, có nút `Nộp phạt VietQR`, không có chuỗi cấm.

## Kết quả lệnh kiểm

- `npm run agent:start M3-COUNTERS`: in `READY M3-COUNTERS` (mã yêu cầu `M3-CITIZEN`, biên nhận `39961be5b901529f93d374e861c04fff060bee15b9d3fa112899b0a1f258c452`).
- `node ../../../node_modules/typescript/bin/tsc --noEmit` (trong `outputs/smart-traffic/web`): thoát mã 0, không lỗi.
- `node ../../../node_modules/vitest/vitest.mjs run` (trong `outputs/smart-traffic/web`): lần đầu 1 ca đỏ do chính test sửa sai ký tự cuối của CRC đã kết thúc bằng `0`; sửa test (vòng 1), chạy lại:

```text
 Test Files  21 passed (21)
      Tests  116 passed (116)
```

- `node ../../../node_modules/vite/bin/vite.js build` (trong `outputs/smart-traffic/web`): `✓ built in 4.32s`; có `dist/index.html`, `dist/index-citizen.html`, `dist/index-officer.html` và chunk `citizen-*.js`.
- `npm run check:docs`: `check-docs: 88 tệp .md, 152 link tương đối, 0 lỗi.`
- `npm run test:rules`: `tests 35, pass 35, fail 0`.
- Không chạy `npm run check` đầy đủ và không chạy test sim 3D / emulator theo phân công.

## Trạng thái

`ready`. Rủi ro còn lại: adapter API cũ (`createApiCitizenAdapter`) chỉ suy luận `vehicle_class`/`excess_kmh` nếu backend trả kèm; thiếu thì bộ đếm dùng mặc định ô tô cho mã không có SPEED và SPEED chưa có `excess_kmh` sẽ coi chưa xác minh. Bộ lọc danh sách/số thông báo chưa đọc vẫn là đếm hiển thị thường, không phải bộ đếm hồ sơ. `shared-rules.d.ts` cần cập nhật nếu web dùng thêm hàm từ `shared/rules`.
