// Cổng Notifier: bản cục bộ ghi thông báo vào hộp thư trong ứng dụng.
// Không gửi Telegram/email, không gọi mạng. Gửi idempotent theo `key`.

export type NotificationChannel = 'inbox' | 'email' | 'telegram' | 'sms' | string;

export type NotificationRequest = {
  /** Người nhận: ID người dùng, biển số, email hoặc chat nếu adapter ngoài dùng. */
  to: string;
  channel: NotificationChannel;
  /** Mã hoặc chuỗi mẫu; hỗ trợ chỗ trống dạng {{tên_trường}} lấy từ data. */
  template: string;
  data?: Record<string, unknown>;
  /** Khoá idempotency: gửi lại cùng khoá trả cùng bản ghi, không tạo thêm thư. */
  key?: string;
};

export type NotificationResult = {
  id: string;
  to: string;
  channel: string;
  template: string;
  data: Record<string, unknown>;
  /** Nội dung đã điền chỗ trống (adapter ngoài có thể dùng làm body). */
  message: string;
  createdAt: string;
  /** true nếu lần gọi này trùng khoá và trả lại bản ghi cũ. */
  deduplicated: boolean;
};

export type Notifier = {
  send(request: NotificationRequest): Promise<NotificationResult>;
};

export type LocalNotifier = Notifier & {
  /** Đọc hộp thư cục bộ, lọc theo người nhận nếu truyền `to`. */
  inbox(to?: string): NotificationResult[];
};

export class NotifierError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'NotifierError';
    this.code = code;
  }
}

function renderTemplate(template: string, data: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(data, key)) return match;
    const value = data[key];
    return value === null || value === undefined ? '' : String(value);
  });
}

function validateRequest(request: NotificationRequest): {
  to: string;
  channel: string;
  template: string;
  data: Record<string, unknown>;
  key: string | null;
} {
  if (!request || typeof request !== 'object') {
    throw new NotifierError('INVALID_REQUEST', 'Thiếu dữ liệu thông báo.');
  }
  const { to, channel, template } = request;
  if (typeof to !== 'string' || !to.trim()) {
    throw new NotifierError('INVALID_RECIPIENT', 'Thiếu người nhận `to`.');
  }
  if (typeof channel !== 'string' || !channel.trim()) {
    throw new NotifierError('INVALID_CHANNEL', 'Thiếu kênh `channel`.');
  }
  if (typeof template !== 'string' || !template.trim()) {
    throw new NotifierError('INVALID_TEMPLATE', 'Thiếu mẫu `template`.');
  }
  const data = request.data && typeof request.data === 'object' && !Array.isArray(request.data)
    ? { ...request.data }
    : {};
  let key: string | null = null;
  if (request.key !== undefined) {
    if (typeof request.key !== 'string' || !request.key.trim()) {
      throw new NotifierError('INVALID_KEY', 'Khoá idempotency phải là chuỗi khác rỗng.');
    }
    key = request.key.trim();
  }
  return { to: to.trim(), channel: channel.trim(), template, data, key };
}

export function createLocalNotifier(options: { now?: () => Date } = {}): LocalNotifier {
  const now = options.now ?? (() => new Date());
  const records: NotificationResult[] = [];
  const byKey = new Map<string, NotificationResult>();
  let sequence = 0;

  return {
    async send(request: NotificationRequest): Promise<NotificationResult> {
      const { to, channel, template, data, key } = validateRequest(request);
      if (key !== null) {
        const existing = byKey.get(key);
        if (existing) return { ...existing, data: { ...existing.data }, deduplicated: true };
      }
      sequence += 1;
      const result: NotificationResult = {
        id: `ntf-${String(sequence).padStart(4, '0')}`,
        to,
        channel,
        template,
        data,
        message: renderTemplate(template, data),
        createdAt: now().toISOString(),
        deduplicated: false,
      };
      records.push({ ...result, data: { ...result.data } });
      if (key !== null) byKey.set(key, { ...result, data: { ...result.data } });
      return result;
    },
    inbox(to?: string): NotificationResult[] {
      const filtered = to === undefined ? records : records.filter(record => record.to === to);
      return filtered.map(record => ({ ...record, data: { ...record.data }, deduplicated: false }));
    },
  };
}

/** Bản chỉ đọc để adapter ngoài bọc lõi cục bộ khi chưa cấu hình được kênh thật. */
export function createInboxOnlyNotifier(): Notifier {
  const local = createLocalNotifier();
  return { send: request => local.send(request) };
}
