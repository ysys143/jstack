/**
Render docs/images/skill-map.svg, the README overview of every catalog skill.

The figure is generated from contracts/skill-catalog.json and never edited by hand.
Rendering is deterministic: the same catalog yields byte-identical SVG (no dates,
no environment input, skills sorted by name).

Layout: a proportional bar and legend on top, then one card per category (public
categories in catalog order, then `support`). Cards are packed into COLUMNS
columns by an exact contiguous partition that keeps reading order and minimizes
the tallest column.

Description line rule (one line per skill, never cut mid-word or with an ellipsis):
1. Take `purpose` (public) or `when` (support) and drop the final period.
2. Keep the first clause: cut at the first "; ".
3. If the line is still wider than the card text width, cut at the phrase
   boundary that leaves the longest fitting prefix. Boundaries are ", and" or
   ", or" (a list or clause ends there), or the space before one of
   BOUNDARY_WORDS (coordination, prepositions, relative clauses). A bare comma
   is not a boundary: it usually sits inside a list that would end mid-way. A trailing comma or dangling article, conjunction, or "to"/"of" is
   dropped, and a prefix must keep at least MIN_WORDS words. "into" is not a
   boundary because it completes verbs such as "turn X into Y".
4. If no boundary prefix fits, the rule is insufficient for that skill: the full
   first clause wraps onto further lines, and the skill is listed by
   `node dist/scripts/render_skill_map.js --report`. Fix such skills in the
   catalog wording, not here.

Width model: sans-serif text uses measure_em from the svg-diagram skill
(0.55em per Latin character, 0.25em per space); monospace text uses 0.6em per
character. Text width is checked against the card text width with a 5% margin.

Usage:
    node dist/scripts/render_skill_map.js            write the SVG
    node dist/scripts/render_skill_map.js --check    exit 1 if the SVG is stale
    node dist/scripts/render_skill_map.js --report   list shortened descriptions
*/
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isMain } from '../runtime/entry.js';
import { sourceRoot } from './doctor-work.js';
import { measure_em } from '../skills/public/artifacts/svg-diagram/scripts/measure_label.js';

export const CATALOG = 'contracts/skill-catalog.json';
export const OUTPUT = 'docs/images/skill-map.svg';

const WIDTH = 1440, MARGIN = 24, GAP = 16, COLUMNS = 4, PAD = 14;
const CARD_WIDTH = (WIDTH - 2 * MARGIN - (COLUMNS - 1) * GAP) / COLUMNS;
export const TEXT_WIDTH = CARD_WIDTH - 2 * PAD;
const DESC_SIZE = 12, NAME_SIZE = 11, MONO_EM = 0.6, FIT = 0.95;
const HEADER_HEIGHT = 40, ROW_HEIGHT = 36, LINE_HEIGHT = 15, CARD_BOTTOM = 8;
const BOUNDARY_WORDS = ['and', 'or', 'with', 'while', 'after', 'before', 'by', 'through', 'from', 'in', 'for', 'that', 'without', 'when', 'where', 'including', 'as', 'rather', 'only'];
const MIN_WORDS = 3;
const DANGLING = /(?:[,\s]+|\s+(?:and|or|the|a|an|to|of))+$/;
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";
const PAGE = '#ffffff', INK = '#1f2328', MUTED = '#4b535d';

/** Category colors: `ink` is title text, `tint` the card fill, `bar` the bar and accent. */
export const PALETTE: Record<string, { ink: string; tint: string; bar: string }> = {
  workflow: { ink: '#0a4f99', tint: '#eef5ff', bar: '#2f7de1' },
  engineering: { ink: '#0f5c26', tint: '#edf8ef', bar: '#2da44e' },
  artifacts: { ink: '#5a2fa8', tint: '#f5f0ff', bar: '#8250df' },
  research: { ink: '#0a5f66', tint: '#eaf7f7', bar: '#1b9aaa' },
  operations: { ink: '#8a3300', tint: '#fff3e8', bar: '#e16f24' },
  support: { ink: '#3d444d', tint: '#f3f4f6', bar: '#8c959f' },
};

type Entry = { name: string; visibility: string; category?: string; invocation?: string; purpose?: string; when?: string };
type Catalog = { categories: string[]; entries: Entry[] };
export type Line = { name: string; category: string; source: string; text: string; lines: string[]; shortened: boolean; insufficient: boolean; direct: boolean };

