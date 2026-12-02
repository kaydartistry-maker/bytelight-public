// The triggers list keeps the owner's screen tidy: a one-time trigger (impulse)
// that fired leaves the list a week later, hidden but never deleted, because
// promises still point at their trigger. Watchers always stay.
import test from 'node:test';
import assert from 'node:assert/strict';

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { loadConfig } = await import('../../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'triggers-list-test-')), 'no-config.yaml'));

const { initDb, getDb } = await import('./init.js');
const { createTrigger, markTriggerFired, markWatcherFired, cancelTrigger, listTriggers, FIRED_IMPULSE_KEEP_DAYS } =
  await import('./triggers.js');

const NOW = new Date('2026-12-01T05:00:00.000Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

function fresh(): void {
  initDb(':memory:');
}

function make(id: string, kind: 'impulse' | 'watcher', createdDaysAgo: number) {
  return createTrigger({ id, kind, label: id, conditions: [{ type: 'agent_free' }] as any, createdAt: daysAgo(createdDaysAgo) });
}

const ids = (kind?: 'impulse' | 'watcher') => listTriggers(kind, NOW).map((t) => t.id).sort();

test('keeps a week', () => {
  assert.equal(FIRED_IMPULSE_KEEP_DAYS, 7);
});

test('a fired impulse stays for a week, then leaves the list', () => {
  fresh();
  make('recent', 'impulse', 10);
  markTriggerFired('recent', daysAgo(2));
  make('old', 'impulse', 20);
  markTriggerFired('old', daysAgo(8));
  assert.deepEqual(ids('impulse'), ['recent']);
  assert.deepEqual(ids(), ['recent']);
});

test('hidden, not deleted: the row is still in the table', () => {
  fresh();
  make('old', 'impulse', 20);
  markTriggerFired('old', daysAgo(30));
  assert.deepEqual(ids(), []);
  const row = getDb().prepare('SELECT id, status FROM triggers WHERE id = ?').get('old') as { id: string; status: string };
  assert.deepEqual({ ...row }, { id: 'old', status: 'fired' });
});

test('pending impulses always show, however old', () => {
  fresh();
  make('waiting-forever', 'impulse', 90);
  assert.deepEqual(ids('impulse'), ['waiting-forever']);
});

test('watchers always stay, even long after they last fired', () => {
  fresh();
  make('watch', 'watcher', 120);
  markWatcherFired('watch', daysAgo(60));
  assert.deepEqual(ids('watcher'), ['watch']);
  assert.deepEqual(ids(), ['watch']);
});

test('cancelled ones stay out of the list, as before', () => {
  fresh();
  make('gone', 'impulse', 1);
  assert.equal(cancelTrigger('gone'), true);
  assert.deepEqual(ids(), []);
});
