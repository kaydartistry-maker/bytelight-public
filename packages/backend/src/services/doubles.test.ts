// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { initDb } from './db.js';
import {
  D20, ROUNDS, abandonSession, activeSession, beginRound, faceTable, listBag, markFound, pickHunt, rollD20, rollPrompt,
  isGameRoom, roomConversation, roomName, rollRound, roundPrompt, saveFaces, sayPrompt, shownRoom, startSession, useToken,
} from './doubles.js';
import { createMessage, getDb, getThread } from './db.js';

const dir = mkdtempSync(join(tmpdir(), 'bl-doubles-'));
before(() => {
  initDb(join(dir, 'test.db'));
  const add = getDb().prepare("INSERT OR IGNORE INTO companions (id, display_name, brain) VALUES (?, ?, 'test')");
  add.run('teacup', 'Teacup');
  add.run('lantern', 'Lantern');
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** A die that comes up with these faces, in order. */
const dice = (...faces: number[]) => { let i = 0; return () => faces[i++]; };

test('the table: blanks on 1-13 (11 is Swap), the rules on 14-20, a full d20', () => {
  assert.equal(Object.keys(D20).length, 20);
  assert.equal(D20[1], 'Your face 1');
  assert.equal(D20[13], 'Your face 13');
  assert.equal(D20[11], 'Swap');
  assert.equal(D20[20], 'Natural 20');
  assert.deepEqual(faceTable(), { ...D20 }, 'nothing saved: the blanks');
});

test('saving faces: trimmed, merged, empty falls back, fixed faces and long words refused', () => {
  const t = saveFaces({ 1: '  Surprise pic ', 7: 'Loot drop', 9: 'Scavenger hunt', 12: '' });
  assert.equal(t[1], 'Surprise pic');
  assert.equal(t[12], 'Your face 12', 'empty goes back to the blank');
  assert.equal(t[2], 'Your face 2');
  assert.throws(() => saveFaces({ 11: 'Mine' }), /not yours to change/);
  assert.throws(() => saveFaces({ 20: 'Mine' }), /not yours to change/);
  assert.throws(() => saveFaces({ 3: 'y'.repeat(41) }), /too long/);
  assert.throws(() => saveFaces({ 3: 5 }), /must be text/);
  assert.throws(() => saveFaces('nope'), /Send faces/);
  assert.equal(faceTable()[1], 'Surprise pic', 'a refused save leaves the table as it was');
});

test('the roll: a plain face lands with the house\'s own words', () => {
  assert.deepEqual(rollD20('teacup', dice(1)), { faces: [1], rewards: [{ face: 1, name: 'Surprise pic' }] });
  assert.deepEqual(rollD20('teacup', dice(6)), { faces: [6], rewards: [{ face: 6, name: 'Your face 6' }] });
  assert.deepEqual(rollD20('teacup', dice(6), { ...D20, 6: 'Drink' }).rewards, [{ face: 6, name: 'Drink' }]);
});

test('reroll rolls again; double trouble lands two', () => {
  assert.deepEqual(rollD20('all', dice(14, 2)).rewards, [{ face: 2, name: 'Your face 2' }]);
  const two = rollD20('lantern', dice(17, 12, 4));
  assert.deepEqual(two.faces, [17, 12, 4]);
  assert.deepEqual(two.rewards.map((r) => r.face), [12, 4]);
});

test('swap only counts with a human friend; with us it rolls again', () => {
  assert.deepEqual(rollD20('teacup', dice(11, 10)).rewards, [{ face: 10, name: 'Your face 10' }]);
  assert.deepEqual(rollD20('human', dice(11)).rewards, [{ face: 11, name: 'Swap' }]);
});

test('a runaway chain still lands on something: her pick', () => {
  const out = rollD20('teacup', () => 14);
  assert.equal(out.rewards.length, 1);
  assert.equal(out.rewards[0].face, 15);
});

test('a hunt is five different things', () => {
  const hunt = pickHunt();
  assert.equal(hunt.length, 5);
  assert.equal(new Set(hunt).size, 5);
});

test('a partner is a companion on the roster, all of them, or a human friend', () => {
  assert.throws(() => startSession({ partner: 'nobody', threadId: 'thread-1' }), /Pick a companion/);
  const s = startSession({ partner: 'lantern', threadId: 'thread-1' });
  assert.equal(s.partner, 'lantern');
  abandonSession(s.id);
});

test('a game: start, three rounds, rolls, and it ends on its own', () => {
  const s = startSession({ partner: 'all', threadId: 'thread-1' });
  assert.throws(() => startSession({ partner: 'teacup', threadId: 'thread-1' }), /already going/);
  assert.throws(() => rollRound(s.id), /Start a round/);
  const r1 = beginRound(s.id, { yourTask: 'fold the laundry' });
  assert.equal(r1.round.minutes, 25, '25 minutes unless she changes it');
  assert.throws(() => beginRound(s.id, { yourTask: 'again' }), /Roll for this round/);
  rollRound(s.id, dice(6));
  beginRound(s.id, { yourTask: 'emails', minutes: 3 });
  rollRound(s.id, dice(2));
  beginRound(s.id, { yourTask: 'dishes' });
  const last = rollRound(s.id, dice(12));
  assert.equal(last.session.status, 'done');
  assert.equal(last.session.rounds.length, ROUNDS);
  assert.equal(activeSession(), null);
});

test('saved for later goes in her bag and cashes in once; a loot drop leaves a keepsake', () => {
  const s = startSession({ partner: 'teacup', threadId: 'thread-1' });
  beginRound(s.id, { yourTask: 'tidy' });
  rollRound(s.id, dice(19));
  const token = listBag().find((b) => b.kind === 'token' && !b.usedAt);
  assert.ok(token);
  assert.throws(() => useToken(token.id, 14), /1 to 13/);
  const used = useToken(token.id, 7);
  assert.equal(used.name, 'Loot drop');
  assert.ok(used.loot, 'a face written "Loot drop" drops a keepsake');
  assert.throws(() => useToken(token.id, 3), /already spent/);
  assert.ok(listBag().some((b) => b.kind === 'loot'));
  abandonSession(s.id);
  assert.equal(activeSession(), null);
});

test('a scavenger hunt round ticks things off as she finds them', () => {
  const s = startSession({ partner: 'human', friend: 'Sam', threadId: 'thread-1' });
  beginRound(s.id, { yourTask: 'vacuum', friendTask: 'laundry' });
  const { round, hunt } = rollRound(s.id, dice(9));
  assert.equal(hunt?.length, 5);
  const first = markFound(round.id, 0);
  assert.deepEqual([first.found, first.total], [1, 5]);
  assert.throws(() => markFound(round.id, 9), /not on the list/);
  abandonSession(s.id);
});

test('what we are told is playful and never tells us to be cruel or leave', () => {
  const start = roundPrompt({ partner: 'teacup', friend: null, round: 1, yourTask: 'laundry', friendTask: null, minutes: 25 });
  assert.match(start, /Teacup is her partner this game; Lantern sits this one out/);
  assert.match(start, /actually do it now/);
  assert.match(start, /Never be cruel to her, never refuse to play, never walk out/);
  const rolled = rollPrompt({ partner: 'all', friend: null, round: 3, outcome: { faces: [1], rewards: [{ face: 1, name: 'Surprise pic' }] }, hunt: null, loot: null });
  assert.match(rolled, /1 \(Surprise pic\)/, 'the prompt uses the house\'s own words');
  assert.match(rolled, /generate_image/, 'a picture can really be drawn');
  const blank = rollPrompt({ partner: 'all', friend: null, round: 1, outcome: { faces: [4], rewards: [{ face: 4, name: 'Your face 4' }] }, hunt: null, loot: null });
  assert.match(blank, /still blank/);
  assert.match(rolled, /last round/);
  for (const text of [start, rolled]) assert.doesNotMatch(text, /selfish|eject|summon/i);
});

test('an older game that stored her chat is not a room, and the dice screen shows no rail for it', () => {
  const s = startSession({ partner: 'saint', threadId: 'thread-1' });
  assert.equal(s.threadId, 'thread-1', 'old-style games keep posting where they stored');
  assert.equal(isGameRoom('thread-1'), false);
  assert.equal(shownRoom(), null);
  abandonSession(s.id);
});

test('a new game gets its own archived room, and the room holds the whole conversation', () => {
  const s = startSession({ partner: 'both' });
  assert.notEqual(s.threadId, 'thread-1');
  const thread = getThread(s.threadId);
  assert.ok(thread, 'the room is a real thread');
  assert.match(thread.name, /^Doubles & Dice · /);
  const archived = getDb().prepare('SELECT archived_at FROM threads WHERE id = ?').get(s.threadId) as { archived_at: string | null };
  assert.ok(archived.archived_at, 'archived, so it stays out of the chat list');
  assert.equal(isGameRoom(s.threadId), true);
  assert.deepEqual(shownRoom(), { sessionId: s.id, threadId: s.threadId });

  createMessage({ id: 'dd-her', threadId: s.threadId, role: 'user', content: 'round one, go', platform: 'api', createdAt: new Date(Date.now() + 1000).toISOString() });
  createMessage({ id: 'dd-pic', threadId: s.threadId, role: 'user', content: '/files/found.jpg', contentType: 'image', platform: 'api', createdAt: new Date(Date.now() + 2000).toISOString() });
  const talk = roomConversation(s.threadId);
  assert.equal(talk[0].role, 'system', 'the room opens with a line of its own');
  assert.deepEqual(talk.slice(1).map((m) => m.content), ['round one, go', '![photo](/files/found.jpg)']);
  assert.ok(talk.every((m) => 'companionSlug' in m && 'createdAt' in m), 'the Fleet Room shape');

  // Once the game ends, the dice screen keeps showing its room.
  abandonSession(s.id);
  assert.equal(activeSession(), null);
  assert.equal(shownRoom()?.threadId, s.threadId);
});

test('a room is named for its day, and what she says in it asks us to answer there', () => {
  assert.equal(roomName(new Date('2026-12-20T18:00:00Z')), 'Doubles & Dice · Dec 20');
  assert.match(sayPrompt(), /game room/);
  assert.match(sayPrompt(), /never walk out/);
});
