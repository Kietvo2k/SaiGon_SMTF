# M1-RULES — Trạng thái

Nhánh: `plan12/m1-rules`. Ngày: 2026-12-20. Vòng sửa đã dùng: 0/2. Commit cục bộ, chưa push.
Lượt code (luật dùng chung, thay 3D bằng import) và lượt test (chuyển ca pytest sang TypeScript) làm trong cùng lát theo yêu cầu.

## Ghi chú phạm vi trước khi sửa

- Mục "Phạm vi ghi" của `BRIEF.md` chưa liệt kê vài đường dẫn mà chính việc 1 và quy ước của brief buộc phải ghi:
  - `shared/catalog/violation-lifecycle.json` và `shared/catalog/schema/violation-lifecycle.schema.json`: việc 1 yêu cầu thêm vào catalog theo PLAN §4.1, cùng schema (catalog hiện chưa có tệp này).
  - `shared/scripts/gen-catalog.mjs`, `shared/catalog/version.json`, `shared/test/catalog.test.mjs`, `shared/gen/catalog.ts`, `outputs/hcmc-poc/catalog-gen.js`: đưa tệp vòng đời vào codegen/kiểm schema và tăng phiên bản catalog, để drift test và test catalog xanh.
  - `shared/scripts/gen-rules.mjs`, `outputs/hcmc-poc/plate-gen.js`, `outputs/hcmc-poc/penalty-gen.js`: quy ước brief cho phép xuất bản `.js` cho 3D; chọn cách xuất bằng codegen từ `shared/rules/*.ts` (dùng `stripTypeScriptTypes` có sẵn của Node 24, không thêm dependency).
- Đã ghi các đường dẫn trên vào `tasks/M1-RULES/brief.json` (`writablePaths`) ngay từ trước khi chạy preflight lần đầu, lý do ghi tại đây trước khi sửa.

## Tệp đã đổi

