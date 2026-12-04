// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The per-person turn queue (turn-queue.ts), run for real: what someone
// sends while their last batch is being answered merges into ONE next turn,
// old waiting batches are dropped, and someone else's merged batch waits for
// the owner the way the deferred queue does.
//
// Run with: npx tsx --test src/services/discord/turn-queue.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PersonTurnQueue, mergeBatches } from './turn-queue.js';
import type { MessageBatch } from './types.js';

function batch(userId: string, ...lines: string[]): MessageBatch {
  const messages = lines.map((line, i) => ({ id: `${userId}-${line}-${i}`, content: line }) as any);
  return {
    messages,
    channelId: 'room',
    userId,
    guildId: 'g',
    combinedContent: lines.join('\n'),
    firstMessage: messages[0],
    lastMessage: messages[messages.length - 1],
  };
}

/** A queue whose turns stay open until the test ends them. */
function harness(opts: { ownerActive?: boolean; maxAgeMs?: number } = {}) {
  let clock = 1_000_000;
  const ran: MessageBatch[] = [];
  const held: Array<{ batch: MessageBatch; queuedAt: number }> = [];
  const queue: PersonTurnQueue<MessageBatch> = new PersonTurnQueue<MessageBatch>({
    run: async (b) => {
      // What _processBatch does first.
      if (!queue.tryStart(`room:${b.userId}`, b)) return;
      ran.push(b);
    },
    shouldHold: (b) => b.userId !== 'owner' && (opts.ownerActive ?? false),
    hold: (b, queuedAt) => held.push({ batch: b, queuedAt }),
    maxAgeMs: () => opts.maxAgeMs ?? 60_000,
    merge: mergeBatches,
    now: () => clock,
    log: () => {},
  });
  return {
    queue,
    ran,
    held,
    tick: (ms: number) => { clock += ms; },
    flush: () => new Promise((r) => setImmediate(r)),
  };
}

describe('one turn at a time per person', () => {
  it('everything sent mid-turn becomes one next turn, in order, newest last', async () => {
    const h = harness();
    const first = batch('friend', 'hi');
    assert.equal(h.queue.tryStart('room:friend', first), true);
    for (const line of ['look', 'at', 'this photo']) {
      assert.equal(h.queue.tryStart('room:friend', batch('friend', line)), false);
    }
    assert.equal(h.queue.waitingFor('room:friend'), 3);

    h.queue.finish('room:friend');
    await h.flush();

    assert.equal(h.ran.length, 1, 'one merged turn, not three');
    const merged = h.ran[0];
    assert.equal(merged.combinedContent, 'look\nat\nthis photo');
    assert.deepEqual(merged.messages.map((m: any) => m.content), ['look', 'at', 'this photo']);
    assert.equal((merged.firstMessage as any).content, 'look');
    assert.equal((merged.lastMessage as any).content, 'this photo');
    assert.equal(h.queue.isRunning('room:friend'), true, 'the merged turn is now the running one');
    h.queue.finish('room:friend');
    await h.flush();
    assert.equal(h.ran.length, 1, 'nothing more waited');
  });

  it('other people are not held up by one person\'s turn', () => {
    const h = harness();
    assert.equal(h.queue.tryStart('room:friend', batch('friend', 'hi')), true);
    assert.equal(h.queue.tryStart('room:other', batch('other', 'yo')), true);
  });

  it('a batch that waited past the max age is dropped; fresh ones still run', async () => {
    const h = harness({ maxAgeMs: 60_000 });
    h.queue.tryStart('room:friend', batch('friend', 'hi'));
    h.queue.tryStart('room:friend', batch('friend', 'stale'));
    h.tick(61_000);
    h.queue.tryStart('room:friend', batch('friend', 'fresh'));
    h.queue.finish('room:friend');
    await h.flush();
    assert.equal(h.ran.length, 1);
    assert.equal(h.ran[0].combinedContent, 'fresh');
  });

  it('if everything waiting is too old, nothing runs', async () => {
    const h = harness({ maxAgeMs: 60_000 });
    h.queue.tryStart('room:friend', batch('friend', 'hi'));
    h.queue.tryStart('room:friend', batch('friend', 'stale'));
    h.tick(61_000);
    h.queue.finish('room:friend');
    await h.flush();
    assert.equal(h.ran.length, 0);
    assert.equal(h.held.length, 0);
  });

  it('someone else\'s merged batch waits for the owner, keeping when it first queued', async () => {
    const h = harness({ ownerActive: true });
    h.queue.tryStart('room:friend', batch('friend', 'hi'));
    h.queue.tryStart('room:friend', batch('friend', 'one'));
    h.tick(5_000);
    h.queue.tryStart('room:friend', batch('friend', 'two'));
    h.queue.finish('room:friend');
    await h.flush();
    assert.equal(h.ran.length, 0);
    assert.equal(h.held.length, 1);
    assert.equal(h.held[0].batch.combinedContent, 'one\ntwo');
    assert.equal(h.held[0].queuedAt, 1_000_000);
  });

  it('the owner\'s own waiting batch is never held', async () => {
    const h = harness({ ownerActive: true });
    h.queue.tryStart('room:owner', batch('owner', 'hi'));
    h.queue.tryStart('room:owner', batch('owner', 'and this'));
    h.queue.finish('room:owner');
    await h.flush();
    assert.equal(h.held.length, 0);
    assert.equal(h.ran.length, 1);
  });

  it('clear() forgets everything', () => {
    const h = harness();
    h.queue.tryStart('room:friend', batch('friend', 'hi'));
    h.queue.tryStart('room:friend', batch('friend', 'more'));
    h.queue.clear();
    assert.equal(h.queue.waitingFor('room:friend'), 0);
    assert.equal(h.queue.isRunning('room:friend'), false);
  });
});

describe('mergeBatches', () => {
  it('drops history: the merged turn fetches its own', () => {
    const a = { ...batch('friend', 'one'), channelHistory: 'old', channelHistoryMessages: [] };
    const merged = mergeBatches([a, batch('friend', 'two')]);
    assert.equal(merged.channelHistory, undefined);
    assert.equal(merged.channelHistoryMessages, undefined);
  });
});
