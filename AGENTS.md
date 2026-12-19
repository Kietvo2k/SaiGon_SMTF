# SaiGon SMTF

Một nguồn chỉ dẫn cho mọi agent (Codex, Antigravity, OpenCode, Claude Code): tệp này.
`CLAUDE.md`, `GEMINI.md` và cấu hình công cụ chỉ trỏ về đây.

## Repo gồm gì

- `outputs/hcmc-poc`: mô phỏng 3D thành phố và trạm giao thông.
- `outputs/smart-traffic/web`: hai web React (người dân, cán bộ).
- `outputs/smart-traffic/backend`: FastAPI + SQLite hiện có, sắp chuyển vào tag
  `archive/fastapi-2026-12`; Firebase (Firestore, RTDB, Auth, Emulator) thay vào.
- `scripts/agent`, `scripts/hardtest`: công cụ nhận việc và cổng kiểm.
- `tasks/<ID>/`: brief, trạng thái và brief JSON của từng lát.
- `docs/agent/`: kế hoạch, quy tắc, đặc tả, hợp đồng. Tài liệu tháng 10 cũ lưu
  trong tag `archive/docs-2026-12`.
- `research/`: tư liệu nghiên cứu, giữ nguyên.

## Đọc gì trước

1. [PLAN-2026-12](docs/agent/PLAN-2026-12.md) mục 0 và mục 11.
2. `tasks/<ID>/BRIEF.md` của lát được giao (và `tasks/<ID>/STATUS.md` nếu đã có).
3. Khi cần chi tiết: [RULES](docs/agent/RULES.md), [HANDOFF](docs/agent/HANDOFF.md),
   [đặc tả](docs/agent/PUBLIC-DEMO-SPEC.md), [hợp đồng](docs/agent/CONTRACT-PUBLIC-DEMO.md).

## Hai lệnh

- `npm run agent:start <ID>`: đọc `tasks/<ID>/brief.json`, gọi preflight và in `READY`
  kèm mã yêu cầu, một ca biên và lệnh kiểm đầu tiên.
- `npm run check`: chạy `check:docs` rồi cổng `node scripts/hardtest/run.mjs --profile ci`.

## Quy tắc cứng

- Chỉ sửa trong phạm vi ghi của brief; chạm tệp ngoài phạm vi là lỗi chặn.
- Commit cục bộ trên nhánh của worktree. Không push, không merge, không đổi nhánh.
- Tối đa 2 vòng sửa sau lần kiểm đầu tiên; quá thì ghi `blocked` kèm chẩn đoán vào
  `tasks/<ID>/STATUS.md`.
- Chỉ dùng Firebase Emulator. Không đụng project Firebase thật (trừ lát `M5-DEPLOY`).
- Giữ hash hồi quy 31A `c05ce91e` (sim 300 bước, không tham số).
- Không chép hằng số dùng chung ra ngoài `shared/catalog`; dữ liệu chung sinh từ đó.
- Tiếng Việt có dấu, tệp UTF-8. Tên API, biến và mã yêu cầu giữ nguyên.
- Không commit `work/`, `var/`, `.venv*`, `node_modules/`; chỉ stage tệp của lát.
- Người review khác người viết code. Điều phối viên tích hợp và phát hành.

## Hai nhóm

- **Nhóm A (chủ repo):** sửa, refactor, nâng cấp, cải thiện. Claude điều phối, agent
  của chủ repo làm.
- **Nhóm B (dùng Codex, Antigravity, OpenCode):** train mô hình, nối dịch vụ ngoài vào
  khe Nhóm A chừa sẵn. Đọc `docs/INTEGRATION.md` (có từ lát `M4-PORTS`) và `AGENTS.md`.

## Vai trò rút gọn

| Vai trò | Việc | Kết quả |
|---|---|---|
| `planner` | Đọc spec, hợp đồng, mã; tìm lỗ hổng kế hoạch | Rủi ro, ca biên, thứ tự |
| `code` | Thực hiện lát trong phạm vi brief | Commit cục bộ, ghi chú, lệnh tái hiện |
| `docs` | Lát chỉ sửa tài liệu | Commit cục bộ, trạng thái lát |
| `hardtest` | Viết suite chấp nhận từ đặc tả | Commit test, bảng yêu cầu → test |
| `meta` | Kiểm runner và bộ test bằng ca lỗi có kiểm soát | Báo cáo đỏ/xanh có bằng chứng |
| `cross` | Tính độc lập, fixture riêng | Script chéo, kết quả ca lỗi |
| `review` | Chỉ đọc diff, test, meta, chéo | Mục lệch spec, lỗ hổng xanh giả |
| `browser-qa` | Chỉ đọc, thao tác luồng thật trên trình duyệt | SHA/URL, bước, ảnh/trace |

Vai trò `planner`, `hardtest`, `meta`, `cross`, `review`, `browser-qa` bắt buộc cho lát
có nhãn `critical` (`M1-*`, `M2-STATION`, `M3-PAY`, `M5-*`).
