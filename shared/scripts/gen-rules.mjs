#!/usr/bin/env node
// Sinh bản JS cho 3D (ESM thuần, không bundler) từ shared/rules/*.ts.
// Dùng stripTypeScriptTypes có sẵn của Node 24, không thêm dependency.
// Cách dùng: node --disable-warning=ExperimentalWarning shared/scripts/gen-rules.mjs [--check]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = [
  { src: 'shared/rules/plates.ts', out: 'outputs/hcmc-poc/plate-gen.js' },
  { src: 'shared/rules/penalty.ts', out: 'outputs/hcmc-poc/penalty-gen.js' },
];
const HEADER = '// TỆP SINH TỰ ĐỘNG — sửa tệp trong shared/rules rồi chạy npm run gen:rules';

function generate(rel) {
  const source = readFileSync(join(ROOT, rel), 'utf8');
  const rewired = source.replace(/from '\.\.\/gen\/catalog\.ts'/g, "from './catalog-gen.js?v=1'");
  const stripped = stripTypeScriptTypes(rewired, { mode: 'strip' });
  const body = stripped.split(/\r?\n/).map(line => line.replace(/[ \t]+$/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  return `${HEADER}\n${body}\n`;
}

const sameText = (a, b) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

function main() {
  const check = process.argv.includes('--check');
  for (const file of FILES) {
    const content = generate(file.src);
    const target = join(ROOT, file.out);
    if (check) {
      if (!existsSync(target) || !sameText(readFileSync(target, 'utf8'), content)) {
        throw new Error(`Tệp sinh lệch: ${file.out}`);
      }
      console.log(`khớp: ${file.out}`);
    } else {
      writeFileSync(target, content, 'utf8');
      console.log(`đã ghi: ${file.out}`);
    }
  }
}

try {
  main();
} catch (error) {
  console.error(`gen-rules: ${error.message}`);
  process.exit(1);
}
