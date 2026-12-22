/**
 * Type ratchet for a codebase adopting strict types.
 *
 *   suppressions  list comments that hide type diagnostics; exit 1 when one is not excepted
 *   measure       turn a checker's machine-readable output into a counted baseline
 *   compare       exit 1 when a checker's output has diagnostics beyond the baseline
 *
 * Checker output is read from a file, so the same command works in a hook, in CI and in tests.
 * A diagnostic is keyed by file, rule and message with line numbers removed and is counted:
 * an error that only moved is not new, and two equal errors are two.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export type Tool = 'mypy' | 'ruff' | 'tsc' | 'eslint';
export const TOOLS: readonly Tool[] = ['mypy', 'ruff', 'tsc', 'eslint'];
/** Ruff rules whose `noqa` hides a type contract. Extend with `--rules`. */
export const DEFAULT_TYPE_RULES = ['ANN401', 'TID251'];
/** ESLint rules whose disable hides a type contract: exact names, or prefixes ending in `-`. */
export const TYPED_ESLINT_RULES = ['@typescript-eslint/no-explicit-any', '@typescript-eslint/no-unsafe-'];

export interface Suppression { file: string; line: number; kind: string; text: string; }
export interface Exception { path: string; match: string; reason: string; revisit: string; }
export interface Diagnostic { file: string; rule: string; message: string; }

const PY = /\.pyi?$/;
const JS = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/;

/** Comment text of each line of Python source, skipping string literals (including triple quotes). */
export function pythonComments(source: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  let quote: string | null = null;
  const lines = source.split('\n');
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]!;
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      if (quote) {
        if (c === '\\') { i++; continue; }
        if (line.startsWith(quote, i)) { i += quote.length - 1; quote = null; }
        continue;
      }
      if (c === '#') { out.push({ line: n + 1, text: line.slice(i) }); break; }
      if (c === '"' || c === "'") quote = line.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      if (quote && quote.length === 3) i += 2;
    }
    if (quote && quote.length === 1) quote = null;
  }
  return out;
}

const codes = (rest: string) => rest.split(/[,\s]+/).map(c => c.trim()).filter(c => /^[A-Z]+[0-9]+$/.test(c));

