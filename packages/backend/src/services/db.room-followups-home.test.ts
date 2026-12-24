// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Closing a room sends what is still waiting in it Home; the Treehouse always exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cfgDir = mkdtempSync(join(tmpdir(), 'room-followups-cfg-'));
const yamlPath = join(cfgDir, 'bytelight.yaml');
writeFileSync(yamlPath, ['identity:', '  companion_name: Companion', '  user_name: Robin', '  timezone: UTC', ''].join('\n'), 'utf-8');
const { loadConfig } = await import('../config.js');
loadConfig(yamlPath);
const { initDb, getDb, getThread, deleteThread, archiveThread, createThread, createMessage, listThreads, setConfig } = await import('./db.js');
const { createTimer } = await import('./db/timers.js');
const { createIntention, getIntention } = await import('./db/intentions.js');
const { getTreehouseThread } = await import('./treehouse.js');

function house() {
  const dir = mkdtempSync(join(tmpdir(), 'room-followups-'));
  initDb(join(dir, 'h.db'));
  const now = new Date().toISOString();
  getDb().prepare("INSERT OR IGNORE INTO companions (id, display_name, brain, sort_order, created_at) VALUES ('teacup', 'Teacup', 'companion-a-b', 0, ?)").run(now);
  createThread({ id: 'home', name: 'Home', type: 'named', createdAt: now, companionIds: ['teacup'] });
  setConfig('app.routingThreadId', 'home');
  return { done: () => { getDb().close(); rmSync(dir, { recursive: true, force: true }); } };
}
const msgs = (id: string) => (getDb().prepare('SELECT COUNT(*) AS n FROM messages WHERE thread_id = ?').get(id) as { n: number }).n;
const timerRoom = (id: string) => (getDb().prepare('SELECT thread_id FROM timers WHERE id = ?').get(id) as { thread_id: string } | undefined)?.thread_id;
const soon = () => new Date(Date.now() + 3600_000).toISOString();

test('the Treehouse comes back fresh after a delete', () => {
  const h = house();
  try {
    const first = getTreehouseThread();
    createMessage({ id: 'th', threadId: first.id, role: 'companion', content: 'porch', createdAt: new Date().toISOString() });
    deleteThread(first.id);
    const fresh = getTreehouseThread();
    assert.notEqual(fresh.id, first.id, 'not the one that was deleted');
    assert.equal(msgs(fresh.id), 0);
  } finally { h.done(); }
});

test('archiving a room moves its waiting reminders and promises Home; what already fired stays', () => {
  const h = house();
  try {
    createThread({ id: 'den', name: 'Den', type: 'named', createdAt: new Date().toISOString(), companionIds: ['teacup'] });
    createTimer({ id: 't-wait', label: 'water the plants', fireAt: soon(), threadId: 'den', createdAt: new Date().toISOString() });
    createTimer({ id: 't-done', label: 'old', fireAt: soon(), threadId: 'den', createdAt: new Date().toISOString() });
    getDb().prepare("UPDATE timers SET status = 'fired' WHERE id = 't-done'").run();
    const { intention } = createIntention({ companion: 'teacup', text: 'ask how the trip went', at: soon(), threadId: 'den' });
    archiveThread('den', new Date().toISOString());
    assert.equal(timerRoom('t-wait'), 'home');
    assert.equal(timerRoom('t-done'), 'den');
    assert.equal(getIntention(intention.id)?.threadId, 'home');
    const trig = getDb().prepare('SELECT thread_id FROM triggers WHERE id = ?').get(intention.triggerId) as { thread_id: string };
    assert.equal(trig.thread_id, 'home');
    assert.ok(getThread('den')?.archived_at, 'the room itself is archived and whole');
    archiveThread('den', null);
    assert.equal(listThreads({ includeArchived: false, limit: 500 }).some((t) => t.id === 'den'), true);
  } finally { h.done(); }
});

test('deleting a room moves its waiting reminders and promises Home instead of losing them', () => {
  const h = house();
  try {
    createThread({ id: 'attic', name: 'Attic', type: 'named', createdAt: new Date().toISOString(), companionIds: ['teacup'] });
    createTimer({ id: 't-a', label: 'stretch', fireAt: soon(), threadId: 'attic', createdAt: new Date().toISOString() });
    const { intention } = createIntention({ companion: 'teacup', text: 'check in after the walk', at: soon(), threadId: 'attic' });
    deleteThread('attic');
    assert.equal(timerRoom('t-a'), 'home');
    assert.equal(getIntention(intention.id)?.threadId, 'home');
  } finally { h.done(); }
});

test('nothing moves when the room is Home itself', () => {
  const h = house();
  try {
    createTimer({ id: 't-h', label: 'home one', fireAt: soon(), threadId: 'home', createdAt: new Date().toISOString() });
    archiveThread('home', new Date().toISOString());
    assert.equal(timerRoom('t-h'), 'home');
  } finally { h.done(); rmSync(cfgDir, { recursive: true, force: true }); }
});
