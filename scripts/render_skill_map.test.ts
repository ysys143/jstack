import { strict as assert } from 'node:assert';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { sourceRoot } from './doctor-work.js';
import { CATALOG, OUTPUT, contrast, describe, loadCatalog, main, renderSkillMap } from './render_skill_map.js';

const root = sourceRoot();
const catalog = () => loadCatalog(root);
const committed = () => readFileSync(join(root, OUTPUT), 'utf8');
const names = (svg: string) => new Set([...svg.matchAll(/font-family="ui-monospace[^"]*"[^>]*>([^<]+)</g)].map(match => match[1]!));

function fixture(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'jstack-skill-map-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const rel of [CATALOG, OUTPUT]) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); cpSync(join(root, rel), join(dir, rel)); }
  return dir;
}

test('skill map: committed SVG is byte-identical to a fresh render', () => {
  assert.equal(renderSkillMap(catalog()), committed());
  assert.equal(renderSkillMap(catalog()), renderSkillMap(catalog()));
});

test('skill map: every public and support catalog skill is named in the SVG', () => {
  const entries = catalog().entries, shown = names(committed());
  assert.ok(entries.some(entry => entry.visibility === 'support') && entries.some(entry => entry.visibility === 'public'));
  assert.deepEqual([...shown].sort(), entries.map(entry => entry.name).sort());
});

test('skill map: a catalog change without a re-render fails the check', t => {
  const dir = fixture(t), file = join(dir, CATALOG), doc = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(main(['--check'], dir), 0);
  doc.entries.push({ owner: 'fixture-new', name: 'fixture-new', visibility: 'public', category: 'workflow', aliases: [], purpose: 'Exercise the stale-figure check.' });
  writeFileSync(file, JSON.stringify(doc));
  assert.equal(main(['--check'], dir), 1);
  doc.entries = doc.entries.filter((entry: { name: string }) => entry.name !== 'fixture-new' && entry.name !== 'review');
  writeFileSync(file, JSON.stringify(doc));
  assert.equal(main(['--check'], dir), 1);
});

test('skill map: a renamed skill in the SVG fails the name check', () => {
  const tampered = committed().replace('>review<', '>reviews<');
  assert.notDeepEqual([...names(tampered)].sort(), catalog().entries.map(entry => entry.name).sort());
});

test('skill map: descriptions shorten at phrase boundaries, never mid-word', () => {
  const long = 'Maintain host profiles, plugin entries, project names, and both Claude and Codex sessions across every installed host profile.';
  const result = describe(long);
  assert.ok(long.startsWith(result.lines.join(' ')) || result.insufficient);
  assert.doesNotMatch(result.text, /…|\.\.\.|[,\s]$/);
  assert.equal(describe('First clause; second clause.').text, 'First clause');
});

test('skill map: contrast helper matches WCAG reference values', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#ffffff') < 4.5, true);
});
