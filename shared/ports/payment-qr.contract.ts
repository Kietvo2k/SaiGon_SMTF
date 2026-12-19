// Test hợp đồng cho PaymentQR. Nhóm B gọi runContractTests(adapter) với adapter của họ.
// CRC, TLV và chuẩn hoá nội dung được tính lại độc lập trong tệp này.

import assert from 'node:assert/strict';
import type { PaymentAccount, PaymentQR, PaymentQRResult } from './payment-qr.ts';
import type { ContractReport } from './route.contract.ts';

export const PAYMENT_QR_CONTRACT_ACCOUNT: PaymentAccount = {
  bankBin: '970415',
  accountNumber: '1029384756',
  bankName: 'Ngân hàng mẫu kho bạc',
  holderName: 'KHO BAC NHA NUOC MAU',
};

export type PaymentQRContractOptions = {
  account?: PaymentAccount;
  amount?: number;
  /** Nội dung có dấu để kiểm chuẩn hoá. */
  ref?: string;
};

function crc16Reference(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function normalizeReference(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 25)
    .trim();
}

function parseTlv(text: string): Array<{ tag: string; value: string }> {
  const fields: Array<{ tag: string; value: string }> = [];
  let offset = 0;
  while (offset < text.length) {
    assert.ok(offset + 4 <= text.length, `TLV thiếu header tại vị trí ${offset}`);
    const tag = text.slice(offset, offset + 2);
    const lengthText = text.slice(offset + 2, offset + 4);
    assert.match(lengthText, /^\d{2}$/, `độ dài TLV không hợp lệ cho tag ${tag}`);
    const length = Number(lengthText);
    const start = offset + 4;
    assert.ok(start + length <= text.length, `TLV ${tag} vượt quá cuối chuỗi`);
    fields.push({ tag, value: text.slice(start, start + length) });
    offset = start + length;
  }
  return fields;
}

function assertQrMatrix(qr: PaymentQRResult['qr']): void {
  assert.ok(qr && typeof qr === 'object', 'kết quả phải có ma trận QR');
  assert.ok(Number.isInteger(qr.version) && qr.version >= 1 && qr.version <= 40, 'phiên bản QR hợp lệ');
  assert.equal(qr.size, qr.version * 4 + 17, 'kích thước ma trận QR khớp phiên bản');
  assert.equal(qr.modules.length, qr.size, 'ma trận QR phải vuông theo số dòng');
  for (const row of qr.modules) {
    assert.equal(row.length, qr.size, 'mọi dòng ma trận QR đủ cột');
    for (const cell of row) assert.equal(typeof cell, 'boolean', 'ô QR phải là boolean');
  }
  const size = qr.size;
  // Ba mẫu dò 7x7 ở ba góc.
  const finderDark = (top: number, left: number, dr: number, dc: number): boolean => {
    if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
    return dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
  };
  for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]] as Array<[number, number]>) {
    for (let dr = 0; dr < 7; dr++) {
      for (let dc = 0; dc < 7; dc++) {
        assert.equal(
          qr.modules[top + dr][left + dc],
          finderDark(top, left, dr, dc),
          `mẫu dò tại (${top},${left}) sai ô (${dr},${dc})`,
        );
      }
    }
  }
  assert.equal(qr.modules[size - 8][8], true, 'ô tối cố định ở (size-8, 8) phải đen');
}

