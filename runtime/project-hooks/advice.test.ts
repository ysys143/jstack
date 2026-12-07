import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { lintAdvice, projectRules } from './advice.js';
import { selectCheckers } from './select.js';
import { readState, recordDecision, resolveStateLocation } from './state.js';
import { run } from './decision_cli.js';
import { runSelection } from '../../hosts/claude/hooks/hook-project.js';
import type { ProjectView } from './select.js';

const view = (files: Record<string, string>): ProjectView => ({ exists: p => p in files, read: p => files[p] });

test('only rules the project chose count, searched from the file up to the root', () => {
  const rules = (file: string, language: Parameters<typeof projectRules>[1], files: Record<string, string>) => projectRules(file, language, view(files));
  assert.equal(rules('a.py', 'python', { 'pyproject.toml': '[project]\nname="x"\n' }), 'none');
  assert.equal(rules('a.py', 'python', { 'pyproject.toml': '[tool.ruff.lint]\n' }), 'enforced');
  assert.equal(rules('a.py', 'python', { 'setup.cfg': '[flake8]\n' }), 'other');
  assert.equal(rules('a.py', 'python', { 'pyproject.toml': '[tool.pylint.main]\n' }), 'other');
  assert.equal(rules('web/src/a.ts', 'javascript', { 'web/package.json': '{"scripts":{"build":"tsc"}}' }), 'none');
  assert.equal(rules('web/src/a.ts', 'javascript', { 'web/package.json': '{"scripts":{"lint":"tsc --noEmit"}}' }), 'none');
  assert.equal(rules('web/src/a.ts', 'javascript', { 'web/package.json': '{"scripts":{"lint":"prettier --check ."}}' }), 'none');
  assert.equal(rules('web/src/a.ts', 'javascript', { 'web/package.json': '{"scripts":{"lint":"eslint ."}}' }), 'enforced');
  assert.equal(rules('web/src/a.ts', 'javascript', { 'package.json': '{"scripts":{"lint":"turbo run lint"}}', 'web/package.json': '{}' }), 'none');
  assert.equal(rules('web/src/a.ts', 'javascript', { 'eslint.config.mjs': '', 'web/package.json': '{}' }), 'enforced');
  assert.equal(rules('web/a.ts', 'javascript', { '.oxlintrc.json': '{}' }), 'other');
  assert.equal(rules('m/a.go', 'go', { 'm/go.mod': 'module m' }), 'none');
  assert.equal(rules('m/a.go', 'go', { '.golangci.yml': '', 'm/go.mod': 'module m' }), 'enforced');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[package]\n', 'clippy.toml': '' }), 'none');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[lints.clippy]\nall = "deny"\n' }), 'enforced');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[lints.clippy]\nall = { level = "forbid", priority = -1 }\n' }), 'enforced');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[lints.clippy]\nall = "warn"\n' }), 'other');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[package]\n', 'src/lib.rs': '#![deny(clippy::all)]\n' }), 'enforced');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[lints.clippy]\n# all = "deny"\nall = "warn"\n' }), 'other');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[package]\n', 'src/lib.rs': '#![deny(warnings)]\n' }), 'enforced');
  assert.equal(rules('src/bin/tool.rs', 'rust', { 'Cargo.toml': '[package]\n', 'src/bin/tool.rs': '#![forbid(clippy::all)]\n' }), 'enforced');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[package]\n', '.cargo/config.toml': '[build]\nrustflags = ["-Dwarnings"]\n' }), 'other');
  assert.equal(rules('src/a.rs', 'rust', { 'Cargo.toml': '[package]\n', '.cargo/config.toml': '# rustflags = ["-Dwarnings"]\n' }), 'none');
  const binaries = view({ 'Cargo.toml': '[package]\n', 'src/bin/a.rs': '#![forbid(clippy::all)]\n', 'src/bin/b.rs': '' });
  assert.deepEqual(lintAdvice(['src/bin/a.rs', 'src/bin/b.rs'], 'configured', binaries), [{ kind: 'no-rules', language: 'rust', paths: ['src/bin/b.rs'] }]);
  assert.equal(rules('member/src/a.rs', 'rust', { 'Cargo.toml': '[workspace.lints.clippy]\nall = "deny"\n', 'member/Cargo.toml': '[package]\n' }), 'none');
  assert.equal(rules('member/src/a.rs', 'rust', { 'Cargo.toml': '[workspace.lints.clippy]\nall = "deny"\n', 'member/Cargo.toml': '[lints]\nworkspace = true\n' }), 'enforced');
});

