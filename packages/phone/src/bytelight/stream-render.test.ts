// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Smoother long replies (F12): the big App screen must not re-render on every
// streamed token. It only reads whether text has started, which changes twice
// a turn; the text itself is read by StreamingReply and StreamPin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getState, setState } from './store';
import { selectStreamHasText } from './hooks';

test('what App reads changes twice in a 200-token reply, not 200 times', () => {
  const seen: boolean[] = [];
  let last = selectStreamHasText(getState());
  const note = () => {
    const now = selectStreamHasText(getState());
    if (!Object.is(now, last)) seen.push(now);
    last = now;
  };
  setState({ streamingMessageId: 'm1', streamingTokens: '' });
  note();
  let text = '';
  for (let i = 0; i < 200; i++) {
    text += `word${i} `;
    setState({ streamingTokens: text });
    note();
  }
  setState({ streamingMessageId: null, streamingTokens: '' });
  note();
  assert.deepEqual(seen, [true, false]);
});

test('App no longer subscribes to the streamed text itself', () => {
  const app = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8');
  assert.doesNotMatch(app, /useStreaming\(\)/, 'App must not call useStreaming(), which returns every token');
  assert.doesNotMatch(app, /s\.streamingTokens\b(?!\s*!==)/, 'App must not select the token string');
  assert.match(app, /<StreamPin\b/, 'StreamPin keeps the chat pinned while text streams');
});

test('StreamPin is the piece that listens to each token', () => {
  const pin = readFileSync(fileURLToPath(new URL('../components/StreamPin.tsx', import.meta.url)), 'utf8');
  assert.match(pin, /s\.streamingTokens/);
  assert.match(pin, /\[tokens\]/);
});
