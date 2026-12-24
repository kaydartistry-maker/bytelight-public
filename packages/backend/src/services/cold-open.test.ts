// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// On Set: Action writes the slate, the first line is hers, and the page turn plays improv.
import test from 'node:test';
import assert from 'node:assert/strict';

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { loadConfig } = await import('../config.js');
loadConfig(join(mkdtempSync(join(tmpdir(), 'cold-open-test-')), 'no-config.yaml'));

const { initDb, getDb } = await import('./db/init.js');
const { curtainUp, readHand } = await import('./cold-open.js');
const { recordStoryMove, listStoryBooks } = await import('./db/story-shelf.js');
const { buildStoryTurnPrompt } = await import('./story-shelf.js');
const { COLD_OPEN_GENRE } = await import('@bytelight/shared');

function fresh(): void {
  initDb(':memory:');
  getDb().prepare('DELETE FROM companions').run();
  const add = getDb().prepare('INSERT INTO companions (id, display_name, brain, sort_order) VALUES (?, ?, ?, ?)');
  add.run('teacup', 'Teacup', 'house', 0);
  add.run('lantern', 'Lantern', 'house', 1);
  add.run('kettle', 'Kettle', 'elsewhere', 2);
}

const hand = { where: 'a lighthouse at midnight', who: 'you are the keeper; {A} is a sailor; {B} is the storm', twist: 'the lamp has gone out', words: ['velvet', 'kazoo', 'iceberg'] };

test('a hand is checked before anything is shelved', () => {
  assert.throws(() => readHand({ ...hand, words: ['one', 'two'] }), /3 words/);
  assert.throws(() => readHand({ ...hand, words: ['one', 'one', 'two'] }), /different/);
  assert.throws(() => readHand({ ...hand, words: ['two words', 'a', 'b'] }), /one word/);
  assert.throws(() => readHand({ ...hand, twist: '' }), /twist card is missing/);
  assert.deepEqual(readHand({ ...hand, words: ['Velvet', 'kazoo', 'iceberg'] }).words, ['velvet', 'kazoo', 'iceberg']);
});

test('Action makes a take with its slate written, waiting on her first line', () => {
  fresh();
  const book = curtainUp(hand);
  assert.equal(book.genre, COLD_OPEN_GENRE);
  assert.equal(book.createdBy, 'teacup');
  assert.match(book.title, /^On Set: A lighthouse at midnight$/);
  assert.match(book.bible, /Teacup is a sailor; Lantern is the storm/);
  assert.doesNotMatch(book.bible, /Kettle/);
  assert.equal(book.pages.length, 1);
  const stage = book.pages[0];
  assert.equal(stage.kind, 'scene');
  assert.match(stage.text, /\*Rolling\. Speed\. Action\.\*/);
  assert.match(stage.text, /\*\*Props:\*\* velvet/);
  assert.match(stage.text, /velvet · kazoo · iceberg/);
  assert.deepEqual(stage.state?.stats, [{ label: 'velvet', value: '—' }, { label: 'kazoo', value: '—' }, { label: 'iceberg', value: '—' }]);
  assert.deepEqual(stage.choices, []);
  assert.equal(listStoryBooks().find((b) => b.id === book.id)?.awaiting, 'move');
  const moved = recordStoryMove(book.id, { text: 'The lamp is out and the sea is loud.' });
  assert.equal(moved.page.kind, 'move');
});

test('the page turn plays improv for a take, and stays a story for everything else', () => {
  fresh();
  const book = curtainUp(hand);
  const { book: withMove } = recordStoryMove(book.id, { text: 'Cut!' });
  const extras = { ownerName: 'Robin', port: 3012, keepsakeLines: [] } as any;
  const improv = buildStoryTurnPrompt(withMove, { kind: 'move', retry: false }, extras);
  assert.match(improv, /ON SET: improv, no script/);
  assert.match(improv, /That's a wrap/);
  assert.match(improv, /Cut/);
  assert.match(improv, new RegExp(`/books/${book.id}/finish`));
  assert.match(improv, /No choices/);
  assert.match(improv, /yes, and/);
  assert.doesNotMatch(improv, /Offer at most/);
  const story = buildStoryTurnPrompt({ ...withMove, genre: 'heist' }, { kind: 'move', retry: false }, extras);
  assert.match(story, /Offer at most/);
  assert.doesNotMatch(story, /ON SET/);
});