test('rules count as enforced only when the hook would run them', () => {
  const unrun: [string, Parameters<typeof projectRules>[1], Record<string, string>][] = [
    ['a.ts', 'javascript', { 'eslint.config.mjs': '', 'package.json': '{"scripts":{"lint":"tsc --noEmit"}}' }],
    ['a.py', 'python', { 'ruff.toml': '', 'requirements.txt': '' }],
    ['src/pkg/a.py', 'python', { 'src/pkg/ruff.toml': '', 'pyproject.toml': '[project]\n' }],
    ['a.go', 'go', { '.golangci.yml': '' }],
  ];
  for (const [file, language, files] of unrun) {
    assert.equal(projectRules(file, language, view(files)), 'unrun', file);
    for (const decision of ['configured', 'undecided'] as const) assert.deepEqual(lintAdvice([file], decision, view(files)).map(a => a.kind), ['not-run'], file);
  }
  const monorepo = view({ 'pyproject.toml': '[tool.ruff]\n', 'pkg/pyproject.toml': '[project]\n' });
  assert.equal(projectRules('pkg/a.py', 'python', monorepo), 'enforced');
  assert.deepEqual(selectCheckers(['pkg/a.py'], monorepo).selections.map(s => s.checker), ['ruff']);
  assert.deepEqual(selectCheckers(['a.go'], view({ 'go.mod': 'module m', '.golangci.yml': '' })).selections.map(s => s.argv.slice(0, 2)), [['golangci-lint', 'run']]);
  assert.deepEqual(selectCheckers(['a.go'], view({ 'go.mod': 'module m' })).selections.map(s => s.checker), ['go-vet']);
});

test('without golangci-lint the check falls back to go vet and says the rules were not checked', { skip: process.platform === 'win32' }, () => {
  const bin = mkdtempSync(join(tmpdir(), 'jstack-fake-go-'));
  try {
    const [selection] = selectCheckers(['a.go'], view({ 'go.mod': 'module m', '.golangci.yml': '' })).selections;
    const go = (status: number) => { writeFileSync(join(bin, 'go'), `#!/bin/sh\necho vet-ran\nexit ${status}\n`, { mode: 0o755 }); return runSelection(bin, selection!, { PATH: bin }); };
    const passed = go(0)!;
    assert.equal(passed.action, 'unknown');
    assert.match(passed.text, /golangci-lint is not available; ran go vet \. instead, .*rules were not checked/);
    const failed = go(1)!;
    assert.equal(failed.action, 'deny');
    assert.match(failed.text, /rules were not checked\n\[FAIL\]/);
  } finally { rmSync(bin, { recursive: true, force: true }); }
});

test('advice follows the decision: missing rules, unenforced rules, or silence after a no', () => {
  const bare = view({}); const ruled = view({ 'pyproject.toml': '[tool.ruff]\n' });
  assert.deepEqual(lintAdvice(['a.py', 'b.py', 'README.md'], 'undecided', bare), [{ kind: 'no-rules', language: 'python', paths: ['a.py', 'b.py'] }]);
  assert.deepEqual(lintAdvice(['a.py'], 'configured', bare).map(a => a.kind), ['no-rules']);
  assert.deepEqual(lintAdvice(['a.py'], 'undecided', ruled).map(a => a.kind), ['checks-off']);
  assert.deepEqual(lintAdvice(['a.py'], 'configured', ruled), []);
  assert.deepEqual(lintAdvice(['a.py'], 'without-setup', bare), []);
  assert.deepEqual(lintAdvice(['notes.md', '../outside.py'], 'undecided', bare), []);
  assert.deepEqual(lintAdvice(['a.py'], 'undecided', view({ '.flake8': '' })), []);
});