const sansPx = (text: string, size = DESC_SIZE) => measure_em(text) * size;
const monoPx = (text: string, size = NAME_SIZE) => [...text].length * MONO_EM * size;
const fits = (text: string) => sansPx(text) <= TEXT_WIDTH * FIT;
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Apply the description line rule documented above. */
export function describe(source: string): { text: string; lines: string[]; shortened: boolean; insufficient: boolean } {
  const clause = source.trim().replace(/\.$/, '').split('; ')[0]!;
  if (fits(clause)) return { text: clause, lines: [clause], shortened: clause !== source.trim().replace(/\.$/, ''), insufficient: false };
  const cuts = new Set<number>();
  for (const match of clause.matchAll(/, (?:and|or) /g)) cuts.add(match.index!);
  for (const word of BOUNDARY_WORDS) for (const match of clause.matchAll(new RegExp(` ${word} `, 'g'))) cuts.add(match.index!);
  const prefixes = [...cuts].sort((a, b) => b - a).map(at => clause.slice(0, at).replace(DANGLING, '')).filter(text => text.split(' ').length >= MIN_WORDS);
  const best = prefixes.find(fits);
  if (best) return { text: best, lines: [best], shortened: true, insufficient: false };
  const lines: string[] = [];
  for (const word of clause.split(' ')) { const last = lines.at(-1); if (last !== undefined && fits(`${last} ${word}`)) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word); }
  return { text: clause, lines, shortened: clause !== source.trim().replace(/\.$/, ''), insufficient: true };
}

/** WCAG relative-luminance contrast ratio between two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => { const [r, g, bl] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!; };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05);
}

export function skillLines(catalog: Catalog): Map<string, Line[]> {
  const groups = new Map<string, Line[]>([...catalog.categories, 'support'].map(category => [category, []]));
  for (const entry of catalog.entries) {
    const category = entry.visibility === 'support' ? 'support' : entry.category!;
    const source = (entry.visibility === 'support' ? entry.when : entry.purpose) ?? '';
    if (!groups.has(category)) throw new Error(`unknown category for ${entry.name}: ${category}`);
    groups.get(category)!.push({ name: entry.name, category, source, ...describe(source), direct: entry.invocation === 'explicit' });
  }
  for (const lines of groups.values()) lines.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const [category, lines] of groups) if (!lines.length) groups.delete(category);
  return groups;
}

const cardHeight = (lines: Line[]) => HEADER_HEIGHT + lines.reduce((sum, line) => sum + ROW_HEIGHT + (line.lines.length - 1) * LINE_HEIGHT, 0) + CARD_BOTTOM;

/** Split ordered card heights into `columns` contiguous runs minimizing the tallest run. */
function partition(heights: number[], columns: number): number[][] {
  const n = heights.length, k = Math.min(columns, n), span = (i: number, j: number) => heights.slice(i, j).reduce((a, b) => a + b, 0) + (j - i - 1) * GAP;
  const best: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(Infinity)), from: number[][] = Array.from({ length: k + 1 }, () => Array(n + 1).fill(0));
  best[0]![0] = 0;
  for (let c = 1; c <= k; c++) for (let j = 1; j <= n; j++) for (let i = c - 1; i < j; i++) { const cost = Math.max(best[c - 1]![i]!, span(i, j)); if (cost < best[c]![j]!) { best[c]![j] = cost; from[c]![j] = i; } }
  const runs: number[][] = []; let j = n;
  for (let c = k; c > 0; c--) { const i = from[c]![j]!; runs.unshift(Array.from({ length: j - i }, (_, x) => i + x)); j = i; }
  return runs;
}

