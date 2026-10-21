import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MessageBatch } from './types.js';

const tmpRoot = mkdtempSync(join(tmpdir(), 'discord-preflight-batch-test-'));
const dbPath = join(tmpRoot, 'test.db');

const { initDb, setConfig } = await import('../db.js');
const { loadConfig } = await import('../../config.js');
const { saveRules } = await import('./rules.js');
const { preflight } = await import('./preflight.js');
const { PairingService } = await import('./pairing.js');

const GUILD = 'guild-id';
const CHANNEL = 'channel-id';
const BOT_ID = 'bot-user-id';
const USER_ID = 'human-user-id';

function fakeMessage(opts: { mentionsBot?: boolean; repliesToBot?: boolean } = {}): any {
  return {
    author: { bot: false, id: USER_ID, username: 'tester' },
    client: { user: { id: BOT_ID } },
    guild: null,
    reference: opts.repliesToBot ? { messageId: 'bot-message-id' } : null,
    mentions: {
      users: { has: (id: string) => Boolean(opts.mentionsBot && id === BOT_ID) },
      roles: { size: 0 },
      repliedUser: opts.repliesToBot ? { id: BOT_ID } : null,
    },
  };
}

function makeBatch(messages: any[]): MessageBatch {
  return {
    messages,
    channelId: CHANNEL,
    parentChannelId: null,
    userId: USER_ID,
    guildId: GUILD,
    combinedContent: 'first\nsecond',
    firstMessage: messages[0],
    lastMessage: messages[messages.length - 1],
  };
}

before(() => {
  loadConfig();
  initDb(dbPath);
  setConfig('discord.allowedGuilds', GUILD);
});

after(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
});

describe('preflight batch summons', () => {
  it('accepts a mention-required batch when a later message mentions the bot', async () => {
    saveRules({
      servers: { [GUILD]: { id: GUILD, name: 'Test', context: '', requireMention: true } },
      channels: {},
      users: {},
    });

    const result = await preflight(
      makeBatch([fakeMessage(), fakeMessage({ mentionsBot: true })]),
      new PairingService(),
    );

    assert.deepEqual(result, { allowed: true, reason: 'Guild message approved' });
  });

  it('does not treat a later direct reply as a mention-required admission', async () => {
    saveRules({
      servers: { [GUILD]: { id: GUILD, name: 'Test', context: '', requireMention: true } },
      channels: {},
      users: {},
    });

    const result = await preflight(
      makeBatch([fakeMessage(), fakeMessage({ repliesToBot: true })]),
      new PairingService(),
    );

    assert.deepEqual(result, { allowed: false, reason: 'Mention required in this channel' });
  });
});
