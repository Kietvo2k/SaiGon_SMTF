// Cổng Assistant: bản cục bộ trả lời theo luật từ snapshot (kẹt xe, mức phạt, trạng thái hồ sơ).
// Không dùng LLM, không gọi mạng, không tự bịa số ngoài snapshot.

export type AssistantRequest = {
  question: string;
  /** Snapshot dữ liệu; các khoá trực tiếp hoặc lồng trong `snapshot`. */
  context?: Record<string, unknown> | null;
};

export type AssistantIntent = 'traffic' | 'penalty' | 'application' | 'unknown';

export type AssistantAnswer = {
  answer: string;
  intent: AssistantIntent;
  /** true khi câu trả lời lấy dữ liệu thực có trong snapshot. */
  grounded: boolean;
  /** Đường dẫn trong context đã dùng, ví dụ `penalties[0]`. */
  sources: string[];
};

export type Assistant = {
  ask(request: AssistantRequest): Promise<AssistantAnswer>;
};

export class AssistantError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AssistantError';
    this.code = code;
  }
}

const TRAFFIC_WORDS = ['ket xe', 'un tac', 'giao thong', 'mat do', 'tac duong', 'nut giao', 'di lai', 'tuyen duong', 'tranh ket'];
const PENALTY_WORDS = ['phat', 'vi pham', 'bien lai', 'xu phat', 'muc tien', 'tien phat'];
const APPLICATION_WORDS = ['ho so', 'trang thai', 'khieu nai', 'duyet', 'tien do', 'don cua toi', 'ma ho so'];

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sourceFrom(context: Record<string, unknown>, key: string): unknown {
  if (Object.prototype.hasOwnProperty.call(context, key)) return context[key];
  const snapshot = context.snapshot;
  if (isRecord(snapshot) && Object.prototype.hasOwnProperty.call(snapshot, key)) return snapshot[key];
  return undefined;
}

function arraySource(context: Record<string, unknown>, keys: string[]): { items: Record<string, unknown>[]; path: string } | null {
  for (const key of keys) {
    const value = sourceFrom(context, key);
    if (Array.isArray(value)) {
      return {
        items: value.filter(isRecord),
        path: key,
      };
    }
  }
  return null;
}

function recordSource(context: Record<string, unknown>, keys: string[]): { value: Record<string, unknown>; path: string } | null {
  for (const key of keys) {
    const value = sourceFrom(context, key);
    if (isRecord(value)) return { value, path: key };
  }
  return null;
}

function scalarText(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return null;
}

