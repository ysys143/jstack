/** Owning contracts for type-adoption: strict types are reached by a measured ratchet and then handed to hooks and CI. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check_body_deletion, check_contract_coverage, check_no_constant_assertions, check_skill_body, check_total, split_frontmatter, type Result } from '../../../../_suite_lib.js';
import { countDiagnostics, main, newDiagnostics, parseDiagnostics, parseExceptions, pythonSuppressions, scanSuppressions, scriptSuppressions } from '../scripts/type_ratchet.js';

const SUITE_FILE = fileURLToPath(import.meta.url), ROOT = dirname(dirname(SUITE_FILE));
const results: Result[] = [];
function check(name: string, ok: unknown, detail: unknown = ''): void { results.push([name, Boolean(ok), detail]); console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + String(detail) : ''}`); }
const read = (path: string) => existsSync(path) ? readFileSync(path, 'utf8') : '';
const flat = (text: string) => text.replace(/\s+/g, ' ');
const width = (text: string) => [...text].reduce((sum, char) => sum + (/[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60\uffe0-\uffe6]/.test(char) ? 2 : 1), 0);

const [fm, rawBody] = split_frontmatter(read(join(ROOT, 'SKILL.md')));
const skill = flat(rawBody);
const RULES: [string, string][] = [
  ['Scope: drive errors to zero, then hand the rules to hooks and CI', 'First drive the existing errors to zero without changing behavior. Then hand the rules to the project hooks and CI'],
  ['Diagnose: a rule enabled by a CI flag is not configuration', 'A rule switched on by `--select` in one script is not part of the project\'s configuration.'],
  ['Diagnose: measure the baseline with the intended settings in a read-only run', 'Measure the baseline with the strict settings you intend to adopt, in a run that writes no file.'],
  ['Diagnose: record command, revision and counts', 'Record the command, the revision and the count per tool and per file.'],
  ['Diagnose: an empty measurement is never a zero', 'an empty measurement is never a zero'],
  ['Diagnose: count existing suppressions', 'They are debt the baseline does not show.'],
  ['Target: settings come from the lint guide', '"Type checkers and suppressions"'],
  ['Target: decide the suppression policy before work starts', 'Decide the suppression policy before work starts'],
  ['Target: every exception names path, text, reason and revisit condition', 'Every exception names its path, the text it covers, the reason and the condition to revisit it.'],
  ['Target: a stale exception fails', 'An exception that covers nothing is stale and fails the check'],
  ['Ratchet: stop the growth first', '**Stop the growth.**'],
  ['Ratchet: a moved error is not new', 'an error that only moved is not new'],
  ['Ratchet: a slice is evidence for that slice only', 'A slice\'s own numbers are evidence for that slice only; the final claim needs one run over the whole project.'],
  ['Ratchet: forbid suppressions once the count is zero', '**Forbid suppressions outright** once the count is zero'],
  ['Ratchet: file completion is the leading indicator', 'file completion is the leading indicator, not the total'],
  ['Boundaries: a cast is a claim, not a check', 'A cast that only tells the checker what the data is believed to be is a claim, not a check.'],
  ['Boundaries: keep unvalidated values unknown', 'keep the unvalidated value typed as unknown until it passes'],
  ['Boundaries: one origin and a drift check', 'give the shape one origin and generate the other side from it, with a check that fails when the generated file drifts'],
  ['Behavior: review the eight mutation classes', 'Review every slice against the eight mutation classes'],
  ['Behavior: run real paths, not only mocks', 'not only unit tests that mock them'],
  ['Behavior: compare with the baseline revision', 'compare with the baseline revision before deciding which change caused it'],
  ['Handoff: finished only when something blocks a breaking change', 'The contract is finished only when something blocks a change that breaks it.'],
  ['Handoff: a CI-only rule is invisible to hooks', 'A rule kept only in a CI command is invisible to the hooks.'],
  ['Handoff: declare what configuration cannot express', 'Declare what no checker configuration expresses in `.jstack/project.json`'],
  ['Handoff: unavailable deny', 'Set `unavailable: deny` so a missing tool cannot pass silently.'],
  ['Handoff: copy the ratchet into the repository', 'Copy `scripts/type_ratchet.js` into the repository'],
  ['Handoff: repository scope for parallel worktrees', 'with the repository scope when worktrees are used for parallel work'],
  ['Handoff: show declared commands before approval', 'Approving `configured` also approves the declared commands; show them first.'],
  ['Handoff: check what is enforced with status --checks', 'Check what is enforced with `status --checks`'],
  ['Handoff: plant a violation per rule', 'Plant one violation per rule, run the hook path and the CI command, see each fail'],
  ['Handoff: CI runs the same commands and versions', 'make CI use the same tool versions as the lock files'],
  ['Report: baseline, final count and command per tool', 'State, per tool, the baseline count, the final count and the command that measured both'],
  ['Report: which rules hooks, CI or nothing enforce', 'Say which rules the hooks enforce, which only CI enforces, and which nothing enforces yet.'],
  ['Report: a slice at zero is not done until merged code is', 'is not done until the merged code does'],
  ['Boundary: lint rule choice belongs to setup', '| Choosing lint rules for a project, or a lint setup pass | `setup` skill |'],
  ['Boundary: completeness belongs to verify', '| Deciding whether finished work is complete | `verify` skill |'],
];
for (const [name, needle] of RULES) check(`SKILL.md ${name}`, skill.includes(needle), skill.includes(needle) ? '' : `missing: ${needle.slice(0, 60)}`);

const description = /^description:\s*"([^"]*)"/m.exec(fm)?.[1] ?? '';
check('Language: description follows "<sentence>. Triggers: <Korean triggers>."', /^[A-Z][^\n]*\. Triggers: [^\n]*[가-힣][^\n]*\.$/.test(description), description);
check('Language: description fits 100 display columns (a Korean character counts as two)', description.length > 0 && width(description) <= 100, `${width(description)} columns`);
check('Language: description names its Korean triggers', ['타입 도입', '타입 강화'].every(term => description.includes(term)));

const REFS: [string, string, string[]][] = [
  ['references/mutation-catalog.md', 'mutation catalog', ['`vars(obj)["name"]`', 'calling an instance invokes `__call__`', 'becomes a `KeyError`', '`f(**row)`', 'drop them or change defaults', 'no longer captures the variable', '`MagicMock(spec=` becomes `MagicMock()`', 'Setup lands on one object while the code under test receives the other', 'compare against the baseline revision rather than the previous slice']],
  ['references/measurement-pitfalls.md', 'measurement pitfalls', ['**An empty measurement looks like zero.**', '**A stale per-slice cache looks like unfinished work.**', '**A path-limited run misses callers.**', '**A rule enabled only by a flag is invisible.**', '`parserOptions.disallowAutomaticSingleRunInference: true`', 'Read the context from an environment variable', 'set `unavailable: deny` in `.jstack/project.json`', 'A count is a claim about one command on one revision.']],
  ['references/boundary-contracts.md', 'boundary contracts', ['validate it with a schema, and only then give it the domain type', 'A failed validation is a reported result, not a silent default.', 'Never assert a type on a value that has not been validated', 'fails when the committed output differs from a fresh generation', 'so a generator bug cannot pass silently', 'get the decision approved before merging']],
];
for (const [file, label, needles] of REFS) {
  const text = flat(read(join(ROOT, file)));
  for (const needle of needles) check(`${label}: ${needle.slice(0, 50)}`, text.includes(needle), text.includes(needle) ? '' : `missing in ${file}`);
}

const assets = ['assets/pyproject-strict.toml', 'assets/eslint.types.mjs', 'assets/project.json'];
check('Assets: every asset the body names exists', assets.every(a => existsSync(join(ROOT, a))));
check('Assets: the strict preset enables the four Ruff rules', ['"ANN401"', '"TID251"', '"PGH003"', '"PGH004"'].every(r => read(join(ROOT, assets[0]!)).includes(r)));
check('Assets: the typed ESLint template forbids inline disables', read(join(ROOT, assets[1]!)).includes('noInlineConfig: true'));
const example = JSON.parse(read(join(ROOT, assets[2]!)) || '{}') as { schemaVersion?: number; unavailable?: string; checks?: { run: string[] }[] };
check('Assets: the project.json example is schema 1 with unavailable deny', example.schemaVersion === 1 && example.unavailable === 'deny');
check('Assets: the project.json example runs the copied ratchet', (example.checks ?? []).some(c => c.run.includes('tools/type_ratchet.js')));

// Ratchet behavior on fixtures; no checker is installed or run.
const py = pythonSuppressions('a = "# type: ignore"  # noqa: E501\nb = 1  # type: ignore[assignment]\nc: Any = 1  # noqa: ANN401\nd = 1  # noqa\ns = """\n# type: ignore inside a string\n"""\n# mypy: ignore-errors\n');
check('Ratchet: a type: ignore with a code is a suppression', py.some(s => s.line === 2 && s.kind === 'python-type-ignore'));
check('Ratchet: a noqa naming a type rule is a suppression', py.some(s => s.line === 3 && s.kind === 'python-noqa-type-rule'));
check('Ratchet: a blanket noqa is a suppression', py.some(s => s.line === 4 && s.kind === 'python-noqa-blanket'));
check('Ratchet: a noqa naming only a non-type rule is not', !py.some(s => s.line === 1));
check('Ratchet: text inside strings is not a comment', !py.some(s => s.line === 6));
check('Ratchet: a mypy inline configuration comment is a suppression', py.some(s => s.kind === 'python-mypy-config'));
const js = scriptSuppressions('// @ts-ignore\nconst a = 1; // eslint-disable-line no-console\n/* eslint-disable @typescript-eslint/no-unsafe-call */\n// eslint-disable-next-line\n');
check('Ratchet: @ts-ignore is a suppression', js.some(s => s.kind === 'ts-ignore'));
check('Ratchet: an eslint-disable of a non-type rule is not', !js.some(s => s.line === 2));
check('Ratchet: an eslint-disable of a typed rule is a suppression', js.some(s => s.line === 3 && s.kind === 'eslint-disable-typed-rule'));
check('Ratchet: a blanket eslint-disable is a suppression', js.some(s => s.line === 4 && s.kind === 'eslint-disable-blanket'));
const scriptLines = (source: string) => scriptSuppressions(source).map(s => s.line).join(',');
check('Ratchet: a directive inside a JavaScript string or template is not a comment', scriptLines('const a = "// @ts-ignore";\nconst b = `\n// @ts-nocheck\n${a /* @ts-ignore */} // @ts-ignore\n`;\n// @ts-ignore\n') === '4,6', scriptLines('const a = "// @ts-ignore";\nconst b = `\n// @ts-nocheck\n${a /* @ts-ignore */} // @ts-ignore\n`;\n// @ts-ignore\n'));
check('Ratchet: a documentation comment can carry a directive', scriptLines('/** @ts-expect-error */\n/*\n * @ts-ignore\n */\n') === '1,3');
check('Ratchet: a quote in a regular expression does not hide a later comment', scriptLines('const r = /[`"/]/; // @ts-ignore\nconst f = x => /`/.test(x); // @ts-ignore\n') === '1,2');
check('Ratchet: an apostrophe or a tag in JSX does not hide a later comment', scriptLines("<b>Don't</b> {/* @ts-ignore */}\n<i a={x} /> {/* @ts-ignore */}\n") === '1,2');
const exceptions = parseExceptions(JSON.stringify({ schemaVersion: 1, exceptions: [{ path: 'legacy/**', match: 'type: ignore[import-untyped]', reason: 'vendor stub missing', revisit: 'when the vendor ships types' }, { path: 'gone/**', match: 'noqa', reason: 'old', revisit: 'never' }] }));
const scan = scanSuppressions([{ path: 'legacy/x.py', source: 'import v  # type: ignore[import-untyped]\n' }, { path: 'app/y.py', source: 'x = 1  # type: ignore\n' }], exceptions);
check('Ratchet: an exception covers its suppression', scan.excepted.length === 1 && scan.excepted[0]!.file === 'legacy/x.py');
check('Ratchet: an uncovered suppression stays open', scan.open.length === 1 && scan.open[0]!.file === 'app/y.py');
check('Ratchet: an exception that covers nothing is stale', scan.stale.length === 1 && scan.stale[0]!.path === 'gone/**');
let rejected = '';
try { parseExceptions(JSON.stringify({ schemaVersion: 1, exceptions: [{ path: 'a', match: 'b', reason: '', revisit: 'c' }] })); } catch (error) { rejected = (error as Error).message; }
check('Ratchet: an exception without a reason is rejected', /reason must be a non-empty string/.test(rejected), rejected);
const before = parseDiagnostics('mypy', '{"file": "app/a.py", "line": 3, "code": "arg-type", "message": "Argument 1 has incompatible type", "severity": "error"}\n{"file": "app/a.py", "line": 9, "code": null, "message": "see line 9", "severity": "note"}\n', '/repo');
const moved = parseDiagnostics('mypy', '{"file": "app/a.py", "line": 30, "code": "arg-type", "message": "Argument 1 has incompatible type", "severity": "error"}\n', '/repo');
check('Ratchet: notes are not counted', before.length === 1);
check('Ratchet: an error that only moved is not new', newDiagnostics(countDiagnostics(before), moved).length === 0);
check('Ratchet: a second equal error is new', newDiagnostics(countDiagnostics(before), [...moved, ...moved]).length === 1);
const tsc = parseDiagnostics('tsc', 'src/a.ts(4,7): error TS2322: Type \'string\' is not assignable to type \'number\'.\n', '/repo');
const eslint = parseDiagnostics('eslint', JSON.stringify([{ filePath: '/repo/src/b.ts', messages: [{ ruleId: '@typescript-eslint/no-unsafe-call', message: 'Unsafe call', severity: 2 }, { ruleId: 'no-console', message: 'x', severity: 1 }] }]), '/repo');
const ruff = parseDiagnostics('ruff', JSON.stringify([{ filename: '/repo/c.py', code: 'ANN401', message: 'Dynamically typed expressions (typing.Any) are disallowed' }]), '/repo');
check('Ratchet: tsc, ESLint and Ruff outputs parse to root-relative diagnostics', tsc[0]?.rule === 'TS2322' && eslint.length === 1 && eslint[0]!.file === 'src/b.ts' && ruff[0]?.file === 'c.py');
const work = mkdtempSync(join(tmpdir(), 'type-adoption-'));
try {
  writeFileSync(join(work, 'empty.json'), '');
  const quiet = (args: string[]): number => {
    const err = process.stderr.write, out = process.stdout.write;
    process.stderr.write = () => true; process.stdout.write = () => true;
    try { return main(args); } finally { process.stderr.write = err; process.stdout.write = out; }
  };
  const code = quiet(['measure', '--tool', 'mypy', '--input', join(work, 'empty.json'), '--output', join(work, 'base.json')]);
  check('Ratchet: an empty measurement is refused', code === 2 && !existsSync(join(work, 'base.json')));
  const baseline = join(work, 'baseline.json');
  const ratchet = (tool: string, text: string, status?: number, command = 'compare') => {
    writeFileSync(baseline, JSON.stringify({ schemaVersion: 1, tool, total: 0, counts: {} }));
    writeFileSync(join(work, 'out.txt'), text);
    return quiet([command, '--tool', tool, '--input', join(work, 'out.txt'), ...(command === 'compare' ? ['--baseline', baseline] : ['--output', join(work, 'new.json')]), ...(status === undefined ? [] : ['--exit-code', String(status)])]);
  };
  const crash = 'Traceback (most recent call last):\nRuntimeError: boom\n';
  check('Ratchet: compare refuses an empty output of every tool', ['mypy', 'ruff', 'tsc', 'eslint'].every(tool => ratchet(tool, '') === 2));
  check('Ratchet: crash text is not a zero', ['compare', 'measure'].every(command => ['mypy', 'tsc'].every(tool => ratchet(tool, crash, undefined, command) === 2 && ratchet(tool, crash, 1, command) === 2)));
  check('Ratchet: an exit status of an unfinished run is refused', ratchet('mypy', 'a.py:1: error: Bad  [misc]\n', 2) === 2 && ratchet('eslint', '[]', 2) === 2 && ratchet('ruff', '[]', 2) === 2);
  check('Ratchet: a clean mypy or tsc run with exit status 0 is a zero', ['compare', 'measure'].every(command => ['mypy', 'tsc'].every(tool => ratchet(tool, '\n', 0, command) === 0)));
  check('Ratchet: an empty JSON list is a finished clean run', ratchet('ruff', '[]') === 0 && ratchet('eslint', '[]') === 0);
  check('Ratchet: a tsc configuration error is not a measurement', ratchet('tsc', "error TS5058: The specified path does not exist: 'x'.\n", 1) === 2);
  check('Ratchet: a new error still fails compare', ratchet('mypy', 'a.py:1: error: Bad  [misc]\n', 1) === 1);
  spawnSync('git', ['init', '-q'], { cwd: work });
  writeFileSync(join(work, 'gone.py'), 'x = 1\n'); writeFileSync(join(work, 'kept.py'), 'x = 1\n');
  spawnSync('git', ['add', 'gone.py', 'kept.py'], { cwd: work });
  rmSync(join(work, 'gone.py'));
  check('Ratchet: a tracked file deleted in the working tree does not stop the scan', quiet(['suppressions', '--root', work]) === 0);
  writeFileSync(join(work, 'kept.py'), 'x = 1  # type: ignore\n');
  check('Ratchet: the remaining files are still scanned', quiet(['suppressions', '--root', work]) === 1);
} finally { rmSync(work, { recursive: true, force: true }); }

check_skill_body(check, ROOT, { needles: ['## 1. Diagnose before you change anything', '## 3. Ratchet: no new errors, then zero', '## 6. Hand enforcement to the hooks and CI', 'type_ratchet.js'], floor: 1, semantic: true });
check_contract_coverage(check, SUITE_FILE, ROOT, { per_file: { 'SKILL.md': 42, 'references/mutation-catalog.md': 9, 'references/measurement-pitfalls.md': 8, 'references/boundary-contracts.md': 6 } });
check_body_deletion(check, SUITE_FILE, ROOT, { minimum: 42 });
check_no_constant_assertions(check, SUITE_FILE);
check_total(check, results, 115);
const passed = results.filter(([, ok]) => ok).length;
console.log(`\n${passed}/${results.length} 통과`);
process.exitCode = passed === results.length ? 0 : 1;
