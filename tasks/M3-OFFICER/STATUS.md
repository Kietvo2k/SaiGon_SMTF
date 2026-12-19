# M3-OFFICER — Trạng thái

Nhánh: `plan12/m3-officer`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Tệp đã đổi

- `outputs/smart-traffic/web/src/data/officer.ts`: adapter `OfficerDataPort` / `AdminPort` gồm vi phạm, chuyển trạng thái theo vòng đời, khiếu nại, thống kê, điều khiển đèn, VMS, nhật ký, đăng ký cán bộ chờ duyệt và duyệt/từ chối; adapter API cũ qua `lib/api.ts` + WebSocket, adapter phiên cục bộ theo sổ đăng ký, adapter mẫu cục bộ; `computeOfficerStats()`, `allowedViolationActions()`, `resolveOfficerPenalty()` đọc catalog; sổ đăng ký cán bộ cục bộ.
- `outputs/smart-traffic/web/src/routes/officer/`: giao diện cán bộ mới bằng Tailwind + shadcn trong AppShell, không còn header trùng: `OfficerApp.tsx`, `OfficerAuth.tsx`, `ViolationsPanel.tsx`, `ComplaintsPanel.tsx`, `StatsPanel.tsx` (recharts), `ControlsPanel.tsx`, `AuditPanel.tsx`, `PolicyPage.tsx` (NĐ 13), `SosLink.tsx` (`tel:115`), `OfficerPager.tsx`, `labels.ts`, `__tests__/officer.test.tsx`.
- `outputs/smart-traffic/web/src/routes/admin/AdminApp.tsx`: trang `/admin` duyệt/từ chối đăng ký cán bộ, liên kết chính sách dữ liệu và cổng cán bộ.
- `outputs/smart-traffic/web/src/app/router.tsx`: tuyến `/admin/*` lazy trỏ sang `routes/admin/AdminApp` (giữ nguyên danh sách tuyến con).
- `outputs/smart-traffic/web/src/entries/officer/`: `App.tsx` re-export `OfficerApp`; `main.tsx` cập nhật phù hợp SPA; `officer.css` bỏ CSS riêng; xoá 7 tab cũ (`ViolationsTab`, `ComplaintsTab`, `StatsTab`, `ControlsTab`, `AuditTab`, `StaffTab`, `HeatMapTab`); giữ `ViolationsTab.tsx` dạng re-export có import `shared/gen/catalog` cho test chống lệch `shared/test/drift.test.mjs`.
- `outputs/smart-traffic/web/src/i18n/messages.ts`: thêm đầy đủ chuỗi VI/EN cho cổng cán bộ, đăng ký/trạng thái chờ duyệt, hàng đợi vi phạm, khiếu nại, thống kê, điều khiển/VMS, nhật ký, chính sách dữ liệu, quản trị; cập nhật `admin.subtitle`.
- `outputs/smart-traffic/web/package.json`, `package-lock.json`: thêm `recharts@^3.11.3` cho workspace `smart-traffic-web`.
- `tasks/M3-OFFICER/`: `brief.json`, `STATUS.md`, `qa-web.json` và 9 ảnh QA (`qa-desktop-auth.png`, `qa-desktop-officer.png`, `qa-desktop-stats.png`, `qa-desktop-controls.png`, `qa-desktop-pending.png`, `qa-desktop-admin.png`, `qa-mobile-officer.png`, `qa-mobile-policy.png`, `qa-mobile-admin.png`).

Không sửa `src/routes/citizen/`, `src/data/citizen.ts`, `src/data/traffic.ts`, `src/shared/map/`, outputs 3D hay backend.

## Ghi chú ngoài phạm vi (đã ghi trước khi làm)

- `outputs/smart-traffic/web/package.json` và `package-lock.json` gốc: brief yêu cầu biểu đồ thống kê bằng `recharts` nhưng workspace `smart-traffic-web` chưa khai báo dependency này. Đã thêm `recharts@^3.11.3` bằng `npm install recharts@^3 -w smart-traffic-web --no-audit --no-fund` ở gốc repo (workspaces) để typecheck, Vitest và Vite build phân giải được.

