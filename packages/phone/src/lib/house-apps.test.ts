// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALWAYS_ON, HOUSE_APPS } from '@bytelight/shared';
import { APPS } from './apps';
import { appsOn, readHouseApps, widgetsOn } from './house-apps';
import { latestLine } from '../components/RoomsHome';

test('every app is either one that always stays or one with a switch, under the same name', () => {
  assert.deepEqual([...ALWAYS_ON, ...HOUSE_APPS.map((a) => a.id)].sort(), APPS.map((a) => a.id).sort());
  for (const a of HOUSE_APPS) assert.equal(APPS.find((x) => x.id === a.id)?.name, a.name);
});

test('an older house, or a scrambled answer, has everything on and its own Home', () => {
  for (const raw of [null, {}, { off: 'games', home: 'x' }, []]) assert.deepEqual(readHouseApps(raw), { off: [], home: 'classic', tour: null });
  assert.deepEqual(readHouseApps({ off: ['games', 3], home: 'rooms' }), { off: ['games'], home: 'rooms', tour: null });
  assert.deepEqual(readHouseApps({ tour: { status: 'open', at: 'games' } }).tour, { status: 'open', at: 'games' });
  assert.equal(readHouseApps({ tour: { status: 'x', at: 'games' } }).tour, null);
});

test('off takes the app and its widget away; the rest stay in order', () => {
  assert.ok(!appsOn(APPS, ['weather']).some((a) => a.id === 'weather'));
  assert.equal(appsOn(APPS, ['weather']).length, APPS.length - 1);
  assert.deepEqual(widgetsOn(['day', 'weather', 'note', 'soundtrack'], ['weather', 'spotify']), ['day', 'note']);
});

test('the companions card says the last thing said, and who said it', () => {
  const two = [{ slug: 'teacup', name: 'Teacup', avatar: null, color: null }, { slug: 'lantern', name: 'Lantern', avatar: null, color: null }];
  assert.equal(latestLine("**Teacup**\nKettle's on.\n\n**Lantern**\nToast is burning. Help.", two), 'Lantern: Toast is burning. Help.');
  assert.equal(latestLine("Kettle's on.", two.slice(0, 1)), "Kettle's on.");
  assert.equal(latestLine('', two), '');
});
