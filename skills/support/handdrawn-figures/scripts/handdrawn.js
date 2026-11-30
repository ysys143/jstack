'use strict';
// Hand-drawn (rough.js + Virgil) SVG figure helpers, extracted from the PGConf.Asia 2026
// deck script figs-v8.js. Needs roughjs@4.6.6 and opentype.js@1.3.4 on NODE_PATH.
// Call init(virgilOtfPath, outDir) before creating a Fig.

const fs = require('fs');
const path = require('path');
const roughLib = require('roughjs/bundled/rough.cjs.js');
const rough = roughLib.default || roughLib;
const opentype = require('opentype.js');

let HAND, SANS, FONT, UPM, OUT;
let CLEAN = new Set();

function init(fontPath, outDir, opts = {}) {
  OUT = outDir;
  HAND = opentype.loadSync(fontPath);
  CLEAN = new Set(opts.clean || []);
  if (CLEAN.size) SANS = opentype.loadSync(process.env.FIG_SANS || '/System/Library/Fonts/Supplemental/Arial.ttf');
  FONT = HAND; UPM = FONT.unitsPerEm;
  fs.mkdirSync(OUT, { recursive: true });
}

const INK = '#1a1a1a', GPU = '#d9622b', BLUE = '#1f4e8c', GREY = '#777777', WHITE = '#ffffff';
// Text that carries meaning (questions, arrow labels, caveats) is at least 24 px in INK or
// DARK; GREY at 20 px is kept for decorative tags. Orange marks the GPU at query time only.
const DARK = '#555555', BODY = 24;
const DOT = '·', TIMES = '×', ARROW = '→', APPROX = '≈', GEQ = '≥';
const MIN_PX = 20;     // smallest text on the slide
const AXIS = 0.275;    // height of the maths axis in em (centre of "=" in Virgil)
const PAD = 4;         // text must stay this far from lines and other text
const r1 = (v) => Math.round(v * 10) / 10;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- text layout -----------------------------------------------------------

function layout(s, size) {
  const k = size / UPM;
  const items = [];
  let x = 0;
  for (const ch of Array.from(s)) {
    if (ch === ARROW) { items.push({ kind: 'arrow', x }); x += 0.95 * size; continue; }
    if (ch === APPROX) { items.push({ kind: 'approx', x }); x += 0.62 * size; continue; }
    if (ch === GEQ) { items.push({ kind: 'geq', x }); x += 0.52 * size; continue; }
    const g = FONT.charToGlyph(ch);
    if (!g || g.index === 0) throw new Error(`Virgil has no glyph for ${JSON.stringify(ch)} in ${JSON.stringify(s)}`);
    items.push({ kind: 'glyph', g, x });
    x += g.advanceWidth * k;
  }
  return { items, width: x };
}

// ---- geometry for the checks -------------------------------------------------

const inflate = (b, d) => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

function segHitsRect([x1, y1, x2, y2], [rx1, ry1, rx2, ry2]) {
  // Liang-Barsky clip of the segment against the rectangle
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - rx1], [dx, rx2 - x1], [-dy, y1 - ry1], [dy, ry2 - y1]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}

// ---- the figure -----------------------------------------------------------------

class Fig {
  constructor(name, w, h, seed = 7, sw = 2.4) {
    this.name = name; this.w = w; this.h = h; this.sw = sw;
    this.out = []; this.defs = new Map(); this.texts = []; this.segs = [];
    this.clean = CLEAN.has(name);
    FONT = this.clean ? SANS : HAND; UPM = FONT.unitsPerEm;
    this.g = rough.generator({ options: { seed, roughness: this.clean ? 0 : 1.1, bowing: this.clean ? 0 : 0.7, strokeWidth: sw } });
  }

