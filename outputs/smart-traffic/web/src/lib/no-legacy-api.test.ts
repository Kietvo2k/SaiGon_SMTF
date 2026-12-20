// M3-WIRE: web không còn gọi API FastAPI cũ (/api/v1) hay WebSocket /ws/v1 trong mã nguồn.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) out.push(full);
  }
  return out;
}

describe('không còn đường dẫn máy chủ cũ', () => {
  it('mã nguồn web không chứa /api/v1, /ws/v1 hay cổng 8900 cố định', () => {
    const root = resolve(__dirname, '..');
    const offenders: string[] = [];
    for (const file of files(root)) {
      const text = readFileSync(file, 'utf8');
      if (/\/api\/v1|\/ws\/v1|127\.0\.0\.1:8900/.test(text)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
