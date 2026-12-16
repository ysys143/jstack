import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Compiled to dist/hosts/claude/mods; the mod and the kit stay in the checkout.
const MOD = fileURLToPath(new URL('../../../../hosts/claude/mods/spinner-cat', import.meta.url));
const KIT = fileURLToPath(new URL('../../../../hosts/claude/mods/claude-code-testing.mjs', import.meta.url));
const kit = () => import(pathToFileURL(KIT).href);
function box(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'jstack-spinner-cat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Bundle a mod test file against the Node kit and run it; returns the TAP summary. */
async function runUnderNode(testFile: string, dir: string) {
  const { build } = await import('esbuild');
  const bundle = join(dir, 'bundle.test.mjs');
  await build({ entryPoints: [testFile], bundle: true, platform: 'node', format: 'esm', target: 'node20', jsxFactory: 'h', alias: { 'claude-code/testing': KIT }, external: ['claude-code'], outfile: bundle, logLevel: 'silent' });
  // A child that inherits this runner's context refuses to run files, so it starts without it.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', bundle], { encoding: 'utf8', env });
  const count = (name: string) => Number(new RegExp(`^# ${name} (\\d+)$`, 'm').exec(run.stdout)?.[1]);
  return { status: run.status, output: run.stdout + run.stderr, pass: count('pass'), fail: count('fail'), skips: [...run.stdout.matchAll(/# SKIP (.*)$/gm)].map(m => m[1]) };
}

test('spinner-cat: the tests that need no engine harness pass under Node', async t => {
  const { HARNESS_SKIP } = await kit();
  const result = await runUnderNode(join(MOD, 'tests/spinner-cat.test.tsx'), box(t));
  assert.equal(result.status, 0, result.output);
  // Ten tests: seven on the switch, the frames and the mode; three draw the Spinner and take the engine harness.
  assert.equal(result.pass, 7, result.output);
  assert.equal(result.fail, 0, result.output);
  assert.deepEqual(result.skips, [HARNESS_SKIP, HARNESS_SKIP, HARNESS_SKIP], result.output);
});

test('spinner-cat: a dot drawn in the fur fails the frame tests under Node', async t => {
  const dir = box(t);
  // A copy of the mod with one fur stroke turned into a dot, which reads as a spot.
  cpSync(MOD, join(dir, 'mod'), { recursive: true });
  const cat = join(dir, 'mod/hooks/cat.tsx'), source = readFileSync(cat, 'utf8');
  const stroke = "const STROKES = ['~', ' ', \"'\",";
  assert.ok(source.includes(stroke), 'the fur strokes this check mutates are gone; pick another mutation');
  writeFileSync(cat, source.replace(stroke, "const STROKES = ['.', ' ', \"'\","));
  const result = await runUnderNode(join(dir, 'mod/tests/spinner-cat.test.tsx'), dir);
  assert.equal(result.status, 1, result.output);
  assert.ok(result.fail >= 1, result.output);
});
