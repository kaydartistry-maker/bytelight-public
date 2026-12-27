// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPosition, clientKey, distanceMeters, loadNotNow, localDay, saveNotNow, type WatchedPlace } from './places';

// Made-up places, made-up coordinates.
const studio: WatchedPlace = { id: 'p1', name: 'Test Studio', kind: 'place', lat: 10.5, lng: -20.25, radius_m: 150, here: false };
// About 111 m of latitude per 0.001 degree.
const north = (m: number) => ({ lat: studio.lat + m / 111_195, lng: studio.lng });

test('distance: a thousandth of a degree of latitude is about 111 metres', () => {
  const d = distanceMeters(studio, north(111.195));
  assert.ok(Math.abs(d - 111.195) < 0.5, `got ${d}`);
  assert.equal(distanceMeters(studio, studio), 0);
});

test('inside the radius while the house has her away: asks about arriving', () => {
  const c = checkPosition([studio], { ...north(100), accuracy: 20 });
  assert.deepEqual(c.transitions.map((t) => [t.place.id, t.kind]), [['p1', 'arrive']]);
  assert.deepEqual(c.clearlyOutside, []);
});

test('already there: no second arrival', () => {
  const c = checkPosition([{ ...studio, here: true }], { ...north(10), accuracy: 20 });
  assert.deepEqual(c.transitions, []);
});

test('just past the edge does not count as leaving; well past it does', () => {
  const here = { ...studio, here: true };
  assert.deepEqual(checkPosition([here], { ...north(180), accuracy: 20 }).transitions, [], 'inside the 50 m margin');
  const gone = checkPosition([here], { ...north(260), accuracy: 20 });
  assert.deepEqual(gone.transitions.map((t) => t.kind), ['leave']);
  assert.deepEqual(gone.clearlyOutside, ['p1']);
});

test('the margin grows with a poor reading', () => {
  const here = { ...studio, here: true };
  assert.deepEqual(checkPosition([here], { ...north(260), accuracy: 200 }).transitions, [], '150 + 200 > 260');
});

test('a coarse or broken reading changes nothing', () => {
  assert.deepEqual(checkPosition([studio], { ...north(0), accuracy: 900 }).transitions, []);
  assert.deepEqual(checkPosition([studio], { lat: NaN, lng: 0, accuracy: 5 }).transitions, []);
});

test('two overlapping places: the nearer arrival comes first', () => {
  const cafe: WatchedPlace = { ...studio, id: 'p2', name: 'Test Cafe', lat: studio.lat + 0.001 };
  const c = checkPosition([studio, cafe], { ...north(100), accuracy: 10 });
  assert.deepEqual(c.transitions.map((t) => t.place.id), ['p2', 'p1']);
});

test('client keys differ by place, kind and moment', () => {
  assert.notEqual(clientKey('p1', 'arrive', 1), clientKey('p1', 'leave', 1));
  assert.notEqual(clientKey('p1', 'arrive', 1), clientKey('p1', 'arrive', 2));
});

test('not now: only today\'s answers survive a reopen', () => {
  const store = new Map<string, string>();
  const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  saveNotNow({ 'p1:arrive': '2026-12-26', 'p2:arrive': '2026-12-27' }, fake);
  assert.deepEqual(loadNotNow(fake, '2026-12-27'), { 'p2:arrive': '2026-12-27' });
  assert.deepEqual(loadNotNow(fake, '2026-12-28'), {});
});

test('not now: a broken stored value reads as nothing', () => {
  const fake = { getItem: () => '{not json' };
  assert.deepEqual(loadNotNow(fake, '2026-12-27'), {});
  assert.equal(localDay(new Date(2026, 11, 7)), '2026-12-07');
});
