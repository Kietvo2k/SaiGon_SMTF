// Bộ mã hoá QR byte mode tối giản (mức sửa lỗi M, phiên bản 1–15), không phụ thuộc gói ngoài.
// Chỉ viết cú pháp TypeScript erasable để Node 24 chạy trực tiếp bằng type stripping.

export type QrMatrix = {
  version: number;
  size: number;
  ecc: 'M';
  mask: number;
  /** modules[row][col] = true là ô đen. Không kèm vùng trắng yên (quiet zone). */
  modules: boolean[][];
};

export class QrEncodeError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'QrEncodeError';
    this.code = code;
  }
}

// Mức sửa lỗi M: số codeword dữ liệu, số codeword ECC mỗi khối, số khối.
const ECC_M: Record<number, { data: number; eccPerBlock: number; blocks: number }> = {
  1: { data: 16, eccPerBlock: 10, blocks: 1 },
  2: { data: 28, eccPerBlock: 16, blocks: 1 },
  3: { data: 44, eccPerBlock: 26, blocks: 1 },
  4: { data: 64, eccPerBlock: 18, blocks: 2 },
  5: { data: 86, eccPerBlock: 24, blocks: 2 },
  6: { data: 108, eccPerBlock: 16, blocks: 4 },
  7: { data: 124, eccPerBlock: 18, blocks: 4 },
  8: { data: 154, eccPerBlock: 22, blocks: 4 },
  9: { data: 182, eccPerBlock: 22, blocks: 5 },
  10: { data: 216, eccPerBlock: 26, blocks: 5 },
  11: { data: 254, eccPerBlock: 30, blocks: 5 },
  12: { data: 290, eccPerBlock: 22, blocks: 8 },
  13: { data: 334, eccPerBlock: 22, blocks: 9 },
  14: { data: 365, eccPerBlock: 24, blocks: 9 },
  15: { data: 415, eccPerBlock: 24, blocks: 10 },
};

const ALIGN_POSITIONS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
  11: [6, 30, 54],
  12: [6, 32, 58],
  13: [6, 34, 62],
  14: [6, 26, 46, 66],
  15: [6, 26, 48, 70],
};

const MAX_VERSION = 15;

// Trường hữu hạn GF(256) với đa thức nguyên thuỷ x^8 + x^4 + x^3 + x^2 + 1 (0x11D).
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let value = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: number[], generator: number[], degree: number): number[] {
  const rem = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    if (factor !== 0) {
      for (let i = 0; i < degree; i++) rem[i] ^= gfMul(generator[i + 1], factor);
    }
  }
  return rem;
}

function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | (rem & 0xfff);
}

function formatBits(mask: number): number {
  // Mức M có 2 bit chỉ mức = 00.
  const data = mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

type BitBuffer = { bits: number[] };

function appendBits(buffer: BitBuffer, value: number, length: number): void {
  for (let i = length - 1; i >= 0; i--) buffer.bits.push((value >>> i) & 1);
}

function encodeDataCodewords(bytes: Uint8Array, version: number): number[] {
  const spec = ECC_M[version];
  const capacityBits = spec.data * 8;
  const countBits = version <= 9 ? 8 : 16;
  const buffer: BitBuffer = { bits: [] };
  appendBits(buffer, 0b0100, 4); // byte mode
  appendBits(buffer, bytes.length, countBits);
  for (const byte of bytes) appendBits(buffer, byte, 8);
  const terminator = Math.min(4, capacityBits - buffer.bits.length);
  appendBits(buffer, 0, terminator);
  while (buffer.bits.length % 8 !== 0) buffer.bits.push(0);
  const codewords: number[] = [];
  for (let i = 0; i < buffer.bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j++) value = (value << 1) | buffer.bits[i + j];
    codewords.push(value);
  }
  const padBytes = [0xec, 0x11];
  let padIndex = 0;
  while (codewords.length < spec.data) {
    codewords.push(padBytes[padIndex % 2]);
    padIndex += 1;
  }
  return codewords;
}