- `shared/catalog/violation-lifecycle.json` (mới): 8 trạng thái `needs_review`, `confirmed`, `notified`, `paid`, `appealed`, `upheld`, `cancelled`, `dismissed`; 9 cạnh chuyển; vai trò được phép; hiệu ứng `deduct_points`/`refund_points`/`allow_payment`; `licensePointsMax: 12`.
- `shared/catalog/schema/violation-lifecycle.schema.json` (mới): JSON Schema Draft 2020-12 theo cùng kiểu các schema catalog khác.
- `shared/catalog/version.json`: phiên bản catalog `1` → `2` (thêm dữ liệu vòng đời).
- `shared/scripts/gen-catalog.mjs`: thêm `violation-lifecycle` vào danh sách kiểm schema, kiểm quan hệ (trạng thái/cạnh/vai trò/hiệu ứng khớp cờ `pointsDeducted`/`paymentAllowed`, trạng thái cuối không có cạnh ra), sinh `VIOLATION_LIFECYCLE` trong `shared/gen/catalog.ts` và `outputs/hcmc-poc/catalog-gen.js`.
- `shared/gen/catalog.ts`, `outputs/hcmc-poc/catalog-gen.js`: tệp sinh lại (catalog v2 + kiểu `ViolationLifecycle*`).
- `shared/test/catalog.test.mjs`: thêm `violation-lifecycle` vào danh sách tệp kiểm schema.
- `shared/rules/lifecycle.ts` (mới): `canTransition`, `applyTransition`, `canPay`, `allowedRoles`, `availableTransitions`, `isTerminalStatus`, `isPaymentAllowed`, `TransitionError`; hàm thuần, không đọc giờ hệ thống.
- `shared/rules/penalty.ts` (mới): `penaltyFor` (ngữ nghĩa backend cũ: kiểm lớp xe, tín hiệu SPEED, ngưỡng vượt > 5 km/h), `penaltyOf` (tương đương `penaltyOf32` cho 3D), `publicPenalty`, `penaltyOfViolation`, `pointsOfViolation`, `deductionPointsFor`, `licensePointsUsed`, `licensePointsRemaining`, `LICENSE_POINTS_MAX`.
- `shared/rules/plates.ts` (mới): port `plateFor32`/`seed_plates.py` bằng số nguyên uint32 (`hashU32`, `mulberry32Words`), `plateFor` nhận cả thứ tự tham số JS/Python/object, `generateAll` có khử trùng bằng `salt`, `plateFormatOk`, `plateLookupCandidates`, `PLATE_PATTERNS`.
- `shared/rules/counters.ts` (mới): đặc tả bộ đếm thuần trên danh sách (`countDue`, `countPendingReview`, `countCompleted`, `fineAmountOf`, `sumFineAmounts`, `sumDueAmount`, `sumPaidAmount`, `summarizeCounters`, `countByStatus`).
- `shared/rules/index.ts` (mới): tái xuất các module luật dùng chung.
- `shared/scripts/gen-rules.mjs` (mới): sinh `outputs/hcmc-poc/plate-gen.js` và `outputs/hcmc-poc/penalty-gen.js` từ `shared/rules/*.ts` bằng `stripTypeScriptTypes`; hỗ trợ `--check`.
- `outputs/hcmc-poc/plate-gen.js`, `outputs/hcmc-poc/penalty-gen.js` (mới, tệp sinh): bản ESM cho 3D.
- `outputs/hcmc-poc/violation-rules-32.js`: bỏ hàm tính phạt viết tay, `penaltyOf32 = penaltyOf` import từ `penalty-gen.js`.
- `outputs/hcmc-poc/violation-perception-32.js`: bỏ thuật toán `plateFor32`/`SCENARIO_PLATES_32` viết tay; `plateFor32` gọi `plateFor` từ `plate-gen.js`, `SCENARIO_PLATES_32` tái xuất từ `catalog-gen.js`.
- `package.json` gốc: thêm script `gen:rules`, `test:rules` (chỉ thêm dòng, không sắp xếp lại).
- `shared/test/rules-lifecycle.test.mjs`, `rules-penalty.test.mjs`, `rules-plates.test.mjs`, `rules-counters.test.mjs`, `rules-legacy.test.mjs` (mới): 32 ca Node test.
- `tasks/M1-RULES/brief.json`, `tasks/M1-RULES/STATUS.md`.

## Quyết định

- **Codegen cho 3D:** giữ `shared/rules/*.ts` là nguồn một lần; `shared/scripts/gen-rules.mjs` dùng `stripTypeScriptTypes` của Node 24 sinh bản `.js` vào `outputs/hcmc-poc/` (nơi Docker chép `*.js` cho 3D). Import `../gen/catalog.ts` được đổi thành `./catalog-gen.js?v=1` khi sinh. Test có `gen-rules.mjs --check` để bắt lệch.
- **Vòng đời:** giữ đúng đích PLAN §4.1 (`needs_review` vào, `paid`/`cancelled`/`dismissed` cuối). `system` được xác nhận/báo về/lập khiếu nại để giữ luồng tự động demo cũ; `citizen` không xác nhận được, cán bộ không nộp thay, chỉ `citizen` nộp được từ `notified`. `applyTransition` không sửa bản ghi cũ, trả `{ record, effects }`; sai cạnh ném `TransitionError('INVALID_TRANSITION')`, sai vai trò ném `TransitionError('ROLE_FORBIDDEN')`. `deduct_points` chỉ một lần (đã có `points_deducted > 0` thì hiệu ứng 0 điểm); `refund_points` khi `cancelled` và khi `confirmed → dismissed` (hoàn đúng số đã trừ, không hoàn âm); `allow_payment` ở `confirmed → notified` và `upheld → notified`. `lifecycle.ts` đọc `VIOLATION_LIFECYCLE` từ tệp sinh của `shared/catalog/violation-lifecycle.json` theo đúng quy ước codegen catalog của repo.
- **Điểm GPLX `/12`:** `licensePointsMax` nằm trong `violation-lifecycle.json` (một nguồn catalog); chỉ cộng vi phạm ở trạng thái có `pointsDeducted = true` (confirmed/notified/paid/appealed/upheld), ưu tiên `points_deducted` của bản ghi, nếu không có thì tính từ catalog; kết quả `max(0, 12 - dùng)`, không bao giờ âm.
- **Tính phạt:** `penaltyFor` giữ đúng ngữ nghĩa `penalties.py` (lớp xe không hợp lệ → chưa xác minh; SPEED cần số đo hữu hạn, vượt > 5 km/h; tier lấy từ catalog); `penaltyOf` giữ đúng ngữ nghĩa `penaltyOf32` của 3D để không đổi kết quả (mặc định `excessKmh = 0`, lớp không phải motorbike tính nhóm car). `penaltyOf32` vẫn là tên xuất cho mã 3D cũ.
- **Biển số:** dùng RNG word uint32 thay vì float để khớp tuyệt đối Python; test chéo so toàn bộ 21.600 dòng `generateAll(3600, [0,1,2], owners)` với `plates.json` do `seed_plates.py` sinh và so `plateFor32`/`plate-gen.js` với bản TS. `registration_code` của seed cũ không thuộc `plateFor32`/`plates.json` nên không đưa vào `shared/rules` (chỉ dùng ở seed backend cũ).
- **Bộ đếm:** `due` = trạng thái `paymentAllowed` (notified), `pendingReview` = trạng thái đầu (needs_review), `completed` = trạng thái cuối (paid/cancelled/dismissed); tiền ưu tiên `fine_vnd`/`amount_vnd`/`amount` lưu sẵn, nếu không có lấy `vnd_min` đã xác minh từ catalog; kèm `totalAmount`, `dueAmount`, `paidAmount`, điểm GPLX và `byStatus` để Firestore ánh xạ sang `count()`/`sum()`.

