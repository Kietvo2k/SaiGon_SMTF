import { readFileSync } from 'node:fs';

const { hook_event_name: event } = JSON.parse(readFileSync(0, 'utf8'));
if (event === 'SessionStart' || event === 'SubagentStart') {
  const additionalContext = [
    'SaiGon SMTF: đọc AGENTS.md, docs/agent/PLAN-2026-12.md mục 0, docs/agent/RULES.md và docs/agent/HANDOFF.md.',
    'Task được giao: mở tasks/<ID>/BRIEF.md, đối chiếu brief, worktree, SHA nền và vòng sửa còn lại.',
    'Trước khi sửa hoặc tiếp tục, chạy npm run agent:start <ID> (bọc node scripts/agent/preflight.mjs --task <ID> --role <vai-trò>) tại gốc worktree.',
    'Trả READY với mã yêu cầu, một ca biên và lệnh kiểm đầu tiên.',
  ].join('\n');
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext } }));
}
