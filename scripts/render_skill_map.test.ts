import { strict as assert } from 'node:assert';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { sourceRoot } from './doctor-work.js';
import { CATALOG, OUTPUT, OUTPUT_KO, contrast, loadCatalog, main, renderSkillMap } from './render_skill_map.js';

const root = sourceRoot();
const catalog = () => loadCatalog(root);
const committed = () => readFileSync(join(root, OUTPUT), 'utf8');
const committedKo = () => readFileSync(join(root, OUTPUT_KO), 'utf8');
const names = (svg: string) => new Set([...svg.matchAll(/font-family="ui-monospace[^"]*"[^>]*>([^<]+)</g)].map(match => match[1]!));

function fixture(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'jstack-skill-map-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const rel of [CATALOG, OUTPUT, OUTPUT_KO]) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); cpSync(join(root, rel), join(dir, rel)); }
  return dir;
}

test('skill map: committed SVG is byte-identical to a fresh render', () => {
  assert.equal(renderSkillMap(catalog()), committed());
  assert.equal(renderSkillMap(catalog()), renderSkillMap(catalog()));
  assert.equal(renderSkillMap(catalog(), 'ko'), committedKo());
  assert.equal(renderSkillMap(catalog(), 'ko'), renderSkillMap(catalog(), 'ko'));
});

test('skill map: every public and support catalog skill is named in the SVG', () => {
  const entries = catalog().entries;
  assert.ok(entries.some(entry => entry.visibility === 'support') && entries.some(entry => entry.visibility === 'public'));
  for (const svg of [committed(), committedKo()]) assert.deepEqual([...names(svg)].sort(), entries.map(entry => entry.name).sort());
});

test('skill map: the Korean SVG shows every labelKo, and a changed Korean label fails', () => {
  const entries = catalog().entries, svg = committedKo();
  assert.ok(entries.every(entry => svg.includes(`>${entry.labelKo}<`)));
  const tampered = svg.replace('>결함 찾기<', '>결함 탐색<');
  assert.notEqual(tampered, svg); assert.notEqual(tampered, renderSkillMap(catalog(), 'ko'));
  assert.ok(!entries.every(entry => tampered.includes(`>${entry.labelKo}<`)));
});

test('skill map: a stale Korean SVG alone fails the check', t => {
  const dir = fixture(t), file = join(dir, OUTPUT_KO);
  writeFileSync(file, readFileSync(file, 'utf8').replace('>결함 찾기<', '>결함 탐색<'));
  assert.equal(main(['--check'], dir), 1); assert.equal(main(['--check', '--lang', 'en'], dir), 0);
});

test('skill map: a catalog change without a re-render fails the check', t => {
  const dir = fixture(t), file = join(dir, CATALOG), doc = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(main(['--check'], dir), 0);
  doc.entries.push({ owner: 'fixture-new', name: 'fixture-new', label: 'Fixture skill', labelKo: '시험용 스킬', visibility: 'public', category: 'workflow', aliases: [], purpose: 'Exercise the stale-figure check.' });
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

test('skill map: rows show catalog labels in catalog order, and an overlong label is rejected', () => {
  const svg = committed(), entries = catalog().entries.filter(entry => entry.visibility === 'public' && entry.category === 'workflow');
  const positions = entries.map(entry => svg.indexOf(`>${entry.label}<`));
  assert.ok(positions.every(at => at > 0)); assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  const wide = catalog(); wide.entries[0]!.label = 'An overlong label that cannot fit in one card line';
  assert.throws(() => renderSkillMap(wide), /label too wide/);
  const wideKo = catalog(); wideKo.entries[0]!.labelKo = '한국어 표시명이 너무 길어서 카드 한 줄에 들어가지 않음';
  assert.throws(() => renderSkillMap(wideKo, 'ko'), /label too wide/);
});

test('skill map: contrast helper matches WCAG reference values', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#ffffff') < 4.5, true);
});
