// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's eggs: they only ever get warmer, the familiars keep
// them warm on their own, and the hatch is dreamed, never stored. Runs on its
// own in-memory database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { initDb } from './init.js';
import { loadConfig } from '../../config.js';
import { createFamiliar, getFamiliar, getFamiliarPortrait, listFamiliarEvents } from './familiars.js';
import {
  beginHatch, eggWarmers, getEgg, layEgg, listEggEvents, listEggs, warmEgg, warmEggsByFamiliars,
} from './familiar-eggs.js';
import { WARM_BY, WARM_EVERY_MS, parseDream, dreamPrompt } from '../familiar-eggs.js';
import { startHatch, type Imagination } from '../familiar-hatch.js';

loadConfig();
initDb(':memory:');
const t0 = new Date('2026-12-05T12:00:00Z');
const at = (min: number) => new Date(t0.getTime() + min * 60_000);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

const dreamJson = JSON.stringify({
  species: 'Teacup Wyvern', role: 'Keeper of Cold Tea', temperamentWords: 'Fussy · Brave · Damp',
  gifts: ['Steam Sight', 'Saucer Shield', 'Biscuit Sense'], favoriteOffering: 'shortbread', habitat: 'the Tea Shelf',
  threatLevel: 'SCALDING (MILD)', householdNote: 'Do not put it in the dishwasher.', pronoun: 'she',
  look: 'A porcelain wyvern no bigger than a cup.', firstSight: 'The shell lifts like a lid. She steams.',
  roomColors: ['#a0d8ef', '#102030', 'not-a-colour'],
  temperament: { touchTolerance: 4, biteChance: 0.2, nocturnal: true, energy: 'lots' },
});

const fakeImagination = (over: Partial<Imagination> = {}): Imagination => ({
  dream: async () => parseDream(dreamJson),
  paint: async () => PNG,
  ...over,
});

test('an egg arrives cold and with nothing inside on record', () => {
  const e = layEgg('owner', { look: 'a striped hatbox', giver: 'a friend' }, t0);
  assert.equal(e.state, 'warming');
  assert.equal(e.warmth, 0);
  assert.equal(e.hatchedFamiliarId, null);
  assert.equal(listEggEvents(e.id)[0].kind, 'laid');
  assert.equal(getEgg('a-guess'), null);
  assert.equal(warmEgg('a-guess', 'owner', 'owner'), null);
});

test('a warm counts once per ten minutes per hand; extra taps are kind but add nothing', () => {
  const e = layEgg('owner', {}, t0);
  const a = warmEgg(e.id, 'owner', 'owner', { now: at(0) })!;
  assert.equal(a.counted, true);
  assert.equal(a.egg.warmth, WARM_BY.owner);
  const b = warmEgg(e.id, 'owner', 'owner', { now: at(1) })!;
  assert.equal(b.counted, false);
  assert.equal(b.egg.warmth, WARM_BY.owner);
  assert.ok(b.line.length > 5);
  // somebody else's hands still count
  assert.equal(warmEgg(e.id, 'birch', 'companion', { now: at(2) })!.counted, true);
  assert.equal(warmEgg(e.id, 'owner', 'owner', { now: at(WARM_EVERY_MS / 60_000) })!.counted, true);
});

test('an egg never cools: days of nobody coming by leave the warmth exactly where it was', () => {
  const e = layEgg('owner', {}, t0);
  warmEgg(e.id, 'owner', 'owner', { now: t0 });
  const before = getEgg(e.id)!.warmth;
  // no familiars live in this test's nest yet? they might; with rng=1 nobody comes, so only time passes
  warmEggsByFamiliars(new Date(t0.getTime() + 6 * 86_400_000), () => 1);
  assert.equal(getEgg(e.id)!.warmth, before);
  assert.equal(getEgg(e.id)!.state, 'warming');
});

test('the familiars warm an egg on their own, and the diary says who', () => {
  const f = createFamiliar('owner', { name: 'Warm Wyrm' }, {}, t0);
  const e = layEgg('owner', {}, t0);
  const { warmed } = warmEggsByFamiliars(at(60), () => 0);
  assert.ok(warmed >= 1);
  assert.ok(getEgg(e.id)!.warmth > 0);
  const lines = listEggEvents(e.id).filter((x) => x.actor === f.id);
  assert.ok(lines.length === 1 && String(lines[0].detail.line).includes('Warm Wyrm'));
  // a round right after is too soon to come again
  assert.equal(warmEggsByFamiliars(at(61), () => 0).warmed, 0);
});

