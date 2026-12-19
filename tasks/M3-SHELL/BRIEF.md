# M3-SHELL — Một SPA có router, Tailwind + shadcn

Kế hoạch: [PLAN-2026-12 §7.1](../../docs/agent/PLAN-2026-12.md), đặc tả v2 `USER-01`. Người làm: DeepSeek. Nhánh `plan12/m3-shell`. Vòng sửa: 0/2.

## Hiện trạng

`outputs/smart-traffic/web` gồm React 18.3, Vite 7.3.7, TypeScript 5.6 và Vitest. Có hai entry, `index-citizen.html` và `index-officer.html`, với `src/entries/{citizen,officer}`. CSS viết tay trong 2 tệp. Không có router và không có thư viện UI.

## Phạm vi ghi

Toàn bộ `outputs/smart-traffic/web/` (`package.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `src/app/`, `src/components/ui/`, `src/routes/`, `src/i18n/`, `src/styles/`), cùng `tasks/M3-SHELL/`.

**Trừ:** KHÔNG sửa nội dung `src/lib/labels.ts`, `src/lib/types.ts`, `src/entries/officer/ViolationsTab.tsx`, vì lát M1-CATALOG đang sửa. Được import các tệp đó. KHÔNG di chuyển hay xoá thư mục `src/entries/` ở lát này: route mới bọc lại `App` của hai entry cũ.

## Việc

1. **Tailwind v4** theo tài liệu shadcn cho Vite (đã kiểm 20/12/2026):
   - cài `tailwindcss` và `@tailwindcss/vite`;
   - thêm plugin `tailwindcss()` vào `vite.config.ts`;
   - tạo `src/styles/index.css` với `@import "tailwindcss";`;
   - đặt alias `@` → `./src` ở cả `vite.config.ts` (dùng `path.resolve`) lẫn `compilerOptions.baseUrl/paths` trong `tsconfig.json` và `tsconfig.app.json` nếu có.
2. **shadcn/ui.** Thử `npx shadcn@latest init --help` để tìm cờ chạy không tương tác. Nếu không chạy được thì tự viết `components.json` và chép các component cần dùng vào `src/components/ui/`: button, card, badge, tabs, dialog, input, label, select, table, sonner (toast), skeleton, separator. Cài dependency tương ứng (`class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, các gói Radix cần thiết, `sonner`). Có `src/lib/utils.ts` với hàm `cn`.
3. **Router** bằng `react-router`, phiên bản ổn định mới nhất: `createBrowserRouter` với `/` (landing ba lối vào), `/citizen/*`, `/officer/*`, `/admin/*`, `/3d`. Mỗi route lazy-load.
   - `/citizen/*` render `App` của `src/entries/citizen`.
   - `/officer/*` render `App` của `src/entries/officer`.
   - `/admin` là khung trống có tiêu đề.
   - `/3d` mở `/hcmc-poc/webgpu-materials-24.html?v=32a&app=smart&region=bac`: nút mở tab mới, kèm iframe tuỳ chọn. Dùng biến môi trường cho base URL 3D.
4. **`index.html`** là entry duy nhất. Giữ `index-citizen.html` và `index-officer.html` dạng chuyển hướng sang route mới để link cũ không gãy. Cập nhật `vite.config.ts` (bỏ multi-entry nếu không còn cần).
5. **Layout chung `src/app/AppShell.tsx`:** header có tên trung tính "SaiGon SMTF · Trung tâm điều hành giao thông khu Bắc" (DECISIONS §6: không logo hay tên cơ quan thật), nút VI/EN, nút sáng/tối, điều hướng theo vai trò. Responsive: mobile có thanh tab đáy, desktop có sidebar. Hỗ trợ dark mode bằng class `dark`.
6. **i18n:** `src/i18n/` từ điển VI/EN tối giản, có hook `useT()`. Chuỗi giao diện dùng chung sẽ chuyển sang catalog ở lát sau, nên để hook đọc được nguồn ngoài.
7. **Giữ nguyên hành vi** hai app cũ: `npm run typecheck`, `npm test`, `npm run build` phải xanh. Test cũ không được sửa để qua, trừ khi đổi đường dẫn import, và phải ghi lại trong STATUS. Thêm test Vitest cho router (render từng route không lỗi) và cho `useT`.
8. **Kiểm trình duyệt:** `npm run dev` hoặc `vite preview` trên cổng riêng 5191, mở `/`, `/citizen`, `/officer`, `/admin`, `/3d`; console không lỗi; chụp màn hình mobile 375 px và desktop 1440 px vào `tasks/M3-SHELL/` (PNG nhỏ hơn 300 KB).

## Nghiệm thu

- typecheck, test và build xanh.
- 5 route mở được.
- Commit cục bộ: `Một SPA có router, Tailwind và shadcn cho web (M3-SHELL)`.
