// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import test from 'node:test';

import { isClientMessage } from './protocol.js';

test('create_thread frames require an explicit non-empty roster', () => {
  assert.equal(isClientMessage({ type: 'create_thread', name: 'Missing', threadType: 'named' }), false);
  assert.equal(isClientMessage({ type: 'create_thread', name: 'Empty', threadType: 'named', companionIds: [] }), false);
  assert.equal(
    isClientMessage({ type: 'create_thread', name: 'Solo', threadType: 'named', companionIds: ['solo'] }),
    true,
  );
});
