# M1-RULES — Luật nghiệp vụ viết một lần bằng TypeScript

Kế hoạch: [PLAN-2026-12 §2, §4.1](../../docs/agent/PLAN-2026-12.md). Chạy sau M1-CATALOG. Người làm: DeepSeek (code), Haiku (test). Vòng sửa: 0/2.

## Phạm vi ghi

`shared/rules/`, `shared/test/rules-*.test.mjs`, `package.json` gốc (script test), `outputs/hcmc-poc/violation-rules-32.js` (chỉ thay phần tính phạt bằng import), `outputs/hcmc-poc/plate-*.js` hoặc chỗ định nghĩa `plateFor32`/`SCENARIO_PLATES` (chỉ thay bằng import), `tasks/M1-RULES/`.

## Quy ước

TypeScript chỉ dùng cú pháp "erasable": không `enum`, không `namespace`, không parameter properties. Như vậy Node 24 chạy thẳng `.ts` qua type stripping, còn Vite và Vercel build bình thường. Với 3D (ESM thuần, không bundler), xuất thêm bản `.js` bằng codegen hoặc viết tệp `.js` có JSDoc. Chọn một cách và ghi vào STATUS.

## Việc

1. `shared/rules/lifecycle.ts`: máy trạng thái vi phạm đọc từ `shared/catalog/violation-lifecycle.json`. Nếu chưa có tệp này thì thêm vào catalog theo PLAN §4.1, cùng schema. Hàm:
   - `canTransition(from, to, role)`;
   - `applyTransition(record, to, actor, now)`, trả bản ghi mới và danh sách hiệu ứng (trừ điểm, hoàn điểm, cho phép nộp);
   - tất cả là hàm thuần.
2. `shared/rules/penalty.ts`: tính tiền phạt và điểm GPLX từ catalog; tổng điểm còn lại `/12` theo Luật 2024 từ danh sách vi phạm.
3. `shared/rules/plates.ts`: sinh biển số tất định từ seed. Port đúng thuật toán `plateFor32` (JS) và `seed_plates.py` (Python). Hai bản này đang khớp nhau qua test chéo, nên dùng chính test chéo đó để chứng minh bản mới cho ra cùng kết quả.
4. `shared/rules/counters.ts`: đặc tả truy vấn bộ đếm (cần nộp, chờ xác minh, hoàn tất, tổng tiền) dạng hàm thuần trên danh sách. Firestore dùng `count()`/`sum()` tương ứng ở lát sau.
5. Thay chỗ tính phạt và sinh biển ở 3D bằng import. Không đổi kết quả. Hash 31A `c05ce91e` giữ nguyên.
6. **Lượt Haiku:** chuyển các ca pytest liên quan sang test TypeScript (`outputs/smart-traffic/backend/tests/test_*penalt*`, `*lifecycle*`, `*plate*`, `*violation*`, `*complaint*`, `*pay*`). Có bảng đối chiếu ca cũ sang ca mới trong STATUS. Thêm ca biên:
   - chuyển trạng thái sai vai trò;
   - nộp khi chưa `notified`;
   - hoàn điểm khi `cancelled`;
   - điểm không âm.

## Nghiệm thu

- `node --test shared/test/*.test.mjs` và `node --test "outputs/hcmc-poc/test/*.test.mjs"` xanh.
- Commit cục bộ: `Luật nghiệp vụ dùng chung bằng TypeScript (M1-RULES)`.
