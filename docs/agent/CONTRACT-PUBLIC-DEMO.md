# Hợp đồng UI và lõi Public Demo v2

**Phiên bản hợp đồng:** `plan-2026-12` (v2) · **Fixture:** `public-demo-v1` tại [public-demo-v1.json](fixtures/public-demo-v1.json) · **Kế hoạch:** [PLAN-2026-12](PLAN-2026-12.md) · **Đặc tả:** [PUBLIC-DEMO-SPEC.md](PUBLIC-DEMO-SPEC.md).

Fixture giữ nguyên bộ mẫu v1 để hai nhánh cùng phát triển; khi v2 bổ sung trường thì fixture vẫn là nguồn mẫu chung, trường mới ghi theo bảng trong tài liệu này. Kết quả nghiệm thu lấy từ ứng dụng và dữ liệu thực thi. Hạ tầng v2 là Vercel Hobby (build từ GitHub) cùng Firebase Spark: Firestore, Realtime Database, Auth, Vercel Functions và Security Rules; không còn Cloudflare Pages và FastAPI.

## 1. Giao diện tại biên

```ts
type RequestInput = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
};

type EventEnvelope = { event: string; t: string; seq: number; data: unknown };

type Snapshot = {
  snapshot_version: string;
  revision: number;
  build_id: string;
  last_seq: number;
  station: StationState;
  simulation: SimulationState;
  junctions: JunctionState[];
  kpi: KpiState;
  routes: RouteState[];
  cameras: CameraState[];
};

type StationLease = {
  holder: string;
  expires_at: number;
  renew_every_ms: 5000;
  ttl_ms: 15000;
};

interface TrafficTransport {
  request<T>(input: RequestInput): Promise<T>;
  subscribe(
    listener: (message: EventEnvelope) => void,
    options?: { sinceSeq?: number; topic?: string; token?: string },
  ): () => void;
  readMedia(path: string, options?: { token?: string; signal?: AbortSignal }): Promise<Blob>;
  snapshot(options?: { signal?: AbortSignal }): Promise<Snapshot>;
  acquireStation(): Promise<StationLease>;
  releaseStation(): Promise<void>;
}
```

- `TrafficTransport` giữ `request`, `subscribe`, `readMedia`; v2 thêm `snapshot()`, `sinceSeq` (tham số `options.sinceSeq` của `subscribe`) và `acquireStation()` (kèm `releaseStation()` để nhả lease khi `pagehide`).
- `path` gồm đường dẫn và query, luôn bắt đầu tại `/api/v1/` với route Function (hoặc đường dẫn nghiệp vụ tương ứng ở adapter public). Adapter Firebase ghép origin Vercel sẵn có, thêm bearer ID token Firebase nếu route yêu cầu, và ánh xạ sang Firestore, RTDB, Auth hoặc Vercel Function theo bảng mục 2. Giữ `ApiError` với `status`, mã `code` và `message`; định dạng lỗi vẫn là `{ error: { code, message, detail? } }`. `subscribe` trả hàm hủy idempotent.
- **Sự kiện và `seq`:** sự kiện ghi bản `events` với `seq` tăng liên tục trong vòng đời nguồn; `t` là giờ UTC dạng ISO 8601. `subscribe` nghe từ `sinceSeq` (mặc định `0` hoặc `last_seq` của snapshot), không lặp sự kiện, resync từ `seq` đã lưu khi mất kết nối. Nếu nguồn reset, bỏ `seq` cũ và đồng bộ lại bằng `snapshot()`. Bỏ polling 5, 15, 30 giây; polling chỉ còn làm dự phòng khi listener lỗi.
- **Lệnh và lease:** lệnh điều khiển gửi qua Function ghi `commands/{command_id}` ở `pending`; UI hiện `pending` tới khi trạm ack `applied`/`rejected` hoặc quá 10 giây thì `expired`. `acquireStation()` giành `station/lease` bằng transaction RTDB; gia hạn mỗi 5 giây; lease hết hạn sau 15 giây không gia hạn. Tab không giữ lease chỉ xem, không ghi `live/*` hay ack lệnh. `snapshot()` chỉ đọc; không ghi dữ liệu.
- `readMedia` nhận đường dẫn ảnh do nghiệp vụ trả về, gồm ảnh mẫu tĩnh trong bản build (ví dụ `/media/sample/...`) và khung camera sống của phiên hiện tại. UI tạo object URL rồi thu hồi khi thay Blob hoặc rời màn hình. `stream.updated` thông báo ID camera và `seq`; ảnh được lấy riêng. snapshot/camera trả `missing` nếu chưa có ảnh và `stale` nếu còn ảnh cũ. Không dùng Cloud Storage; không fallback sang FastAPI.
- Trình duyệt dùng UTC cho dấu thời gian lưu trữ và hiển thị theo múi giờ demo `Asia/Ho_Chi_Minh`. `t_sim` tính bằng giây kể từ lúc chạy kịch bản. Tất cả chiều dài trong đồ thị là mét. ID là chuỗi ổn định, giá trị nullable phải hiện trạng thái tương ứng ở UI. `junction_id` là ID cụm logic. `node_id` là ID điểm điều khiển trong cụm, không dùng OSM ID hoặc số thứ tự mảng làm khóa UI.

