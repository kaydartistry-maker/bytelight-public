// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Each familiar's own game: the rules, what stays hidden from the phone, and
// that a familiar plays only its own. Runs on its own in-memory database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { initDb } from './init.js';
import { createFamiliar, getFamiliar, listFamiliarEvents } from './familiars.js';
import { playMove, roomGame, setCompanionKeepers, setFamiliarVoices } from './familiar-games.js';
import {
  answerMemory, chairView, dealLady, guessCharger, hideCharger, hideInHand, judgeTruths, ladyView, pickLady,
  scoreGlitter, sitChair, startChair, startEmber, startMemory, tellTruths, tendEmber, truthsView, CHARGER_SPOTS,
  type Player,
} from '../familiar-own-games.js';
import { parseDream } from '../familiar-eggs.js';

initDb(':memory:');
const t0 = new Date('2026-12-05T12:00:00Z');
const knocks: string[] = [];
setFamiliarVoices({ ask: async (p) => { knocks.push(p); return ''; }, owner: () => 'Owner' });
setCompanionKeepers([{ id: 'birch', name: 'Birch' }, { id: 'willow', name: 'Willow' }]);
const names = (id: string) => ({ owner: 'Owner', birch: 'Birch', willow: 'Willow' } as Record<string, string>)[id] ?? id;
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };
const P = (over: Partial<Player> = {}): Player => ({ name: 'Ref', trust: 0.3, mischief: 0, sleepy: false, ...over });

test('Find the Lady: the queen stays hidden until the turn; an honest deal can be won, a crooked one says so', () => {
  const dealt = dealLady(null, P(), seq(0.5));
  assert.equal(ladyView(dealt).queen, null);
  const won = pickLady(dealt, dealt.queen, P(), seq(0.9));
  assert.equal(won.wins, 1);
  const crook = pickLady(dealLady(won, P(), seq(0.1)), 0, P({ mischief: 1 }), seq(0.1, 0.1));
  assert.equal(crook.palmed, true);
  assert.equal(crook.losses, 1);
  assert.match(crook.line ?? '', /sleeve/);
  assert.notEqual(dealLady(null, P({ trust: 0.9 }), seq(0.5, 0.1)).flashed, null, 'a dealer who trusts you flashes a corner');
});

test('Memory Grip: right answers grow the pattern; a wrong one ends it with The Stare and keeps the best', () => {
  let s = startMemory(null, P(), seq(0, 0.3, 0.6, 0.9));
  assert.equal(s.sequence.length, 3);
  s = answerMemory(s, [...s.sequence], P(), seq(0.9));
  assert.equal(s.sequence.length, 4);
  assert.equal(s.best, 3);
  s = answerMemory(s, [0, 0, 0, 0], P(), seq(0.1));
  assert.equal(s.status, 'over');
  assert.match(s.line ?? '', /The Stare/);
  assert.throws(() => answerMemory(s, [], P(), seq(0)), /Start a round/);
});

test('Which Hand?: the oracle usually knows; when it misses, she wins and the ankles get it', () => {
  const seen = hideInHand(null, 'left', P(), 'apple slices', seq(0.1));
  assert.equal(seen.guess, 'left');
  assert.equal(seen.theyWin, 1);
  assert.match(seen.line ?? '', /apple slices|eats/);
  const missed = hideInHand(seen, 'left', P(), null, seq(0.99, 0));
  assert.equal(missed.youWin, 1);
  assert.throws(() => hideInHand(null, 'both', P(), null, seq(0)), /Left hand or right/);
});

test('Two Truths and a Lie: the lie stays hidden until judged; companions almost never fool it', () => {
  const told = tellTruths(null, 'birch', ['I can juggle', 'I hate mint', 'I have a tattoo'], 1);
  assert.equal(truthsView(told).lie, null);
  const judged = judgeTruths(told, P({ name: 'Wolf' }), false, 2, names, seq(0.5));
  assert.equal(judged.theirGuess, 1);
  assert.equal(judged.caught.birch, 1);
  assert.match(judged.line ?? '', /You guessed number 3/);
  assert.throws(() => tellTruths(null, 'owner', ['a', 'b'], 0), /Three things/);
});