test('a full egg is ready, and a ready egg waits: warming it again changes nothing', () => {
  const e = layEgg('owner', {}, t0);
  let n = 0;
  while (getEgg(e.id)!.state === 'warming' && n < 100) { warmEgg(e.id, 'owner', 'owner', { now: at(n * 10) }); n++; }
  const ready = getEgg(e.id)!;
  assert.equal(ready.state, 'ready');
  assert.equal(ready.warmth, 1);
  assert.ok(n >= 15 && n <= 20, `took ${n} warms`);
  assert.ok(listEggEvents(e.id).some((x) => x.kind === 'ready'));
  const again = warmEgg(e.id, 'owner', 'owner', { now: at(n * 10 + 60) })!;
  assert.equal(again.counted, false);
  assert.equal(again.egg.state, 'ready');
  // and days later it is still ready, still waiting
  warmEggsByFamiliars(new Date(t0.getTime() + 30 * 86_400_000), () => 0);
  assert.equal(getEgg(e.id)!.state, 'ready');
});

function readyEgg(): string {
  const e = layEgg('owner', { look: 'a pearl egg with a crack of gold' }, t0);
  for (let i = 0; getEgg(e.id)!.state === 'warming'; i++) warmEgg(e.id, 'owner', 'owner', { now: at(i * 10) });
  return e.id;
}

test('only a ready egg can hatch, and only once', () => {
  const cold = layEgg('owner', {}, t0);
  assert.equal(beginHatch(cold.id), null);
  const id = readyEgg();
  assert.equal(beginHatch(id)!.state, 'hatching');
  assert.equal(beginHatch(id), null);
});

test('the hatch: a dreamed familiar moves in unnamed, with a face, and the egg is open', async () => {
  const id = readyEgg();
  const started = startHatch(id, fakeImagination())!;
  assert.equal(started.egg.state, 'hatching');
  const f = (await started.done)!;
  assert.equal(f.name, null, 'the name is hers to give');
  assert.equal(f.species, 'Teacup Wyvern');
  assert.equal(f.hatchedFrom, 'a pearl egg with a crack of gold');
  assert.equal(f.flair.pronoun, 'she');
  assert.deepEqual(f.roomColors, ['#a0d8ef', '#102030']);
  assert.equal(f.temperament.touchTolerance, 1, 'wild numbers are brought into range');
  assert.equal(f.temperament.energy, undefined);
  assert.ok(getFamiliarPortrait(f.id));
  const arrival = listFamiliarEvents(f.id)[0];
  assert.equal(arrival.kind, 'hatched');
  assert.equal(arrival.detail.line, 'The shell lifts like a lid. She steams.');
  const egg = getEgg(id)!;
  assert.equal(egg.state, 'hatched');
  assert.equal(egg.hatchedFamiliarId, f.id);
  assert.ok(!listEggs().some((e) => e.id === id), 'an open egg leaves the nest list');
});

test('a dream that does not come leaves the egg ready, with a kind note, and makes no one', async () => {
  const id = readyEgg();
  const before = getFamiliar('x');
  const started = startHatch(id, fakeImagination({ dream: async () => { throw new Error('model asleep'); } }))!;
  assert.equal(await started.done, null);
  const egg = getEgg(id)!;
  assert.equal(egg.state, 'ready');
  assert.match(egg.hatchNote ?? '', /still dreaming/);
  assert.equal(before, null);
  // and the next try works, and clears the note
  const again = startHatch(id, fakeImagination())!;
  assert.equal(again.egg.hatchNote, null);
  assert.ok(await again.done);
});

test('a portrait that does not come still lets the familiar move in', async () => {
  const id = readyEgg();
  const f = (await startHatch(id, fakeImagination({ paint: async () => { throw new Error('studio off'); } }))!.done)!;
  assert.ok(f);
  assert.equal(getFamiliarPortrait(f.id), null);
  assert.equal(getEgg(id)!.state, 'hatched');
});

test('the dream is told who warmed it, most first, and never asked for a name', () => {
  const e = layEgg('owner', {}, t0);
  warmEgg(e.id, 'birch', 'companion', { now: at(0) });
  warmEgg(e.id, 'owner', 'owner', { now: at(0) });
  warmEgg(e.id, 'owner', 'owner', { now: at(20) });
  assert.deepEqual(eggWarmers(e.id), [{ actor: 'owner', times: 2 }, { actor: 'birch', times: 1 }]);
  const prompt = dreamPrompt({ look: 'opal', giver: null, warmers: [{ name: 'You', times: 2 }] }, [{ name: 'Bram', species: 'Cloudwyrm' }]);
  assert.match(prompt, /Bram \(Cloudwyrm\)/);
  assert.doesNotMatch(prompt, /"name"/);
});

test('a dream with no creature in it is refused', () => {
  assert.throws(() => parseDream('no json here'));
  assert.throws(() => parseDream('{"role": "Keeper of Nothing"}'));
});
