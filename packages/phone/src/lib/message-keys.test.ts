// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bubbleKey } from './message-keys.js';

test('loading an older page keeps the keys of the bubbles already on screen', () => {
  const onScreen = ['m3', 'm4'].map((id) => bubbleKey(id));
  const afterPrepend = ['m1', 'm2', 'm3', 'm4'].map((id) => bubbleKey(id));
  assert.deepEqual(afterPrepend.slice(2), onScreen);
});

test('split voices stay unique', () => {
  const keys = [bubbleKey('m1'), bubbleKey('m2', 0), bubbleKey('m2', 1), bubbleKey('m3')];
  assert.equal(new Set(keys).size, keys.length);
});

test('App keys bubbles by id, not list position', () => {
  const src = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8');
  assert.doesNotMatch(src, /key=\{`\$\{msg\.id\}-\$\{index\}/);
  assert.match(src, /key=\{bubbleKey\(msg\.id, vi\)\}/);
  assert.match(src, /key=\{bubbleKey\(msg\.id\)\}/);
});
