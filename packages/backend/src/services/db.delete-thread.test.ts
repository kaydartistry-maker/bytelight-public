// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Deleting a thread clears the rows the schema says cascade. Foreign keys
 * are never switched on in this house, so ON DELETE CASCADE never fires and
 * deleteThread has to do it by hand. Read-aloud audio files come back with
 * the attachment ids so the route removes them from disk too.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpRoot = mkdtempSync(join(tmpdir(), 'delete-thread-test-'));
const dbPath = join(tmpRoot, 'test.db');
writeFileSync(join(tmpRoot, 'config.yaml'), 'agent:\n  cwd: .\n  model: claude-sonnet-4-6\n');

const { initDb, getDb, createMessage, deleteThread } = await import('./db.js');

const now = new Date().toISOString();
function seed(threadId: string) {
  const db = getDb();
  db.prepare(`INSERT INTO threads (id, name, type, created_at, last_activity_at) VALUES (?, ?, 'named', ?, ?)`).run(threadId, threadId, now, now);
  createMessage({ id: `${threadId}-m1`, threadId, role: 'companion', content: 'hi', createdAt: now, metadata: { fileId: `${threadId}-attach` } });
  db.prepare('INSERT INTO message_tts (message_id, file_id, voice_used, created_at) VALUES (?, ?, ?, ?)').run(`${threadId}-m1`, `${threadId}-tts`, 'v', now);
  db.prepare('INSERT OR IGNORE INTO thread_companions (thread_id, companion_id) VALUES (?, ?)').run(threadId, 'companion-a');
  db.prepare('INSERT INTO thread_provider_sessions (thread_id, runtime_id, provider, model_ref, session_id, last_used_at) VALUES (?,?,?,?,?,?)').run(threadId, 'r', 'p', 'm', 's', now);
  db.prepare(`INSERT INTO companion_settings (companion_id, tier, provider_id, model_id, is_default, scope, thread_id, created_at, updated_at)
    VALUES ('companion-a', 'interactive', 'p', 'm', 0, 'thread', ?, ?, ?)`).run(threadId, now, now);
  db.prepare('INSERT INTO turn_leases (id, thread_id, user_message_id, prompt, had_images, attempts, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)').run(`${threadId}-lease`, threadId, `${threadId}-m1`, 'p', now);
}

function counts(threadId: string) {
  const db = getDb();
  const one = (sql: string) => (db.prepare(sql).get(threadId) as { n: number }).n;
  return {
    message_tts: one(`SELECT COUNT(*) AS n FROM message_tts WHERE message_id LIKE ? || '%'`),
    thread_companions: one('SELECT COUNT(*) AS n FROM thread_companions WHERE thread_id = ?'),
    thread_provider_sessions: one('SELECT COUNT(*) AS n FROM thread_provider_sessions WHERE thread_id = ?'),
    companion_settings: one('SELECT COUNT(*) AS n FROM companion_settings WHERE thread_id = ?'),
    turn_leases: one('SELECT COUNT(*) AS n FROM turn_leases WHERE thread_id = ?'),
    messages: one('SELECT COUNT(*) AS n FROM messages WHERE thread_id = ?'),
    threads: one('SELECT COUNT(*) AS n FROM threads WHERE id = ?'),
  };
}

before(() => {
  initDb(dbPath);
  getDb().prepare("INSERT OR IGNORE INTO companions (id, display_name, brain, sort_order, created_at) VALUES ('companion-a', 'Companion A', 'companion-a-b', 0, ?)").run(now);
  seed('gone-thread');
  seed('kept-thread');
});

after(() => rmSync(tmpRoot, { recursive: true, force: true }));

describe('deleteThread', () => {
  it('clears every row that points at the thread and hands back its audio files', () => {
    const fileIds = deleteThread('gone-thread');
    assert.ok(fileIds.includes('gone-thread-attach'));
    assert.ok(fileIds.includes('gone-thread-tts'));
    for (const [table, n] of Object.entries(counts('gone-thread'))) assert.equal(n, 0, table);
    const fk = getDb().prepare('PRAGMA foreign_key_check').all() as Array<{ table: string }>;
    const ours = ['message_tts', 'thread_companions', 'thread_provider_sessions'];
    assert.deepEqual(fk.filter((r) => ours.includes(r.table)), []);
  });

  it('leaves another thread alone', () => {
    for (const [table, n] of Object.entries(counts('kept-thread'))) assert.ok(n >= 1, table);
  });
});
