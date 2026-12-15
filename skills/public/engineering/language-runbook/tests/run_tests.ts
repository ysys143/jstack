/** Owning contracts for language-runbook: the manifest router, the runbook contract, user runbook precedence, and the moved TypeScript and Vercel React content. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check_body_deletion, check_contract_coverage, check_no_constant_assertions, check_ref_contracts, check_skill_body, check_total, split_frontmatter, type Result } from '../../../../_suite_lib.js';

const SUITE_FILE = fileURLToPath(import.meta.url), ROOT = dirname(dirname(SUITE_FILE)), SKILLS = dirname(ROOT);
const RUNBOOKS = join(ROOT, 'runbooks'), RULES_DIR = join(ROOT, 'rules');
const SKILL_FLOOR = 4400, BODY_MIN = 46, TOTAL = 159;
const PER_FILE: Record<string, number> = { "SKILL.md": 46, "NOTICE": 9, "LICENSE.vercel-agent-skills": 1, "UPSTREAM.sha256": 3, "rules/_sections.md": 1, "references/typescript-patterns.md": 3, "references/react-applying.md": 3, "runbooks/c.md": 8, "runbooks/fastapi.md": 8, "runbooks/java.md": 8, "runbooks/python.md": 8, "runbooks/rust.md": 8, "runbooks/spring.md": 8, "runbooks/typescript.md": 18, "runbooks/react.md": 14 };
const results: Result[] = [];
function check(name: string, ok: unknown, detail: unknown = ''): void { results.push([name, Boolean(ok), detail]); console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + String(detail) : ''}`); }
const read = (path: string) => existsSync(path) ? readFileSync(path, 'utf8') : '';
const list = (dir: string) => existsSync(dir) ? readdirSync(dir).sort() : [];
const flat = (text: string) => text.replace(/\s+/g, ' ');
const width = (text: string) => [...text].reduce((sum, char) => sum + (/[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿가-힣豈-﫿＀-｠￠-￦]/.test(char) ? 2 : 1), 0);
const sectionOf = (text: string, heading: string) => { const start = text.indexOf(`\n## ${heading}\n`); if (start < 0) return ''; const rest = text.slice(start + heading.length + 5); const end = rest.search(/\n## /); return end < 0 ? rest : rest.slice(0, end); };
const diff = (a: Set<string>, b: Set<string>) => [...a].filter(x => !b.has(x)).sort();

const [fm, rawBody] = split_frontmatter(read(join(ROOT, 'SKILL.md')));
const skill = flat(rawBody), notice = read(join(ROOT, 'NOTICE')), noticeFlat = flat(notice);

// Router: every table row names an existing runbook, and every runbook is reachable from a row.
const NEW = ['c', 'fastapi', 'java', 'python', 'rust', 'spring'], MOVED = ['react', 'typescript'];
const phase0 = sectionOf(rawBody, 'Phase 0: route by the edited file — load only what matches');
const rows = phase0.split('\n').filter(line => /^\| `/.test(line));
const routed = new Set(rows.flatMap(row => [...row.matchAll(/`runbooks\/([a-z]+)\.md`/g)].map(match => match[1])));
const files = new Set(list(RUNBOOKS).filter(name => name.endsWith('.md')).map(name => name.slice(0, -3)));
check('Router: every routed runbook exists', routed.size > 0 && !diff(routed, files).length, `missing ${diff(routed, files)}`);
check('Router: every runbook is reachable from a row', files.size > 0 && !diff(files, routed).length, `unreachable ${diff(files, routed)}`);
check('Router: the runbook set is the six written stacks plus the two moved ones', JSON.stringify([...files].sort()) === JSON.stringify([...NEW, ...MOVED].sort()), [...files].join(','));
const ROWS: [string, string][] = [
  ['Java row detects Maven and Gradle and loads spring.md on Spring Boot', '| `pom.xml` · `build.gradle` · `build.gradle.kts` | `runbooks/java.md` | `runbooks/spring.md` when `org.springframework.boot` is a dependency |'],
  ['Python row detects pyproject, setup.py and requirements and loads fastapi.md on FastAPI', '| `pyproject.toml` · `setup.py` · `requirements*.txt` | `runbooks/python.md` | `runbooks/fastapi.md` when `fastapi` is a dependency |'],
  ['Rust row detects Cargo.toml', '| `Cargo.toml` | `runbooks/rust.md` | none |'],
  ['C row requires *.c beside a Makefile', '| `CMakeLists.txt` · `configure.ac` · `meson.build` · `Makefile` **with `*.c`** | `runbooks/c.md` | none |'],
  ['TypeScript row loads react.md when react is a dependency', '| `tsconfig.json` | `runbooks/typescript.md` | `runbooks/react.md` when `react` is a dependency |'],
  ['React without tsconfig loads only react.md', '| `package.json` with `react` and no `tsconfig.json` | none | `runbooks/react.md` |'],
];
for (const [name, needle] of ROWS) check(`Router: ${name}`, rows.some(row => row === needle), rows.some(row => row === needle) ? '' : `missing row: ${needle.slice(0, 50)}`);
check('Router: the table has exactly six rows', rows.length === 6, `${rows.length} rows`);
const ROUTER: [string, string][] = [
  ['walks up from the edited file to the nearest manifest', 'Start at the directory of the file being edited and walk up to the nearest directory that holds a manifest from this table'],
  ['in a monorepo the nearest manifest decides', 'in a monorepo that nearest manifest decides, not the repository root'],
  ['a Makefile alone decides nothing', '**`Makefile` alone decides nothing.**'],
  ['a mixed C/C++ tree is asked, not guessed', 'A mixed C/C++ tree is a question for the user, not a guess.'],
  ['at most one language layer with its framework layers', '**Load at most one language layer and its detected framework layers.**'],
  ['no match stops without general advice', '**No match: say so and stop.**'],
  ['unsupported stacks get no substitute advice', 'do not substitute general advice'],
  ['ambiguous detection is asked', '**Detection is ambiguous: ask.**'],
];
for (const [name, needle] of ROUTER) check(`Router: ${name}`, skill.includes(needle), skill.includes(needle) ? '' : `missing: ${needle.slice(0, 60)}`);

// User runbooks: precedence, overlay semantics, the recording procedure, and the bundle stays read-only.
const USER: [string, string][] = [
  ['precedence is profile, then user, then bundled', '**Apply in this order: the profile runbook, then the user runbook, then the bundled runbook.**'],
  ['user runbook path', '`~/.jstack/runbooks/<stack>.md`'],
  ['profile runbook path', '`~/.jstack/profiles/<name>/runbooks/<stack>.md`'],
  ['profile name comes from JSTACK_PROFILE, else the default profile', '`JSTACK_PROFILE`, else the `defaultProfile` setting of jstack\'s config file'],
  ['user runbooks are read only for routed stacks', 'Read user and profile runbooks only for stacks the router selected.'],
  ['layers overlay rule by rule', 'The layers overlay rule by rule; no file replaces another whole.'],
  ['same ID replaces the bundled rule', '**Same ID replaces.**'],
  ['new ID adds a rule', '**New ID adds.**'],
  ['disable needs a reason', '**`disable: <ID>` needs a reason.**'],
  ['a disable without a reason is ignored and reported', 'Without one, ignore the entry and tell the user.'],
  ['replaced and disabled rules are announced in one line', 'state in one line which bundled rules a user or profile runbook replaced or disabled'],
  ['the write target is announced before writing', '**Announce the target in one line before writing**'],
  ['user entries carry the four fields plus date and origin', '`Rule`, `Why`, `Check`, `Source`, then `Added` (the date) and `Origin: user instruction`'],
  ['a conflicting entry is replaced only after asking', '**On a conflict, ask before replacing.**'],
  ['the bundle and the plugin cache are never edited', '**Never edit bundled runbooks, `rules/`, or any file in the installed plugin cache.**'],
];
for (const [name, needle] of USER) check(`User runbooks: ${name}`, skill.includes(needle), skill.includes(needle) ? '' : `missing: ${needle.slice(0, 60)}`);

// Runbook contract: three sections, four-field rules, stable IDs, links to the TDD guide and the lint setup.
const TDD: Record<string, string[]> = { c: ['c'], fastapi: ['python'], java: ['java'], python: ['python'], rust: ['rust'], spring: ['java'], typescript: ['typescript'], react: ['typescript', 'javascript'] };
const FIELDS = ['Rule', 'Why', 'Check', 'Source'], CHECK_KIND = /^(lint|flag|test|search): \S/, NONE = /^none: (.{20,})$/;
const ids: string[] = [], badShape: string[] = [], badId: string[] = [], badCheck: string[] = [], badSource: string[] = [], badCount: string[] = [];
for (const stem of [...files].sort()) {
  const text = read(join(RUNBOOKS, `${stem}.md`));
  check(`Contract: ${stem}.md has a Project commands section`, sectionOf(text, 'Project commands').trim().length > 80);
  const links = sectionOf(text, 'Links'), want = TDD[stem] ?? [];
  const targets = [...links.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);
  const linked = want.every(lang => targets.includes(`../../tdd/langs/${lang}.md`)) && targets.includes('../../setup/references/lint-setup.md');
  check(`Contract: ${stem}.md links its test-driven-development guide and the lint setup`, want.length > 0 && linked, targets.join(', '));
  check(`Contract: ${stem}.md link targets exist`, targets.length > 0 && targets.every(target => existsSync(resolve(RUNBOOKS, target))), targets.filter(target => !existsSync(resolve(RUNBOOKS, target))).join(', '));
  if (MOVED.includes(stem)) continue;
  const rules = sectionOf(text, 'Rules'), entries = rules.split(/\n(?=### )/).filter(part => part.startsWith('### '));
  if (entries.length < 5 || entries.length > 12) badCount.push(`${stem}:${entries.length}`);
  for (const entry of entries) {
    const id = entry.slice(4, entry.indexOf('\n')).trim(); ids.push(id);
    if (!new RegExp(`^${stem}\\.[a-z0-9]+(-[a-z0-9]+)*$`).test(id)) badId.push(id);
    const fields = [...entry.matchAll(/^- \*\*([A-Za-z]+):\*\* (.+)$/gm)];
    if (JSON.stringify(fields.map(match => match[1])) !== JSON.stringify(FIELDS) || fields.some(match => match[2].trim().length < 10)) { badShape.push(id); continue; }
    const value = fields[2][2].trim();
    if (!CHECK_KIND.test(value) && !NONE.test(value)) badCheck.push(id);
    if (!/https:\/\/\S+/.test(fields[3][2])) badSource.push(id);
  }
}
check('Contract: every written rule has Rule, Why, Check and Source in that order', ids.length > 0 && !badShape.length, badShape.join(', '));
check('Contract: every rule ID is <stack>.<kebab-name>', ids.length > 0 && !badId.length, badId.join(', '));
check('Contract: every Check names a lint, flag, test or search, or says none with a reason', ids.length > 0 && !badCheck.length, badCheck.join(', '));
check('Contract: every Source cites a primary source URL', ids.length > 0 && !badSource.length, badSource.join(', '));
check('Contract: each written runbook holds 5 to 12 rules', !badCount.length, badCount.join(', '));
const tsIds = [...sectionOf(read(join(RUNBOOKS, 'typescript.md')), 'Rule IDs').matchAll(/^\| `(typescript\.[^`]+)` \|/gm)].map(match => match[1]);
check('Contract: typescript.md names a stable ID for each of its 18 rules', tsIds.length === 18 && tsIds.every(id => /^typescript\.[a-z0-9]+(-[a-z0-9]+)*$/.test(id)), `${tsIds.length} IDs`);
const tsTable = [...read(join(RUNBOOKS, 'typescript.md')).matchAll(/^\| `typescript\.[^`]+` \| ([^|]+) \|$/gm)].map(match => match[1].trim()).filter(name => !name.startsWith('Boundary discipline:'));
check('Contract: every typescript.md table rule has an ID row', tsTable.length === 13 && tsTable.every(name => read(join(RUNBOOKS, 'typescript.md')).includes(`| ${name} |`)), `${tsTable.length} named`);
const reactFiles = list(RULES_DIR).filter(name => name.endsWith('.md') && !name.startsWith('_'));
const reactIds = reactFiles.map(name => `react.${name.slice(0, -3)}`);
check('Contract: react.md derives rule IDs from rule file names', read(join(RUNBOOKS, 'react.md')).includes('Its ID is `react.`') && reactIds.every(id => /^react\.[a-z0-9]+(-[a-z0-9]+)*$/.test(id)), `${reactIds.length} IDs`);
const allIds = [...ids, ...tsIds, ...reactIds];
check('Contract: rule IDs are unique across all runbooks', allIds.length > 100 && new Set(allIds).size === allIds.length, `${allIds.length} IDs, ${new Set(allIds).size} distinct`);
check('Contract: only the moved runbooks lack a Rules section', [...files].filter(stem => !sectionOf(read(join(RUNBOOKS, `${stem}.md`)), 'Rules').trim()).sort().join(',') === MOVED.join(','));
check('Contract: SKILL.md declares the moved runbooks and their Rule IDs section', skill.includes('`runbooks/typescript.md` and `runbooks/react.md` moved here without rewording') && skill.includes('each has a `## Rule IDs` section'));
const CONTRACT: [string, string][] = [
  ['three sections are named', '**`## Project commands`**'],
  ['Check kinds are listed', 'begins with `lint:`, `flag:`, `test:` or `search:`'],
  ['none needs a reason', '`none:` followed by the reason no check exists'],
  ['Source is a primary source', 'a primary source — official documentation, the lint\'s own docs, or a standard such as SEI CERT C'],
  ['rules must earn their place', 'A rule belongs only if models get it wrong in practice or a check enforces it.'],
];
for (const [name, needle] of CONTRACT) check(`Contract: SKILL.md ${name}`, skill.includes(needle), skill.includes(needle) ? '' : `missing: ${needle.slice(0, 60)}`);

// Moved Vercel React rules: byte binding, routing, sections and coupling survive the move.
const manifest = read(join(ROOT, 'UPSTREAM.sha256')).split(/\r?\n/).filter(line => line.trim() && !line.startsWith('#')).map(line => line.split(/\s+/, 2) as [string, string]);
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
check('Moved rules: the manifest lists every rule file', manifest.length === 78 && manifest.length === reactFiles.length, `manifest ${manifest.length} / rules ${reactFiles.length}`);
const drift = manifest.filter(([hash, rel]) => !existsSync(join(ROOT, rel)) || sha(join(ROOT, rel)) !== hash).map(([, rel]) => rel);
check('Moved rules: every rule file matches its upstream hash', manifest.length > 0 && !drift.length, drift.slice(0, 3).join(', '));
const extra = list(RULES_DIR).filter(name => name !== '_sections.md' && !manifest.some(([, rel]) => rel === `rules/${name}`));
check('Moved rules: rules/ holds only manifest files and _sections.md', list(RULES_DIR).length > 0 && !extra.length, extra.join(', '));
const prefixes = new Set(reactFiles.map(name => name.split('-')[0]));
const sectionPrefixes = new Set([...read(join(RULES_DIR, '_sections.md')).matchAll(/\|\s*`([a-z0-9]+)-`\s*\|/g)].map(match => match[1]));
const reactText = read(join(RUNBOOKS, 'react.md'));
const routedPrefixes = new Set([...reactText.matchAll(/^\|\s*`([a-z0-9]+)-`\s*\|/gm)].map(match => match[1]));
check('Moved rules: _sections.md prefixes equal rule prefixes both ways', sectionPrefixes.size === 12 && !diff(sectionPrefixes, prefixes).length && !diff(prefixes, sectionPrefixes).length, `${sectionPrefixes.size} sections`);
check('Moved rules: react.md routing prefixes equal rule prefixes both ways', routedPrefixes.size === 12 && !diff(routedPrefixes, prefixes).length && !diff(prefixes, routedPrefixes).length, `${routedPrefixes.size} prefixes`);
const NEXT = ['server-hoist-static-io', 'server-after-nonblocking', 'server-cache-react', 'server-auth-actions', 'bundle-dynamic-imports', 'bundle-analyzable-paths', 'bundle-barrel-imports', 'bundle-defer-third-party', 'rendering-script-defer-async', 'rendering-hydration-suppress-warning'];
const nextFound = new Set(reactFiles.filter(name => /next\.js|nextjs|next\//i.test(read(join(RULES_DIR, name)))).map(name => name.slice(0, -3)));
check('Moved rules: the ten Next.js rules equal the files that mention Next.js', !diff(nextFound, new Set(NEXT)).length && !diff(new Set(NEXT), nextFound).length, `${nextFound.size} found`);
check('Moved rules: react.md and NOTICE name all ten Next.js rules', NEXT.every(name => reactText.includes(name) && notice.includes(name)));
const PAIRLESS = ['bundle-conditional', 'bundle-preload', 'rendering-activity', 'rendering-content-visibility', 'rendering-resource-hints', 'server-cache-lru'];
const pairless = reactFiles.filter(name => { const text = read(join(RULES_DIR, name)); return !(text.includes('**Incorrect') && text.includes('**Correct')); }).map(name => name.slice(0, -3));
check('Moved rules: pairless rules equal the six known names', JSON.stringify(pairless.sort()) === JSON.stringify(PAIRLESS), pairless.join(','));
const REACT: [string, string][] = [
  ['react.md keeps its title', '# React — rules with an impact grade, not opinions'],
  ['react.md keeps the upstream link', 'https://github.com/vercel-labs/agent-skills'],
  ['react.md keeps the js- note', '**`js-` needs no React.**'],
  ['react.md keeps the measurement rule', '**Measure before and after when the rule claims a number.**'],
  ['react.md points at its applying reference', '`references/react-applying.md`'],
];
for (const [name, needle] of REACT) check(`Moved rules: ${name}`, reactText.includes(needle));

// Moved TypeScript runbook: the rule table and boundary discipline survive unreworded.
const tsText = flat(read(join(RUNBOOKS, 'typescript.md')));
const TS: [string, string][] = [
  ['title', '# TypeScript best practices — let the compiler refuse the bad state'],
  ['compiler rejects impossible states', 'Make the compiler reject impossible states, mismatched primitives, and unhandled variants'],
  ['a brand comes from a verifying parse', 'A brand comes from a verifying parse or guard, never from `as`'],
  ['outside data is unknown until parsed', '`JSON.parse`, `fetch` bodies, `process.env`, file contents, and IPC messages all count'],
  ['cast only after validation', 'Cast only after validation, and prefer `satisfies` when the goal is only to check a value'],
  ['exhaustiveness uses a never local', 'const _exhaustive: never = x;'],
  ['boundary discipline', 'Validation, narrowing, and error handling belong at the system\'s edges'],
  ['no re-validation deep in a call chain', 'Do not re-validate deep in a call chain.'],
  ['React neighbour is the react.md runbook', '| React and Next.js performance rules | `react.md` runbook |'],
  ['examples live in the patterns reference', 'Code examples for each rule are in `references/typescript-patterns.md`.'],
];
for (const [name, needle] of TS) check(`Moved TypeScript: ${name}`, tsText.includes(needle));

// Provenance of both moved parts and of the written runbooks.
const PROVENANCE: [string, string][] = [
  ['names the Vercel repository', 'vercel-labs/agent-skills'],
  ['pins the Vercel commit', '063bee9'],
  ['records four local changes to the Vercel rules', '**4. We omitted'],
  ['says the TypeScript part is adapted from pstack (MIT)', 'is adapted from pstack (MIT)'],
  ['pins the pstack commit', '4dd1d05818d19792e7cd6e818f1667f95f7e1dbe'],
  ['carries the pstack MIT license text', 'Copyright (c) 2026 Lauren Tan'],
  ['records the move from both old skills', 'moved from the `react-performance` skill on 2026-12-15'],
  ['states the written runbooks copy no external skill text', 'Written in this repository; no external skill text copied.'],
];
for (const [name, needle] of PROVENANCE) check(`NOTICE: ${name}`, noticeFlat.includes(needle), noticeFlat.includes(needle) ? '' : `missing: ${needle}`);
const license = read(join(ROOT, 'LICENSE.vercel-agent-skills'));
check('Provenance: LICENSE.vercel-agent-skills keeps its attribution and license terms', ['MIT License', 'Permission is hereby granted', 'vercel-labs/agent-skills'].every(needle => license.includes(needle)));

// Description and language.
const description = /^description:\s*"([^"]*)"/m.exec(fm)?.[1] ?? '';
check('Language: description follows "<sentence>. Triggers: <Korean triggers>."', /^[A-Z][^\n]*\. Triggers: [^\n]*[가-힣][^\n]*\.$/.test(description), description);
check('Language: description fits 100 display columns (a Korean character counts as two)', description.length > 0 && width(description) <= 100, `${width(description)} columns`);
check('Language: frontmatter leaves invocation to the catalog', fm.length > 0 && !/disable-model-invocation/.test(fm));
const prose = [rawBody, ...[...files].map(stem => read(join(RUNBOOKS, `${stem}.md`)))].join('\n');
check('Language: no model slugs in the body or runbooks', prose.length > 0 && !/\b(opus|sonnet|haiku|grok|gpt)-?\d/i.test(prose));
check('Boundaries: test-driven-development and repository-setup exist as neighbours', existsSync(join(SKILLS, 'tdd', 'langs')) && existsSync(join(SKILLS, 'setup', 'references', 'lint-setup.md')));

const RUNBOOK_FLOORS: Record<string, number> = { c: 3500, fastapi: 2950, java: 2300, python: 2950, rust: 3550, spring: 3450, react: 3150, typescript: 5000 };
const RUNBOOK_REFS: [string, string, string[], number][] = [...NEW, ...MOVED].map(stem => [`${stem}.md`, `${stem} runbook sections survive`, ['## Project commands', '## Links'], RUNBOOK_FLOORS[stem] ?? 0]);
check_ref_contracts(check, ROOT, RUNBOOK_REFS, { subdir: 'runbooks', freeze_dir: 'tests/refs/runbooks', label_prefix: 'Runbook' });
check_ref_contracts(check, ROOT, [["typescript-patterns.md", "TypeScript patterns: one example per rule", ["## Discriminated unions", "## Exhaustiveness", "const _exhaustive: never = job;"], 4950], ["react-applying.md", "application and measurement contract survives", ["Measure numerical claims", "Do not reduce findings by deleting the subject", "When the project does not use Next.js, its ten rules are out of scope"], 1981]]);
check_skill_body(check, ROOT, { needles: ["walk up to the nearest", "**No match: say so and stop.**", "**Apply in this order: the profile runbook, then the user runbook, then the bundled runbook.**", "**Never edit bundled runbooks, `rules/`, or any file in the installed plugin cache.**"], floor: SKILL_FLOOR });
check_contract_coverage(check, SUITE_FILE, ROOT, { per_file: PER_FILE, completeness: false });
check_body_deletion(check, SUITE_FILE, ROOT, { minimum: BODY_MIN });
check_no_constant_assertions(check, SUITE_FILE);
check_total(check, results, TOTAL);
const passed = results.filter(([, ok]) => ok).length;
console.log(`\n${passed}/${results.length} 통과`);
process.exitCode = passed === results.length ? 0 : 1;
