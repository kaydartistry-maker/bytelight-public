// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The familiar body, and above all the no-guilt rule.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advance, freshChemistry, interact, moodOf, parseChemistry, NEEDS, SETTLE_LINE, CHEMICALS, GRUDGE_CEILING,
  type Temperament,
} from './familiar-chemistry.js';

const touchy: Temperament = { touchTolerance: 0.1, grudgeHalfLifeDays: 30, baseline: { trust: 0.15 } };
const biter: Temperament = { biteChance: 0.5 };

/** Six days away, an hour at a time, through day and night. */
function sixDaysAway(start = freshChemistry(), t: Temperament = {}) {
  let c = start;
  const cared: string[] = [];
  for (let h = 0; h < 6 * 24; h++) {
    const r = advance(c, t, 1, h % 24);
    c = r.chemistry;
    cared.push(...r.cared.map((x) => x.need));
  }
  return { c, cared };
}

test('six days with nobody coming by: trust does not drop by a hair', () => {
  const start = { ...freshChemistry(), trust: 0.8 };
  const { c } = sixDaysAway(start);
  assert.equal(c.trust, 0.8);
});

test('six days away: no need ever runs past the settle line, because the house looks after it', () => {
  let c = freshChemistry();
  for (let h = 0; h < 6 * 24; h++) {
    c = advance(c, { appetite: 2 }, 1, h % 24).chemistry;
    for (const n of NEEDS) assert.ok(c[n] <= SETTLE_LINE + 1e-9, `${n} ran away at hour ${h}: ${c[n]}`);
  }
});

test('six days away: the house did the looking after, and the diary can say so', () => {
  const { cared } = sixDaysAway();
  assert.ok(cared.includes('hunger'), 'the house fed them');
});

test('six days away: absence never makes them wary, stressed or grudging', () => {
  const { c } = sixDaysAway();
  const fresh = freshChemistry();
  assert.ok(c.wariness <= fresh.wariness);
  assert.ok(c.grudge === 0);
  assert.ok(c.stress < 0.3, `stress ${c.stress}`);
  assert.notEqual(moodOf(c), 'grumpy');
});

test('a week-long gap in one call is the same gentle story, not a crash or a collapse', () => {
  const start = { ...freshChemistry(), trust: 0.6 };
  const { chemistry } = advance(start, {}, 24 * 7, 12);
  assert.equal(chemistry.trust, 0.6);
  for (const k of CHEMICALS) assert.ok(chemistry[k] >= 0 && chemistry[k] <= 1, k);
});

test('a grudge only comes from a real moment, and time only softens it', () => {
  const start = freshChemistry(touchy);
  const { chemistry: after, outcome } = interact(start, touchy, 'cuddle', 0.9);
  assert.equal(outcome, 'refused');
  assert.ok(after.grudge > 0);
  assert.equal(after.trust, start.trust, 'refusing a cuddle never costs trust');
  const later = advance(after, touchy, 24, 12).chemistry;
  assert.ok(later.grudge < after.grudge && later.grudge > 0, 'a long memory fades slowly, but it fades');
});

test('a creature who will not be held tolerates it once she trusts you', () => {
  const trusted = { ...freshChemistry(touchy), trust: 0.9 };
  assert.equal(interact(trusted, touchy, 'cuddle', 0.9).outcome, 'tolerated');
});

test('feeding is never refused, even by the touchy', () => {
  const { outcome, chemistry } = interact(freshChemistry(touchy), touchy, 'feed', 0.9);
  assert.equal(outcome, 'loved');
  assert.ok(chemistry.hunger < freshChemistry(touchy).hunger);
});

test('a biter bites on a low roll, and only on a boop', () => {
  assert.equal(interact(freshChemistry(biter), biter, 'boop', 0.1).outcome, 'bit');
  assert.equal(interact(freshChemistry(biter), biter, 'boop', 0.9).outcome, 'loved');
  assert.notEqual(interact(freshChemistry(biter), biter, 'feed', 0.1).outcome, 'bit');
});

test('care raises trust; a boop startles, and the startle is gone within the hour', () => {
  const start = freshChemistry();
  const fed = interact(start, {}, 'feed', 0.5).chemistry;
  assert.ok(fed.trust > start.trust);
  const booped = interact(start, {}, 'boop', 0.5).chemistry;
  assert.ok(booped.startle > 0);
  assert.ok(advance(booped, {}, 1, 12).chemistry.startle < 0.01);
});

test('night makes them sleepy, unless they are nocturnal', () => {
  const day = advance(freshChemistry(), {}, 3, 2).chemistry;
  assert.equal(moodOf(day), 'sleepy');
  const owl = advance(freshChemistry(), { nocturnal: true }, 3, 2).chemistry;
  assert.ok(owl.sleepiness < 0.1);
});

test('the mood is read off the body', () => {
  assert.equal(moodOf(freshChemistry()), 'content');
  assert.equal(moodOf({ ...freshChemistry(), startle: 0.8 }), 'startled');
  assert.equal(moodOf({ ...freshChemistry(), joy: 0.9, fatigue: 0.1 }), 'wired');
  assert.equal(moodOf({ ...freshChemistry(), mischief: 0.8 }), 'mischievous');
});

test('a stored body with junk in it reads back whole and in range', () => {
  const c = parseChemistry('{"hunger": 7, "joy": "lots", "trust": -2}');
  assert.equal(c.hunger, 1);
  assert.equal(c.trust, 0);
  assert.equal(c.joy, freshChemistry().joy);
  assert.deepEqual(parseChemistry('not json'), freshChemistry());
});

test('an evening of pokes is one grudge, not twelve, and it never makes her angry', () => {
  let c = freshChemistry(touchy);
  for (let i = 0; i < 12; i++) c = interact(c, touchy, i % 2 ? 'boop' : 'cuddle', 0.9).chemistry;
  assert.ok(c.grudge <= GRUDGE_CEILING, `grudge ${c.grudge}`);
  assert.ok(c.stress <= 0.6, `stress ${c.stress}`);
  // once the spook passes (an hour or two), the grudge alone does not set the mood
  const later = advance(c, touchy, 2, 14).chemistry;
  assert.notEqual(moodOf(later), 'grumpy');
  assert.notEqual(moodOf(later), 'startled');
});

test('a creature who will not be held lets you close in about a dozen kind moments', () => {
  let c = freshChemistry(touchy);
  let moments = 0;
  while (interact(c, touchy, 'cuddle', 0.9).outcome === 'refused' && moments < 100) {
    c = interact(c, touchy, moments % 2 ? 'talk' : 'feed', 0.9).chemistry;
    moments++;
  }
  assert.ok(moments >= 8 && moments <= 16, `took ${moments}`);
});

test('a grudge slows how fast she warms up, but does not stop it', () => {
  const clean = freshChemistry(touchy);
  const sore = { ...clean, grudge: GRUDGE_CEILING };
  const a = interact(clean, touchy, 'feed', 0.9).chemistry.trust - clean.trust;
  const b = interact(sore, touchy, 'feed', 0.9).chemistry.trust - sore.trust;
  assert.ok(b > 0 && b < a);
});
