// Cầu nối ESM để web dùng cổng PaymentQR cục bộ trong shared/ports.
// shared/ports dùng import './qr.ts' nên tệp này nạp qua Vite; kiểu khai báo ở payment-qr-bridge.d.mts.
export {
  createLocalPaymentQR,
  crc16Ccitt,
  verifyCrc,
  normalizeRef,
  buildVietQrPayload
} from '../../../../../../shared/ports/payment-qr.ts';
