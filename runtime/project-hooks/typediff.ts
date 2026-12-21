/**
 * Pure type-checker output handling for the checks that run right after an edit.
 * Parses each checker's own output, never guesses at an unrecognized format, and
 * compares what the checker reports now with a snapshot taken before the edit.
 *
 * A diagnostic is identified by file, rule and message with line numbers removed, and
 * counted: an error that only moved to another line is the same error, and two equal
 * errors in one file stay two. Whatever is not recognized is "unparsed", never a pass.
 */

export type TypeCheckerName = 'mypy' | 'pyright' | 'ty';
export interface TypeDiagnostic { file: string; line: number; rule: string; message: string; }
export type ParseResult = { ok: true; diagnostics: TypeDiagnostic[] } | { ok: false; reason: string };
/** Count per diagnostic key; the stored form of a snapshot. */
export type Counts = Record<string, number>;

const toForward = (file: string) => file.replace(/\\/g, '/').replace(/^\.\//, '');
const firstLine = (text: string) => text.split('\n').map(l => l.trim()).find(Boolean)?.slice(0, 200) ?? '';

/** Directory the checker ran in, written every way the checker may report it (a symlinked temp or home directory differs from its real path). */
export type Cwd = string | readonly string[];
/** File as reported, made relative to the directory the checker ran in. */
function relativeFile(file: string, cwd: Cwd): string {
  const f = toForward(file);
  for (const dir of typeof cwd === 'string' ? [cwd] : cwd) {
    const base = toForward(dir).replace(/\/+$/, '');
    if (base && f.startsWith(`${base}/`)) return f.slice(base.length + 1);
  }
  return f;
}

// mypy: `path:12: error: message  [code]` or `path:12:5: error: ...`, and `path: error: ...` for file-level errors.
const MYPY_LINE = /^(.+?):(?:(\d+):)?(?:\d+:)? (error|warning|note): (.*?)(?:  \[([\w-]+)\])?$/;
// ty concise: `path:2:10: error[rule] message`
const TY_LINE = /^(.+?):(\d+):(\d+): (error|warning|info)(?:\[([^\]]+)\])? (.*)$/;

export function parseDiagnostics(checker: TypeCheckerName, status: number | null, stdout: string, stderr: string, cwd: Cwd): ParseResult {
  if (status === null) return { ok: false, reason: 'checker was stopped before it finished' };
  if (checker === 'pyright') return parsePyright(status, stdout, cwd);
  const lines = `${stdout}\n${checker === 'ty' ? '' : stderr}`.split('\n');
  const found: TypeDiagnostic[] = [];
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (checker === 'mypy') {
      const m = MYPY_LINE.exec(line);
      if (m && m[3] === 'error') found.push({ file: relativeFile(m[1]!, cwd), line: Number(m[2] ?? 0), rule: m[5] ?? '', message: m[4]!.trim() });
    } else {
      const m = TY_LINE.exec(line);
      if (m && m[4] === 'error') found.push({ file: relativeFile(m[1]!, cwd), line: Number(m[2]), rule: m[5] ?? '', message: m[6]!.trim() });
    }
  }
  // mypy exits 2 for a fatal error (bad configuration, a source found twice): that is not a diagnostic list.
  if (checker === 'mypy' && status > 1) return { ok: false, reason: `mypy stopped with a fatal error: ${firstLine(stdout) || firstLine(stderr)}` };
  if (checker === 'ty' && status > 1) return { ok: false, reason: `ty stopped with an error: ${firstLine(stderr) || firstLine(stdout)}` };
  if (status === 0 && !found.length) return { ok: true, diagnostics: [] };
  if (status === 1 && !found.length) return { ok: false, reason: `${checker} reported failure but no diagnostic line was recognized; its output format may have changed` };
  return { ok: true, diagnostics: found };
}

function parsePyright(status: number, stdout: string, cwd: Cwd): ParseResult {
  let data: unknown;
  try { data = JSON.parse(stdout); } catch { return { ok: false, reason: 'pyright output was not JSON' }; }
  const list = (data as { generalDiagnostics?: unknown })?.generalDiagnostics;
  if (!Array.isArray(list)) return { ok: false, reason: 'pyright JSON had no diagnostic list' };
  if (status > 1) return { ok: false, reason: `pyright stopped with exit code ${status}` };
  const found: TypeDiagnostic[] = [];
  for (const item of list as Record<string, any>[]) {
    if (item?.severity !== 'error' || typeof item.file !== 'string') continue;
    found.push({ file: relativeFile(item.file, cwd), line: Number(item.range?.start?.line ?? -1) + 1, rule: typeof item.rule === 'string' ? item.rule : '', message: String(item.message ?? '').trim() });
  }
  return { ok: true, diagnostics: found };
}

/** Line numbers inside a message ("defined on line 5", "file.py:12") must not make a moved error look new. */
export function stableMessage(message: string): string {
  return message.replace(/\bline \d+\b/g, 'line N').replace(/(\.pyi?):\d+(?::\d+)?/g, '$1:N').replace(/\s+/g, ' ').trim();
}
export const diagnosticKey = (d: TypeDiagnostic) => `${d.file}\0${d.rule}\0${stableMessage(d.message)}`;

export function toCounts(diagnostics: readonly TypeDiagnostic[]): Counts {
  const out: Counts = {};
  for (const d of diagnostics) { const k = diagnosticKey(d); out[k] = (out[k] ?? 0) + 1; }
  return out;
}

export interface DiffResult {
  /** Diagnostics beyond what the snapshot allowed, in report order. */
  fresh: TypeDiagnostic[];
  /** Diagnostics now, for the log and the summary line. */
  total: number;
}

/**
 * Compare the checker's current diagnostics with the snapshot. Counts are kept per key, so an
 * error that appears twice where the snapshot had one is reported once more, and an unchanged
 * error whose line moved is not reported at all. The snapshot never shrinks: an error that
 * existed before the first edit and is removed by one edit and restored by another (an undo)
 * is not new, and it is not the edit's doing when it returns.
 */
export function diffAgainst(snapshot: Counts, current: readonly TypeDiagnostic[]): DiffResult {
  const fresh: TypeDiagnostic[] = [];
  const seen: Counts = {};
  for (const d of [...current].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
    const k = diagnosticKey(d);
    seen[k] = (seen[k] ?? 0) + 1;
    if (seen[k]! > (snapshot[k] ?? 0)) fresh.push(d);
  }
  return { fresh, total: current.length };
}

/** A file moved or renamed since the snapshot: its recorded diagnostics follow it instead of looking new. */
export function remapFiles(snapshot: Counts, moves: ReadonlyMap<string, string>): Counts {
  if (!moves.size) return snapshot;
  const out: Counts = {};
  for (const [key, n] of Object.entries(snapshot)) {
    const sep = key.indexOf('\0');
    const file = key.slice(0, sep), to = moves.get(file);
    const next = to === undefined ? key : `${to}${key.slice(sep)}`;
    out[next] = (out[next] ?? 0) + n;
  }
  return out;
}

export function describeDiagnostic(d: TypeDiagnostic): string {
  return `${d.file}${d.line ? `:${d.line}` : ''}: ${d.message}${d.rule ? `  [${d.rule}]` : ''}`;
}
