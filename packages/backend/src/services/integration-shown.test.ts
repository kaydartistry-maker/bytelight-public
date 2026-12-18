// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shownEnabled } from './integration-shown.js';

const running = {};

test('a saved choice wins over everything', () => {
  assert.equal(shownEnabled('false', running, true), false);
  assert.equal(shownEnabled('true', null, false), true);
  assert.equal(shownEnabled('1', null, false), true);
});

test('never tapped, but the environment switched it on at boot: shows on', () => {
  // The file says off; boot made the service anyway.
  assert.equal(shownEnabled(null, running, false), true);
});

test('never tapped, and boot left it off: shows off even if the file says on', () => {
  // e.g. enabled in the file but no bot token, so boot made nothing.
  assert.equal(shownEnabled(null, null, true), false);
});

test('a caller that cannot see services keeps the old answer', () => {
  assert.equal(shownEnabled(null, undefined, true), true);
  assert.equal(shownEnabled(null, undefined, false), false);
});

test('the preferences route asks for both switches this way', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const route = readFileSync(join(here, '..', 'routes', 'preferences-routes.ts'), 'utf-8');
  assert.match(route, /shownEnabled\(getConfig\('discord\.enabled'\), req\.app\.locals\.discordService,/);
  assert.match(route, /shownEnabled\(getConfig\('telegram\.enabled'\), req\.app\.locals\.telegramService,/);
});
