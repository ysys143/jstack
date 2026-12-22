/**
 * Pure checker selection from changed paths and the nearest owning subproject.
 * Configuration existence alone never selects a language: only changed files do.
 * All paths are root-relative with forward slashes; the view is injected.
 * Checks declared in an approved `.jstack/project.json` are selected the same way: only
 * when a changed path matches the check's own globs.
 */
import { posix } from 'node:path';
import { FILES_PLACEHOLDER, PROJECT_CONFIG_PATH, coveredBy, readProjectConfig, type DeclaredCheck, type ProjectConfig, type UnavailablePolicy } from './project_config.js';

export interface ProjectView {
  exists(relative: string): boolean;
  /** UTF-8 contents of a small configuration file, or undefined when absent/unreadable. */
  read(relative: string): string | undefined;
}
export type Language = 'python' | 'javascript' | 'go' | 'rust';
/** A declared project check is not tied to one language. */
export type SelectionLanguage = Language | 'project';
export type CheckerId = 'ruff' | 'eslint' | 'biome' | 'package-script' | 'go-vet' | 'golangci-lint' | 'clippy' | 'mypy' | 'pyright' | 'ty' | 'declared';
export type ActionKind = 'lint' | 'format' | 'typecheck' | 'test';
export interface Selection {
  /** Stable key `<subproject>#<checker>#<kind>` used for batching and deduplication. */
  id: string; subproject: string; language: SelectionLanguage; checker: CheckerId; kind: ActionKind;
  /** Executable the dispatcher must find before running; absence is an unknown result. */
  tool: string;
  /** Command with argv semantics (no shell), run with cwd = subproject. Paths are subproject-relative. */
  argv: string[];
  paths: string[];
  /** False when the tool cannot be restricted to paths (package scripts, clippy). */
  pathScoped: boolean;
  /**
   * Set for a type checker that is run after an edit although it reads the whole project:
   * an edit to one module can break callers that were not touched. Its result is compared
   * with a snapshot taken before the edit instead of being reported whole. Independent of
   * `pathScoped`; a path-scoped linter and a dependency-aware type checker are different things.
   */
  incremental?: 'dependency';
  source: 'project-script' | 'project-config' | 'ecosystem-default' | 'project-declared';
  /** Run instead when `tool` is absent; the configured rules then stay unchecked and say so. */
  fallback?: { tool: string; argv: string[] };
  /** From `.jstack/project.json`: how long the command may run before its result is judged. */
  timeoutMs?: number;
  /** From `.jstack/project.json`: whether a missing tool or a timeout blocks (`deny`) or stays unknown. */
  unavailable?: UnavailablePolicy;
  /** A declared check runs only while the configuration digest matches the user's approval. */
  declared?: { id: string; digest: string };
}
export type GapKind = 'missing-manifest' | 'no-configured-checker' | 'standalone-script' | 'uncertain-path' | 'invalid-project-config';
export interface Gap {
  kind: GapKind; language?: Language; subproject?: string; paths: string[]; message: string;
  /** A proposal that needs separate user authorization before any file is created. */
  offer?: 'create-pyproject' | 'create-package-json' | 'configure-linter';
}
export interface SelectionResult { selections: Selection[]; gaps: Gap[]; ignored: string[]; }
export interface SelectOptions {
  formatOptIn?: boolean;
  /**
   * Right after an edit: only checkers that look at the changed files (or their Go packages)
   * and finish in about a second, measured on real projects, plus the project's own Python type
   * checker marked `incremental` (its cost is bounded at run time). Package scripts and Clippy
   * wait for the commit. No gap is reported; the commit boundary reports them.
   */
  afterEdit?: boolean;
}

const EXTENSIONS: Record<string, Language> = {
  '.py': 'python', '.pyi': 'python',
  '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.ts': 'javascript', '.tsx': 'javascript', '.mts': 'javascript', '.cts': 'javascript',
  '.go': 'go', '.rs': 'rust',
};
const MANIFESTS: Record<Language, readonly string[]> = {
  python: ['pyproject.toml', 'setup.py', 'setup.cfg'],
  javascript: ['package.json'],
  go: ['go.mod'],
  rust: ['Cargo.toml'],
};
export const ESLINT_CONFIGS = ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', 'eslint.config.mts', 'eslint.config.cts',
  '.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.yaml', '.eslintrc.yml'];
