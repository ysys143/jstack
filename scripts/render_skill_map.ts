/**
Render the README skill maps: docs/images/skill-map.svg (English labels) and
docs/images/skill-map.ko.svg (Korean `labelKo`, for README.ko.md).

The figures are generated from contracts/skill-catalog.json and never edited by hand.
Rendering is deterministic: the same catalog yields byte-identical SVG (no dates,
no environment input). Skills keep catalog order within each category, so the
catalog's entry order is the reading order of the figure.

Layout: a title, a two-line subtitle, a proportional bar and legend, then three
fixed columns of cards (COLUMN_LAYOUT). Each skill row shows its label (`label` or
`labelKo`) and, below it, the skill name in monospace; skills with
`invocation: explicit` get a badge (`direct` / `직접`) on the label line. Labels are
never shortened: a label wider than the card text width is an error to fix in the
catalog. Both languages share one layout and one set of sizes.

Size: GitHub shows README images at most about 880 px wide, so the figure is scaled
by 880 / WIDTH = 880 / 1200 = 0.733. Text sizes are chosen so that, after that
scaling, skill names are at least 12 px, labels at least 13 px and card titles at
least 15 px (MIN_DISPLAY; every other role at least 12 px):
  name 16.5 x 0.733 = 12.1 px, label 18 x 0.733 = 13.2 px, card 21 x 0.733 = 15.4 px.
Three columns give CARD_WIDTH = (1200 - 2 x 10 - 2 x 8) / 3 = 388 px and a text width
of 388 - 12 - 2 = 374 px. The binding case is the longest monospace skill name,
`maintain-formal-verification-skill`: 34 x 0.6 em x 16.5 px = 336.6 px <= 374 px.
Four columns at this scale would leave 277 px, too narrow for it. The renderer
checks all of these.

Width model: sans-serif text uses measure_em from the svg-diagram skill (Hangul and
other full-width characters 1 em, Latin 0.55 em, spaces 0.25 em); monospace text
uses 0.6 em per character. Korean fonts in the stack (Apple SD Gothic Neo, Noto
Sans KR, Malgun Gothic) draw Hangul at or below 1 em, so the Hangul estimate is
conservative; the figures were also measured in a browser with getComputedTextLength.

Usage:
    node dist/scripts/render_skill_map.js                 write both SVGs
    node dist/scripts/render_skill_map.js --lang ko       write only the Korean SVG
    node dist/scripts/render_skill_map.js --check         exit 1 if either SVG is stale
*/
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isMain } from '../runtime/entry.js';
import { sourceRoot } from './doctor-work.js';
import { measure_em } from '../skills/public/artifacts/svg-diagram/scripts/measure_label.js';

export const CATALOG = 'contracts/skill-catalog.json';
export const OUTPUT = 'docs/images/skill-map.svg';
export const OUTPUT_KO = 'docs/images/skill-map.ko.svg';
export type Lang = 'en' | 'ko';
export const OUTPUTS: Record<Lang, string> = { en: OUTPUT, ko: OUTPUT_KO };
/**
Card columns, top to bottom. Every catalog category and `support` must appear exactly once.
Rows per column: workflow 14 + research 2 = 16, engineering 14 + artifacts 7 = 21,
operations 7 + support 9 = 16. With category sizes 14, 14, 9, 7, 7, 2 no three-way split
has a tallest column under 21 rows; this one keeps the other two columns equal.
*/
export const COLUMN_LAYOUT = [['workflow', 'research'], ['engineering', 'artifacts'], ['operations', 'support']];

export const WIDTH = 1200, README_WIDTH = 880;
export const SIZES = { title: 30, subtitle: 18, legend: 18, card: 21, label: 18, name: 16.5, badge: 16.5 };
/** Smallest allowed size in px after scaling to README_WIDTH, per text role. */
export const MIN_DISPLAY: Record<keyof typeof SIZES, number> = { title: 12, subtitle: 12, legend: 12, card: 15, label: 13, name: 12, badge: 12 };
const MARGIN = 10, GAP = 8, PAD_LEFT = 12, PAD_RIGHT = 2;
const CARD_WIDTH = (WIDTH - 2 * MARGIN - (COLUMN_LAYOUT.length - 1) * GAP) / COLUMN_LAYOUT.length;
export const TEXT_WIDTH = CARD_WIDTH - PAD_LEFT - PAD_RIGHT;
const MONO_EM = 0.6, BADGE_PAD = 7, BADGE_GAP = 8;
const HEADER_HEIGHT = 50, ROW_HEIGHT = 50, CARD_BOTTOM = 6;
const SANS_EN = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif";
const SANS_KO = "'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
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

