// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';

const root = mkdtempSync(join(tmpdir(), 'letters-test-'));
process.env.RESONANT_HOME = root;
const projectData = join(process.cwd(), '..', '..', 'data');
const mirrorDir = join(root, 'letters');
let madeProjectData = false;

if (!existsSync(projectData)) {
  mkdirSync(projectData, { recursive: true });
  madeProjectData = true;
}
mkdirSync(mirrorDir, { recursive: true });
symlinkSync(mirrorDir, join(projectData, 'letters'), 'dir');

// Place seals ask the house for today's date, so the house needs its settings.
const { loadConfig } = await import('../../config.js');
loadConfig(join(root, 'no-config.yaml'));
const { initDb, getDb } = await import('../db.js');
const letters = await import('./letters.js');

before(() => initDb(join(root, 'test.db')));
after(() => {
  getDb().close();
  rmSync(join(projectData, 'letters'), { force: true });
  if (madeProjectData) rmSync(projectData, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

test('vault API is write-once and has no content update or delete export', () => {
  assert.equal('updateLetter' in letters, false);
  assert.equal('deleteLetter' in letters, false);
});

test('seal states, content visibility, hash stability, and mirror', () => {
  const content = 'Words that stay exactly put.';
  const open = letters.sealLetter({ author: 'writer', recipients: ['reader'], kind: 'vow', content });
  assert.equal(open.state, 'open');
  assert.equal(open.content, content);
  assert.equal(open.content_hash, crypto.createHash('sha256').update(content, 'utf8').digest('hex'));

  const future = letters.sealLetter({
    author: 'writer', recipients: ['reader'], kind: 'letter', content: 'Not yet.', seal: 'date',
    openAt: '2999-01-01T00:00:00.000Z',
  });
  const sealed = letters.getLetterView(future.id, 'reader')!;
  assert.equal(sealed.state, 'sealed');
  assert.equal(sealed.content, undefined);
  assert.equal(sealed.content_hash, future.content_hash);

  const past = letters.sealLetter({
    author: 'writer', recipients: ['reader'], kind: 'letter', content: 'The day arrived.', seal: 'date',
    openAt: '2000-01-01T00:00:00.000Z',
  });
  assert.equal(letters.getLetterView(past.id, 'reader')!.state, 'openable');
  assert.equal(letters.getLetterView(past.id, 'reader')!.content, undefined);

  const chosen = letters.sealLetter({
    author: 'writer', recipients: ['reader'], kind: 'confession', content: 'Choose the moment.', seal: 'on_open',
  });
  assert.equal(letters.getLetterView(chosen.id, 'reader')!.state, 'openable');

  const mirror = join(mirrorDir, `${open.id}.md`);
  assert.equal(existsSync(mirror), true);
  const markdown = readFileSync(mirror, 'utf8');
  assert.match(markdown, /Words that stay exactly put\./);
  assert.match(markdown, new RegExp(`content_hash: sha256:${open.content_hash}`));
});

test('opening is recipient-only and happens once without re-stamping', () => {
  const letter = letters.sealLetter({
    author: 'writer', recipients: ['reader'], kind: 'keepsake', content: 'Only once.', seal: 'on_open',
  });
  assert.throws(() => letters.openLetter(letter.id, 'outsider'), /not addressed/);
  const opened = letters.openLetter(letter.id, 'reader');
  assert.equal(opened.state, 'opened');
  assert.equal(opened.content, 'Only once.');
  const firstStamp = opened.opened_at;
  assert.throws(() => letters.openLetter(letter.id, 'reader'), /already broken/);
  const row = getDb().prepare('SELECT opened_at, content_hash FROM letters WHERE id = ?').get(letter.id) as {
    opened_at: string; content_hash: string;
  };
  assert.equal(row.opened_at, firstStamp);
  assert.equal(row.content_hash, letter.content_hash);
});

test('a place seal opens on the visit she chose, and tells her phone when she arrives', async () => {
  const places = await import('./places.js');
  places.setPlacesEnabled(true);
  letters.registerLetterPlaceHook('reader');
  const park = places.createPlace({ name: 'Test Park', lat: 1.234567, lng: 2.345678 });

  assert.throws(() => letters.sealLetter({ author: 'writer', recipients: ['reader'], kind: 'letter', content: 'x', seal: 'place' }), /placeId/);
  assert.throws(() => letters.sealLetter({ author: 'writer', recipients: ['reader'], kind: 'letter', content: 'x', seal: 'place', placeId: 'nope' }), /No saved place/);
  assert.throws(() => letters.sealLetter({ author: 'writer', recipients: ['reader'], kind: 'letter', content: 'x', seal: 'place', placeId: park.id, visit: 0 }), /visit/);

  const second = letters.sealLetter({ author: 'writer', recipients: ['reader'], kind: 'letter', title: 'For later', content: 'Second time here.', seal: 'place', placeId: park.id, visit: 2 });
  assert.equal(second.unlock_place_name, 'Test Park');
  assert.equal(second.unlock_visit, 2);
  assert.equal(letters.getLetterView(second.id, 'reader')!.state, 'sealed');
  assert.match(readFileSync(join(mirrorDir, `${second.id}.md`), 'utf8'), /seal: place \(Test Park, visit 2\)/);
  assert.doesNotMatch(readFileSync(join(mirrorDir, `${second.id}.md`), 'utf8'), /1\.234567|2\.345678/, 'the mirror never says where');

  // The first arrival: nothing waits yet.
  assert.deepEqual(places.previewPlace(park.id, 'arrive').prompts.filter((p) => p.source === 'letters'), []);
  places.confirmPlaceEvent(park.id, { kind: 'arrive', client_key: 'a1' });
  places.confirmPlaceEvent(park.id, { kind: 'leave', client_key: 'l1' });
  assert.throws(() => letters.openLetter(second.id, 'reader'), /Test Park, on visit 2/);

  // The second arrival: the preview already says so, before she confirms.
  const preview = places.previewPlace(park.id, 'arrive').prompts.filter((p) => p.source === 'letters');
  assert.equal(preview.length, 1);
  assert.deepEqual(preview[0].action, { type: 'open_letter', letter_id: second.id });
  assert.equal(preview[0].from, 'Writer', 'the lock screen gets who it is from, by name');
  assert.equal(preview[0].text, 'A letter from Writer waits here: For later', 'the prompt names the writer the same way, not by id');
  assert.equal(letters.getLetterView(second.id, 'reader')!.state, 'sealed', 'a preview stores nothing');
  places.confirmPlaceEvent(park.id, { kind: 'arrive', client_key: 'a2' });
  assert.equal(letters.getLetterView(second.id, 'reader')!.state, 'openable');
  assert.equal(letters.openLetter(second.id, 'reader').content, 'Second time here.');
  assert.deepEqual(places.previewPlace(park.id, 'arrive').prompts.filter((p) => p.source === 'letters'), [], 'an opened letter waits no longer');

  // Visits count from the sealing on: the two visits already made don't open a new letter.
  const later = letters.sealLetter({ author: 'writer', recipients: ['reader'], kind: 'letter', content: 'After.', seal: 'place', placeId: park.id });
  assert.equal(places.visitCount(park.id), 2, 'lifetime visits stay for the place');
  assert.equal(letters.getLetterView(later.id, 'reader')!.state, 'sealed');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(places.previewPlace(park.id, 'arrive').prompts.filter((p) => p.source === 'letters').length, 1, 'the next arrival is visit 1 for it');
  places.confirmPlaceEvent(park.id, { kind: 'arrive', client_key: 'a3' });
  assert.equal(letters.getLetterView(later.id, 'reader')!.state, 'openable');
  letters.openLetter(later.id, 'reader');

  // Only letters to her reach her phone.
  letters.sealLetter({ author: 'reader', recipients: ['writer'], kind: 'letter', content: 'Not hers.', seal: 'place', placeId: park.id });
  assert.deepEqual(places.previewPlace(park.id, 'arrive').prompts.filter((p) => p.source === 'letters'), []);

  // A deleted place lets its letter go rather than locking it forever.
  const gone = places.createPlace({ name: 'Test Pier', lat: 3, lng: 4 });
  const stuck = letters.sealLetter({ author: 'writer', recipients: ['reader'], kind: 'letter', content: 'Freed.', seal: 'place', placeId: gone.id });
  places.deletePlace(gone.id);
  const freed = letters.getLetterView(stuck.id, 'reader')!;
  assert.equal(freed.state, 'openable');
  assert.equal(freed.unlock_place_name, null);

  // Dark seals stay date-only.
  assert.throws(() => letters.sealLetter({ author: 'writer', recipients: ['reader'], kind: 'letter', content: 'x', seal: 'place', placeId: park.id, hidden: true }), /date seal/);
});
