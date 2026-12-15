/**
Render docs/images/skill-map.svg, the README overview of every catalog skill.

The figure is generated from contracts/skill-catalog.json and never edited by hand.
Rendering is deterministic: the same catalog yields byte-identical SVG (no dates,
no environment input). Skills keep catalog order within each category, so the
catalog's entry order is the reading order of the figure.

Layout: a proportional bar and legend on top, then four fixed columns of cards
(COLUMN_LAYOUT). Each skill row shows its catalog `label` and, below it, the
skill name in monospace; skills with `invocation: explicit` get a `direct` badge
on the label line. Labels are never shortened: a label wider than the card text
width is an error to fix in the catalog.

Size: GitHub shows README images at most about 880 px wide, so the figure is
scaled by 880 / WIDTH. Every text size is chosen so that it is at least 10 px
after that scaling; the binding case is the longest monospace skill name
(34 characters at 0.6 em must fit the card text width). The renderer checks both.

Width model: sans-serif text uses measure_em from the svg-diagram skill
(0.55 em per Latin character, 0.25 em per space); monospace text uses 0.6 em
per character.

Usage:
    node dist/scripts/render_skill_map.js            write the SVG
    node dist/scripts/render_skill_map.js --check    exit 1 if the SVG is stale
*/
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isMain } from '../runtime/entry.js';
import { sourceRoot } from './doctor-work.js';
import { measure_em } from '../skills/public/artifacts/svg-diagram/scripts/measure_label.js';

export const CATALOG = 'contracts/skill-catalog.json';
export const OUTPUT = 'docs/images/skill-map.svg';
/** Card columns, top to bottom. Every catalog category and `support` must appear exactly once. */
export const COLUMN_LAYOUT = [['workflow'], ['engineering'], ['artifacts', 'operations'], ['research', 'support']];

export const WIDTH = 1280, README_WIDTH = 880, MIN_DISPLAY_PX = 10;
const MARGIN = 10, GAP = 8, PAD_LEFT = 9, PAD_RIGHT = 1;
const CARD_WIDTH = (WIDTH - 2 * MARGIN - (COLUMN_LAYOUT.length - 1) * GAP) / COLUMN_LAYOUT.length;
export const TEXT_WIDTH = CARD_WIDTH - PAD_LEFT - PAD_RIGHT;
export const SIZES = { title: 24, subtitle: 15, legend: 15, card: 18, label: 15, name: 14.6, badge: 14.6 };
const MONO_EM = 0.6, BADGE_PAD = 6, BADGE_GAP = 8;
const HEADER_HEIGHT = 44, ROW_HEIGHT = 42, CARD_BOTTOM = 6;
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

type Entry = { name: string; label: string; visibility: string; category?: string; invocation?: string };
type Catalog = { categories: string[]; entries: Entry[] };

const sansPx = (text: string, size: number) => measure_em(text) * size;
const monoPx = (text: string, size: number) => [...text].length * MONO_EM * size;
const badgeWidth = () => Math.ceil(sansPx('direct', SIZES.badge)) + 2 * BADGE_PAD;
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
function checkFigure(groups: Map<string, Entry[]>): void {
  const placed = COLUMN_LAYOUT.flat();
  if (new Set(placed).size !== placed.length || placed.length !== groups.size || !placed.every(category => groups.has(category))) throw new Error(`COLUMN_LAYOUT must place each category once: ${[...groups.keys()].join(', ')}`);
  const scale = README_WIDTH / WIDTH;
  for (const [role, size] of Object.entries(SIZES)) if (size * scale < MIN_DISPLAY_PX) throw new Error(`${role} text is ${(size * scale).toFixed(2)} px in the README, below ${MIN_DISPLAY_PX} px`);
  for (const category of placed) {
    const colors = PALETTE[category]; if (!colors) throw new Error(`no palette for category ${category}`);
    for (const [fg, bg] of [[colors.ink, colors.tint], [INK, colors.tint], [MUTED, colors.tint], [colors.ink, PAGE], [INK, PAGE], [MUTED, PAGE]] as const) if (contrast(fg, bg) < 4.5) throw new Error(`contrast below 4.5:1 for ${category}: ${fg} on ${bg}`);
    for (const entry of groups.get(category)!) {
      if (monoPx(entry.name, SIZES.name) > TEXT_WIDTH) throw new Error(`skill name too wide: ${entry.name}`);
      const labelWidth = sansPx(entry.label, SIZES.label) + (entry.invocation === 'explicit' ? BADGE_GAP + badgeWidth() : 0);
      if (labelWidth > TEXT_WIDTH) throw new Error(`label too wide for the card, shorten it in ${CATALOG}: ${entry.name} (${entry.label})`);
    }
  }
}

const cardHeight = (count: number) => HEADER_HEIGHT + count * ROW_HEIGHT + CARD_BOTTOM;

