import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readState, recordDecision, resolveStateLocation } from '../../../runtime/project-hooks/index.js';
import { runProjectLane } from './hook-project.js';
import { applicable } from './hook-policies.js';
import type { NormalizedEvent } from './hook-event.js';

const MYPY_ERR = (file: string, line: number, what = 'bad') => `${file}:${line}: error: ${what}  [assignment]`;
interface Fixture { root: string; bin: string; fake: string; env: NodeJS.ProcessEnv; }

/** A configured git project whose type checker is a script printing what the test wrote to `out`. */
function fixture(config = '[tool.mypy]\n', tools: string[] = ['mypy']): Fixture {
    const root = mkdtempSync(join(tmpdir(), 'jstack-typecheck-'));
    const bin = join(root, '..', `${root.split('/').pop()}-bin`), fake = join(root, '..', `${root.split('/').pop()}-fake`);
    mkdirSync(bin); mkdirSync(fake);
    spawnSync('git', ['init', '-q'], { cwd: root });
    writeFileSync(join(root, 'pyproject.toml'), config);
    writeFileSync(join(root, 'a.py'), 'x = 1\n');
    spawnSync('git', ['add', '.'], { cwd: root });
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], { cwd: root });
    writeFileSync(join(fake, 'out'), ''); writeFileSync(join(fake, 'rc'), '0');
    for (const tool of tools) {
        writeFileSync(join(bin, tool), `#!/bin/sh\necho "${tool}" >> "$FAKE/log"\n[ -f "$FAKE/${tool}.broken" ] && { echo "Daemon crashed" >&2; exit 2; }\n[ -f "$FAKE/sleep" ] && sleep "$(cat "$FAKE/sleep")"\n[ -f "$FAKE/touch" ] && echo "# edited" >> "$(cat "$FAKE/touch")"\ncat "$FAKE/out"\nexit "$(cat "$FAKE/rc")"\n`);
        chmodSync(join(bin, tool), 0o755);
    }
    const location = resolveStateLocation(root);
    recordDecision(location, { approval: { provenance: 'explicit-command', choice: 'configured', host: 'claude', recordedAt: new Date().toISOString(), messageRef: 'test' }, expectedRevision: 0 });
    return { root, bin, fake, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE: fake, JSTACK_TYPECHECK_BUDGET_MS: '4000' } };
}
const cleanup = (f: Fixture) => { for (const dir of [f.root, f.bin, f.fake]) rmSync(dir, { recursive: true, force: true }); };
const setOut = (f: Fixture, text: string, rc: number) => { writeFileSync(join(f.fake, 'out'), text); writeFileSync(join(f.fake, 'rc'), String(rc)); };
const runs = (f: Fixture) => existsSync(join(f.fake, 'log')) ? readFileSync(join(f.fake, 'log'), 'utf8').trim().split('\n') : [];
const event = (f: Fixture, phase: 'PreToolUse' | 'PostToolUse', file = 'a.py'): NormalizedEvent =>
    ({ host: 'claude', event: phase, toolName: 'Edit', kind: 'edit', changes: [{ path: join(f.root, file), relative: file, op: 'update' }], cwd: f.root, raw: { session_id: 's' } });
const pre = (f: Fixture, file?: string) => runProjectLane(event(f, 'PreToolUse', file), { ...f.env });
const post = async (f: Fixture, file?: string) => (await runProjectLane(event(f, 'PostToolUse', file), { ...f.env })).filter(v => v.policy === 'project' && v.action !== 'context' && v.action !== 'message');
const posix = process.platform !== 'win32';

test('a Python file edit reaches the lane before the edit, and other files do not', () => {
    const f = fixture();
    try {
        assert.equal(applicable(event(f, 'PreToolUse'), { ...f.env }).some(p => p.id === 'project'), true);
        assert.equal(applicable(event(f, 'PreToolUse', 'a.ts'), { ...f.env }).some(p => p.id === 'project'), false);
    } finally { cleanup(f); }
});

test('only the errors an edit adds are reported; an existing error that moved, or was removed and restored, is not', { skip: !posix }, async () => {
    const f = fixture();
    try {
        setOut(f, MYPY_ERR('old.py', 3), 1);
        assert.deepEqual(await pre(f), []);
        assert.deepEqual(runs(f), ['mypy']);
        setOut(f, MYPY_ERR('old.py', 9), 1);
        assert.deepEqual(await post(f), []);
        setOut(f, `${MYPY_ERR('old.py', 9)}\n${MYPY_ERR('caller.py', 4, 'caller broke')}`, 1);
        const out = await post(f);
        assert.equal(out.length, 1);
        assert.equal(out[0]!.action, 'deny');
        assert.match(out[0]!.text, /1 type error\(s\) that were not there before/);
        assert.match(out[0]!.text, /caller\.py:4: caller broke/);
        assert.doesNotMatch(out[0]!.text, /old\.py/);
        // An error from before the edit that one edit removes and an undo restores is not new.
        setOut(f, '', 0);
        assert.deepEqual(await post(f), []);
        setOut(f, MYPY_ERR('old.py', 3), 1);
        assert.deepEqual(await post(f), []);
    } finally { cleanup(f); }
});

