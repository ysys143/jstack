// Type checks right after an edit. The project's own type checker reads the whole project, so
// its result is compared with a snapshot taken before the edit instead of being reported whole:
// what the edit broke is reported, what was already broken is not repeated.
//
// Nothing here is a pass unless the checker finished: a missing tool, a timeout, a result for
// files that changed while it ran, or an output that could not be read is "unknown".
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import {
    computeFingerprint, diffAgainst, parseDiagnostics, relevantConfigPaths, remapFiles, resolveExecutable, toCounts, describeDiagnostic,
    type Counts, type PlanChange, type Selection, type StateLocation, type TypeCheckerName, type TypeDiagnostic,
} from '../../../runtime/project-hooks/index.js';
import type { Verdict } from './hook-output.js';

const POLICY = 'project';
/** Measured on real projects: ty 0.07-0.5 s, the mypy daemon 0.6-2.5 s, Pyright 2-33 s per run. */
export const DEFAULT_TYPECHECK_BUDGET_MS = 5000;
/** The one-time snapshot before the first edit may take this many times the per-edit budget. */
const SNAPSHOT_BUDGET_FACTOR = 4;
const MAX_REPORTED = 10;
const MAX_SNAPSHOT_KEYS = 20000;
/** How long a checker that outran the budget, or whose result could not be read, is left alone. */
const SLOW_RETRY_MS = 24 * 60 * 60 * 1000;
const UNUSABLE_RETRY_MS = 30 * 60 * 1000;

export function typeCheckBudgetMs(env: NodeJS.ProcessEnv): number {
    const value = Number(env.JSTACK_TYPECHECK_BUDGET_MS);
    return Number.isFinite(value) && value >= 500 ? Math.floor(value) : DEFAULT_TYPECHECK_BUDGET_MS;
}

export type TypeLogStatus = 'pass' | 'new' | 'baseline' | 'unknown' | 'too-slow' | 'stale' | 'skipped' | 'captured';
export interface TypeLogEntry { id: string; mode: 'cli' | 'none'; ms: number; status: TypeLogStatus; }
export interface TypeContext {
    location: StateLocation;
    /** Changes of this edit, root-relative. */
    changes: readonly PlanChange[];
    budgetMs: number;
    /** Outcome per selection, for the timing log (no paths, no messages). */
    log: TypeLogEntry[];
}

interface Entry { head: string; config: string; status: 'ok' | 'too-slow' | 'unusable'; counts: Counts; ms: number; at: string; mode: 'cli'; noticed?: boolean; reason?: string; }
interface Store { version: 1; entries: Record<string, Entry>; }
const storeFile = (location: StateLocation) => join(dirname(location.file), 'type-checks.json');

function readStore(location: StateLocation): Store {
    try {
        const data = JSON.parse(readFileSync(storeFile(location), 'utf8'));
        if (data?.version === 1 && data.entries && typeof data.entries === 'object') return data as Store;
    }
    catch { /* a missing or damaged snapshot is no snapshot */ }
    return { version: 1, entries: {} };
}
function writeEntry(location: StateLocation, id: string, entry: Entry): void {
    // Re-read just before writing so entries of other selections written meanwhile are kept.
    const store = readStore(location);
    store.entries[id] = entry;
    const file = storeFile(location), tmp = `${file}.${process.pid}.tmp`;
    try {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        writeFileSync(tmp, JSON.stringify(store), { mode: 0o600 });
        renameSync(tmp, file);
    }
    catch { /* without a snapshot the next edit reports it as missing */ }
}

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
function headOf(root: string): string {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 5000, windowsHide: true });
    return r.status === 0 ? r.stdout.trim() : '';
}
const isPython = (rel: string) => /\.pyi?$/i.test(rel);
function contentsOf(root: string, changes: readonly PlanChange[]): string {
    const files = new Set<string>();
    for (const c of changes) { files.add(c.relative); if (c.moveToRelative) files.add(c.moveToRelative); }
    return sha([...files].filter(isPython).sort().map(rel => {
        try { return `${rel}\0${sha(readFileSync(join(root, rel), 'utf8'))}`; } catch { return `${rel}\0absent`; }
    }).join('\n'));
}
/** Moves inside the checked directory, relative to it. */
function moveMap(action: Selection, changes: readonly PlanChange[]): Map<string, string> {
    const prefix = action.subproject ? `${action.subproject}/` : '';
    const out = new Map<string, string>();
    for (const c of changes) {
        if (c.op !== 'move' || !c.moveToRelative || !isPython(c.relative)) continue;
        if (c.relative.startsWith(prefix) && c.moveToRelative.startsWith(prefix)) out.set(c.relative.slice(prefix.length), c.moveToRelative.slice(prefix.length));
    }
    return out;
}
/** Identity of what the snapshot was taken with: configuration, locks and the checker binary. */
function configOf(root: string, action: Selection, env: NodeJS.ProcessEnv): string {
    const files = relevantConfigPaths({ selections: [action], gaps: [], ignored: [] }, { exists: rel => existsSync(join(root, rel)), read: () => undefined });
    return computeFingerprint({ root, host: `type-check ${action.argv.join(' ')}`, jstackVersion: '1', tools: [action.tool, ...(action.fallback ? [action.fallback.tool] : [])], configFiles: files, env }).digest;
}

