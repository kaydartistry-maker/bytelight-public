// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A house with no brain keeps its own journal; one that connects a brain later loses nothing.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { openPairHouse } from '../../test-support/pair-house.js';

const realFetch = globalThis.fetch;
let asked: string[] = [];
const brain = (on: boolean) => {
  if (on) { process.env.MIND_API_URL = 'https://mind.test'; process.env.MIND_API_KEY = 'k'; }
  else { delete process.env.MIND_API_URL; delete process.env.MIND_API_KEY; }
};
brain(false);
const journal = await import('./journal.js');
const { recallHouseEntry, anchorHouseEntry, houseEntry, writeHouseEntry } = await import('./house-journal.js');

beforeEach(() => {
  brain(false);
  openPairHouse([['teacup', 'Teacup'], ['lantern', 'Lantern']]);
  asked = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    asked.push(`${init?.method ?? 'GET'} ${path}`);
    if (init?.method === 'POST') return Response.json({ id: 5, entry_date: '2030-01-01T00:00:00Z', created_at: '2030-01-01T00:00:00Z', content: 'in the brain', companion: 'teacup' });
    return Response.json(path === '/api/journals' ? [{ id: 5, entry_date: '2030-01-01T00:00:00Z', created_at: '2030-01-01T00:00:00Z', content: 'in the brain', companion: 'teacup' }] : []);
  }) as typeof fetch;
});
after(() => { globalThis.fetch = realFetch; brain(false); });

test('no brain: it is written, read, edited and deleted in the house, and nothing leaves it', async () => {
  const e = await journal.createJournalEntry({ id: 'x', companionId: 'teacup', content: 'Rain on the roof.' });
  await journal.createJournalEntry({ id: 'x', companionId: 'lantern', content: 'A red door', entryType: 'dream', emergedQuestion: 'Whose?' });
  assert.match(e.id, /^h:/);
  assert.equal((await journal.listJournalEntries()).total, 2);
  assert.deepEqual((await journal.listJournalEntries({ companionId: 'teacup' })).entries.map((x) => x.content), ['Rain on the roof.']);
  const [dream] = (await journal.listJournalEntries({ entryType: 'dream' })).entries;
  assert.equal(dream.effective_vividness, 100);
  assert.equal(dream.emerged_question, 'Whose?');
  assert.equal((await journal.updateJournalEntry(e.id, 'Rain all night.'))?.content, 'Rain all night.');
  assert.equal(await journal.deleteJournalEntry(e.id), true);
  assert.equal(await journal.getJournalEntry(e.id), null);
  assert.deepEqual(asked, []);
});

test('a brain connected later takes the new ones, and the old ones still show and still open', async () => {
  const old = await journal.createJournalEntry({ id: 'x', companionId: 'teacup', content: 'Before the brain.' });
  brain(true);
  assert.match((await journal.createJournalEntry({ id: 'x', companionId: 'teacup', content: 'in the brain' })).id, /^j:/);
  const { entries, total } = await journal.listJournalEntries();
  assert.equal(total, 2);
  assert.deepEqual(entries.map((e) => e.content), ['in the brain', 'Before the brain.']);
  assert.equal((await journal.getJournalEntry(old.id))?.content, 'Before the brain.');
  assert.equal((await journal.updateJournalEntry(old.id, 'Edited.'))?.content, 'Edited.');
});

test('a brain that is down is said, never written around', async () => {
  brain(true);
  globalThis.fetch = (async () => { throw new Error('down'); }) as typeof fetch;
  await assert.rejects(journal.createJournalEntry({ id: 'x', companionId: 'teacup', content: 'x' }), journal.JournalRemoteError);
  brain(false);
  assert.equal((await journal.listJournalEntries()).total, 0);
});

test('dreams fade four a day, come back fifteen when read, and stop once anchored', () => {
  const start = new Date('2026-01-01T00:00:00Z');
  const day = (n: number) => new Date(start.getTime() + n * 86_400_000);
  const { id } = writeHouseEntry({ companionId: 'teacup', entryType: 'dream', content: 'stairs' }, start);
  assert.equal(houseEntry(id, day(5).getTime())?.effective_vividness, 80);
  assert.equal(recallHouseEntry(id, day(5))?.effective_vividness, 95);
  assert.equal(recallHouseEntry(id, day(5))?.effective_vividness, 100, 'never past 100');
  assert.equal(houseEntry(id, day(60).getTime())?.effective_vividness, 0, 'never below 0');
  assert.equal(anchorHouseEntry(id, day(10))?.effective_vividness, 80);
  assert.equal(houseEntry(id, day(900).getTime())?.effective_vividness, 80);
  const plain = writeHouseEntry({ companionId: 'teacup', entryType: 'journal', content: 'day' }, start);
  assert.equal(recallHouseEntry(plain.id)?.effective_vividness, null);
});
