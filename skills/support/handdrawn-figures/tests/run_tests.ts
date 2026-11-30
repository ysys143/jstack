#!/usr/bin/env node
/** Owning skill contracts. Individual assertions and measured deletion floors are preserved. */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, resolve, join, relative, sep, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { isMain } from '../../../../runtime/entry.js';
import { check_script_contracts, check_body_deletion, check_contract_coverage, check_no_constant_assertions, check_total, split_frontmatter, check_skill_body, check_ref_contracts, check_body_paths, read_ref, type Result } from '../../../_suite_lib.js';
const __file__ = fileURLToPath(import.meta.url);
const HERE = dirname(__file__), ROOT = dirname(HERE), SKILLS = dirname(ROOT);
const results: Result[] = [];
function check(name: string, ok: any, detail = ''): void {
    results.push([name, truth(ok), detail]);
    console.log(`[${truth(ok) ? 'PASS' : 'FAIL'}] ${name}${detail ? ` — ${detail}` : ''}`);
}
function truth(value: any): boolean { return value instanceof Set ? value.size > 0 : Array.isArray(value) || typeof value === 'string' ? value.length > 0 : value !== null && typeof value === 'object' ? Object.keys(value).length > 0 : Boolean(value); }
function iterable(value: any): any { return value != null && typeof value[Symbol.iterator] === 'function' ? value : Object.keys(value); }
function length(value: any): number { return value instanceof Set ? value.size : typeof value === 'string' ? Array.from(value).length : Array.isArray(value) ? value.length : Object.keys(value).length; }
function equal(a: any, b: any): boolean { return isDeepStrictEqual(a, b); }
function contains(haystack: any, needle: any): boolean { return typeof haystack === 'string' ? haystack.includes(needle) : [...iterable(haystack)].some((value: any) => equal(value, needle)); }
function starts(text: string, prefixes: string | string[]): boolean { return typeof prefixes === 'string' ? text.startsWith(prefixes) : prefixes.some(prefix => text.startsWith(prefix)); }
function sorted(value: any): any[] { return [...iterable(value)].sort((a: any, b: any) => String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0); }
function subtract(a: any, b: any): any { return a instanceof Set ? new Set([...a].filter(value => !contains(b, value))) : a - b; }
function range(start: number, stop?: number): number[] { if (stop === undefined) {
    stop = start;
    start = 0;
} return Array.from({ length: stop - start }, (_, i) => i + start); }
function split(text: string, separator?: string | null, max?: number): string[] {
    if (separator == null) {
        const match = text.trim().match(/^(\S+)\s+([\s\S]*)$/);
        return max === 1 && match ? [match[1], match[2]] : text.trim().split(/\s+/);
    }
    if (max === undefined)
        return text.split(separator);
    const parts: string[] = [];
    let rest = text;
    while (parts.length < max) {
        const index = rest.indexOf(separator);
        if (index < 0)
            break;
        parts.push(rest.slice(0, index));
        rest = rest.slice(index + separator.length);
    }
    return [...parts, rest];
}
function regex(pattern: string, flags = ''): RegExp {
    const inline = pattern.match(/^\(\?([ims]+)\)/);
    if (inline) {
        flags += inline[1];
        pattern = pattern.slice(inline[0].length);
    }
    return new RegExp(pattern, [...new Set(flags)].join(''));
}
function regexSearch(pattern: string, text: string, flags = ''): RegExpExecArray | null { return regex(pattern, flags).exec(text); }
function regexMatch(pattern: string, text: string): RegExpExecArray | null { const match = regexSearch(pattern, text); return match?.index === 0 ? match : null; }
function regexFindall(pattern: string, text: string, flags = ''): any[] { return [...text.matchAll(regex(pattern, flags + 'g'))].map(match => match.length === 1 ? match[0] : match.length === 2 ? match[1] : match.slice(1)); }
function regexSub(pattern: string, replacement: string, text: string, flags = ''): string { return text.replace(regex(pattern, flags + 'g'), replacement); }
function isFile(path: string): boolean { try {
    return statSync(path).isFile();
}
catch {
    return false;
} }
function isDir(path: string): boolean { try {
    return statSync(path).isDirectory();
}
catch {
    return false;
} }
function* walk(root: string): Generator<[
    string,
    string[],
    string[]
]> {
    if (!isDir(root))
        return;
    const entries = readdirSync(root, { withFileTypes: true });
    const dirs = entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
    yield [root, dirs, entries.filter(entry => !entry.isDirectory()).map(entry => entry.name)];
    for (const dir of dirs)
        yield* walk(join(root, dir));
}
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
function read(path: string): string { return readFileSync(path, 'utf8'); }
function stripChars(text: string, chars: string): string { let a = 0, b = text.length; while (a < b && chars.includes(text[a]))
    a++; while (b > a && chars.includes(text[b - 1]))
    b--; return text.slice(a, b); }
