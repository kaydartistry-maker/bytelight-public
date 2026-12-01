// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import assert from 'node:assert/strict';
import test from 'node:test';
import { outputFromResponse } from './gif-domain';

test('GIF output keeps the server artifact identity', () => {
  assert.deepEqual(outputFromResponse('session-1', { filename: 'result.gif', url: '/api/gif/file/session-1/result.gif' }), {
    kind: 'available',
    artifact: { sessionId: 'session-1', filename: 'result.gif', url: '/api/gif/file/session-1/result.gif' },
    keep: { kind: 'idle' },
  });
});