export const BIOME_CONFIGS = ['biome.json', 'biome.jsonc'];
export const GOLANGCI_CONFIGS = ['.golangci.yml', '.golangci.yaml', '.golangci.toml', '.golangci.json'];
const PYTHON_PROJECT_SIGNS = ['requirements.txt', 'Pipfile', 'setup.py', 'setup.cfg', 'uv.lock', 'poetry.lock'];

const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const dirname = (rel: string) => { const i = rel.lastIndexOf('/'); return i < 0 ? '' : rel.slice(0, i); };
const extname = (rel: string) => { const base = rel.slice(rel.lastIndexOf('/') + 1); const i = base.lastIndexOf('.'); return i <= 0 ? '' : base.slice(i).toLowerCase(); };
function ancestors(dir: string): string[] {
  const out = [dir]; while (dir) { dir = dirname(dir); out.push(dir); } return out;
}
/** Path of a root-relative file as seen from a subproject directory; may climb out of it. */
const relativeTo = (sub: string, rel: string) => (sub ? posix.relative(sub, rel) : rel);

/** Normalize a root-relative path; undefined when it is absolute, escapes, or is unclear. */
export function normalizeRelative(input: string): string | undefined {
  if (!input || input.includes('\0') || /^[A-Za-z]:/.test(input) || input.startsWith('/') || input.startsWith('\\')) return undefined;
  const parts: string[] = [];
  for (const part of input.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') return undefined;
    parts.push(part);
  }
  return parts.length ? parts.join('/') : undefined;
}
export function classifyPath(relative: string): Language | undefined { return EXTENSIONS[extname(relative)]; }

/** Nearest ancestor directory (including the file's own directory) holding a manifest for the language. */
export function findSubproject(relative: string, language: Language, view: ProjectView): string | undefined {
  for (const dir of ancestors(dirname(relative))) if (MANIFESTS[language].some(m => view.exists(join(dir, m)))) return dir;
  return undefined;
}
/** Search from the subproject up to the root; monorepos often keep lint config at the root. */
function findUp(start: string, names: readonly string[], view: ProjectView): string | undefined {
  for (const dir of ancestors(start)) for (const name of names) if (view.exists(join(dir, name))) return join(dir, name);
  return undefined;
}
/** Directory-by-directory, as Ruff resolves it: a pyproject.toml without [tool.ruff] does not shadow a parent's. */
export function findRuffConfig(start: string, view: ProjectView): string | undefined {
  for (const dir of ancestors(start)) {
    for (const name of ['ruff.toml', '.ruff.toml']) if (view.exists(join(dir, name))) return join(dir, name);
    if (/^\s*\[tool\.ruff(\.|\])/m.test(view.read(join(dir, 'pyproject.toml')) ?? '')) return join(dir, 'pyproject.toml');
  }
  return undefined;
}
/** Type checkers in the order chosen when one directory configures several; only one runs. */
const TYPE_CHECKERS: { checker: 'mypy' | 'pyright' | 'ty'; files: string[]; table: RegExp; argv: string[] }[] = [
  { checker: 'mypy', files: ['mypy.ini', '.mypy.ini'], table: /^\s*\[tool\.mypy(\.|\])/m, argv: ['mypy', '.'] },
  { checker: 'pyright', files: ['pyrightconfig.json'], table: /^\s*\[tool\.pyright(\.|\])/m, argv: ['pyright'] },
  { checker: 'ty', files: ['ty.toml'], table: /^\s*\[tool\.ty(\.|\])/m, argv: ['ty', 'check'] },
];
/** The `[tool.mypy]`, `[mypy]` or `mypy.ini` section text, where the project may name its own targets. */
function mypySection(dir: string, view: ProjectView): string {
  const ini = (text: string, header: RegExp) => { const m = header.exec(text); if (!m) return ''; const rest = text.slice(m.index + m[0].length); const next = /^\s*\[/m.exec(rest); return next ? rest.slice(0, next.index) : rest; };
  return [ini(view.read(join(dir, 'pyproject.toml')) ?? '', /^\s*\[tool\.mypy\][^\n]*$/m), ini(view.read(join(dir, 'mypy.ini')) ?? '', /^\s*\[mypy\][^\n]*$/m),
    ini(view.read(join(dir, '.mypy.ini')) ?? '', /^\s*\[mypy\][^\n]*$/m), ini(view.read(join(dir, 'setup.cfg')) ?? '', /^\s*\[mypy\][^\n]*$/m)].join('\n');
}
/** mypy given a path ignores the project's own `files`, `packages` and `modules`: leave the target to the project when it names one. */
const namesTargets = (section: string) => /^\s*(files|packages|modules)\s*=/m.test(section);
/** The type checker the project already configures, nearest directory first; run from that directory. */
export function findTypeChecker(start: string, view: ProjectView): { checker: 'mypy' | 'pyright' | 'ty'; dir: string; argv: string[] } | undefined {
  for (const dir of ancestors(start)) {
    const pyproject = view.read(join(dir, 'pyproject.toml')) ?? '';
    const setupCfg = view.read(join(dir, 'setup.cfg')) ?? '';
    for (const tc of TYPE_CHECKERS) {
      const configured = tc.files.some(name => view.exists(join(dir, name))) || tc.table.test(pyproject)
        || (tc.checker === 'mypy' && /^\s*\[mypy(\]|-)/m.test(setupCfg));
      if (configured) return { checker: tc.checker, dir, argv: tc.checker === 'mypy' && namesTargets(mypySection(dir, view)) ? ['mypy'] : tc.argv };
    }
  }
  return undefined;
}
function parseJson(text: string | undefined): Record<string, unknown> | undefined {
  if (text === undefined) return undefined;
  try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined; } catch { return undefined; }
}
function packageRunner(sub: string, view: ProjectView): string {
  if (findUp(sub, ['pnpm-lock.yaml'], view)) return 'pnpm';
  if (findUp(sub, ['yarn.lock'], view)) return 'yarn';
  if (findUp(sub, ['bun.lock', 'bun.lockb'], view)) return 'bun';
  return 'npm';
}

