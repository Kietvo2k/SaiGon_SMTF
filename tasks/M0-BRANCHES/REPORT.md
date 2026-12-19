# M0-BRANCHES — Bảng nhánh và worktree

Lập ngày 2026-12-20 bằng lệnh git chỉ đọc. Chưa xoá, chưa gắn tag, chưa checkout, chưa sửa nhánh nào.
Mốc so sánh: `main` = `3f0c828` (origin/main). Nhánh `main` không nằm trong bảng nhánh.

## Tóm tắt

| Nhóm | Số nhánh |
|---|---|
| XOÁ | 12 |
| LƯU TAG | 57 |
| HỎI | 32 |
| **Tổng nhánh (không kể main)** | **101** |

Worktree: 25 mục (kể cả worktree chính và các worktree HEAD tách). Đề xuất xoá: **1** (`cerith`). Giữ hoặc HỎI: **24** (1 worktree chính, 23 cần chủ repo quyết).

## Quy tắc đã dùng

- **XOÁ**: đã nằm trọn trong `main` (`merge-base --is-ancestor`) hoặc `main..<nhánh>` = 0 commit.
- **LƯU TAG**: chưa gộp, còn commit riêng, và thuộc `codex/core-*`, `codex/public-demo-core`, `codex/public-demo-ui`, hoặc vòng mới nhất của ui-slice (`codex/ui-slice-03-r2-*`, `codex/ui-slice-04-r2-*`). Tag đề xuất theo dạng `archive/<tên, `/` đổi thành `-`>`.
- **HỎI**: mọi nhánh còn lại. Worktree có thay đổi chưa commit, HEAD tách, hoặc nhánh thuộc HỎI đều xếp HỎI.
- **Lệch so với gợi ý trong brief**:
  - `codex/draft-public-demo-core|release|ui` đã gộp vào `main` với 0 commit riêng nên xếp **XOÁ** theo định nghĩa. Brief gợi ý LƯU TAG cho nhóm này.
  - `codex/smart-traffic-package` đã gộp và có upstream `origin/codex/smart-traffic-package`. Xoá nhánh local không mất dữ liệu trên origin, xếp **XOÁ**.
  - `Kietvo2k/saigon-3d-city-visual` (worktree `crinoid`) đã gộp nên nhánh xếp XOÁ, nhưng worktree có **721 thay đổi chưa commit** nên xếp HỎI. Theo memory, `crinoid` là worktree làm việc 31A.
  - `codex/ui-slice-03-r2-candidate` (SHA `619eed5`) trùng SHA với `codex/ui-ack-redesign-*` và `codex/ui-recovery-v1` (nhóm HỎI). Vẫn xếp LƯU TAG theo quy tắc vòng r2; chủ repo có thể đổi.

## Bảng worktree

