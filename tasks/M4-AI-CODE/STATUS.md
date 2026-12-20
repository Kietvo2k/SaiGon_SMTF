# M4-AI-CODE — Trạng thái

Nhánh: `plan12/m4-ai-code`. Ngày: 2026-12-20. Base: `6d4122842f06f4bfffaf420c6f87620bd9823eac`. Mã yêu cầu: `M4-MODEL-SLOT` (PLAN-2026-12 chưa có mã `M4-AI-CODE`, nên brief.json dùng mã này theo chỉ dẫn). Spec: `plan-2026-12`. Hash hợp đồng `docs/agent/CONTRACT-PUBLIC-DEMO.md`: `6932430e268e71514c222d43194fd75f7c72280f3cd18f4fe70db477a808ba7f`. Hash đặc tả `docs/agent/PUBLIC-DEMO-SPEC.md` (sau sửa): `66f8f506dd0de608092824985488bc84de829298f323e60db15df6b3870a2a42`. Vòng sửa: 0/2. Commit cục bộ, chưa push, không merge, không đổi nhánh.

## Quyết định

- Đường chọn detector: không có cờ. Web 3D (`outputs/hcmc-poc/smart-app-32.js:300`) luôn dùng `createPerception32` từ `violation-perception-32.js`. Đây là bản code, đọc xe, biển số, nút và khoảng cách từ trạng thái sim (ground truth của cảnh).
- Worker ONNX (`shared/ai/onnx-worker.ts`, `createWorkerDetector`) chưa được nối vào UI nào; chỉ `scripts/model/eval.mjs` và test dùng. Vì vậy "đổi sang ONNX" hiện chưa có tham số. Nối khe vào UI thuộc lát tích hợp sau, không thuộc lát này.
- Mặc định là bản code, và đã đúng như vậy trong mã hiện tại. Lát chỉ ghi quyết định vào DECISIONS, đặc tả AI-01, `models/README.md`, `docs/INTEGRATION.md`. Không sửa mã sản phẩm.
- Ca BLOCKED của mô hình dùng `skip` có lý do "BLOCKED: chờ mô hình Nhóm B…". Xem rủi ro bên dưới về cách cổng tính.
- Test bản code chạy 60 s sim trên cảnh mẫu (cùng setup `perception-32.test.mjs`), không gọi mạng. Lần chạy ~2,4 s; ca tất định chạy hai lần ~4,9 s.

## Tệp đã đổi

- `scripts/hardtest/release/AI-01.test.mjs`: thêm ca bản code (phát hiện có xe, biển, nút, camera, khoảng cách, độ tin cậy); thêm ca tất định; ca mô hình thành `skip` BLOCKED khi chưa có `model.onnx`; giữ ca ground truth và ca META (manifest sai SHA-256 bị bắt).
- `docs/agent/DECISIONS.md`: mục "Bổ sung ngày 20/12/2026 (M4-AI-CODE)".
- `docs/agent/PUBLIC-DEMO-SPEC.md`: AI-01 thêm dòng "Mặc định (M4-AI-CODE)".
- `models/README.md`, `docs/INTEGRATION.md`: một câu về trạng thái chờ mô hình.
- `tasks/M4-AI-CODE/brief.json` (tạo từ template), `tasks/M4-AI-CODE/STATUS.md`.

## Kết quả lệnh kiểm

- `npm run agent:start M4-AI-CODE`: READY, mã yêu cầu M4-MODEL-SLOT.
- `node --test scripts/hardtest/release/AI-01.test.mjs`:
  `tests 5 · pass 4 · fail 0 · skipped 1` (ca skip là mô hình, BLOCKED chờ Nhóm B). Ca bản code, ca tất định, ca ground truth và ca META đều PASS.
- `npm run check:docs` (`node scripts/agent/check-docs.mjs`): `104 tệp .md, 161 link tương đối, 0 lỗi`.
- Không chạy `npm run check` đầy đủ, không chạy test sim 3D diện rộng, theo brief.
- Không cài `node_modules` (worktree chưa có); suite này không cần dependency npm.

## Rủi ro và việc còn lại

- **Chưa đạt yêu cầu "AI-01 không còn FAIL":** cổng `scripts/hardtest/checks.mjs` coi mọi `# SKIP` của TAP là `incomplete` và trả FAIL (`incomplete-tests`). Vì vậy khi chạy qua `run.mjs --profile release`, AI-01 vẫn FAIL, với lý do khác (không còn do thiếu tệp). Muốn có BLOCKED thật phải nhận diện dòng `# SKIP BLOCKED:` trong `checks.mjs`. Tệp đó nằm ngoài phạm vi lát và thuộc M5-GATE, nên không sửa; cần chủ repo quyết định.
- Ca mô hình sẽ chạy thật khi Nhóm B thả `models/yolox-nano/model.onnx` đúng SHA `c789161e…`; hiện chưa kiểm được.
- Bản code không có ground truth nhãn độc lập như mô hình; test chỉ kiểm định dạng, vị trí và tất định, không kiểm độ chính xác.

## Trạng thái

`ready` cho phần nằm trong phạm vi. Mục "AI-01 không còn FAIL trong cổng" còn mở, chờ quyết định về `checks.mjs` (xem rủi ro).
