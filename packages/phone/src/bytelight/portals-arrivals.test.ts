// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Portals background notices, the page's side: reading a tapped notice, and
// the one line Portals shows about whether notices work. Made-up places only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WatchedPlace } from '../lib/places';
import { hasPortalsArrivals, nativeArrivals, noticePlaces, placeForTap, readTap, statusLine, type ArrivalsStatus } from './portals-arrivals';

const garden: WatchedPlace = { id: 'p1', name: 'Test Garden', kind: 'place', lat: 1, lng: 2, radius_m: 150, here: false };
const studio: WatchedPlace = { id: 'p2', name: 'Test Studio', kind: 'place', lat: 3, lng: 4, radius_m: 200, here: true, notify: false };
const ok: ArrivalsStatus = { available: true, fine: true, background: true, notifications: true, fences: 1, paused: null, enabled: true };

test('a tap needs a place and arrive or leave', () => {
  assert.deepEqual(readTap({ placeId: 'p1', kind: 'arrive', at: 5 }), { placeId: 'p1', kind: 'arrive', at: 5 });
  assert.equal(readTap({ placeId: 'p1', kind: 'stay' as never }), null);
  assert.equal(readTap({ kind: 'leave' }), null);
  assert.equal(readTap({}), null);
  assert.equal(readTap(null), null);
});

test('a tap finds its place, or nothing once the place is gone', () => {
  assert.equal(placeForTap({ placeId: 'p2', kind: 'leave' }, [garden, studio]), studio);
  assert.equal(placeForTap({ placeId: 'gone', kind: 'arrive' }, [garden, studio]), null);
});

test('only places with "Tell me when I get here" on count', () => {
  assert.equal(noticePlaces([garden, studio]), 1);
});

test('the status line says what is missing, one thing at a time', () => {
  assert.match(statusLine(null, [garden]), /Android/);
  assert.match(statusLine({ ...ok, available: false }, [garden]), /Google Play services/);
  assert.match(statusLine({ ...ok, background: false }, [garden]), /Allow all the time/);
  assert.match(statusLine({ ...ok, notifications: false }, [garden]), /notifications are off/);
  assert.match(statusLine({ ...ok, paused: 'location_off' }, [garden]), /location is switched off/);
  assert.match(statusLine({ ...ok, enabled: false }, [garden]), /switched off/);
  assert.match(statusLine(ok, [studio]), /No place has/);
  assert.equal(statusLine(ok, [garden, studio]), 'On for 1 place.');
  assert.equal(statusLine({ ...ok, fences: 2 }, [garden, { ...studio, notify: true }]), 'On for 2 places.');
});

test('off Android every call is a quiet no-op', async () => {
  assert.equal(hasPortalsArrivals(), false);
  assert.equal(await nativeArrivals.status(), null);
  assert.equal(await nativeArrivals.sync({ enabled: true, places: [garden] }), null);
  assert.equal(await nativeArrivals.takeTap(), null);
  await nativeArrivals.mark('p1', 'arrive');
  const off = nativeArrivals.onTapped(() => assert.fail('no taps off Android'));
  off();
});
