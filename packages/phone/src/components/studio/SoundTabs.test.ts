// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUND_TABS } from './SoundTabs';

test('all six Sound rooms have a place in the row, in her order', () => {
  assert.deepEqual(SOUND_TABS.map((t) => t.label), ['Song', 'Music', 'Effects', 'Video', 'Voices', 'Gallery']);
  assert.deepEqual(SOUND_TABS.map((t) => t.value), ['song', 'music', 'effects', 'video', 'voices', 'gallery']);
});
