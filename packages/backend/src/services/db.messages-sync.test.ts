// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Reconnect sync asks SQL for only the missed messages. It must give exactly
 * what reading the newest 200 and filtering in JS gave, deleted rows included.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const tmpRoot = mkdtempSync(join(tmpdir(), 'messages-sync-test-'));
const dbPath = join(tmpRoot, 'test.db');
writeFileSync(join(tmpRoot, 'config.yaml'), 'agent:\n  cwd: .\n  model: claude-sonnet-4-6\n');

const { initDb, createMessage, getMessages, softDeleteMessage } = await import('./db.js');

const T = 'sync-thread';
before(() => {
  initDb(dbPath);
  const db = new Database(dbPath);
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO threads (id, name, type, created_at, last_activity_at) VALUES (?, 'sync', 'named', ?, ?)`).run(T, now, now);
  db.close();
  for (let i = 1; i <= 250; i++) {
    createMessage({ id: `s-${i}`, threadId: T, role: i % 2 ? 'user' : 'companion', content: `m${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() });
  }
  for (const i of [3, 120, 230, 248]) softDeleteMessage(`s-${i}`, new Date().toISOString());
});

after(() => rmSync(tmpRoot, { recursive: true, force: true }));

describe('getMessages afterSequence', () => {
  it('matches the old read-200-then-filter for every edge', () => {
    const newest200 = getMessages({ threadId: T, limit: 200 });
    const seqs = newest200.map((m) => m.sequence);
    const top = Math.max(...seqs);
    for (const x of [0, 1, 49, top - 200, top - 5, top - 1, top, top + 999]) {
      const old = newest200.filter((m) => m.sequence > x).map((m) => m.id);
      const next = getMessages({ threadId: T, limit: 200, afterSequence: x }).map((m) => m.id);
      assert.deepEqual(next, old, `lastSeen=${x}`);
    }
  });

  it('a phone five messages behind gets five rows, oldest first', () => {
    const all = getMessages({ threadId: T, limit: 200 });
    const lastSeen = all[all.length - 6].sequence;
    const missed = getMessages({ threadId: T, limit: 200, afterSequence: lastSeen });
    assert.equal(missed.length, 5);
    assert.deepEqual(missed.map((m) => m.id), all.slice(-5).map((m) => m.id));
  });
});
