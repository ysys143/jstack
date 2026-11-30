'use strict';
// Minimal figure: node example.js <Virgil.otf> <outdir>
const { init, Fig, GPU, ARROW, BODY } = require('./handdrawn');

const [, , font, out] = process.argv;
if (!font || !out) { console.error('usage: node example.js <Virgil.otf> <outdir>'); process.exit(2); }
init(font, out);

const f = new Fig('example', 760, 220, 7);
f.box(20, 60, 240, 100);
f.text(140, 118, 'backend', { size: BODY });
f.arrow(268, 110, 492, 110);
f.text(380, 90, `query ${ARROW} ids`, { size: BODY });
f.box(500, 60, 240, 100, { color: GPU, fill: true, gap: 14 });
f.text(620, 118, 'GPU daemon', { size: BODY, halo: 6 });
process.exit(f.save() ? 1 : 0);