## Bảng đối chiếu ca pytest cũ sang test TypeScript

Không có tệp pytest nào khớp `*complaint*` hay `*pay*`; các ca khiếu nại/nộp phạt nằm trong `test_m6_lifecycle.py` và đã đối chiếu dưới đây.

| Tệp pytest | Ca cũ | Ca TS mới |
|---|---|---|
| `test_penalty_authority.py` | `test_station_cannot_choose_amount_source_or_verification[True/False]` | `rules-penalty`: "policy thiếu dữ liệu hoặc chưa xác minh không thể bị ghi đè bởi dữ kiện giả" (phần lưu DB/public API thuộc M1-FUNCTIONS) |
| `test_penalty_authority.py` | `test_incomplete_or_unverified_policy_cannot_be_overridden[15 ca]` | `rules-penalty`: cùng ca trên, đủ 17 tổ hợp (gồm STOP-LINE/NO-PRIORITY) |
| `test_penalty_authority.py` | `test_speed_policy_uses_measured_speed_and_limit[6 ca]` | `rules-penalty`: "SPEED dùng tốc độ đo và giới hạn đoạn thực tế, đúng ngưỡng vượt" |
| `test_penalty_authority.py` | `test_invalid_emergency_kind_rejected_without_mutation_or_broadcast` | Ngoài `shared/rules` (điều khiển kịch bản/API) — thuộc M1-FUNCTIONS |
| `test_penalty_authority.py` | `test_nonfinite_or_unusable_measurements_stay_unverified[6 ca]` | `rules-penalty`: "số đo không hữu hạn, null, object hay quá lớn đều giữ chưa xác minh" |
| `test_penalty_authority.py` | `test_public_penalty_whitelist_hides_unverified_amounts_and_points` | `rules-penalty`: "publicPenalty whitelist ẩn tiền/điểm khi chưa xác minh và bỏ trường lạ" |
| `test_penalty_authority.py` | `test_existing_policy_for_supported_code_vehicle_pairs[13 ca]` | `rules-penalty`: "policy cho 12 cặp mã/loại xe đã hỗ trợ khớp bảng cũ" |
| `test_violation_labels.py` | `test_bang_nhan_du_12_ma_cua_dac_ta` | `rules-legacy`: "bảng nhãn đủ 12 mã của đặc tả, mỗi mã một nhãn riêng, khác nhãn chung" |
| `test_violation_labels.py` | `test_nhan_dung_cho_mot_so_ma` | `rules-legacy`: cùng ca trên (4 nhãn cụ thể) |
| `test_violation_labels.py` | `test_ma_la_hoac_rong_ra_nhan_chung` | `rules-legacy`: "mã lạ hoặc rỗng trả nhãn chung, không mượn nhãn mã khác" |
| `test_violation_labels.py` | `test_tra_cuu_cong_dan_tra_dung_nhan_tung_ma` | Phần nhãn theo mã đã ở ca trên; phần endpoint tra cứu thuộc M1-FUNCTIONS |
| `test_auto_violations.py` | `test_auto_mode_confirms_and_notifies_without_manual_click` | `rules-legacy`: "chế độ tự động: needs_review → confirmed → notified không cần cán bộ bấm" |
| `test_auto_violations.py` | `test_forced_auto_complaint_creates_open_complaint` | `rules-legacy`: "chế độ tự động sinh khiếu nại: notified → appealed..." (phần ghi `complaints` thuộc M1-FUNCTIONS) |
| `test_auto_violations.py` | `test_auto_complaint_sample_is_deterministic_and_about_one_percent` | Hàm lấy mẫu demo của API cũ (sha256) — thuộc M1-FUNCTIONS, không phải luật vòng đời |
| `test_auto_violations.py` | `test_backfill_moves_old_pending_violations_to_auto_state` | `rules-legacy`: luồng `needs_review → confirmed → notified` của `system`; phần backfill DB thuộc M1-FUNCTIONS |
| `test_m6_lifecycle.py` | `test_confirm_plate_without_account_stays_confirmed_and_notify_is_409` | `rules-lifecycle`: "canTransition đúng chiều và đúng vai trò..." + "confirmed → notified sinh hiệu ứng cho phép nộp" (kiểm ràng buộc tài khoản thuộc M1-FUNCTIONS) |
| `test_m6_lifecycle.py` | `test_confirm_plate_bound_to_account_auto_notifies_and_audits_both_steps` | `rules-lifecycle`: "canTransition..."/"applyTransition thuần..." (nhật ký audit thuộc M1-FUNCTIONS) |
| `test_m6_lifecycle.py` | `test_notify_endpoint_only_from_confirmed` | `rules-lifecycle`: "chuyển trạng thái sai vai trò ném ROLE_FORBIDDEN; sai cạnh ném INVALID_TRANSITION" |
| `test_m6_lifecycle.py` | `test_citizen_pays_notified_once_and_pay_only_changes_status` | `rules-lifecycle`: "nộp phạt bị từ chối khi chưa notified, và sau paid không chuyển được nữa" |
| `test_m6_lifecycle.py` | `test_pay_is_409_while_disputed_and_for_not_notified` | `rules-lifecycle`: cùng ca trên (`canPay('appealed')`, `canPay('confirmed')` đều false) |
| `test_m6_lifecycle.py` | `test_dispute_keep_returns_to_notified_then_citizen_can_pay` | `rules-lifecycle`: "appealed → upheld → notified (cho nộp lại)..." |
| `test_m6_lifecycle.py` | `test_dispute_dismiss_is_final_and_resolve_needs_note` | `rules-lifecycle`: "confirmed → notified... hủy/gỡ hoàn điểm khi cancelled" (kiểm note bắt buộc thuộc M1-FUNCTIONS) |
| `test_m6_lifecycle.py` | `test_invalid_edges_are_409_and_every_step_audited` | `rules-lifecycle`: "nộp phạt bị từ chối..." + "canTransition..." (cạnh sai/paid cuối; audit thuộc M1-FUNCTIONS) |
| `test_m6_lifecycle.py` | `test_complaint_on_not_owned_or_unknown_violation_is_404` | Quyền sở hữu/404 ở route — thuộc M1-FUNCTIONS |
| `test_m6_lifecycle.py` | `test_confirmed_without_account_becomes_notifiable_after_binding` | `rules-lifecycle`: cạnh `confirmed → notified` hợp lệ; gắn biển thuộc M1-FUNCTIONS |
| `test_m6_lifecycle.py` | `test_priority_flag_violation_needs_review_and_list_shows_flag` | `rules-lifecycle`: catalog khởi đầu `needs_review`; cờ ưu tiên ở API thuộc M1-FUNCTIONS |
| `test_public_plate_input.py` | `test_public_lookup_accepts_lowercase_and_compact_plate[4 ca]` | `rules-plates`: "plateLookupCandidates chuẩn hoá chữ thường/viết liền, từ chối biển sai" |
| `test_public_plate_input.py` | `test_public_lookup_rejects_malformed_plate[6 ca]` | `rules-plates`: cùng ca trên (đủ 6 chuỗi sai) |
| Bổ sung (từ `seed_plates.py`/`plateFor32`) | test chéo `outputs/hcmc-poc/test/seed-plates-32.test.mjs` | `rules-plates`: "test chéo: generateAll và plateFor khớp toàn bộ plates.json..." + "bản sinh cho 3D..." |

