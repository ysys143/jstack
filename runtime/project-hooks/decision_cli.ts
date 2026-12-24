/** User-invoked project-check decision command. Hooks cannot record a choice. */
import { spawnSync } from 'node:child_process';
import { isMain } from '../entry.js';
import { effectiveState, readState, recordAdvice, recordDecision, reopenDecision, resolveRepositoryLocation, resolveStateLocation, type Choice, type Host, type ProjectConfigApproval, type StateLocation } from './state.js';
import { recommendProjectChecks } from './recommend.js';
import { fileProjectView } from './view.js';
import { PROJECT_CONFIG_PATH, approvalOf, readProjectConfig } from './project_config.js';
import { selectCheckers, type Selection } from './select.js';
import { installHint, selectionExecutable } from './exec.js';

export const HELP = `Usage: jst project-hooks status [--checks] [--cwd DIR]
       jst project-hooks recommend [--path RELATIVE_FILE ...] [--cwd DIR]
       jst project-hooks choose configured|without-setup --message-ref REF [--scope worktree|repository] [--cwd DIR] [--host claude|codex|agy|devin]
       jst project-hooks reopen --message-ref REF [--scope worktree|repository] [--cwd DIR] [--host claude|codex|agy|devin]
       jst project-hooks advice off|on --message-ref REF [--cwd DIR] [--host claude|codex|agy|devin]

Only use choose, reopen, or advice for an actual user-invoked command or an explicit user answer.
REF identifies that invocation or answer; it is not inferred from project files.
The command records a decision in the worktree Git directory or user-local state cache.
--scope repository records it in the clone's common Git directory instead: every linked
worktree of this clone without a decision of its own follows it. It stays local to this clone.
configured also approves the current .jstack/project.json, when present; its declared checks
run only while the file keeps the approved content. A commit after the file was changed or
deleted reports it, and is blocked when the approved file set unavailable to deny.
status --checks lists, for the tracked files, which checks run after an edit and at a commit,
and whether each checker can be found.
advice turns only the lint recommendation off or on; project checks stay as chosen.
It never creates a repository .jstack/ directory, installs tools, or changes hook trust.
`;

export type Scope = 'worktree' | 'repository';
export interface ParsedArguments { action: 'status' | 'recommend' | 'choose' | 'reopen' | 'advice'; choice?: Choice; adviceOff?: boolean; cwd: string; host: Host; messageRef?: string; paths: string[]; scope: Scope; checks: boolean; }
export function parseArguments(argv: readonly string[], currentCwd = process.cwd()): ParsedArguments {
  const [action, ...rest] = argv;
  if (action !== 'status' && action !== 'recommend' && action !== 'choose' && action !== 'reopen' && action !== 'advice') throw new Error('expected status, recommend, choose, reopen, or advice');
  let choice: Choice | undefined;
  if (action === 'choose') {
    const value = rest.shift();
    if (value !== 'configured' && value !== 'without-setup') throw new Error('choose requires configured or without-setup');
    choice = value;
  }
  let adviceOff: boolean | undefined;
  if (action === 'advice') {
    const value = rest.shift();
    if (value !== 'off' && value !== 'on') throw new Error('advice requires off or on');
    adviceOff = value === 'off';
  }
  const values = new Map<string, string>();
  const paths: string[] = [];
  let checks = false;
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i]!;
    if (flag === '--path' && action === 'recommend' && rest[i + 1] && !rest[i + 1]!.startsWith('--')) { paths.push(rest[++i]!); continue; }
    if (flag === '--checks' && action === 'status' && !checks) { checks = true; continue; }
    const allowed = action === 'choose' || action === 'reopen' ? ['--cwd', '--host', '--message-ref', '--scope'] : ['--cwd', '--host', '--message-ref'];
    if (!allowed.includes(flag) || values.has(flag) || !rest[i + 1] || rest[i + 1]!.startsWith('--'))
      throw new Error(`invalid or repeated option: ${flag}`);
    values.set(flag, rest[++i]!);
  }
  const scope = values.get('--scope') ?? 'worktree';
  if (scope !== 'worktree' && scope !== 'repository') throw new Error('scope must be worktree or repository');
  if ((action === 'status' || action === 'recommend') && (values.has('--message-ref') || values.has('--host'))) throw new Error('status and recommend take only --cwd and recommend --path');
  if ((action === 'choose' || action === 'reopen' || action === 'advice') && !values.get('--message-ref')?.trim()) throw new Error('choose, reopen, and advice need --message-ref from the actual user invocation or answer');
  const host = values.get('--host') ?? 'unknown';
  if (!['claude', 'codex', 'agy', 'devin', 'unknown'].includes(host)) throw new Error('host must be claude, codex, agy, or devin');
  return { action, ...(choice ? { choice } : {}), ...(adviceOff === undefined ? {} : { adviceOff }), cwd: values.get('--cwd') ?? currentCwd, host: host as Host, messageRef: values.get('--message-ref'), paths, scope, checks };
}

/** The state file a choice or reopen writes: the worktree's own, or the clone's repository scope. */
function writeLocation(cwd: string, scope: Scope): StateLocation {
  if (scope === 'worktree') return resolveStateLocation(cwd);
  const repository = resolveRepositoryLocation(cwd);
  if (!repository) throw new Error('--scope repository needs a Git repository');
  return repository;
}

/** The content the user approves with `configured`. An invalid file is refused, not approved. */
function approvableProjectConfig(root: string): ProjectConfigApproval | undefined {
  const project = readProjectConfig(fileProjectView(root));
  if (project.status === 'invalid') throw new Error(`${PROJECT_CONFIG_PATH} ${project.error}; fix it before approving configured`);
  return project.status === 'ok' ? approvalOf(project) : undefined;
}