const dispatcher = resolve('dist/hosts/claude/hooks/dispatch.js');
function project(git = true): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'jstack-lint-advice-')));
  if (git) assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
  return root;
}
function write(root: string, name: string, body = 'x = 1\n'): string {
  mkdirSync(dirname(join(root, name)), { recursive: true });
  writeFileSync(join(root, name), body);
  return join(root, name);
}
function fire(root: string, event: 'PostToolUse' | 'PreToolUse', payload: Record<string, unknown>, args: string[] = []): any {
  const env = { ...process.env };
  delete env.JSTACK_PROJECT_HOOKS; delete env.JSTACK_HOOK_LEGACY_RUFF;
  const result = spawnSync(process.execPath, [dispatcher, event, ...args], { cwd: root, env, encoding: 'utf8', input: JSON.stringify({ cwd: root, ...payload }), timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim() ? JSON.parse(result.stdout) : {};
}
const edit = (root: string, name: string, session: string) => fire(root, 'PostToolUse', { session_id: session, tool_name: 'Write', tool_input: { file_path: write(root, name), content: '' } });
const context = (out: any): string => out.hookSpecificOutput?.additionalContext ?? '';

test('an edit in a project without rules is strongly advised once per session and language, never blocked', () => {
  const root = project();
  try {
    const first = edit(root, 'a.py', 's1');
    assert.match(context(first), /^\[STRONGLY RECOMMENDED\]/);
    assert.match(context(first), /Python: no project lint rules govern a\.py/);
    assert.match(context(first), /without the user's approval/);
    assert.match(first.systemMessage, /strongly recommends lint rules/);
    assert.equal(first.hookSpecificOutput.permissionDecision, undefined);
    assert.deepEqual(edit(root, 'b.py', 's1'), {});
    assert.match(context(edit(root, 'c.ts', 's1')), /JavaScript\/TypeScript: no project lint rules/);
    assert.match(context(edit(root, 'a.py', 's2')), /STRONGLY RECOMMENDED/);
    assert.equal(existsSync(join(root, 'pyproject.toml')), false);
    assert.equal(existsSync(join(root, '.git', 'jstack', 'hook-state.json')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the commit boundary advises too, which is the only channel on Antigravity', () => {
  const root = project();
  try {
    const file = write(root, 'a.py');
    assert.deepEqual(fire(root, 'PostToolUse', { conversationId: 'c1', toolCall: { name: 'write_file', args: { Path: file, Content: '' } } }, ['--host', 'agy']), {});
    assert.equal(spawnSync('git', ['add', 'a.py'], { cwd: root }).status, 0);
    const commit = fire(root, 'PreToolUse', { conversationId: 'c1', toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x' } } }, ['--host', 'agy']);
    assert.equal(commit.decision, 'allow');
    assert.match(commit.reason, /STRONGLY RECOMMENDED/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('an explicit no and a directory outside Git stay silent', () => {
  const declined = project(); const loose = project(false);
  try {
    recordDecision(resolveStateLocation(declined), { approval: { provenance: 'explicit-command', choice: 'without-setup', host: 'claude', recordedAt: new Date().toISOString(), messageRef: 'cmd-1' }, expectedRevision: 0 }, {});
    assert.deepEqual(edit(declined, 'a.py', 's1'), {});
    assert.deepEqual(edit(loose, 'a.py', 's1'), {});
  } finally { for (const root of [declined, loose]) rmSync(root, { recursive: true, force: true }); }
});

test('turning the recommendation off silences only that and keeps the check decision', () => {
  const root = project();
  try {
    run(['choose', 'configured', '--message-ref', 'cmd-1'], {}, root);
    const off = run(['advice', 'off', '--message-ref', 'cmd-2'], {}, root) as any;
    assert.deepEqual([off.decision, off.lintRecommendation], ['configured', 'off']);
    assert.equal(context(edit(root, 'a.py', 's1')).includes('STRONGLY RECOMMENDED'), false);
    run(['choose', 'configured', '--message-ref', 'cmd-3'], {}, root);
    assert.equal(readState(resolveStateLocation(root)).state.advice?.off, true);
    run(['advice', 'on', '--message-ref', 'cmd-4'], {}, root);
    assert.match(context(edit(root, 'b.py', 's2')), /STRONGLY RECOMMENDED/);
    assert.equal((run(['status'], {}, root) as any).decision, 'configured');
    assert.throws(() => run(['advice', 'off', '--message-ref', 'cmd-5'], { JSTACK_HOOK_CONTEXT: '1' }, root), /not from a hook/);
    assert.throws(() => run(['advice', 'off'], {}, root), /message-ref/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a check that records its result keeps the advice switch, and advice never replaces damaged state', () => {
  const root = project();
  try {
    run(['choose', 'configured', '--message-ref', 'cmd-1'], {}, root);
    run(['advice', 'off', '--message-ref', 'cmd-2'], {}, root);
    write(root, 'pyproject.toml', '[tool.ruff]\n');
    write(root, 'a.py');
    assert.equal(spawnSync('git', ['add', 'a.py'], { cwd: root }).status, 0);
    fire(root, 'PreToolUse', { session_id: 's1', tool_name: 'Bash', tool_input: { command: 'git commit -m x' } });
    const location = resolveStateLocation(root);
    const { state } = readState(location);
    assert.ok(state.diagnostic);
    assert.deepEqual([state.decision, state.advice?.off], ['configured', true]);
    writeFileSync(location.file, '{broken');
    assert.throws(() => run(['advice', 'on', '--message-ref', 'cmd-3'], {}, root), /only an explicit decision may replace it/);
    assert.equal(readFileSync(location.file, 'utf8'), '{broken');
    assert.match(context(edit(root, 'b.ts', 's2')), /advice off will fail until the user chooses a decision/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