interface Group { language: Language; subproject: string; paths: string[]; }
type Choose = (group: Group, view: ProjectView, options: SelectOptions) => { selections: Omit<Selection, 'id'>[]; gaps: Gap[] };

const choosePython: Choose = ({ subproject, paths }, view, options) => {
  const rel = paths.map(p => relativeTo(subproject, p));
  const pyproject = view.read(join(subproject, 'pyproject.toml'));
  const ruffConfig = findRuffConfig(subproject, view);
  const typed = findTypeChecker(subproject, view);
  const gaps: Gap[] = [];
  if (options.afterEdit) {
    // The type checker the project configures does not depend on Ruff being configured.
    const selections: Omit<Selection, 'id'>[] = [];
    if (ruffConfig) selections.push({ subproject, language: 'python', checker: 'ruff', kind: 'lint', tool: 'ruff', argv: ['ruff', 'check', '--', ...rel], paths, pathScoped: true, source: 'project-config' });
    if (typed) selections.push(incrementalTypeCheck(typed, paths));
    return { selections, gaps: [] };
  }
  if (pyproject === undefined) gaps.push({ kind: 'missing-manifest', language: 'python', subproject, paths, offer: 'create-pyproject',
    message: `Python subproject '${subproject || '.'}' has no pyproject.toml; offer to create one after examining its Python version, dependencies, and layout` });
  if (!ruffConfig) {
    gaps.push({ kind: 'no-configured-checker', language: 'python', subproject, paths, offer: 'configure-linter',
      message: `no Ruff configuration found for '${subproject || '.'}'; lint result is unknown, not a pass` });
    return { selections: [], gaps };
  }
  const selections: Omit<Selection, 'id'>[] = [{ subproject, language: 'python', checker: 'ruff', kind: 'lint', tool: 'ruff', argv: ['ruff', 'check', '--', ...rel], paths, pathScoped: true, source: 'project-config' }];
  // Whole project, not the changed files: a type error usually shows up in a caller.
  if (typed) selections.push({ subproject: typed.dir, language: 'python', checker: typed.checker, kind: 'typecheck', tool: typed.argv[0]!, argv: typed.argv, paths, pathScoped: false, source: 'project-config' });
  if (options.formatOptIn) selections.push({ subproject, language: 'python', checker: 'ruff', kind: 'format', tool: 'ruff', argv: ['ruff', 'format', '--', ...rel], paths, pathScoped: true, source: 'project-config' });
  return { selections, gaps };
};

