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

`ready` cho phần 1–4. Lượt test (phần 5) đã làm: `check-docs.mjs` và `check-docs.test.mjs` mới, `preflight.test.mjs` thêm 3 ca, `npm run check:docs` xanh. Chưa chạy `npm run check` đầy đủ (máy đang tải nặng; theo yêu cầu lượt test chỉ chạy `node --test`).

## Lượt test (phần 5)

Tệp đã thêm hoặc đổi:
- `scripts/agent/check-docs.mjs`: không dependency. Quét `.md` trong repo, bỏ `node_modules`, `.git`, `work`, `research`, `var`, `Proj_SmartTraffic`, `.venv*`, và `data`/`vendor` dưới `outputs/`. Kiểm link Markdown tương đối (bỏ URL, mailto, neo `#`, khối mã và mã nội dòng); CLAUDE.md có `@AGENTS.md`, GEMINI.md trỏ `AGENTS.md`; opencode.json không tham chiếu tệp thiếu. Có lỗi thì in `tệp:dòng` và thoát 1.
- `scripts/agent/check-docs.test.mjs` (mới, 5 ca): repo đạt; bắt link gãy kèm đúng tệp và dòng; bắt link ra ngoài repo; CLAUDE.md/GEMINI.md; opencode.json thiếu tệp hoặc JSON hỏng. Dùng thư mục tạm.
- `scripts/agent/preflight.test.mjs`: thêm 3 ca: đọc brief từ `tasks/` và ưu tiên nó hơn `work/`; rơi về `work/smtf-agent/briefs/`; từ chối `specVersion` lạ.
- Không sửa tài liệu nào: `npm run check:docs` không báo link gãy trong tài liệu hiện hành.

Kết quả:
- `npm run check:docs`: `check-docs: 39 tệp .md, 93 link tương đối, 0 lỗi.`
- `node --test scripts/agent/*.test.mjs`: tests 12, pass 12, fail 0, cancelled 0, skipped 0.
- `npm run check` đầy đủ: chưa chạy, theo yêu cầu lượt test.