## 2. Đối chiếu route, quyền và nơi lưu trữ

Đối chiếu route v1 ở `outputs/smart-traffic/backend/app/main.py` (đã vào tag `archive/fastapi-2026-12` ở `M1-FUNCTIONS`) và kiểu đang dùng ở `outputs/smart-traffic/web/src/lib/types.ts`. Các đường dưới đây bỏ tiền tố `/api/v1` để dễ đọc. Mọi trường và quy tắc luồng hiện hữu được giữ trừ bổ sung của v2.

| Route và nghiệp vụ | Actor | Nơi phục vụ và đường dẫn v2 | Hợp đồng |
|---|---|---|---|
| `/public/lookup`, `/public/alerts` | Khách (Anonymous Auth) | Firestore `violations`, `profiles` đọc theo Security Rules; cảnh báo từ RTDB `live/*` | Chuẩn hóa và truy vấn biển. Lookup trả `items`, `total`, chỉ trạng thái công khai và trường công khai. 422 cho biển sai. Đọc bằng truy vấn có giới hạn, không tải cả collection. |
| `/auth/login`, `/auth/logout`, `/auth/me` | Người dùng mẫu | Firebase Auth; claim `role` trong ID token | Login qua Firebase Auth, trả `access_token`, `token_type`, `expires_in`, `role`. Từ chối khi sai mật khẩu, người dùng tắt hoặc hết phiên. Chỉ Vercel Function đặt claim. |
| `/citizen/account`, `/citizen/account/register`, `/citizen/account/plates` | Công dân | Firestore `profiles/{uid}` (trường hồ sơ); xác minh biển qua Function | Đăng ký, xem hồ sơ, gắn/bỏ biển mẫu. Đăng ký mặc định `citizen`; chỉ Function ghi điểm và biển đã xác minh. |
| `/citizen/violations`, `/citizen/complaints`, `/citizen/notifications` | Công dân | Firestore `violations`, `complaints`, `payments`, `events` đọc theo Rules; tạo khiếu nại ghi `complaints` | Danh sách, chi tiết, nộp phạt, khiếu nại và đánh dấu đã đọc. Quyền theo người sở hữu và biển đã gắn. Tạo khiếu nại của chính mình theo Rules. |
| `/payments` | Công dân (chỉ khi `notified`) | Vercel Function → Firestore `payments/{id}`, `violations/{id}`, `events/{seq}` | Chỉ Function ghi `payments` và chuyển `paid`; trả lại khi chưa `notified`. Dedup theo định danh giao dịch. |
| `/officer/violations`, `/officer/complaints`, `/officer/stats`, `/officer/kpi`, `/officer/heat`, `/officer/streams`, `/officer/audit` | Cán bộ/chỉ huy/quản trị theo quyền | Firestore `violations`, `complaints`, `events`; RTDB `live/kpi`, `live/segments/{id}` đọc theo Rules | Duyệt hồ sơ và khiếu nại, lấy thống kê, bản đồ nhiệt, camera, nhật ký. Giữ lọc và phân trang; bộ đếm dùng `count()`/`sum()`. |
| `/violations/{id}/transition`, `/complaints/{id}/resolve` | Cán bộ/chỉ huy/quản trị theo bảng vòng đời | Vercel Function → Firestore `violations`/`complaints`, `events/{seq}` | Function đọc `shared/catalog/violation-lifecycle.json`, từ chối chuyển trạng thái sai vai trò/bước; trừ/hoàn điểm đúng một lần. |
| `/officer/controls/*`, `/officer/vms`, `/commands` | Chỉ huy/quản trị cho thao tác ghi | Vercel Function → RTDB `commands/{command_id}` | Tạo lệnh `pending`, trả `command_id`; hết hạn sau 10 giây. Trạm ack cập nhật `applied`/`rejected` kèm `reason_code`. |
| `/officer/commands/{command_id}` | Người xem có quyền | RTDB `commands/{command_id}` đọc theo Rules | Trả cùng shape kết quả lệnh trong fixture; UI đọc trạng thái từ snapshot và ack. |
| `/officers/register`, `/officers/{uid}/approve` | Cán bộ đăng ký; admin duyệt | Vercel Function → Firestore `officers/{uid}` và custom claim `role` | Đăng ký kèm số định danh chờ duyệt; chỉ admin đặt claim; admin không nâng quyền qua form/URL/sự kiện. |
| `/admin/users`, `/admin/storage` | Quản trị | Firestore `officers`, `profiles`, `events` đọc theo Rules; đổi trạng thái qua Function | Xem, cấp vai trò được phép, bật/tắt người dùng, xem báo cáo lưu trữ. |
| `/station/*`, `/media/*`, `/cron/cleanup` | Trạm giữ lease hoặc Function | RTDB `station/lease`, `live/*`, `commands/*`; ảnh mẫu trong gói tĩnh; `sessions/{uid}` | Trạm giữ lease mới ghi `live/*` và ack lệnh; gom lô ghi. Function dọn `sessions/{uid}` cũ hơn 24 giờ hằng ngày. |

