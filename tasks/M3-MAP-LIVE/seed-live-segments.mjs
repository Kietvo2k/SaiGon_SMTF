// Ghi số liệu mẫu đúng hình dạng trạm 3D vào RTDB Emulator (M3-MAP-LIVE). Chỉ để dùng thử, không phải mã sản phẩm.
// Cách chạy (cần FIREBASE_DATABASE_EMULATOR_HOST, project demo-*):
//   $env:FIREBASE_DATABASE_EMULATOR_HOST='127.0.0.1:9700'; node tasks/M3-MAP-LIVE/seed-live-segments.mjs <lệnh>
// Lệnh:
//   fresh [mẫu]   ghi một lần với updated_at = bây giờ (mẫu: jam | calm | mix, mặc định mix)
//   loop [giây]   ghi lại mỗi N giây (mặc định 5), luân phiên jam/calm để thấy bản đồ đổi
//   stale [giây]  ghi với updated_at cách đây N giây (mặc định 120)
//   clear         xoá live/segments
//   bad           ghi heat sai hình dạng
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { initializeApp } = require(join(ROOT, 'node_modules', 'firebase-admin', 'lib', 'app', 'index.js'));
const { getDatabase } = require(join(ROOT, 'node_modules', 'firebase-admin', 'lib', 'database', 'index.js'));

const host = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
const project = process.env.GCLOUD_PROJECT || 'demo-smtf';
if (!host || !project.startsWith('demo-')) {
  console.error('Cần FIREBASE_DATABASE_EMULATOR_HOST và project demo-*.');
  process.exit(1);
}
const app = initializeApp({ projectId: project, databaseURL: `http://${host}?ns=${project}-default-rtdb` });
const db = getDatabase(app);
const heatDoc = JSON.parse(readFileSync(join(ROOT, 'outputs/smart-traffic/web/public/map/heat.json'), 'utf8'));
const EDGES = heatDoc.edges;

function levelsFor(pattern, phase = 0) {
  const out = [];
  EDGES.forEach((edge, i) => {
    let level;
    if (pattern === 'jam') level = i % 3 === 0 ? 0.9 : i % 3 === 1 ? 0.65 : 0.45;
    else if (pattern === 'calm') level = i % 5 === 0 ? 0.12 : 0;
    else level = ((i * 7 + phase * 13) % 10) / 10;
    if (level >= 0.05) out.push([edge, Math.round(level * 1000) / 1000]);
  });
  return out;
}

function heatPayload(pattern, ageS = 0, phase = 0) {
  return {
    t_sim: 1234.5,
    levels: levelsFor(pattern, phase),
    alerts: [{ edge: EDGES[0], prob: 0.82, reliability: 0.7, horizon_min: 20, level: 0.9 }],
    updated_at: new Date(Date.now() - ageS * 1000).toISOString(),
    station_id: 'STATION-3D-01'
  };
}

async function write(payload) {
  await db.ref('live/segments').update({ heat: payload });
}

const [cmd = 'fresh', arg] = process.argv.slice(2);
if (cmd === 'fresh') {
  await write(heatPayload(arg || 'mix'));
  console.log('ghi heat', arg || 'mix');
} else if (cmd === 'stale') {
  await write(heatPayload('mix', Number(arg) || 120));
  console.log('ghi heat cũ', Number(arg) || 120, 's');
} else if (cmd === 'clear') {
  await db.ref('live/segments').remove();
  console.log('đã xoá live/segments');
} else if (cmd === 'bad') {
  await db.ref('live/segments').update({ heat: { levels: 'không phải mảng', updated_at: 'hôm qua' } });
  console.log('ghi heat sai hình dạng');
} else if (cmd === 'loop') {
  const every = (Number(arg) || 5) * 1000;
  let n = 0;
  const tick = async () => {
    const pattern = n % 2 === 0 ? 'jam' : 'calm';
    await write(heatPayload(pattern, 0, n));
    console.log(new Date().toISOString(), 'ghi', pattern);
    n += 1;
  };
  await tick();
  setInterval(() => void tick().catch(e => console.error(e)), every);
  await new Promise(() => undefined);
} else {
  console.error('Lệnh không hợp lệ:', cmd);
  process.exit(1);
}
process.exit(0);