function interleaveCodewords(dataCodewords: number[], version: number): number[] {
  const spec = ECC_M[version];
  const blockCount = spec.blocks;
  const base = Math.floor(spec.data / blockCount);
  const longer = spec.data % blockCount;
  const blocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < blockCount; b++) {
    const length = base + (b >= blockCount - longer ? 1 : 0);
    blocks.push(dataCodewords.slice(offset, offset + length));
    offset += length;
  }
  const generator = rsGenerator(spec.eccPerBlock);
  const eccBlocks = blocks.map(block => rsRemainder(block, generator, spec.eccPerBlock));
  const result: number[] = [];
  const maxData = Math.max(...blocks.map(block => block.length));
  for (let i = 0; i < maxData; i++) {
    for (const block of blocks) {
      if (i < block.length) result.push(block[i]);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const ecc of eccBlocks) result.push(ecc[i]);
  }
  return result;
}

function chooseVersion(byteLength: number): number {
  for (let version = 1; version <= MAX_VERSION; version++) {
    const spec = ECC_M[version];
    const countBits = version <= 9 ? 8 : 16;
    const requiredBits = 4 + countBits + byteLength * 8;
    if (requiredBits <= spec.data * 8) return version;
  }
  throw new QrEncodeError(
    'PAYLOAD_TOO_LONG',
    `Dữ liệu ${byteLength} byte vượt dung lượng QR mức M phiên bản ${MAX_VERSION}.`,
  );
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: throw new QrEncodeError('INVALID_MASK', `Mask ${mask} không hợp lệ.`);
  }
}

function penaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let score = 0;

  // Quy tắc 1: chuỗi 5 ô cùng màu trở lên.
  for (let row = 0; row < size; row++) {
    let runColor = modules[row][0];
    let runLength = 1;
    for (let col = 1; col < size; col++) {
      if (modules[row][col] === runColor) {
        runLength += 1;
      } else {
        if (runLength >= 5) score += 3 + (runLength - 5);
        runColor = modules[row][col];
        runLength = 1;
      }
    }
    if (runLength >= 5) score += 3 + (runLength - 5);
  }
  for (let col = 0; col < size; col++) {
    let runColor = modules[0][col];
    let runLength = 1;
    for (let row = 1; row < size; row++) {
      if (modules[row][col] === runColor) {
        runLength += 1;
      } else {
        if (runLength >= 5) score += 3 + (runLength - 5);
        runColor = modules[row][col];
        runLength = 1;
      }
    }
    if (runLength >= 5) score += 3 + (runLength - 5);
  }

  // Quy tắc 2: khối 2x2 cùng màu.
  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const color = modules[row][col];
      if (
        modules[row][col + 1] === color &&
        modules[row + 1][col] === color &&
        modules[row + 1][col + 1] === color
      ) {
        score += 3;
      }
    }
  }

  // Quy tắc 3: mẫu giống finder 1011101 kèm 4 ô trắng.
  const patternA = [true, false, true, true, true, false, true, false, false, false, false];
  const patternB = [false, false, false, false, true, false, true, true, true, false, true];
  const matches = (getter: (offset: number) => boolean, start: number, pattern: boolean[]): boolean => {
    for (let i = 0; i < pattern.length; i++) {
      if (getter(start + i) !== pattern[i]) return false;
    }
    return true;
  };
  for (let row = 0; row < size; row++) {
    for (let col = 0; col + patternA.length <= size; col++) {
      const at = (offset: number) => modules[row][col + offset];
      if (matches(at, 0, patternA) || matches(at, 0, patternB)) score += 40;
    }
  }
  for (let col = 0; col < size; col++) {
    for (let row = 0; row + patternA.length <= size; row++) {
      const at = (offset: number) => modules[row + offset][col];
      if (matches(at, 0, patternA) || matches(at, 0, patternB)) score += 40;
    }
  }

  // Quy tắc 4: tỉ lệ ô đen lệch 50%.
  let dark = 0;
  for (const row of modules) {
    for (const cell of row) if (cell) dark += 1;
  }
  const total = size * size;
  const percent = (dark * 100) / total;
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

