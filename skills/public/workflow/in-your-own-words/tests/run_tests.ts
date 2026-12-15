/** Owning contracts for in-your-own-words: an explicit-only playback of goal, problem and success check that asks nothing and invites correction. */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check_body_deletion, check_contract_coverage, check_no_constant_assertions, check_skill_body, check_total, split_frontmatter, type Result } from '../../../../_suite_lib.js';

const SUITE_FILE = fileURLToPath(import.meta.url), ROOT = dirname(dirname(SUITE_FILE)), SKILLS = dirname(ROOT);
const COMMIT = "f99500fad55ea7f3fd1e54fc392364c0762321bc", BLOB = "4b2a476a9017863032c8dba9d12f0a2026943292";
const results: Result[] = [];
function check(name: string, ok: unknown, detail: unknown = ''): void { results.push([name, Boolean(ok), detail]); console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + String(detail) : ''}`); }
const read = (path: string) => existsSync(path) ? readFileSync(path, 'utf8') : '';
const flat = (text: string) => text.replace(/\s+/g, ' ');
const width = (text: string) => [...text].reduce((sum, char) => sum + (/[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿가-힣豈-﫿＀-｠￠-￦]/.test(char) ? 2 : 1), 0);

const [fm, rawBody] = split_frontmatter(read(join(ROOT, 'SKILL.md')));
const skill = flat(rawBody), notice = read(join(ROOT, 'NOTICE')), noticeFlat = flat(notice);

const RULES: [string, string][] = [
  ["Purpose: keeps the upstream instruction to restate goals and the problem", "Restate in your own words what you think the user's goals are and what problem they are trying to solve"],
  ["Purpose: names the explicit slash call", "`/jstack:in-your-own-words`"],
  ["When: vague, contested, or open-forked requests", "vague, contested, or leaves real forks open"],
  ["When: reads what the user pointed at first", "Read what the user pointed at first"],
  ["Evidence: never asks what the code or documents already answer", "Never ask what the code or documents already answer"],
  ["Evidence: states found answers as cited facts", "cite where it came from"],
  ["Playback: short and in its own words, not an echo", "not by repeating the request back"],
  ["Playback: states the goal", "**Goal** — what the user wants to be true"],
  ["Playback: states the problem", "**Problem** — what is wrong or missing now"],
  ["Playback: states an observable success check", "**Success check** — how the user would tell the work succeeded"],
  ["Playback: names the chosen and the set-aside reading of an open fork", "name the reading you chose and the one you set aside"],
  ["Check: it is a check of understanding, not an interview", "This is a check of understanding, not an interview"],
  ["Check: asks no questions and does not start the work", "Do not ask questions and do not start the work"],
  ["Check: ends by inviting correction", "End by inviting the user to correct whatever is wrong"],
  ["Check: the user's correction replaces the reading", "Their correction replaces your reading"],
  ["Boundary: requirements-interview asks; this skill asks none", "`requirements-interview` asks questions to settle what is open; this skill asks none"],
  ["Not for: already clear and specific requests", "the request is already clear and specific"],
  ["Not for: routine work", "routine work"],
];
for (const [name, needle] of RULES) check(`SKILL.md ${name}`, skill.includes(needle), skill.includes(needle) ? '' : `missing: ${needle.slice(0, 60)}`);

check('Title: first body line follows "# /name — hint"', /^# \/in-your-own-words — \S/.test(rawBody.trimStart()), rawBody.trimStart().split('\n')[0]);
const description = /^description:\s*"([^"]*)"/m.exec(fm)?.[1] ?? '';
check('Language: description follows "<sentence>. Triggers: <Korean triggers>."', /^[A-Z][^\n]*\. Triggers: [^\n]*[가-힣][^\n]*\.$/.test(description), description);
check('Language: description fits 100 display columns (a Korean character counts as two)', description.length > 0 && width(description) <= 100, `${width(description)} columns`);
check('Language: frontmatter leaves invocation to the catalog', !/disable-model-invocation/.test(fm));

const FORBID: [string, string, string][] = [["no Cursor, pstack or Task-tool references", "\\.cursor|poteto|pstack|Task tool|readonly|subagent_type|unslop", ""], ["no model slugs", "\\b(opus|sonnet|haiku|grok|gpt)-?\\d?", "i"]];
for (const [name, pattern, flags] of FORBID) check(`Language: ${name}`, !new RegExp(pattern, flags).test(skill));

check('Boundaries: requirements-interview exists as a neighbor', existsSync(join(SKILLS, 'requirements-interview')));

check('NOTICE: states the skill is adapted from pstack (MIT)', /is adapted from pstack \(MIT\)/.test(noticeFlat));
check('NOTICE: says it is a rewrite and not a pinned copy', /not a pinned copy/.test(noticeFlat));
check('NOTICE: pins the upstream commit and file blob', notice.includes(COMMIT) && notice.includes(BLOB));
check('NOTICE: names the upstream skill path', notice.includes('skills/in-your-own-words/SKILL.md'));
check('NOTICE: quotes the upstream sentence', noticeFlat.includes("Restate in your own words what you think the user's goals are and what problem they're trying to solve."));
check('NOTICE: lists at least three changes', ((/## What changed\n([\s\S]*?)\n## /.exec(notice)?.[1] ?? '').match(/^- /gm) ?? []).length >= 3);
check('NOTICE: records how disable-model-invocation is carried', notice.includes('disable-model-invocation') && notice.includes('invocation: explicit'));
check('NOTICE: carries the MIT license text of the upstream author', notice.includes('Permission is hereby granted, free of charge') && notice.includes('Copyright (c) 2026 Lauren Tan'));
check('NOTICE: records what jstack added, including the tests', notice.includes('## Added by jstack') && notice.includes('`tests/`'));

const HEADS = ["When to use it", "The playback", "A check, not a question", "When not to use it"];
const heads = [...rawBody.matchAll(/^## (.+)$/gm)].map(match => match[1]);
check('Skeleton: section headings preserve order', JSON.stringify(heads) === JSON.stringify(HEADS), String(heads));

check_skill_body(check, ROOT, { needles: ["Restate in your own words", "This is a check of understanding, not an interview", "End by inviting the user to correct whatever is wrong"], floor: 1000 });
check_contract_coverage(check, SUITE_FILE, ROOT, { per_file: { "SKILL.md": 28, "NOTICE": 9 } });
check_body_deletion(check, SUITE_FILE, ROOT, { minimum: 28 });
check_no_constant_assertions(check, SUITE_FILE);
check_total(check, results, 50);
const passed = results.filter(([, ok]) => ok).length;
console.log(`\n${passed}/${results.length} 통과`);
process.exitCode = passed === results.length ? 0 : 1;