type Entry = { name: string; label: string; labelKo: string; visibility: string; category?: string; invocation?: string };
type Catalog = { categories: string[]; entries: Entry[] };
type Counts = { total: number; publicCount: number; support: number; summary: string };
type Text = { title: string; heading: string; subtitle: (c: Counts) => [string, string]; desc: (c: Counts) => string; category: (category: string) => string; legend: (category: string, count: number) => string; badge: string; sans: string; label: (entry: Entry) => string; labelField: string };

const KO_CATEGORIES: Record<string, string> = { workflow: '워크플로', engineering: '엔지니어링', artifacts: '산출물', research: '조사', operations: '운영', support: '보조' };
export const TEXT: Record<Lang, Text> = {
  en: {
    title: 'jstack skill map', heading: 'jstack skills', sans: SANS_EN, badge: 'direct', labelField: 'label',
    subtitle: c => [`${c.total} skills: ${c.publicCount} public workflows and ${c.support} support procedures.`, 'A direct badge marks skills that run only when named.'],
    desc: c => `${c.total} jstack skills by category: ${c.summary}. ${c.publicCount} are public workflows and ${c.support} are support procedures. Skills marked direct run only when named explicitly.`,
    category: category => category, legend: (category, count) => `${category} ${count}`, label: entry => entry.label,
  },
  ko: {
    title: 'jstack 스킬 지도', heading: 'jstack 스킬', sans: SANS_KO, badge: '직접', labelField: 'labelKo',
    subtitle: c => [`스킬 ${c.total}개: 공개 워크플로 ${c.publicCount}개, 보조 절차 ${c.support}개.`, '직접 배지가 붙은 스킬은 이름을 불러야만 실행됩니다.'],
    desc: c => `jstack 스킬 ${c.total}개를 분류별로 보여 줍니다: ${c.summary}. 공개 워크플로가 ${c.publicCount}개, 보조 절차가 ${c.support}개입니다. 직접 배지가 붙은 스킬은 이름을 불러야만 실행됩니다.`,
    category: category => KO_CATEGORIES[category] ?? category, legend: (category, count) => `${KO_CATEGORIES[category] ?? category} ${count}개`, label: entry => entry.labelKo,
  },
};

const sansPx = (text: string, size: number) => measure_em(text) * size;
const monoPx = (text: string, size: number) => [...text].length * MONO_EM * size;
const badgeWidth = (t: Text) => Math.ceil(sansPx(t.badge, SIZES.badge)) + 2 * BADGE_PAD;
const legendWidth = (label: string) => 20 + Math.ceil(sansPx(label, SIZES.legend)) + 28;
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** WCAG relative-luminance contrast ratio between two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => { const [r, g, bl] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!; };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05);
}

/** Entries grouped by category in catalog order; support entries form the `support` group. */
export function groupEntries(catalog: Catalog): Map<string, Entry[]> {
  const groups = new Map<string, Entry[]>([...catalog.categories, 'support'].map(category => [category, []]));
  for (const entry of catalog.entries) {
    const category = entry.visibility === 'support' ? 'support' : entry.category!;
    if (!groups.has(category)) throw new Error(`unknown category for ${entry.name}: ${category}`);
    groups.get(category)!.push(entry);
  }
  return groups;
}

