import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check_contract_coverage, exit_if_timed_out } from '../../../../_suite_lib.js';

const suite = fileURLToPath(import.meta.url);
const root = dirname(dirname(suite));
let passed = 0, total = 0;
function check(name: string, ok: unknown, detail: unknown = ''): void {
  total++;
  if (ok) passed++;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name} ${String(detail)}`);
}
const body = readFileSync(join(root, 'SKILL.md'), 'utf8');
for (const rule of ['name: appropriation', 'explicit consent', 'before evidence appears',
  'Do not supply', 'retry', 'private terminal', 'disable WBS.json']) {
  check('Review contract ' + rule, body.includes(rule));
}
const result = spawnSync('python3', ['-B', join(root, 'scripts/test_study.py')],
  { encoding: 'utf8', timeout: 30000 });
exit_if_timed_out(result, 'test_study.py');
check('Local queue and delayed transfer', result.status === 0 && /Ran [1-9]/.test(result.stderr ?? ''),
  result.status === 0 ? '' : result.stderr);
check_contract_coverage(check, suite, root, { per_file: { 'SKILL.md': 7 }, live_ran: total });
console.log(`${passed}/${total} passed`);
process.exitCode = passed === total ? 0 : 1;
