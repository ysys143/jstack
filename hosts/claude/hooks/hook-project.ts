// Project lane: connect normalized events to runtime/project-hooks state, selection,
// fingerprinting, and planning. Loaded only after the dispatcher's cheap prefilter.
// It never records a project decision, installs tools, formats files, or creates .jstack/.
import { appendFileSync, existsSync, mkdirSync, realpathSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
    HOOK_CONTEXT_ENV, computeFingerprint, diagnosticReuse, effectiveState, fileProjectView, installHint, planActions,
    readState, recordDiagnostic, relevantConfigPaths, resolveRepositoryLocation, resolveTool, resolveStateLocation, retryAllowed, selectCheckers,
    PROJECT_CONFIG_PATH, readProjectConfig, withProjectVenv, checkablePaths, type EffectiveState, type Fingerprint, type Plan, type PlanChange, type PlanInput, type ProjectConfigApproval, type ProjectView, type RetryTrigger, type Selection, type StateLocation,
} from '../../../runtime/project-hooks/index.js';
import { adviceContext, adviceNotice, lintAdvice, unseenAdvice } from '../../../runtime/project-hooks/advice.js';
import { captureSnapshot, checkAfterEdit, typeCheckBudgetMs, type TypeContext, type TypeLogEntry } from './hook-typecheck.js';
import type { ChangedPath, NormalizedEvent } from './hook-event.js';
import type { Verdict } from './hook-output.js';
const POLICY = 'project';
const CHECK_TIMEOUT_MS = 60000;
/** The native call also expands Windows 8.3 names, which Git's long root path never uses. */
const canonical = (path: string) => realpathSync.native(path);
/** Root-relative forward-slash path, or undefined when the path lies outside the root. */
export function rootRelative(root: string, file: string): string | undefined {
    let real = file;
    try {
        real = canonical(file);
    }
    catch {
        try {
            real = join(canonical(dirname(file)), basename(file));
        }
        catch { /* keep the lexical path */ }
    }
    let base = root;
    try {
        base = canonical(root);
    }
    catch { /* keep the given root */ }
    const rel = relative(base, real);
    if (!rel || rel.startsWith('..') || isAbsolute(rel))
        return;
    return rel.split(sep).join('/');
}
/** Convert dispatcher changes to plan changes relative to the project root. */
export function planChanges(root: string, changes: readonly ChangedPath[]): { changes: PlanChange[]; outside: string[] } {
    const out: PlanChange[] = [], outside: string[] = [];
    for (const change of changes) {
        const rel = rootRelative(root, change.path);
        const moveToRelative = change.moveTo ? rootRelative(root, change.moveTo) : undefined;
        if (rel === undefined && moveToRelative === undefined) {
            outside.push(change.relative);
            continue;
        }
        // A move out of or into the project is still a change the project must see.
        if (rel === undefined)
            out.push({ relative: moveToRelative!, op: 'add' });
        else
            out.push({ relative: rel, op: change.op, ...(change.op === 'move' && moveToRelative !== undefined ? { moveToRelative } : {}) });
    }
    return { changes: out, outside };
}
/** Staged changes for a commit, from `git diff --cached --name-status -z`. `-a` adds tracked worktree changes. */
export function stagedChanges(root: string, command: string): { changes: PlanChange[]; uncertain?: string } {
    const git = (args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 10000, windowsHide: true });
    const lists = [git(['diff', '--cached', '--name-status', '-z', '-M'])];
    if (/\bgit\s+commit\b[^|;&]*\s(?:-a\b|--all\b|-[A-Za-z]*a[A-Za-z]*\b)/.test(command))
        lists.push(git(['diff', '--name-status', '-z', '-M']));
    const changes: PlanChange[] = [];
    for (const result of lists) {
        if (result.status !== 0)
            return { changes, uncertain: 'could not list staged changes with git' };
        const fields = result.stdout.split('\0');
        for (let i = 0; i < fields.length - 1;) {
            const status = fields[i++] ?? '';
            if (/^[RC]/.test(status)) {
                const from = fields[i++] ?? '', to = fields[i++] ?? '';
                changes.push(status.startsWith('R') ? { relative: from, op: 'move', moveToRelative: to } : { relative: to, op: 'add' });
            }
            else {
                const file = fields[i++] ?? '';
                changes.push({ relative: file, op: status === 'D' ? 'delete' : status === 'A' ? 'add' : 'update' });
            }
        }
    }
    return { changes };
}
function pluginVersion(env: NodeJS.ProcessEnv, host: NormalizedEvent['host']): { version: string; manifest?: string } {
    const root = host === 'agy' ? env.JSTACK_AGY_PLUGIN_ROOT : env.CLAUDE_PLUGIN_ROOT || env.PLUGIN_ROOT;
    if (!root)
        return { version: 'unknown' };
    const hookManifest = host === 'agy' ? join(root, 'hooks.json') : join(root, 'hooks', host === 'devin' ? 'devin-hooks.json' : 'hooks.json');
    const manifests = host === 'agy' ? ['.antigravity-plugin/plugin.json'] : host === 'devin' ? ['.devin-plugin/plugin.json'] : ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json'];
    for (const file of manifests) {
        try {
            const version = JSON.parse(readFileSync(join(root, file), 'utf8')).version;
            if (typeof version === 'string')
                return { version, manifest: hookManifest };
        }
        catch { /* try the next manifest */ }
    }
    return { version: 'unknown', manifest: hookManifest };
}
export { withProjectVenv };
/**
 * A checker that could not run. `.jstack/project.json` can make this block the commit
 * (`unavailable: deny`); by default it stays an unknown result, never a pass.
 */
