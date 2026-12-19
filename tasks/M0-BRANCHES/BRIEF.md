# M0-BRANCHES — Lập bảng nhánh và worktree

Kế hoạch: [PLAN-2026-12 §9 M0](../../docs/agent/PLAN-2026-12.md). Chủ: Nhóm A. Người làm: Haiku. Vòng sửa: 0/2.

## Mục tiêu

Lập bảng phân loại mọi worktree và nhánh cục bộ để chủ repo duyệt. **Không xoá, không gắn tag, không checkout, không sửa nhánh nào.**

## Phạm vi ghi

Chỉ tạo đúng một tệp: `tasks/M0-BRANCHES/REPORT.md`. Mọi lệnh git khác phải là lệnh chỉ đọc (`worktree list`, `branch`, `log`, `merge-base`, `rev-list`, `for-each-ref`, `status`).

## Việc cần làm

1. `git worktree list --porcelain`: với mỗi worktree, ghi đường dẫn, nhánh hoặc trạng thái detached, có thay đổi chưa commit không (`git -C <path> status --porcelain | wc -l`), và đường dẫn còn tồn tại hay không.
2. `git for-each-ref refs/heads`: với mỗi nhánh, ghi
   - commit cuối và ngày;
   - đã nằm trọn trong `main` chưa (`git merge-base --is-ancestor <nhánh> main`);
   - số commit chưa có trong `main` (`git rev-list --count main..<nhánh>`);
   - có upstream trên `origin` không;
   - có worktree nào đang dùng không.
3. Phân loại mỗi nhánh vào một trong ba nhóm:
   - `XOÁ`: đã gộp vào `main`, hoặc 0 commit riêng.
   - `LƯU TAG`: còn commit riêng và có vẻ có giá trị (nhánh `codex/draft-public-demo-*`, `core-*`, `ui-slice-*` mới nhất, nhánh đã push).
   - `HỎI`: không chắc.
   Đề xuất tên tag dạng `archive/<tên-nhánh-thay-/-bằng-->`.
4. Worktree đề xuất xoá khi nhánh của nó thuộc `XOÁ` hoặc `LƯU TAG` và không có thay đổi chưa commit. Worktree có thay đổi chưa commit luôn xếp `HỎI`.

## Đầu ra

`REPORT.md` bằng tiếng Việt có dấu, UTF-8, gồm:
- Tóm tắt số lượng theo nhóm.
- Bảng worktree.
- Bảng nhánh.
- Cuối tệp là danh sách lệnh đề xuất (tag, `git worktree remove`, `git branch -D`) để điều phối viên chạy **sau khi chủ repo duyệt**. Bản thân agent không chạy các lệnh này.