/**
 * The checker's own command with output that can be told apart per diagnostic. mypy runs as
 * its plain command: its incremental cache makes a rerun fast and gives the result of a full
 * run. The mypy daemon was measured and rejected: after an update it reports a different set
 * of errors than a full run (it drops "unused type: ignore" errors and adds others in files
 * that did not change), so a snapshot and a later result would not be comparable.
 */
const MYPY_OUTPUT = ['--show-error-codes', '--no-error-summary', '--no-color-output', '--no-pretty'];
function incrementalTypeCheck(typed: { checker: 'mypy' | 'pyright' | 'ty'; dir: string; argv: string[] }, paths: string[]): Omit<Selection, 'id'> {
  const target = typed.argv.slice(1);
  const base = { subproject: typed.dir, language: 'python' as const, checker: typed.checker, kind: 'typecheck' as const, paths, pathScoped: false, incremental: 'dependency' as const, source: 'project-config' as const };
  if (typed.checker === 'mypy') return { ...base, tool: 'mypy', argv: ['mypy', ...target, ...MYPY_OUTPUT] };
  if (typed.checker === 'pyright') return { ...base, tool: 'pyright', argv: ['pyright', '--outputjson'] };
  return { ...base, tool: 'ty', argv: ['ty', 'check', '--output-format', 'concise'] };
}

const chooseJavaScript: Choose = ({ subproject, paths }, view, options) => {
  const rel = paths.map(p => relativeTo(subproject, p));
  const pkg = parseJson(view.read(join(subproject, 'package.json')));
  const scripts = pkg && typeof pkg.scripts === 'object' && pkg.scripts ? pkg.scripts as Record<string, unknown> : {};
  const runner = packageRunner(subproject, view);
  const selections: Omit<Selection, 'id'>[] = [];
  if (options.afterEdit) {
    // The lint script may run the whole repository (tests included); the linter itself can take just these files.
    if (findUp(subproject, BIOME_CONFIGS, view)) selections.push({ subproject, language: 'javascript', checker: 'biome', kind: 'lint', tool: 'npx', argv: ['npx', '--no-install', 'biome', 'lint', '--no-errors-on-unmatched', '--', ...rel], paths, pathScoped: true, source: 'project-config' });
    else if (findUp(subproject, ESLINT_CONFIGS, view) || (pkg && 'eslintConfig' in pkg)) selections.push({ subproject, language: 'javascript', checker: 'eslint', kind: 'lint', tool: 'npx', argv: ['npx', '--no-install', 'eslint', '--', ...rel], paths, pathScoped: true, source: 'project-config' });
    return { selections, gaps: [] };
  }
  if (typeof scripts.lint === 'string') {
    selections.push({ subproject, language: 'javascript', checker: 'package-script', kind: 'lint', tool: runner, argv: [runner, 'run', 'lint'], paths, pathScoped: false, source: 'project-script' });
  } else if (findUp(subproject, BIOME_CONFIGS, view)) {
    selections.push({ subproject, language: 'javascript', checker: 'biome', kind: 'lint', tool: 'npx', argv: ['npx', '--no-install', 'biome', 'lint', '--no-errors-on-unmatched', '--', ...rel], paths, pathScoped: true, source: 'project-config' });
  } else if (findUp(subproject, ESLINT_CONFIGS, view) || (pkg && 'eslintConfig' in pkg)) {
    selections.push({ subproject, language: 'javascript', checker: 'eslint', kind: 'lint', tool: 'npx', argv: ['npx', '--no-install', 'eslint', '--', ...rel], paths, pathScoped: true, source: 'project-config' });
  }
  if (typeof scripts.typecheck === 'string') selections.push({ subproject, language: 'javascript', checker: 'package-script', kind: 'typecheck', tool: runner, argv: [runner, 'run', 'typecheck'], paths, pathScoped: false, source: 'project-script' });
  if (options.formatOptIn && typeof scripts.format === 'string') selections.push({ subproject, language: 'javascript', checker: 'package-script', kind: 'format', tool: runner, argv: [runner, 'run', 'format'], paths, pathScoped: false, source: 'project-script' });
  const gaps: Gap[] = selections.some(s => s.kind === 'lint') ? [] : [{ kind: 'no-configured-checker', language: 'javascript', subproject, paths, offer: 'configure-linter',
    message: `no lint script, Biome, or ESLint configuration found for '${subproject || '.'}'; lint result is unknown, not a pass` }];
  return { selections, gaps };
};

