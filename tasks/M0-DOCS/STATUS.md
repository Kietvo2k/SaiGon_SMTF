# M0-DOCS — Trạng thái

Nhánh: `plan12/m0-docs`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.

## Preflight

`node scripts/agent/preflight.mjs --task M0-DOCS --role code` **không chạy được**: lỗi `ENOENT` vì thiếu `work/smtf-agent/briefs/M0-DOCS.json`. Tệp này do điều phối viên tạo khi giao việc, nên agent không tự tạo. Lát được làm theo `tasks/M0-DOCS/BRIEF.md` theo yêu cầu trực tiếp của người dùng. Cần điều phối viên tạo brief JSON rồi chạy preflight `--verify` để nghiệm thu.

## Tệp đã gỡ khỏi cây git (19 tệp)

Gỡ bằng `git rm -r`, nội dung vẫn còn trong tag `archive/docs-2026-12` trên commit `85f7db3`:

- `docs/agent/BACKLOG-2026-10-22-ux-nghiep-vu.md`
- `docs/agent/HANDOFF-2026-10.md`
- `docs/agent/IMPLEMENTATION-2026-10-22-smart-traffic-package.md`
- `docs/agent/OPENCODE-REVIEW-2026-10-22.md`
- `docs/agent/QA-BROWSER-2026-10-22.md`
- `docs/prompts/` (9 tệp: README, A1, AUTO-RUN, DEMAND, PERF, PRIORITY, PUBLIC-DEMO-CORE, PUBLIC-DEMO-UI, SMALL)
- `docs/superpowers/` (4 tệp: 2 spec, 2 plan)
- `docs/PERFORMANCE-24-7.md`

Bỏ theo dõi, giữ tệp trên máy (`git rm -r --cached work`): **820 tệp** trong `work/`. Đã thêm `work/` vào `.gitignore`. `work/smtf-agent/` vẫn nằm trên đĩa để preflight đọc.

## Link đã sửa

- `README.md`: 5 chỗ. Link tới `docs/prompts/README.md` (2 chỗ), `QA-BROWSER`, `BACKLOG` (2 chỗ), `IMPLEMENTATION`. Đã bỏ link và ghi "(lưu trong tag archive/docs-2026-12)".
- `docs/agent/HANDOFF.md`: 2 chỗ. Link tới `HANDOFF-2026-10`, `IMPLEMENTATION`, `BACKLOG`, và `../prompts/PUBLIC-DEMO-UI.md`, `../prompts/PUBLIC-DEMO-CORE.md`.
- `docs/agent/RULES.md`: 1 chỗ. Link `../prompts/README.md`.

Kiểm link: quét 47 tệp `.md` đang theo dõi (trừ `research/`, `work/`). Còn 5 link hỏng, đều trong `Proj_SmartTraffic/` (đường dẫn tuyệt đối `file:///c:/AI_Bach/...`), có trước lát này và nằm ngoài phạm vi.

## Tham chiếu để lại cho M0-AGENTS (không sửa trong lát này)

Trong code, script và cấu hình, không phải Markdown:

- `opencode.json:5` và `:10`: mô tả agent trỏ `docs/prompts/AUTO-RUN.md`.
- `scripts/perf-soak-32.cjs:117` và `:551`: chú thích và chuỗi báo cáo trỏ `docs/PERFORMANCE-24-7.md`.
- `tasks/M0-AGENTS/BRIEF.md` là brief của lát khác, không cần sửa.

Tham chiếu tới `work/` (đường dẫn local, tệp vẫn có trên máy; người khác clone sẽ không thấy):

