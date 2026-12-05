// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's storage and tick. Runs on its own in-memory database.

import test from 'node:test';
import assert from 'node:assert/strict';
import { initDb, getDb } from './init.js';
import {
  createFamiliar, getFamiliar, listFamiliars, listFamiliarEvents, tickFamiliars, actOnFamiliar,
  isFamiliarAction, houseHour,
} from './familiars.js';
import { SETTLE_LINE } from '../familiar-chemistry.js';

initDb(':memory:');
const t0 = new Date('2026-12-05T12:00:00Z');
const count = () => (getDb().prepare('SELECT COUNT(*) AS n FROM familiars').get() as { n: number }).n;

test('a familiar moves in with her card as written, and the diary notes it', () => {
  const f = createFamiliar('owner', {
    name: 'Test Wyrm', species: 'Chance Dragon', gifts: ['Probability Tilt', '', 42 as unknown as string],
    threatLevel: 'VARIABLE', householdNote: 'No further questions.',
  }, { biteChance: 0 }, t0);
  assert.equal(f.name, 'Test Wyrm');
  assert.deepEqual(f.gifts, ['Probability Tilt']);
  assert.equal(f.mood, 'content');
  const ev = listFamiliarEvents(f.id);
  assert.equal(ev[0].kind, 'arrived');
  assert.equal(ev[0].actor, 'owner');
});

test('a lookup that misses answers null and makes nothing', () => {
  const before = count();
  assert.equal(getFamiliar('a-guess'), null);
  assert.equal(getFamiliar(undefined), null);
  assert.equal(actOnFamiliar('a-guess', 'owner', 'feed'), null);
  assert.equal(count(), before);
});

test('six days without a visit: the tick keeps her well, trust intact, and the diary says the house looked after her', () => {
  const f = createFamiliar('owner', { name: 'Left Alone' }, {}, t0);
  getDb().prepare("UPDATE familiars SET chemistry = json_set(chemistry, '$.trust', 0.7) WHERE id = ?").run(f.id);
  let now = t0.getTime();
  for (let i = 0; i < 6 * 24; i++) {
    now += 3_600_000;
    tickFamiliars(new Date(now), 'America/New_York');
  }
  const after = getFamiliar(f.id)!;
  assert.equal(after.chemistry.trust, 0.7);
  for (const n of ['hunger', 'fatigue', 'boredom', 'loneliness'] as const) {
    assert.ok(after.chemistry[n] <= SETTLE_LINE + 1e-9, n);
  }
  const cares = listFamiliarEvents(f.id, 200).filter((e) => e.kind === 'care');
  assert.ok(cares.length > 0);
  assert.ok(cares.every((e) => e.actor === 'house'));
});

test('the tick leaves a familiar alone if she moved less than five minutes ago', () => {
  const f = createFamiliar('owner', { name: 'Just Ticked' }, {}, t0);
  const r = tickFamiliars(new Date(t0.getTime() + 60_000));
  assert.equal(getFamiliar(f.id)!.tickedAt, t0.toISOString());
  assert.ok(r.ticked >= 0);
});

test('an action lands on the body, names who did it, and reports how it landed', () => {
  const f = createFamiliar('owner', { name: 'Biter' }, { biteChance: 1 }, t0);
  const r = actOnFamiliar(f.id, 'birch', 'boop', { now: new Date(t0.getTime() + 60_000), roll: 0 })!;
  assert.equal(r.outcome, 'bit');
  assert.equal(r.event.actor, 'birch');
  assert.equal(r.event.kind, 'boop');
  assert.equal(r.event.detail.outcome, 'bit');
  const fed = actOnFamiliar(f.id, 'owner', 'feed', { now: new Date(t0.getTime() + 120_000), roll: 0.9 })!;
  assert.ok(fed.familiar.chemistry.hunger < r.familiar.chemistry.hunger + 1e-9);
});

test('only the five actions are actions', () => {
  for (const a of ['feed', 'cuddle', 'play', 'talk', 'boop']) assert.ok(isFamiliarAction(a));
  for (const a of ['kick', '', null, 'FEED']) assert.ok(!isFamiliarAction(a));
});

test('the house clock reads the house timezone', () => {
  assert.equal(houseHour(new Date('2026-12-05T05:00:00Z'), 'America/New_York'), 0);
  assert.equal(houseHour(new Date('2026-12-05T05:00:00Z'), 'Not/AZone'), 5);
});

test('familiars list in the order they arrived', () => {
  const names = listFamiliars().map((f) => f.name);
  assert.equal(names[0], 'Test Wyrm');
});
