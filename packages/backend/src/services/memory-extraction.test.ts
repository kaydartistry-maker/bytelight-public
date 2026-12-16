// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
// Modified by ByteLight.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildConversationBatch, extractWithModelFallback, isCodexModelRejection } from './memory-extraction.js';

function message(sequence: number, content: string) {
  return {
    sequence,
    role: sequence % 2 ? 'user' : 'companion',
    content,
    created_at: '2026-07-16T00:00:00.000Z',
  };
}

test('Archivist batches an oversized backlog from the oldest edge', () => {
  const pending = Array.from({ length: 20 }, (_, i) => message(i + 101, `message-${i + 101}-` + 'x'.repeat(400)));
  const batch = buildConversationBatch(pending, 'the operator', 'America/New_York', 2_400);

  assert.ok(batch);
  assert.equal(batch.messages[0].sequence, 101);
  assert.ok(batch.maxSequence < 120);
  assert.match(batch.text, /message-101/);
  assert.doesNotMatch(batch.text, /message-120/);
});

test('Archivist cursor target is the last message actually included', () => {
  const pending = [message(10, 'a'.repeat(1_600)), message(11, 'b'.repeat(1_600)), message(12, 'c')];
  const batch = buildConversationBatch(pending, 'the operator', 'America/New_York', 2_100);

  assert.ok(batch);
  assert.deepEqual(batch.messages.map((m) => m.sequence), [10]);
  assert.equal(batch.maxSequence, 10);
});

// Found Oct 22 2026: Discord rows from anybody but the owner are stored with
// role 'system', and the Archivist was shown every one of them as 'System:'
// with no name, so a guest's words reached the memory writer wearing the most
// trusted label in its prompt. A guest now reads as who they are, marked as
// not the owner; a real system row still reads as System.
test('Archivist names a Discord guest instead of calling them System', () => {
  const guest = {
    sequence: 1,
    role: 'system',
    content: 'meter the exit, not the rooms',
    created_at: '2026-10-22T00:00:00.000Z',
    metadata: JSON.stringify({ discordUserId: '42', discordUsername: 'pat', discordDisplayName: 'Pat' }),
  };
  const house = {
    sequence: 2,
    role: 'system',
    content: 'a bell rang',
    created_at: '2026-10-22T00:00:00.000Z',
    metadata: null,
  };
  const batch = buildConversationBatch([guest, house], 'the operator', 'America/New_York');

  assert.ok(batch);
  assert.match(batch.text, /Pat \(a guest, not the operator\): \[a guest spoke here/);
  assert.doesNotMatch(batch.text, /meter the exit/, "a guest's words never reach the memory writer");
  assert.match(batch.text, /System: a bell rang/);
});

// Found Dec 3 2026: an Archivist pinned to a Codex model kept asking for that
// exact model, and when Codex refused it the sweep just failed, every time,
// until somebody changed the setting. A refused model now gets one retry on
// the house's own engine, and the run says which engine really did the work.
const REFUSED = 'codex extraction failed: The \'gpt-5.6-sol\' model is not supported when using Codex with a ChatGPT account.';

test('a refused Codex model is recognised, and other Codex trouble is not', () => {
  assert.equal(isCodexModelRejection(REFUSED), true);
  assert.equal(isCodexModelRejection('codex extraction failed: model_not_found'), true);
  assert.equal(isCodexModelRejection('codex extraction failed: The model `gpt-9` does not exist'), true);
  assert.equal(isCodexModelRejection('codex extraction failed: rate limit reached, try again later'), false);
  assert.equal(isCodexModelRejection('archivist provider is codex but the Codex lane is unavailable — check the Codex sign-in'), false);
  assert.equal(isCodexModelRejection('codex extraction failed: socket hang up'), false);
});

test('Archivist retries once on the house engine when Codex refuses its saved model', async () => {
  const calls: string[] = [];
  const result = await extractWithModelFallback({
    saved: { provider: 'codex', model: 'gpt-5.6-sol', source: 'override' },
    house: () => ({ provider: 'sdk', model: 'haiku' }),
    run: async (engine) => {
      calls.push(`${engine.provider}/${engine.model}`);
      if (engine.provider === 'codex') throw new Error(REFUSED);
      return '[]';
    },
  });

  assert.deepEqual(calls, ['codex/gpt-5.6-sol', 'sdk/haiku']);
  assert.equal(result.raw, '[]');
  assert.deepEqual(result.ranOn, { provider: 'sdk', model: 'haiku' });
  assert.ok(result.fallback);
  assert.equal(result.fallback.from, 'codex/gpt-5.6-sol');
  assert.equal(result.fallback.to, 'sdk/haiku');
  assert.match(result.fallback.reason, /not supported/);
});

test('Archivist does not fall back when the saved model works', async () => {
  const calls: string[] = [];
  const result = await extractWithModelFallback({
    saved: { provider: 'codex', model: 'gpt-5.6-sol', source: 'override' },
    house: () => { throw new Error('the house engine must not be asked'); },
    run: async (engine) => { calls.push(`${engine.provider}/${engine.model}`); return '[]'; },
  });

  assert.deepEqual(calls, ['codex/gpt-5.6-sol']);
  assert.equal(result.fallback, null);
  assert.deepEqual(result.ranOn, { provider: 'codex', model: 'gpt-5.6-sol' });
});

test('Archivist does not fall back on Codex trouble that is not a refused model', async () => {
  const calls: string[] = [];
  await assert.rejects(
    extractWithModelFallback({
      saved: { provider: 'codex', model: 'gpt-5.6-sol', source: 'override' },
      house: () => ({ provider: 'sdk', model: 'haiku' }),
      run: async (engine) => {
        calls.push(`${engine.provider}/${engine.model}`);
        throw new Error('codex extraction failed: rate limit reached, try again later');
      },
    }),
    /rate limit/,
  );
  assert.deepEqual(calls, ['codex/gpt-5.6-sol'], 'one try, no second engine');
});

test('Archivist has nowhere to fall back when the house runs the same refused model', async () => {
  const calls: string[] = [];
  await assert.rejects(
    extractWithModelFallback({
      saved: { provider: 'codex', model: 'gpt-5.6-sol', source: 'house' },
      house: () => ({ provider: 'codex', model: 'gpt-5.6-sol' }),
      run: async (engine) => { calls.push(`${engine.provider}/${engine.model}`); throw new Error(REFUSED); },
    }),
    /not supported/,
  );
  assert.deepEqual(calls, ['codex/gpt-5.6-sol'], 'never asks the same refused model twice');
});

test('when the fallback engine fails too, the error names both', async () => {
  await assert.rejects(
    extractWithModelFallback({
      saved: { provider: 'codex', model: 'gpt-5.6-sol', source: 'override' },
      house: () => ({ provider: 'sdk', model: 'haiku' }),
      run: async (engine) => {
        if (engine.provider === 'codex') throw new Error(REFUSED);
        throw new Error('claude login expired');
      },
    }),
    (err: Error) => /codex\/gpt-5\.6-sol/.test(err.message) && /sdk\/haiku/.test(err.message) && /claude login expired/.test(err.message),
  );
});
