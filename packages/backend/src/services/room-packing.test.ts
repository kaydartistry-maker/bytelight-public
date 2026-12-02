import assert from 'node:assert/strict';
import test from 'node:test';
import { PACKABLE_HOOKS, packParts, parseRoomPacking, serializeRoomPacking } from './room-packing.js';

const parts = [
  { label: 'Channel', content: 'c' },
  { label: 'Time', content: 't' },
  { label: 'Life status', content: 'cycle day 12' },
  { label: 'Stickers', content: 'stickers' },
  { label: 'Memory', content: 'blocks' },
  { label: 'Platform context', content: 'discord rules' },
];

test('a room nobody touched packs everything, in order', () => {
  assert.deepEqual(packParts(parts, parseRoomPacking(null)), parts);
});

test('what a room leaves home stays out, and nothing else moves', () => {
  const kept = packParts(parts, parseRoomPacking(JSON.stringify({ hooks: { 'Life status': 'home', Stickers: 'home' } })));
  assert.deepEqual(kept.map((p) => p.label), ['Channel', 'Time', 'Memory', 'Platform context']);
});

test('the parts that hold a room together can never be left home', () => {
  const packable = new Set(PACKABLE_HOOKS.map((h) => h.label));
  for (const always of ['Channel', 'Thread', 'Time', 'Runtime', 'Memory', 'Memory tools', 'Chat tools', 'Outreach tools', 'Custom emojis', 'Canvas references', 'Platform context', 'Brain']) {
    assert.ok(!packable.has(always), always);
  }
  const sneaky = parseRoomPacking(JSON.stringify({ hooks: { 'Platform context': 'home', Memory: 'home', 'Chat tools': 'home' } }));
  assert.deepEqual(sneaky.hooks, {});
  assert.deepEqual(packParts(parts, sneaky), parts);
});

test('stored packing round-trips, and an all-packed room stores nothing', () => {
  const p = parseRoomPacking(JSON.stringify({ hooks: { Mood: 'home', Device: 'yes?' } }));
  assert.deepEqual(p.hooks, { Mood: 'home' });
  assert.deepEqual(parseRoomPacking(serializeRoomPacking(p)), p);
  assert.equal(serializeRoomPacking({ hooks: {} }), null);
  assert.deepEqual(parseRoomPacking('{broken').hooks, {});
});