| Đường dẫn | Nhánh | Tồn tại | Thay đổi chưa commit | Nhóm nhánh | Đề xuất |
|---|---|---|---|---|---|
| `F:/File/FileLapTrinhF/SaiGon_SMTF` | `main` | Có | 3 | - | Giữ (worktree chính) |
| `C:/Users/Admin/.codex/worktrees/gate-recovery-code/SaiGon_SMTF` | `codex/gate-recovery-code` | Có | 2 | **XOÁ** | HỎI (có 2 thay đổi chưa commit) |
| `C:/Users/Admin/.codex/worktrees/public-demo-core/SaiGon_SMTF` | `codex/draft-public-demo-core` | Có | 2 | **XOÁ** | HỎI (có 2 thay đổi chưa commit) |
| `C:/Users/Admin/.codex/worktrees/public-demo-release/SaiGon_SMTF` | `codex/draft-public-demo-release` | Có | 15 | **XOÁ** | HỎI (có 15 thay đổi chưa commit) |
| `C:/Users/Admin/.codex/worktrees/public-demo-ui/SaiGon_SMTF` | `codex/draft-public-demo-ui` | Có | 16 | **XOÁ** | HỎI (có 16 thay đổi chưa commit) |
| `C:/Users/Admin/AppData/Local/CodexLauncher/cli-home/worktrees/dcd7/tautog` | (HEAD tách `1599347`) | Có | 1 | - | HỎI (HEAD tách, không có nhánh) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/accept-31a-dg` | (HEAD tách `925db38`) | Có | 128 | - | HỎI (HEAD tách, không có nhánh) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/butterflyfish` | `Kietvo2k/tiep-tuc-cong-viec` | Có | 1 | **XOÁ** | HỎI (có 1 thay đổi chưa commit) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/cerith` | `Kietvo2k/deploy-saigon-smtf-submission` | Có | 0 | **XOÁ** | **Đề xuất xoá** |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/crinoid` | `Kietvo2k/saigon-3d-city-visual` | Có | 721 | **XOÁ** | HỎI (có 721 thay đổi chưa commit, worktree 31A) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/daggertooth` | `Kietvo2k/chore-repo-status-review` | Có | 1 | **XOÁ** | HỎI (có 1 thay đổi chưa commit) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/porbeagle` | `Kietvo2k/explore-and-suggest-improvements` | Có | 0 | HỎI | HỎI (nhánh thuộc HỎI) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/submit-core` | `codex/vercel-demo-submit-core` | Có | 0 | HỎI | HỎI (nhánh thuộc HỎI) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/submit-integration` | `codex/vercel-submit-integration-c` | Có | 2 | HỎI | HỎI (có 2 thay đổi chưa commit) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/tautog` | `Kietvo2k/tautog` | Có | 4 | **XOÁ** | HỎI (có 4 thay đổi chưa commit) |
| `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/tautog/work/vercel-demo-submit-ui` | `codex/vercel-demo-submit-ui` | Có | 2 | HỎI | HỎI (có 2 thay đổi chưa commit) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/core-route-trip-cross` | `codex/core-route-trip-cross` | Có | 3 | LƯU TAG | HỎI (có 3 thay đổi chưa commit) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/core-route-trip-meta` | `codex/core-route-trip-meta` | Có | 2 | LƯU TAG | HỎI (có 2 thay đổi chưa commit) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/demo-v2` | `codex/demo-v2` | Có | 340 | HỎI | HỎI (có 340 thay đổi chưa commit) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/demo-v2-deploy` | (HEAD tách `031f831`) | Có | 11 | - | HỎI (HEAD tách, không có nhánh) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/public-demo-ui` | `codex/public-demo-ui` | Có | 1 | LƯU TAG | HỎI (có 1 thay đổi chưa commit) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/ui-polish-v0` | `codex/ui-polish-v0` | Có | 22 | HỎI | HỎI (có 22 thay đổi chưa commit) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/ui-slice-03-r2-browser-qa` | `codex/ui-slice-03-r2-browser-qa` | Có | 1 | LƯU TAG | HỎI (có 1 thay đổi chưa commit) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/ui-slice-03-r2-candidate` | `codex/ui-slice-03-r2-candidate` | Có | 1 | LƯU TAG | HỎI (có 1 thay đổi chưa commit) |
| `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/ui-slice-04-meta` | `codex/ui-slice-04-meta` | Có | 0 | HỎI | HỎI (nhánh thuộc HỎI) |

## Bảng nhánh

| Nhánh | Commit cuối | Ngày | Đã nằm trong main | Commit chưa có trong main | Upstream | Worktree đang dùng | Nhóm |
|---|---|---|---|---|---|---|---|
| `Kietvo2k/chore-repo-status-review` | e8a9897 | 2026-10-18 | Có | 0 | - | `daggertooth` | **XOÁ** |
| `Kietvo2k/deploy-saigon-smtf-submission` | e8a9897 | 2026-10-18 | Có | 0 | - | `cerith` | **XOÁ** |
| `Kietvo2k/saigon-3d-city-visual` | 1325dc1 | 2026-10-13 | Có | 0 | - | `crinoid` | **XOÁ** |
| `Kietvo2k/tautog` | 955b168 | 2026-11-18 | Có | 0 | - | `orca/tautog` | **XOÁ** |
| `Kietvo2k/tiep-tuc-cong-viec` | 955b168 | 2026-11-18 | Có | 0 | - | `butterflyfish` | **XOÁ** |
| `codex/draft-public-demo-core` | 955b168 | 2026-11-18 | Có | 0 | - | `.codex/public-demo-core` | **XOÁ** |
| `codex/draft-public-demo-release` | 955b168 | 2026-11-18 | Có | 0 | - | `.codex/public-demo-release` | **XOÁ** |
| `codex/draft-public-demo-ui` | 955b168 | 2026-11-18 | Có | 0 | - | `.codex/public-demo-ui` | **XOÁ** |
| `codex/gate-recovery-code` | 3c9dac9 | 2026-11-19 | Có | 0 | - | `.codex/gate-recovery-code` | **XOÁ** |
| `codex/public-demo-gate-recovery` | 3c9dac9 | 2026-11-19 | Có | 0 | - | - | **XOÁ** |
| `codex/public-demo-release` | 3c9dac9 | 2026-11-19 | Có | 0 | - | - | **XOÁ** |
| `codex/smart-traffic-package` | da0336a | 2026-11-24 | Có | 0 | origin/codex/smart-traffic-package | - | **XOÁ** |
| `codex/core-data-t1-code` | 24f5766 | 2026-11-20 | Không | 1 | - | - | **LƯU TAG** |
| `codex/core-data-t1-cross` | e0a13a4 | 2026-11-20 | Không | 6 | - | - | **LƯU TAG** |
| `codex/core-data-t1-hardtest` | 4078a1d | 2026-11-20 | Không | 2 | - | - | **LƯU TAG** |
| `codex/core-data-t1-meta` | 557d0d6 | 2026-11-20 | Không | 6 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r1-code` | 5d23f96 | 2026-11-20 | Không | 6 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r1-cross` | 97138ed | 2026-11-20 | Không | 10 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r1-hardtest` | 56076cc | 2026-11-20 | Không | 6 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r1-meta` | 37cf0c1 | 2026-11-20 | Không | 10 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r1-review` | d2bf791 | 2026-11-20 | Không | 9 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r2-browser-qa` | 1599347 | 2026-11-20 | Không | 12 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r2-code` | d2bf791 | 2026-11-20 | Không | 9 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r2-cross` | 1599347 | 2026-11-20 | Không | 12 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r2-hardtest` | 80ba78a | 2026-11-20 | Không | 10 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r2-meta` | 1599347 | 2026-11-20 | Không | 12 | - | - | **LƯU TAG** |
| `codex/core-data-t1-r2-review` | 1599347 | 2026-11-20 | Không | 12 | - | - | **LƯU TAG** |
| `codex/core-data-t1-review` | 6e742ec | 2026-11-20 | Không | 5 | - | - | **LƯU TAG** |
| `codex/core-north-data-code` | 91b60ee | 2026-11-20 | Không | 13 | - | - | **LƯU TAG** |
| `codex/core-north-data-hardtest` | ea15ae0 | 2026-11-20 | Không | 16 | - | - | **LƯU TAG** |
| `codex/core-north-data-r1-code` | d53e9e7 | 2026-11-20 | Không | 18 | - | - | **LƯU TAG** |
| `codex/core-north-final-browser` | b9bdd82 | 2026-11-20 | Không | 20 | - | - | **LƯU TAG** |
| `codex/core-north-final-cross` | 911d4ca | 2026-11-20 | Không | 21 | - | - | **LƯU TAG** |
| `codex/core-north-final-meta` | 5910a0e | 2026-11-20 | Không | 21 | - | - | **LƯU TAG** |
| `codex/core-north-final-review` | b9bdd82 | 2026-11-20 | Không | 20 | - | - | **LƯU TAG** |
| `codex/core-north-r1-browser` | 77068fb | 2026-11-20 | Không | 18 | - | - | **LƯU TAG** |
| `codex/core-north-r1-cross` | cb1dcfc | 2026-11-20 | Không | 19 | - | - | **LƯU TAG** |
| `codex/core-north-r1-meta` | ec29708 | 2026-11-20 | Không | 19 | - | - | **LƯU TAG** |
| `codex/core-north-r1-review` | 77068fb | 2026-11-20 | Không | 18 | - | - | **LƯU TAG** |
| `codex/core-north-r2-code` | 37c5fa2 | 2026-11-20 | Không | 19 | - | - | **LƯU TAG** |
| `codex/core-north-r2-code-handoff` | 8b851ad | 2026-11-20 | Không | 19 | - | - | **LƯU TAG** |
| `codex/core-north-r2-hardtest` | dc54ccb | 2026-11-20 | Không | 19 | - | - | **LƯU TAG** |
| `codex/core-north-r2-plan` | 77068fb | 2026-11-20 | Không | 18 | - | - | **LƯU TAG** |
| `codex/core-north-r2-test-handoff` | 254f636 | 2026-11-20 | Không | 19 | - | - | **LƯU TAG** |
| `codex/core-north-redesign-plan` | b9bdd82 | 2026-11-20 | Không | 20 | - | - | **LƯU TAG** |
| `codex/core-north-runtime-plan` | 1599347 | 2026-11-20 | Không | 12 | - | - | **LƯU TAG** |
| `codex/core-route-research` | b9bdd82 | 2026-11-20 | Không | 20 | - | - | **LƯU TAG** |
| `codex/core-route-trip-browser` | ae04917 | 2026-11-20 | Không | 22 | - | - | **LƯU TAG** |
| `codex/core-route-trip-candidate` | ae04917 | 2026-11-20 | Không | 22 | - | - | **LƯU TAG** |
| `codex/core-route-trip-code` | 2705043 | 2026-11-20 | Không | 21 | - | - | **LƯU TAG** |
| `codex/core-route-trip-cross` | ae04917 | 2026-11-20 | Không | 22 | - | `SaiGon_SMTF-wt/core-route-trip-cross` | **LƯU TAG** |
| `codex/core-route-trip-meta` | ae04917 | 2026-11-20 | Không | 22 | - | `SaiGon_SMTF-wt/core-route-trip-meta` | **LƯU TAG** |
| `codex/core-route-trip-plan` | b9bdd82 | 2026-11-20 | Không | 20 | - | - | **LƯU TAG** |
| `codex/core-route-trip-review` | ae04917 | 2026-11-20 | Không | 22 | - | - | **LƯU TAG** |
| `codex/core-route-trip-test` | c9b3cf8 | 2026-11-20 | Không | 21 | - | - | **LƯU TAG** |
| `codex/public-demo-core` | b9bdd82 | 2026-11-20 | Không | 20 | - | - | **LƯU TAG** |
| `codex/public-demo-ui` | d0ab8c5 | 2026-11-20 | Không | 28 | - | `SaiGon_SMTF-wt/public-demo-ui` | **LƯU TAG** |
| `codex/ui-slice-03-r2-browser-qa` | 8354b7a | 2026-11-20 | Không | 34 | - | `SaiGon_SMTF-wt/ui-slice-03-r2-browser-qa` | **LƯU TAG** |
| `codex/ui-slice-03-r2-candidate` | 619eed5 | 2026-11-20 | Không | 38 | - | `SaiGon_SMTF-wt/ui-slice-03-r2-candidate` | **LƯU TAG** |
| `codex/ui-slice-03-r2-code` | 0bbbeab | 2026-11-20 | Không | 31 | - | - | **LƯU TAG** |
| `codex/ui-slice-03-r2-cross` | 498701a | 2026-11-20 | Không | 33 | - | - | **LƯU TAG** |
| `codex/ui-slice-03-r2-flow-qa` | 025c0ca | 2026-11-20 | Không | 35 | - | - | **LƯU TAG** |
| `codex/ui-slice-03-r2-hardtest` | 5fde149 | 2026-11-20 | Không | 31 | - | - | **LƯU TAG** |
| `codex/ui-slice-03-r2-meta` | ba6fba9 | 2026-11-20 | Không | 33 | - | - | **LƯU TAG** |
| `codex/ui-slice-03-r2-review` | 8354b7a | 2026-11-20 | Không | 34 | - | - | **LƯU TAG** |
| `codex/ui-slice-04-r2-code` | e412f20 | 2026-11-20 | Không | 19 | - | - | **LƯU TAG** |
| `codex/ui-slice-04-r2-cross` | b305a53 | 2026-11-20 | Không | 23 | - | - | **LƯU TAG** |
| `codex/ui-slice-04-r2-frozen` | f73e05e | 2026-11-20 | Không | 24 | - | - | **LƯU TAG** |
| `codex/ui-slice-04-r2-meta` | c53b97c | 2026-11-20 | Không | 23 | - | - | **LƯU TAG** |
| `Kietvo2k/explore-and-suggest-improvements` | 6d9ccd3 | 2026-10-22 | Không | 4 | - | `porbeagle` | **HỎI** |
| `codex/gate-recovery-hardtest` | 5f05b33 | 2026-11-20 | Không | 1 | - | - | **HỎI** |
| `codex/smtf-vercel-demo-handoff` | 2722abb | 2026-11-20 | Không | 3 | - | - | **HỎI** |
| `codex/smtf-vercel-demo-prompts` | c863670 | 2026-11-20 | Không | 1 | - | - | **HỎI** |
| `codex/vercel-demo-submit-core` | 6e6d022 | 2026-11-20 | Không | 25 | - | `orca/submit-core` | **HỎI** |
| `codex/vercel-demo-submit-integration` | 95eed62 | 2026-11-20 | Không | 29 | - | - | **HỎI** |
| `codex/vercel-demo-submit-ui` | 3ebfd48 | 2026-11-20 | Không | 42 | - | `orca/tautog/work/vercel-demo-submit-ui` | **HỎI** |
| `codex/vercel-submit-integration-c` | ad81fa1 | 2026-11-20 | Không | 34 | - | `orca/submit-integration` | **HỎI** |
| `codex/ui-ack-redesign-code` | 619eed5 | 2026-11-20 | Không | 38 | - | - | **HỎI** |
| `codex/ui-ack-redesign-hardtest` | 619eed5 | 2026-11-20 | Không | 38 | - | - | **HỎI** |
| `codex/ui-recovery-v1` | 619eed5 | 2026-11-20 | Không | 38 | - | - | **HỎI** |
| `codex/ui-polish-v0` | d9b0b07 | 2026-11-20 | Không | 35 | - | `SaiGon_SMTF-wt/ui-polish-v0` | **HỎI** |
| `codex/demo-v2` | 031f831 | 2026-11-21 | Không | 71 | - | `SaiGon_SMTF-wt/demo-v2` | **HỎI** |
| `codex/ui-slice-01-code` | 62f6d11 | 2026-11-19 | Không | 1 | - | - | **HỎI** |
| `codex/ui-slice-01-cross` | fcc9d1d | 2026-11-19 | Không | 3 | - | - | **HỎI** |
| `codex/ui-slice-01-hardtest` | 1db6222 | 2026-11-19 | Không | 1 | - | - | **HỎI** |
| `codex/ui-slice-01-meta` | 032b43a | 2026-11-19 | Không | 3 | - | - | **HỎI** |
| `codex/ui-slice-02-code` | 1d354ab | 2026-11-19 | Không | 6 | - | - | **HỎI** |
| `codex/ui-slice-02-cross` | 35d0cc6 | 2026-11-19 | Không | 6 | - | - | **HỎI** |
| `codex/ui-slice-02-hardtest` | 76d4809 | 2026-11-19 | Không | 5 | - | - | **HỎI** |
| `codex/ui-slice-02-meta` | 879a8d9 | 2026-11-19 | Không | 8 | - | - | **HỎI** |
| `codex/ui-slice-03-code` | e27e3ff | 2026-11-19 | Không | 9 | - | - | **HỎI** |
| `codex/ui-slice-03-hardtest` | d5e6328 | 2026-11-19 | Không | 9 | - | - | **HỎI** |
| `codex/ui-slice-03-meta` | 13688e5 | 2026-11-19 | Không | 11 | - | - | **HỎI** |
| `codex/ui-slice-03-r1-code` | 0aa5b91 | 2026-11-20 | Không | 26 | - | - | **HỎI** |
| `codex/ui-slice-03-r1-hardtest` | 94b9d82 | 2026-11-20 | Không | 26 | - | - | **HỎI** |
| `codex/ui-slice-03-r1-plan` | f73e05e | 2026-11-20 | Không | 24 | - | - | **HỎI** |
| `codex/ui-slice-04-code` | dd15468 | 2026-11-19 | Không | 12 | - | - | **HỎI** |
| `codex/ui-slice-04-hardtest` | 51c2a5c | 2026-11-19 | Không | 12 | - | - | **HỎI** |
| `codex/ui-slice-04-meta` | 559e909 | 2026-11-19 | Không | 15 | - | `SaiGon_SMTF-wt/ui-slice-04-meta` | **HỎI** |
| `codex/ui-slice-04-r1-code` | 8290a73 | 2026-11-19 | Không | 18 | - | - | **HỎI** |
| `codex/ui-slice-04-r1-hardtest` | bbdcfe8 | 2026-11-20 | Không | 18 | - | - | **HỎI** |

Ghi chú về bảng nhánh: cột "Worktree đang dùng" rút gọn đường dẫn. Tiền tố `orca/` là `C:/Users/Admin/orca/workspaces/SaiGon_SMTF/`, `.codex/` là `C:/Users/Admin/.codex/worktrees/`, `SaiGon_SMTF-wt/` là `F:/File/FileLapTrinhF/SaiGon_SMTF-wt/`. Nhánh `codex/core-data-t1-r2-*` và `codex/core-north-runtime-plan` cùng SHA `1599347` với worktree HEAD tách `CodexLauncher/.../tautog`, nhưng không có worktree nào giữ nhánh.

## Lệnh đề xuất (chưa chạy)

Chỉ chạy sau khi chủ repo duyệt. Thứ tự: gắn tag, gỡ worktree, xoá nhánh. `git branch -D` sẽ lỗi với nhánh còn được worktree giữ, nên cần gỡ hoặc giữ các worktree HỎI trước. Tag chỉ lưu local, chưa push. Nhánh HỎI và worktree HỎI không nằm trong danh sách lệnh.

### 1. Gắn tag lưu trữ (LƯU TAG)

```bash
git tag archive/codex-core-data-t1-code codex/core-data-t1-code
git tag archive/codex-core-data-t1-cross codex/core-data-t1-cross
git tag archive/codex-core-data-t1-hardtest codex/core-data-t1-hardtest
git tag archive/codex-core-data-t1-meta codex/core-data-t1-meta
git tag archive/codex-core-data-t1-r1-code codex/core-data-t1-r1-code
git tag archive/codex-core-data-t1-r1-cross codex/core-data-t1-r1-cross
git tag archive/codex-core-data-t1-r1-hardtest codex/core-data-t1-r1-hardtest
git tag archive/codex-core-data-t1-r1-meta codex/core-data-t1-r1-meta
git tag archive/codex-core-data-t1-r1-review codex/core-data-t1-r1-review
git tag archive/codex-core-data-t1-r2-browser-qa codex/core-data-t1-r2-browser-qa
git tag archive/codex-core-data-t1-r2-code codex/core-data-t1-r2-code
git tag archive/codex-core-data-t1-r2-cross codex/core-data-t1-r2-cross
git tag archive/codex-core-data-t1-r2-hardtest codex/core-data-t1-r2-hardtest
git tag archive/codex-core-data-t1-r2-meta codex/core-data-t1-r2-meta
git tag archive/codex-core-data-t1-r2-review codex/core-data-t1-r2-review
git tag archive/codex-core-data-t1-review codex/core-data-t1-review
git tag archive/codex-core-north-data-code codex/core-north-data-code
git tag archive/codex-core-north-data-hardtest codex/core-north-data-hardtest
git tag archive/codex-core-north-data-r1-code codex/core-north-data-r1-code
git tag archive/codex-core-north-final-browser codex/core-north-final-browser
git tag archive/codex-core-north-final-cross codex/core-north-final-cross
git tag archive/codex-core-north-final-meta codex/core-north-final-meta
git tag archive/codex-core-north-final-review codex/core-north-final-review
git tag archive/codex-core-north-r1-browser codex/core-north-r1-browser
git tag archive/codex-core-north-r1-cross codex/core-north-r1-cross
git tag archive/codex-core-north-r1-meta codex/core-north-r1-meta
git tag archive/codex-core-north-r1-review codex/core-north-r1-review
git tag archive/codex-core-north-r2-code codex/core-north-r2-code
git tag archive/codex-core-north-r2-code-handoff codex/core-north-r2-code-handoff
git tag archive/codex-core-north-r2-hardtest codex/core-north-r2-hardtest
git tag archive/codex-core-north-r2-plan codex/core-north-r2-plan
git tag archive/codex-core-north-r2-test-handoff codex/core-north-r2-test-handoff
git tag archive/codex-core-north-redesign-plan codex/core-north-redesign-plan
git tag archive/codex-core-north-runtime-plan codex/core-north-runtime-plan
git tag archive/codex-core-route-research codex/core-route-research
git tag archive/codex-core-route-trip-browser codex/core-route-trip-browser
git tag archive/codex-core-route-trip-candidate codex/core-route-trip-candidate
git tag archive/codex-core-route-trip-code codex/core-route-trip-code
git tag archive/codex-core-route-trip-cross codex/core-route-trip-cross
git tag archive/codex-core-route-trip-meta codex/core-route-trip-meta
git tag archive/codex-core-route-trip-plan codex/core-route-trip-plan
git tag archive/codex-core-route-trip-review codex/core-route-trip-review
git tag archive/codex-core-route-trip-test codex/core-route-trip-test
git tag archive/codex-public-demo-core codex/public-demo-core
git tag archive/codex-public-demo-ui codex/public-demo-ui
git tag archive/codex-ui-slice-03-r2-browser-qa codex/ui-slice-03-r2-browser-qa
git tag archive/codex-ui-slice-03-r2-candidate codex/ui-slice-03-r2-candidate
git tag archive/codex-ui-slice-03-r2-code codex/ui-slice-03-r2-code
git tag archive/codex-ui-slice-03-r2-cross codex/ui-slice-03-r2-cross
git tag archive/codex-ui-slice-03-r2-flow-qa codex/ui-slice-03-r2-flow-qa
git tag archive/codex-ui-slice-03-r2-hardtest codex/ui-slice-03-r2-hardtest
git tag archive/codex-ui-slice-03-r2-meta codex/ui-slice-03-r2-meta
git tag archive/codex-ui-slice-03-r2-review codex/ui-slice-03-r2-review
git tag archive/codex-ui-slice-04-r2-code codex/ui-slice-04-r2-code
git tag archive/codex-ui-slice-04-r2-cross codex/ui-slice-04-r2-cross
git tag archive/codex-ui-slice-04-r2-frozen codex/ui-slice-04-r2-frozen
git tag archive/codex-ui-slice-04-r2-meta codex/ui-slice-04-r2-meta
```

### 2. Gỡ worktree đề xuất xoá

```bash
git worktree remove "C:/Users/Admin/orca/workspaces/SaiGon_SMTF/cerith"
```

### 3. Xoá nhánh (XOÁ, và LƯU TAG sau khi đã tag)

Các dòng có `# còn worktree` sẽ lỗi cho đến khi chủ repo quyết định worktree đó.