  _emit(d) {
    for (const p of this.g.toPaths(d)) {
      this.out.push(`<path d="${p.d}" stroke="${p.stroke}" stroke-width="${p.strokeWidth}" fill="${p.fill || 'none'}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
  }
  _seg(x1, y1, x2, y2) { this.segs.push([x1, y1, x2, y2]); }
  _poly(pts, closed) {
    for (let i = 0; i + 1 < pts.length; i++) this._seg(...pts[i], ...pts[i + 1]);
    if (closed) this._seg(...pts[pts.length - 1], ...pts[0]);
  }
  _opts(o, extra = {}) {
    const opts = { stroke: o.color || INK, strokeWidth: o.sw || this.sw, ...extra };
    if (o.rough !== undefined && !this.clean) opts.roughness = o.rough;
    return opts;
  }

  box(x, y, w, h, o = {}) {
    const c = o.color || INK;
    this._emit(this.g.rectangle(x, y, w, h, this._opts(o, {
      fill: o.fill ? (o.fillColor || c) : undefined,
      fillStyle: o.solid ? 'solid' : 'hachure', hachureGap: o.gap || 9, fillWeight: 1, hachureAngle: -41,
    })));
    if (!o.noCheck) this._poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true);
  }
  line(x1, y1, x2, y2, o = {}) {
    this._emit(this.g.line(x1, y1, x2, y2, this._opts(o)));
    if (!o.noCheck) this._seg(x1, y1, x2, y2);
  }
  arrow(x1, y1, x2, y2, o = {}) {
    this.line(x1, y1, x2, y2, o);
    this.head(x2, y2, Math.atan2(y2 - y1, x2 - x1), o);
  }
  head(x, y, a, o = {}) {
    const L = o.headLen || 14, s = 0.45;
    this.line(x, y, x - L * Math.cos(a - s), y - L * Math.sin(a - s), o);
    this.line(x, y, x - L * Math.cos(a + s), y - L * Math.sin(a + s), o);
  }
  dashed(x1, y1, x2, y2, o = {}) {
    this.out.push(`<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${o.color || INK}" stroke-width="${o.sw || this.sw}" stroke-dasharray="9 7" stroke-linecap="round"/>`);
    if (!o.noCheck) this._seg(x1, y1, x2, y2);
  }
  dashedPath(pts, o = {}) {   // dashed polyline, arrow head at the last point
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${r1(p[0])} ${r1(p[1])}`).join('');
    this.out.push(`<path d="${d}" fill="none" stroke="${o.color || INK}" stroke-width="${o.sw || this.sw}" stroke-dasharray="9 7" stroke-linecap="round" stroke-linejoin="round"/>`);
    if (!o.noCheck) this._poly(pts, false);
    const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]];
    this.head(b[0], b[1], Math.atan2(b[1] - a[1], b[0] - a[0]), o);
  }
  dashedBox(x, y, w, h, o = {}) {
    this.out.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="6" fill="none" stroke="${o.color || INK}" stroke-width="${o.sw || this.sw}" stroke-dasharray="9 7"/>`);
    if (!o.noCheck) this._poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true);
  }
  _ring(x, y, d) {
    const n = 36, pts = [];
    for (let i = 0; i < n; i++) pts.push([x + d / 2 * Math.cos(2 * Math.PI * i / n), y + d / 2 * Math.sin(2 * Math.PI * i / n)]);
    this._poly(pts, true);
  }
  circle(x, y, d, o = {}) {
    const c = o.color || INK;
    this._emit(this.g.circle(x, y, d, this._opts(o, { fill: o.fill ? (o.fillColor || c) : undefined, fillStyle: 'solid' })));
    if (!o.noCheck) this._ring(x, y, d);
  }
  dashedCircle(x, y, d, o = {}) {
    this.out.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(d / 2)}" fill="none" stroke="${o.color || INK}" stroke-width="${o.sw || this.sw}" stroke-dasharray="8 6"/>`);
    if (!o.noCheck) this._ring(x, y, d);
  }
  polygon(pts, o = {}) {
    const c = o.color || INK;
    this._emit(this.g.polygon(pts, this._opts(o, { fill: o.fill ? (o.fillColor || c) : undefined, fillStyle: 'solid' })));
    if (!o.noCheck) this._poly(pts, true);
  }
  curveArrow(pts, o = {}) {   // smooth curve through pts, arrow head at the end
    this._emit(this.g.curve(pts, this._opts(o)));
    if (!o.noCheck) this._poly(pts, false);
    const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]];
    this.head(b[0], b[1], Math.atan2(b[1] - a[1], b[0] - a[0]), o);
  }
  star(x, y, R, o = {}) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? R * 0.45 : R;
      pts.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
    }
    this.polygon(pts, { fill: true, rough: 0.6, ...o });
  }
  num(x, y, n, o = {}) {   // badge: a disc (ink unless o.color) with a white digit or letter
    this.circle(x, y, 36, { fill: true, rough: 0.5, sw: 2, color: o.color || INK });
    this.text(x, y + 8, String(n), { size: 24, color: WHITE, skipShapes: true });
  }

  _glyph(g) {
    const id = `g${g.index}`;
    if (!this.defs.has(id)) this.defs.set(id, `<path id="${id}" d="${g.getPath(0, 0, UPM).toPathData(1)}"/>`);
    return id;
  }
  text(x, y, s, o = {}) {
    const size = o.size || 22, anchor = o.anchor || 'middle', color = o.color || INK;
    if (size < MIN_PX) throw new Error(`${this.name}: ${JSON.stringify(s)} is ${size} px, under ${MIN_PX}`);
    const { items, width } = layout(s, size);
    const x0 = anchor === 'middle' ? x - width / 2 : anchor === 'end' ? x - width : x;
    const k = size / UPM;
    const uses = [], strokes = [], glyphs = [];
    let bb = null;
    const grow = (a, b, c, d) => {
      glyphs.push([a, b, c, d]);
      bb = bb ? [Math.min(bb[0], a), Math.min(bb[1], b), Math.max(bb[2], c), Math.max(bb[3], d)] : [a, b, c, d];
    };
    const place = (g, gx, gy, sc) => {
      if (!g.path || !g.path.commands.length) return;   // a space
      uses.push(`<use xlink:href="#${this._glyph(g)}" transform="translate(${r1(gx)} ${r1(gy)}) scale(${+sc.toFixed(5)})"/>`);
      const b = g.getBoundingBox();
      grow(gx + b.x1 * sc, gy - b.y2 * sc, gx + b.x2 * sc, gy - b.y1 * sc);
    };
    for (const it of items) {
      const px = x0 + it.x;
      if (it.kind === 'glyph') place(it.g, px, y, k);
      else if (it.kind === 'arrow') {
        const ay = y - AXIS * size, xa = px + 0.08 * size, xb = px + 0.86 * size, h = 0.26 * size, t = 0.62;
        const hx = xb - h * Math.cos(t), hy = h * Math.sin(t);
        strokes.push(`M${r1(xa)} ${r1(ay)}L${r1(xb)} ${r1(ay)}M${r1(hx)} ${r1(ay - hy)}L${r1(xb)} ${r1(ay)}L${r1(hx)} ${r1(ay + hy)}`);
        grow(xa - 2, ay - hy - 2, xb + 2, ay + hy + 2);
      } else if (it.kind === 'geq') {   // ">" glyph raised, with a bar under it
        const g = FONT.charToGlyph('>'), gb = g.getBoundingBox(), sc = 0.78 * k;
        place(g, px + 0.04 * size - gb.x1 * sc, y - 0.16 * size + gb.y1 * sc, sc);
        const by = y - 0.03 * size, xa = px + 0.08 * size, xb = px + 0.44 * size;
        strokes.push(`M${r1(xa)} ${r1(by)}L${r1(xb)} ${r1(by)}`);
        grow(xa - 2, by - 2, xb + 2, by + 2);
      } else {
        const t = FONT.charToGlyph('~'), tb = t.getBoundingBox(), sc = 0.6 * k, mid = (tb.y1 + tb.y2) / 2;
        for (const dy of [-0.12, 0.12]) place(t, px + 0.02 * size - tb.x1 * sc, y - AXIS * size + dy * size + mid * sc, sc);
      }
    }
    const sw = r1(0.075 * size);
    if (o.halo) {
      this.out.push(`<g fill="${WHITE}" stroke="${WHITE}" stroke-width="${r1(2 * o.halo / k)}" stroke-linejoin="round">${uses.join('')}</g>`);
      if (strokes.length) this.out.push(`<path d="${strokes.join('')}" fill="none" stroke="${WHITE}" stroke-width="${r1(sw + 2 * o.halo)}" stroke-linecap="round"/>`);
    }
    this.out.push(`<g fill="${color}" data-text="${esc(s)}" data-size="${size}">${uses.join('')}</g>`);
    if (strokes.length) this.out.push(`<path d="${strokes.join('')}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`);
    this.texts.push({ s, size, bb, glyphs, skipShapes: !!o.skipShapes });
    return bb;
  }
  lines(x, y, rows, o = {}) {   // several lines, one call per line; rows: [text, {opts}]
    let yy = y;
    for (const row of rows) {
      const [s, oo] = Array.isArray(row) ? row : [row, {}];
      const opt = { ...o, ...oo };
      this.text(x, yy, s, opt);
      yy += opt.pitch || Math.round((opt.size || 22) * 1.35);
    }
  }

  check() {
    const warn = [], T = this.texts;
    for (const t of T) {
      const [a, b, c, d] = t.bb;
      if (a < 2 || b < 2 || c > this.w - 2 || d > this.h - 2) warn.push(`outside the canvas: ${JSON.stringify(t.s)} [${r1(a)}, ${r1(b)}, ${r1(c)}, ${r1(d)}]`);
    }
    // text on text, glyph by glyph: stacked lines may share a line box but no glyph may
    // come within PAD of a glyph of another text
    for (let i = 0; i < T.length; i++) {
      for (let j = i + 1; j < T.length; j++) {
        if (!overlaps(inflate(T[i].bb, PAD / 2), inflate(T[j].bb, PAD / 2))) continue;
        const hit = T[i].glyphs.some((a) => T[j].glyphs.some((b) => overlaps(inflate(a, PAD / 2), inflate(b, PAD / 2))));
        if (hit) warn.push(`text on text: ${JSON.stringify(T[i].s)} / ${JSON.stringify(T[j].s)}`);
      }
    }
    for (const t of T) {
      if (t.skipShapes) continue;
      const box = inflate(t.bb, PAD);
      const hit = this.segs.find((s) => segHitsRect(s, box));
      if (hit) {
        const why = process.env.FIG_DEBUG ? ` text [${t.bb.map(r1)}] line [${hit.map(r1)}]` : '';
        warn.push(`a line touches ${JSON.stringify(t.s)}${why}`);
      }
    }
    return warn;
  }
  save() {
    const warn = this.check();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}">
<!-- ${this.name}: written with handdrawn.js; text is drawn with Virgil glyph outlines (SIL OFL 1.1) -->
<defs>
${[...this.defs.values()].join('\n')}
</defs>
<rect width="100%" height="100%" fill="#ffffff"/>
${this.out.join('\n')}
</svg>
`;
    fs.writeFileSync(path.join(OUT, `${this.name}.svg`), svg);
    const min = Math.min(...this.texts.map((t) => t.size));
    console.log(`wrote ${this.name}.svg  ${this.w}x${this.h}  texts ${this.texts.length}  smallest ${min}px  warnings ${warn.length}`);
    for (const w of warn) console.log(`  WARN ${w}`);
    return warn.length;
  }
}

const textWidth = (s, size) => layout(s, size).width;
// split s at spaces into lines no wider than maxW (a single long word stays whole)
const wrap = (s, size, maxW) => {
  const out = [];
  let line = '';
  for (const word of s.split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (!line || textWidth(t, size) <= maxW) line = t;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out;
};
module.exports = { init, Fig, textWidth, wrap, INK, GPU, BLUE, GREY, WHITE, DARK, BODY, DOT, TIMES, ARROW, APPROX, GEQ };
