// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Shiny things: overhearing, finding, gifts both ways, and the no-guilt rule
// (nothing waiting ever piles up or spoils). Runs on its own in-memory database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { initDb, getDb } from './init.js';
import { createFamiliar, getFamiliar, listFamiliarEvents } from './familiars.js';
import {
  answerGift, giveToFamiliar, listCabinet, listGiftsWaiting, listHoard, overhear, shinyRound,
} from './familiar-shiny.js';
import { GIFTS_WAITING_MAX, HOARD_MAX, isFavorite, shiniestWord, takeGift } from '../familiar-shiny.js';
import { freshChemistry } from '../familiar-chemistry.js';

initDb(':memory:');
const t0 = new Date('2026-12-05T12:00:00Z');
const at = (h: number) => new Date(t0.getTime() + h * 3_600_000);
const always = () => 0;
const never = () => 0.999;
const wipe = () => { getDb().exec('DELETE FROM familiar_trinkets; DELETE FROM familiar_shiny_clock; DELETE FROM familiars; DELETE FROM familiar_events;'); };

test('the shiniest word: long and strange wins; names, links and filler never count', () => {
  assert.equal(shiniestWord('honestly that was a phosphorescent kind of night'), 'phosphorescent');
  assert.equal(shiniestWord('Maya and Jeremy went to Starbucks'), null, 'capitalised words are names, never taken');
  assert.equal(shiniestWord('see https://example.com/verylongwordhere ok'), null);
  assert.equal(shiniestWord('something actually probably happened'), null);
  assert.equal(shiniestWord('ok'), null);
  assert.equal(shiniestWord('sooooooo tired'), null);
});

test('overhearing: one word, into one hoard, written in the diary, and not again for a while', () => {
  wipe();
  const f = createFamiliar('owner', { name: 'Ear' }, {}, t0);
  const t = overhear('the sky was vermillion tonight', { now: t0, rng: always })!;
  assert.equal(t.content, 'vermillion');
  assert.equal(t.familiarId, f.id);
  assert.equal(t.kind, 'overheard');
  assert.match(String(listFamiliarEvents(f.id)[0].detail.line), /vermillion/);
  assert.equal(overhear('a labyrinthine evening', { now: at(1), rng: always }), null, 'still busy with the last one');
  assert.ok(overhear('a labyrinthine evening', { now: at(3), rng: always }));
  assert.equal(overhear('quicksilver', { now: at(10), rng: never }), null, 'most messages go by unheard');
});

test('the house round finds things, and the hoard never grows past its size', () => {
  wipe();
  const f = createFamiliar('owner', { name: 'Magpie' }, {}, t0);
  shinyRound(t0, always); // first look just starts the clock
  // the dice: always find something (first roll low), and a different thing each time (second roll walks the list)
  let n = 0;
  const dice = () => (n++ % 2 === 0 ? 0 : ((n * 0.0917) % 1));
  for (let h = 1; h <= HOARD_MAX + 30; h++) shinyRound(at(h), dice);
  const hoard = listHoard(f.id, 200);
  assert.equal(hoard.length, HOARD_MAX, 'full, and no fuller');
  assert.ok(hoard.every((t) => t.kind === 'found'));
});

test('only a familiar who trusts her leaves a gift, and only a few ever wait at once', () => {
  wipe();
  const shy = createFamiliar('owner', { name: 'Shy' }, { baseline: { trust: 0.1 } }, t0);
  const fond = Array.from({ length: 5 }, (_, i) => createFamiliar('owner', { name: `Fond ${i}` }, { baseline: { trust: 0.9 } }, t0));
  for (const f of [shy, ...fond]) getDb().prepare('UPDATE familiars SET chemistry = ? WHERE id = ?').run(JSON.stringify({ ...freshChemistry(), trust: f === shy ? 0.1 : 0.9 }), f.id);
  shinyRound(t0, always);
  for (let h = 1; h <= 48; h++) shinyRound(at(h), always);
  const waiting = listGiftsWaiting();
  assert.ok(waiting.length > 0);
  assert.ok(waiting.length <= GIFTS_WAITING_MAX);
  assert.ok(!waiting.some((g) => g.familiarId === shy.id));
});

test('a gift: keep it and it goes in her cabinet; let them keep it and it becomes a treasure', () => {
  const [a, b] = listGiftsWaiting();
  const kept = answerGift(a.id, true, { now: at(50) })!;
  assert.ok(kept.trinket.keptAt);
  assert.ok(kept.line.length > 5);
  assert.ok(listCabinet().some((t) => t.id === a.id));
  assert.ok(!listHoard(a.familiarId, 200).some((t) => t.id === a.id));
  const back = answerGift(b.id, false, { now: at(50) })!;
  assert.equal(back.trinket.treasured, true);
  assert.equal(back.trinket.offeredAt, null);
  assert.ok(listHoard(b.familiarId, 200).some((t) => t.id === b.id));
  assert.equal(answerGift(a.id, true), null, 'an answered gift is not waiting any more');
  assert.equal(answerGift('nope', true), null);
});

test('giving them something: the favorite is always loved; a refusal costs nothing', () => {
  wipe();
  const f = createFamiliar('owner', { name: 'Greedy', favoriteOffering: 'shiny buttons' }, {}, t0);
  const before = getFamiliar(f.id)!.chemistry;
  const loved = giveToFamiliar(f.id, 'owner', 'a pair of shiny buttons', { roll: 0.999 })!;
  assert.equal(loved.outcome, 'loved');
  assert.ok(loved.familiar.chemistry.joy > before.joy);
  assert.ok(listHoard(f.id).some((t) => t.content === 'a pair of shiny buttons' && t.treasured && t.fromActor === 'owner'));
  const mid = getFamiliar(f.id)!.chemistry;
  const no = giveToFamiliar(f.id, 'owner', 'a used tissue', { roll: 0.999 })!;
  assert.equal(no.outcome, 'declined');
  assert.deepEqual(getFamiliar(f.id)!.chemistry, mid, 'turning something down changes nothing in the body');
  assert.equal(listHoard(f.id).filter((t) => t.content === 'a used tissue').length, 0);
  assert.equal(giveToFamiliar('nobody', 'owner', 'x'), null);
  assert.equal(giveToFamiliar(f.id, 'owner', '   '), null);
});

test('favorites match loosely, and trust makes anything more welcome', () => {
  assert.ok(isFavorite('apple slices', 'apple slices'));
  assert.ok(isFavorite('a bowl of strawberry jam', 'strawberry jam'));
  assert.ok(!isFavorite('a rock', 'moonlit quartz'));
  const warm = { ...freshChemistry(), trust: 1, curiosity: 1, stress: 0 };
  const cold = { ...freshChemistry(), trust: 0, curiosity: 0, stress: 1 };
  assert.equal(takeGift(warm, 'a rock', null, 0.9), 'accepted');
  assert.equal(takeGift(cold, 'a rock', null, 0.9), 'declined');
});
