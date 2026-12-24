// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The thread list's previews come from one query and match the old per-thread one (F22).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { initDb, getDb, createThread, createMessage, softDeleteMessage, getLastMessagePreviews } from './db.js';

const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString();

before(() => {
  initDb(':memory:');
  getDb().prepare("INSERT OR IGNORE INTO companions (id, display_name, brain, sort_order, created_at) VALUES ('companion-a', 'Companion A', 'companion-a-b', 0, ?)").run(at(0));
  for (const id of ['plain', 'deleted-last', 'empty', 'long', 'emoji']) {
    createThread({ id, name: id, type: 'named', createdAt: at(0), companionIds: ['companion-a'] });
  }
  createMessage({ id: 'p1', threadId: 'plain', role: 'user', content: 'first', createdAt: at(1) });
  createMessage({ id: 'p2', threadId: 'plain', role: 'companion', content: 'second', createdAt: at(2) });
  createMessage({ id: 'd1', threadId: 'deleted-last', role: 'user', content: 'kept', createdAt: at(1) });
  createMessage({ id: 'd2', threadId: 'deleted-last', role: 'companion', content: 'gone', createdAt: at(2) });
  softDeleteMessage('d2', at(3));
  createMessage({ id: 'l1', threadId: 'long', role: 'user', content: 'x'.repeat(5000), createdAt: at(1) });
  createMessage({ id: 'e1', threadId: 'emoji', role: 'user', content: '🦋'.repeat(120), createdAt: at(1) });
});

/** What GET /api/threads did before: one query per thread, full content. */
function oldPreview(threadId: string) {
  return getDb().prepare(`
    SELECT content, role, created_at FROM messages
    WHERE thread_id = ? AND deleted_at IS NULL ORDER BY sequence DESC LIMIT 1
  `).get(threadId) as { content: string; role: string; created_at: string } | undefined;
}
const shown = (c: string) => c.slice(0, 100) + (c.length > 100 ? '...' : '');

test('each thread gets its newest live message, or nothing', () => {
  const p = getLastMessagePreviews(['plain', 'deleted-last', 'empty']);
  assert.deepEqual(p.get('plain'), { content: 'second', role: 'companion', created_at: at(2) });
  assert.equal(p.get('deleted-last')?.content, 'kept');
  assert.equal(p.has('empty'), false);
});

test('the list shows exactly what it showed before, long and emoji messages included', () => {
  const ids = ['plain', 'deleted-last', 'empty', 'long', 'emoji'];
  const p = getLastMessagePreviews(ids);
  for (const id of ids) {
    const before = oldPreview(id);
    const after = p.get(id);
    assert.equal(after ? shown(after.content) : null, before ? shown(before.content) : null, id);
    assert.equal(after?.role, before?.role, id);
  }
  assert.ok(p.get('long')!.content.length <= 101, 'only the part the list shows is read');
});

test('no threads, no query', () => {
  assert.equal(getLastMessagePreviews([]).size, 0);
});
