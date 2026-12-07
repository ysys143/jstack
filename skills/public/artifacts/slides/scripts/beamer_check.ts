#!/usr/bin/env node
/**
 * Build and verify a tex-beamer-minimal-serif deck.
 *
 *   beamer_check.js DECK.tex [--build] [--log LOG] [--pdf PDF] [--expected-pages N] [--png DIR]
 *
 * Checks (every violation is reported; none is silently skipped):
 *   1. TeX source: forbidden style constructs, a second chromatic hue, internal
 *      version labels in the document body, sentence-form frame titles.
 *   2. XeLaTeX log: overfull boxes, warnings, missing characters.
 *   3. PDF: 16:9 page size, optional page count, no sans or mono font embedded.
 *
 * --build runs xelatex three times with all auxiliary files in a temporary
 * directory, so the source folder only gains DECK.pdf. --png renders each page.
 *
 * Exit codes: 0 all checks passed, 1 violations found, 2 a required tool is
 * missing (nothing was measured for that part). Violations take precedence.
 */
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import { isMain } from '../../../../../runtime/entry.js';
import { parseFlags, runProcess } from '../../../../../runtime/os.js';

const FORBIDDEN_TEX: [string, RegExp][] = [
    ['tcolorbox card', /\\usepackage(?:\[[^\]]*\])?\{tcolorbox\}|\\begin\{tcolorbox\}/gi],
    ['rounded corners', /rounded\s+corners/gi],
    ['rounded corners (arc=)', /\barc\s*=/gi],
    ['left accent rule (leftrule)', /\bleftrule\s*=/gi],
    ['drop shadow', /drop\s+shadow/gi],
    ['ellipse shape', /\bellipse\b/gi],
    ['curved arrow (bend)', /\bbend\s+(?:left|right)\b/gi],
    ['second chromatic color name', /(?:\\color|color=|textcolor|definecolor)\{[^}]*\b(?:red|crimson|burgundy|teal|amber|orange|green|magenta|cyan|purple)\b/gi],
    ['em dash', /\u2014/g],
    ['markdown backtick', /`/g],
];
const VERSION_LEAK: [string, RegExp][] = [
    ['internal version number', /\bv\d{1,2}(?:[-_a-z]+)?\b/g],
    ['internal edition label', /(?:단문|장문|v\d+)\s*정본|(?<![가-힣])정본(?![가-힣])/g],
    ['internal draft label', /초안\s*기준|작업본/g],
];
// Korean sentence endings that mark a predicate, not a noun phrase.
const SENTENCE_TITLE_END = /(?:이다|한다|된다|있다|없다|나온다|가른다|바뀐다|열린다|닫힌다|보인다|남는다|부른다|이끈다|다르다|같다|커진다|작아진다|맞선다|다룬다|아니다|니다)[.?!]?\s*$/;
const SANS_OR_MONO_FONTS = ['sans', 'gothic', 'helvetica', 'arial', 'nimbussan', 'cmss', 'lmsans', 'dotum', 'gulim', 'applesd', 'mono', 'courier', 'cmtt'];
/** A color is achromatic when its RGB spread is at most this many 8-bit steps. */
const ACHROMATIC_SPREAD = 24;
/** Brightness variants of the primary share its hue within this many degrees. */
const HUE_TOLERANCE_DEGREES = 15;

const stripComments = (text: string): string => text.split(/\r?\n/).map(line => line.replace(/(?<!\\)%.*$/, '')).join('\n');
const lineOf = (text: string, index: number): number => text.slice(0, index).split('\n').length;

function balancedGroup(text: string, start: number): string | null {
    if (text[start] !== '{') return null;
    let depth = 0;
    for (let i = start; i < text.length; i++) {
        if (text[i - 1] === '\\') continue;
        if (text[i] === '{') depth++;
        else if (text[i] === '}' && --depth === 0) return text.slice(start + 1, i);
    }
    return null;
}

export function frameTitles(body: string): [number, string][] {
    const found: [number, string][] = [];
    for (const m of body.matchAll(/\\begin\{frame\}(?:\[[^\]]*\])?(?=\{)/g)) {
        const title = balancedGroup(body, m.index + m[0].length);
        if (title !== null) found.push([m.index, title]);
    }
    for (const m of body.matchAll(/\\frametitle(?=\{)/g)) {
        const title = balancedGroup(body, m.index + m[0].length);
        if (title !== null) found.push([m.index, title]);
    }
    return found;
}

function hueAndSpread(hex: string): [number, number] {
    const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), spread = max - min;
    if (spread === 0) return [0, 0];
    const raw = max === r ? ((g - b) / spread) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
    return [((raw * 60) + 360) % 360, spread];
}

/** Allow one chromatic hue (Primary and its brightness variants) plus neutrals. */
export function checkPalette(body: string): string[] {
    const colors = [...body.matchAll(/\\definecolor\{(\w+)\}\{HTML\}\{([0-9A-Fa-f]{6})\}/g)].map(m => [m[1]!, m[2]!.toUpperCase()] as const);
    const chromatic = colors.filter(([, value]) => hueAndSpread(value)[1] > ACHROMATIC_SPREAD);
    if (!chromatic.length) return [];
    const anchor = chromatic.find(([name]) => name === 'Primary') ?? [...chromatic].sort(([a], [b]) => (a < b ? -1 : 1))[0]!;
    const anchorHue = hueAndSpread(anchor[1])[0];
    const errors: string[] = [];
    for (const [name, value] of chromatic) {
        const hue = hueAndSpread(value)[0], diff = Math.abs(hue - anchorHue), gap = Math.min(diff, 360 - diff);
        if (gap > HUE_TOLERANCE_DEGREES) errors.push(`[PALETTE] ${name} #${value} has hue ${hue.toFixed(0)} deg, ${gap.toFixed(0)} deg from ${anchor[0]}; only one chromatic hue is allowed`);
    }
    return errors;
}

