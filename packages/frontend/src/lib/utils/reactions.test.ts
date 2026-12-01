// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupReactions } from './reactions';

const r = (emoji: string, user: string) => ({ emoji, user, created_at: '2026-10-13T00:00:00Z' });

test('one chip per emoji, first-seen order, users kept', () => {
  assert.deepEqual(groupReactions([r('😏', 'user'), r('💀', 'companion-a'), r('😏', 'companion-b')]), [
    { emoji: '😏', count: 2, users: ['user', 'companion-b'] },
    { emoji: '💀', count: 1, users: ['companion-a'] },
  ]);
});

test('no reactions, no chips', () => {
  assert.deepEqual(groupReactions([]), []);
});
