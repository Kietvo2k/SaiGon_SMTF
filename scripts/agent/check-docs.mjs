#!/usr/bin/env node
// Kiểm tài liệu: link Markdown tương đối phải trỏ tới tệp có thật; CLAUDE.md, GEMINI.md trỏ AGENTS.md;
// opencode.json không tham chiếu tệp không tồn tại. Không có dependency. Có lỗi thì thoát 1.
// Dùng: node scripts/agent/check-docs.mjs [thư-mục-gốc]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const skipNames = new Set(['node_modules', '.git', 'work', 'research', 'Proj_SmartTraffic', 'var']);
const skipUnderOutputs = new Set(['data', 'vendor']);
// [chữ](đích) và ![chữ](đích), có thể kèm tiêu đề "..."; đích không chứa khoảng trắng.
const linkPattern = /!?\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;

function skipDir(rel, name) {
  if (skipNames.has(name) || name.startsWith('.venv')) return true;
  return rel.split('/')[0] === 'outputs' && skipUnderOutputs.has(name);
}

function* markdownFiles(root, dir = root) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = relative(root, full).split(sep).join('/');
    if (entry.isDirectory()) {
      if (!skipDir(rel, entry.name)) yield* markdownFiles(root, full);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      yield rel;
    }
  }
}

// Xoá khối mã và mã nội dòng khỏi văn bản, giữ nguyên xuống dòng để số dòng vẫn đúng.
function maskCode(text) {
  const keep = match => match.replace(/[^\n]/g, ' ');
  return text
    .replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1[`~]*[ \t]*$/gm, keep)
    .replace(/`[^`\n]*`/g, keep);
}

// Trả về đường dẫn tệp cục bộ, hoặc null nếu là URL, mailto, hoặc chỉ là neo "#".
function localPart(raw) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) return null;
  const path = raw.split('#')[0].split('?')[0];
  if (!path) return null;
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

function checkMarkdownLinks(root, file, errors) {
  const text = readFileSync(join(root, file), 'utf8');
  const masked = maskCode(text);
  let count = 0;
  for (const match of masked.matchAll(linkPattern)) {
    const target = localPart(match[1]);
    if (target === null) continue;
    count += 1;
    const line = masked.slice(0, match.index).split('\n').length;
    const abs = target.startsWith('/') ? join(root, target) : resolve(dirname(join(root, file)), target);
    if (relative(root, abs).split(sep)[0] === '..') {
      errors.push(`${file}:${line}: link trỏ ra ngoài repo «${match[1]}»`);
    } else if (!existsSync(abs)) {
      errors.push(`${file}:${line}: link gãy «${match[1]}»`);
    }
  }
  return count;
}

function checkAgentPointers(root, errors) {
  const pointers = [
    ['CLAUDE.md', '@AGENTS.md', 'phải có dòng @AGENTS.md'],
    ['GEMINI.md', 'AGENTS.md', 'phải trỏ tới AGENTS.md'],
  ];
  for (const [file, needle, message] of pointers) {
    const path = join(root, file);
    if (!existsSync(path)) errors.push(`${file}: thiếu tệp; ${message}`);
    else if (!readFileSync(path, 'utf8').includes(needle)) errors.push(`${file}: ${message}`);
  }
}

function checkOpencode(root, errors) {
  const file = 'opencode.json';
  const path = join(root, file);
  if (!existsSync(path)) return;
  let config;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    errors.push(`${file}: JSON lỗi (${error.message})`);
    return;
  }
  const refs = [...[config.instructions ?? []].flat().filter(item => typeof item === 'string')];
  for (const match of JSON.stringify(config).matchAll(/\{file:([^}]+)\}/g)) refs.push(match[1]);
  for (const ref of refs) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.includes('*')) continue;
    if (!existsSync(resolve(root, ref))) errors.push(`${file}: tham chiếu tệp không tồn tại «${ref}»`);
  }
}

export function checkDocs(root = defaultRoot) {
  const errors = [];
  let files = 0;
  let links = 0;
  for (const file of markdownFiles(root)) {
    files += 1;
    links += checkMarkdownLinks(root, file, errors);
  }
  checkAgentPointers(root, errors);
  checkOpencode(root, errors);
  return { errors, files, links };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? defaultRoot);
  const { errors, files, links } = checkDocs(root);
  if (errors.length) {
    for (const error of errors) console.error(error);
    console.error(`check-docs: ${errors.length} lỗi trong ${files} tệp .md, ${links} link tương đối.`);
    process.exitCode = 1;
  } else {
    console.log(`check-docs: ${files} tệp .md, ${links} link tương đối, 0 lỗi.`);
  }
}
