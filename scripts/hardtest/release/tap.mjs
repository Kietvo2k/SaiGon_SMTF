// Môi trường cho tiến trình con: bỏ NODE_TEST_CONTEXT (khi đang chạy trong node --test, biến này làm
// reporter TAP của tiến trình con không in thống kê cuối). Cùng cách checks.mjs làm.
export function childEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

// Tóm tắt TAP dùng chung cho các suite chạy tiến trình con (SYNC-01, QUOTA-01).
// Đạt khi có ít nhất một ca, không có "not ok" và `# fail 0`. Thiếu thống kê thì đỏ.
export function tapVerdict(text) {
  const total = Number(/# tests (\d+)/.exec(text)?.[1] ?? 0);
  const fail = Number(/# fail (\d+)/.exec(text)?.[1] ?? NaN);
  const notOk = /^not ok /m.test(text);
  return { ok: total > 0 && fail === 0 && !notOk, total };
}
