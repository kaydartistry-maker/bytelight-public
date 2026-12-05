// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Keeper games: tug and Crooked Dice, turn order, the crooked referee, and
// the knock on the companions' door. Runs on its own in-memory database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { initDb } from './init.js';
import { createFamiliar, getFamiliar, listFamiliarEvents } from './familiars.js';
import { companionKeepers, gamesOf, playMove, setCompanionKeepers, setFamiliarVoices } from './familiar-games.js';
import { heave, rollDice, openDice, acceptDice, startTug, TUG_GOAL } from '../familiar-games.js';
import { getDb } from './state.js';

initDb(':memory:');
const t0 = new Date('2026-12-05T12:00:00Z');
const knocks: string[] = [];
setFamiliarVoices({ ask: async (p) => { knocks.push(p); return ''; }, owner: () => 'Owner' });
setCompanionKeepers([{ id: 'birch', name: 'Birch', emoji: '🌿' }, { id: 'willow', name: 'Willow' }, { id: 'owner', name: 'impostor' }, { id: 'Bad Id', name: 'x' }]);
const names = (id: string) => ({ owner: 'Owner', birch: 'Birch', willow: 'Willow' } as Record<string, string>)[id] ?? id;
const honest = { name: 'Ref', favorite: null, mischief: 0 };

test('the keepers are the owner plus whoever the house was told; nobody can pose as the owner', () => {
  assert.deepEqual(companionKeepers().map((k) => k.id), ['birch', 'willow']);
});

