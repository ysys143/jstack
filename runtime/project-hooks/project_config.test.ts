import test from 'node:test';
import assert from 'node:assert/strict';
import { PROJECT_CONFIG_PATH, globMatch, parseProjectConfig, readProjectConfig } from './project_config.js';
import { relevantConfigPaths, selectCheckers, type ProjectView } from './select.js';
import { planActions } from './plan.js';

const view = (files: Record<string, string>): ProjectView => ({
  exists: rel => Object.hasOwn(files, rel),
  read: rel => files[rel],
});
const config = (value: object) => JSON.stringify({ schemaVersion: 1, ...value });

test('declared check configuration is validated and defaults keep the current behavior', () => {
  const parsed = parseProjectConfig(config({ checks: [{ id: 'ratchet', run: ['python3', '-m', 'ratchet'], paths: ['**/*.py'] }] }));
  assert.equal(parsed.unavailable, 'unknown');
  assert.equal(parsed.timeoutSeconds, 60);
  assert.deepEqual(parsed.checks[0], { id: 'ratchet', run: ['python3', '-m', 'ratchet'], cwd: '', paths: ['**/*.py'], on: ['commit'] });
  for (const [bad, message] of [
    [config({ unavailable: 'block' }), /unavailable/],
    [config({ timeoutSeconds: 0 }), /timeoutSeconds/],
    [config({ extra: true }), /unknown key 'extra'/],
    [JSON.stringify({ schemaVersion: 2 }), /schemaVersion/],
    [config({ checks: [{ id: 'Bad Id', run: ['x'], paths: ['a'] }] }), /id must match/],
    [config({ checks: [{ id: 'a', run: [], paths: ['a'] }] }), /run must be/],
    [config({ checks: [{ id: 'a', run: ['{files}'], paths: ['a'] }] }), /start with an executable/],
    [config({ checks: [{ id: 'a', run: ['x', '{files}', '{files}'], paths: ['a'] }] }), /once/],
    [config({ checks: [{ id: 'a', run: ['x'], paths: ['../outside/**'] }] }), /paths must be/],
    [config({ checks: [{ id: 'a', run: ['x'], cwd: '../up', paths: ['a'] }] }), /cwd must be/],
    [config({ checks: [{ id: 'a', run: ['x'], paths: ['a'], on: ['push'] }] }), /on must list/],
    [config({ checks: [{ id: 'a', run: ['x'], paths: ['a'] }, { id: 'a', run: ['y'], paths: ['b'] }] }), /repeated/],
    ['not json', /not valid JSON/],
  ] as const) assert.throws(() => parseProjectConfig(bad), message);
});

test('globs: ** crosses directories, * stays within one name', () => {
  assert.ok(globMatch('a.py', '**/*.py'));
  assert.ok(globMatch('src/deep/a.py', '**/*.py'));
  assert.ok(globMatch('web/src/x/y.ts', 'web/src/**'));
  assert.ok(!globMatch('web/srcx/y.ts', 'web/src/**'));
  assert.ok(globMatch('probes/a.mjs', 'probes/*.mjs'));
  assert.ok(!globMatch('probes/sub/a.mjs', 'probes/*.mjs'));
  assert.ok(!globMatch('a.pyc', '**/*.py'));
});

test('a declared check is selected only by a changed path it covers, with its files and policy', () => {
  const files = {
    'pyproject.toml': '[tool.ruff]\n',
    [PROJECT_CONFIG_PATH]: config({ unavailable: 'deny', timeoutSeconds: 30, checks: [
      { id: 'ratchet', run: ['python3', '-m', 'ratchet', '--absolute'], paths: ['**/*.py'], timeoutSeconds: 120 },
      { id: 'typed-lint', run: ['npx', '--no-install', 'eslint', '-c', 'eslint.types.mjs', '--', '{files}'], cwd: 'web', paths: ['web/src/**', 'probes/**'], on: ['edit', 'commit'] },
    ] }),
  };
  const none = selectCheckers(['README.md'], view(files));
  assert.equal(none.selections.length, 0);
  const commit = selectCheckers(['app/a.py', 'probes/check.mjs', 'web/src/b.ts'], view(files));
  const declared = commit.selections.filter(s => s.source === 'project-declared');
  assert.deepEqual(declared.map(s => s.id), ['.#declared:ratchet#lint', 'web#declared:typed-lint#lint']);
  const typed = declared[1]!;
  assert.deepEqual(typed.argv, ['npx', '--no-install', 'eslint', '-c', 'eslint.types.mjs', '--', '../probes/check.mjs', 'src/b.ts']);
  assert.equal(typed.timeoutMs, 30000);
  assert.equal(declared[0]!.timeoutMs, 120000);
  assert.ok(commit.selections.every(s => s.unavailable === 'deny'), 'the policy applies to every selected checker');
  assert.ok(declared.every(s => s.declared && /^[0-9a-f]{64}$/.test(s.declared.digest)));
  // A covered path without a manifest is the declared command's job, not a missing-manifest gap.
  assert.equal(commit.gaps.some(g => g.kind === 'missing-manifest'), false);
  const edit = selectCheckers(['app/a.py', 'probes/check.mjs'], view(files), { afterEdit: true });
  assert.deepEqual(edit.selections.filter(s => s.declared).map(s => s.id), ['web#declared:typed-lint#lint'], 'only edit-phase checks run after an edit');
  assert.ok(relevantConfigPaths(commit, view(files)).includes(PROJECT_CONFIG_PATH));
});

test('an uncovered manifest-less path keeps its gap; an invalid configuration is reported, never run', () => {
  const files = { [PROJECT_CONFIG_PATH]: config({ checks: [{ id: 'p', run: ['node', 'check.mjs'], paths: ['probes/**'] }] }) };
  const result = selectCheckers(['probes/a.mjs', 'regression/b.mjs'], view(files));
  const gap = result.gaps.find(g => g.kind === 'missing-manifest');
  assert.deepEqual(gap?.paths, ['regression/b.mjs']);
  const broken = selectCheckers(['a.py'], view({ [PROJECT_CONFIG_PATH]: '{"schemaVersion": 1, "checks": [{}]}' }));
  assert.equal(broken.selections.some(s => s.declared), false);
  assert.match(broken.gaps.find(g => g.kind === 'invalid-project-config')?.message ?? '', /did not run/);
  assert.equal(readProjectConfig(view({})).status, 'absent');
});

test('declared edit checks join the fast checks after an edit in a configured project', () => {
  const files = { 'package.json': '{}', 'eslint.config.mjs': '', [PROJECT_CONFIG_PATH]: config({ checks: [{ id: 'typed', run: ['node', 'typed.mjs', '{files}'], paths: ['src/**'], on: ['edit'] }] }) };
  const plan = planActions({ trigger: 'edit', state: { decision: 'configured', status: 'ok' }, changes: [{ relative: 'src/a.ts', op: 'update' }], uncertain: false, view: view(files) });
  assert.deepEqual(plan.actions.map(a => a.id), ['.#eslint#lint', '.#declared:typed#lint']);
});
