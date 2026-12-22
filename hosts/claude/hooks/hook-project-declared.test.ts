import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runProjectLane, runSelection } from './hook-project.js';
import { PROJECT_CONFIG_PATH, projectConfigDigest, readState, recordDecision, resolveRepositoryLocation, resolveStateLocation, type Selection } from '../../../runtime/project-hooks/index.js';
import type { NormalizedEvent } from './hook-event.js';

const git = (cwd: string, args: string[]) => {
  const result = spawnSync('git', ['-c', 'user.email=test@example.invalid', '-c', 'user.name=test', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
};
const commitEvent = (cwd: string): NormalizedEvent => ({ host: 'claude', event: 'PreToolUse', toolName: 'Bash', kind: 'shell', command: 'git commit -m test', changes: [], cwd, raw: {} });
const approval = (choice: 'configured' | 'without-setup' = 'configured') => ({ provenance: 'explicit-command' as const, choice, host: 'claude' as const, recordedAt: new Date().toISOString(), messageRef: 'test' });

/** A project whose declared check writes a marker file, so a test can tell whether it ran. */
function project(prefix: string, exitCode: number): { root: string; marker: string; config: string } {
  const root = mkdtempSync(join(tmpdir(), prefix));
  git(root, ['init', '-q']);
  const marker = join(root, 'ran.txt');
  mkdirSync(join(root, '.jstack'));
  const script = `require('node:fs').writeFileSync(${JSON.stringify(marker)}, process.argv.slice(1).join(' ')); process.exit(${exitCode})`;
  const config = JSON.stringify({ schemaVersion: 1, checks: [{ id: 'own-check', run: [process.execPath, '-e', script, '{files}'], paths: ['data/**'] }] });
  writeFileSync(join(root, PROJECT_CONFIG_PATH), config);
  mkdirSync(join(root, 'data'));
  writeFileSync(join(root, 'data', 'x.json'), '{}\n');
  git(root, ['add', 'data/x.json', PROJECT_CONFIG_PATH]);
  return { root, marker, config };
}

test('an approved declared check runs on the staged files it covers and a failure blocks the commit', async () => {
  const { root, marker, config } = project('jstack-declared-fail-', 3);
  try {
    recordDecision(resolveStateLocation(root), { approval: approval(), expectedRevision: 0, projectConfigDigest: projectConfigDigest(config) });
    const verdicts = await runProjectLane(commitEvent(root), { ...process.env });
    const deny = verdicts.find(v => v.action === 'deny');
    assert.match(deny?.text ?? '', /\.#declared:own-check#lint .* exited 3/);
    assert.equal(spawnSync(process.execPath, ['-e', `process.stdout.write(require('node:fs').readFileSync(${JSON.stringify(marker)}, 'utf8'))`], { encoding: 'utf8' }).stdout, 'data/x.json');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a declared check never runs before approval or after the file changed; the result is unknown', async () => {
  const { root, marker, config } = project('jstack-declared-gate-', 0);
  try {
    const location = resolveStateLocation(root);
    recordDecision(location, { approval: approval(), expectedRevision: 0 });
    const unapproved = await runProjectLane(commitEvent(root), { ...process.env });
    assert.equal(existsSync(marker), false);
    assert.ok(unapproved.some(v => v.action === 'unknown' && /has not been approved/.test(v.text)));
    recordDecision(location, { approval: approval(), expectedRevision: readState(location).state.revision, projectConfigDigest: projectConfigDigest(config) });
    writeFileSync(join(root, PROJECT_CONFIG_PATH), config.replace('"data/**"', '"data/**", "more/**"'));
    const changed = await runProjectLane(commitEvent(root), { ...process.env });
    assert.equal(existsSync(marker), false);
    assert.ok(changed.some(v => v.action === 'unknown' && /changed since it was approved/.test(v.text)));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a linked worktree with no decision of its own runs checks under the repository-scope decision', async () => {
  const { root, marker, config } = project('jstack-declared-scope-', 0);
  try {
    git(root, ['commit', '-q', '-m', 'init']);
    const linked = `${root}-linked`;
    git(root, ['worktree', 'add', '-q', linked]);
    try {
      recordDecision(resolveRepositoryLocation(root)!, { approval: approval(), expectedRevision: 0, projectConfigDigest: projectConfigDigest(config) });
      writeFileSync(join(linked, 'data', 'y.json'), '{}\n');
      git(linked, ['add', 'data/y.json']);
      const verdicts = await runProjectLane(commitEvent(linked), { ...process.env });
      assert.equal(verdicts.some(v => v.action === 'deny' || v.action === 'unknown'), false, JSON.stringify(verdicts));
      assert.ok(existsSync(marker), 'the declared check ran for the linked worktree');
      const own = resolveStateLocation(linked);
      recordDecision(own, { approval: approval('without-setup'), expectedRevision: readState(own).state.revision });
      rmSync(marker);
      await runProjectLane(commitEvent(linked), { ...process.env });
      assert.equal(existsSync(marker), false, "the worktree's own no-setup choice wins");
    } finally { rmSync(linked, { recursive: true, force: true }); }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a missing tool or a timeout stays unknown by default and blocks when the project asks for deny', () => {
  const root = mkdtempSync(join(tmpdir(), 'jstack-unavailable-'));
  try {
    const base: Selection = { id: '.#mypy#typecheck', subproject: '', language: 'python', checker: 'mypy', kind: 'typecheck', tool: 'jstack-missing-tool-xyz', argv: ['jstack-missing-tool-xyz'], paths: ['a.py'], pathScoped: false, source: 'project-config' };
    const env = { PATH: '/nonexistent' };
    const unknown = runSelection(root, base, env);
    assert.equal(unknown?.action, 'unknown');
    assert.match(unknown?.text ?? '', /\.venv\), for example with `uv sync`/);
    const denied = runSelection(root, { ...base, unavailable: 'deny' }, env);
    assert.equal(denied?.action, 'deny');
    assert.match(denied?.text ?? '', /unavailable to deny/);
    const slow: Selection = { ...base, id: '.#declared:slow#lint', language: 'project', checker: 'declared', kind: 'lint', tool: process.execPath, argv: [process.execPath, '-e', 'setInterval(() => {}, 1000)'], timeoutMs: 200 };
    assert.match(runSelection(root, slow, process.env)?.text ?? '', /timed out after 0 s; lint result is unknown/);
    const slowDeny = runSelection(root, { ...slow, unavailable: 'deny' }, process.env);
    assert.equal(slowDeny?.action, 'deny');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