test('tug: turns alternate, nobody pulls twice in a row, and five marks wins the round', () => {
  let s = startTug('owner', 'birch', null);
  assert.equal(s.turn, 'owner');
  assert.throws(() => heave(s, 'birch', honest, names, [0.9, 0.9, 0]), /Owner's pull/);
  assert.throws(() => heave(s, 'willow', honest, names, [0.9, 0.9, 0]), /two on the rope/);
  let n = 0;
  while (!s.winner && n < 30) { s = heave(s, s.turn, honest, names, [s.turn === 'owner' ? 0 : 0.9, 0.9, 0]); n++; }
  assert.equal(s.winner, 'owner', 'the stronger puller wins');
  assert.equal(s.position, -TUG_GOAL);
  assert.equal(s.wins.owner, 1);
  // the next heave starts a fresh round, scores kept
  const next = heave(s, 'birch', honest, names, [0.9, 0.9, 0]);
  assert.equal(next.winner, null);
  assert.equal(next.position, 1);
  assert.equal(next.wins.owner, 1);
});

test('tug: a mischievous referee leans on the rope for its favorite, and says so', () => {
  const s = startTug('owner', 'birch', null);
  const after = heave(s, 'owner', { name: 'Moth', favorite: 'owner', mischief: 1 }, names, [0.9, 0, 0]);
  assert.equal(after.position, -2);
  assert.match(after.line ?? '', /Moth grabs the rope and pulls for Owner/);
});

test('dice: open, accept, roll; seven is a push; only the right people move', () => {
  const open = openDice('owner', 'willow', 'over', 'a foot rub', null, names);
  assert.throws(() => openDice('owner', 'willow', 'over', '', open, names), /already on the table/);
  assert.throws(() => acceptDice(open, 'birch', names, honest), /Willow's to take/);
  assert.throws(() => rollDice(open, 'owner', honest, names, [6, 6], 1, 0), /not taken the bet/);
  const ready = acceptDice(open, 'willow', names, honest);
  const won = rollDice(ready, 'owner', honest, names, [6, 5], 1, 0);
  assert.equal(won.winner, 'owner');
  assert.equal(won.wins.owner, 1);
  assert.match(won.line ?? '', /The stake stands: a foot rub\./);
  const push = rollDice(acceptDice(openDice('owner', 'willow', 'under', '', won, names), 'willow', names, honest), 'willow', honest, names, [3, 4], 1, 0);
  assert.equal(push.winner, null);
  assert.equal(push.pushes, 1);
  assert.equal(push.wins.owner, 1, 'the score carries between the same two');
});

test('dice: a crooked referee moves one die one pip toward its favorite, and everyone sees', () => {
  const ready = acceptDice(openDice('owner', 'birch', 'over', '', null, names), 'birch', names, honest);
  const r = rollDice(ready, 'birch', { name: 'Bram', favorite: 'owner', mischief: 1 }, names, [3, 4], 0, 0);
  assert.deepEqual(r.dice, [4, 4]);
  assert.equal(r.crooked, true);
  assert.equal(r.winner, 'owner');
  assert.match(r.line ?? '', /breathed on one/);
});

test('in the house: her heave knocks on the companion\'s door with the exact command; theirs does not knock back', () => {
  knocks.length = 0;
  const f = createFamiliar('owner', { name: 'Ref', habitat: 'the Rope Room' }, {}, t0);
  playMove(f.id, 'owner', { game: 'tug', kind: 'start', against: 'willow' }, { now: t0 });
  assert.equal(knocks.length, 0, 'starting her own game against him does not knock until she pulls');
  playMove(f.id, 'owner', { game: 'tug', kind: 'heave' }, { now: t0, rolls: { tug: [0.9, 0.9, 0] } });
  assert.equal(knocks.length, 1);
  assert.match(knocks[0], new RegExp(`sc familiar tug ${f.id} willow`));
  playMove(f.id, 'willow', { game: 'tug', kind: 'heave' }, { now: t0, rolls: { tug: [0.9, 0.9, 0] } });
  assert.equal(knocks.length, 1);
  assert.throws(() => playMove(f.id, 'willow', { game: 'tug', kind: 'heave' }), /Owner's pull/);
  assert.throws(() => playMove(f.id, 'stranger', { game: 'tug', kind: 'heave' }), /Only the keepers/);
  assert.ok(listFamiliarEvents(f.id).some((e) => e.kind === 'tug' && e.actor === 'willow'));
});

test('in the house: she can put the two of them on the rope and watch; they get told to play it out', () => {
  knocks.length = 0;
  const f = createFamiliar('owner', { name: 'Ringside' }, {}, t0);
  const r = playMove(f.id, 'owner', { game: 'tug', kind: 'start', with: 'birch', against: 'willow' }, { now: t0 })!;
  assert.deepEqual(r.tug!.players, ['birch', 'willow']);
  assert.equal(knocks.length, 1);
  assert.match(knocks[0], /Play the whole round out/);
});

test('in the house: a wager she opens knocks for an answer; the roll is hers; the referee has fun', () => {
  knocks.length = 0;
  const f = createFamiliar('owner', { name: 'Dealer' }, {}, t0);
  const joy = getFamiliar(f.id)!.chemistry.joy;
  playMove(f.id, 'owner', { game: 'dice', kind: 'open', side: 'under', against: 'birch', stake: 'loser makes coffee' }, { now: t0 });
  assert.match(knocks[0], new RegExp(`sc familiar dice ${f.id} birch accept`));
  playMove(f.id, 'birch', { game: 'dice', kind: 'accept' }, { now: t0 });
  const done = playMove(f.id, 'owner', { game: 'dice', kind: 'roll' }, { now: t0, rolls: { dice: [1, 2], meddle: 1, which: 0 } })!;
  assert.equal(done.dice!.winner, 'owner');
  assert.equal(knocks.length, 2, 'the result is told to him to react to');
  assert.ok(getFamiliar(f.id)!.chemistry.joy > joy);
  assert.equal(gamesOf(f.id).dice!.status, 'resolved');
});

test('companions can care for a familiar too, in the diary under their own name', async () => {
  const { actOnFamiliar } = await import('./familiars.js');
  const f = createFamiliar('owner', { name: 'Fed' }, {}, t0);
  actOnFamiliar(f.id, 'birch', 'feed', { now: t0 });
  assert.equal(listFamiliarEvents(f.id)[0].actor, 'birch');
  assert.ok(getDb());
});
