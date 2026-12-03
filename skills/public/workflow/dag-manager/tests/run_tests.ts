import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check_contract_coverage } from '../../../../_suite_lib.js';

const suite = fileURLToPath(import.meta.url);
const root = dirname(dirname(suite));
let total = 0;
let passed = 0;
function check(name: string, ok: unknown, detail: unknown = ''): void {
  total++;
  if (ok) passed++;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + String(detail) : ''}`);
}

const read = (relative: string): string => {
  const path = join(root, relative);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
};
const body = read('SKILL.md');
const probeExample = body.match(/python3 "\$CLI" stale [^\n]+/);
check('The standard monitoring command leaves repository-defined probes off',
  probeExample !== null && !probeExample[0].includes('--run-probes') &&
  body.includes('실제 실행이 승인된 경우에만'));
check('The workflow links to the packaged guide and its sample files',
  body.includes('(guide/README.md)') &&
  read('guide/README.md').includes('(WBS.md)') &&
  read('guide/README.md').includes('(wbs.json)'));
check('The packaged sample view includes both WBS and DAG',
  read('guide/WBS.md').includes('WBS 계층 트리') &&
  read('guide/WBS.md').includes('flowchart TD'));
const ready = spawnSync('python3', ['-B', join(root, 'scripts/wbs.py'), 'ready', join(root, 'guide/wbs.json'), '--json'], { encoding: 'utf8', timeout: 30_000 });
check('The packaged sample starts with the API and UI ready',
  ready.status === 0 && /"ready_tasks":\s*\[\s*"2\.1",\s*"2\.2"\s*\]/.test(ready.stdout ?? ''), ready.stderr);
const schema = read('references/schema-and-cli.md');
check('The CLI reference explains when configured commands run and with whose permissions',
  schema.includes('실행이 승인된 경우에만 `--run-probes`') &&
  schema.includes('등록된 명령은 현재 권한으로 실행된다'));
check('Case notes require independent observations to confirm live progress',
  read('references/cases-and-limits.md').includes('실제 작업 상태를 대조한 시각과 출처를 남긴다'));
check('The source record pins all six files, including the regression test',
  (read('NOTICE').match(/\| `[^\n]+` \| `[0-9a-f]{64}` \|/g) ?? []).length === 6);

const result = spawnSync('python3', ['-I', '-B', join(root, 'scripts/test_wbs.py')], {
  encoding: 'utf8',
  env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  timeout: 30_000,
});
process.stdout.write(result.stdout ?? '');
process.stdout.write(result.stderr ?? '');
if (result.error) console.error(result.error.message);
check('Packaged WBS regressions',
  result.status === 0 && !result.error && /Ran [1-9][0-9]* tests? in /.test(result.stderr ?? ''));

check_contract_coverage(check, suite, root, {
  per_file: {
    'NOTICE': 1,
    'guide/README.md': 1,
    'guide/WBS.md': 1,
    'SKILL.md': 2,
    'references/cases-and-limits.md': 1,
    'references/schema-and-cli.md': 1,
  },
  live_ran: total,
});
console.log(`${passed}/${total} passed`);
process.exitCode = passed === total ? 0 : 1;
