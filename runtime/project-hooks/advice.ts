/**
 * Strong recommendation to set project-fitted lint rules. It only talks: no checker
 * runs, no configuration is written, and no project decision is recorded. A user who
 * turned the recommendation off, or chose `without-setup`, is not asked again.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Decision, StateLocation } from './state.js';
import { classifyPath, findRuffConfig, GOLANGCI_CONFIGS, normalizeRelative, type Language, type ProjectView } from './select.js';

export type AdviceKind = 'no-rules' | 'checks-off';
export interface Advice { kind: AdviceKind; language: Language; paths: string[]; }

const NAMES: Record<Language, string> = { python: 'Python', javascript: 'JavaScript/TypeScript', go: 'Go', rust: 'Rust' };
const ESLINT_OR_BIOME = ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', 'eslint.config.mts', 'eslint.config.cts',
  '.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.yaml', '.eslintrc.yml', 'biome.json', 'biome.jsonc'];
const MARKER_LIMIT = 200;

function upward(file: string): string[] {
  const parts = file.split('/').slice(0, -1);
  return parts.map((_, i) => parts.slice(0, parts.length - i).join('/')).concat('');
}
const at = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

/**
 * `enforceable`: rules the project hook runs. `other`: rules of a linter the hook does
 * not run, which stay the project's choice. Tool defaults are `none`.
 */
export type Rules = 'enforceable' | 'other' | 'none';
export function projectRules(file: string, language: Language, view: ProjectView): Rules {
  const dirs = upward(file);
  const exists = (...names: string[]) => dirs.some(dir => names.some(name => view.exists(at(dir, name))));
  const contains = (name: string, pattern: RegExp) => dirs.some(dir => pattern.test(view.read(at(dir, name)) ?? ''));
  const nearest = (name: string) => dirs.map(dir => view.read(at(dir, name))).find(text => text !== undefined);
  if (language === 'python') {
    if (findRuffConfig(dirs[0]!, view)) return 'enforceable';
    return exists('.flake8', '.pylintrc', 'pylintrc') || contains('setup.cfg', /^\s*\[(flake8|pylint)/m)
      || contains('tox.ini', /^\s*\[(flake8|pylint)/m) || contains('pyproject.toml', /^\s*\[tool\.(pylint|flake8)/m) ? 'other' : 'none';
  }
  if (language === 'go') return exists(...GOLANGCI_CONFIGS) ? 'enforceable' : exists('staticcheck.conf') ? 'other' : 'none';
  // clippy.toml only tunes lints; the [lints] table of the owning crate is what chooses them.
  if (language === 'rust') return /^\s*(\[lints(\.|\])|lints\.workspace\s*=\s*true)/m.test(nearest('Cargo.toml') ?? '') ? 'enforceable' : 'none';
  if (exists(...ESLINT_OR_BIOME)) return 'enforceable';
  if (exists('.oxlintrc.json')) return 'other';
  try {
    const pkg = JSON.parse(nearest('package.json') ?? 'null');
    const lint = pkg?.scripts?.lint;
    // A script that only type-checks or echoes is not a rule set.
    return pkg?.eslintConfig || (typeof lint === 'string' && !/^\s*(tsc|echo|true|exit)\b[^&|;]*$/.test(lint)) ? 'enforceable' : 'none';
  } catch { return 'none'; }
}

/** One advice per language and kind. Pure: the caller decides whether it was already shown. */
export function lintAdvice(paths: readonly string[], decision: Decision, view: ProjectView): Advice[] {
  if (decision === 'without-setup') return [];
  const found = new Map<string, Advice>();
  const seen = new Map<string, Rules>();
  for (const input of paths) {
    const file = normalizeRelative(input);
    const language = file ? classifyPath(file) : undefined;
    if (!file || !language) continue;
    const place = `${language}:${upward(file)[0]}`;
    const rules = seen.get(place) ?? projectRules(file, language, view);
    seen.set(place, rules);
    const kind: AdviceKind | undefined = rules === 'none' ? 'no-rules' : rules === 'enforceable' && decision === 'undecided' ? 'checks-off' : undefined;
    if (!kind) continue;
    const key = `${language}:${kind}`;
    const advice = found.get(key) ?? { kind, language, paths: [] };
    advice.paths.push(file);
    found.set(key, advice);
  }
  return [...found.values()];
}

/**
 * Return the advice not yet shown in this session and remember it beside the decision
 * state. No lock: a concurrent hook can at worst repeat one advice, and a hook must
 * never wait. A marker that cannot be read or written never suppresses the advice.
 */
export function unseenAdvice(location: StateLocation, session: string, advice: readonly Advice[]): Advice[] {
  if (!advice.length) return [];
  const file = path.join(path.dirname(location.file), 'lint-advice.json');
  let shown: string[] = [];
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(data)) shown = data.filter(v => typeof v === 'string');
  } catch { /* first advice, or a damaged marker */ }
  const keyed = advice.map(item => ({ item, key: createHash('sha256').update(`${session}\0${item.language}\0${item.kind}`).digest('hex') }));
  const fresh = keyed.filter(entry => !shown.includes(entry.key));
  if (fresh.length) {
    const temporary = `${file}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(temporary, `${JSON.stringify([...shown, ...fresh.map(entry => entry.key)].slice(-MARKER_LIMIT))}\n`, { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, file);
    } catch { fs.rmSync(temporary, { force: true }); }
  }
  return fresh.map(entry => entry.item);
}

/** Short line for the user. */
export function adviceNotice(advice: readonly Advice[]): string {
  return advice.map(a => a.kind === 'no-rules'
    ? `jstack strongly recommends lint rules for this project: none are set for ${NAMES[a.language]}.`
    : `jstack strongly recommends turning project checks on: ${NAMES[a.language]} lint rules exist but nothing enforces them (/jstack:project-checks).`).join('\n');
}

/** Instruction for the model, which has to carry the recommendation to the user. */
export function adviceContext(advice: readonly Advice[]): string {
  const lines = advice.map(a => {
    const where = `${a.paths.slice(0, 3).join(', ')}${a.paths.length > 3 ? ` and ${a.paths.length - 3} more` : ''}`;
    return a.kind === 'no-rules'
      ? `- ${NAMES[a.language]}: no project lint rules govern ${where}; tool defaults are all that could check it.`
      : `- ${NAMES[a.language]}: lint rules govern ${where}, but project checks are off, so nothing enforces them.`;
  });
  return [
    '[STRONGLY RECOMMENDED] Set lint rules that fit this project and enforce them.',
    ...lines,
    'Tell the user this in your next reply and recommend doing it now; do not drop it because the current task is something else.',
    'To set rules, follow the lint rule setup procedure of the repository-setup skill (skills/setup/references/lint-setup.md): derive them from this code base, do not paste a generic preset.',
    'Do not create or change configuration, install tools, or turn checks on without the user\'s approval.',
    'If the user does not want this recommendation here, record that with /jstack:project-checks advice off (or `jst project-hooks advice off`). It silences only the recommendation; project checks stay as they are. "Later" is not a no.',
  ].join('\n');
}
