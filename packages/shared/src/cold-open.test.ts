// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Cold Open deck: a fair deal, locks that hold, and cards that read right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COLD_OPEN_WHERE, COLD_OPEN_WHO, COLD_OPEN_TWIST, COLD_OPEN_WORDS, castLine, dealHand, dealWords } from './cold-open.ts';

test('the deck has no repeats, and every cast card has both companions in it', () => {
  for (const deck of [COLD_OPEN_WHERE, COLD_OPEN_WHO, COLD_OPEN_TWIST, COLD_OPEN_WORDS]) assert.equal(new Set(deck).size, deck.length);
  for (const who of COLD_OPEN_WHO) { assert.match(who, /\{A\}/, who); assert.match(who, /\{B\}/, who); }
  for (const w of COLD_OPEN_WORDS) assert.doesNotMatch(w, /\s/);
});

test('a deal is four cards with three different words', () => {
  const h = dealHand(null);
  assert.ok(COLD_OPEN_WHERE.includes(h.where) && COLD_OPEN_WHO.includes(h.who) && COLD_OPEN_TWIST.includes(h.twist));
  assert.equal(h.words.length, 3);
  assert.equal(new Set(h.words).size, 3);
});

test('kept cards stay; the rest change', () => {
  const first = dealHand(null);
  for (let i = 0; i < 20; i++) {
    const next = dealHand(first, new Set(['where', 'words']));
    assert.equal(next.where, first.where);
    assert.deepEqual(next.words, first.words);
    assert.notEqual(next.who, first.who);
    assert.notEqual(next.twist, first.twist);
  }
  const words = dealWords(Math.random, first.words);
  assert.ok(words.every((w) => !first.words.includes(w)), 'redealt words are new words');
});

test('the cast card names who is on stage', () => {
  assert.equal(castLine('you are a florist; {A} ordered roses; {B} ordered lilies', 'Teacup', 'Lantern'), 'you are a florist; Teacup ordered roses; Lantern ordered lilies');
});
