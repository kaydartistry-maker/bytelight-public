// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
(globalThis as { document?: unknown }).document = { cookie: '' };
const { restWords } = await import('./OldWindowsImport');

test('an import says what it kept beside the chat, and what it left out and why', () => {
  assert.equal(restWords({ chats: 1, dropped: 0 }), 'Nothing was left out.');
  assert.equal(
    restWords({ chats: 2, dropped: 0, earlier: 3, silent: 1, behind: 2, empty: 1 }),
    '3 messages are earlier versions, kept beside the chat and marked. Left out: 1 picture or sound with no words, 2 behind-the-scenes steps, 1 empty chat.',
  );
  assert.equal(restWords({ chats: 1, dropped: 2 }), 'Left out: 2 abandoned drafts.');
});
