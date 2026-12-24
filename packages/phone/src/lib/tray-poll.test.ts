// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { trayPollDelay } from './tray-poll.js';

test('2 s on screen, no check while hidden', () => {
  assert.equal(trayPollDelay(false), 2000);
  assert.equal(trayPollDelay(true), null);
});

test('the tray uses it, checks again when the app comes back, and cleans up its listener', () => {
  const src = readFileSync(fileURLToPath(new URL('../components/StudioJobTray.tsx', import.meta.url)), 'utf8');
  assert.match(src, /trayPollDelay\(document\.hidden\)/);
  assert.match(src, /addEventListener\('visibilitychange', onVisible\)/);
  assert.match(src, /removeEventListener\('visibilitychange', onVisible\)/);
  assert.doesNotMatch(src, /finally \{ if \(alive\) timer = window\.setTimeout\(poll, 2000\); \}/);
});
