import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { sourceRoot } from './doctor-work.js';

// README.ko.md translates README.md. Meaning is reviewed by people; these checks only
// pin the structure, so an English change without a matching translation fails here.
const root = sourceRoot();
const read = (name: string) => readFileSync(join(root, name), 'utf8');
export const headingLevels = (text: string) => [...text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/^(#{1,6}) /gm)].map(match => match[1]!.length);
export const codeBlocks = (text: string) => [...text.matchAll(/^```[^\n]*\n[\s\S]*?^```/gm)].map(match => match[0]);

test('README.ko.md: headings match README.md in number, order and level', () => {
  const en = headingLevels(read('README.md')), ko = headingLevels(read('README.ko.md'));
  assert.ok(en.length > 10); assert.deepEqual(ko, en);
});

test('README.ko.md: code blocks are identical to README.md', () => {
  const en = codeBlocks(read('README.md'));
  assert.ok(en.length > 5); assert.deepEqual(codeBlocks(read('README.ko.md')), en);
});

test('README.ko.md: a changed code block or a dropped heading is detected', () => {
  const en = read('README.md');
  assert.notDeepEqual(codeBlocks(en.replace('jst status\n```', 'jst status --json\n```')), codeBlocks(en));
  assert.notDeepEqual(headingLevels(en.replace('\n### Disk diagnostics\n', '\n')), headingLevels(en));
});
