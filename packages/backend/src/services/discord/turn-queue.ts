// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// One turn at a time per person per room, and what they say meanwhile.
//
// While one person's batch in a room is being answered, what they send next
// used to be dropped ("Already processing, skipping"). That lost a photo
// posted a moment after a line of text (Dec 3). Now everything they send
// meanwhile waits, and when the turn ends it is merged into ONE batch: one
// more turn, never a queue of them. Anything that waited longer than the
// deferred queue's max age is dropped, and a merged batch from someone other
// than the owner goes through the same owner-active hold the deferred queue
// keeps (the gateway decides; this only asks).

import type { MessageBatch } from './types.js';

export interface TurnQueueDeps<B> {
  /** Answer a batch (the gateway's _processBatch). */
  run: (batch: B) => Promise<void>;
  /** True when this batch must wait for the owner to go idle (owner-active hold). */
  shouldHold: (batch: B) => boolean;
  /** Put a batch on the deferred queue, keeping when it was first queued. */
  hold: (batch: B, queuedAt: number) => void;
  /** The deferred queue's max age (getDiscordConfig().deferMaxAgeMs). */
  maxAgeMs: () => number;
  /** Merge waiting batches, oldest first, into one. */
  merge: (batches: B[]) => B;
  now?: () => number;
  log?: (line: string) => void;
}

interface Waiting<B> { batch: B; queuedAt: number }

/** Most batches kept waiting for one person: they all merge into one turn, so this only bounds memory. */
const MAX_WAITING_PER_KEY = 20;

export class PersonTurnQueue<B> {
  private running = new Set<string>();
  private waiting = new Map<string, Array<Waiting<B>>>();
  private readonly now: () => number;
  private readonly log: (line: string) => void;

  constructor(private readonly deps: TurnQueueDeps<B>) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? ((line) => console.log(line));
  }

  /**
   * True when `key` may start now (it is then marked running). Otherwise the
   * batch waits for the turn in progress and false comes back.
   */
  tryStart(key: string, batch: B): boolean {
    if (!this.running.has(key)) {
      this.running.add(key);
      return true;
    }
    const list = this.fresh(this.waiting.get(key) ?? []);
    list.push({ batch, queuedAt: this.now() });
    while (list.length > MAX_WAITING_PER_KEY) list.shift();
    this.waiting.set(key, list);
    this.log(`[Discord] Already answering ${key}; this waits and joins the next turn (${list.length} waiting)`);
    return false;
  }

  /**
   * The turn for `key` is over. Whatever waited (and is not too old) becomes
   * one batch: held for the owner, or answered now.
   */
  finish(key: string): void {
    this.running.delete(key);
    const list = this.fresh(this.waiting.get(key) ?? []);
    this.waiting.delete(key);
    if (list.length === 0) return;
    const merged = list.length === 1 ? list[0].batch : this.deps.merge(list.map((w) => w.batch));
    const queuedAt = list[0].queuedAt;
    if (this.deps.shouldHold(merged)) {
      this.log(`[Discord] ${list.length} waiting from ${key} held for the owner`);
      this.deps.hold(merged, queuedAt);
      return;
    }
    void this.deps.run(merged).catch((err) => console.error('[Discord] Waiting batch error:', err));
  }

  /** How many batches wait for `key` (tests and stats). */
  waitingFor(key: string): number {
    return this.waiting.get(key)?.length ?? 0;
  }

  isRunning(key: string): boolean {
    return this.running.has(key);
  }

  clear(): void {
    this.running.clear();
    this.waiting.clear();
  }

  private fresh(list: Array<Waiting<B>>): Array<Waiting<B>> {
    const maxAge = this.deps.maxAgeMs();
    const now = this.now();
    const kept = list.filter((w) => now - w.queuedAt <= maxAge);
    if (kept.length < list.length) this.log(`[Discord] Dropped ${list.length - kept.length} waiting batch(es) past the max age`);
    return kept;
  }
}

/**
 * Several batches from one person in one room, oldest first, as one: every
 * message in order, the text joined the way the debouncer joins it, the
 * first message of the oldest and the last of the newest. History is left
 * off: the turn fetches it fresh.
 */
export function mergeBatches(batches: readonly MessageBatch[]): MessageBatch {
  if (batches.length === 0) throw new Error('nothing to merge');
  const first = batches[0];
  const last = batches[batches.length - 1];
  return {
    messages: batches.flatMap((b) => b.messages),
    channelId: first.channelId,
    parentChannelId: first.parentChannelId,
    userId: first.userId,
    guildId: first.guildId,
    combinedContent: batches.map((b) => b.combinedContent).filter(Boolean).join('\n'),
    firstMessage: first.firstMessage,
    lastMessage: last.lastMessage,
  };
}