export async function runContractTests(adapter: PaymentQR, options: PaymentQRContractOptions = {}): Promise<ContractReport> {
  if (!adapter || typeof adapter.create !== 'function') {
    throw new TypeError('Adapter PaymentQR thiếu hàm create().');
  }
  const account = options.account ?? PAYMENT_QR_CONTRACT_ACCOUNT;
  const amount = options.amount ?? 150000;
  const ref = options.ref ?? 'Nộp phạt đèn đỏ';
  const cases: string[] = [];
  const run = async (name: string, body: () => Promise<void>): Promise<void> => {
    try {
      await body();
      cases.push(name);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Hợp đồng PaymentQR — ca "${name}": ${message}`);
    }
  };

  await run('payload VietQR có TLV số tiền, nội dung và tài khoản đúng', async () => {
    const result = await adapter.create({ amount, ref, account });
    assert.equal(typeof result.payload, 'string');
    assert.ok(result.payload.startsWith('000201'), 'đầu payload là tag 00 = 01');
    const fields = parseTlv(result.payload);
    const top = new Map(fields.map(field => [field.tag, field.value]));
    assert.equal(top.get('00'), '01');
    assert.equal(top.get('01'), '12');
    assert.equal(top.get('53'), '704', 'đơn vị tiền tệ VND');
    assert.equal(top.get('54'), String(amount), 'số tiền trong tag 54');
    assert.equal(top.get('58'), 'VN');
    assert.equal(result.amount, amount);

    const merchant = parseTlv(top.get('38') ?? '');
    const merchantMap = new Map(merchant.map(field => [field.tag, field.value]));
    assert.equal(merchantMap.get('00'), 'A000000727', 'GUID VietQR');
    assert.equal(merchantMap.get('02'), 'QRIBFTTA', 'mã dịch vụ chuyển tài khoản');
    const beneficiary = parseTlv(merchantMap.get('01') ?? '');
    const beneficiaryMap = new Map(beneficiary.map(field => [field.tag, field.value]));
    assert.equal(beneficiaryMap.get('00'), account.bankBin, 'BIN ngân hàng trong tài khoản thụ hưởng');
    assert.equal(beneficiaryMap.get('01'), account.accountNumber, 'số tài khoản trong tài khoản thụ hưởng');

    const additional = parseTlv(top.get('62') ?? '');
    const additionalMap = new Map(additional.map(field => [field.tag, field.value]));
    const expected = normalizeReference(ref);
    assert.equal(additionalMap.get('08'), expected, 'nội dung chuyển khoản đã chuẩn hoá');
    assert.equal(result.normalizedRef, expected, 'trường normalizedRef phải khớp');
  });

  await run('CRC16-CCITT đúng chuẩn và khớp thân payload', async () => {
    const result = await adapter.create({ amount, ref, account });
    const crc = result.payload.slice(-4);
    const expected = crc16Reference(result.payload.slice(0, -4));
    assert.equal(crc, expected, 'CRC trong payload phải khớp cách tính độc lập');
    assert.equal(result.payload.slice(-8, -4), '6304', 'tag CRC phải là 6304');
    assert.equal(result.crc, crc, 'trường crc phải khớp 4 ký tự cuối payload');
    assert.match(crc, /^[0-9A-F]{4}$/, 'CRC là 4 ký tự hex in hoa');
  });

  await run('ma trận QR hợp lệ để vẽ', async () => {
    const result = await adapter.create({ amount, ref, account });
    assertQrMatrix(result.qr);
  });

  await run('nội dung tiếng Việt có dấu được chuẩn hoá không dấu, in hoa', async () => {
    const accented = 'Nộp phạt ĐÈN ĐỎ!';
    const expected = normalizeReference(accented);
    assert.ok(!/[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/iu.test(expected));
    const result = await adapter.create({ amount, ref: accented, account });
    assert.equal(result.normalizedRef, expected);
    const top = new Map(parseTlv(result.payload).map(field => [field.tag, field.value]));
    const additional = new Map(parseTlv(top.get('62') ?? '').map(field => [field.tag, field.value]));
    assert.equal(additional.get('08'), expected);
  });

  await run('từ chối số tiền 0', async () => {
    await assert.rejects(
      async () => await adapter.create({ amount: 0, ref, account }),
      'số tiền 0 phải bị từ chối',
    );
  });

  await run('từ chối số tiền âm', async () => {
    await assert.rejects(
      async () => await adapter.create({ amount: -1000, ref, account }),
      'số tiền âm phải bị từ chối',
    );
  });

  return { port: 'PaymentQR', cases };
}
