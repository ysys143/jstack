import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { delimiter, join } from 'node:path';
import { copyFrozenBlob, parseContractArgs, selectionFromPlan, suiteEnvironments, type EnvironmentInstaller } from './run_contracts.js';

/** Records calls instead of downloading; a feature listed in `fail` rejects like a failed install. */
function fakeInstaller(fail: string[] = [], options: { node?: string; java?: boolean } = {}) {
  const calls: string[] = [];
  const installer: EnvironmentInstaller = {
    specialist: async (feature, home) => { calls.push(`${feature}@${home}`); if (fail.includes(feature)) throw new Error(`${feature} lock hash mismatch`); },
    tlc: async destination => { calls.push('tlc'); if (fail.includes('tlc')) throw new Error('network unreachable'); writeFileSync(destination, 'jar'); },
    statechartNode: () => 'node' in options ? options.node : '/node22',
    java: () => options.java ?? true,
  };
  return { calls, installer };
}

const checkout = { head: 'a'.repeat(40), tree: 'b'.repeat(40), clean: true };
const plan = { schemaVersion: 1, mode: 'enforce', scope: 'scoped', execution: 'selected', head: 'HEAD', headCommit: checkout.head, headTree: checkout.tree, selectedSuites: ['dashboard', 'tests/test_contracts.py'] };

test('contract plans select only the bound clean checkout and shadow always runs full', () => {
  assert.deepEqual(selectionFromPlan(plan, checkout).selected, plan.selectedSuites);
  for (const changed of [{ ...checkout, clean: false }, { ...checkout, head: 'c'.repeat(40) }, { ...checkout, tree: 'd'.repeat(40) }]) {
    assert.deepEqual(selectionFromPlan(plan, changed).selected, []);
  }
  assert.deepEqual(selectionFromPlan({ ...plan, mode: 'shadow', execution: 'full' }, checkout).selected, []);
  assert.deepEqual(selectionFromPlan({ ...plan, scope: 'full', execution: 'full' }, checkout).selected, []);
  assert.deepEqual(selectionFromPlan({ ...plan, scope: 'full', execution: 'full', selectedSuites: [], headCommit: null, headTree: null }, checkout).selected, []);
});

test('malformed, empty, duplicate or contradictory selection plans cannot reduce coverage', () => {
  for (const invalid of [null, {}, { ...plan, schemaVersion: 2 }, { ...plan, selectedSuites: [] },
    { ...plan, selectedSuites: ['../outside'] }, { ...plan, selectedSuites: ['dashboard', 'dashboard'] },
    { ...plan, mode: 'shadow' }, { ...plan, scope: 'full' }]) {
    assert.throws(() => selectionFromPlan(invalid, checkout));
  }
});

test('contract CLI keeps explicit selectors separate from plans and requires option values', () => {
  assert.deepEqual(parseContractArgs(['dashboard', '--output', '/tmp/out', '--timing-history', '/tmp/history']), {
    selected: ['dashboard'], output: '/tmp/out', timingHistory: '/tmp/history',
  });
  assert.deepEqual(parseContractArgs(['--plan', '/tmp/plan']), { selected: [], planFile: '/tmp/plan' });
  assert.deepEqual(parseContractArgs(['--deletion']), { selected: [], deletion: true });
  assert.equal(parseContractArgs(['dashboard']).deletion, undefined);
  for (const args of [['--plan'], ['--output', '--plan'], ['--unknown'], ['dashboard', '--plan', '/tmp/plan'], ['--deletion', '--quick', '--plan', '/tmp/plan']]) {
    assert.throws(() => parseContractArgs(args));
  }
});

test('suites without optional checkers install nothing and create no home', async () => {
  const { calls, installer } = fakeInstaller();
  const environments = suiteEnvironments(['dashboard', 'verify'], {}, installer);
  assert.equal(environments.home, undefined);
  assert.deepEqual(environments.owners, []);
  assert.equal(await environments.prepare('skills/dashboard'), undefined);
  await environments.cleanup();
  assert.deepEqual(calls, []);
});

test('one disposable home is installed once, reaches only its suites, and is removed', async () => {
  const { calls, installer } = fakeInstaller();
  const environments = suiteEnvironments([], {}, installer), home = environments.home!;
  assert.ok(existsSync(home));
  assert.deepEqual(environments.owners, ['deck', 'diagram', 'hwpx', 'statechart']);
  for (const owner of ['deck', 'diagram', 'hwpx']) assert.deepEqual(await environments.prepare(`skills/${owner}`), { env: { JSTACK_SPECIALIST_HOME: home } });
  assert.deepEqual(await environments.prepare('skills/statechart'), { env: { JSTACK_STATECHART_NODE: '/node22', TLA2TOOLS: join(home, 'tla2tools.jar') } });
  assert.equal(readFileSync(join(home, 'tla2tools.jar'), 'utf8'), 'jar');
  assert.equal(await environments.prepare('skills/verify'), undefined);
  assert.deepEqual(calls.sort(), [`deck@${home}`, `diagram-fonts@${home}`, `hwpx@${home}`, 'tlc']);
  await environments.cleanup();
  assert.equal(existsSync(home), false);
});