test('the snapshot is taken once per commit; a second edit before the next commit does not run the checker again before the edit', { skip: !posix }, async () => {
    const f = fixture();
    try {
        await pre(f); await pre(f); await pre(f);
        assert.equal(runs(f).length, 1);
        writeFileSync(join(f.root, 'a.py'), 'x = 2\n');
        spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'next'], { cwd: f.root });
        await pre(f);
        assert.equal(runs(f).length, 2, 'a new commit invalidates the snapshot');
        writeFileSync(join(f.root, 'pyproject.toml'), '[tool.mypy]\nstrict = true\n');
        await pre(f);
        assert.equal(runs(f).length, 3, 'a configuration change invalidates the snapshot');
    } finally { cleanup(f); }
});

test('without a snapshot the result is unknown, never a pass, and becomes the baseline', { skip: !posix }, async () => {
    const f = fixture();
    try {
        setOut(f, MYPY_ERR('a.py', 1, 'maybe mine'), 1);
        const first = await post(f);
        assert.equal(first.length, 1);
        assert.equal(first[0]!.action, 'unknown');
        assert.match(first[0]!.text, /no snapshot from before this edit/);
        assert.match(first[0]!.text, /a\.py:1: maybe mine/);
        assert.deepEqual(await post(f), []);
    } finally { cleanup(f); }
});

test('a checker over the budget is unknown, is not retried on every edit, and warns once', { skip: !posix }, async () => {
    const f = fixture();
    try {
        writeFileSync(join(f.fake, 'sleep'), '3');
        f.env.JSTACK_TYPECHECK_BUDGET_MS = '600';
        await pre(f);
        const timedOut = await post(f);
        assert.equal(timedOut[0]?.action, 'unknown');
        assert.match(timedOut[0]!.text, /needs more than|did not finish/);
        const before = runs(f).length;
        assert.deepEqual(await post(f), []);
        assert.equal(runs(f).length, before, 'no run while the project is marked slow');
    } finally { cleanup(f); }
});

test('a plain command slower than the per-edit budget is never run after edits: the snapshot already shows it', { skip: !posix }, async () => {
    const f = fixture();
    try {
        writeFileSync(join(f.fake, 'sleep'), '1');
        f.env.JSTACK_TYPECHECK_BUDGET_MS = '600';
        await pre(f);
        assert.equal(runs(f).length, 1);
        const told = await post(f);
        assert.equal(told[0]?.action, 'unknown');
        assert.match(told[0]!.text, /needs more than/);
        assert.deepEqual(await post(f), []);
        assert.equal(runs(f).length, 1, 'no run of the slow checker after the snapshot');
    } finally { cleanup(f); }
});

test('a first run over the budget with no snapshot is also remembered', { skip: !posix }, async () => {
    const f = fixture();
    try {
        writeFileSync(join(f.fake, 'sleep'), '3');
        f.env.JSTACK_TYPECHECK_BUDGET_MS = '600';
        assert.equal((await post(f))[0]?.action, 'unknown');
        const before = runs(f).length;
        assert.deepEqual(await post(f), []);
        assert.equal(runs(f).length, before);
    } finally { cleanup(f); }
});

test('files edited while the checker ran make the result unknown and it is discarded', { skip: !posix }, async () => {
    const f = fixture();
    try {
        await pre(f);
        writeFileSync(join(f.fake, 'touch'), join(f.root, 'a.py'));
        setOut(f, MYPY_ERR('a.py', 1), 1);
        const out = await post(f);
        assert.equal(out[0]?.action, 'unknown');
        assert.match(out[0]!.text, /changed while the type check ran/);
        rmSync(join(f.fake, 'touch')); setOut(f, '', 0);
        assert.deepEqual(await post(f), [], 'the discarded result left the snapshot unchanged, so a clean state is a pass');
    } finally { cleanup(f); }
});

