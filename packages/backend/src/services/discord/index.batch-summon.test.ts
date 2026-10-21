import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MessageBatch } from './types.js';

const tmpRoot = mkdtempSync(join(tmpdir(), 'discord-index-batch-test-'));
const dbPath = join(tmpRoot, 'test.db');

const { initDb, setConfig } = await import('../db.js');
const { loadConfig } = await import('../../config.js');
const { saveRules } = await import('./rules.js');
const judge = await import('./judge.js');
const { DiscordService } = await import('./index.js');

const GUILD = 'guild-id';
const CHANNEL = 'channel-id';
const BOT_ID = 'bot-user-id';
const USER_ID = 'human-user-id';

function fakeMessage(opts: { mentionsBot?: boolean; repliesToBot?: boolean; id: string }): any {
  return {
    id: opts.id,
    author: {
      bot: false,
      id: USER_ID,
      username: 'tester',
      displayName: 'Tester',
    },
    client: { user: { id: BOT_ID } },
    guild: null,
    member: null,
    channel: {},
    channelId: CHANNEL,
    guildId: GUILD,
    reference: opts.repliesToBot ? { messageId: 'bot-message-id' } : null,
    mentions: {
      users: { has: (id: string) => Boolean(opts.mentionsBot && id === BOT_ID) },
      roles: { size: 0 },
      repliedUser: opts.repliesToBot ? { id: BOT_ID } : null,
    },
    stickers: new Map(),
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

function rejectingJudge() {
  return () => (async function* () {
    yield { type: 'assistant', message: { content: [{ type: 'text', text: 'no: not addressed' }] } };
  })();
}

before(() => {
  loadConfig();
  initDb(dbPath);
  setConfig('discord.allowedGuilds', GUILD);
  saveRules({
    servers: { [GUILD]: { id: GUILD, name: 'Test', context: '' } },
    channels: { [CHANNEL]: { id: CHANNEL, name: 'general', serverId: GUILD, alwaysListen: true } },
    users: {},
  });
});

after(() => {
  judge._resetForTests();
  rmSync(tmpRoot, { recursive: true, force: true });
});

beforeEach(() => {
  judge._resetForTests();
  judge.__TEST_PROVIDERS__.query = rejectingJudge() as never;
});

describe('DiscordService batch summons', () => {
  for (const [label, later] of [
    ['mention', { mentionsBot: true }],
    ['direct reply', { repliesToBot: true }],
  ] as const) {
    it(`bypasses the listen-mode judge for a later ${label}`, async () => {
      let agentCalls = 0;
      const service = new DiscordService(
        {
          async processMessage() {
            agentCalls += 1;
            return '[No response]';
          },
        } as any,
        {
          broadcast() {},
          touchUserActivity() {},
          minutesSinceLastUserWebActivity() { return Number.POSITIVE_INFINITY; },
        } as any,
      );

      const messages = [
        fakeMessage({ id: `${label}-first` }),
        fakeMessage({ id: `${label}-last`, ...later }),
      ];

      await (service as any)._processBatch(makeBatch(messages));

      assert.equal(agentCalls, 1);
    });
  }

  it('keeps an unsummoned batch behind the rejecting judge', async () => {
    let agentCalls = 0;
    const service = new DiscordService(
      {
        async processMessage() {
          agentCalls += 1;
          return '[No response]';
        },
      } as any,
      {
        broadcast() {},
        touchUserActivity() {},
        minutesSinceLastUserWebActivity() { return Number.POSITIVE_INFINITY; },
      } as any,
    );

    await (service as any)._processBatch(makeBatch([
      fakeMessage({ id: 'plain-first' }),
      fakeMessage({ id: 'plain-last' }),
    ]));

    assert.equal(agentCalls, 0);
  });
});