```bash
git branch -D Kietvo2k/chore-repo-status-review   # còn worktree: daggertooth (HỎI)
git branch -D Kietvo2k/deploy-saigon-smtf-submission
git branch -D Kietvo2k/saigon-3d-city-visual   # còn worktree: crinoid (HỎI, 721 thay đổi)
git branch -D Kietvo2k/tautog   # còn worktree: orca/tautog (HỎI)
git branch -D Kietvo2k/tiep-tuc-cong-viec   # còn worktree: butterflyfish (HỎI)
git branch -D codex/draft-public-demo-core   # còn worktree: .codex/public-demo-core (HỎI)
git branch -D codex/draft-public-demo-release   # còn worktree: .codex/public-demo-release (HỎI)
git branch -D codex/draft-public-demo-ui   # còn worktree: .codex/public-demo-ui (HỎI)
git branch -D codex/gate-recovery-code   # còn worktree: .codex/gate-recovery-code (HỎI)
git branch -D codex/public-demo-gate-recovery
git branch -D codex/public-demo-release
git branch -D codex/smart-traffic-package
git branch -D codex/core-data-t1-code
git branch -D codex/core-data-t1-cross
git branch -D codex/core-data-t1-hardtest
git branch -D codex/core-data-t1-meta
git branch -D codex/core-data-t1-r1-code
git branch -D codex/core-data-t1-r1-cross
git branch -D codex/core-data-t1-r1-hardtest
git branch -D codex/core-data-t1-r1-meta
git branch -D codex/core-data-t1-r1-review
git branch -D codex/core-data-t1-r2-browser-qa
git branch -D codex/core-data-t1-r2-code
git branch -D codex/core-data-t1-r2-cross
git branch -D codex/core-data-t1-r2-hardtest
git branch -D codex/core-data-t1-r2-meta
git branch -D codex/core-data-t1-r2-review
git branch -D codex/core-data-t1-review
git branch -D codex/core-north-data-code
git branch -D codex/core-north-data-hardtest
git branch -D codex/core-north-data-r1-code
git branch -D codex/core-north-final-browser
git branch -D codex/core-north-final-cross
git branch -D codex/core-north-final-meta
git branch -D codex/core-north-final-review
git branch -D codex/core-north-r1-browser
git branch -D codex/core-north-r1-cross
git branch -D codex/core-north-r1-meta
git branch -D codex/core-north-r1-review
git branch -D codex/core-north-r2-code
git branch -D codex/core-north-r2-code-handoff
git branch -D codex/core-north-r2-hardtest
git branch -D codex/core-north-r2-plan
git branch -D codex/core-north-r2-test-handoff
git branch -D codex/core-north-redesign-plan
git branch -D codex/core-north-runtime-plan
git branch -D codex/core-route-research
git branch -D codex/core-route-trip-browser
git branch -D codex/core-route-trip-candidate
git branch -D codex/core-route-trip-code
git branch -D codex/core-route-trip-cross   # còn worktree: SaiGon_SMTF-wt/core-route-trip-cross (HỎI)
git branch -D codex/core-route-trip-meta   # còn worktree: SaiGon_SMTF-wt/core-route-trip-meta (HỎI)
git branch -D codex/core-route-trip-plan
git branch -D codex/core-route-trip-review
git branch -D codex/core-route-trip-test
git branch -D codex/public-demo-core
git branch -D codex/public-demo-ui   # còn worktree: SaiGon_SMTF-wt/public-demo-ui (HỎI)
git branch -D codex/ui-slice-03-r2-browser-qa   # còn worktree: SaiGon_SMTF-wt/ui-slice-03-r2-browser-qa (HỎI)
git branch -D codex/ui-slice-03-r2-candidate   # còn worktree: SaiGon_SMTF-wt/ui-slice-03-r2-candidate (HỎI)
git branch -D codex/ui-slice-03-r2-code
git branch -D codex/ui-slice-03-r2-cross
git branch -D codex/ui-slice-03-r2-flow-qa
git branch -D codex/ui-slice-03-r2-hardtest
git branch -D codex/ui-slice-03-r2-meta
git branch -D codex/ui-slice-03-r2-review
git branch -D codex/ui-slice-04-r2-code
git branch -D codex/ui-slice-04-r2-cross
git branch -D codex/ui-slice-04-r2-frozen
git branch -D codex/ui-slice-04-r2-meta
```