- `docs/agent/HANDOFF.md:8`, `:29`; `docs/agent/RULES.md:9`, `:19`, `:56`, `:61`, `:64`: `work/smtf-agent/...`, là thư mục trạng thái của preflight.
- `docs/deploy-public.md:33`, `docs/qa-public-demo.md:38`: `work/smtf-agent/release/`.
- `docs/maintenance.md:15`: ghi `work/` là dữ liệu cục bộ.
- `outputs/hcmc-poc/RELEASE-QA-31A.md`, `outputs/hcmc-poc/VISUAL-RUNTIME-31.md`: đọc `work/rel-metrics.json`, `work/rel-acceptance.md`.
- `outputs/hcmc-poc/test/demand-measure-32.test.mjs:15`, `:52`, `:62`: test ghi vào `work/demand-1/`. Thư mục này sẽ được tạo khi chạy, nên không ảnh hưởng.
- `scripts/kpi-ab-32.mjs:3-4`, `:32`; `scripts/clean_workspace.py:18-21`; `outputs/hcmc-poc/scripts/qa-project-hygiene.cjs:34`; `outputs/hcmc-poc/scripts/qa-capture-32.cjs:7`.
- `docker/smoke.py:46` chặn `/work/` trong image, nên không ảnh hưởng.

## Thư mục `research/` (báo cáo, không gỡ)

`research/` có 106 tệp đang theo dõi, 62 MB, 10 thư mục con. Số tệp theo thư mục: `vibecode-18` 43, `hcmc-flood-digital-twin` 28, `vibecode-31-release` 17, `vibecode-31-traffic` 5, `vibecode-31-j` 4, `vibecode-22-building-gap` 3, `vibecode-17` 3, `vibecode-31-bridge` 1, `hcmc-visual-spectrum-26` 1, `baseline-30b` 1.

Các tệp code và test đọc từ `research/` gốc. Nếu gỡ `research/`, các mục này sẽ hỏng:

- `outputs/hcmc-poc/scripts/qa-traffic-31.cjs:62-63`: **assert** `research/vibecode-31-traffic/cpu-base30b.json` tồn tại.
- `outputs/hcmc-poc/scripts/qa-flood-25a.cjs:8`: dùng `research/hcmc-flood-digital-twin/refinery/hcmc-flood-sources`.
- `outputs/shared/digital-twin-core/tests/cog-18.cjs:4`: gọi `research/vibecode-18/qa/make-cog-fixtures.py`.
- `outputs/shared/digital-twin-core/scripts/prepare-surfaces-18.py:24`: `research/vibecode-18/evidence-source-owned`.
- `GIT-DATA-PACKAGING.md:19`, `:22`: `research/vibecode-18/qa/verify-release.py`.
- `outputs/hcmc-poc/data/surface-18/manifest.json:413`, `official-source-leads.json:5`, `:1182`, `:1192`: đường dẫn dữ liệu nguồn.
- `outputs/hcmc-poc/data/google-height-provenance.json:13-14` và `outputs/hcmc-poc/data/times-facade-16d.js:1`: đường dẫn `research/snapshots/...` (ảnh và manifest provenance).
- `outputs/hcmc-poc/VISUAL-RUNTIME-31.md` và `RELEASE-QA-31A.md`: ảnh "sau" nằm ở `../../research/vibecode-31-release/` và `research/vibecode-31-g3/`.
- Chú thích, không gãy test: `qa-density-31.cjs:34`, `qa-road-traffic-31.cjs:20`, `qa-traffic-31.cjs:14`.
- `.gitattributes:2`, `:8`: thuộc tính `-text`/`-whitespace` theo đường dẫn `research/`.

Trong `docs/maintenance.md:14` đã có chính sách giữ `research/` làm tư liệu, loại khỏi image. Điều phối viên cần quyết định có gỡ hay giữ `research/`.

## Kết quả kiểm

- `node --test scripts/agent/preflight.test.mjs`: tests 4, pass 4, fail 0, cancelled 0, skipped 0.
- `node --test "outputs/hcmc-poc/test/*.test.mjs"`: tests 265, pass 265, fail 0, cancelled 0, skipped 0 (khoảng 463 giây; một test chạy 5 phút).
- `git status`: 19 tệp xoá, 820 tệp `work/` bỏ theo dõi, 3 tệp `.md` đổi link, `.gitignore` và tệp `tasks/M0-DOCS/STATUS.md` mới.