const chooseGo: Choose = ({ subproject, paths }, view) => {
  const packages = [...new Set(paths.map(p => dirname(relativeTo(subproject, p))))].sort().map(d => (d ? `./${d}` : '.'));
  // A golangci configuration is the project's chosen rule set; go vet alone would not enforce it.
  const selection: Omit<Selection, 'id'> = findUp(subproject, GOLANGCI_CONFIGS, view)
    ? { subproject, language: 'go', checker: 'golangci-lint', kind: 'lint', tool: 'golangci-lint', argv: ['golangci-lint', 'run', ...packages], paths, pathScoped: true, source: 'project-config', fallback: { tool: 'go', argv: ['go', 'vet', ...packages] } }
    : { subproject, language: 'go', checker: 'go-vet', kind: 'lint', tool: 'go', argv: ['go', 'vet', ...packages], paths, pathScoped: true, source: 'ecosystem-default' };
  return { selections: [selection], gaps: [] };
};

const chooseRust: Choose = ({ subproject, paths }, _view, options) => options.afterEdit ? { selections: [], gaps: [] } : ({
  selections: [{ subproject, language: 'rust', checker: 'clippy', kind: 'lint', tool: 'cargo', argv: ['cargo', 'clippy', '--no-deps', '--quiet'], paths, pathScoped: false, source: 'ecosystem-default' }], gaps: [],
});

const CHOOSERS: Record<Language, Choose> = { python: choosePython, javascript: chooseJavaScript, go: chooseGo, rust: chooseRust };

/** Missing manifest: a Python file with project signs is a project; a lone script is not. */
function orphanGap(language: Language, paths: string[], view: ProjectView): Gap {
  if (language === 'python') {
    const dir = dirname(paths[0]!);
    const projectLike = PYTHON_PROJECT_SIGNS.some(name => findUp(dir, [name], view) !== undefined) || paths.some(p => view.exists(join(dirname(p), '__init__.py')));
    return projectLike
      ? { kind: 'missing-manifest', language, paths, offer: 'create-pyproject', message: 'Python files without pyproject.toml; offer to create one after examining the existing Python version, packages, dependencies, and layout' }
      : { kind: 'standalone-script', language, paths, message: 'standalone Python script without a project manifest; no package scaffolding is required and no lint result is claimed' };
  }
  const manifest = MANIFESTS[language][0]!;
  return { kind: 'missing-manifest', language, paths, ...(language === 'javascript' ? { offer: 'create-package-json' as const } : {}),
    message: `${language} files without ${manifest}; configured checks cannot be selected and no lint result is claimed` };
}

