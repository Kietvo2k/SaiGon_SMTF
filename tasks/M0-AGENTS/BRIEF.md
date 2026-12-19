# M0-AGENTS — Một lối vào cho mọi agent

Kế hoạch: [PLAN-2026-12 §0, §9 M0, §11](../../docs/agent/PLAN-2026-12.md). Chủ: Nhóm A. Vòng sửa: 0/2.
Chạy sau M0-DOCS, trên cùng nhánh `plan12/m0-docs`. Đọc `tasks/M0-DOCS/STATUS.md`, mục "tham chiếu để lại cho M0-AGENTS".

Chia hai lượt:
- **Lượt code (DeepSeek):** phần 1 đến 4.
- **Lượt test (Haiku):** phần 5.

## Mục tiêu

Codex, Antigravity, OpenCode và Claude Code đều đọc một nguồn là `AGENTS.md`, nhận việc bằng `npm run agent:start <ID>`, kiểm bằng `npm run check`.

## Phạm vi ghi

`AGENTS.md`, `CLAUDE.md`, `GEMINI.md` (tạo mới), `opencode.json`, `.codex/config.toml`, `.codex/hooks.json`, `.claude/settings.json` (chỉ hook), `scripts/agent/`, `tasks/_template/`, `tasks/M0-*/brief.json`, `package.json` (tạo mới ở gốc, không dependency), `docs/agent/RULES.md` (chỉ phần nhận việc), `docs/agent/HANDOFF.md`.

Không sửa `.claude/agents/*`, `.codex/agents/*` (nội dung vai trò giữ nguyên), `outputs/`, `docs/agent/PUBLIC-DEMO-SPEC.md`, `docs/agent/CONTRACT-PUBLIC-DEMO.md`.

## 1. `AGENTS.md` là nguồn duy nhất

Viết lại, không quá 120 dòng, tiếng Việt có dấu, gồm:
- Repo gồm gì; trạng thái chuyển đổi: FastAPI sắp vào tag lưu trữ, Firebase thay vào.
- Đọc gì trước: `docs/agent/PLAN-2026-12.md` §0, rồi `tasks/<ID>/BRIEF.md`.
- Hai lệnh `npm run agent:start <ID>` và `npm run check`.
- Quy tắc cứng:
  - phạm vi ghi theo brief;
  - commit cục bộ, không push, không merge;
  - tối đa 2 vòng sửa;
  - chỉ dùng Firebase Emulator, không đụng project thật;
  - giữ hash 31A `c05ce91e`;
  - không chép hằng số dùng chung ngoài `shared/catalog`;
  - tiếng Việt UTF-8;
  - không commit `work/`, `var/`, `.venv*`, `node_modules/`.
- Phân vai Nhóm A và Nhóm B, kèm đường dẫn `docs/INTEGRATION.md` (sẽ có ở M4).
- Bảng vai trò rút gọn (§11 của plan).

Bỏ hẳn quy trình AUTO-RUN và mọi chỉ dẫn cho phép push lên `main`.

## 2. Tệp trỏ và cấu hình công cụ

- `CLAUDE.md`: dòng `@AGENTS.md`, cộng một dòng về `.claude/agents/`.
- `GEMINI.md`: 3–5 dòng, bảo đọc `AGENTS.md` (Antigravity/Gemini đọc tệp này).
- `opencode.json`: bỏ 3 agent `worker-*` và mọi tham chiếu `docs/prompts`; thêm `"instructions": ["AGENTS.md"]`. Giữ `$schema`.
- `.codex/config.toml` và `.codex/hooks.json`: bỏ tham chiếu tệp đã gỡ ở M0-DOCS nếu có; giữ giới hạn 2 luồng.
- `scripts/agent/context.mjs`: thông điệp đầu phiên trỏ `AGENTS.md`, `PLAN-2026-12.md` và `tasks/<ID>/BRIEF.md`.

## 3. Brief nằm trong git

- `scripts/agent/preflight.mjs` đọc brief ở `tasks/<ID>/brief.json`.
  - Nếu không có, rơi về `work/smtf-agent/briefs/<ID>.json` để tương thích.
  - Biên nhận và kết quả vẫn ghi ở `work/smtf-agent/` (đã bị ignore).
- Chấp nhận `specVersion` là `public-demo-v1` hoặc `plan-2026-12`.
- Thêm vai trò `docs` nếu cần cho lát chỉ sửa tài liệu.
- `tasks/_template/`: `BRIEF.md` (mục tiêu, phạm vi ghi, việc, nghiệm thu, ước tính quota), `brief.json` (đủ trường preflight yêu cầu), `STATUS.md` (vòng, kết quả lệnh kiểm, blocked/ready).
- Tạo `brief.json` cho `M0-DOCS` và `M0-AGENTS` theo mẫu, khớp nhánh và worktree hiện tại.

## 4. `package.json` gốc

Không có dependency. Scripts:
- `agent:start`: chạy `node scripts/agent/start.mjs <ID>`. Script này đọc `tasks/<ID>/brief.json` để lấy vai trò rồi gọi preflight.
- `check`: chạy `check:docs`, sau đó `node scripts/hardtest/run.mjs --profile ci`.
- `check:docs`: chạy `node scripts/agent/check-docs.mjs` (viết ở phần 5).

## 5. Lượt test (Haiku)

- `scripts/agent/check-docs.mjs`:
  - mọi link Markdown tương đối trong repo (trừ `node_modules`, `outputs/**/data`, `Proj_SmartTraffic`, `research`) trỏ tới tệp tồn tại;
  - `CLAUDE.md` và `GEMINI.md` trỏ `AGENTS.md`;
  - `opencode.json` không tham chiếu tệp không tồn tại.
  Thoát mã khác 0 khi lỗi, in danh sách lỗi.
- `scripts/agent/check-docs.test.mjs` và bổ sung `scripts/agent/preflight.test.mjs` cho các ca:
  - brief đọc từ `tasks/`;
  - rơi về `work/`;
  - sai `specVersion`;
  - link gãy bị bắt.
- Chạy `npm run check` từ đầu tới cuối; dán dòng tổng kết vào `tasks/M0-AGENTS/STATUS.md`.

## Nghiệm thu

- `npm run check` xanh.
- `npm run agent:start M0-AGENTS` in `READY`.
- Không còn chuỗi `AUTO-RUN` hay `docs/prompts` trong tệp cấu hình agent.
- Commit cục bộ: `Một lối vào AGENTS.md cho mọi agent (M0-AGENTS)`.