## Quyết định

- **Bỏ header trùng:** cổng cán bộ và trang quản trị chỉ dùng header của `AppShell`; giao diện mới không có topbar riêng, `officer.css` đã bỏ nội dung.
- **Vòng đời vi phạm:** `VIOLATION_TRANSITIONS` theo PLAN §4.1 (`new`/`needs_review` → `confirm` hoặc `dismiss`, `confirmed` → `notify` hoặc `dismiss`; `notified`, `disputed`, `paid`, `dismissed`, `appealed`, `upheld`, `cancelled` không có thao tác trực tiếp). `TransitionActions` chỉ render nút theo `allowedViolationActions(status)`; adapter kiểm lại `fromStatus` và trạng thái thật trong kho, chặn `paid -> confirm` bằng `OfficerDataError('INVALID_TRANSITION')`.
- **Adapter và luồng sự kiện:** mọi component chỉ dùng `OfficerDataPort` / `AdminPort`. Adapter API gọi endpoint cũ qua `lib/api.ts` và nghe WebSocket để phát `violation.updated` / `complaint.updated` / `kpi.updated`; bỏ polling 5/15/30 giây, chỉ tải lại một nhịp khi tab hiện lại. Ghi `TODO(M1-TRANSPORT)` ở chỗ thay bằng `TrafficTransport` (snapshot + sự kiện seq + resync), `TODO(M1-FUNCTIONS)` ở chuyển trạng thái/duyệt cán bộ.
- **Dữ liệu mẫu và catalog:** mã vi phạm, biển kịch bản, nút giao, mức phạt, điểm GPLX, vai trò, bảng VMS đều đọc từ `shared/gen/catalog`, không chép hằng số tay (đã qua test chống lệch). Thống kê mẫu tính từ đúng danh sách vi phạm bằng `computeOfficerStats()` nên luôn khớp tổng và bộ lọc ngày (giờ Việt Nam UTC+7).
- **Nhóm 4:** đăng ký cán bộ kiểm tên đăng nhập, mật khẩu (8–72 byte, không lưu mật khẩu), họ tên, email, số định danh mẫu 9–12 chữ số; hồ sơ vào `pending`, vai trò giữ `citizen`; `/admin` duyệt đổi `role` thành `officer`, từ chối giữ `citizen`. Sổ đăng ký lưu cục bộ trong `localStorage` (có seed một hồ sơ chờ duyệt để xem trang) và đồng bộ qua sự kiện `storage` + listener trong tab; khi có Function sẽ thay bằng `POST /api/officers/:uid/approve`. Không lưu mật khẩu của hồ sơ cục bộ.
- **Chế độ mẫu không cần máy chủ:** nút "Xem bản mẫu (không cần máy chủ)" dùng adapter mẫu cục bộ để trình diễn/QA; phiên API thật vẫn đăng nhập qua `/auth/login` và `/auth/me`.
- **SOS, chính sách NĐ 13:** nút `SOS 115` là liên kết `tel:115` có `aria-label`; trang `/officer/policy` (vào được cả khi chưa đăng nhập) nêu dữ liệu mẫu, không gửi ảnh/dữ liệu cá nhân ra ngoài, quyền chủ thể dữ liệu theo NĐ 13/2023/NĐ-CP, phạm vi lưu trữ; không dùng tên/logo cơ quan, ngân hàng hay cổng dịch vụ thật.
- **Hai lỗi cổng phát hiện và sửa trong vòng 0:** `copy.test.ts` cấm từ "demo" nên đổi khoá/chuỗi sang `sampleButton`/`sampleHint` và "preview"/"sample data"; `drift.test.mjs` cần `entries/officer/ViolationsTab.tsx` import `shared/gen/catalog` và cấm mảng mã vi phạm viết tay nên chuyển dữ liệu mẫu sang chỉ số `VIOLATION_CODES` / `SCENARIO_PLATES` / `JUNCTIONS`.