function formatVnd(value: number): string {
  const digits = Math.trunc(Math.abs(value)).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${value < 0 ? '-' : ''}${grouped} VND`;
}

function formatAmount(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return formatVnd(value);
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return formatVnd(Number(value.trim()));
  return null;
}

function labelOf(item: Record<string, unknown>, index: number): string {
  const name = scalarText(item.name) ?? scalarText(item.description) ?? scalarText(item.title);
  const code = scalarText(item.code) ?? scalarText(item.id);
  if (name && code) return `${name} (${code})`;
  if (name) return name;
  if (code) return code;
  return `mục ${index + 1}`;
}

function trafficAnswer(context: Record<string, unknown>, question: string): AssistantAnswer {
  const source = arraySource(context, ['traffic', 'junctions', 'congestion']);
  if (!source || source.items.length === 0) {
    return { answer: 'Snapshot chưa có dữ liệu kẹt xe.', intent: 'traffic', grounded: false, sources: [] };
  }
  const normalizedQuestion = normalize(question);
  const matched = source.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => {
      const id = normalize(scalarText(item.junction_id) ?? scalarText(item.id) ?? '');
      const name = normalize(scalarText(item.name) ?? '');
      return (id.length >= 2 && normalizedQuestion.includes(id)) || (name.length >= 2 && normalizedQuestion.includes(name));
    });
  const rows = (matched.length > 0 ? matched : source.items.map((item, index) => ({ item, index }))).slice(0, 5);
  const parts = rows.map(({ item, index }) => {
    const name = scalarText(item.name) ?? scalarText(item.junction_id) ?? scalarText(item.id) ?? `nút ${index + 1}`;
    const details: string[] = [];
    const level = scalarText(item.congestion) ?? scalarText(item.level) ?? scalarText(item.status);
    if (level) details.push(`mức ${level}`);
    const density = item.density;
    if (typeof density === 'number' && Number.isFinite(density)) details.push(`mật độ ${density}`);
    const delay = item.delay_s ?? item.delayS;
    if (typeof delay === 'number' && Number.isFinite(delay)) details.push(`trễ ${delay} giây`);
    return details.length ? `${name}: ${details.join(', ')}` : name;
  });
  const prefix = matched.length === 0 && question.trim() && source.items.length > rows.length
    ? `Snapshot có ${source.items.length} mục; các mục nổi bật: `
    : 'Snapshot kẹt xe: ';
  return {
    answer: `${prefix}${parts.join('; ')}.`,
    intent: 'traffic',
    grounded: true,
    sources: rows.map(({ index }) => `${source.path}[${index}]`),
  };
}

function penaltyAnswer(context: Record<string, unknown>, question: string): AssistantAnswer {
  const source = arraySource(context, ['penalties', 'fines', 'violation_penalties']);
  if (!source || source.items.length === 0) {
    return { answer: 'Snapshot chưa có bảng mức phạt.', intent: 'penalty', grounded: false, sources: [] };
  }
  const normalizedQuestion = normalize(question);
  const matched = source.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => {
      const code = normalize(scalarText(item.code) ?? scalarText(item.id) ?? '');
      const name = normalize(scalarText(item.name) ?? scalarText(item.description) ?? '');
      const haystack = normalizedQuestion.replace(/\s+/g, ' ');
      return (code.length >= 2 && haystack.includes(code)) || (name.length >= 2 && haystack.includes(name));
    });
  if (matched.length === 0) {
    const wantsList = /(danh sach|liet ke|cac muc phat|gom nhung muc phat)/.test(normalizedQuestion);
    if (!wantsList) {
      return {
        answer: 'Không thấy mức phạt khớp trong snapshot.',
        intent: 'penalty',
        grounded: false,
        sources: [],
      };
    }
    const parts = source.items.slice(0, 5).map((item, index) => {
      const amount = formatAmount(item.amount ?? item.amount_vnd);
      return amount ? `${labelOf(item, index)}: ${amount}` : `${labelOf(item, index)}: chưa có số tiền trong snapshot`;
    });
    return {
      answer: `Mức phạt trong snapshot: ${parts.join('; ')}.`,
      intent: 'penalty',
      grounded: true,
      sources: source.items.slice(0, 5).map((_, index) => `${source.path}[${index}]`),
    };
  }
  const { item, index } = matched[0];
  const label = labelOf(item, index);
  const amount = formatAmount(item.amount ?? item.amount_vnd);
  if (!amount) {
    return {
      answer: `Mục ${label} không có số tiền trong snapshot.`,
      intent: 'penalty',
      grounded: false,
      sources: [`${source.path}[${index}]`],
    };
  }
  return {
    answer: `Mức phạt cho ${label} là ${amount} theo snapshot.`,
    intent: 'penalty',
    grounded: true,
    sources: [`${source.path}[${index}]`],
  };
}

function applicationAnswer(context: Record<string, unknown>): AssistantAnswer {
  const source = recordSource(context, ['application', 'record', 'profile']);
  if (!source || Object.keys(source.value).length === 0) {
    return { answer: 'Snapshot chưa có dữ liệu hồ sơ.', intent: 'application', grounded: false, sources: [] };
  }
  const parts: string[] = [];
  const sources: string[] = [];
  const id = scalarText(source.value.id ?? source.value.application_id ?? source.value.ma_ho_so);
  if (id) {
    parts.push(`mã ${id}`);
    sources.push(`${source.path}.id`);
  }
  const status = scalarText(source.value.status ?? source.value.state ?? source.value.trang_thai);
  if (status) {
    parts.push(`trạng thái ${status}`);
    sources.push(`${source.path}.status`);
  }
  const updated = scalarText(source.value.updated_at ?? source.value.updatedAt);
  if (updated) {
    parts.push(`cập nhật ${updated}`);
    sources.push(`${source.path}.updated_at`);
  }
  const reason = scalarText(source.value.reason ?? source.value.reason_code);
  if (reason) {
    parts.push(`lý do ${reason}`);
    sources.push(`${source.path}.reason`);
  }
  if (parts.length === 0) {
    return {
      answer: 'Hồ sơ trong snapshot không có trường trạng thái để trả lời.',
      intent: 'application',
      grounded: false,
      sources: [],
    };
  }
  return {
    answer: `Hồ sơ: ${parts.join('; ')}.`,
    intent: 'application',
    grounded: true,
    sources,
  };
}

export function createLocalAssistant(): Assistant {
  return {
    async ask(request: AssistantRequest): Promise<AssistantAnswer> {
      if (!request || typeof request.question !== 'string' || !request.question.trim()) {
        throw new AssistantError('INVALID_QUESTION', 'Thiếu câu hỏi.');
      }
      const context = isRecord(request.context) ? request.context : {};
      const q = normalize(request.question);
      const hasWord = (words: string[]): boolean => words.some(word => q.includes(word));

      // Ưu tiên mức phạt vì "vi phạm giao thông" chứa cả từ khoá giao thông.
      if (hasWord(PENALTY_WORDS)) return penaltyAnswer(context, request.question);
      if (hasWord(APPLICATION_WORDS)) return applicationAnswer(context);
      if (hasWord(TRAFFIC_WORDS)) return trafficAnswer(context, request.question);
      return {
        answer: 'Trợ lý cục bộ chỉ trả lời về kẹt xe, mức phạt và trạng thái hồ sơ dựa trên snapshot.',
        intent: 'unknown',
        grounded: false,
        sources: [],
      };
    },
  };
}
