// Khai báo kiểu cho cầu nối payment-qr-bridge.mjs khớp shared/ports/payment-qr.ts.
export type PaymentAccount = {
  bankBin: string;
  accountNumber: string;
  bankName?: string;
  holderName?: string;
};

export type QrMatrix = {
  version: number;
  size: number;
  ecc: 'M';
  mask: number;
  modules: boolean[][];
};

export type PaymentQRResult = {
  payload: string;
  crc: string;
  normalizedRef: string;
  amount: number;
  account: PaymentAccount;
  qr: QrMatrix;
};

export type PaymentQR = {
  create(request: { amount: number; ref: string; account: PaymentAccount }): Promise<PaymentQRResult>;
};

export function createLocalPaymentQR(): PaymentQR;
export function crc16Ccitt(input: string): string;
export function verifyCrc(payload: string): boolean;
export function normalizeRef(input: string): string;
export function buildVietQrPayload(options: {
  amount: number;
  ref: string;
  account: PaymentAccount;
}): { payload: string; crc: string; normalizedRef: string };
