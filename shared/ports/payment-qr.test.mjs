import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PaymentQRError,
  crc16Ccitt,
  createLocalPaymentQR,
  normalizeRef,
  verifyCrc,
} from './payment-qr.ts';
import { encodeQrMatrix, qrToText } from './qr.ts';
import { PAYMENT_QR_CONTRACT_ACCOUNT, runContractTests } from './payment-qr.contract.ts';

test('hợp đồng PaymentQR xanh với bản cục bộ', async () => {
  const adapter = createLocalPaymentQR();
  const report = await runContractTests(adapter);
  assert.equal(report.port, 'PaymentQR');
  assert.ok(report.cases.length >= 6, `phải chạy đủ ca, nhận ${report.cases.length}`);
});

test('CRC16-CCITT khớp giá trị kiểm chuẩn "123456789" = 29B1', () => {
  assert.equal(crc16Ccitt('123456789'), '29B1');
});

test('payload VietQR đúng thứ tự tag, độ dài và CRC, verifyCrc phát hiện sửa đổi', async () => {
  const adapter = createLocalPaymentQR();
  const result = await adapter.create({
    amount: 150000,
    ref: 'Nộp phạt đèn đỏ',
    account: PAYMENT_QR_CONTRACT_ACCOUNT,
  });
  assert.ok(result.payload.startsWith('00020101021238'), 'mở đầu là tag 00, 01 và 38');
  assert.match(result.payload.slice(12, 16), /^38\d{2}$/, 'tag 38 có độ dài hai chữ số');
  assert.ok(result.payload.includes('5802VN'));
  assert.ok(result.payload.endsWith(result.crc));
  assert.equal(verifyCrc(result.payload), true);
  assert.equal(result.normalizedRef, 'NOP PHAT DEN DO');
  assert.equal(verifyCrc(result.payload.slice(0, -1) + '0'), false);
  assert.equal(verifyCrc('khong-phai-emvco'), false);
});

test('chuẩn hoá nội dung tiếng Việt có dấu, ký tự đặc biệt và cắt 25 ký tự', () => {
  assert.equal(normalizeRef('Nộp phạt ĐÈN ĐỎ!'), 'NOP PHAT DEN DO');
  assert.equal(normalizeRef('  đường   Lê   Lợi  '), 'DUONG LE LOI');
  assert.equal(normalizeRef('Đăng ký xe máy cá nhân'), 'DANG KY XE MAY CA NHAN');
  const long = normalizeRef('Nộp phạt vi phạm giao thông đường bộ rất dài');
  assert.equal(long.length, 25);
  assert.equal(long, 'NOP PHAT VI PHAM GIAO THO');
  assert.throws(() => normalizeRef('!!!'), PaymentQRError);
  assert.throws(() => normalizeRef(''), PaymentQRError);
});

test('từ chối số tiền 0, âm, lẻ và tài khoản sai', async () => {
  const adapter = createLocalPaymentQR();
  const base = { ref: 'Nộp phạt', account: PAYMENT_QR_CONTRACT_ACCOUNT };
  for (const amount of [0, -1, 12.5, Number.NaN]) {
    await assert.rejects(async () => await adapter.create({ ...base, amount }), error => {
      assert.ok(error instanceof PaymentQRError);
      assert.equal(error.code, 'INVALID_AMOUNT');
      return true;
    });
  }
  await assert.rejects(
    async () => await adapter.create({ amount: 1000, ref: 'Nộp phạt', account: { ...PAYMENT_QR_CONTRACT_ACCOUNT, bankBin: '12345' } }),
    error => error instanceof PaymentQRError && error.code === 'INVALID_ACCOUNT',
  );
  await assert.rejects(
    async () => await adapter.create({ amount: 1000, ref: 'Nộp phạt', account: { ...PAYMENT_QR_CONTRACT_ACCOUNT, accountNumber: '12-34' } }),
    error => error instanceof PaymentQRError && error.code === 'INVALID_ACCOUNT',
  );
});

test('encoder QR sinh ma trận hợp lệ cho nhiều độ dài, kể cả vượt phiên bản 7', () => {
  const small = encodeQrMatrix('000201010212');
  assert.equal(small.version, 1);
  assert.equal(small.size, 21);
  assert.equal(small.ecc, 'M');
  assert.ok(small.mask >= 0 && small.mask <= 7);
  assert.ok(small.modules.flat().some(cell => cell));
  assert.ok(small.modules.flat().some(cell => !cell));

  const long = encodeQrMatrix('A'.repeat(260));
  assert.ok(long.version >= 11, `chuỗi 260 byte nên cần phiên bản cao, nhận ${long.version}`);
  assert.equal(long.size, long.version * 4 + 17);
  // Version info có ở phiên bản >= 7: kiểm nhanh ma trận vuông và có ô tối cố định.
  assert.equal(long.modules[long.size - 8][8], true);

  const text = qrToText(small, 1);
  assert.equal(text.split('\n').length, small.size + 2);
});
