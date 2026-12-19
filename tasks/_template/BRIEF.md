# <ID> — <Tên lát>

Kế hoạch: [PLAN-2026-12 §0, §9 M0](../../docs/agent/PLAN-2026-12.md). Chủ: Nhóm A. Người làm: <vai-trò>. Vòng sửa: 0/2.

## Mục tiêu

<một đoạn ngắn nêu kết quả cần đạt và vì sao>

## Làm việc ở đâu

Worktree `<đường dẫn>`, nhánh `<tên nhánh>`, base SHA `<SHA>`. Commit cục bộ, không push, không merge, không đổi nhánh.

## Phạm vi ghi

- `<tệp hoặc thư mục được sửa>`

Không sửa ngoài danh sách trên. Chép cùng danh sách vào `writablePaths` của `brief.json`.

## Việc cần làm

1. <bước 1>
2. <bước 2>
3. <bước 3>

## Nghiệm thu

- `npm run agent:start <ID>` in `READY` kèm mã yêu cầu, ca biên và lệnh kiểm đầu tiên.
- `npm run check` xanh; ghi dòng tổng kết vào `tasks/<ID>/STATUS.md`.
- Commit cục bộ: `<message tiếng Việt có dấu> (<ID>)`.

## Ước tính quota

- Đọc: <số tệp / phạm vi>.
- Sửa: <số tệp>.
- Kiểm: <lệnh và thời gian dự kiến>.