test('caller-supplied checkers are used as given and nothing is installed', async () => {
  const { calls, installer } = fakeInstaller([], { node: undefined });
  const env = { JSTACK_SPECIALIST_HOME: '/release/home', JSTACK_STATECHART_NODE: '/release/node', TLA2TOOLS: '/release/tla2tools.jar' };
  const environments = suiteEnvironments(['deck', 'statechart'], env, installer);
  assert.equal(environments.home, undefined);
  assert.deepEqual(await environments.prepare('skills/deck'), {});
  assert.deepEqual(await environments.prepare('skills/statechart'), { env: { JSTACK_STATECHART_NODE: '/release/node', TLA2TOOLS: '/release/tla2tools.jar' } });
  await environments.cleanup();
  assert.deepEqual(calls, []);
});

test('a failed install or missing runtime makes the suite unmeasured with its cause', async () => {
  const { installer } = fakeInstaller(['hwpx', 'tlc']);
  const environments = suiteEnvironments(['deck', 'hwpx', 'statechart'], {}, installer);
  assert.deepEqual(await environments.prepare('skills/deck'), { env: { JSTACK_SPECIALIST_HOME: environments.home } });
  assert.match((await environments.prepare('skills/hwpx'))?.unmeasured ?? '', /hwpx optional environment is missing.*hwpx lock hash mismatch/);
  assert.match((await environments.prepare('skills/statechart'))?.unmeasured ?? '', /tla2tools\.jar 1\.7\.4 is missing.*network unreachable/);
  await environments.cleanup();
  for (const [options, cause] of [[{ node: undefined }, /no Node 22\.18\+/], [{ java: false }, /java does not run/]] as const) {
    const missing = suiteEnvironments(['statechart'], { TLA2TOOLS: '/jar' }, fakeInstaller([], options).installer);
    assert.match((await missing.prepare('skills/statechart'))?.unmeasured ?? '', cause);
    await missing.cleanup();
  }
});

test('quick contracts do not prepare statechart, whose upstream tests they omit', async () => {
  const { calls, installer } = fakeInstaller();
  const environments = suiteEnvironments(['statechart', 'diagram'], {}, installer, true);
  assert.deepEqual(environments.owners, ['diagram']);
  assert.equal(await environments.prepare('skills/statechart'), undefined);
  await environments.cleanup();
  assert.deepEqual(calls, [`diagram-fonts@${environments.home}`]);
});

test('a frozen blob is copied into the snapshot, and a stuck git fails the run instead of stalling it', t => {
  const box = mkdtempSync(join(tmpdir(), 'jstack-frozen-blob-test-'));
  // Windows can hold the stopped executable for a moment.
  t.after(() => rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const source = join(box, 'source'), runtime = join(box, 'runtime'), env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  for (const dir of [source, runtime]) { mkdirSync(dir); assert.equal(spawnSync('git', ['init', '-q', dir], { env }).status, 0); }
  writeFileSync(join(source, 'file.txt'), 'frozen body\n');
  const blob = spawnSync('git', ['hash-object', '-w', 'file.txt'], { cwd: source, env, encoding: 'utf8' }).stdout.trim();
  const has = (repo: string, id: string) => spawnSync('git', ['cat-file', '-e', id], { cwd: repo, env }).status === 0;
  assert.equal(has(runtime, blob), false);
  copyFrozenBlob(blob, source, runtime, env);
  assert.equal(has(runtime, blob), true);
  assert.equal(spawnSync('git', ['cat-file', 'blob', blob], { cwd: runtime, env, encoding: 'utf8' }).stdout, 'frozen body\n');
  copyFrozenBlob(blob, source, runtime, env); // already present: nothing to do
  assert.throws(() => copyFrozenBlob('0'.repeat(40), source, runtime, env), /unavailable/);
  // A git that never answers (it waits for input that does not come) is cut off at the deadline.
  const shim = join(box, 'shim'); mkdirSync(shim);
  const stuck: NodeJS.ProcessEnv = { ...env };
  if (process.platform === 'win32') {
    // Windows starts only a real executable by bare name: a copy of Node that waits before it reads its arguments.
    copyFileSync(process.execPath, join(shim, 'git.exe'));
    writeFileSync(join(shim, 'wait.cjs'), 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);\n');
    stuck.NODE_OPTIONS = `--require "${join(shim, 'wait.cjs').replaceAll('\\', '/')}"`;
  } else {
    writeFileSync(join(shim, 'git'), '#!/bin/sh\nsleep 30\n'); chmodSync(join(shim, 'git'), 0o755);
  }
  const pathKey = Object.keys(stuck).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';
  stuck[pathKey] = `${shim}${delimiter}${stuck[pathKey] ?? ''}`;
  const started = Date.now();
  assert.throws(() => copyFrozenBlob(blob, source, runtime, stuck, 300), /timed out after 300 ms/);
  assert.ok(Date.now() - started < 10_000, 'the stuck git is cut off at the deadline, not waited for');
});