/** Python comments that can hide a type diagnostic. A rule-named `noqa` counts only for a type rule. */
export function pythonSuppressions(source: string, typeRules: readonly string[] = DEFAULT_TYPE_RULES): { line: number; kind: string; text: string }[] {
  const out: { line: number; kind: string; text: string }[] = [];
  for (const { line, text } of pythonComments(source)) {
    for (const part of text.split(/(?=#)/)) {
      const comment = part.trim();
      if (/^#\s*type\s*:\s*ignore\b/i.test(comment)) out.push({ line, kind: 'python-type-ignore', text: comment });
      else if (/^#\s*mypy\s*:/i.test(comment)) out.push({ line, kind: 'python-mypy-config', text: comment });
      else if (/^#\s*pyright\s*:\s*(?:ignore|basic|strict)\b/i.test(comment)) out.push({ line, kind: 'python-pyright', text: comment });
      else {
        const noqa = /^#\s*(?:ruff\s*:\s*)?noqa\b\s*(?::\s*(.*))?$/i.exec(comment);
        if (!noqa) continue;
        const named = codes(noqa[1] ?? '');
        if (!named.length || named.some(c => typeRules.includes(c))) out.push({ line, kind: named.length ? 'python-noqa-type-rule' : 'python-noqa-blanket', text: comment });
      }
    }
  }
  return out;
}

const typedEslintRule = (rule: string) => TYPED_ESLINT_RULES.some(r => (r.endsWith('-') ? rule.startsWith(r) : rule === r));
/** Words after which a slash starts a regular expression instead of a division. */
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await']);
/**
 * Comment text of each line of JavaScript or TypeScript source, skipping string, template and
 * regular expression literals. A literal that never closes is read as plain text (an apostrophe
 * in JSX prose), so it cannot hide the comments after it.
 */
export function scriptComments(source: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  const holes: number[] = []; // brace depth at each open `${`
  let line = 1; let depth = 0; let code = ''; // code: the significant text before the cursor on this statement
  const newlines = (from: number, to: number) => source.slice(from, to).split('\n').length - 1;
  /** End of a quoted literal opened before `from`, or -1 when it does not close where it must. */
  const closing = (from: number, end: string, multiline: boolean): number => {
    let inClass = false;
    for (let i = from; i < source.length; i++) {
      const c = source[i]!;
      if (c === '\\') { i++; continue; }
      if (c === '\n' && !multiline) return -1;
      if (end === '/' && c === '[') inClass = true;
      else if (end === '/' && c === ']') inClass = false;
      else if (c === end && !inClass) return i;
      else if (end === '`' && c === '$' && source[i + 1] === '{') return i;
    }
    return -1;
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === '\n') { line++; continue; }
    if (/\s/.test(c)) { if (/\w$/.test(code)) code += ' '; continue; }
    if (c === '/' && (source[i + 1] === '/' || source[i + 1] === '*')) {
      const block = source[i + 1] === '*';
      const found = source.indexOf(block ? '*/' : '\n', i + 2);
      const end = found < 0 ? source.length : found;
      source.slice(i, end).split('\n').forEach((text, k) => { out.push({ line: line + k, text }); });
      line += newlines(i, end);
      i = block ? end + 1 : end - 1;
      continue;
    }
    const resumes = c === '}' && holes.length > 0 && holes[holes.length - 1] === depth;
    const regex = c === '/' && (!code || /(?:[(,=:[!&|?{;+\-*%~^]|=>)$/.test(code) || BEFORE_REGEX.has(/(\w+) ?$/.exec(code)?.[1] ?? ''));
    if (c === '"' || c === "'" || c === '`' || resumes || regex) {
      const quote = resumes ? '`' : c;
      const end = closing(i + 1, quote, quote === '`');
      if (resumes) holes.pop();
      if (end >= 0) {
        line += newlines(i, end);
        i = end;
        code = 'x"';
        if (source[end] === '$') { holes.push(depth); i++; code = '('; }
        continue;
      }
    } else if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    code = (code + c).slice(-16);
  }
  return out;
}

/** JavaScript or TypeScript comments that can hide a type diagnostic. */
export function scriptSuppressions(source: string): { line: number; kind: string; text: string }[] {
  const out: { line: number; kind: string; text: string }[] = [];
  for (const { line, text } of scriptComments(source)) {
    const ts = /^\s*[/*]+\s*@ts-(ignore|expect-error|nocheck)\b/.exec(text);
    if (ts) out.push({ line, kind: `ts-${ts[1]}`, text: text.trim() });
    const disable = /^\/[/*]\s*eslint-disable(?:-next-line|-line)?\b([^*\n]*)/.exec(text);
    if (disable) {
      const rules = (disable[1] ?? '').split('--')[0]!.split(',').map(r => r.trim()).filter(Boolean);
      if (!rules.length || rules.some(typedEslintRule)) out.push({ line, kind: rules.length ? 'eslint-disable-typed-rule' : 'eslint-disable-blanket', text: text.trim() });
    }
  }
  return out;
}

/** `**` crosses directories, `*` stays within one name. */
export function globMatch(path: string, pattern: string): boolean {
  let rx = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') { rx += '(?:.*/)?'; i += 2; } else { rx += '.*'; i += 1; }
    } else if (c === '*') rx += '[^/]*';
    else rx += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${rx}$`).test(path);
}

/** Validate the exception registry. Every entry names its scope, its reason and when to revisit it. */
export function parseExceptions(text: string): Exception[] {
  const data = JSON.parse(text) as unknown;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('exceptions file must be a JSON object');
  const record = data as Record<string, unknown>;
  if (record.schemaVersion !== 1) throw new Error('exceptions schemaVersion must be 1');
  if (!Array.isArray(record.exceptions)) throw new Error('exceptions must be an array');
  return record.exceptions.map((value, i) => {
    const e = value as Record<string, unknown>;
    for (const key of ['path', 'match', 'reason', 'revisit'] as const)
      if (typeof e?.[key] !== 'string' || !(e[key] as string).trim()) throw new Error(`exceptions[${i}].${key} must be a non-empty string`);
    return { path: e.path as string, match: e.match as string, reason: e.reason as string, revisit: e.revisit as string };
  });
}

/**
 * Suppressions in the given files, each paired with the exception that covers it. An exception
 * that covers nothing is stale: the registry must shrink with the code, like unused ignores.
 */
export function scanSuppressions(files: { path: string; source: string }[], exceptions: readonly Exception[], typeRules: readonly string[] = DEFAULT_TYPE_RULES): { open: Suppression[]; excepted: Suppression[]; stale: Exception[] } {
  const open: Suppression[] = []; const excepted: Suppression[] = []; const used = new Set<Exception>();
  for (const { path, source } of files) {
    const found = PY.test(path) ? pythonSuppressions(source, typeRules) : JS.test(path) ? scriptSuppressions(source) : [];
    for (const s of found) {
      const hit = exceptions.find(e => globMatch(path, e.path) && s.text.includes(e.match));
      const row = { file: path, ...s };
      if (hit) { used.add(hit); excepted.push(row); } else open.push(row);
    }
  }
  return { open, excepted, stale: exceptions.filter(e => !used.has(e)) };
}

const withoutLines = (message: string) => message.replace(/\bline \d+\b/gi, 'line N').replace(/\s+/g, ' ').trim();
const rel = (root: string, file: string) => (isAbsolute(file) ? relative(root, file) : file).split('\\').join('/');

/** Exit statuses that mean the checker finished, with or without findings. */
const FINISHED: Record<Tool, readonly number[]> = { mypy: [0, 1], ruff: [0, 1], tsc: [0, 1, 2], eslint: [0, 1] };
/**
 * Read a checker's output only when it is evidence of a finished run. An empty output, or text
 * without one diagnostic, looks the same for a clean project and for a crash; only the checker's
 * own exit status tells them apart. Throws when the run cannot be told from a failed one.
 */
export function measuredDiagnostics(tool: Tool, output: string, root: string, exitCode?: number): Diagnostic[] {
  if (exitCode !== undefined && !FINISHED[tool].includes(exitCode)) throw new Error(`${tool} exited ${exitCode}: it did not finish, so its output is not a measurement`);
  if (tool === 'tsc' && /^error TS\d+:/m.test(output)) throw new Error('tsc reported an error without a file (a configuration problem); its output is not a measurement');
  if (!output.trim()) {
    if (exitCode === 0 && (tool === 'mypy' || tool === 'tsc')) return [];
    throw new Error('the checker output is empty; an empty measurement is not a zero. Pass the checker\'s own exit status with --exit-code');
  }
  const diagnostics = parseDiagnostics(tool, output, root);
  if (!diagnostics.length && (tool === 'mypy' || tool === 'tsc') && exitCode !== 0 && !(exitCode === undefined && tool === 'mypy' && /^Success: no issues found/m.test(output)))
    throw new Error(`the ${tool} output has text but no diagnostic, so a clean run cannot be told from a failed one. Pass the checker's own exit status with --exit-code`);
  return diagnostics;
}

/** Diagnostics from a checker's machine-readable output. Only errors count; warnings and notes do not. */
export function parseDiagnostics(tool: Tool, output: string, root: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (tool === 'mypy') {
    for (const line of output.split('\n')) {
      const text = line.trim();
      if (text.startsWith('{')) {
        const row = JSON.parse(text) as { file: string; code?: string | null; message: string; severity: string };
        if (row.severity === 'error') out.push({ file: rel(root, row.file), rule: row.code ?? 'misc', message: withoutLines(row.message) });
        continue;
      }
      const m = /^(.+?):\d+(?::\d+)?: error: (.*?)(?:\s+\[([a-z0-9-]+)\])?$/.exec(text);
      if (m) out.push({ file: rel(root, m[1]!), rule: m[3] ?? 'misc', message: withoutLines(m[2]!) });
    }
  } else if (tool === 'ruff') {
    for (const row of JSON.parse(output) as { filename: string; code: string | null; message: string }[])
      out.push({ file: rel(root, row.filename), rule: row.code ?? 'syntax', message: withoutLines(row.message) });
  } else if (tool === 'tsc') {
    for (const line of output.split('\n')) {
      const m = /^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/.exec(line.trim());
      if (m) out.push({ file: rel(root, m[1]!), rule: m[2]!, message: withoutLines(m[3]!) });
    }
  } else {
    for (const file of JSON.parse(output) as { filePath: string; messages: { ruleId: string | null; message: string; severity: number }[] }[])
      for (const msg of file.messages) if (msg.severity === 2) out.push({ file: rel(root, file.filePath), rule: msg.ruleId ?? 'eslint-directive', message: withoutLines(msg.message) });
  }
  return out;
}

const keyOf = (d: Diagnostic) => `${d.file}\u0000${d.rule}\u0000${d.message}`;
export function countDiagnostics(diagnostics: readonly Diagnostic[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const d of diagnostics) counts[keyOf(d)] = (counts[keyOf(d)] ?? 0) + 1;
  return counts;
}
/** Diagnostics beyond the baseline count of the same key. */
export function newDiagnostics(baseline: Record<string, number>, diagnostics: readonly Diagnostic[]): Diagnostic[] {
  const seen: Record<string, number> = {}; const out: Diagnostic[] = [];
  for (const d of diagnostics) {
    const k = keyOf(d); seen[k] = (seen[k] ?? 0) + 1;
    if (seen[k]! > (baseline[k] ?? 0)) out.push(d);
  }
  return out;
}

function trackedFiles(root: string): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
}
/** A tracked file deleted only in the working tree has no suppression left to report. */
function readTracked(file: string): string | undefined {
  try { return readFileSync(file, 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}
function option(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}
export const HELP = `Usage:
  node type_ratchet.js suppressions [--root DIR] [--exceptions FILE] [--rules ANN401,TID251]
  node type_ratchet.js measure --tool mypy|ruff|tsc|eslint --input OUTPUT_FILE --output BASELINE.json [--exit-code N] [--root DIR]
  node type_ratchet.js compare --tool mypy|ruff|tsc|eslint --input OUTPUT_FILE --baseline BASELINE.json [--exit-code N] [--root DIR]

suppressions scans tracked files and exits 1 on a type-hiding suppression no exception covers,
or on an exception that covers nothing. measure writes a counted baseline; compare exits 1 when
the output has diagnostics beyond it. Produce OUTPUT_FILE with: mypy --output json;
ruff check --output-format json; tsc --pretty false --noEmit; eslint --format json.
--exit-code is the checker's own exit status. mypy and tsc print nothing on a clean project, so a
zero needs it: without it an empty output, or text without a diagnostic, is refused (exit 2).
A status that means the checker did not finish is refused too.
`;

export function main(argv: string[] = process.argv.slice(2)): number {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h') { process.stdout.write(HELP); return command ? 0 : 2; }
  const root = resolve(option(rest, '--root') ?? '.');
  try {
    if (command === 'suppressions') {
      const exceptionsFile = option(rest, '--exceptions');
      const exceptions = exceptionsFile ? parseExceptions(readFileSync(resolve(root, exceptionsFile), 'utf8')) : [];
      const typeRules = option(rest, '--rules')?.split(',').map(r => r.trim()).filter(Boolean) ?? DEFAULT_TYPE_RULES;
      const files = trackedFiles(root).filter(p => PY.test(p) || JS.test(p)).flatMap(path => { const source = readTracked(resolve(root, path)); return source === undefined ? [] : [{ path, source }]; });
      const result = scanSuppressions(files, exceptions, typeRules);
      for (const s of result.open) process.stdout.write(`${s.file}:${s.line}: ${s.kind} ${s.text}\n`);
      for (const e of result.stale) process.stdout.write(`stale exception: ${e.path} "${e.match}" covers nothing; remove it\n`);
      process.stdout.write(`suppressions: ${result.open.length} open, ${result.excepted.length} excepted, ${result.stale.length} stale exceptions in ${files.length} files\n`);
      return result.open.length || result.stale.length ? 1 : 0;
    }
    if (command === 'measure' || command === 'compare') {
      const tool = option(rest, '--tool') as Tool | undefined;
      if (!tool || !TOOLS.includes(tool)) throw new Error('--tool must be mypy, ruff, tsc or eslint');
      const input = option(rest, '--input');
      if (!input) throw new Error('--input is required');
      const output = readFileSync(resolve(input), 'utf8');
      const status = option(rest, '--exit-code');
      if (rest.includes('--exit-code') && !/^\d+$/.test(status ?? '')) throw new Error('--exit-code must be the checker\'s numeric exit status');
      const diagnostics = measuredDiagnostics(tool, output, root, status === undefined ? undefined : Number(status));
      if (command === 'measure') {
        const target = option(rest, '--output');
        if (!target) throw new Error('--output is required');
        writeFileSync(resolve(target), `${JSON.stringify({ schemaVersion: 1, tool, total: diagnostics.length, counts: countDiagnostics(diagnostics) }, null, 2)}\n`);
        process.stdout.write(`${tool}: ${diagnostics.length} errors recorded\n`);
        return 0;
      }
      const baselineFile = option(rest, '--baseline');
      if (!baselineFile) throw new Error('--baseline is required');
      const baseline = JSON.parse(readFileSync(resolve(baselineFile), 'utf8')) as { tool: Tool; total: number; counts: Record<string, number> };
      if (baseline.tool !== tool) throw new Error(`baseline is for ${baseline.tool}, not ${tool}`);
      const added = newDiagnostics(baseline.counts, diagnostics);
      for (const d of added.slice(0, 20)) process.stdout.write(`${d.file}: ${d.rule}: ${d.message}\n`);
      process.stdout.write(`${tool}: ${diagnostics.length} errors now, ${baseline.total} in the baseline, ${added.length} new\n`);
      return added.length ? 1 : 0;
    }
    throw new Error(`unknown command: ${command}`);
  } catch (error) {
    process.stderr.write(`type_ratchet: ${(error as Error).message}\n`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
