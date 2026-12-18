// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const route = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'discord-routes.ts'), 'utf-8');

test('the Discord switch and status read the key from Secrets, like the gateway does', () => {
  assert.doesNotMatch(route, /process\.env\.DISCORD_BOT_TOKEN/);
  assert.equal(route.match(/getSecret\('discord_bot_token'\)/g)?.length, 2);
});
