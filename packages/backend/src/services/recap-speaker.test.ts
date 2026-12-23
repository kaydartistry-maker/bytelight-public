// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainName, recapSpeaker } from './recap-speaker.js';

test('only the operator\'s own rows carry their name', () => {
  assert.equal(recapSpeaker({ role: 'user' }, 'Teacup'), 'Teacup');
  assert.equal(recapSpeaker({ role: 'companion' }, 'Teacup'), 'Companion');
});

test('a friend on Discord is labeled as the friend, not as her', () => {
  const friend = {
    role: 'system',
    metadata: { discordUserId: '1', discordUsername: 'lantern0042', discordDisplayName: '⊹ ࣪ ˖ lantern ⊹ ࣪ ˖' },
  };
  assert.equal(recapSpeaker(friend, 'Teacup'), 'lantern (Discord)');
  const bare = { role: 'system', metadata: { discordUserId: '2', discordUsername: 'kettle.', discordDisplayName: '✨✨' } };
  assert.equal(recapSpeaker(bare, 'Teacup'), 'kettle. (Discord)');
});

test('house notices are the house', () => {
  assert.equal(recapSpeaker({ role: 'system', metadata: { room: 'book-club' } }, 'Teacup'), 'House');
  assert.equal(recapSpeaker({ role: 'system', metadata: null }, 'Teacup'), 'House');
});

test('decorations drop, names and ampersands stay', () => {
  assert.equal(plainName('Teacup & Kettle'), 'Teacup & Kettle');
  assert.equal(plainName(undefined), '');
});
