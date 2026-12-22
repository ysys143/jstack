import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { run } from './decision_cli.js';
import { effectiveState, readState, resolveRepositoryLocation, resolveStateLocation } from './state.js';
import { PROJECT_CONFIG_PATH } from './project_config.js';
import { atomicWrite, privateDir } from '../os.js';
import { memoryTemporaryRoot } from '../fixtures/memory_tmp.js';

const git = (cwd: string, args: string[]) => {
  const result = spawnSync('git', ['-c', 'user.email=test@example.invalid', '-c', 'user.name=test', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
/** A clone with one commit and a linked worktree next to it. */
function cloneWithWorktree(prefix: string): { base: string; main: string; linked: string } {
  const base = mkdtempSync(join(memoryTemporaryRoot(), prefix));
  const main = join(base, 'main');
  mkdirSync(main);
  git(main, ['init', '-q']);
  writeFileSync(join(main, 'pyproject.toml'), '[tool.ruff]\n');
  git(main, ['add', 'pyproject.toml']);
  git(main, ['commit', '-q', '-m', 'init']);
  const linked = join(base, 'linked');
  git(main, ['worktree', 'add', '-q', linked]);
  return { base, main, linked };
}
const status = (cwd: string) => run(['status'], {}, cwd) as { decision: string; source: string; repository?: { decision: string }; projectConfig: { status: string; approved?: boolean } };

test('a repository-scope choice applies to every worktree of the clone without its own decision', () => {
  const { base, main, linked } = cloneWithWorktree('jstack-scope-');
  try {
    assert.equal(status(linked).decision, 'undecided');
    assert.throws(() => run(['choose', 'configured', '--message-ref', 'r', '--scope', 'everywhere'], {}, main), /scope must be/);
    assert.throws(() => run(['status', '--scope', 'repository'], {}, main), /invalid or repeated option/);
    const chosen = run(['choose', 'configured', '--message-ref', 'cmd-1', '--scope', 'repository'], {}, main) as { location: string; scope: string };
    assert.deepEqual([chosen.location, chosen.scope], ['git-repository', 'repository']);
    // The main worktree's Git directory is the common directory: both decisions stay apart.
    const own = resolveStateLocation(main); const repository = resolveRepositoryLocation(main)!;
    assert.notEqual(own.file, repository.file);
    assert.equal(existsSync(own.file), false);
    assert.equal(resolveRepositoryLocation(linked)!.file, repository.file, 'linked worktrees share the clone scope');
    for (const cwd of [main, linked]) assert.deepEqual([status(cwd).decision, status(cwd).source], ['configured', 'repository']);
    // A worktree's own decision wins over the repository scope; reopening it inherits again.
    run(['choose', 'without-setup', '--message-ref', 'cmd-2'], {}, linked);
    assert.deepEqual([status(linked).decision, status(linked).source], ['without-setup', 'worktree']);
    assert.equal(status(main).decision, 'configured');
    run(['reopen', '--message-ref', 'cmd-3'], {}, linked);
    assert.deepEqual([status(linked).decision, status(linked).source], ['configured', 'repository']);
    // Reopening the repository scope leaves worktrees without a decision undecided again.
    run(['reopen', '--message-ref', 'cmd-4', '--scope', 'repository'], {}, main);
    assert.deepEqual([status(main).decision, status(linked).decision], ['undecided', 'undecided']);
    assert.equal(existsSync(join(main, '.jstack')), false);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('consent is not portable: a separate clone does not inherit, and damaged worktree state is not overridden', () => {
  const { base, main, linked } = cloneWithWorktree('jstack-scope-clone-');
  try {
    run(['choose', 'configured', '--message-ref', 'cmd-1', '--scope', 'repository'], {}, main);
    const other = join(base, 'other');
    git(base, ['clone', '-q', main, other]);
    assert.equal(status(other).decision, 'undecided');
    const location = resolveStateLocation(linked);
    // Private like a real state file (an ACL on Windows), so its content is what is judged.
    privateDir(dirname(location.file));
    atomicWrite(location.file, Buffer.from('{ not json'));
    const view = effectiveState(location, readState(location), resolveRepositoryLocation(linked));
    assert.equal(view.source, 'none');
    assert.equal(view.effective.state.decision, 'undecided');
    assert.match(view.effective.explanation ?? '', /not valid JSON/);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('configured approves the current .jstack/project.json; a change or an invalid file is not approved', () => {
  const { base, main } = cloneWithWorktree('jstack-scope-config-');
  try {
    mkdirSync(join(main, '.jstack'));
    writeFileSync(join(main, PROJECT_CONFIG_PATH), '{"schemaVersion": 1, "checks": [{}]}');
    assert.throws(() => run(['choose', 'configured', '--message-ref', 'cmd-1'], {}, main), /fix it before approving/);
    assert.equal(readState(resolveStateLocation(main)).status, 'missing', 'nothing recorded for a refused approval');
    const valid = JSON.stringify({ schemaVersion: 1, checks: [{ id: 'ratchet', run: ['python3', '-m', 'ratchet'], paths: ['**/*.py'] }] });
    writeFileSync(join(main, PROJECT_CONFIG_PATH), valid);
    assert.equal((run(['choose', 'configured', '--message-ref', 'cmd-2'], {}, main) as { projectConfigApproved?: boolean }).projectConfigApproved, true);
    assert.deepEqual(status(main).projectConfig, { status: 'ok', approved: true, checks: ['ratchet'], unavailable: 'unknown', timeoutSeconds: 60 });
    writeFileSync(join(main, PROJECT_CONFIG_PATH), valid.replace('ratchet"]', 'ratchet", "--absolute"]'));
    assert.equal(status(main).projectConfig.approved, false);
    rmSync(join(main, PROJECT_CONFIG_PATH));
    assert.deepEqual(status(main).projectConfig, { status: 'absent', approved: false, approvedFileMissing: true });
    run(['choose', 'without-setup', '--message-ref', 'cmd-3'], {}, main);
    assert.equal(readState(resolveStateLocation(main)).state.projectConfig, undefined, 'a no-setup choice approves no commands');
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('status --checks lists edit and commit checks with checker availability and runs nothing', () => {
  const { base, main } = cloneWithWorktree('jstack-scope-summary-');
  try {
    writeFileSync(join(main, 'a.py'), 'x = 1\n');
    mkdirSync(join(main, 'probes'));
    writeFileSync(join(main, 'probes', 'p.mjs'), 'export {};\n');
    mkdirSync(join(main, '.jstack'));
    writeFileSync(join(main, PROJECT_CONFIG_PATH), JSON.stringify({ schemaVersion: 1, checks: [{ id: 'probe-lint', run: ['jstack-missing-tool-xyz', '{files}'], paths: ['probes/**'], on: ['edit', 'commit'] }] }));
    git(main, ['add', '.']);
    const summary = (run(['status', '--checks'], {}, main) as { checks: { edit: { id: string }[]; commit: { id: string; available: boolean; hint?: string; approved?: boolean }[]; gaps: { kind: string }[]; files: number } }).checks;
    assert.equal(summary.files, 4);
    assert.ok(summary.edit.some(r => r.id === '.#ruff#lint'));
    const declared = summary.commit.find(r => r.id === '.#declared:probe-lint#lint')!;
    assert.deepEqual([declared.available, declared.approved], [false, false]);
    assert.match(declared.hint ?? '', /available on PATH/);
    assert.equal(summary.gaps.some(g => g.kind === 'missing-manifest'), false);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