**Bảng Firestore (PLAN §4.2):**

| Collection | Khoá | Ghi bởi |
|---|---|---|
| `violations` | `id` | Trạm (chỉ tạo `needs_review`), Function (chuyển trạng thái) |
| `payments` | `id` | Function |
| `complaints` | `id` | Công dân tạo, Function xử lý |
| `profiles` | `uid` | Công dân (trường hồ sơ), Function (điểm, biển liên kết đã xác minh) |
| `officers` | `uid` | Function (duyệt, vai trò) |
| `events` | `seq` | Function và trạm, chỉ thêm, không sửa |
| `sessions/{uid}/…` | | Chủ phiên (Anonymous Auth), Function dọn hằng ngày |

**Bảng Realtime Database (PLAN §4.3):**

| Đường dẫn | Nội dung |
|---|---|
| `live/junctions/{id}` | Pha, đếm ngược, hàng chờ |
| `live/kpi` | KPI tổng hợp, `updated_at` |
| `live/segments/{id}` | Mật độ, tốc độ (nguồn của bản đồ nhiệt) |
| `commands/{command_id}` | Lệnh, trạng thái `pending`/`applied`/`rejected`/`expired`, `reason_code` |
| `station/lease` | `holder`, `expires_at`; gia hạn mỗi 5 giây, hết hạn sau 15 giây |

Trạng thái công khai `confirmed`, `notified`, `paid`, `disputed`. Dữ liệu lookup chỉ đưa ID, mã/nhãn vi phạm, thời gian, nhãn nút, camera, trạng thái, mức/nguồn phạt được phép và bằng chứng được phép. Trường sở hữu, tài khoản và chi tiết xử lý nằm trong nghiệp vụ xác thực. Với trạng thái khác, dữ liệu chỉ hiện cho đúng quyền xem hồ sơ. Hình và hồ sơ của public chỉ dùng dữ liệu mô phỏng và fixture. Quyền nghiệp vụ do Security Rules và Vercel Function quyết định; luật nghiệp vụ nằm một chỗ ở `shared/rules/`.