test("Where's the Charger?: warmer and colder, three guesses, and the battery drains", () => {
  const hidden = hideCharger(null, P(), seq(4 / 9 + 0.01)); // the plant pot, dead centre
  assert.equal(hidden.spot, 4);
  let s = guessCharger(hidden, 0, P());
  assert.equal(s.guesses[0].hint, 'colder');
  s = guessCharger(s, 1, P());
  assert.equal(s.guesses[1].hint, 'warmer');
  assert.throws(() => guessCharger(s, 1, P()), /already looked/);
  const lost = guessCharger(s, 8, P());
  assert.equal(lost.status, 'lost');
  assert.match(lost.line ?? '', new RegExp(CHARGER_SPOTS[4]));
  assert.equal(guessCharger(hidden, 4, P()).status, 'found');
});

test('The Good Chair: the moment the music stops is secret; sitting early loses; she nearly always wins', () => {
  const s = startChair(null, ['owner', 'birch'], 0, P({ name: 'Diva' }), seq(0.5));
  assert.equal(chairView(s).stopsAt, null);
  assert.match(sitChair(s, 1000, P({ name: 'Diva' }), names, seq(0.5)).line ?? '', /still playing/);
  const late = sitChair(s, s.stopsAt + 200, P({ name: 'Diva' }), names, seq(0.9, 0.9));
  assert.equal(late.places![0].who, 'familiar');
  const lucky = sitChair(s, s.stopsAt + 100, P({ name: 'Diva' }), names, seq(0.9, 0.1));
  assert.equal(lucky.places![0].who, 'owner');
  assert.equal(lucky.yourGoodChairs, 1);
});

test('Catch the Glitter and Keep the Ember: scores are checked, the ember never goes out for good', () => {
  assert.throws(() => scoreGlitter(null, 50, 12, P(), seq(0)));
  assert.equal(scoreGlitter(null, 12, 12, P(), seq(0)).best, 12);
  let e = startEmber(null, P());
  e = tendEmber(e, 'breathe', null, P(), names, seq(0));
  assert.equal(e.heat, 5); // +1, then it cools a little
  assert.equal(e.streak, 1);
  let hot = { ...e, heat: 9 };
  hot = tendEmber(hot, 'breathe', null, P({ name: 'Flame' }), names, seq(0.99));
  assert.equal(hot.heat, 5, 'too hot flares and is set right');
  assert.equal(hot.streak, 0);
  assert.equal(hot.best, 1);
});

test('in the house: a familiar plays only its own game, lines name it, and nothing hidden reaches the phone', () => {
  const moth = createFamiliar('owner', { name: 'Moth' }, {}, t0, { flair: { pronoun: 'she', game: 'lady' } });
  assert.equal(moth.flair.game, 'lady');
  assert.throws(() => playMove(moth.id, 'owner', { game: 'dice', kind: 'open', side: 'over', against: 'birch' }), /only plays Find the Lady/);
  playMove(moth.id, 'owner', { game: 'lady', kind: 'deal' }, { now: t0 });
  const view = roomGame(getFamiliar(moth.id)!);
  assert.equal(view.game, 'lady');
  assert.equal((view.state as { queen: unknown }).queen, null);
  assert.ok(listFamiliarEvents(moth.id).some((e) => e.kind === 'lady'));
});

test('in the house: asking a companion for two truths knocks with the command; their tell waits for her guess', () => {
  knocks.length = 0;
  const wolf = createFamiliar('owner', { name: 'Wolf' }, {}, t0, { flair: { pronoun: 'she', game: 'truths' } });
  playMove(wolf.id, 'owner', { game: 'truths', kind: 'ask', who: 'willow' }, { now: t0 });
  assert.match(knocks[0], new RegExp(`sc familiar play ${wolf.id} willow truths tell`));
  playMove(wolf.id, 'willow', { game: 'truths', kind: 'tell', statements: ['a', 'b', 'c'], lie: 2 }, { now: t0 });
  assert.equal((roomGame(getFamiliar(wolf.id)!).state as { lie: unknown }).lie, null);
  assert.throws(() => playMove(wolf.id, 'willow', { game: 'truths', kind: 'guess', guess: 2 }), /This guess is hers/);
  playMove(wolf.id, 'owner', { game: 'truths', kind: 'guess', guess: 2 }, { now: t0 });
  assert.equal((roomGame(getFamiliar(wolf.id)!).state as { status: string }).status, 'revealed');
});

test('a hatchling can dream its own game; a made-up one is dropped', () => {
  const base = { species: 'Moth' };
  assert.equal(parseDream(JSON.stringify({ ...base, game: 'glitter' })).game, 'glitter');
  assert.equal(parseDream(JSON.stringify({ ...base, game: 'poker' })).game, null);
});