/** Reject anything that would render unreadable, overflow, or silently drop a category. */
function checkFigure(groups: Map<string, Entry[]>, t: Text, counts: Counts): void {
  const placed = COLUMN_LAYOUT.flat();
  if (new Set(placed).size !== placed.length || placed.length !== groups.size || !placed.every(category => groups.has(category))) throw new Error(`COLUMN_LAYOUT must place each category once: ${[...groups.keys()].join(', ')}`);
  const scale = README_WIDTH / WIDTH;
  for (const [role, size] of Object.entries(SIZES) as [keyof typeof SIZES, number][]) if (size * scale < MIN_DISPLAY[role]) throw new Error(`${role} text is ${(size * scale).toFixed(2)} px in the README, below ${MIN_DISPLAY[role]} px`);
  const inner = WIDTH - 2 * (MARGIN + PAD_LEFT);
  for (const line of t.subtitle(counts)) if (sansPx(line, SIZES.subtitle) > inner) throw new Error(`subtitle too wide: ${line}`);
  if ([...groups].reduce((sum, [category, entries]) => sum + legendWidth(t.legend(category, entries.length)), 0) > inner) throw new Error('legend too wide');
  for (const category of placed) {
    const colors = PALETTE[category]; if (!colors) throw new Error(`no palette for category ${category}`);
    for (const [fg, bg] of [[colors.ink, colors.tint], [INK, colors.tint], [MUTED, colors.tint], [colors.ink, PAGE], [INK, PAGE], [MUTED, PAGE]] as const) if (contrast(fg, bg) < 4.5) throw new Error(`contrast below 4.5:1 for ${category}: ${fg} on ${bg}`);
    for (const entry of groups.get(category)!) {
      if (monoPx(entry.name, SIZES.name) > TEXT_WIDTH) throw new Error(`skill name too wide: ${entry.name}`);
      const label = t.label(entry), width = sansPx(label ?? '', SIZES.label);
      // A badge sits PAD_LEFT from the right edge, so a badged label has CARD_WIDTH - 2 * PAD_LEFT.
      const room = entry.invocation === 'explicit' ? CARD_WIDTH - 2 * PAD_LEFT - BADGE_GAP - badgeWidth(t) : TEXT_WIDTH;
      if (!label || width > room) throw new Error(`label too wide for the card, shorten ${t.labelField} in ${CATALOG}: ${entry.name} (${label})`);
    }
  }
}

const cardHeight = (count: number) => HEADER_HEIGHT + count * ROW_HEIGHT + CARD_BOTTOM;