function zip(...arrays: any[][]): any[][] { return Array.from({ length: Math.min(...arrays.map(a => a.length)) }, (_, i) => arrays.map(a => a[i])); }
function pyOr(...values: any[]): any { return values.find(truth) ?? values.at(-1); }
function intersection(a: Set<any>, b: Set<any>): Set<any> { return new Set([...a].filter(v => b.has(v))); }
const SCRIPTS = join(ROOT, "scripts");
const HAND = join(SCRIPTS, "handdrawn.js");
const EXAMPLE = join(SCRIPTS, "example.js");

function main(): any {
    let passed = 0;
    const skill = readFileSync(join(ROOT, "SKILL.md"), "utf8");
    const hand = readFileSync(HAND, "utf8");
    const example = readFileSync(EXAMPLE, "utf8");

    // ---- library surface contracts --------------------------------------
    check("handdrawn.js exports init and Fig", contains(hand, "module.exports") && contains(hand, "init") && contains(hand, "Fig"));
    check("handdrawn.js declares the drawing primitives the skill documents", ["box", "line", "arrow", "dashed", "circle", "polygon", "curveArrow", "star"].every((n) => contains(hand, n)));
    check("handdrawn.js substitutes glyphs Virgil lacks (arrow, approx, geq)", contains(hand, "kind: 'arrow'") && contains(hand, "kind: 'approx'") && contains(hand, "kind: 'geq'"));
    check("handdrawn.js enforces the 20px minimum text size", contains(hand, "MIN_PX") && contains(hand, "20"));
    check("handdrawn.js keeps overlap and off-canvas warnings in save()", contains(hand, "save(") && contains(hand, "overlaps") && contains(hand, "segHitsRect"));
    check("handdrawn.js renders text as glyph outlines, not font references", contains(hand, "opentype") && contains(hand, "charToGlyph") && !regexSearch("font-family:\\s*Virgil", hand));
    check("handdrawn.js supports the clean variant via init opts", contains(hand, "opts.clean") && contains(hand, "FIG_SANS"));
    check("example.js wires init, a Fig, drawing calls, and save", contains(example, "init(") && contains(example, "new Fig") && contains(example, ".save()") && contains(example, "require"));
    check("example.js takes the font path and output dir from argv", contains(example, "process.argv"));

    // ---- SKILL.md content contracts ---------------------------------------
    check("SKILL.md: the font is never committed (OFL)", contains(skill, "저장소에 두지 않는다") && contains(skill, "OFL"));
    check("SKILL.md: rough.js and opentype.js versions are pinned", contains(skill, "roughjs@4.6.6") && contains(skill, "opentype.js@1.3.4"));
    check("SKILL.md: the warning-zero rule and the visual PNG check survive", contains(skill, "경고 0까지") && contains(skill, "PNG로 렌더해 눈으로"));
    check("SKILL.md: the seed-stability rule for staged frames survives", contains(skill, "같은 seed와 같은 그리기 순서"));
    check("SKILL.md: meaningful text is at least 24px", contains(skill, "의미를 담은 글자는 24px"));
    check("SKILL.md: clean variant guidance for text-heavy diagrams survives", contains(skill, "clean") && contains(skill, "글씨가 많은 도식"));
    check("SKILL.md: xkcd charts pin svg.fonttype=path and hashsalt", contains(skill, 'svg.fonttype') && contains(skill, 'hashsalt'));
    check("SKILL.md: numbers in figures need a provenance comment", contains(skill, "출처를 적는다"));
    check("SKILL.md: text below 20px is an error, not a warning", contains(skill, "글자는 20px 이상(미만이면 오류)"));
    check("SKILL.md: warnings enumerate off-canvas, overlap and line-touch", contains(skill, "캔버스 밖 글자") && contains(skill, "글자끼리 겹침") && contains(skill, "선이 글자에 닿음"));
    check("SKILL.md: figures are drawn at slide scale (1280x720, 1 unit = 1 px)", contains(skill, "1280x720") && contains(skill, "1단위 = 1픽셀"));
    check("SKILL.md: the substituted glyph set is arrow, approx and geq", contains(skill, "화살표(U+2192)") && contains(skill, "근사(U+2248)") && contains(skill, "크거나 같음(U+2265)"));
    check("SKILL.md: Virgil-missing glyphs are errors and the library draws the substitutes", contains(skill, "Virgil에 없는 글리프는 오류"));
    check("SKILL.md: color carries meaning with an explicit per-task mapping", contains(skill, "색은 의미로 쓴다") && contains(skill, "의미-색 대응"));
    check("SKILL.md: figures are invoked through NODE_PATH with font and output arguments", contains(skill, "NODE_PATH=") && contains(skill, "<Virgil.otf> <outdir>"));
    check("SKILL.md: the drawing API contract is init then new Fig with seed", contains(skill, "init(fontPath, outDir") && contains(skill, "new Fig(name, w, h, seed)"));
    check("SKILL.md: save() returns the warning count", contains(skill, "경고 수를 돌려준다"));
    check("SKILL.md: fonts are prepared in a scratchpad, not the repository", contains(skill, "scratchpad"));
    check("SKILL.md: measurement charts register Virgil through font_manager", contains(skill, "font_manager.addfont"));
    check("SKILL.md: measurement charts route to matplotlib xkcd mode", contains(skill, "matplotlib xkcd"));
    check("SKILL.md: text-heavy diagrams route to the clean variant table row", contains(skill, "글씨가 많은 도식은 필기체보다 깔끔한 도식이 낫다"));
    check("SKILL.md: the rough.js glyph-outline rationale survives", contains(skill, "글리프 윤곽선(path)으로 넣어"));
    check("SKILL.md: structured clean geometry is delegated to the diagram skill", contains(skill, "`diagram` skill"));

    check_skill_body(check, ROOT, { needles: ["글꼴이 없는 환경과 PPTX에서도 모양이 같다", "경고 0까지 고친다", "캔버스 밖 글자", "화살표(U+2192)"], floor: 1500 });
    check_no_constant_assertions(check, __file__);
    const live_ran = results.filter((r) => !starts(r[0], ["자기검사:", "계약 커버리지:", "스크립트 계약:"])).length;
    check_contract_coverage(check, __file__, ROOT, { per_file: { "SKILL.md": 17 }, live_ran });
    check_body_deletion(check, __file__, ROOT, { minimum: 28, live_ran });
    check_script_contracts(check, __file__, ROOT, { scripts: { "scripts/handdrawn.js": 7, "scripts/example.js": 2 }, live_ran });
    check_total(check, results, 49);
    passed = results.filter(([_n, ok]) => truth(ok)).length;
    console.log(`\n${passed}/${results.length} 통과`);
    return passed === results.length ? 0 : 1;
}
if (isMain(import.meta.url))
    process.exitCode = main();
