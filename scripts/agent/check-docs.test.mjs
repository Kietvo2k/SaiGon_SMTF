import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const checker = fileURLToPath(new URL('./check-docs.mjs', import.meta.url));

// Tạo một repo giả tối thiểu, đạt mọi kiểm tra.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'smtf-docs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, contents) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents, 'utf8');
  };
  put('AGENTS.md', '# Quy tắc\n\nĐọc [kế hoạch](docs/plan.md).\n');
  put('CLAUDE.md', '@AGENTS.md\n');
  put('GEMINI.md', 'Đọc [AGENTS.md](AGENTS.md).\n');
  put('docs/plan.md', '# Kế hoạch\n\n[Mục](plan.md#muc) · [web](https://example.com/a) · [thư](mailto:x@example.com) · [neo](#dau-trang)\n');
  put('docs/rules.md', '# Luật\n\n![ảnh](../outputs/anh.png "tiêu đề") và `[mã nội dòng](khong-co.md)`\n\n```md\n[trong khối mã](khong-co.md)\n```\n');
  put('outputs/anh.png', 'png');
  put('outputs/demo/data/bo.md', '[gãy nhưng bị bỏ qua](khong-co.md)\n');
  put('outputs/demo/vendor/ghi-chu.md', '[gãy nhưng bị bỏ qua](khong-co.md)\n');
  put('research/ghi-chu.md', '[gãy nhưng bị bỏ qua](khong-co.md)\n');
  put('node_modules/pkg/README.md', '[gãy nhưng bị bỏ qua](khong-co.md)\n');
  put('opencode.json', JSON.stringify({ $schema: 'https://opencode.ai/config.json', instructions: ['AGENTS.md'] }));
  const run = () => spawnSync(process.execPath, [checker, root], { encoding: 'utf8' });
  return { root, put, run };
}

test('repo đạt: mọi link tương đối trỏ tới tệp có thật, bỏ qua URL, neo, khối mã và thư mục loại trừ', t => {
  const { run } = fixture(t);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /0 lỗi/);
});

test('bắt link gãy và in đúng tệp, dòng, đích', t => {
  const { put, run } = fixture(t);
  put('docs/gay.md', '# Gãy\n\nDòng ba: [hỏng](khong-co.md) và [đúng](plan.md).\n');
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /docs\/gay\.md:3: link gãy «khong-co\.md»/);
  assert.doesNotMatch(result.stderr, /docs\/plan\.md/);
});

test('bắt link trỏ ra ngoài repo', t => {
  const { put, run } = fixture(t);
  put('docs/ra.md', '[ra](../../ngoai.md)\n');
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /docs\/ra\.md:1: link trỏ ra ngoài repo/);
});

test('CLAUDE.md phải có @AGENTS.md; GEMINI.md phải trỏ AGENTS.md', t => {
  const { root, put, run } = fixture(t);
  put('CLAUDE.md', 'Không có chỉ dẫn.\n');
  let result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CLAUDE\.md: phải có dòng @AGENTS\.md/);
  put('CLAUDE.md', '@AGENTS.md\n');
  rmSync(join(root, 'GEMINI.md'));
  result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /GEMINI\.md: thiếu tệp/);
});

test('opencode.json không được tham chiếu tệp không tồn tại; JSON hỏng cũng bị báo', t => {
  const { put, run } = fixture(t);
  put('opencode.json', JSON.stringify({ instructions: ['AGENTS.md', 'docs/prompts/worker.md'] }));
  let result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /opencode\.json: tham chiếu tệp không tồn tại «docs\/prompts\/worker\.md»/);
  put('opencode.json', '{ hỏng');
  result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /opencode\.json: JSON lỗi/);
});
