// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A trust level the owner set on the Discord tab lets that person through the
// door, without also adding them to the allowlist (a friend was turned away
// with "Guild not on allowlist" although their rule said Full).
//
// Run with: npx tsx --test packages/backend/src/services/discord/preflight.rule-door.test.ts

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import type { MessageBatch } from './types.js';

const tmpRoot = mkdtempSync(join(tmpdir(), 'discord-rule-door-test-'));
const yamlPath = join(tmpRoot, 'bytelight.yaml');
writeFileSync(yamlPath, 'identity:\n  companion_name: Companion\n  user_name: Sam\n  timezone: UTC\n', 'utf-8');
const { loadConfig } = await import('../../config.js');
loadConfig(yamlPath);
const { initDb } = await import('../db.js');
const { saveRules } = await import('./rules.js');
const { preflight, ruleOpensDoor } = await import('./preflight.js');
const { PairingService } = await import('./pairing.js');

const GUILD = 'friend-guild-not-allowlisted';
const CHANNEL = 'room';
const BOT_ID = 'bot-user-id';
const USER_ID = 'friend-user-id';

function batch(): MessageBatch {
  const msg: any = {
    author: { bot: false, id: USER_ID, username: 'friend' },
    client: { user: { id: BOT_ID } },
    guild: null,
    mentions: { users: { has: (id: string) => id === BOT_ID }, roles: { size: 0 } },
  };
  return { messages: [msg], channelId: CHANNEL, parentChannelId: null, userId: USER_ID, guildId: GUILD, combinedContent: 'hi', firstMessage: msg, lastMessage: msg };
}

function rulesWith(user: Record<string, unknown> | null) {
  saveRules({
    servers: { [GUILD]: { id: GUILD, name: 'S', context: '', gateMode: 'open' } as any },
    channels: {},
    users: user ? { [USER_ID]: { id: USER_ID, name: 'Friend', ...user } as any } : {},
  });
}

before(() => initDb(join(tmpRoot, 'test.db')));
after(() => rmSync(tmpRoot, { recursive: true, force: true }));

describe('ruleOpensDoor', () => {
  it('a rule the owner saved opens it; auto, blocked and none do not', () => {
    assert.equal(ruleOpensDoor({ trustLevel: 'full' }), true);
    assert.equal(ruleOpensDoor({ trustLevel: 'limited' }), true);
    assert.equal(ruleOpensDoor({ trustLevel: 'standard', auto: true }), false);
    assert.equal(ruleOpensDoor({ trustLevel: 'blocked' }), false);
    assert.equal(ruleOpensDoor(undefined), false);
  });
});

describe('preflight: trust on the tab is a key to the door', () => {
  it('nobody set: a stranger in a server off the allowlist is still turned away', async () => {
    rulesWith(null);
    const r = await preflight(batch(), new PairingService());
    assert.equal(r.allowed, false);
    assert.equal(r.reason, 'Guild not on allowlist');
  });

  it('a house-added (auto) rule does not open it', async () => {
    rulesWith({ trustLevel: 'standard', auto: true });
    const r = await preflight(batch(), new PairingService());
    assert.equal(r.allowed, false);
    assert.equal(r.reason, 'Guild not on allowlist');
  });

  it('a Blocked rule does not open it', async () => {
    rulesWith({ trustLevel: 'blocked' });
    const r = await preflight(batch(), new PairingService());
    assert.equal(r.allowed, false);
  });

  it('a rule blocking this very server still wins', async () => {
    rulesWith({ trustLevel: 'full', blockedServers: [GUILD] });
    const r = await preflight(batch(), new PairingService());
    assert.equal(r.allowed, false);
    assert.equal(r.reason, 'User not allowed in this server by rules');
  });

  it('a rule the owner saved gets the person past the allowlist', async () => {
    rulesWith({ trustLevel: 'full', allowedServers: [GUILD] });
    const r = await preflight(batch(), new PairingService());
    assert.notEqual(r.reason, 'Guild not on allowlist');
    assert.notEqual(r.reason, 'User not allowed in this server by rules');
  });
});
