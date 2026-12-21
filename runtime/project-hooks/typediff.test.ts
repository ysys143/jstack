import test from 'node:test';
import assert from 'node:assert/strict';
import { diffAgainst, parseDiagnostics, remapFiles, toCounts, type TypeDiagnostic } from './typediff.js';

const d = (file: string, line: number, rule: string, message: string): TypeDiagnostic => ({ file, line, rule, message });
const MYPY = [
  'pkg/b.py:2: error: Incompatible types in assignment (expression has type "int", variable has type "str")  [assignment]',
  'pkg/b.py:2: note: see docs',
  'pkg/c.py: error: Cannot find implementation or library stub for module named "x"  [import-not-found]',
  'pkg/d.py:7:5: error: Name "y" is not defined  [name-defined]',
].join('\n');

test('mypy output is read per error line; notes are not errors; a file-level error has line 0', () => {
  const r = parseDiagnostics('mypy', 1, MYPY, '', '/p');
  assert.ok(r.ok);
  assert.deepEqual(r.diagnostics.map(x => [x.file, x.line, x.rule]), [['pkg/b.py', 2, 'assignment'], ['pkg/c.py', 0, 'import-not-found'], ['pkg/d.py', 7, 'name-defined']]);
});

test('ty concise output and pyright JSON are read, relative to the directory the checker ran in', () => {
  const ty = parseDiagnostics('ty', 1, 'pkg/b.py:2:10: error[invalid-assignment] Object of type `int` is not assignable to `str`\nFound 1 diagnostic\n', '', '/p');
  assert.ok(ty.ok);
  assert.deepEqual(ty.diagnostics, [d('pkg/b.py', 2, 'invalid-assignment', 'Object of type `int` is not assignable to `str`')]);
  const json = JSON.stringify({ generalDiagnostics: [
    { file: '/p/pkg/b.py', severity: 'error', message: 'bad', range: { start: { line: 1, character: 9 } }, rule: 'reportAssignmentType' },
    { file: '/p/pkg/b.py', severity: 'warning', message: 'meh', range: { start: { line: 3, character: 0 } } },
  ] });
  const py = parseDiagnostics('pyright', 1, json, '', '/p');
  assert.ok(py.ok);
  assert.deepEqual(py.diagnostics, [d('pkg/b.py', 2, 'reportAssignmentType', 'bad')]);
});

test('an output that cannot be read is never an empty list', () => {
  for (const [checker, status, out] of [['mypy', 1, 'something unexpected'], ['ty', 1, 'weird'], ['pyright', 0, 'not json'], ['pyright', 0, '{}']] as const)
    assert.equal(parseDiagnostics(checker, status, out, '', '/p').ok, false, `${checker} ${out}`);
  assert.equal(parseDiagnostics('mypy', 2, 'pkg/a.py: error: Source file found twice under different module names', '', '/p').ok, false);
  assert.equal(parseDiagnostics('ty', 2, '', 'error: invalid config', '/p').ok, false);
  assert.equal(parseDiagnostics('mypy', null, '', '', '/p').ok, false);
  const clean = parseDiagnostics('mypy', 0, '', '', '/p');
  assert.ok(clean.ok && clean.diagnostics.length === 0);
});

test('an existing error that only moved is not new; a second equal error is', () => {
  const before = [d('a.py', 10, 'assignment', 'bad type'), d('b.py', 3, 'name-defined', 'Name "y" is not defined')];
  const snapshot = toCounts(before);
  const moved = diffAgainst(snapshot, [d('a.py', 14, 'assignment', 'bad type'), d('b.py', 3, 'name-defined', 'Name "y" is not defined')]);
  assert.deepEqual(moved.fresh, []);
  const doubled = diffAgainst(snapshot, [d('a.py', 10, 'assignment', 'bad type'), d('a.py', 20, 'assignment', 'bad type'), d('b.py', 3, 'name-defined', 'Name "y" is not defined')]);
  assert.deepEqual(doubled.fresh.map(x => [x.file, x.line]), [['a.py', 20]]);
});

test('an error in an untouched caller is new; a line number inside the message does not make it new', () => {
  const snapshot = toCounts([d('a.py', 1, 'attr', 'x defined on line 5')]);
  const r = diffAgainst(snapshot, [d('a.py', 1, 'attr', 'x defined on line 9'), d('caller.py', 4, 'arg-type', 'Argument 1 has incompatible type')]);
  assert.deepEqual(r.fresh.map(x => x.file), ['caller.py']);
});

test('an error that existed before is not new when an edit removes it and an undo restores it', () => {
  const snapshot = toCounts([d('a.py', 1, 'r', 'm'), d('a.py', 2, 'r', 'm')]);
  assert.deepEqual(diffAgainst(snapshot, [d('a.py', 1, 'r', 'm')]).fresh, []);
  assert.deepEqual(diffAgainst(snapshot, [d('a.py', 1, 'r', 'm'), d('a.py', 2, 'r', 'm')]).fresh, []);
  assert.equal(diffAgainst(snapshot, [d('a.py', 1, 'r', 'm'), d('a.py', 2, 'r', 'm'), d('a.py', 3, 'r', 'm')]).fresh.length, 1);
});

test('a renamed file keeps its recorded errors; a deleted file drops out', () => {
  const snapshot = toCounts([d('old.py', 1, 'r', 'm'), d('gone.py', 1, 'r', 'm')]);
  const remapped = remapFiles(snapshot, new Map([['old.py', 'new.py']]));
  const r = diffAgainst(remapped, [d('new.py', 5, 'r', 'm')]);
  assert.deepEqual(r.fresh, []);
});
