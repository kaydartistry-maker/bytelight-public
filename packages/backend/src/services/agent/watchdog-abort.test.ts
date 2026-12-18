// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * A watchdog abort never reads as her stop (Dec 17: the 5-minute clock aborted
 * a healthy turn and the log said "Generation stopped by user").
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abortForWatchdog, abortCause, isWatchdogAbort } from './watchdog-abort.js';

test('a watchdog abort is marked on the signal and reads as a timeout', () => {
  const c = new AbortController();
  abortForWatchdog(c);
  assert.equal(c.signal.aborted, true);
  assert.equal(isWatchdogAbort(c.signal), true);
  assert.equal(abortCause(false, c.signal), 'timeout', 'even when the turn-local flag was never set');
});

test('the abort keeps its plain AbortError shape for every existing check', () => {
  const c = new AbortController();
  abortForWatchdog(c);
  assert.equal((c.signal.reason as Error).name, 'AbortError');
});

test('her stop is a stop', () => {
  const c = new AbortController();
  c.abort();
  assert.equal(isWatchdogAbort(c.signal), false);
  assert.equal(abortCause(false, c.signal), 'user');
});

test('a watchdog firing after she already stopped does not relabel her stop', () => {
  const c = new AbortController();
  c.abort();
  abortForWatchdog(c);
  assert.equal(abortCause(false, c.signal), 'user');
});

test('the 20-minute cap (turn-local flag) still reads as a timeout', () => {
  assert.equal(abortCause(true, undefined), 'timeout');
  assert.equal(abortCause(false, undefined), 'user');
});
