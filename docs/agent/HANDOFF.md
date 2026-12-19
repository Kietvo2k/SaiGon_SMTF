# Bàn giao SaiGon SMTF

**Nguồn hiện trạng:** [PLAN-2026-12](PLAN-2026-12.md) và các thư mục `tasks/<ID>/`. Bàn giao không chép lại trạng thái chi tiết; khi cần biết lát nào đang làm, đã xong hay còn nợ gì, đọc kế hoạch §9–§12 và `tasks/<ID>/STATUS.md` của từng lát.

## Đọc trước khi tiếp tục

Từ `M0-AGENTS`, nguồn chỉ dẫn chung là [AGENTS.md](../../AGENTS.md). Mỗi lát có `tasks/<ID>/BRIEF.md`, `tasks/<ID>/brief.json` và `tasks/<ID>/STATUS.md` (nếu đã làm). Nhận việc bằng `npm run agent:start <ID>` và kiểm bằng `npm run check`. Preflight ghi receipt, kết quả trong `work/smtf-agent/`; brief cũ chỉ còn trong `work/smtf-agent/briefs/<ID>.json` là đường rơi tương thích.

1. Đọc [PLAN-2026-12](PLAN-2026-12.md) mục 0 và mục 11, rồi [đặc tả v2](PUBLIC-DEMO-SPEC.md), [hợp đồng v2](CONTRACT-PUBLIC-DEMO.md) và [quy tắc điều phối](RULES.md). Xem [quyết định mới nhất](DECISIONS.md) khi một tài liệu cũ diễn giải khác.
2. Chọn lát trong bảng §9 của kế hoạch; đọc `tasks/<ID>/BRIEF.md` và `tasks/<ID>/STATUS.md` nếu đã có. Mỗi brief chỉ rõ phạm vi ghi, việc cần làm và nghiệm thu.
3. Khi khôi phục sau compact hoặc đổi agent, đọc lại brief và trạng thái của lát vòng trước. Tiếp tục từ lần kiểm chưa đạt, tránh lặp lại việc đã nghiệm thu.

## Mốc hiện tại

- Kế hoạch [PLAN-2026-12](PLAN-2026-12.md) đã chốt hạ tầng đích: Vercel Hobby (build từ GitHub) + Firebase Spark (Firestore, Realtime Database, Auth, Vercel Functions, Security Rules); bỏ Cloudflare Pages, FastAPI và Cloud Functions.
- `M0` đã dọn repo và lối vào agent. `M1-SPEC` chốt đặc tả và hợp đồng v2 (`specVersion: "plan-2026-12"`); các lát M1–M5 sau dùng v2.
- Thứ tự thực hiện: `M0 → M1 → (M2 ∥ M3) → M4 → M5` (PLAN §9). Mỗi lát có đúng một chủ, một phạm vi ghi, tối đa hai vòng sửa sau lần kiểm đầu.
- Bất biến chung: hash hồi quy 31A `c05ce91e` (sim 300 bước, không tham số); chỉ dùng Firebase Emulator, không ghi project Firebase thật trừ `M5-DEPLOY`; không commit `work/`, `var/`, `.venv*`, `node_modules/`.

Lịch sử tháng 10 và báo cáo cũ nằm trong tag `archive/docs-2026-12`; FastAPI/SQLite vào tag `archive/fastapi-2026-12` ở `M1-FUNCTIONS`.

## Bàn giao bắt buộc

- Commit cục bộ tệp đúng phạm vi brief, message tiếng Việt có dấu. Không push, không merge, không đổi nhánh.
- Cập nhật `tasks/<ID>/STATUS.md`: vòng sửa đã dùng, tệp đã đổi, quyết định, kết quả lệnh kiểm (dán dòng tổng kết), trạng thái `ready` hoặc `blocked` kèm chẩn đoán.
- Vai trò `planner`, `review`, `browser-qa` chỉ đọc và ghi kết quả ở vùng `work/smtf-agent/` bỏ qua bởi Git; phần kết luận dài hạn đưa vào tài liệu của lát. Quy trình đầy đủ ở [RULES.md](RULES.md).
