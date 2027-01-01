// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTINUATION_IDLE_MS,
  LINE_WAIT_MS,
  MISSES_ALLOWED,
  QUIET_LIMIT_MS,
  QUIET_WINDOW_MS,
  REPLY_SETTLE_MS,
  REPLY_WAIT_MS,
  callBlock,
  canPauseWait,
  keepsListening,
  nextReplyPart,
  quietWindow,
  replyWait,
  turnLostToDrop,
  waitNote,
  worthAskingAgain,
} from './call-line.js';

const clear = { connectionState: 'connected', presence: 'dormant', streamingMessageId: null };

test('a clear line opens the microphone', () => {
  assert.equal(callBlock(clear), null);
});

test('a dropped line and a reply in progress both wait, line first', () => {
  assert.equal(callBlock({ ...clear, connectionState: 'reconnecting' }), 'reconnecting');
  assert.equal(callBlock({ ...clear, presence: 'active' }), 'busy');
  assert.equal(callBlock({ ...clear, presence: 'waking' }), 'busy');
  assert.equal(callBlock({ ...clear, streamingMessageId: 'm1' }), 'busy');
  assert.equal(callBlock({ connectionState: 'disconnected', presence: 'active', streamingMessageId: 'm1' }), 'reconnecting');
});

test('a drop loses a turn that is being heard or transcribed, and nothing else', () => {
  for (const phase of ['listening', 'hearing', 'transcribing']) {
    assert.equal(turnLostToDrop(phase, 'reconnecting'), true);
    assert.equal(turnLostToDrop(phase, 'connected'), false);
  }
  for (const phase of ['starting', 'ready', 'thinking', 'synthesizing', 'speaking', 'error']) {
    assert.equal(turnLostToDrop(phase, 'disconnected'), false);
  }
});

test('a lost turn says so', () => {
  assert.match(waitNote('reconnecting', true), /lost/);
  assert.notEqual(waitNote('busy'), waitNote('reconnecting'));
});

test('a reply is over the moment nobody is writing, unless the line dropped on the way', () => {
  assert.deepEqual(replyWait(clear, { started: true, blinked: false }), { afterMs: 0, then: 'listen' });
  assert.deepEqual(replyWait(clear, { started: true, blinked: true }), { afterMs: REPLY_SETTLE_MS, then: 'listen' });
});

test('a reply is never over while the line is down', () => {
  for (const started of [true, false]) {
    const wait = replyWait({ ...clear, connectionState: 'reconnecting' }, { started, blinked: true });
    assert.equal(wait?.then, 'ask');
    assert.equal(wait?.afterMs, LINE_WAIT_MS);
    assert.match(wait?.note ?? '', /reconnecting/);
  }
});

test('a reply being written has no limit until some of it has been spoken', () => {
  const busy = { ...clear, presence: 'active' };
  assert.equal(replyWait(busy, { started: false, blinked: false }), null);
  assert.equal(replyWait({ ...clear, streamingMessageId: 'm1' }, { started: false, blinked: true }), null);
  assert.deepEqual(replyWait(busy, { started: true, blinked: false }), { afterMs: CONTINUATION_IDLE_MS, then: 'listen' });
});

test('a turn nobody answers says so and asks for a tap', () => {
  const wait = replyWait(clear, { started: false, blinked: false });
  assert.equal(wait?.then, 'ask');
  assert.equal(wait?.afterMs, REPLY_WAIT_MS);
  assert.match(wait?.note ?? '', /No reply/);
});

test('the microphone button stops a wait, and nothing else that is busy', () => {
  assert.equal(canPauseWait('thinking', false), true);
  assert.equal(canPauseWait('starting', true), true);
  assert.equal(canPauseWait('starting', false), false);
  for (const phase of ['ready', 'listening', 'hearing', 'transcribing', 'synthesizing', 'speaking', 'error']) {
    assert.equal(canPauseWait(phase, true), false);
  }
});

test('the next piece of a reply is the earliest one not spoken yet, in this room', () => {
  const say = (sequence: number, extra = {}) => ({ thread_id: 't', role: 'companion', sequence, ...extra });
  const messages = [say(9), say(7), say(5), say(6, { deleted_at: 'x' }), say(4, { role: 'user' }), say(6, { thread_id: 'other' })];
  assert.equal(nextReplyPart(messages, 't', 4)?.sequence, 5);
  assert.equal(nextReplyPart(messages, 't', 5)?.sequence, 7);
  assert.equal(nextReplyPart(messages, 't', 9), undefined);
});

test('a call listens on through two quiet minutes, then pauses', () => {
  assert.equal(QUIET_LIMIT_MS, 2 * 60_000);
  assert.equal(keepsListening('quiet', 10_000), true);
  assert.equal(keepsListening('noise', 119_000), true);
  assert.equal(keepsListening('quiet', QUIET_LIMIT_MS), false);
  assert.equal(quietWindow(0), QUIET_WINDOW_MS);
  assert.equal(quietWindow(115_000), 5_000, 'the last stretch ends on time');
});

test('a tap pauses at once, and so does a capture nothing was listening to', () => {
  assert.equal(keepsListening('tap', 0), false);
  assert.equal(keepsListening('limit', 0), false);
});

test('a missed turn is asked for again, a few times in a row', () => {
  const miss = { recordingId: 'r1', error: 'No speech detected' };
  for (let before = 0; before < MISSES_ALLOWED; before++) assert.equal(worthAskingAgain(miss, before), true);
  assert.equal(worthAskingAgain(miss, MISSES_ALLOWED), false);
});

test('what asking again cannot fix stops the first time', () => {
  assert.equal(worthAskingAgain({ error: 'Microphone permission denied' }, 0), false);
  assert.equal(worthAskingAgain({ recordingId: 'r1', error: 'Transcription not configured — set GROQ_API_KEY in .env' }, 0), false);
  assert.equal(worthAskingAgain({ recordingId: 'r1', error: 'Groq Whisper API error 401: invalid_api_key' }, 0), false);
});
