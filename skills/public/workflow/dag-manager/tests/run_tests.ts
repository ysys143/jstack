import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check_contract_coverage, exit_if_timed_out } from '../../../../_suite_lib.js';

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

// Wave plan: documentation, the committed sample, and its reproducibility from the CLI.
const skillBody = read('SKILL.md');
check('The workflow documents plan, advance, the invariants check and the ask-back rule',
  skillBody.includes('`plan <wbs.json>') && skillBody.includes('`advance`') && skillBody.includes('exit 5') &&
  skillBody.includes('Coffman–Graham') && skillBody.includes('사용자에게 되묻는다'));
check('The CLI reference defines plan_wave, current_wave, the invariants and the refusal exit code',
  schema.includes('`plan_wave`') && schema.includes('`meta.current_wave`') && schema.includes('| I1 |') &&
  schema.includes('| I2 |') && schema.includes('| I3 |') && schema.includes('**exit 5**'));

const viewDesign = read('references/view-design.md');
check('The view design spec lists its tables and rule numbers, and the workflow and CLI reference link it',
  ['table:sections', 'table:ui-text', 'table:status-style', 'table:accent', 'table:gantt-columns', 'table:cards-rank', 'table:limits',
    '**D4.**', '**G6.**', '**C2.**', '**U1.**'].every(marker => viewDesign.includes(marker)) &&
  viewDesign.includes('사용자 승인') && viewDesign.includes('screenshots/after-dag.png') &&
  skillBody.includes('(references/view-design.md)') && skillBody.includes('사용자 승인 없이 바꾸지 않는다') &&
  schema.includes('(view-design.md)'));

