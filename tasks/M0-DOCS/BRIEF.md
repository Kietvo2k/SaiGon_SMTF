# M0-DOCS — Gỡ docs cũ và log khỏi cây git

Kế hoạch: [PLAN-2026-12 §9 M0](../../docs/agent/PLAN-2026-12.md). Chủ: Nhóm A. Người làm: Haiku. Vòng sửa: 0/2.

## Mục tiêu

Agent mới chỉ thấy tài liệu hiện hành, không tốn quota đọc tài liệu cũ. Nội dung cũ vẫn lấy lại được qua tag `archive/docs-2026-12` do điều phối viên tạo trên commit nền.

## Làm việc ở đâu

Trong worktree được giao, nhánh `plan12/m0-docs`. Commit cục bộ, không push.

## Phạm vi ghi

`docs/`, `.gitignore`, `README.md` (chỉ sửa link), `docs/agent/HANDOFF.md` (chỉ sửa link). Gỡ khỏi git bằng `git rm -r --cached` hoặc `git rm -r`, theo danh sách dưới.

## Danh sách

**Gỡ khỏi cây** (`git rm -r`):
- `docs/agent/BACKLOG-2026-10-22-ux-nghiep-vu.md`
- `docs/agent/HANDOFF-2026-10.md`
- `docs/agent/IMPLEMENTATION-2026-10-22-smart-traffic-package.md`
- `docs/agent/OPENCODE-REVIEW-2026-10-22.md`
- `docs/agent/QA-BROWSER-2026-10-22.md`
- `docs/prompts/`
- `docs/superpowers/`
- `docs/PERFORMANCE-24-7.md` (đã thay bằng PLAN-2026-12 §6)

**Chỉ bỏ theo dõi, giữ tệp trên máy** (`git rm -r --cached`, rồi thêm vào `.gitignore`): `work/`. Lưu ý `work/smtf-agent/` là thư mục trạng thái của `scripts/agent/preflight.mjs`; preflight vẫn phải chạy được khi `work/` bị ignore.

**Không gỡ, chỉ báo cáo:** `research/` (62 MB, 106 tệp đang theo dõi). Tìm xem code, test hoặc script nào tham chiếu tới `research/`, rồi ghi danh sách vào `tasks/M0-DOCS/STATUS.md` để điều phối viên quyết định.

**Giữ nguyên:** `docs/agent/{PLAN-2026-12,DECISIONS,RULES,HANDOFF,PUBLIC-DEMO-SPEC,CONTRACT-PUBLIC-DEMO}.md`, `docs/agent/assets/`, `docs/agent/fixtures/`, `docs/{architecture,deploy-public,maintenance,qa-public-demo,runbook}.md`.

## Sau khi gỡ

1. Tìm mọi link Markdown và mọi chuỗi đường dẫn trong toàn repo (trừ `node_modules`, `outputs/**/data`, `Proj_SmartTraffic`) trỏ tới tệp đã gỡ.
   - Link trong tài liệu còn giữ: sửa để trỏ tới `PLAN-2026-12.md`, hoặc bỏ link và ghi "(lưu trong tag archive/docs-2026-12)".
   - Tham chiếu trong code, script hoặc cấu hình (vd. `opencode.json` trỏ `docs/prompts/AUTO-RUN.md`): KHÔNG sửa, chỉ liệt kê vào `STATUS.md` (thuộc lát M0-AGENTS).
2. Chạy `node --test scripts/agent/preflight.test.mjs` và `node --test "outputs/hcmc-poc/test/*.test.mjs"`. Cả hai phải xanh.
3. Ghi `tasks/M0-DOCS/STATUS.md`: các tệp đã gỡ, các link đã sửa, tham chiếu để lại cho M0-AGENTS, kết quả hai lệnh test (dán dòng tổng kết), báo cáo `research/`.
4. Commit cục bộ với message tiếng Việt: `Gỡ docs cũ và log khỏi cây git (M0-DOCS)`.
