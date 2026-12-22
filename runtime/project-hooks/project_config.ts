/**
 * Approved, project-shared check configuration in the repository's `.jstack/project.json`.
 * jstack never creates this file. It declares commands the project's own checks need beyond
 * the ecosystem checkers jstack already selects, and how an unavailable or slow checker is
 * judged. Declared commands run only after the user approved this exact file content
 * (see the approval digest in the project decision state).
 */
import { createHash } from 'node:crypto';
import type { ProjectView } from './select.js';

export const PROJECT_CONFIG_PATH = '.jstack/project.json';
export const PROJECT_CONFIG_SCHEMA = 1;
export const DEFAULT_TIMEOUT_SECONDS = 60;
const MAX_TIMEOUT_SECONDS = 3600;
/** Placeholder replaced by the matched changed files, relative to the check's `cwd`. */
export const FILES_PLACEHOLDER = '{files}';

export type CheckPhase = 'edit' | 'commit';
export type UnavailablePolicy = 'unknown' | 'deny';
export interface DeclaredCheck {
  id: string;
  /** Command with argv semantics; no shell. May contain one `{files}` element. */
  run: string[];
  /** Root-relative working directory; '' is the repository root. */
  cwd: string;
  /** Root-relative globs: `**` crosses directories, `*` stays within one name. */
  paths: string[];
  on: CheckPhase[];
  timeoutSeconds?: number;
}
export interface ProjectConfig {
  schemaVersion: typeof PROJECT_CONFIG_SCHEMA;
  /** How a checker that cannot be found or does not finish in time is judged. Default `unknown`. */
  unavailable: UnavailablePolicy;
  timeoutSeconds: number;
  checks: DeclaredCheck[];
}
export type ProjectConfigRead =
  | { status: 'absent' }
  | { status: 'invalid'; digest: string; error: string }
  | { status: 'ok'; digest: string; config: ProjectConfig };

export const projectConfigDigest = (text: string) => createHash('sha256').update(text).digest('hex');

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const KEYS = new Set(['schemaVersion', 'unavailable', 'timeoutSeconds', 'checks']);
const CHECK_KEYS = new Set(['id', 'run', 'cwd', 'paths', 'on', 'timeoutSeconds']);

/** Root-relative directory with forward slashes; undefined when absolute or escaping the root. */
function normalizeDir(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.includes('\0') || /^[A-Za-z]:/.test(input) || input.startsWith('/') || input.startsWith('\\')) return undefined;
  const parts: string[] = [];
  for (const part of input.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') return undefined;
    parts.push(part);
  }
  return parts.join('/');
}
function validTimeout(v: unknown): v is number {
  return Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= MAX_TIMEOUT_SECONDS;
}
function parseCheck(value: unknown, index: number, seen: Set<string>): DeclaredCheck {
  const where = `checks[${index}]`;
  if (!isObject(value)) throw new Error(`${where} must be an object`);
  for (const key of Object.keys(value)) if (!CHECK_KEYS.has(key)) throw new Error(`${where} has an unknown key '${key}'`);
  if (typeof value.id !== 'string' || !ID.test(value.id)) throw new Error(`${where}.id must match ${ID.source}`);
  if (seen.has(value.id)) throw new Error(`${where}.id '${value.id}' is repeated`);
  seen.add(value.id);
  const run = value.run;
  if (!Array.isArray(run) || run.length === 0 || !run.every(a => typeof a === 'string' && a.length > 0 && !a.includes('\0')))
    throw new Error(`${where}.run must be a non-empty array of strings`);
  if (run[0] === FILES_PLACEHOLDER) throw new Error(`${where}.run must start with an executable`);
  if (run.filter(a => a === FILES_PLACEHOLDER).length > 1) throw new Error(`${where}.run may contain ${FILES_PLACEHOLDER} once`);
  const cwd = value.cwd === undefined ? '' : normalizeDir(value.cwd);
  if (cwd === undefined) throw new Error(`${where}.cwd must be a directory inside the repository`);
  const paths = value.paths;
  if (!Array.isArray(paths) || paths.length === 0 || !paths.every(p => typeof p === 'string' && p.length > 0 && normalizeDir(p.replace(/\*/g, 'x')) !== undefined))
    throw new Error(`${where}.paths must be a non-empty array of root-relative globs`);
  const on = value.on === undefined ? ['commit'] : value.on;
  if (!Array.isArray(on) || on.length === 0 || !on.every(p => p === 'edit' || p === 'commit') || new Set(on).size !== on.length)
    throw new Error(`${where}.on must list edit and/or commit`);
  if (value.timeoutSeconds !== undefined && !validTimeout(value.timeoutSeconds)) throw new Error(`${where}.timeoutSeconds must be an integer from 1 to ${MAX_TIMEOUT_SECONDS}`);
  return { id: value.id, run: run as string[], cwd, paths: paths as string[], on: on as CheckPhase[], ...(value.timeoutSeconds === undefined ? {} : { timeoutSeconds: value.timeoutSeconds as number }) };
}

/** Validate configuration text. Throws with a message naming the first problem. */
export function parseProjectConfig(text: string): ProjectConfig {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('is not valid JSON'); }
  if (!isObject(data)) throw new Error('must be a JSON object');
  for (const key of Object.keys(data)) if (!KEYS.has(key)) throw new Error(`has an unknown key '${key}'`);
  if (data.schemaVersion !== PROJECT_CONFIG_SCHEMA) throw new Error(`schemaVersion must be ${PROJECT_CONFIG_SCHEMA}`);
  const unavailable = data.unavailable ?? 'unknown';
  if (unavailable !== 'unknown' && unavailable !== 'deny') throw new Error('unavailable must be unknown or deny');
  const timeoutSeconds = data.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
  if (!validTimeout(timeoutSeconds)) throw new Error(`timeoutSeconds must be an integer from 1 to ${MAX_TIMEOUT_SECONDS}`);
  const raw = data.checks ?? [];
  if (!Array.isArray(raw)) throw new Error('checks must be an array');
  const seen = new Set<string>();
  return { schemaVersion: PROJECT_CONFIG_SCHEMA, unavailable, timeoutSeconds, checks: raw.map((c, i) => parseCheck(c, i, seen)) };
}

/** Read and validate through the injected view. Absence is not an error. */
export function readProjectConfig(view: ProjectView): ProjectConfigRead {
  const text = view.read(PROJECT_CONFIG_PATH);
  if (text === undefined) return view.exists(PROJECT_CONFIG_PATH)
    ? { status: 'invalid', digest: '', error: 'could not be read (too large or unreadable)' }
    : { status: 'absent' };
  const digest = projectConfigDigest(text);
  try { return { status: 'ok', digest, config: parseProjectConfig(text) }; }
  catch (error) { return { status: 'invalid', digest, error: (error as Error).message }; }
}

/** What `configured` records about a valid file: its content, and the policy and checks it promises. */
export const approvalOf = (read: Extract<ProjectConfigRead, { status: 'ok' }>) =>
  ({ digest: read.digest, unavailable: read.config.unavailable, checks: read.config.checks.map(c => c.id) });

/** `/**\/` is zero or more directories, `**` any characters, `*` any characters within one name. */
export function globMatch(path: string, pattern: string): boolean {
  let rx = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') { rx += '(?:.*/)?'; i += 2; } else { rx += '.*'; i += 1; }
    } else if (c === '*') rx += '[^/]*';
    else if (c === '?') rx += '[^/]';
    else rx += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${rx}$`).test(path);
}
export const coveredBy = (check: DeclaredCheck, path: string) => check.paths.some(p => globMatch(path, p));