export function renderSkillMap(catalog: Catalog, lang: Lang = 'en'): string {
  const t = TEXT[lang], groups = groupEntries(catalog);
  const categories = [...groups.keys()], total = catalog.entries.length, support = groups.get('support')!.length;
  const counts: Counts = { total, support, publicCount: total - support, summary: categories.map(category => t.legend(category, groups.get(category)!.length)).join(', ') };
  checkFigure(groups, t, counts);
  const SANS = t.sans, [line1, line2] = t.subtitle(counts);
  const barY = 108, barHeight = 16, legendY = barY + barHeight + 32, cardsY = legendY + 22;
  const columnHeight = (column: string[]) => column.reduce((sum, category) => sum + cardHeight(groups.get(category)!.length), 0) + (column.length - 1) * GAP;
  const height = cardsY + Math.max(...COLUMN_LAYOUT.map(columnHeight)) + MARGIN;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title desc">`);
  out.push(`<title id="title">${escape(t.title)}</title>`);
  out.push(`<desc id="desc">${escape(t.desc(counts))}</desc>`);
  out.push(`<rect width="${WIDTH}" height="${height}" fill="${PAGE}"/>`);
  out.push(`<text x="${MARGIN + PAD_LEFT}" y="42" font-family="${SANS}" font-size="${SIZES.title}" font-weight="700" fill="${INK}">${escape(t.heading)}</text>`);
  out.push(`<text x="${MARGIN + PAD_LEFT}" y="70" font-family="${SANS}" font-size="${SIZES.subtitle}" fill="${MUTED}">${escape(line1)}</text>`);
  out.push(`<text x="${MARGIN + PAD_LEFT}" y="94" font-family="${SANS}" font-size="${SIZES.subtitle}" fill="${MUTED}">${escape(line2)}</text>`);
  let x = MARGIN; const barWidth = WIDTH - 2 * MARGIN;
  categories.forEach((category, index) => {
    const w = index === categories.length - 1 ? MARGIN + barWidth - x : Math.round((groups.get(category)!.length / total) * barWidth);
    out.push(`<rect x="${x}" y="${barY}" width="${w}" height="${barHeight}" fill="${PALETTE[category]!.bar}"/>`); x += w;
  });
  x = MARGIN + PAD_LEFT;
  for (const category of categories) {
    const label = t.legend(category, groups.get(category)!.length);
    out.push(`<rect x="${x}" y="${legendY - 13}" width="14" height="14" rx="2" fill="${PALETTE[category]!.bar}"/>`);
    out.push(`<text x="${x + 20}" y="${legendY}" font-family="${SANS}" font-size="${SIZES.legend}" fill="${INK}">${escape(label)}</text>`);
    x += legendWidth(label);
  }
  COLUMN_LAYOUT.forEach((column, index) => {
    let y = cardsY; const cx = MARGIN + index * (CARD_WIDTH + GAP);
    for (const category of column) {
      const entries = groups.get(category)!, colors = PALETTE[category]!, h = cardHeight(entries.length);
      out.push(`<g>`);
      out.push(`<rect x="${cx}" y="${y}" width="${CARD_WIDTH}" height="${h}" rx="6" fill="${colors.tint}" stroke="${colors.bar}" stroke-opacity="0.45"/>`);
      out.push(`<rect x="${cx}" y="${y}" width="${CARD_WIDTH}" height="4" fill="${colors.bar}"/>`);
      out.push(`<text x="${cx + PAD_LEFT}" y="${y + 34}" font-family="${SANS}" font-size="${SIZES.card}" font-weight="700" fill="${colors.ink}">${escape(t.category(category))}</text>`);
      out.push(`<text x="${cx + CARD_WIDTH - PAD_LEFT}" y="${y + 34}" text-anchor="end" font-family="${SANS}" font-size="${SIZES.card}" font-weight="600" fill="${colors.ink}">${entries.length}</text>`);
      let ry = y + HEADER_HEIGHT;
      for (const entry of entries) {
        out.push(`<text x="${cx + PAD_LEFT}" y="${ry + 17}" font-family="${SANS}" font-size="${SIZES.label}" fill="${INK}">${escape(t.label(entry))}</text>`);
        out.push(`<text x="${cx + PAD_LEFT}" y="${ry + 38}" font-family="${MONO}" font-size="${SIZES.name}" fill="${MUTED}">${escape(entry.name)}</text>`);
        if (entry.invocation === 'explicit') {
          const bw = badgeWidth(t), bx = cx + CARD_WIDTH - PAD_LEFT - bw;
          out.push(`<rect x="${bx}" y="${ry + 1}" width="${bw}" height="22" rx="11" fill="${PAGE}" stroke="${colors.ink}" stroke-width="1"/>`);
          out.push(`<text x="${bx + bw / 2}" y="${ry + 17}" text-anchor="middle" font-family="${SANS}" font-size="${SIZES.badge}" fill="${colors.ink}">${escape(t.badge)}</text>`);
        }
        ry += ROW_HEIGHT;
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
  const at = argv.indexOf('--lang'), only = at >= 0 ? argv[at + 1] : undefined;
  if (only !== undefined && only !== 'en' && only !== 'ko') { console.error('--lang must be en or ko'); return 2; }
  const langs: Lang[] = only ? [only] : ['en', 'ko'], catalog = loadCatalog(root);
  let stale = 0;
  for (const lang of langs) {
    const svg = renderSkillMap(catalog, lang), target = join(root, OUTPUTS[lang]);
    if (argv.includes('--check')) {
      let current = ''; try { current = readFileSync(target, 'utf8'); } catch { /* missing counts as stale */ }
      if (current !== svg) { console.error(`${OUTPUTS[lang]} is stale; run node dist/scripts/render_skill_map.js`); stale++; }
      continue;
    }
    mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, svg); console.log(`wrote ${OUTPUTS[lang]}`);
  }
  return stale ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