function buildMatrix(codewords: number[], version: number): { modules: boolean[][]; mask: number } {
  const size = version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  const setFunction = (row: number, col: number, dark: boolean): void => {
    if (row < 0 || row >= size || col < 0 || col >= size) return;
    modules[row][col] = dark;
    isFunction[row][col] = true;
  };

  // Finder 7x7 và vùng phân cách 1 ô.
  const drawFinder = (top: number, left: number): void => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const row = top + dr;
        const col = left + dc;
        if (row < 0 || row >= size || col < 0 || col >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFunction(row, col, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns (chỉ điền vào ô chưa là chức năng).
  for (let i = 0; i < size; i++) {
    if (!isFunction[6][i]) setFunction(6, i, i % 2 === 0);
    if (!isFunction[i][6]) setFunction(i, 6, i % 2 === 0);
  }

  // Alignment patterns.
  const positions = ALIGN_POSITIONS[version];
  for (const rowCenter of positions) {
    for (const colCenter of positions) {
      const overlapsFinder =
        (rowCenter === 6 && colCenter === 6) ||
        (rowCenter === 6 && colCenter === size - 7) ||
        (rowCenter === size - 7 && colCenter === 6);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunction(rowCenter + dr, colCenter + dc, dark);
        }
      }
    }
  }

  // Chừa chỗ cho format bits (hai bản) và đặt ô tối cố định.
  const drawFormat = (mask: number): void => {
    const bits = formatBits(mask);
    const bit = (index: number): boolean => ((bits >>> index) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFunction(i, 8, bit(i));
    setFunction(7, 8, bit(6));
    setFunction(8, 8, bit(7));
    setFunction(8, 7, bit(8));
    for (let i = 9; i < 15; i++) setFunction(8, 14 - i, bit(i));
    for (let i = 0; i < 8; i++) setFunction(8, size - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) setFunction(size - 15 + i, 8, bit(i));
    setFunction(size - 8, 8, true);
  };
  drawFormat(0);

  // Version info (từ phiên bản 7).
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(b, a, dark);
      setFunction(a, b, dark);
    }
  }

  // Đặt codeword theo đường zic-zac từ góc dưới phải.
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vert : vert;
        if (isFunction[row][col]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          dark = ((codewords[bitIndex >> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex += 1;
        }
        modules[row][col] = dark;
      }
    }
  }

  // Thử cả 8 mask và chọn mask có điểm phạt thấp nhất.
  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestModules: boolean[][] | null = null;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map(row => row.slice());
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (!isFunction[row][col] && maskBit(mask, row, col)) {
          candidate[row][col] = !candidate[row][col];
        }
      }
    }
    const bits = formatBits(mask);
    const bit = (index: number): boolean => ((bits >>> index) & 1) !== 0;
    const set = (row: number, col: number, dark: boolean): void => {
      candidate[row][col] = dark;
    };
    for (let i = 0; i <= 5; i++) set(i, 8, bit(i));
    set(7, 8, bit(6));
    set(8, 8, bit(7));
    set(8, 7, bit(8));
    for (let i = 9; i < 15; i++) set(8, 14 - i, bit(i));
    for (let i = 0; i < 8; i++) set(8, size - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) set(size - 15 + i, 8, bit(i));
    set(size - 8, 8, true);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  if (!bestModules) throw new QrEncodeError('ENCODE_FAILED', 'Không dựng được ma trận QR.');
  return { modules: bestModules, mask: bestMask };
}

/** Mã hoá một chuỗi UTF-8 thành ma trận QR byte mode, mức sửa lỗi M. */
export function encodeQrMatrix(text: string): QrMatrix {
  if (typeof text !== 'string') {
    throw new QrEncodeError('INVALID_INPUT', 'Dữ liệu QR phải là chuỗi.');
  }
  const bytes = new TextEncoder().encode(text);
  if (bytes.length === 0) {
    throw new QrEncodeError('INVALID_INPUT', 'Dữ liệu QR rỗng.');
  }
  const version = chooseVersion(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, version);
  const codewords = interleaveCodewords(dataCodewords, version);
  const { modules, mask } = buildMatrix(codewords, version);
  return { version, size: modules.length, ecc: 'M', mask, modules };
}

/** Xuất ma trận ra văn bản hai ký tự để xem/log; kèm vùng yên `border` ô trắng. */
export function qrToText(matrix: Pick<QrMatrix, 'modules'>, border = 2): string {
  const size = matrix.modules.length;
  const lines: string[] = [];
  const blank = '  '.repeat(size + border * 2);
  for (let i = 0; i < border; i++) lines.push(blank);
  for (const row of matrix.modules) {
    let line = '  '.repeat(border);
    for (const cell of row) line += cell ? '██' : '  ';
    line += '  '.repeat(border);
    lines.push(line);
  }
  for (let i = 0; i < border; i++) lines.push(blank);
  return lines.join('\n');
}