const SAMPLE_NOW = '2026-12-08 21:00';
const cli = join(root, 'scripts/wbs.py');
const wbsCli = (...args: string[]) => spawnSync('python3', ['-I', '-B', cli, ...args], { encoding: 'utf8', timeout: 30_000 });
const sample = (name: string): string => join(root, 'guide/wave-plan', name);
const tmp = mkdtempSync(join(tmpdir(), 'dag-wave-plan-'));
try {
  // before/WBS.* come from the 0.0.10 renderer (see the sample README) and are checked below, not regenerated.
  for (const [state, source] of [['computed', 'before'], ['after', 'after']]) {
    const md = join(tmp, `${state}.md`);
    const html = join(tmp, `${state}.html`);
    const run = wbsCli('render', sample(`${source}/wbs.json`), '--md', md, '--html', html, '--now', SAMPLE_NOW);
    const same = (committed: string, fresh: string): boolean =>
      existsSync(fresh) && existsSync(committed) && statSync(committed).size > 0 &&
      readFileSync(committed, 'utf8') === readFileSync(fresh, 'utf8');
    check(`The ${state} sample views are what the CLI renders from ${source}/wbs.json`,
      run.status === 0 && same(sample(`${state}/WBS.md`), md) && same(sample(`${state}/WBS.html`), html), run.stderr);
  }
  for (const state of ['before', 'after']) {
    const valid = wbsCli('validate', sample(`${state}/wbs.json`));
    check(`The ${state} sample validates`, valid.status === 0, valid.stderr);
  }
  const beforeHtml = read('guide/wave-plan/before/WBS.html');
  const payload = beforeHtml.match(/const DATA = (\{[\s\S]*?\});\n/);
  const oldNodes: { id: string; isGroup: boolean; wave: number }[] = payload ? JSON.parse(payload[1]).nodes : [];
  const structural = JSON.parse(wbsCli('status', sample('before/wbs.json'), '--json').stdout || '{}').wave_of ?? {};
  check('The before sample is the 0.0.10 view: none of the new panels, and its waves are the structural depth',
    beforeHtml.length > 0 && !beforeHtml.includes('id="dagPanel"') && !beforeHtml.includes('wave-box') &&
    read('guide/wave-plan/before/WBS.md').includes('## 3. WBS 계층 트리') && !read('guide/wave-plan/before/WBS.md').includes('Wave 계획') &&
    oldNodes.filter(n => !n.isGroup).length === 59 && oldNodes.filter(n => !n.isGroup).every(n => structural[n.id] === n.wave));
  const replanned = join(tmp, 'replanned.json');
  copyFileSync(sample('before/wbs.json'), replanned);
  const planRun = wbsCli('plan', replanned);
  const stripStamp = (text: string): string => text.replace(/"updated_at": "[^"]*"/, '"updated_at": "-"');
  check('The after sample is what plan produces from the before sample',
    planRun.status === 0 && existsSync(sample('after/wbs.json')) &&
    stripStamp(readFileSync(replanned, 'utf8')) === stripStamp(readFileSync(sample('after/wbs.json'), 'utf8')), planRun.stderr);
  const advancing = join(tmp, 'advancing.json');
  copyFileSync(sample('after/wbs.json'), advancing);
  const advanceRun = wbsCli('advance', advancing);
  check('The after sample refuses to advance while a white card sits in the current wave',
    advanceRun.status === 5 && (advanceRun.stderr ?? '').includes('2.7'), advanceRun.stderr);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
check('The computed sample says its plan is unsaved and the after sample passes its invariants',
  read('guide/wave-plan/computed/WBS.md').includes('- Wave 계획: 계획 미저장 · 화면용 배치(폭 5)') &&
  read('guide/wave-plan/computed/WBS.html').includes('wave-box wb-none') &&
  read('guide/wave-plan/after/WBS.md').includes('- Wave 계획: 현재 Wave 0 · 불변식 통과') &&
  read('guide/wave-plan/after/WBS.html').includes('wave-box wb-ok'));
check('The after sample marks the idle lanes and holds the blocked cards',
  read('guide/wave-plan/after/WBS.md').includes('`2.6`(정체 59.5h)') &&
  read('guide/wave-plan/after/WBS.md').includes('Wave 미배정 (5장)') &&
  read('guide/wave-plan/after/WBS.md').includes('| 결정 대기 (`blocked`) | `5.8`, `3.2.5` |') &&
  read('guide/wave-plan/after/WBS.html').includes('정체 59.5h'));
check('The sample README names the 0.0.10 renderer, links all three views and the advance demonstration',
  read('guide/wave-plan/README.md').includes('jstack 0.0.10 렌더러') && read('guide/wave-plan/README.md').includes('git show 64bed93') &&
  read('guide/wave-plan/README.md').includes('(before/WBS.html)') && read('guide/wave-plan/README.md').includes('(computed/WBS.html)') &&
  read('guide/wave-plan/README.md').includes('(after/WBS.html)') &&
  read('guide/wave-plan/README.md').includes('exit=5') && read('guide/README.md').includes('(wave-plan/README.md)'));
const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
for (const shot of ['before-dag', 'computed-dag', 'after-dag', 'after-wbs', 'after-top']) {
  const path = sample(`screenshots/${shot}.png`);
  const bytes = existsSync(path) ? readFileSync(path) : Buffer.alloc(0);
  check(`Screenshot ${shot}.png is a non-trivial PNG`, bytes.length > 20_000 && bytes.subarray(0, 8).equals(pngMagic), `${bytes.length} bytes`);
}

const result = spawnSync('python3', ['-I', '-B', join(root, 'scripts/test_wbs.py')], {
  encoding: 'utf8',
  env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  timeout: 300_000,
});
process.stdout.write(result.stdout ?? '');
// unittest prints progress dots without a newline; a check line glued to them is not counted.
process.stdout.write(`${result.stderr ?? ''}\n`);
exit_if_timed_out(result, 'test_wbs.py');
if (result.error) console.error(result.error.message);
check('Packaged WBS regressions',
  result.status === 0 && !result.error && /Ran [1-9][0-9]* tests? in /.test(result.stderr ?? ''));

check_contract_coverage(check, suite, root, {
  per_file: {
    'NOTICE': 1,
    'guide/README.md': 2,
    'guide/WBS.md': 1,
    'guide/wave-plan/README.md': 1,
    'guide/wave-plan/before/WBS.md': 1,
    'guide/wave-plan/before/WBS.html': 1,
    'guide/wave-plan/computed/WBS.md': 2,
    'guide/wave-plan/computed/WBS.html': 2,
    'guide/wave-plan/after/WBS.md': 3,
    'guide/wave-plan/after/WBS.html': 3,
    'guide/wave-plan/screenshots/before-dag.png': 1,
    'guide/wave-plan/screenshots/computed-dag.png': 1,
    'guide/wave-plan/screenshots/after-dag.png': 1,
    'guide/wave-plan/screenshots/after-wbs.png': 1,
    'guide/wave-plan/screenshots/after-top.png': 1,
    'SKILL.md': 4,
    'references/cases-and-limits.md': 1,
    'references/schema-and-cli.md': 3,
    'references/view-design.md': 2,
  },
  live_ran: total,
});
console.log(`${passed}/${total} passed`);
process.exitCode = passed === total ? 0 : 1;