export function renderSkillMap(catalog: Catalog): string {
  const groups = skillLines(catalog), categories = [...groups.keys()];
  for (const category of categories) { const colors = PALETTE[category]; if (!colors) throw new Error(`no palette for category ${category}`); for (const [fg, bg] of [[colors.ink, colors.tint], [INK, colors.tint], [MUTED, colors.tint], [colors.ink, PAGE], [INK, PAGE]] as const) if (contrast(fg, bg) < 4.5) throw new Error(`contrast below 4.5:1 for ${category}: ${fg} on ${bg}`); }
  for (const lines of groups.values()) for (const line of lines) { if (monoPx(line.name) + 52 > TEXT_WIDTH) throw new Error(`skill name too wide: ${line.name}`); for (const text of line.lines) if (!fits(text)) throw new Error(`description too wide: ${line.name}`); }
  const total = [...groups.values()].reduce((sum, lines) => sum + lines.length, 0), publicCount = total - (groups.get('support')?.length ?? 0);
  const out: string[] = [];
  const top = 72, barY = top, barHeight = 14, legendY = barY + barHeight + 22, cardsY = legendY + 22;
  const runs = partition(categories.map(category => cardHeight(groups.get(category)!)), COLUMNS);
  const columnHeights = runs.map(run => run.reduce((sum, index) => sum + cardHeight(groups.get(categories[index]!)!), 0) + (run.length - 1) * GAP);
  const height = cardsY + Math.max(...columnHeights) + MARGIN;
  const summary = categories.map(category => `${category} ${groups.get(category)!.length}`).join(', ');
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title desc">`);
  out.push(`<title id="title">jstack skill map</title>`);
  out.push(`<desc id="desc">${total} jstack skills by category: ${summary}. ${publicCount} are public workflows and ${total - publicCount} are support procedures. Skills marked direct run only when named explicitly.</desc>`);
  out.push(`<rect width="${WIDTH}" height="${height}" fill="${PAGE}"/>`);
  out.push(`<text x="${MARGIN}" y="38" font-family="${SANS}" font-size="22" font-weight="700" fill="${INK}">jstack skills</text>`);
  out.push(`<text x="${MARGIN}" y="58" font-family="${SANS}" font-size="13" fill="${MUTED}">${total} skills: ${publicCount} public workflows and ${total - publicCount} support procedures. Generated from ${CATALOG}.</text>`);
  let x = MARGIN; const barWidth = WIDTH - 2 * MARGIN;
  categories.forEach((category, index) => {
    const count = groups.get(category)!.length, w = index === categories.length - 1 ? MARGIN + barWidth - x : Math.round((count / total) * barWidth);
    out.push(`<rect x="${x}" y="${barY}" width="${w}" height="${barHeight}" fill="${PALETTE[category]!.bar}"/>`); x += w;
  });
  x = MARGIN;
  for (const category of categories) {
    const label = `${category} ${groups.get(category)!.length}`;
    out.push(`<rect x="${x}" y="${legendY - 10}" width="10" height="10" rx="2" fill="${PALETTE[category]!.bar}"/>`);
    out.push(`<text x="${x + 16}" y="${legendY}" font-family="${SANS}" font-size="13" fill="${INK}">${escape(label)}</text>`);
    x += 16 + Math.ceil(sansPx(label, 13)) + 24;
  }
  runs.forEach((run, column) => {
    let y = cardsY; const cx = MARGIN + column * (CARD_WIDTH + GAP);
    for (const index of run) {
      const category = categories[index]!, lines = groups.get(category)!, colors = PALETTE[category]!, h = cardHeight(lines);
      out.push(`<g>`);
      out.push(`<rect x="${cx}" y="${y}" width="${CARD_WIDTH}" height="${h}" rx="8" fill="${colors.tint}" stroke="${colors.bar}" stroke-opacity="0.45"/>`);
      out.push(`<rect x="${cx}" y="${y}" width="${CARD_WIDTH}" height="4" fill="${colors.bar}"/>`);
      out.push(`<text x="${cx + PAD}" y="${y + 28}" font-family="${SANS}" font-size="15" font-weight="700" fill="${colors.ink}">${escape(category)}</text>`);
      out.push(`<text x="${cx + CARD_WIDTH - PAD}" y="${y + 28}" text-anchor="end" font-family="${SANS}" font-size="13" font-weight="600" fill="${colors.ink}">${lines.length}</text>`);
      let ry = y + HEADER_HEIGHT;
      for (const line of lines) {
        line.lines.forEach((text, i) => out.push(`<text x="${cx + PAD}" y="${ry + 12 + i * LINE_HEIGHT}" font-family="${SANS}" font-size="${DESC_SIZE}" fill="${INK}">${escape(text)}</text>`));
        const ny = ry + 12 + (line.lines.length - 1) * LINE_HEIGHT + 15;
        out.push(`<text x="${cx + PAD}" y="${ny}" font-family="${MONO}" font-size="${NAME_SIZE}" fill="${MUTED}">${escape(line.name)}</text>`);
        if (line.direct) { const bx = cx + PAD + Math.ceil(monoPx(line.name)) + 8; out.push(`<rect x="${bx}" y="${ny - 10}" width="40" height="13" rx="6.5" fill="${PAGE}" stroke="${colors.ink}" stroke-width="0.8"/>`); out.push(`<text x="${bx + 20}" y="${ny - 0.5}" text-anchor="middle" font-family="${SANS}" font-size="9.5" fill="${colors.ink}">direct</text>`); }
        ry += ROW_HEIGHT + (line.lines.length - 1) * LINE_HEIGHT;
      }
      out.push(`</g>`);
      y += h + GAP;
    }
  });
  out.push(`</svg>`);
  return `${out.join('\n')}\n`;
}

export const loadCatalog = (root: string): Catalog => JSON.parse(readFileSync(join(root, CATALOG), 'utf8'));

export function main(argv: string[], root = sourceRoot()): number {
  const catalog = loadCatalog(root), target = join(root, OUTPUT);
  if (argv.includes('--report')) {
    for (const lines of skillLines(catalog).values()) for (const line of lines) if (line.shortened || line.insufficient) console.log(`${line.insufficient ? '[INSUFFICIENT]' : '[shortened]'} ${line.name}: ${line.text}`);
    return 0;
  }
  const svg = renderSkillMap(catalog);
  if (argv.includes('--check')) {
    let current = ''; try { current = readFileSync(target, 'utf8'); } catch { /* reported below */ }
    if (current === svg) return 0;
    console.error(`${OUTPUT} is stale; run node dist/scripts/render_skill_map.js`); return 1;
  }
  mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, svg); console.log(`wrote ${OUTPUT}`); return 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