export function renderSkillMap(catalog: Catalog): string {
  const groups = groupEntries(catalog); checkFigure(groups);
  const categories = [...groups.keys()], total = catalog.entries.length, support = groups.get('support')!.length, publicCount = total - support;
  const barY = 76, barHeight = 14, legendY = barY + barHeight + 26, cardsY = legendY + 18;
  const columnHeight = (column: string[]) => column.reduce((sum, category) => sum + cardHeight(groups.get(category)!.length), 0) + (column.length - 1) * GAP;
  const height = cardsY + Math.max(...COLUMN_LAYOUT.map(columnHeight)) + MARGIN;
  const summary = categories.map(category => `${category} ${groups.get(category)!.length}`).join(', ');
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title desc">`);
  out.push(`<title id="title">jstack skill map</title>`);
  out.push(`<desc id="desc">${total} jstack skills by category: ${summary}. ${publicCount} are public workflows and ${support} are support procedures. Skills marked direct run only when named explicitly.</desc>`);
  out.push(`<rect width="${WIDTH}" height="${height}" fill="${PAGE}"/>`);
  out.push(`<text x="${MARGIN + PAD_LEFT}" y="36" font-family="${SANS}" font-size="${SIZES.title}" font-weight="700" fill="${INK}">jstack skills</text>`);
  out.push(`<text x="${MARGIN + PAD_LEFT}" y="62" font-family="${SANS}" font-size="${SIZES.subtitle}" fill="${MUTED}">${total} skills: ${publicCount} public workflows and ${support} support procedures. A direct badge marks skills that run only when named.</text>`);
  let x = MARGIN; const barWidth = WIDTH - 2 * MARGIN;
  categories.forEach((category, index) => {
    const w = index === categories.length - 1 ? MARGIN + barWidth - x : Math.round((groups.get(category)!.length / total) * barWidth);
    out.push(`<rect x="${x}" y="${barY}" width="${w}" height="${barHeight}" fill="${PALETTE[category]!.bar}"/>`); x += w;
  });
  x = MARGIN + PAD_LEFT;
  for (const category of categories) {
    const label = `${category} ${groups.get(category)!.length}`;
    out.push(`<rect x="${x}" y="${legendY - 11}" width="12" height="12" rx="2" fill="${PALETTE[category]!.bar}"/>`);
    out.push(`<text x="${x + 18}" y="${legendY}" font-family="${SANS}" font-size="${SIZES.legend}" fill="${INK}">${escape(label)}</text>`);
    x += 18 + Math.ceil(sansPx(label, SIZES.legend)) + 28;
  }
  COLUMN_LAYOUT.forEach((column, index) => {
    let y = cardsY; const cx = MARGIN + index * (CARD_WIDTH + GAP);
    for (const category of column) {
      const entries = groups.get(category)!, colors = PALETTE[category]!, h = cardHeight(entries.length);
      out.push(`<g>`);
      out.push(`<rect x="${cx}" y="${y}" width="${CARD_WIDTH}" height="${h}" rx="6" fill="${colors.tint}" stroke="${colors.bar}" stroke-opacity="0.45"/>`);
      out.push(`<rect x="${cx}" y="${y}" width="${CARD_WIDTH}" height="4" fill="${colors.bar}"/>`);
      out.push(`<text x="${cx + PAD_LEFT}" y="${y + 30}" font-family="${SANS}" font-size="${SIZES.card}" font-weight="700" fill="${colors.ink}">${escape(category)}</text>`);
      out.push(`<text x="${cx + CARD_WIDTH - PAD_LEFT}" y="${y + 30}" text-anchor="end" font-family="${SANS}" font-size="${SIZES.card}" font-weight="600" fill="${colors.ink}">${entries.length}</text>`);
      let ry = y + HEADER_HEIGHT;
      for (const entry of entries) {
        out.push(`<text x="${cx + PAD_LEFT}" y="${ry + 14}" font-family="${SANS}" font-size="${SIZES.label}" fill="${INK}">${escape(entry.label)}</text>`);
        out.push(`<text x="${cx + PAD_LEFT}" y="${ry + 32}" font-family="${MONO}" font-size="${SIZES.name}" fill="${MUTED}">${escape(entry.name)}</text>`);
        if (entry.invocation === 'explicit') {
          const bw = badgeWidth(), bx = cx + CARD_WIDTH - PAD_LEFT - bw;
          out.push(`<rect x="${bx}" y="${ry + 1}" width="${bw}" height="17" rx="8.5" fill="${PAGE}" stroke="${colors.ink}" stroke-width="0.9"/>`);
          out.push(`<text x="${bx + bw / 2}" y="${ry + 14}" text-anchor="middle" font-family="${SANS}" font-size="${SIZES.badge}" fill="${colors.ink}">direct</text>`);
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
  const svg = renderSkillMap(loadCatalog(root)), target = join(root, OUTPUT);
  if (argv.includes('--check')) {
    let current = ''; try { current = readFileSync(target, 'utf8'); } catch { /* missing counts as stale */ }
    if (current === svg) return 0;
    console.error(`${OUTPUT} is stale; run node dist/scripts/render_skill_map.js`); return 1;
  }
  mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, svg); console.log(`wrote ${OUTPUT}`); return 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(2));