function notRun(action: Selection, why: string): Verdict {
    if (action.unavailable === 'deny')
        return { action: 'deny', policy: POLICY, text: `[FAIL] ${action.id}: ${why}; .jstack/project.json sets unavailable to deny` };
    return { action: 'unknown', policy: POLICY, text: `${action.id}: ${why}; ${action.kind} result is unknown` };
}
export function runSelection(root: string, action: Selection, baseEnv: NodeJS.ProcessEnv): Verdict | undefined {
    const env = withProjectVenv(root, action, baseEnv);
    const tool = resolveTool(root, action, env);
    if (!tool && action.fallback) {
        const note = `${action.id}: ${action.tool} is not available; ran ${action.fallback.argv.join(' ')} instead, so the project's ${action.checker} rules were not checked`;
        const other = runSelection(root, { ...action, ...action.fallback, fallback: undefined }, env);
        if (action.unavailable === 'deny')
            return { action: 'deny', policy: POLICY, text: `[FAIL] ${note}; .jstack/project.json sets unavailable to deny${other ? `\n${other.text}` : ''}` };
        return other ? { ...other, text: `${note}\n${other.text}` } : { action: 'unknown', policy: POLICY, text: note };
    }
    if (!tool)
        return notRun(action, `${action.tool} is not available (${installHint(action)})`);
    const [command, ...args] = action.argv;
    const executable = command === action.tool ? tool : command;
    if (!executable)
        return { action: 'unknown', policy: POLICY, text: `${action.id}: empty command` };
    const timeout = action.timeoutMs ?? CHECK_TIMEOUT_MS;
    const result = spawnSync(executable, args, { cwd: action.subproject ? join(root, action.subproject) : root, encoding: 'utf8', timeout, windowsHide: true, env });
    if (result.error)
        return (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT'
            ? notRun(action, `timed out after ${Math.round(timeout / 1000)} s`)
            : { action: 'unknown', policy: POLICY, text: `${action.id}: ${result.error.message}; result is unknown` };
    if (result.status === 0)
        return;
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().slice(0, 1500);
    return { action: 'deny', policy: POLICY, text: `[FAIL] ${action.id} (${action.argv.join(' ')}) exited ${result.status}\n${output}` };
}
export interface LaneDeps {
    resolveLocation?: (cwd: string) => StateLocation;
    /** The clone's repository-scope state. Not consulted when only `resolveLocation` is replaced. */
    resolveRepository?: (cwd: string) => StateLocation | undefined;
    /** Replace checker execution in tests. */
    runAction?: (root: string, action: Selection, env: NodeJS.ProcessEnv) => Verdict | undefined;
}
/** The worktree's own state plus the decision in force (its own, else the repository scope's). */
function laneState(cwd: string, deps: LaneDeps): EffectiveState {
    const location = (deps.resolveLocation ?? resolveStateLocation)(cwd);
    const repository = deps.resolveRepository ?? (deps.resolveLocation ? undefined : resolveRepositoryLocation);
    return effectiveState(location, readState(location), repository?.(cwd));
}
/**
 * Declared checks run repository-supplied commands, so they run only while
 * `.jstack/project.json` is the content the user approved with `configured`.
 */
function gateDeclared(plan: Plan, approved: string | undefined, reported: boolean): Plan {
    if (plan.gate !== 'run')
        return plan;
    const blocked = plan.actions.filter(a => a.declared && a.declared.digest !== approved);
    if (!blocked.length)
        return plan;
    const why = approved ? 'changed since it was approved' : 'has not been approved';
    return { ...plan, actions: plan.actions.filter(a => !blocked.includes(a)),
        unknowns: reported ? plan.unknowns : [...plan.unknowns, ...blocked.map(a => `${a.id}: .jstack/project.json ${why}; its declared check did not run. Approve it with the project-checks command (configured)`)] };
}
/**
 * At a commit, an approved `.jstack/project.json` that was changed, broken or deleted is itself a
 * finding, whatever was staged: a removed check leaves nothing in the plan to report. The approved
 * policy decides how it is judged, so the edited file cannot relax its own enforcement.
 */
function approvalDrift(approval: ProjectConfigApproval | undefined, view: ProjectView): Verdict | undefined {
    if (!approval)
        return;
    const current = readProjectConfig(view);
    if (current.status !== 'absent' && current.digest === approval.digest)
        return;
    const what = current.status === 'absent' ? 'was approved but is missing' : 'changed since it was approved';
    const checks = approval.checks?.length ? `; approved checks that did not run: ${approval.checks.join(', ')}` : '';
    const fix = 'Restore the approved content, or have the user approve the current state with the project-checks command (configured)';
    const text = `${PROJECT_CONFIG_PATH} ${what}${checks}. ${fix}`;
    return approval.unavailable === 'deny' ? { action: 'deny', policy: POLICY, text: `[FAIL] ${text}` } : { action: 'unknown', policy: POLICY, text };
}
/** Before an edit: take the type-check snapshot the edit will be compared with. Always silent. */
function snapshotBeforeEdit(event: NormalizedEvent, env: NodeJS.ProcessEnv, deps: LaneDeps): Verdict[] {
    const { location, effective } = laneState(event.cwd, deps);
    if (effective.status !== 'ok' || effective.state.decision !== 'configured')
        return [];
    const changes = planChanges(location.root, event.changes).changes;
    const view = fileProjectView(location.root);
    const typed = selectCheckers(checkablePaths(changes).paths, view, { afterEdit: true }).selections.filter(s => s.incremental);
    if (!typed.length)
        return [];
    const ctx: TypeContext = { location, changes, budgetMs: typeCheckBudgetMs(env), log: [] };
    const started = Date.now();
    for (const action of typed)
        captureSnapshot(location.root, action, withProjectVenv(location.root, action, env), ctx);
    logEditCheck(location, 'snapshot', typed, [], ctx.log, Date.now() - started);
    return [];
}
export async function runProjectLane(event: NormalizedEvent, env: NodeJS.ProcessEnv = process.env, deps: LaneDeps = {}): Promise<Verdict[]> {
    // Decision writers refuse to run under this marker; the hook only reads and asks.
    env[HOOK_CONTEXT_ENV] = '1';
    if (event.event === 'PreToolUse' && event.kind === 'edit')
        return snapshotBeforeEdit(event, env, deps);
    const { location, read, effective, source } = laneState(event.cwd, deps);
    const trigger: RetryTrigger = event.event === 'PreToolUse' ? 'commit' : 'edit';
    let changes: PlanChange[], uncertain = event.uncertain;
    if (trigger === 'commit') {
        const staged = stagedChanges(location.root, event.command ?? '');
        changes = staged.changes;
        uncertain ??= staged.uncertain;
    }
    else
        changes = planChanges(location.root, event.changes).changes;
    const view = fileProjectView(location.root);
    // Inheriting the repository-scope decision is not an unknown check result: status reports it, verdicts do not.
    const explanation = source === 'repository' ? undefined : effective.explanation;
    const base: PlanInput = { trigger, state: { decision: effective.state.decision, status: effective.status, ...(explanation ? { explanation } : {}) }, changes, uncertain: !!uncertain, view };
    const approval = effective.status === 'ok' && effective.state.decision === 'configured' ? effective.state.projectConfig : undefined;
    const approved = approval?.digest;
    const drift = trigger === 'commit' ? approvalDrift(approval, view) : undefined;
    // An unapproved file may ask for more than the approved one, never for less.
    const strict = (p: Plan): Plan => approval?.unavailable === 'deny' ? { ...p, actions: p.actions.map(a => ({ ...a, unavailable: 'deny' as const })) } : p;
    const gated = (input: PlanInput) => strict(gateDeclared(planActions(input), approved, !!drift));
    let plan: Plan = gated(base);
    let fingerprint: Fingerprint | undefined;
    if (plan.gate === 'run' && !plan.oneOff && !plan.afterEdit) {
        // Hash only after the plan says checks are due in a configured project.
        const { version, manifest } = pluginVersion(env, event.host);
        const selection = selectCheckers(checkablePaths(changes).paths, view);
        fingerprint = computeFingerprint({ root: location.root, host: event.host, jstackVersion: version, hookManifest: manifest, tools: plan.actions.map(a => a.tool), configFiles: relevantConfigPaths(selection, view), env });
        plan = gated({ ...base, reuse: diagnosticReuse(read.state, fingerprint), retryAllowed: retryAllowed(read.state.diagnostic, trigger, fingerprint) });
    }
    const started = Date.now();
    const typeCtx: TypeContext = { location, changes, budgetMs: typeCheckBudgetMs(env), log: [] };
    const findings = [...(drift ? [drift] : []), ...verdicts(plan, location.root, env, deps, typeCtx)];
    if (plan.afterEdit)
        logEditCheck(location, 'edit', plan.actions, findings, typeCtx.log, Date.now() - started);
    // A pass describes completed checks, never mere checker availability. Record only
    // after every selected action has returned; an unknown or a gap is incomplete.
    if (plan.diagnose && fingerprint) {
        const status = findings.some(v => v.action === 'deny') ? 'fail'
            : findings.some(v => v.action === 'unknown' || v.action === 'context') ? 'incomplete' : 'pass';
        try {
            recordDiagnostic(location, { status, fingerprint, summary: `selected checks ${status}`, expectedRevision: read.status === 'ok' ? read.state.revision : 0 });
        }
        catch (error) {
            findings.push({ action: 'unknown', policy: POLICY, text: `project diagnostic could not be recorded (${(error as Error).message})` });
        }
    }
    // After the diagnostic status: a recommendation is not an incomplete check.
    findings.push(...recommendations(event, location, base, (read.state.advice ?? effective.state.advice)?.off === true));
    return findings;
}
const EDIT_LOG_LIMIT = 256 * 1024;
/**
 * One line per after-edit check beside the decision state: when, how long, which checkers,
 * the outcome. No paths, code or messages. Kept small so it can be compared before and after.
 */
function logEditCheck(location: StateLocation, phase: 'edit' | 'snapshot', actions: readonly Selection[], findings: Verdict[], types: TypeLogEntry[], ms: number): void {
    const file = join(dirname(location.file), 'edit-checks.jsonl');
    const status = findings.some(v => v.action === 'deny') ? 'fail' : findings.some(v => v.action === 'unknown') ? 'error' : 'pass';
    try {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        if (existsSync(file) && statSync(file).size > EDIT_LOG_LIMIT) {
            const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
            writeFileSync(file, lines.slice(Math.floor(lines.length / 2)).join('\n') + '\n', { mode: 0o600 });
        }
        appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), phase, ms, checkers: actions.map(a => a.id), status, ...(types.length ? { types } : {}) }) + '\n', { mode: 0o600 });
    }
    catch { /* a log failure never changes the check result */ }
}
/** Identifies one host session so the recommendation appears once in it; a day when the host names none. */
function sessionKey(event: NormalizedEvent): string {
    const raw = event.raw as Record<string, unknown> | undefined;
    const id = [raw?.session_id, raw?.sessionId, raw?.conversationId].find(v => typeof v === 'string' && v);
    return typeof id === 'string' ? id : new Date().toISOString().slice(0, 10);
}
function recommendations(event: NormalizedEvent, location: StateLocation, input: PlanInput, off: boolean): Verdict[] {
    // An advice failure must not take the check verdicts of this event down with it.
    try {
        return adviceVerdicts(event, location, input, off);
    }
    catch {
        return [];
    }
}
function adviceVerdicts(event: NormalizedEvent, location: StateLocation, input: PlanInput, off: boolean): Verdict[] {
    // Only Git projects are asked. Antigravity drops PostToolUse output, so wait for the commit there.
    if (off || location.kind !== 'git' || (event.host === 'agy' && event.event === 'PostToolUse'))
        return [];
    // A damaged state file may hide a configured project: still ask for missing rules, not for turning checks on.
    const { status } = input.state;
    const decision = status === 'ok' ? input.state.decision : status === 'missing' ? 'undecided' : 'configured';
    const advice = unseenAdvice(location, sessionKey(event), lintAdvice(checkablePaths(input.changes).paths, decision, input.view));
    if (!advice.length)
        return [];
    return [{ action: 'context', policy: POLICY, text: adviceContext(advice, status !== 'ok' && status !== 'missing') }, { action: 'message', policy: POLICY, text: adviceNotice(advice) }];
}
function verdicts(plan: Plan, root: string, env: NodeJS.ProcessEnv, deps: LaneDeps, typeCtx: TypeContext): Verdict[] {
    const out: Verdict[] = [];
    if (plan.gate === 'run') {
        const run = deps.runAction ?? ((r: string, a: Selection, e: NodeJS.ProcessEnv) => a.incremental ? checkAfterEdit(r, a, withProjectVenv(r, a, e), typeCtx) : runSelection(r, a, e));
        for (const action of plan.actions) {
            const verdict = run(root, action, env);
            if (verdict)
                out.push(verdict);
        }
    }
    // A deferred plan, and a project whose checks are off, stay quiet unless they have something the model must not mistake for a pass.
    const reportable = plan.gate === 'run' || (plan.gate === 'skip' && plan.unknowns.length > 0);
    if (!reportable)
        return out;
    const offered = new Set(plan.offers.map(offer => offer.message));
    for (const text of plan.unknowns)
        if (!offered.has(text))
            out.push({ action: 'unknown', policy: POLICY, text });
    for (const offer of plan.offers)
        out.push({ action: 'context', policy: POLICY, text: `[UNKNOWN] ${offer.message}. Setup offer: needs separate user authorization; nothing was created.` });
    return out;
}
