import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const task = process.argv[2];
const validId = typeof task === 'string' && /^[A-Z\d][A-Z\d-]{0,63}$/.test(task);
if (!validId) {
  console.error('Cách dùng: npm run agent:start <ID>');
  process.exit(1);
}

const candidates = [
  join(root, 'tasks', task, 'brief.json'),
  join(root, 'work', 'smtf-agent', 'briefs', `${task}.json`),
];
const briefPath = candidates.find(path => existsSync(path));
if (!briefPath) {
  console.error(`Không thấy brief cho ${task}: tasks/${task}/brief.json hoặc work/smtf-agent/briefs/${task}.json.`);
  process.exit(1);
}

let brief;
try {
  brief = JSON.parse(readFileSync(briefPath, 'utf8'));
} catch (error) {
  console.error(`Brief ${task} không đọc được: ${error.message}`);
  process.exit(1);
}
if (typeof brief?.role !== 'string' || !brief.role) {
  console.error(`Brief ${task} thiếu role.`);
  process.exit(1);
}

const preflight = join(root, 'scripts', 'agent', 'preflight.mjs');
const run = spawnSync(process.execPath, [preflight, '--task', task, '--role', brief.role], { cwd: root, stdio: 'inherit' });
if (run.error) {
  console.error(`Không chạy được preflight: ${run.error.message}`);
  process.exit(1);
}
if (run.status !== 0) process.exit(run.status ?? 1);

const requirements = Array.isArray(brief.requirements) ? brief.requirements.join(', ') : '';
const edgeCase = typeof brief.edgeCase === 'string' && brief.edgeCase.trim() ? brief.edgeCase.trim() : 'chưa ghi trong brief';
const firstCheck = typeof brief.firstCheck === 'string' && brief.firstCheck.trim() ? brief.firstCheck.trim() : 'npm run check';
console.log(`\nREADY ${task} · mã yêu cầu: ${requirements} · ca biên: ${edgeCase} · lệnh kiểm đầu tiên: ${firstCheck}`);