export function checkTex(source: string): string[] {
    const errors: string[] = [], body = stripComments(source);
    for (const [label, pattern] of FORBIDDEN_TEX)
        for (const m of body.matchAll(pattern)) errors.push(`[STYLE] L${lineOf(body, m.index)}: ${label} -> ${JSON.stringify(m[0])}`);
    errors.push(...checkPalette(body));
    const docIndex = body.indexOf('\\begin{document}'), doc = docIndex === -1 ? body : body.slice(docIndex), offset = docIndex === -1 ? 0 : body.slice(0, docIndex).split('\n').length - 1;
    for (const [label, pattern] of VERSION_LEAK)
        for (const m of doc.matchAll(pattern)) errors.push(`[VERSION] L${offset + lineOf(doc, m.index)}: ${label} -> ${JSON.stringify(doc.slice(Math.max(0, m.index - 12), m.index + m[0].length + 12).trim())}`);
    for (const [index, title] of frameTitles(doc)) {
        const plain = title.replace(/\\[A-Za-z]+\*?|[{}]/g, ' ').trim();
        if (SENTENCE_TITLE_END.test(plain)) errors.push(`[TITLE] L${offset + lineOf(doc, index)}: sentence-form title, use a noun phrase -> ${JSON.stringify(plain)}`);
    }
    return errors;
}

export function checkLog(text: string): string[] {
    const bad = /Overfull \\[hv]box|Underfull \\vbox|\bWarning\b|Missing character/;
    return text.split(/\r?\n/).flatMap((line, i) => (bad.test(line) ? [`[LOG] L${i + 1}: ${line.trim()}`] : []));
}

function executable(file: string): boolean {
    try { accessSync(file, constants.X_OK); return statSync(file).isFile(); } catch { return false; }
}
function hasCommand(name: string): boolean {
    const extensions = process.platform === 'win32' ? ['', ...(process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';')] : [''];
    return (process.env.PATH ?? '').split(delimiter).some(dir => extensions.some(ext => executable(join(dir, name + ext))));
}