const MAX_SUMMARY_PATHS = 50000;
/** Tracked files, for the enforcement summary. Empty outside Git. */
function trackedFiles(root: string): string[] {
  const git = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', timeout: 10000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  return git.status === 0 ? git.stdout.split('\0').filter(Boolean).slice(0, MAX_SUMMARY_PATHS) : [];
}
interface CheckRow { id: string; kind: string; source: Selection['source']; command: string; files: number; tool: string; available: boolean; hint?: string; timeoutSeconds?: number; unavailable?: string; approved?: boolean; }
/**
 * What the hooks would run for the tracked files: after an edit (fast checks) and at a commit
 * (everything), each with whether its checker can be found. It runs no checker.
 */
export function checksSummary(root: string, approvedDigest: string | undefined, env: NodeJS.ProcessEnv = process.env): { edit: CheckRow[]; commit: CheckRow[]; gaps: { kind: string; message: string }[]; files: number } {
  const files = trackedFiles(root);
  const view = fileProjectView(root);
  const row = (s: Selection): CheckRow => {
    const available = selectionExecutable(root, s, env) !== undefined;
    // Path-scoped commands carry every matched file; show only their head.
    return { id: s.id, kind: s.kind, source: s.source, command: `${s.argv.slice(0, 6).join(' ')}${s.argv.length > 6 ? ' ...' : ''}`, files: s.paths.length, tool: s.tool, available,
      ...(available ? {} : { hint: installHint(s) }), ...(s.timeoutMs ? { timeoutSeconds: Math.round(s.timeoutMs / 1000) } : {}),
      ...(s.unavailable ? { unavailable: s.unavailable } : {}), ...(s.declared ? { approved: s.declared.digest === approvedDigest } : {}) };
  };
  const edit = selectCheckers(files, view, { afterEdit: true }).selections.filter(s => s.kind === 'lint' || s.incremental).map(row);
  const commit = selectCheckers(files, view);
  return { edit, commit: commit.selections.map(row), gaps: commit.gaps.map(g => ({ kind: g.kind, message: g.message })), files: files.length };
}

export function run(argv: readonly string[], env: NodeJS.ProcessEnv = process.env, currentCwd = process.cwd()): unknown {
  const args = parseArguments(argv, currentCwd);
  if (args.action === 'recommend') throw new Error('recommend is asynchronous; use the CLI entrypoint');
  if (args.action === 'status') {
    const location = resolveStateLocation(args.cwd);
    const view = effectiveState(location, readState(location), resolveRepositoryLocation(args.cwd));
    const { read, effective } = view;
    const project = readProjectConfig(fileProjectView(location.root));
    const approvedDigest = effective.state.projectConfig?.digest;
    return {
      location: location.kind, file: location.file, status: read.status, decision: effective.state.decision, source: view.source, explanation: effective.explanation,
      ...(view.repository ? { repository: { file: view.repository.location.file, status: view.repository.read.status, decision: view.repository.read.state.decision } } : {}),
      projectConfig: project.status === 'absent' ? { status: 'absent', ...(approvedDigest ? { approved: false, approvedFileMissing: true } : {}) }
        : project.status === 'invalid' ? { status: 'invalid', error: project.error }
          : { status: 'ok', approved: project.digest === approvedDigest, checks: project.config.checks.map(c => c.id), unavailable: project.config.unavailable, timeoutSeconds: project.config.timeoutSeconds },
      lintRecommendation: (read.state.advice ?? effective.state.advice)?.off ? 'off' : 'on', diagnostic: read.state.diagnostic,
      ...(args.checks ? { checks: checksSummary(location.root, approvedDigest, env) } : {}),
    };
  }
  const location = writeLocation(args.cwd, args.scope);
  const before = readState(location);
  const expectedRevision = before.status === 'ok' ? before.state.revision : 0;
  if (args.action === 'advice') {
    const state = recordAdvice(location, { off: args.adviceOff!, host: args.host, messageRef: args.messageRef!, expectedRevision }, env);
    return { location: location.kind, file: location.file, decision: state.decision, lintRecommendation: state.advice?.off ? 'off' : 'on', revision: state.revision };
  }
  if (args.action === 'choose') {
    const projectConfig = args.choice === 'configured' ? approvableProjectConfig(location.root) : undefined;
    const state = recordDecision(location, { approval: {
      provenance: 'explicit-command', choice: args.choice!, host: args.host,
      recordedAt: new Date().toISOString(), messageRef: args.messageRef!,
    }, expectedRevision, ...(projectConfig ? { projectConfig } : {}) }, env);
    return { location: location.kind, file: location.file, scope: args.scope, decision: state.decision, revision: state.revision, ...(state.projectConfig ? { projectConfigApproved: true } : {}) };
  }
  const state = reopenDecision(location, { provenance: 'explicit-command', host: args.host, messageRef: args.messageRef!, expectedRevision }, env);
  return { location: location.kind, file: location.file, scope: args.scope, decision: state.decision, revision: state.revision };
}

export async function main(argv = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): Promise<number> {
  if (argv[0] === '--help' || argv[0] === '-h') { process.stdout.write(HELP); return 0; }
  try {
    const args = parseArguments(argv);
    const result = args.action === 'recommend' ? await recommendProjectChecks(args.cwd, args.paths, { env }) : run(argv, env);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`); return 0;
  }
  catch (error) { process.stderr.write(`${JSON.stringify({ error: error instanceof Error ? error.message : String(error) })}\n`); return 2; }
}
if (isMain(import.meta.url)) main().then(code => { process.exitCode = code; });
