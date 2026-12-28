// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HOUSE_APPS, HOUSE_WORDS, TOUR_STOPS, isAppStop, stopAfter, stopAt } from '@bytelight/shared';
import { openAt, takeSpot } from './screen-spot';

test('it opens with the things to set up, in order, then every app that can be turned off but Spotify', () => {
  assert.deepEqual(TOUR_STOPS.slice(0, 4).map((s) => s.id), ['studio', 'selfies', 'old-chats', 'phone']);
  assert.deepEqual(TOUR_STOPS.slice(4).map((s) => s.id).sort(), HOUSE_APPS.map((a) => a.id).filter((id) => id !== 'spotify').sort());
  assert.ok(TOUR_STOPS.slice(4).every(isAppStop));
  assert.ok(TOUR_STOPS.slice(0, 4).every((s) => !isAppStop(s) && s.go && s.goLabel), 'Studio is never one you turn off');
  for (const s of TOUR_STOPS.slice(4)) assert.equal(s.title, HOUSE_APPS.find((a) => a.id === s.id)?.name);
});

test('every stop is walked once, and a place that is gone goes to the first', () => {
  assert.equal(stopAt('gone').id, 'studio');
  assert.equal(stopAfter(TOUR_STOPS.at(-1)!.id), null);
  let n = 1;
  for (let s = TOUR_STOPS[0]; stopAfter(s.id); s = stopAfter(s.id)!) n++;
  assert.equal(n, TOUR_STOPS.length);
});

test('the words are plain, short, and never guess who anyone is', () => {
  for (const s of TOUR_STOPS) {
    assert.ok(s.what.length <= 220, s.id);
    assert.doesNotMatch(`${s.what} ${s.skip} ${s.key}`, /\b(he|him|his|she|her)\b/i, s.id);
    assert.match(s.skip, /^[a-z]/, 'it reads on from "Skip it if"');
  }
});

test('no wording is buried in the tour, and a key goes to Secrets and nowhere else', () => {
  const src = readFileSync(fileURLToPath(new URL('../components/Tour.tsx', import.meta.url)), 'utf8');
  const drawn = src.slice(src.indexOf('  const main ='));
  assert.deepEqual([...drawn.matchAll(/>\s*([A-Z][a-z]+(?: [a-z']+)+[^<{]*)</g)].map((m) => m[1]), []);
  assert.deepEqual([...src.matchAll(/draft/g)].length > 0 && [...src.matchAll(/value: draft/g)].length, 1);
  assert.match(src, /`\/api\/secrets\/\$\{encodeURIComponent\(stop\.hunt!\.secret\)\}`/);
  assert.doesNotMatch(src, /console\./);
  assert.ok(HOUSE_WORDS.tour.keySafe);
});

test('a door to one part of a screen opens once', () => {
  openAt('studio-refs');
  assert.equal(takeSpot('agent'), null);
  assert.equal(takeSpot('studio'), 'studio-refs');
  assert.equal(takeSpot('studio'), null);
});