function checkPdf(pdf: string, expectedPages: number | null): { errors: string[]; missing: string[] } {
    const missing = ['pdfinfo', 'pdffonts'].filter(tool => !hasCommand(tool));
    if (missing.length) return { errors: [], missing };
    const errors: string[] = [], info = runProcess('pdfinfo', [pdf]).stdout ?? '';
    const pages = /Pages:\s+(\d+)/.exec(info), size = /Page size:\s+([0-9.]+)\s+x\s+([0-9.]+)\s+pts/.exec(info);
    if (!pages) errors.push('[PDF] pdfinfo did not report a page count');
    else if (expectedPages !== null && Number(pages[1]) !== expectedPages) errors.push(`[PDF] page count ${pages[1]} != expected ${expectedPages}`);
    if (!size) errors.push('[PDF] pdfinfo did not report a page size');
    else {
        const width = Number(size[1]), height = Number(size[2]);
        if (height === 0 || Math.abs(width / height - 16 / 9) > 0.02) errors.push(`[PDF] not 16:9: ${width} x ${height} pts`);
    }
    for (const line of (runProcess('pdffonts', [pdf]).stdout ?? '').split(/\r?\n/).slice(2)) {
        const name = line.trim().split(/\s+/)[0] ?? '';
        if (name && SANS_OR_MONO_FONTS.some(hint => name.toLowerCase().includes(hint))) errors.push(`[FONT] sans or mono font embedded: ${name}`);
    }
    return { errors, missing: [] };
}

function build(tex: string): { pdf?: string; log?: string; failure: string } {
    if (!hasCommand('xelatex')) return { failure: 'xelatex not found' };
    const aux = mkdtempSync(join(tmpdir(), 'jstack-beamer-')), stem = basename(tex, '.tex'), log = join(aux, `${stem}.log`);
    for (const pass of [1, 2, 3]) {
        const run = runProcess('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `-output-directory=${aux}`, basename(tex)], { cwd: dirname(tex) });
        if (run.status !== 0) {
            const tail = existsSync(log) ? readFileSync(log, 'utf8').split(/\r?\n/).slice(-30).join('\n') : (run.stdout ?? '').slice(-1500);
            return { log, failure: `xelatex pass ${pass} failed:\n${tail}` };
        }
    }
    const pdf = join(dirname(tex), `${stem}.pdf`);
    copyFileSync(join(aux, `${stem}.pdf`), pdf);
    return { pdf, log, failure: '' };
}

export function main(argv: string[] = process.argv.slice(2)): number {
    if (argv.includes('--help') || argv.includes('-h')) {
        console.log('usage: beamer_check.js DECK.tex [--build] [--log LOG] [--pdf PDF] [--expected-pages N] [--png DIR]\n  --build  run xelatex three times, then check the log and PDF\n  exit 0 passed, 1 violations, 2 a required tool is missing');
        return 0;
    }
    let flags: ReturnType<typeof parseFlags>;
    try { flags = parseFlags(argv, ['build']); } catch (error) { console.error(`input error: ${(error as Error).message}`); return 1; }
    const [input] = flags.positional, v = flags.values;
    if (!input || !existsSync(input) || !statSync(input).isFile()) { console.error(`input error: ${input ?? '(no file)'} is not a file`); return 1; }
    const tex = resolve(input), errors = checkTex(readFileSync(tex, 'utf8')), missing: string[] = [];
    let pdf = typeof v.pdf === 'string' ? v.pdf : undefined, log = typeof v.log === 'string' ? v.log : undefined;
    if (v.build) {
        const built = build(tex);
        pdf = built.pdf; log = built.log;
        if (built.failure === 'xelatex not found') missing.push('xelatex');
        else if (built.failure) errors.push(`[BUILD] ${built.failure}`);
    }
    if (log && existsSync(log)) errors.push(...checkLog(readFileSync(log, 'utf8')));
    if (pdf && existsSync(pdf)) {
        const result = checkPdf(pdf, typeof v['expected-pages'] === 'string' ? Number(v['expected-pages']) : null);
        errors.push(...result.errors); missing.push(...result.missing);
        if (typeof v.png === 'string') {
            if (!hasCommand('pdftoppm')) missing.push('pdftoppm');
            else { mkdirSync(v.png, { recursive: true }); runProcess('pdftoppm', ['-png', '-r', '140', pdf, join(v.png, 'slide')]); }
        }
    }
    if (errors.length) console.log(`FAIL (${errors.length} violations):\n${errors.map(e => `  - ${e}`).join('\n')}`);
    if (missing.length) console.log(`[2] unmeasured, required tool missing: ${[...new Set(missing)].sort().join(', ')}\n    Install TeX Live or MacTeX (xelatex) and poppler (pdfinfo, pdffonts, pdftoppm).`);
    if (errors.length) return 1;
    if (missing.length) return 2;
    console.log(`PASS (style, palette, titles, version labels${pdf || log ? ', log, PDF' : ''})`);
    return 0;
}
if (isMain(import.meta.url))
    process.exitCode = main();
