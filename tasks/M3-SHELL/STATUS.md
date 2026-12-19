# M3-SHELL — Trạng thái

Nhánh: `plan12/m3-shell`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2 (chưa có vòng sửa sau lần kiểm đầu). Commit cục bộ, chưa push.

## Tệp đã đổi

- `outputs/smart-traffic/web/package.json`, `package-lock.json`: thêm `react-router@7.18.8`, `tailwindcss@^4.3.5`, `@tailwindcss/vite@^4.3.5`, các gói shadcn (`class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `sonner`, Radix `slot/tabs/dialog/label/select/separator`).
- `outputs/smart-traffic/web/vite.config.ts`: plugin `tailwindcss()`, alias `@` → `./src` bằng `path.resolve`, preview port theo `VITE_PREVIEW_PORT`; vẫn giữ 3 input HTML để bản build có cả `index-citizen.html` và `index-officer.html` chuyển hướng.
- `outputs/smart-traffic/web/tsconfig.json`: thêm `baseUrl: "."`, `paths: { "@/*": ["./src/*"] }` (không có `tsconfig.app.json`).
- `outputs/smart-traffic/web/index.html`: entry duy nhất trỏ `/src/app/main.tsx`, favicon SVG data URI; `index-citizen.html` và `index-officer.html` thành trang chuyển hướng sang `/citizen` và `/officer` (meta refresh + `location.replace`, giữ query/hash).
- `outputs/smart-traffic/web/components.json`: cấu hình shadcn tự viết (CLI `shadcn init/add` lỗi bước `npm install` do `EALLOWSCRIPTS` của npm 12 trong môi trường).
- `outputs/smart-traffic/web/src/styles/index.css`: Tailwind v4 (`@import "tailwindcss";`), biến màu sáng/tối, `@custom-variant dark`.
- `outputs/smart-traffic/web/src/lib/utils.ts`: hàm `cn` (clsx + tailwind-merge).
- `outputs/smart-traffic/web/src/components/ui/`: 13 component shadcn viết tay theo style new-york: `button`, `card`, `badge`, `tabs`, `dialog`, `input`, `label`, `select`, `table`, `sonner`, `skeleton`, `separator`.
- `outputs/smart-traffic/web/src/i18n/messages.ts`, `src/i18n/index.tsx`: từ điển VI/EN tối giản, `useT()`, `I18nProvider`, `translate`, `setMessageSource` cho nguồn ngoài (chuẩn bị chuỗi sinh từ catalog), lưu ngôn ngữ ở `localStorage` (có try/catch), thay biến `{name}`.
- `outputs/smart-traffic/web/src/app/main.tsx`, `src/app/router.tsx`: `createBrowserRouter` với `/`, `/citizen/*`, `/officer/*`, `/admin/*`, `/3d`, `*` (404); mọi route con lazy-load bằng `lazy` của react-router, `HydrateFallback` khai báo tĩnh trên route gốc để không sinh cảnh báo hydration.
- `outputs/smart-traffic/web/src/routes/`: `root.tsx` (`AppShell`: header tên trung tính, nút VI/EN, nút sáng/tối class `dark`, sidebar desktop, thanh tab đáy mobile, skip link), `landing.tsx` (ba lối vào), `citizen.tsx`/`officer.tsx` (bọc `App` cũ, giữ nguyên thư mục `src/entries/`), `admin.tsx` (khung có tiêu đề), `three-d.tsx` + `three-d-url.ts` (mở tab mới, iframe tuỳ chọn, base URL từ `VITE_3D_BASE_URL`, mặc định `/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac`, từ chối URL ngoài `/hcmc-poc/` hoặc khác origin/giao thức lạ), `not-found.tsx`.
- `outputs/smart-traffic/web/src/vite-env.d.ts`: thêm kiểu `VITE_3D_BASE_URL`.
- Test mới: `src/app/router.test.tsx`, `src/app/three-d-url.test.ts`, `src/i18n/useT.test.tsx`. Test cũ không sửa (không phải đổi đường dẫn import nào).
- `tasks/M3-SHELL/`: `brief.json`, `STATUS.md`, `qa-web.json` và 10 ảnh PNG (`trang-chu`, `cong-dan`, `can-bo`, `quan-tri`, `ban-do-3d` × desktop 1440 / mobile 375), tất cả dưới 300 KB.
- Không chạm `src/lib/labels.ts`, `src/lib/types.ts`, `src/entries/officer/ViolationsTab.tsx`; không chạm `outputs/hcmc-poc`.

## Quyết định

- **react-router 7.18.8:** bản mới nhất trên registry là 8.5.5 nhưng đòi `react >= 19.2.7`, xung đột với React 18.3 đã ghim trong repo; chọn bản ổn định mới nhất tương thích React 18 (v7.18.8).
- **shadcn CLI:** đã chạy `npx shadcn@latest init --help` và `add ... --yes`; CLI dừng ở bước cài dependency do npm trong môi trường trả `EALLOWSCRIPTS` (`--allow-scripts` không được phép trong project install). Theo brief, tự viết `components.json` và 13 component vào `src/components/ui/`, dùng các gói Radix + `sonner` + `lucide-react` cài trực tiếp bằng npm.
- **Build vẫn giữ 3 HTML input** dù chỉ còn một SPA: nếu bỏ multi-entry thì `vite build` không xuất `index-citizen.html`/`index-officer.html`, làm gãy link cũ và test phát hành `PUB-01` (đòi đủ 4 điểm vào tĩnh). Hai tệp này là trang tĩnh chuyển hướng, không kéo bundle.
- **AppShell bọc cả hai app cũ**, route `/citizen/*` và `/officer/*` chỉ import `App` + CSS cũ; không di chuyển `src/entries/`.
- **3D:** base lấy từ `VITE_3D_BASE_URL`; `resolve3dUrl` chỉ nhận đường dẫn gốc tương đối hoặc URL tuyệt đối cùng origin, đường dẫn bắt đầu `/hcmc-poc/`, không query/hash/userinfo; URL không hợp lệ rơi về mặc định và hiện cảnh báo. Tham số `v=32a&app=smart&region=bac` luôn được ghép chuẩn.
- **HydrateFallback** đặt tĩnh ở route gốc (thay vì export từ module lazy) để react-router không cảnh báo `No HydrateFallback element provided` trên console khi vào trang lần đầu.
- **Kiểm trình duyệt:** chạy `vite preview` bản build trên cổng riêng 8877 và Chrome headless qua CDP cổng 9333; dừng một stub API cục bộ trên 8912 chỉ phục vụ `/public/alerts` (vì cổng 8900 trên máy đang có tiến trình stub của agent khác trả JSON khác dạng làm panel cảnh báo cũ lỗi khi đọc `items`), build QA dùng `VITE_API_BASE` trỏ stub này rồi build lại mặc định ở bước kiểm cuối. Mọi tiến trình đã tắt sau khi chạy.

## Kết quả lệnh kiểm

- `npm run agent:start M3-SHELL`: đã in `READY M3-SHELL` (mã yêu cầu `M3-SHELL`, ca biên chuyển hướng link cũ + chặn URL 3D ngoài base + ghép `app=smart&region=bac`, lệnh kiểm đầu tiên `npm run check`).
- `npm run typecheck` (trong `outputs/smart-traffic/web`): thoát mã 0, không lỗi.
- `npm test` (trong `outputs/smart-traffic/web`):

```text
 Test Files  16 passed (16)
      Tests  77 passed (77)
```

- `npm run build` (trong `outputs/smart-traffic/web`, bản mặc định không đặt `VITE_API_BASE`): `✓ built in 7.23s`; đầu ra có `dist/index.html`, `dist/index-citizen.html`, `dist/index-officer.html` và các chunk route tách riêng (`landing`, `citizen`, `officer`, `admin`, `three-d`, `not-found`).
- `npm run check:docs`: `check-docs: 65 tệp .md, 141 link tương đối, 0 lỗi.`
- Không chạy `npm run check` đầy đủ / test sim 3D theo phân công (lát không đụng `outputs/hcmc-poc`, máy đang chạy nhiều agent song song); không chạy test pytest backend.
- Kiểm trình duyệt (`tasks/M3-SHELL/qa-web.json`): cả 5 route `/`, `/citizen`, `/officer`, `/admin`, `/3d` mở đúng, có nội dung mong đợi; link `/index-citizen.html` → `/citizen`, `/index-officer.html` → `/officer`; nút VI/EN đổi chuỗi sang tiếng Anh; nút sáng/tối bật class `dark`; link 3D đúng `/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac`; mobile 375 px có thanh tab đáy, ẩn sidebar, `overflowX = 0`; `consoleErrors: []`. Ảnh chứng cứ: 10 PNG (37515–55831 byte mỗi ảnh).

## Trạng thái

`ready`. Rủi ro còn lại: ảnh chụp QA tạo trên Chrome headless với bản build trỏ stub API cục bộ (cùng mã nguồn, chỉ khác `VITE_API_BASE`); nút hiện iframe 3D chưa bấm thử vì đường dẫn `/hcmc-poc/...` không được phục vụ từ preview của web; panel cảnh báo cũ (`TrafficAlertsPanel`) chưa kiểm dữ liệu thiếu `items` (ngoài phạm vi lát này); chưa chạy 3D Firebase Auth ở lát này (theo brief M3-SHELL chỉ khung/router/Tailwind/shadcn/i18n/layout).
