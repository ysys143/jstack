/**
 * Strong recommendation to set project-fitted lint rules. It only talks: no checker
 * runs, no configuration is written, and no project decision is recorded. A user who
 * turned the recommendation off, or chose `without-setup`, is not asked again.
 */
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Decision, StateLocation } from './state.js';
import {
  BIOME_CONFIGS, classifyPath, ESLINT_CONFIGS, findRuffConfig, findSubproject, GOLANGCI_CONFIGS, normalizeRelative, selectCheckers,
  type Language, type ProjectView,
} from './select.js';

export type AdviceKind = 'no-rules' | 'not-run' | 'checks-off';
export interface Advice { kind: AdviceKind; language: Language; paths: string[]; }

const NAMES: Record<Language, string> = { python: 'Python', javascript: 'JavaScript/TypeScript', go: 'Go', rust: 'Rust' };
const MARKER_LIMIT = 200;
/** A lint script that only type-checks, formats or echoes is not a rule set. */
const NOT_RULES = /^\s*(tsc|prettier|echo|true|exit)\b[^&|;]*$/;
const DENIES = /=\s*(\{[^}]*level\s*=\s*)?["'](deny|forbid)["']/;

function upward(file: string): string[] {
  const parts = file.split('/').slice(0, -1);
  return parts.map((_, i) => parts.slice(0, parts.length - i).join('/')).concat('');
}
const at = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const tables = (text: string, header: RegExp) => text.split(/^(?=[ \t]*\[)/m).filter(table => header.test(table));

/** Clippy fails only on denied lints, chosen in the owning crate, its workspace or a crate attribute. */
function rustRules(file: string, view: ProjectView): Rules {
  const crate = findSubproject(file, 'rust', view);
  if (crate === undefined) return 'none';
  const cargo = (dir: string) => (view.read(at(dir, 'Cargo.toml')) ?? '').replace(/#.*$/gm, '');
  const manifest = cargo(crate);
  let chosen = tables(manifest, /^\s*\[lints(\.|\])/);
  const inherits = /^\s*lints\.workspace\s*=\s*true/m.test(manifest) || chosen.some(table => /^\s*workspace\s*=\s*true/m.test(table));
  const declared = inherits || chosen.length > 0;
  if (inherits) chosen = upward(file).flatMap(dir => tables(cargo(dir), /^\s*\[workspace\.lints(\.|\])/));
  // `deny(warnings)` fails on Clippy warnings too. A binary under src/bin carries its own attributes.
  const attribute = [at(crate, 'src/lib.rs'), at(crate, 'src/main.rs'), file].some(name => /^\s*#!\[(deny|forbid)\([^\]]*(clippy|\bwarnings\b)/m.test(view.read(name) ?? ''));
  if (attribute || chosen.some(table => DENIES.test(table))) return 'enforced';
  return declared || upward(file).some(dir => /clippy|-[DW]\s*\w/.test((view.read(at(dir, '.cargo/config.toml')) ?? '').replace(/#.*$/gm, ''))) ? 'other' : 'none';
}

/**
 * `enforced`: rules the project hook runs. `unrun`: rules the hook would not run as the
 * project is laid out. `other`: the project's own arrangement the hook leaves alone.
 * Tool defaults are `none`.
 */
export type Rules = 'enforced' | 'unrun' | 'other' | 'none';
export function projectRules(file: string, language: Language, view: ProjectView): Rules {
  if (language === 'rust') return rustRules(file, view);
  const dirs = upward(file);
  const exists = (...names: string[]) => dirs.some(dir => names.some(name => view.exists(at(dir, name))));
  const contains = (name: string, pattern: RegExp) => dirs.some(dir => pattern.test(view.read(at(dir, name)) ?? ''));
  const run = selectCheckers([file], view).selections.find(s => s.kind === 'lint' && s.source !== 'ecosystem-default');
  if (language === 'python') {
    if (findRuffConfig(dirs[0]!, view)) return run ? 'enforced' : 'unrun';
    return exists('.flake8', '.pylintrc', 'pylintrc') || contains('setup.cfg', /^\s*\[(flake8|pylint)/m)
      || contains('tox.ini', /^\s*\[(flake8|pylint)/m) || contains('pyproject.toml', /^\s*\[tool\.(pylint|flake8)/m) ? 'other' : 'none';
  }
  if (language === 'go') return exists(...GOLANGCI_CONFIGS) ? (run ? 'enforced' : 'unrun') : exists('staticcheck.conf') ? 'other' : 'none';
  let pkg: any;
  try { pkg = JSON.parse(dirs.map(dir => view.read(at(dir, 'package.json'))).find(text => text !== undefined) ?? 'null'); } catch { pkg = undefined; }
  const lint = pkg?.scripts?.lint;
  const scripted = typeof lint === 'string' && !NOT_RULES.test(lint);
  if (run && (run.checker !== 'package-script' || scripted)) return 'enforced';
  if (scripted || pkg?.eslintConfig || exists(...ESLINT_CONFIGS, ...BIOME_CONFIGS)) return 'unrun';
  return exists('.oxlintrc.json') ? 'other' : 'none';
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
    // A Rust file can carry its own crate attribute, so it is judged by itself.
    const place = `${language}:${language === 'rust' ? file : upward(file)[0]}`;
    const rules = seen.get(place) ?? projectRules(file, language, view);
    seen.set(place, rules);
    const kind: AdviceKind | undefined = rules === 'none' ? 'no-rules' : rules === 'unrun' ? 'not-run' : rules === 'enforced' && decision === 'undecided' ? 'checks-off' : undefined;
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
    } catch {
      try { fs.rmSync(temporary, { force: true }); } catch { /* the advice still goes out */ }
    }
  }
  return fresh.map(entry => entry.item);
}

/** Short line for the user. */
export function adviceNotice(advice: readonly Advice[]): string {
  const text: Record<AdviceKind, (name: string) => string> = {
    'no-rules': name => `jstack strongly recommends lint rules for this project: none are set for ${name}.`,
    'not-run': name => `jstack strongly recommends fixing lint enforcement: ${name} lint rules exist but project checks cannot run them.`,
    'checks-off': name => `jstack strongly recommends turning project checks on: ${name} lint rules exist but nothing enforces them (/jstack:project-checks).`,
  };
  return advice.map(a => text[a.kind](NAMES[a.language])).join('\n');
}

/** Instruction for the model, which has to carry the recommendation to the user. */
export function adviceContext(advice: readonly Advice[], damagedState = false): string {
  const lines = advice.map(a => {
    const where = `${a.paths.slice(0, 3).join(', ')}${a.paths.length > 3 ? ` and ${a.paths.length - 3} more` : ''}`;
    const name = NAMES[a.language];
    if (a.kind === 'no-rules') return `- ${name}: no project lint rules govern ${where}; tool defaults are all that could check it.`;
    if (a.kind === 'checks-off') return `- ${name}: lint rules govern ${where}, but project checks are off, so nothing enforces them.`;
    return `- ${name}: lint rules exist for ${where}, but the project check would not run them (no manifest it recognizes, or a lint script that runs no linter).`;
  });
  return [
    '[STRONGLY RECOMMENDED] Set lint rules that fit this project and enforce them.',
    ...lines,
    'Tell the user this in your next reply and recommend doing it now; do not drop it because the current task is something else.',
    'To set rules, follow the lint rule setup procedure of the repository-setup skill (skills/setup/references/lint-setup.md): derive them from this code base, do not paste a generic preset.',
    'Do not create or change configuration, install tools, or turn checks on without the user\'s approval.',
    'If the user does not want this recommendation here, record that with /jstack:project-checks advice off (or `jst project-hooks advice off`). It silences only the recommendation; project checks stay as they are. "Later" is not a no.',
    ...(damagedState ? ['The project check state file is damaged, so advice off will fail until the user chooses a decision again with /jstack:project-checks. Do not choose it for them.'] : []),
  ].join('\n');
}