## Kết quả lệnh kiểm

- `npm run agent:start M1-RULES`: đã in `READY M1-RULES · mã yêu cầu: M1-RULES · ca biên: Chuyển trạng thái sai vai trò bị từ chối (công dân không xác nhận được), nộp phạt bị từ chối khi chưa notified, cancelled hoàn điểm đúng một lần, tổng điểm GPLX còn lại không bao giờ âm dưới 0/12. · lệnh kiểm đầu tiên: npm run check`.
- `npm run gen:catalog -- --check`: `catalog v2 (2026-12-20)...`, `khớp: shared/gen/catalog.ts`, `khớp: outputs/hcmc-poc/catalog-gen.js`.
- `npm run gen:rules -- --check`: `khớp: outputs/hcmc-poc/plate-gen.js`, `khớp: outputs/hcmc-poc/penalty-gen.js`.
- `npm run test:rules`: tests 32, pass 32, fail 0, cancelled 0, skipped 0.
- `node --test shared/test/*.test.mjs` (và `npm run test:shared`): tests 116, pass 116, fail 0, cancelled 0, skipped 0.
- Trong `outputs/smart-traffic/web`: `tsc --noEmit` mã 0; `vitest run` 13 tệp / 64 ca pass.
- `npm run check` (chạy một lần cuối, rồi xem `report.json`): `check-docs: 67 tệp .md, 141 link tương đối, 0 lỗi.`; test:shared 116/116; `AGENT-PREFLIGHT` PASS 7 ca; `GATE-META` PASS 17 ca; `GATE-CROSS` PASS 5 ca; `SIM-REGRESSION` PASS 300 ca; `WEB-TYPECHECK` PASS; `WEB-TEST` PASS 64 ca; `WEB-BUILD` PASS; `API-REGRESSION` FAIL mã 1 trong lần chạy này chỉ vì `python` mặc định của máy là 3.14 chưa có pytest (`C:\...\Python314\python.exe: No module named pytest`). Chạy lại đúng lệnh pytest của cổng bằng `.venv` Python 3.11 có sẵn ở repo chính (`outputs/smart-traffic/backend/.venv/Scripts/python.exe`): `171 passed, 7 warnings in 326.64s`. Báo cáo cổng: `C:\Users\Admin\AppData\Local\Temp\smtf-hardtest-top6LD\report.json`.
- Hash hồi quy 31A `c05ce91e`: nằm trong `SIM-REGRESSION` 300 ca PASS, không đổi.
- Đã cài dependency cục bộ (không commit): `npm install` ở gốc và `npm ci --prefix outputs/smart-traffic/web` để chạy cổng web; không đổi `package-lock.json`/`outputs/smart-traffic/web/package-lock.json`.

## Trạng thái

`ready`. Không mở server/Chrome/emulator, không đụng project Firebase thật, không push/merge/đổi nhánh.