Lỗi dùng `VALIDATION` (422), `FORBIDDEN` (403), `NOT_FOUND` (404), `STATION_UNAVAILABLE` (409 khi gửi lệnh mà thiếu trạm), `STORAGE_UNAVAILABLE` (503), `QUOTA_EXCEEDED` (429 khi chạm ngân sách hoặc hết lượt phiên), `LEASE_REQUIRED` (409 khi ghi mà không giữ lease) và `LEASE_CONFLICT` (409 khi giành lease đã có chủ còn hiệu lực), cùng các mã auth hiện hành của caller. Vi phạm và khiếu nại phải dedup theo định danh giao dịch khi lệnh lặp do reload hoặc retry. UI không hiện thông tin định danh ngoài các trường đã định ở route.

## 3. Snapshot, sự kiện và điều khiển

`snapshot()` / `GET /api/v1/officer/snapshot` trả snapshot bổ sung cho trang điều hành. Trang 3D dùng cùng shape qua transport tới lõi. `snapshot.updated` gửi `{ snapshot_version, revision, last_seq }` để hẹn tải lại snapshot khi cần. Lệnh điều khiển đã nhận trả thêm `command_id`, `status: 'pending'` vào payload tương thích; `GET /api/v1/officer/commands/{command_id}` và `command.updated` dùng cùng shape kết quả trong fixture. UI đọc trạng thái từ snapshot và ack, thay vì suy ra từ HTTP 200 hoặc chỉ từ snapshot đã đổi.

| Trường snapshot | Ý nghĩa |
|---|---|
| `snapshot_version`, `revision`, `build_id`, `last_seq` | Phiên bản `plan-2026-12`, số thứ tự tăng, định danh artifact, `seq` sự kiện cuối cùng đã thấy. |
| `station` | `{ status, id, last_seen_at, lease }`, trạng thái `missing`, `active`, `stale`; `lease` là `{ holder, expires_at }` khi có. Lease chỉ định một tab nhận lệnh tại một lúc. |
| `simulation` | `{ seed, scenario, mode, t_sim, paused }`. `mode` là `fixed` hoặc `smart`. `scenario` giữ tên trong API hiện hành. |
| `junctions` | Mỗi mục có `junction_id`, `node_ids`, `label`, pha hiện tại, nhóm đang được phục vụ, queue và quyết định gần nhất. |
| `kpi` | `wait_avg_s`, `queue_max`, `flow_per_min`, `trips_completed`, `admission_wait`, `recoveries`. Số kết quả A/B lấy từ báo cáo khác, cùng đơn vị. |
| `routes` | Chuyến quan sát gồm `vehicle_id`, nguồn/đích, `junction_ids`, `state` và `reason_code`. `state` là `planned`, `running`, `waiting`, `arrived` hoặc `recovered`. |
| `cameras` | `camera_id`, `junction_id`, `label`, `frame_id`, `source`, `status`, `captured_at`, `width`, `height`. |

**Đồng bộ:** mọi thay đổi có ý nghĩa ghi `events/{seq}` tăng dần và phát `EventEnvelope` với `seq`. Client mới vào gọi `snapshot()`, lưu `last_seq`, rồi `subscribe(..., { sinceSeq: last_seq })`. Mất kết nối thì resync từ `seq` đã lưu; nguồn reset thì bỏ `seq` cũ và lấy snapshot mới. Một client không giữ lease vẫn nhận sự kiện và snapshot nhưng không ghi `live/*` hay ack lệnh.

**Luồng ghi đè:** gửi lệnh → trả `pending` → trạm xác nhận `applied`, trả `rejected` hoặc hết hạn `expired`. Sau 10 giây thời gian thực chưa có ack, hết hạn lệnh, kể cả khi tab quay lại sau đó. Trạm kiểm deadline khi xử lý queue. Lệnh trùng ID trả kết quả đã lưu, ack terminal tới trễ được bỏ qua. Lỗi quyền trả ngay và không phát lệnh. Lệnh lỗi/trạng thái bỏ lỡ có `reason_code`. `applied` có `applied_t_sim`. Bật lại nhận lệnh khi có heartbeat hợp lệ và lease còn hiệu lực.

**Lease trạm:** `acquireStation()` ghi transaction `station/lease` với `holder` (ID tab) và `expires_at = now + 15 giây` khi lease trống hoặc đã hết hạn; nếu người khác đang giữ thì thất bại với `LEASE_CONFLICT`/`LEASE_REQUIRED`. Tab giữ lease gia hạn mỗi 5 giây và gọi `releaseStation()` khi `pagehide`. Mất lease thì dừng ghi `live/*`, dừng ack và UI hiện nút **"Nhận quyền trạm"**.

