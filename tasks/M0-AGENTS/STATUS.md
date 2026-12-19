# M0-AGENTS — Trạng thái

Nhánh: `plan12/m0-docs`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.
Lượt code làm phần 1–4 của brief; phần 5 (lượt test) do agent khác làm.

## Tệp đã đổi

- `AGENTS.md`: viết lại làm nguồn chỉ dẫn duy nhất (65 dòng): repo gồm gì, trạng thái chuyển FastAPI → Firebase, đọc gì trước, hai lệnh `npm run agent:start <ID>` và `npm run check`, quy tắc cứng, phân vai Nhóm A/B, bảng vai trò rút gọn. Bỏ quy trình cũ và không còn chỉ dẫn push lên `main`.
- `CLAUDE.md`: còn `@AGENTS.md` và một dòng về `.claude/agents/`.
- `GEMINI.md`: tạo mới, 4 dòng trỏ về `AGENTS.md`.
- `opencode.json`: bỏ ba agent `worker-*` và tham chiếu `docs/prompts`; thêm `"instructions": ["AGENTS.md"]`, giữ `$schema`.
- `.codex/config.toml`, `.codex/hooks.json`, `.claude/settings.json`: rà, không còn tham chiếu tệp đã gỡ ở M0-DOCS; giữ giới hạn 2 luồng và hook `context.mjs`.
- `scripts/agent/context.mjs`: thông điệp đầu phiên trỏ `AGENTS.md`, `docs/agent/PLAN-2026-12.md` mục 0, `tasks/<ID>/BRIEF.md` và `npm run agent:start <ID>`.
- `scripts/agent/preflight.mjs`: đọc brief ở `tasks/<ID>/brief.json`, rơi về `work/smtf-agent/briefs/<ID>.json`; chấp nhận `specVersion` `public-demo-v1` hoặc `plan-2026-12` (trích yêu cầu từ bảng kế hoạch 12/2026); thêm vai trò `docs`. Biên nhận và kết quả vẫn ở `work/smtf-agent/`.
- `scripts/agent/start.mjs`: tạo mới, đọc brief lấy `role`, gọi preflight, in `READY` kèm mã yêu cầu, ca biên và lệnh kiểm đầu tiên. Đã thử trên Git Bash và PowerShell.
- `scripts/perf-soak-32.cjs`: chỉ thay 2 tham chiếu `docs/PERFORMANCE-24-7.md` thành `docs/agent/PLAN-2026-12.md` mục 6.
- `package.json`: tạo mới ở gốc, không dependency, scripts `agent:start`, `check`, `check:docs`.
- `tasks/_template/BRIEF.md`, `tasks/_template/brief.json`, `tasks/_template/STATUS.md`: tạo mẫu.
- `tasks/M0-AGENTS/brief.json`, `tasks/M0-DOCS/brief.json`: tạo brief JSON theo mẫu, nhánh `plan12/m0-docs`, worktree hiện tại, `baseSha` `85f7db3ec3e856e392405dd4bf2fba16ee30c688`, `specVersion` `plan-2026-12`.
- `docs/agent/RULES.md` (phần nhận việc), `docs/agent/HANDOFF.md`: cập nhật nguồn brief trong git và lệnh `npm run agent:start <ID>`.

Không sửa `.claude/agents/*`, `.codex/agents/*`, `outputs/`, `docs/agent/PUBLIC-DEMO-SPEC.md`, `docs/agent/CONTRACT-PUBLIC-DEMO.md`; không gỡ `research/`.

## Kết quả lệnh kiểm

- `node --test scripts/agent/preflight.test.mjs`: tests 4, pass 4, fail 0, cancelled 0, skipped 0.
- `node --test "outputs/hcmc-poc/test/*.test.mjs"`: tests 265, pass 265, fail 0, cancelled 0, skipped 0 (duration 713415.8756 ms; có các bộ test nặng của phiên khác chạy cùng máy).
- `npm run agent:start M0-AGENTS`: thoát mã 0, in dòng:
  `READY M0-AGENTS · mã yêu cầu: M0-AGENTS · ca biên: Brief chỉ nằm trong tasks/<ID>/brief.json vẫn chạy được, brief cũ chỉ có trong work/smtf-agent/briefs rơi về được, và specVersion lạ bị từ chối. · lệnh kiểm đầu tiên: node --test scripts/agent/preflight.test.mjs`

## Preflight và READY

Brief đọc từ `tasks/M0-AGENTS/brief.json` (`role: code`, `specVersion: plan-2026-12`, `round: 0`, `baseSha: 85f7db3ec3e856e392405dd4bf2fba16ee30c688`). Preflight xanh trên cây sạch sau commit; biên nhận ghi trong `work/smtf-agent/receipts/M0-AGENTS.code.json` (bị ignore). Đã thử thêm trong repo tạm: brief chỉ có trong `tasks/` chạy được, brief cũ trong `work/smtf-agent/briefs/` rơi về được, `specVersion` lạ bị từ chối; `npm run agent:start` chạy được trên cả Git Bash và PowerShell.

## Trạng thái

`ready` cho phần 1–4. Phần 5 (`scripts/agent/check-docs.mjs`, `check-docs.test.mjs`, bổ sung `preflight.test.mjs`, chạy `npm run check` từ đầu tới cuối) chờ lượt test.
