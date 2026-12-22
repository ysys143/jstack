/** Codex session migration: schema guards before writes, association rules, and a failed transaction. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { codex, rollback } from '../scripts/migrate_sessions.js';
import { load } from '../scripts/session_migration/common.js';
import { Fixture } from './_fixtures.js';

test('schema drift, missing metadata and missing parents fail before writes', async t => {
  const f = new Fixture(t); await f.codex();
  await f.sql(f.destination, 'ALTER TABLE threads ADD COLUMN unexpected TEXT'); await assert.rejects(f.plan('codex'), /schemas differ/);
  await f.sql(f.source, 'ALTER TABLE threads ADD COLUMN unexpected TEXT; DELETE FROM threads'); await assert.rejects(f.plan('codex'), /metadata missing/);
  assert.equal(existsSync(join(f.destination, 'sessions')), false);
  const g = new Fixture(t); await g.codex(); await g.sql(g.destination, 'DELETE FROM threads'); await assert.rejects(g.plan('codex'), /Parent sessions/);
});

test('history schema/missing database/misaligned cursor fail before writes', async t => {
  const f = new Fixture(t); await f.codex(); await f.sql(f.destination, 'ALTER TABLE thread_items ADD COLUMN unexpected TEXT', 'history'); await assert.rejects(f.plan('codex'), /history schemas differ/);
  const g = new Fixture(t); await g.codex(); rmSync(join(g.source, 'thread_history_1.sqlite')); await assert.rejects(g.plan('codex'), /history database/);
  const h = new Fixture(t); await h.codex(); await h.sql(h.source, 'UPDATE thread_history_projection_state SET next_rollout_byte_offset=1', 'history'); await assert.rejects(h.plan('codex'), /cursor does not align/);
  assert.equal(existsSync(join(h.destination, 'sessions')), false);
});

test('foreign local associations clear while source type and destination associations survive', async t => {
  const f = new Fixture(t); await f.codex();
  for (const profile of [f.source, f.destination]) await f.sql(profile, 'ALTER TABLE threads ADD COLUMN source TEXT; ALTER TABLE threads ADD COLUMN section_position REAL; ALTER TABLE threads ADD COLUMN section_entered_at_ms INTEGER');
  await f.sql(f.source, "UPDATE threads SET project_id='group',thread_section_id='section',section_position=1,section_entered_at_ms=100,source='subagent' WHERE id='child'");
  const plan = await f.plan('codex'), row = plan.database!.after.threads![0]!;
  for (const key of codex.LOCAL_ASSOCIATIONS) assert.equal(row[key], null); assert.equal(row.source, 'subagent');
  await f.run(plan); await f.sql(f.destination, "UPDATE threads SET project_id='destination-group' WHERE id='child'");
  assert.equal((await f.plan('codex')).database!.after.threads![0]!.project_id, 'destination-group');
});

test('state/history transaction failure restores both DBs, and file journal rolls back', async t => {
  const f = new Fixture(t); await f.codex(); const plan = await f.plan('codex');
  await assert.rejects(f.run(plan, 'receipt', { ...f.options, fault: phase => { if (phase === 'before-history-write') throw new Error('history write failure'); } }), /history write failure/);
  assert.equal(load(join(f.receipt(), 'receipt.json')).status, 'interrupted');
  assert.equal((await codex.snapshot(plan.database!.path, ['child'], f.options)).threads!.length, 0);
  assert.ok(Object.values(await codex.snapshot(plan.history!.path, ['child'], f.options)).every(rows => rows.length === 0));
  await rollback(f.receipt(), f.options); assert.equal(existsSync(plan.files[0]!.target), false);
});