export function selectCheckers(changedPaths: readonly string[], view: ProjectView, options: SelectOptions = {}): SelectionResult {
  const groups = new Map<string, Group>(); const orphans = new Map<Language, string[]>();
  const project = readProjectConfig(view);
  const phase = options.afterEdit ? 'edit' : 'commit';
  const declaredFor = project.status === 'ok' ? project.config.checks.filter(c => c.on.includes(phase)) : [];
  const gaps: Gap[] = []; const ignored: string[] = []; const uncertain: string[] = [];
  for (const input of changedPaths) {
    const rel = normalizeRelative(input);
    if (!rel) { uncertain.push(input); continue; }
    const language = classifyPath(rel);
    if (!language) { ignored.push(rel); continue; }
    const subproject = findSubproject(rel, language, view);
    if (subproject === undefined) { orphans.set(language, [...(orphans.get(language) ?? []), rel]); continue; }
    const key = `${language}\0${subproject}`;
    const group = groups.get(key) ?? { language, subproject, paths: [] };
    if (!group.paths.includes(rel)) group.paths.push(rel);
    groups.set(key, group);
  }
  if (uncertain.length) gaps.push({ kind: 'uncertain-path', paths: uncertain, message: 'some changed paths could not be resolved inside the project; no check is claimed for them' });
  const selections: Selection[] = [];
  for (const group of [...groups.values()].sort((a, b) => a.subproject.localeCompare(b.subproject) || a.language.localeCompare(b.language))) {
    group.paths.sort();
    const chosen = CHOOSERS[group.language](group, view, options);
    for (const s of chosen.selections) selections.push({ ...s, id: `${s.subproject || '.'}#${s.checker}#${s.kind}` });
    gaps.push(...chosen.gaps);
  }
  // A path a declared check of this phase covers is checked by the project's own command.
  for (const [language, paths] of orphans) {
    const left = paths.filter(p => !declaredFor.some(check => coveredBy(check, p)));
    if (left.length) gaps.push(orphanGap(language, left.sort(), view));
  }
  if (project.status === 'invalid' && changedPaths.length)
    gaps.push({ kind: 'invalid-project-config', paths: [PROJECT_CONFIG_PATH],
      message: `${PROJECT_CONFIG_PATH} ${project.error}; its declared checks did not run and their result is unknown` });
  if (project.status === 'ok') {
    selections.push(...declaredSelections(declaredFor, changedPaths, project.config, project.digest));
    for (const s of selections) applyPolicy(s, project.config);
  }
  return { selections, gaps, ignored: ignored.sort() };
}

/** Expand `{files}` into the matched files, relative to the check's working directory. */
function declaredSelections(checks: readonly DeclaredCheck[], changedPaths: readonly string[], config: ProjectConfig, digest: string): Selection[] {
  const normalized = [...new Set(changedPaths.map(normalizeRelative).filter((p): p is string => p !== undefined))].sort();
  const out: Selection[] = [];
  for (const check of checks) {
    const paths = normalized.filter(p => coveredBy(check, p));
    if (!paths.length) continue;
    const argv = check.run.flatMap(a => (a === FILES_PLACEHOLDER ? paths.map(p => relativeTo(check.cwd, p)) : [a]));
    out.push({ id: `${check.cwd || '.'}#declared:${check.id}#lint`, subproject: check.cwd, language: 'project', checker: 'declared', kind: 'lint',
      tool: check.run[0]!, argv, paths, pathScoped: check.run.includes(FILES_PLACEHOLDER), source: 'project-declared',
      timeoutMs: (check.timeoutSeconds ?? config.timeoutSeconds) * 1000, declared: { id: check.id, digest } });
  }
  return out;
}
function applyPolicy(selection: Selection, config: ProjectConfig): void {
  selection.timeoutMs ??= config.timeoutSeconds * 1000;
  selection.unavailable = config.unavailable;
}

/** Root-relative configuration and lock paths relevant to the selected subprojects, for fingerprinting. */
export function relevantConfigPaths(result: SelectionResult, view: ProjectView): string[] {
  const names = ['pyproject.toml', 'setup.cfg', 'setup.py', 'ruff.toml', '.ruff.toml', 'mypy.ini', '.mypy.ini', 'pyrightconfig.json', 'ty.toml', 'package.json', ...BIOME_CONFIGS, ...ESLINT_CONFIGS,
    'go.mod', 'go.sum', ...GOLANGCI_CONFIGS, 'Cargo.toml', 'Cargo.lock', 'clippy.toml', 'uv.lock', 'poetry.lock', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock'];
  const out = new Set<string>();
  const subs = new Set([...result.selections.map(s => s.subproject), ...result.gaps.flatMap(g => (g.subproject !== undefined ? [g.subproject] : []))]);
  for (const sub of subs) for (const dir of ancestors(sub)) for (const name of names) if (view.exists(join(dir, name))) out.add(join(dir, name));
  if (view.exists(PROJECT_CONFIG_PATH)) out.add(PROJECT_CONFIG_PATH);
  return [...out].sort();
}
