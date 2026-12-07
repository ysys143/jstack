/**
 * Strong recommendation to set project-fitted lint rules. It only talks: no checker
 * runs, no configuration is written, and no project decision is recorded. A project
 * whose user chose `without-setup` is never asked again.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { atomicWrite, privateDir, withLock } from '../os.js';
import type { Decision, StateLocation } from './state.js';
import { classifyPath, normalizeRelative, type Language, type ProjectView } from './select.js';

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

/** Whether rules chosen by this project govern the file. Tool defaults do not count. */
export function hasProjectRules(file: string, language: Language, view: ProjectView): boolean {
  return upward(file).some(dir => {
    const has = (...names: string[]) => names.some(name => view.exists(at(dir, name)));
    const contains = (name: string, pattern: RegExp) => pattern.test(view.read(at(dir, name)) ?? '');
    if (language === 'python') return has('ruff.toml', '.ruff.toml') || contains('pyproject.toml', /^\s*\[tool\.ruff(\.|\])/m);
    if (language === 'go') return has('.golangci.yml', '.golangci.yaml', '.golangci.toml', '.golangci.json');
    if (language === 'rust') return has('clippy.toml', '.clippy.toml') || contains('Cargo.toml', /^\s*\[(workspace\.)?lints(\.|\])/m);
    if (has(...ESLINT_OR_BIOME)) return true;
    try {
      const pkg = JSON.parse(view.read(at(dir, 'package.json')) ?? 'null');
      return !!(pkg && (pkg.eslintConfig || typeof pkg.scripts?.lint === 'string'));
    } catch { return false; }
  });
}

/** One advice per language and kind. Pure: the caller decides whether it was already shown. */
export function lintAdvice(paths: readonly string[], decision: Decision, view: ProjectView): Advice[] {
  if (decision === 'without-setup') return [];
  const found = new Map<string, Advice>();
  for (const input of paths) {
    const file = normalizeRelative(input);
    const language = file ? classifyPath(file) : undefined;
    if (!file || !language) continue;
    const kind: AdviceKind | undefined = !hasProjectRules(file, language, view) ? 'no-rules' : decision === 'undecided' ? 'checks-off' : undefined;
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
 * state. A marker that cannot be read or written never suppresses the advice.
 */
export function unseenAdvice(location: StateLocation, session: string, advice: readonly Advice[]): Advice[] {
  if (!advice.length) return [];
  const file = path.join(path.dirname(location.file), 'lint-advice.json');
  const keyed = advice.map(item => ({ item, key: createHash('sha256').update(`${session}\0${item.language}\0${item.kind}`).digest('hex') }));
  try {
    privateDir(path.dirname(file));
    return withLock(`${file}.lock`, () => {
      let shown: string[] = [];
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (Array.isArray(data)) shown = data.filter(v => typeof v === 'string');
      } catch { /* first advice, or a damaged marker */ }
      const fresh = keyed.filter(entry => !shown.includes(entry.key));
      if (fresh.length) atomicWrite(file, Buffer.from(`${JSON.stringify([...shown, ...fresh.map(entry => entry.key)].slice(-MARKER_LIMIT))}\n`));
      return fresh.map(entry => entry.item);
    });
  } catch { return [...advice]; }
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
      ? `- ${NAMES[a.language]}: no project lint rules govern ${where}. Nothing is being linted.`
      : `- ${NAMES[a.language]}: lint rules govern ${where}, but project checks are off, so nothing enforces them.`;
  });
  return [
    '[STRONGLY RECOMMENDED] Set lint rules that fit this project and enforce them.',
    ...lines,
    'Tell the user this in your next reply and recommend doing it now; do not drop it because the current task is something else.',
    'To set rules, follow the lint rule setup procedure of the repository-setup skill (references/lint-setup.md): derive them from this code base, do not paste a generic preset.',
    'Do not create or change configuration, install tools, or turn checks on without the user\'s approval.',
    'If the user declines, record that with /jstack:project-checks without-setup so this project is not asked again.',
  ].join('\n');
}
