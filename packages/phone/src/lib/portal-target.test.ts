// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setPortalTarget, takePortalTarget, targetFor } from './portal-target';

test('a prompt points to its exact place', () => {
  assert.deepEqual(targetFor({ type: 'open_letter', letter_id: 'L1' }), { screen: 'letters', letterId: 'L1' });
  assert.equal(targetFor({ type: 'open_letter' }), null);
  assert.equal(targetFor({ type: 'something_else' }), null, 'a button the phone does not know opens nothing');
});

test('a target is taken once, and only by its own screen', () => {
  setPortalTarget({ screen: 'letters', letterId: 'L1' });
  assert.deepEqual(takePortalTarget('letters'), { screen: 'letters', letterId: 'L1' });
  assert.equal(takePortalTarget('letters'), null);
});
