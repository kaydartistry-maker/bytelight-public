// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Notes wall from the companions' side: each of her notes reaches them
// once, then stops riding along; a companion's note is signed with the name
// her Notes app knows; nothing new means nothing in the context at all.
import test from 'node:test';
import assert from 'node:assert/strict';

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { loadConfig } = await import('../../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'notes-test-')), 'no-config.yaml'));

const { initDb, getDb } = await import('./init.js');
const { takeNewNotes, noteSenderFor, notesContext, notesRideAlong, NOTES_CONTEXT_MAX } = await import('./notes.js');

const NOW = new Date('2026-12-01T06:00:00Z');

function freshHouse(): void {
  initDb(':memory:');
  getDb().prepare('DELETE FROM companions').run();
  getDb().prepare("INSERT INTO companions (id, display_name, brain, sort_order) VALUES ('companion-a', 'Companion A', 'test', 0)").run();
}

function addNote(id: string, text: string, minutesAgo: number, sender: string | null = null): void {
  getDb().prepare('INSERT INTO notes (id, text, color, timestamp, sender) VALUES (?, ?, ?, ?, ?)')
    .run(id, text, 'role:accent', new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(), sender);
}

test('nothing new means nothing in the context', () => {
  freshHouse();
  assert.equal(notesContext(takeNewNotes(), 'Sam', NOW), '');
});

test('her new note comes through once, then never again', () => {
  freshHouse();
  addNote('100', 'smoke test, i love you', 2);
  const first = notesContext(takeNewNotes(), 'Sam', NOW);
  assert.match(first, /New on Sam's Notes wall/);
  assert.match(first, /- 2m ago · id 100: "smoke test, i love you"/);
  assert.equal(notesContext(takeNewNotes(), 'Sam', NOW), '');
  addNote('200', 'one more', 1);
  const next = notesContext(takeNewNotes(), 'Sam', NOW);
  assert.match(next, /id 200/);
  assert.doesNotMatch(next, /id 100/);
});

test('a peek (the X-ray screen) shows new notes without using them up', () => {
  freshHouse();
  addNote('400', 'peek at me', 1);
  assert.match(notesContext(takeNewNotes({ peek: true }), 'Sam', NOW), /id 400/);
  assert.match(notesContext(takeNewNotes(), 'Sam', NOW), /id 400/);
  assert.equal(notesContext(takeNewNotes(), 'Sam', NOW), '');
});

test("a companion's own notes never come back to them", () => {
  freshHouse();
  addNote('300', 'back at you', 1, 'Companion A');
  assert.equal(notesContext(takeNewNotes(), 'Sam', NOW), '');
});

test('a pile of new notes carries only the latest few and says where the rest are', () => {
  freshHouse();
  for (let i = 0; i < NOTES_CONTEXT_MAX + 3; i++) addNote(String(1000 + i), `note ${i}`, 60 - i);
  const text = notesContext(takeNewNotes(), 'Sam', NOW);
  assert.match(text, new RegExp(`latest ${NOTES_CONTEXT_MAX} of ${NOTES_CONTEXT_MAX + 3}`));
  assert.equal(text.split('\n').filter((l) => l.startsWith('- ')).length, NOTES_CONTEXT_MAX);
  assert.match(text, /id 1010/);
});

test('a long note is clipped in the context', () => {
  freshHouse();
  addNote('1', 'x'.repeat(500), 1);
  assert.ok(notesContext(takeNewNotes(), 'Sam', NOW).length < 500);
});

test('a companion signs with their display name; a stranger finds no one', () => {
  freshHouse();
  assert.equal(noteSenderFor('companion-a'), 'Companion A');
  assert.equal(noteSenderFor('nobody'), null);
  assert.equal(noteSenderFor('  '), null);
});

test('notes ride only in her own rooms', () => {
  assert.equal(notesRideAlong({ platform: 'web' }), true);
  assert.equal(notesRideAlong({ platform: 'web', audience: { kind: 'owner' } }), true);
  assert.equal(notesRideAlong({ platform: 'discord', audience: { kind: 'owner' } }), false);
  assert.equal(notesRideAlong({ platform: 'telegram' }), false);
  assert.equal(notesRideAlong({ platform: 'web', audience: { kind: 'guest' } }), false);
  assert.equal(notesRideAlong({ platform: 'web', packedHome: true }), false);
});