test('a crash, unreadable output and a missing tool are unknown, never a pass', { skip: !posix }, async () => {
    const f = fixture();
    try {
        await pre(f);
        writeFileSync(join(f.fake, 'mypy.broken'), '');
        const crashed = await post(f);
        assert.equal(crashed[0]?.action, 'unknown');
        assert.match(crashed[0]!.text, /cannot be used after edits/);
        const before = runs(f).length;
        assert.deepEqual(await post(f), [], 'told once, then left alone until the project changes');
        assert.equal(runs(f).length, before);
    } finally { cleanup(f); }
    const garbled = fixture();
    try {
        setOut(garbled, 'garbage that is not a diagnostic', 1);
        const out = await post(garbled);
        assert.equal(out[0]?.action, 'unknown');
        assert.match(out[0]!.text, /cannot be used after edits/);
    } finally { cleanup(garbled); }
    const none = fixture('[tool.mypy]\n', []);
    try {
        none.env.PATH = none.bin;
        const out = await post(none);
        assert.equal(out[0]?.action, 'unknown');
        assert.match(out[0]!.text, /not available/);
    } finally { cleanup(none); }
});

test('a project with only a type checker configured is checked, with pyright JSON, and a moved file keeps its errors', { skip: !posix }, async () => {
    const f = fixture('[tool.pyright]\n', ['pyright']);
    try {
        const json = (file: string, line: number) => JSON.stringify({ generalDiagnostics: [{ file: join(realpathSync(f.root), file), severity: 'error', message: 'bad', range: { start: { line: line - 1 } }, rule: 'reportAssignmentType' }] });
        setOut(f, json('a.py', 2), 1);
        await pre(f);
        setOut(f, json('b.py', 2), 1);
        const moved: NormalizedEvent = { ...event(f, 'PostToolUse'), changes: [{ path: join(f.root, 'a.py'), relative: 'a.py', op: 'move', moveTo: join(f.root, 'b.py') }] };
        const out = (await runProjectLane(moved, { ...f.env })).filter(v => v.policy === 'project' && v.action !== 'context' && v.action !== 'message');
        assert.deepEqual(out, []);
    } finally { cleanup(f); }
});

test('the timing log records the checker mode, time and outcome, and no paths or messages', { skip: !posix }, async () => {
    const f = fixture();
    try {
        setOut(f, MYPY_ERR('secret_module.py', 1, 'secret message'), 1);
        await pre(f);
        await post(f);
        const location = resolveStateLocation(f.root);
        const text = readFileSync(join(dirname(location.file), 'edit-checks.jsonl'), 'utf8');
        const rows = text.trim().split('\n').map(line => JSON.parse(line));
        assert.deepEqual(rows.map(r => r.phase), ['snapshot', 'edit']);
        assert.deepEqual(rows[1].types.map((t: { status: string; mode: string }) => [t.status, t.mode]), [['pass', 'cli']]);
        assert.doesNotMatch(text, /secret|a\.py/);
        assert.equal(readState(location).state.diagnostic, undefined);
    } finally { cleanup(f); }
});

test('creating the project virtual environment, which changes the checker that runs, invalidates the snapshot', { skip: !posix }, async () => {
    const f = fixture();
    try {
        await pre(f);
        assert.equal(runs(f).length, 1);
        mkdirSync(join(f.root, '.venv', 'bin'), { recursive: true });
        for (const tool of ['mypy']) { copyFileSync(join(f.bin, tool), join(f.root, '.venv', 'bin', tool)); chmodSync(join(f.root, '.venv', 'bin', tool), 0o755); }
        await pre(f);
        assert.equal(runs(f).length, 2);
    } finally { cleanup(f); }
});

test('two subprojects edited together keep separate snapshots, and one write never drops the other', { skip: !posix }, async () => {
    const f = fixture('[project]\n');
    try {
        for (const sub of ['one', 'two']) {
            mkdirSync(join(f.root, sub));
            writeFileSync(join(f.root, sub, 'pyproject.toml'), '[tool.mypy]\n');
            writeFileSync(join(f.root, sub, 'm.py'), 'y = 1\n');
        }
        const both: NormalizedEvent = { ...event(f, 'PreToolUse'), changes: ['one/m.py', 'two/m.py'].map(rel => ({ path: join(f.root, rel), relative: rel, op: 'update' as const })) };
        await runProjectLane(both, { ...f.env });
        const location = resolveStateLocation(f.root);
        const store = JSON.parse(readFileSync(join(dirname(location.file), 'type-checks.json'), 'utf8'));
        assert.deepEqual(Object.keys(store.entries).sort(), ['one#mypy#typecheck', 'two#mypy#typecheck']);
        assert.equal(runs(f).length, 2);
    } finally { cleanup(f); }
});

test('a damaged snapshot file is no snapshot: the edit says so instead of passing', { skip: !posix }, async () => {
    const f = fixture();
    try {
        await pre(f);
        const location = resolveStateLocation(f.root);
        writeFileSync(join(dirname(location.file), 'type-checks.json'), '{not json');
        const out = await post(f);
        assert.equal(out[0]?.action, 'unknown');
        assert.match(out[0]!.text, /no snapshot from before this edit/);
    } finally { cleanup(f); }
});
