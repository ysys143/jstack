/**
 * Codex session migration: recovery after crashed applies, and data that must survive one. Kept apart from
 * migrate_sessions_codex.test.ts because Windows checks an ACL on every private write: one file took up to 860 s
 * there, against the 900 s limit per file.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { codex, rollback, rowsEqual } from '../scripts/migrate_sessions.js';
import { Fixture } from './_fixtures.js';

test('failure after DB commit or after journaled index intent is recoverable', async t => {
  for (const phase of ['after-database-commit', 'before-index-write', 'before-verify']) {
    const f = new Fixture(t); await f.codex(); const plan = await f.plan('codex');
    await assert.rejects(f.run(plan, 'receipt', { ...f.options, fault: current => { if (current === phase) throw new Error('injected crash'); } }), /injected crash/);
    await rollback(f.receipt(), f.options); assert.equal((await codex.snapshot(plan.database!.path, ['child'], f.options)).threads!.length, 0);
  }
});

test('mixed durable state/history blocks after a WAL crash are restored independently', async t => {
  const f = new Fixture(t); await f.codex(); const plan = await f.plan('codex'); await f.run(plan);
  const history = await f.connection(f.destination, 'history'); try { await history.transaction(() => codex.replaceHistory(history, plan.history!.ids, plan.history!.before, 'main')); } finally { await history.close(); }
  await rollback(f.receipt(), f.options);
  assert.ok(rowsEqual(await codex.snapshot(plan.database!.path, ['child'], f.options), plan.database!.before));
  assert.ok(rowsEqual(await codex.snapshot(plan.history!.path, ['child'], f.options), plan.history!.before));
});

test('in-place update preserves unowned cascade rows and exact original rollout bytes', async t => {
  const f = new Fixture(t), source = await f.codex(), original = readFileSync(source); f.destination = f.source;
  await f.sql(f.source, "DELETE FROM thread_spawn_edges; CREATE TABLE unowned(thread_id TEXT REFERENCES threads(id) ON DELETE CASCADE,value TEXT); INSERT INTO unowned VALUES ('child','preserve')");
  await f.run(await f.plan('codex')); await rollback(f.receipt(), f.options); assert.deepEqual(readFileSync(source), original);
  const db = await f.connection(f.source); try { assert.equal((await db.query('SELECT value FROM unowned'))[0]!.value, 'preserve'); } finally { await db.close(); }
});

test('existing destination dependencies are never silently replaced', async t => {
  const f = new Fixture(t); await f.codex(); await f.run(await f.plan('codex')); await f.sql(f.destination, "INSERT INTO thread_dynamic_tools VALUES ('child',0,'new-tool')");
  await assert.rejects(f.plan('codex'), /dependencies differ/);
});
