// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * A chat picture cut off by a restart left its "generating…" bubble forever.
 * At boot the sweep removes those placeholders and posts the same note the
 * failure path posts, once per thread, and leaves everything else alone.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpRoot = mkdtempSync(join(tmpdir(), 'pending-sweep-test-'));
const dbPath = join(tmpRoot, 'test.db');
writeFileSync(join(tmpRoot, 'config.yaml'), 'agent:\n  cwd: .\n  model: claude-sonnet-4-6\n');

const { initDb, getDb, createMessage, getMessages, sweepStalePendingImages } = await import('./db.js');

const now = new Date().toISOString();
before(() => {
  initDb(dbPath);
  const db = getDb();
  for (const t of ['t1', 't2']) {
    db.prepare(`INSERT INTO threads (id, name, type, created_at, last_activity_at) VALUES (?, ?, 'named', ?, ?)`).run(t, t, now, now);
  }
  createMessage({ id: 'normal', threadId: 't1', role: 'companion', content: 'hey', createdAt: now });
  createMessage({ id: 'pending-a', threadId: 't1', role: 'companion', content: 'Painting…', createdAt: now, metadata: { source: 'image_gen_pending' } });
  createMessage({ id: 'pending-b', threadId: 't1', role: 'companion', content: 'Painting…', createdAt: now, metadata: { source: 'image_gen_pending' } });
  createMessage({ id: 'other-meta', threadId: 't2', role: 'companion', content: 'a picture', createdAt: now, metadata: { source: 'image_gen' } });
});

after(() => rmSync(tmpRoot, { recursive: true, force: true }));

describe('sweepStalePendingImages', () => {
  it('clears the stuck placeholders and says so once per thread', () => {
    assert.equal(sweepStalePendingImages(), 2);
    const t1 = getMessages({ threadId: 't1', limit: 50 });
    assert.deepEqual(t1.filter((m) => m.role !== 'system').map((m) => m.id), ['normal']);
    const notes = t1.filter((m) => m.role === 'system');
    assert.equal(notes.length, 1);
    assert.match(notes[0].content, /didn't finish/);
    assert.deepEqual(getMessages({ threadId: 't2', limit: 50 }).map((m) => m.id), ['other-meta']);
  });

  it('a second boot does nothing', () => {
    assert.equal(sweepStalePendingImages(), 0);
    const notes = getMessages({ threadId: 't1', limit: 50 }).filter((m) => m.role === 'system');
    assert.equal(notes.length, 1);
  });
});
