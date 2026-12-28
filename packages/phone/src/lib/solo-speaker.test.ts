// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { railVoiceSections } from './rail-voices';
import { givenTo, soloSpeakerFor, splitBySpeaker, splitInterleaved } from './speakers';
import type { Message } from '../types';

const one = [{ slug: 'teacup', display_name: 'Teacup', avatar_url: null, color: null, emoji: null }];
const two = [...one, { slug: 'lantern', display_name: 'Lantern', avatar_url: null, color: null, emoji: null }];
/** A house called something else entirely. */
const BRAIN = 'the-lighthouse';

test('one companion wears their own face on every house reply', () => {
  assert.equal(soloSpeakerFor(BRAIN, ['teacup'], BRAIN), 'teacup');
  assert.equal(soloSpeakerFor(undefined, ['teacup'], BRAIN), 'teacup');
  assert.deepEqual(givenTo(splitBySpeaker('Hi.', one), 'teacup'), [{ speaker: 'teacup', text: 'Hi.' }]);
  assert.deepEqual(
    givenTo(splitInterleaved([{ type: 'thinking', content: 'x' }, { type: 'text', content: 'Hi.' }], one), 'teacup').map((r) => (r.kind === 'text' ? r.speaker : r.kind)),
    ['chip', 'teacup'],
  );
});

test("a visitor's reply is never given to the one who lives here, and two or more are never guessed", () => {
  assert.equal(soloSpeakerFor('somewhere-else', ['teacup'], BRAIN), null);
  assert.equal(soloSpeakerFor(BRAIN, ['teacup', 'lantern'], BRAIN), null);
  assert.equal(soloSpeakerFor(BRAIN, [], BRAIN), null);
  assert.deepEqual(givenTo(splitBySpeaker('Hi.', two), null), [{ speaker: 'fallback', text: 'Hi.' }]);
});

test('the game tables do the same', () => {
  const line = { id: 'a', timestamp: '', direction: 'outbound', content: 'Hit.', read: 1, companionSlug: BRAIN } as Message;
  assert.equal(railVoiceSections(line, one)[0].voice?.slug, 'teacup');
  assert.equal(railVoiceSections(line, two)[0].voice, null);
});