type Executed =
    | { kind: 'done'; diagnostics: TypeDiagnostic[]; mode: 'cli'; ms: number }
    | { kind: 'timeout'; mode: 'cli'; ms: number }
    | { kind: 'missing' }
    | { kind: 'unreadable'; reason: string; mode: 'cli'; ms: number };

/** Run the checker once inside the budget. */
function execute(root: string, action: Selection, env: NodeJS.ProcessEnv, budgetMs: number): Executed {
    const attempts = [{ tool: action.tool, argv: action.argv }, ...(action.fallback ? [action.fallback] : [])];
    const started = Date.now();
    let reason = '', ran = false;
    const mode = 'cli' as const;
    for (const attempt of attempts) {
        const executable = resolveExecutable(attempt.tool, env);
        if (!executable) continue;
        ran = true;
        const remaining = budgetMs - (Date.now() - started);
        if (remaining <= 0) return { kind: 'timeout', mode, ms: Date.now() - started };
        const [, ...args] = attempt.argv;
        const result = spawnSync(executable, args, { cwd: action.subproject ? join(root, action.subproject) : root, encoding: 'utf8', timeout: remaining, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env });
        const ms = Date.now() - started;
        if (result.error) {
            if ((result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') return { kind: 'timeout', mode, ms };
            reason = result.error.message;
            continue;
        }
        const dir = action.subproject ? join(root, action.subproject) : root;
        let real = dir;
        try { real = realpathSync(dir); } catch { /* keep the lexical path */ }
        const parsed = parseDiagnostics(action.checker as TypeCheckerName, result.status, result.stdout ?? '', result.stderr ?? '', [dir, real]);
        if (parsed.ok) return { kind: 'done', diagnostics: parsed.diagnostics, mode, ms };
        reason = parsed.reason;
    }
    return ran ? { kind: 'unreadable', reason, mode, ms: Date.now() - started } : { kind: 'missing' };
}

/** What a stored entry allows now: use its snapshot, leave the checker alone, or start over. */
function standing(entry: Entry | undefined, head: string, config: string): 'ok' | 'skip' | 'none' {
    if (!entry || entry.config !== config) return 'none';
    const age = Date.now() - Date.parse(entry.at);
    if (entry.status === 'ok') return entry.head === head ? 'ok' : 'none';
    if (entry.status === 'too-slow') return age < SLOW_RETRY_MS ? 'skip' : 'none';
    return entry.head === head && age < UNUSABLE_RETRY_MS ? 'skip' : 'none';
}
const skipNotice = (id: string, checker: string, entry: Entry, budget: string) => entry.status === 'unusable'
    ? `${id}: the ${checker} result cannot be used after edits (${entry.reason}); it is not run after edits again until the project changes. The commit boundary runs the full check.`
    : `${id}: ${checker} needs more than ${budget} per run on this project, so it is not run after edits; its result for an edit is unknown, not a pass. The commit boundary runs the full check.`;
const unknown = (text: string): Verdict => ({ action: 'unknown', policy: POLICY, text });

/**
 * Before an edit: take the snapshot the edit will be compared with, once per commit and
 * configuration. Silent; a failure leaves the snapshot missing and the edit's own check says so.
 */
export function captureSnapshot(root: string, action: Selection, env: NodeJS.ProcessEnv, ctx: TypeContext): void {
    const head = headOf(root), config = configOf(root, action, env);
    const existing = readStore(ctx.location).entries[action.id];
    if (standing(existing, head, config) !== 'none') { ctx.log.push({ id: action.id, mode: existing!.mode, ms: 0, status: 'skipped' }); return; }
    const run = execute(root, action, env, ctx.budgetMs * SNAPSHOT_BUDGET_FACTOR);
    const at = new Date().toISOString();
    if (run.kind === 'done') {
        const counts = toCounts(run.diagnostics);
        // The command takes about as long on every edit: do not make each edit wait for it.
        if (run.ms > ctx.budgetMs) {
            writeEntry(ctx.location, action.id, { head, config, status: 'too-slow', counts: {}, ms: run.ms, at, mode: run.mode });
            ctx.log.push({ id: action.id, mode: run.mode, ms: run.ms, status: 'too-slow' });
        }
        else if (Object.keys(counts).length > MAX_SNAPSHOT_KEYS) ctx.log.push({ id: action.id, mode: run.mode, ms: run.ms, status: 'unknown' });
        else {
            writeEntry(ctx.location, action.id, { head, config, status: 'ok', counts, ms: run.ms, at, mode: run.mode });
            ctx.log.push({ id: action.id, mode: run.mode, ms: run.ms, status: 'captured' });
        }
    }
    else if (run.kind === 'timeout') {
        writeEntry(ctx.location, action.id, { head, config, status: 'too-slow', counts: {}, ms: run.ms, at, mode: run.mode });
        ctx.log.push({ id: action.id, mode: run.mode, ms: run.ms, status: 'too-slow' });
    }
    else if (run.kind === 'unreadable') {
        writeEntry(ctx.location, action.id, { head, config, status: 'unusable', counts: {}, ms: run.ms, at, mode: run.mode, reason: run.reason });
        ctx.log.push({ id: action.id, mode: run.mode, ms: run.ms, status: 'unknown' });
    }
    else ctx.log.push({ id: action.id, mode: 'none', ms: 0, status: 'unknown' });
}

/** After an edit: report the type errors this edit added. Nothing is returned for a clean, completed check. */
export function checkAfterEdit(root: string, action: Selection, env: NodeJS.ProcessEnv, ctx: TypeContext): Verdict | undefined {
    const id = action.id;
    const head = headOf(root), config = configOf(root, action, env);
    const found = readStore(ctx.location).entries[id];
    const state = standing(found, head, config);
    const entry = state === 'ok' ? found : undefined;
    const budget = `${Math.round(ctx.budgetMs / 1000)} s`;
    if (state === 'skip' && found) {
        ctx.log.push({ id, mode: found.mode, ms: 0, status: 'skipped' });
        if (found.noticed) return;
        writeEntry(ctx.location, id, { ...found, noticed: true });
        return unknown(skipNotice(id, action.checker, found, budget));
    }
    const before = contentsOf(root, ctx.changes);
    const run = execute(root, action, env, ctx.budgetMs);
    if (run.kind === 'missing') {
        ctx.log.push({ id, mode: 'none', ms: 0, status: 'unknown' });
        return unknown(`${id}: ${action.tool} is not available; the type check after this edit is unknown`);
    }
    if (run.kind === 'timeout') {
        ctx.log.push({ id, mode: run.mode, ms: run.ms, status: 'too-slow' });
        writeEntry(ctx.location, id, { head, config, status: 'too-slow', counts: {}, ms: run.ms, at: new Date().toISOString(), mode: run.mode, noticed: true });
        return unknown(`${id}: ${action.checker} did not finish within ${budget}; the type check for this edit is unknown, not a pass. It is not run after edits again until the project changes; the commit boundary runs the full check.`);
    }
    if (run.kind === 'unreadable') {
        ctx.log.push({ id, mode: run.mode, ms: run.ms, status: 'unknown' });
        const entry = { head, config, status: 'unusable' as const, counts: {}, ms: run.ms, at: new Date().toISOString(), mode: run.mode, noticed: true, reason: run.reason };
        writeEntry(ctx.location, id, entry);
        return unknown(skipNotice(id, action.checker, entry, budget));
    }
    // The files changed while the checker ran: its result describes neither version.
    if (contentsOf(root, ctx.changes) !== before) {
        ctx.log.push({ id, mode: run.mode, ms: run.ms, status: 'stale' });
        return unknown(`${id}: the edited files changed while the type check ran; its result was discarded and is unknown`);
    }
    const at = new Date().toISOString();
    if (!entry) {
        // No snapshot from before the edit: nothing to compare with, so this cannot tell old errors from new.
        const counts = toCounts(run.diagnostics);
        if (Object.keys(counts).length <= MAX_SNAPSHOT_KEYS) writeEntry(ctx.location, id, { head, config, status: 'ok', counts, ms: run.ms, at, mode: run.mode });
        ctx.log.push({ id, mode: run.mode, ms: run.ms, status: 'baseline' });
        const edited = new Set(ctx.changes.flatMap(c => [c.relative, ...(c.moveToRelative ? [c.moveToRelative] : [])]));
        const prefix = action.subproject ? `${action.subproject}/` : '';
        const near = run.diagnostics.filter(d => edited.has(`${prefix}${d.file}`));
        const listed = near.slice(0, 5).map(d => `  ${describeDiagnostic(d)}`).join('\n');
        return unknown(`${id}: no snapshot from before this edit, so ${run.diagnostics.length} existing type error(s) were recorded as the baseline and cannot be told apart from new ones.${near.length ? `\nErrors in the edited files (new or old):\n${listed}${near.length > 5 ? `\n  ... and ${near.length - 5} more` : ''}` : ''}`);
    }
    const diff = diffAgainst(remapFiles(entry.counts, moveMap(action, ctx.changes)), run.diagnostics);
    if (!diff.fresh.length) { ctx.log.push({ id, mode: run.mode, ms: run.ms, status: 'pass' }); return; }
    ctx.log.push({ id, mode: run.mode, ms: run.ms, status: 'new' });
    const shown = diff.fresh.slice(0, MAX_REPORTED).map(d => `  ${describeDiagnostic(d)}`).join('\n');
    const more = diff.fresh.length > MAX_REPORTED ? `\n  ... and ${diff.fresh.length - MAX_REPORTED} more` : '';
    return { action: 'deny', policy: POLICY, text: `[FAIL] ${id} (${action.checker}) found ${diff.fresh.length} type error(s) that were not there before this edit, in the edited files or in code that uses them. Errors that already existed are not repeated; the commit boundary runs the full check.\n${shown}${more}` };
}