## Kết quả lệnh kiểm

- `npm run agent:start M3-OFFICER`: in `READY M3-OFFICER` (mã yêu cầu `M3-OFFICER`; ca biên đăng ký cán bộ chờ duyệt / admin từ chối không đổi vai trò, chuyển trạng thái sai vòng đời bị chặn; biên nhận `b8331d34a008de56e8051bbadbc66a1dbe6eb4ef25580b27ccd9bc8225b961b8`).
- `node ../../../node_modules/typescript/bin/tsc --noEmit` (trong `outputs/smart-traffic/web`): thoát mã 0, không lỗi.
- `node ../../../node_modules/vitest/vitest.mjs run` (trong `outputs/smart-traffic/web`):

```text
 Test Files  17 passed (17)
      Tests  92 passed (92)
```

- `node ../../../node_modules/vite/bin/vite.js build` (trong `outputs/smart-traffic/web`): `✓ built in 3.79s`; có `dist/index.html`, `dist/index-citizen.html`, `dist/index-officer.html`, chunk `officer-CEDTNfKW.js`.
- `npm run check:docs`: `check-docs: 78 tệp .md, 149 link tương đối, 0 lỗi.`
- `npm run test:shared`:

```text
ℹ tests 92
ℹ pass 92
ℹ fail 0
```

- Không chạy `npm run check` đầy đủ theo phân công (không chạy test sim 3D; worktree thiếu `.venv`/pytest nên cổng hardtest dừng ở `API-REGRESSION`); các cổng web tương ứng đã chạy trực tiếp ở trên và xanh.
- QA trình duyệt (`tasks/M3-OFFICER/qa-web.json`, `vite preview` cổng 8874, Chrome headless CDP cổng 8875, đã tắt cả hai sau khi chạy):
  - `consoleErrors: []`, `exceptions: []`, `logErrors: []`, `externalRequests: []`, `localApiRequests: []` (22 request, chỉ tài nguyên cùng origin).
  - Desktop 1440×900 và mobile 375×812: `headerCount: 1`, `overflowX: false` trên `/officer`, `/officer/policy`, `/admin`.
  - Cổng cán bộ: 5 tab Vi phạm/Khiếu nại/Thống kê/Điều khiển/Nhật ký; hàng đợi `needs_review` chỉ có nút `confirm`/`dismiss`; xác nhận một vi phạm làm tổng "Có 3 vi phạm." thành "Có 2 vi phạm."; khiếu nại có 1 thẻ đang mở; thống kê hiển thị `Tổng số vi phạm: 9` và có SVG recharts; điều khiển có bảng pha đèn, kịch bản và 4 bảng VMS; nhật ký có dòng dữ liệu; nút `tel:115` hiện diện; VI↔EN đổi đúng chuỗi.
  - Đăng ký cán bộ trên trình duyệt (`qa.officer`, số định danh mẫu `079088006666`) → màn "Hồ sơ đang Chờ duyệt", không có tab cán bộ; `/admin` duyệt → báo "Đã duyệt hồ sơ QA Officer"; quay lại `/officer` thấy vai trò "Cán bộ xử lý", có tab nhưng không có tab Nhật ký (đúng vai trò `officer`).

## Trạng thái

`ready`. Rủi ro còn lại: adapter API cũ chưa chạy thử với backend/pytest trong worktree này (thiếu `.venv`); luồng đăng ký/duyệt cán bộ hiện lưu trong `localStorage` và chưa có xác thực máy chủ, sẽ thay bằng Firebase Auth + Vercel Function ở `M1-FUNCTIONS`; phiên cục bộ đã duyệt dùng dữ liệu mẫu cho tới khi `M1-TRANSPORT`/Firestore thay vào; bản đồ nhiệt và quản trị người dùng cũ chưa chuyển vào giao diện mới (thuộc lát khác); chunk cán bộ tăng lên khoảng 480 kB (gzip 136 kB) do recharts, có thể tách lazy chart sau nếu cần.