| Tình huống | `reason_code` |
|---|---|
| Hết giới hạn xanh, nhóm khác chờ lâu hoặc áp lực thắng | `MAX_GREEN`, `WAIT_LIMIT`, `PRESSURE` |
| Giữ xanh tối thiểu, vàng/chờ đỏ chung, lối ra đầy | `MIN_GREEN`, `CLEARANCE`, `EXIT_FULL` |
| Điều khiển chu kỳ hoặc ưu tiên/ghi đè an toàn | `FIXED_SCHEDULE`, `PRIORITY`, `OVERRIDE` |
| Xe chờ vùng xung đột, cạnh bị chặn, thiếu tuyến hợp lệ | `CONFLICT_ZONE`, `EDGE_BLOCKED`, `NO_ROUTE` |
| Đã đổi tuyến/phục hồi có chủ đích | `REROUTED`, `RECOVERY_RECORDED` |
| Không có trạm, từ chối điều khiển, quá thời hạn | `STATION_UNAVAILABLE`, `COMMAND_REJECTED`, `COMMAND_EXPIRED` |
| Hết lượt ghi phiên public hoặc chạm ngân sách quota | `QUOTA_SESSION_LIMIT`, `QUOTA_BUDGET_EXCEEDED` |
| Không giữ lease, lease hết hạn hoặc bị tab khác chiếm | `LEASE_REQUIRED`, `LEASE_EXPIRED`, `LEASE_LOST` |

Frontend map mã thành nhãn tiếng Việt. Mã chưa biết hiển thị “Chưa có diễn giải” và cho phép chẩn đoán bằng log. Backend giữ nguyên ý nghĩa của mã trong v1; mã quota và lease là bổ sung v2. `queue` và `exit_capacity` tính theo xe. `score` có thể âm, biểu thị điểm thuật toán trước bước kiểm an toàn.

## 4. Camera và kết quả nhận diện

- Nguồn camera `live` khi lấy từ phiên 3D (trạm giữ lease), `sample` khi là khung chọn sẵn trong bản build. `status` là `ready`, `missing`, `stale`, `error`. `frame_id`, `captured_at`, `width`, `height` là `null` khi chưa có ảnh. Trả ảnh cũ giữ ID và giờ gốc. `frame_id` khác nhau cho mỗi khung trong lần chạy hiện tại. Không dùng Cloud Storage; ảnh mẫu và ảnh bằng chứng là tệp tĩnh trong gói Vercel.
- Worker trả `frame_id`, `camera_id`, `model_id`, `source`, `status`, `elapsed_ms` và `detections`. `status` là `idle`, `loading`, `ready`, `error`. Khi `ready` và mảng phát hiện rỗng, UI hiện “Chưa phát hiện xe trong khung”. Lỗi có `error` với `code` và `message`. Mỗi mục có `label`, `confidence` trong `[0, 1]`, `box` là `[x, y, width, height]` chuẩn hóa về ảnh gốc, gốc trên trái. Ảnh letterbox/fullscreen dùng kích thước vùng ảnh thực để vẽ. Nếu ID camera hoặc frame thay đổi khi đang suy luận, bỏ kết quả cũ. Mỗi lần inference chỉ trả hộp AI, còn layer hình học gỡ lỗi là nguồn riêng.
- `model_id` là tên mô hình trong `models/<tên>/` kèm `manifest.json` (lớp, kích thước đầu vào, tiền xử lý, SHA-256, giấy phép, nguồn train). Mô hình mặc định chỉ đổi khi thắng YOLOX-Nano trên `models/gt/` qua `npm run model:eval <tên>`.

## 5. Quyền sửa và phiên bản

Điều phối viên sở hữu tài liệu này, fixture và danh mục test ID. Nhánh lõi hiện thực transport, snapshot, lease và camera/worker. Nhánh UI phụ thuộc giao diện này và viết fixture adapter riêng cho phát triển. Đổi trường hoặc ý nghĩa của route/event cần brief chung, review từ cả hai nhánh và commit hợp đồng trước. Sửa fixture sau khi đã biết kết quả test phải có lý do theo yêu cầu và review lại cả bộ test chính lẫn chéo.
