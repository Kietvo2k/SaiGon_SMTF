// Cổng PaymentQR: bản cục bộ sinh payload VietQR (EMVCo TLV + CRC16-CCITT) và ma trận QR.
// Không gọi mạng. Tài khoản kho báu mẫu do nơi gọi truyền vào.

import { encodeQrMatrix, QrEncodeError } from './qr.ts';
import type { QrMatrix } from './qr.ts';

export type PaymentAccount = {
  /** Mã BIN ngân hàng 6 chữ số (ví dụ 970415). */
  bankBin: string;
  /** Số tài khoản nhận tiền, 1–19 ký tự chữ/số. */
  accountNumber: string;
  bankName?: string;
  holderName?: string;
};

export type PaymentQRRequest = {
  /** Số tiền VND, số nguyên dương. */
  amount: number;
  /** Nội dung chuyển khoản; được chuẩn hoá thành không dấu, in hoa, tối đa 25 ký tự. */
  ref: string;
  account: PaymentAccount;
};

export type PaymentQRResult = {
  /** Chuỗi EMVCo/VietQR hoàn chỉnh, kết thúc bằng CRC 4 ký tự hex. */
  payload: string;
  /** CRC16-CCITT của payload (4 ký tự hex in hoa). */
  crc: string;
  /** Nội dung đã chuẩn hoá đưa vào tag 62.08. */
  normalizedRef: string;
  amount: number;
  account: PaymentAccount;
  qr: QrMatrix;
};

export type PaymentQR = {
  create(request: PaymentQRRequest): Promise<PaymentQRResult>;
};

export class PaymentQRError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PaymentQRError';
    this.code = code;
  }
}

/** CRC16-CCITT (đa thức 0x1021, khởi tạo 0xFFFF) theo chuẩn EMVCo/VietQR, trả về 4 ký tự hex in hoa. */
export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Kiểm chuỗi VietQR/EMVCo kết thúc bằng tag 63 độ dài 04 và CRC khớp. */
export function verifyCrc(payload: string): boolean {
  if (typeof payload !== 'string' || payload.length < 8) return false;
  const crcIndex = payload.lastIndexOf('6304');
  if (crcIndex === -1 || crcIndex !== payload.length - 8) return false;
  const expected = crc16Ccitt(payload.slice(0, payload.length - 4));
  return payload.slice(payload.length - 4) === expected;
}

const MAX_REF_LENGTH = 25;

/**
 * Chuẩn hoá nội dung chuyển khoản theo quy ước VietQR: bỏ dấu tiếng Việt (đ → D),
 * chữ in hoa, chỉ giữ chữ/số/khoảng trắng, gộp khoảng trắng, tối đa 25 ký tự.
 */
export function normalizeRef(input: string): string {
  if (typeof input !== 'string') {
    throw new PaymentQRError('INVALID_REF', 'Nội dung chuyển khoản phải là chuỗi.');
  }
  const withoutMarks = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
  const normalized = withoutMarks
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const truncated = normalized.slice(0, MAX_REF_LENGTH).trim();
  if (!truncated) {
    throw new PaymentQRError('INVALID_REF', 'Nội dung chuyển khoản không còn ký tự hợp lệ sau chuẩn hoá.');
  }
  return truncated;
}

function tlv(tag: string, value: string): string {
  if (value.length > 99) {
    throw new PaymentQRError('TLV_TOO_LONG', `Trường ${tag} dài ${value.length} ký tự, vượt quá 99.`);
  }
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

function validateRequest(request: PaymentQRRequest): { amount: number; ref: string; account: PaymentAccount } {
  if (!request || typeof request !== 'object') {
    throw new PaymentQRError('INVALID_REQUEST', 'Thiếu dữ liệu tạo QR thanh toán.');
  }
  const { amount, ref, account } = request;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
    throw new PaymentQRError('INVALID_AMOUNT', 'Số tiền phải là số nguyên dương (VND).');
  }
  if (!Number.isSafeInteger(amount)) {
    throw new PaymentQRError('INVALID_AMOUNT', 'Số tiền vượt giới hạn an toàn.');
  }
  if (
    !account ||
    typeof account !== 'object' ||
    typeof account.bankBin !== 'string' ||
    !/^\d{6}$/.test(account.bankBin)
  ) {
    throw new PaymentQRError('INVALID_ACCOUNT', 'Mã BIN ngân hàng phải gồm đúng 6 chữ số.');
  }
  if (
    typeof account.accountNumber !== 'string' ||
    !/^[A-Za-z0-9]{1,19}$/.test(account.accountNumber)
  ) {
    throw new PaymentQRError('INVALID_ACCOUNT', 'Số tài khoản phải gồm 1–19 ký tự chữ hoặc số.');
  }
  return { amount, ref: normalizeRef(ref), account };
}

/** Dựng payload VietQR từ dữ liệu đã kiểm (xuất riêng để test CRC và TLV). */
export function buildVietQrPayload(options: {
  amount: number;
  ref: string;
  account: PaymentAccount;
}): { payload: string; crc: string; normalizedRef: string } {
  const normalizedRef = normalizeRef(options.ref);
  const amount = options.amount;
  const account = options.account;

  // Tag 38: thông tin tài khoản thụ hưởng (NAPAS/VietQR GUID A000000727).
  const beneficiary = tlv('00', account.bankBin) + tlv('01', account.accountNumber);
  const merchantInfo = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');
  // Tag 62: dữ liệu bổ sung, 08 là nội dung chuyển khoản.
  const additional = tlv('08', normalizedRef);

  const body =
    tlv('00', '01') +
    tlv('01', '12') +
    tlv('38', merchantInfo) +
    tlv('53', '704') +
    tlv('54', String(amount)) +
    tlv('58', 'VN') +
    tlv('62', additional) +
    '6304';
  const crc = crc16Ccitt(body);
  return { payload: body + crc, crc, normalizedRef };
}

export function createLocalPaymentQR(): PaymentQR {
  return {
    async create(request: PaymentQRRequest): Promise<PaymentQRResult> {
      const { amount, ref, account } = validateRequest(request);
      const { payload, crc, normalizedRef } = buildVietQrPayload({ amount, ref, account });
      let qr: QrMatrix;
      try {
        qr = encodeQrMatrix(payload);
      } catch (error) {
        if (error instanceof QrEncodeError) {
          throw new PaymentQRError(error.code, error.message);
        }
        throw error;
      }
      return {
        payload,
        crc,
        normalizedRef,
        amount,
        account: { ...account },
        qr,
      };
    },
  };
}
