import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { run } from './decision_cli.js';
import { recommendProjectChecks } from './recommend.js';
import { HOOK_CONTEXT_ENV, StateConflict, readState, recordDecision, resolveStateLocation } from './state.js';
import { computeFingerprint, diagnosticReuse, retryAllowed } from './fingerprint.js';
import { planActions } from './plan.js';
import { selectCheckers, type ProjectView } from './select.js';
import { memoryTemporaryRoot } from '../fixtures/memory_tmp.js';

const git = (cwd: string, args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' });
const view = (files: Record<string, string>): ProjectView => ({
  exists: rel => Object.hasOwn(files, rel),
  read: rel => files[rel],
});

test('project decision CLI needs explicit evidence and stores both choices outside .jstack', () => {
  const root = mkdtempSync(join(memoryTemporaryRoot(), 'jstack-decision-cli-'));
  try {
    assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
    const location = resolveStateLocation(root);
    assert.equal((run(['status'], {}, root) as any).decision, 'undecided');
    assert.equal(existsSync(location.file), false);
    assert.throws(() => run(['choose', 'configured'], {}, root), /message-ref/);
    assert.throws(() => run(['choose', 'configured', '--message-ref', 'reply-1'], { [HOOK_CONTEXT_ENV]: '1' }, root), /not from a hook/);
    assert.equal(existsSync(location.file), false);
    assert.equal((run(['choose', 'configured', '--message-ref', 'reply-1', '--host', 'claude'], {}, root) as any).decision, 'configured');
    assert.equal(readState(location).state.approval?.messageRef, 'reply-1');
    assert.equal(existsSync(join(root, '.jstack')), false);
    assert.equal((run(['choose', 'without-setup', '--message-ref', 'reply-2'], {}, root) as any).decision, 'without-setup');
    assert.equal((run(['reopen', '--message-ref', 'reply-3'], {}, root) as any).decision, 'undecided');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('project recommendation is read-only and needs both key and point for a shadow request', async () => {
  const root = mkdtempSync(join(memoryTemporaryRoot(), 'jstack-project-recommend-'));
  try {
    assert.equal(git(root, ['init', '-q']).status, 0);
    writeFileSync(join(root, 'pyproject.toml'), '[tool.ruff]\n');
    const location = resolveStateLocation(root);
    const stateHome = join(root, 'state-home');
    let calls = 0;
    const fetchFn = (async () => { calls++; throw new Error('request should be disabled'); }) as typeof fetch;
    const pending = await recommendProjectChecks(root, ['src/main.py'], { stateHome, env: { TYPESAFE_API_KEY: 'fixture-key' }, fetchFn });
    assert.equal(pending.recommendation, 'ask-user');
    assert.equal(pending.jevMode, 'off');
    assert.equal(calls, 0);
    assert.equal(existsSync(location.file), false);
    assert.equal(existsSync(stateHome), false);
    assert.equal(existsSync(join(root, '.jstack')), false);
    assert.equal((await recommendProjectChecks(root, [], { stateHome, env: { JSTACK_JEV: 'project-checks', TYPESAFE_API_KEY: 'fixture-key' }, fetchFn })).recommendation, 'no-check');
    assert.equal(calls, 0);
    assert.equal((await recommendProjectChecks(root, ['single.py'], { stateHome, env: {} })).recommendation, 'ask-user');
    await assert.rejects(() => recommendProjectChecks(root, ['../outside.py']), /cannot escape/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('project recommendation compares a bounded Jev choice without granting setup', async () => {
  const root = mkdtempSync(join(memoryTemporaryRoot(), 'jstack-project-shadow-'));
  try {
    assert.equal(git(root, ['init', '-q']).status, 0);
    writeFileSync(join(root, 'pyproject.toml'), '[tool.ruff]\n');
    const location = resolveStateLocation(root);
    recordDecision(location, { approval: { provenance: 'explicit-command', choice: 'configured', host: 'claude', recordedAt: new Date().toISOString(), messageRef: 'fixture-user-command' }, expectedRevision: 0 });
    let sent: any;
    const fetchFn = (async (_url: unknown, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ model: 'jev-latest', usage: { input_tokens: 2, output_tokens: 1 }, answers: { decision: {
        type: 'choice', choice: 'ask-user', confidence: 0.8, probabilities: { 'use-existing': 0.1, 'offer-setup': 0.1, 'ask-user': 0.8 },
      } } }), { status: 200 });
    }) as typeof fetch;
    const result = await recommendProjectChecks(root, ['src/main.py'], { stateHome: join(root, 'local-state'),
      env: { JSTACK_JEV: 'project-checks', TYPESAFE_API_KEY: 'fixture-key' }, fetchFn });
    assert.equal(result.recommendation, 'use-existing');
    assert.equal(result.jevMode, 'shadow');
    assert.deepEqual(sent.state, { point: 'project-checks', languages: ['python'], projectDecision: 'configured', configuredCheckerCount: 1, missingManifestCount: 0, missingCheckerCount: 0 });
    assert.equal(readState(location).state.decision, 'configured');
    const revision = readState(location).state.revision;
    recordDecision(location, { approval: { provenance: 'explicit-command', choice: 'without-setup', host: 'claude', recordedAt: new Date().toISOString(), messageRef: 'fixture-no-setup' }, expectedRevision: revision });
    const refused = await recommendProjectChecks(root, ['src/main.py'], { env: { JSTACK_JEV: 'project-checks', TYPESAFE_API_KEY: 'fixture-key' }, fetchFn });
    assert.equal(refused.recommendation, 'respect-no-setup');
    assert.equal(refused.jevMode, 'off');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('worktree decisions are separate, while subdirectories share their worktree state', () => {
  const parent = mkdtempSync(join(memoryTemporaryRoot(), 'jstack-worktree-state-'));
  const root = join(parent, 'main'), sibling = join(parent, 'linked');
  try {
    mkdirSync(root);
    assert.equal(git(root, ['init', '-q']).status, 0);
    writeFileSync(join(root, 'README.md'), 'fixture\n');
    assert.equal(git(root, ['add', 'README.md']).status, 0);
    assert.equal(git(root, ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'initial']).status, 0);
    assert.equal(git(root, ['worktree', 'add', '--detach', sibling, 'HEAD']).status, 0);
    mkdirSync(join(root, 'nested'));
    const main = resolveStateLocation(root), nested = resolveStateLocation(join(root, 'nested')), linked = resolveStateLocation(sibling);
    assert.equal(main.file, nested.file);
    assert.notEqual(main.file, linked.file);
    assert.equal(main.kind, 'git');
    assert.equal(linked.kind, 'git');
    recordDecision(main, { approval: { provenance: 'explicit-command', choice: 'without-setup', host: 'codex', recordedAt: new Date().toISOString(), messageRef: 'fixture-user-command' }, expectedRevision: 0 });
    assert.equal(readState(main).state.decision, 'without-setup');
    assert.equal(readState(linked).state.decision, 'undecided');
    assert.equal(existsSync(join(root, '.jstack')), false);
    assert.equal(existsSync(join(sibling, '.jstack')), false);
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test('non-Git state is path-keyed; malformed state is never silently repaired by a hook', () => {
  const parent = mkdtempSync(join(memoryTemporaryRoot(), 'jstack-directory-state-'));
  const home = join(parent, 'state'), first = join(parent, 'first'), second = join(parent, 'second');
  try {
    mkdirSync(first); mkdirSync(second);
    const one = resolveStateLocation(first, { stateHome: home }), two = resolveStateLocation(second, { stateHome: home });
    assert.equal(one.kind, 'directory');
    assert.notEqual(one.file, two.file);
    recordDecision(one, { approval: { provenance: 'explicit-command', choice: 'configured', host: 'claude', recordedAt: new Date().toISOString(), messageRef: 'fixture-user-command' }, expectedRevision: 0 });
    assert.equal(readState(two).status, 'missing');
    writeFileSync(one.file, '{broken json'); chmodSync(one.file, 0o600);
    const broken = readState(one);
    assert.equal(broken.status, 'malformed');
    assert.equal(broken.state.decision, 'undecided');
    assert.equal(readState(one).status, 'malformed');
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test('an explicit answer survives a stale writer', () => {
  const root = mkdtempSync(join(memoryTemporaryRoot(), 'jstack-stale-state-'));
  try {
    assert.equal(git(root, ['init', '-q']).status, 0);
    const location = resolveStateLocation(root);
    const revision = readState(location).state.revision;
    recordDecision(location, { approval: { provenance: 'explicit-command', choice: 'without-setup', host: 'codex', recordedAt: new Date().toISOString(), messageRef: 'fixture-user-command' }, expectedRevision: revision });
    assert.throws(() => recordDecision(location, { approval: { provenance: 'explicit-command', choice: 'configured', host: 'claude', recordedAt: new Date().toISOString(), messageRef: 'stale-command' }, expectedRevision: revision }), StateConflict);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('mixed-language selection is limited to affected subprojects and keeps unknown gaps', () => {
  const project = view({
    'py/pyproject.toml': '[tool.ruff]\n',
    'web/package.json': '{"scripts":{"lint":"eslint .","typecheck":"tsc --noEmit"}}',
    'go/go.mod': 'module example.invalid/go\n',
    'rs/Cargo.toml': '[package]\nname="fixture"\nversion="0.1.0"\n',
    'loose/requirements.txt': 'lxml\n',
  });
  const selected = selectCheckers(['py/a.py', 'web/a.ts', 'go/a.go', 'rs/src/lib.rs', 'loose/a.py', 'README.md'], project);
  assert.deepEqual(selected.selections.map(row => row.id), ['go#go-vet#lint', 'py#ruff#lint', 'rs#clippy#lint', 'web#package-script#lint', 'web#package-script#typecheck']);
  assert.equal(selected.ignored.includes('README.md'), true);
  assert.equal(selected.gaps.some(gap => gap.offer === 'create-pyproject'), true);
  assert.equal(selected.selections.some(row => row.kind === 'format'), false);
  const format = selectCheckers(['py/a.py'], project, { formatOptIn: true });
  assert.equal(format.selections.some(row => row.kind === 'format'), true);
  const standalone = selectCheckers(['single.py'], view({}));
  assert.equal(standalone.gaps[0]?.kind, 'standalone-script');
  assert.equal(standalone.gaps[0]?.offer, undefined);
});

test('a diagnostic reuses only a matching pass and a no-setup choice never runs checks', () => {
  const root = mkdtempSync(join(memoryTemporaryRoot(), 'jstack-fingerprint-'));
  try {
    writeFileSync(join(root, 'pyproject.toml'), '[tool.ruff]\n');
    const input = { root, host: 'claude', jstackVersion: '0.9.7', configFiles: ['pyproject.toml'], lockFiles: [], tools: [] };
    const original = computeFingerprint(input);
    const state = { diagnostic: { status: 'pass' as const, checkedAt: new Date().toISOString(), fingerprint: original, attempts: 0 } };
    assert.equal(diagnosticReuse(state, original).reuse, true);
    assert.equal(retryAllowed(state.diagnostic, 'read-only', original), false);
    writeFileSync(join(root, 'pyproject.toml'), '[tool.ruff]\nline-length = 100\n');
    const changed = computeFingerprint(input);
    assert.notEqual(changed.digest, original.digest);
    assert.deepEqual(diagnosticReuse(state, changed).changed, ['config:pyproject.toml']);
    assert.equal(retryAllowed(state.diagnostic, 'commit', changed), true);
    const noSetup = planActions({ trigger: 'commit', state: { decision: 'without-setup', status: 'ok' }, changes: [{ relative: 'a.py', op: 'update' }], view: view({ 'pyproject.toml': '[tool.ruff]\n' }) });
    assert.equal(noSetup.gate, 'skip');
    assert.equal(noSetup.actions.length, 0);
    const pending = planActions({ trigger: 'commit', state: { decision: 'undecided', status: 'missing' }, changes: [{ relative: 'a.py', op: 'update' }], view: view({ 'pyproject.toml': '[tool.ruff]\n' }) });
    assert.equal(pending.gate, 'skip');
    assert.equal(pending.actions.length, 0);
    assert.equal(pending.reason, 'project checks are off until the user turns them on');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('right after an edit only fast checkers on the changed files run; the commit runs the rest', () => {
  const state = { decision: 'configured' as const, status: 'ok' as const };
  const edit = (files: Record<string, string>, changes: string[]) =>
    planActions({ trigger: 'edit', state, changes: changes.map(relative => ({ relative, op: 'update' as const })), view: view(files) });
  const ids = (plan: ReturnType<typeof planActions>) => plan.actions.map(a => a.id);

  // Python: Ruff on the file and the configured type checker (compared with its pre-edit snapshot) now.
  const py = { 'pyproject.toml': '[tool.ruff]\n[tool.mypy]\nstrict = true\n', 'a.py': '' };
  const pyEdit = edit(py, ['a.py']);
  assert.equal(pyEdit.gate, 'run');
  assert.equal(pyEdit.afterEdit, true);
  assert.equal(pyEdit.diagnose, false);
  assert.deepEqual(ids(pyEdit), ['.#ruff#lint', '.#mypy#typecheck']);
  assert.deepEqual(pyEdit.actions[0]!.argv, ['ruff', 'check', '--', 'a.py']);
  assert.equal(pyEdit.actions[0]!.incremental, undefined);
  assert.equal(pyEdit.actions[1]!.incremental, 'dependency');
  assert.equal(pyEdit.actions[1]!.pathScoped, false);
  const pyCommit = planActions({ trigger: 'commit', state, changes: [{ relative: 'a.py', op: 'update' }], view: view(py) });
  assert.deepEqual(ids(pyCommit), ['.#ruff#lint', '.#mypy#typecheck']);

  // JavaScript: a lint script that runs the whole repository waits for the commit; ESLint takes the file now.
  const js = { 'package.json': JSON.stringify({ scripts: { lint: 'pnpm test && turbo run lint', typecheck: 'tsc' } }), 'eslint.config.mjs': '', 'pnpm-lock.yaml': '' };
  assert.deepEqual(edit(js, ['src/a.ts']).actions.map(a => a.argv), [['npx', '--no-install', 'eslint', '--', 'src/a.ts']]);
  assert.deepEqual(ids(planActions({ trigger: 'commit', state, changes: [{ relative: 'src/a.ts', op: 'update' }], view: view(js) })),
    ['.#package-script#lint', '.#package-script#typecheck']);
  const biome = { 'package.json': '{}', 'biome.json': '{}' };
  assert.deepEqual(ids(edit(biome, ['b.ts'])), ['.#biome#lint']);

  // Go runs vet on the changed package; Clippy and a project without a fast checker wait.
  assert.deepEqual(edit({ 'go.mod': 'module x\n' }, ['cmd/main.go']).actions[0]!.argv, ['go', 'vet', './cmd']);
  assert.equal(edit({ 'Cargo.toml': '[package]\n' }, ['src/lib.rs']).gate, 'deferred');
  assert.equal(edit({ 'package.json': JSON.stringify({ scripts: { lint: 'eslint .' } }) }, ['a.ts']).gate, 'deferred');
  const noRuff = edit({ 'pyproject.toml': '[project]\n' }, ['a.py']);
  assert.equal(noRuff.gate, 'deferred');
  assert.deepEqual(noRuff.unknowns, []);

  // Off or no-setup projects stay quiet after an edit too.
  for (const decision of ['undecided', 'without-setup'] as const)
    assert.equal(planActions({ trigger: 'edit', state: { decision, status: 'ok' }, changes: [{ relative: 'a.py', op: 'update' }], view: view(py) }).actions.length, 0);
});

test('the type checker is the one the project configures, nearest directory first, never two', () => {
  const pick = (files: Record<string, string>, file = 'pkg/a.py') =>
    selectCheckers([file], view(files)).selections.filter(s => s.kind === 'typecheck').map(s => [s.checker, s.subproject, s.argv.join(' ')]);
  const ruff = '[tool.ruff]\n';
  assert.deepEqual(pick({ 'pkg/pyproject.toml': ruff + '[tool.pyright]\n' }), [['pyright', 'pkg', 'pyright']]);
  assert.deepEqual(pick({ 'pkg/pyproject.toml': ruff, 'mypy.ini': '' }), [['mypy', '', 'mypy .']]);
  assert.deepEqual(pick({ 'pkg/pyproject.toml': ruff, 'pkg/setup.cfg': '[mypy]\n', 'pyrightconfig.json': '{}' }), [['mypy', 'pkg', 'mypy .']]);
  assert.deepEqual(pick({ 'pkg/pyproject.toml': ruff + '[tool.ty]\n[tool.pyright]\n' }), [['pyright', 'pkg', 'pyright']]);
  assert.deepEqual(pick({ 'pkg/pyproject.toml': ruff, 'pkg/ty.toml': '' }), [['ty', 'pkg', 'ty check']]);
  assert.deepEqual(pick({ 'pkg/pyproject.toml': ruff }), []);
  // `[tool.mypy-plugins]`-like names and a pyright mention in a comment are not a configuration.
  assert.deepEqual(pick({ 'pkg/pyproject.toml': ruff + '# use [tool.pyright] later\n[tool.mypyc]\n' }), []);
});

test('right after an edit the project type checker is chosen on its own, without Ruff, and marked incremental', () => {
  const pick = (files: Record<string, string>, afterEdit = true) =>
    selectCheckers(['pkg/a.py'], view(files), { afterEdit }).selections.map(s => [s.checker, s.kind, s.argv.join(' '), s.pathScoped, s.incremental ?? '']);
  assert.deepEqual(pick({ 'pkg/pyproject.toml': '[tool.pyright]\n' }),
    [['pyright', 'typecheck', 'pyright --outputjson', false, 'dependency']]);
  assert.deepEqual(pick({ 'pkg/pyproject.toml': '[project]\n', 'pkg/ty.toml': '' }),
    [['ty', 'typecheck', 'ty check --output-format concise', false, 'dependency']]);
  const mypy = selectCheckers(['pkg/a.py'], view({ 'pkg/pyproject.toml': '[tool.ruff]\n[tool.mypy]\n' }), { afterEdit: true }).selections;
  assert.deepEqual(mypy.map(s => s.id), ['pkg#ruff#lint', 'pkg#mypy#typecheck']);
  assert.equal(mypy[1]!.tool, 'mypy');
  assert.deepEqual(mypy[1]!.argv.slice(0, 2), ['mypy', '.']);
  assert.equal(mypy[1]!.fallback, undefined);
  // Without a configured type checker nothing is selected, and the commit boundary keeps reporting the gap.
  assert.deepEqual(pick({ 'pkg/pyproject.toml': '[project]\n' }), []);
  assert.equal(selectCheckers(['pkg/a.py'], view({ 'pkg/pyproject.toml': '[project]\n' })).gaps.length > 0, true);
  // At the commit the type checker still runs the whole project, never marked incremental.
  assert.deepEqual(selectCheckers(['pkg/a.py'], view({ 'pkg/pyproject.toml': '[tool.ruff]\n[tool.pyright]\n' })).selections.map(s => s.incremental), [undefined, undefined]);
});

test('mypy is not given a path when the project configuration names its own targets', () => {
  const argv = (files: Record<string, string>) => selectCheckers(['a.py'], view(files)).selections.find(s => s.checker === 'mypy')?.argv;
  const ruff = '[tool.ruff]\n';
  assert.deepEqual(argv({ 'pyproject.toml': `${ruff}[tool.mypy]\nfiles = ["src"]\n` }), ['mypy']);
  assert.deepEqual(argv({ 'pyproject.toml': `${ruff}[tool.mypy]\npackages = ["x"]\n` }), ['mypy']);
  assert.deepEqual(argv({ 'pyproject.toml': `${ruff}[tool.mypy]\nstrict = true\n` }), ['mypy', '.']);
  assert.deepEqual(argv({ 'pyproject.toml': `${ruff}[tool.mypy]\nstrict = true\n[tool.setuptools]\npackages = ["x"]\n` }), ['mypy', '.']);
  assert.deepEqual(argv({ 'pyproject.toml': ruff, 'mypy.ini': '[mypy]\nfiles = pkg\n' }), ['mypy']);
  assert.deepEqual(argv({ 'pyproject.toml': ruff, 'setup.cfg': '[mypy]\nmodules = a, b\n' }), ['mypy']);
  const edit = selectCheckers(['a.py'], view({ 'pyproject.toml': `${ruff}[tool.mypy]\nfiles = ["src"]\n` }), { afterEdit: true }).selections.find(s => s.incremental)!;
  assert.equal(edit.argv[0], 'mypy');
  assert.equal(edit.argv.includes('.'), false);
});
