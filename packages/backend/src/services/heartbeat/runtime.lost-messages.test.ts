// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Replies that were finished and never delivered (Dec 17).
 *
 * Two of her answers were written in full by the warm session and never
 * reached her. The agent's 5-minute no-activity clock aborted a healthy turn
 * during one long tool call (nothing is forwarded while a single Bash call
 * runs), the runtime read that abort as her own stop, filed the turn as a
 * retraction, and when the real reply landed the live loop set it aside as an
 * orphan.
 *
 * These pin:
 *  - a held turn tells its consumer it is alive (keepalive), so the 5-minute
 *    clock no longer fires on it;
 *  - a watchdog abort keeps the turn owed: its reply is delivered late, in the
 *    thread it was asked in; her own stop is still a retraction;
 *  - the owed list survives a restart.
 *
 * The session is a stand-in put behind the lane key (as in
 * session-replaced-midturn.test.ts), so no CLI is spawned.
 */
import assert from 'node:assert/strict';
import { test, after, beforeEach } from 'node:test';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { AgentRuntimeEvent } from '../runtimes/types.js';

process.env.HEARTBEAT_REPLY_TIMEOUT = '8';
process.env.HEARTBEAT_KEEPALIVE_MS = '50';
process.env.CLAUDE_CLI_HEARTBEAT_ENABLED = 'true';
const {
  InteractiveCliRuntime, __resetLaneStateForTests, __getLaneStateForTests, __setIdleDeliveryForTests,
} = await import('./runtime.js');
const { __setHeartbeatSessionForTests, shutdownAllHeartbeats } = await import('./supervisor.js');
const { abortForWatchdog } = await import('../agent/watchdog-abort.js');

interface InboxLine { turn: string }
const ROOT = join(tmpdir(), `hb-lost-messages-test-${process.pid}`);

/** A warm session stand-in. `onPoll` runs on every live-loop outbox read once
 *  the turn has handed its line over (the turn-start sweep reads first, with
 *  nothing in the inbox yet for the very first turn). */
class Session {
  status = 'running' as const;
  lastError = '';
  dir: string;
  imagesDir: string;
  missedInboundPath: string;
  orphanedRepliesPath: string;
  onIncident: ((text: string) => void) | null = null;
  turnActive = false;
  turnStartedAt = 0;
  turnThreadId: string | null = null;
  currentSessionId: string | null = 'room-1';
  resumedLaunch = false;
  launchGeneration = 1;
  lines: string[] = [];
  inbox: InboxLine[] = [];
  inboxBytes = 0;
  offset = 0;
  polls = 0;
  onPoll: ((s: Session, poll: number) => void) | null = null;
  constructor(name: string) {
    this.dir = join(ROOT, name);
    mkdirSync(join(this.dir, 'io'), { recursive: true });
    this.imagesDir = join(this.dir, 'io', 'images');
    this.missedInboundPath = join(this.dir, 'io', 'missed-inbound.jsonl');
    this.orphanedRepliesPath = join(this.dir, 'io', 'orphaned-replies.jsonl');
  }
  ensure() { return false; }
  async waitForRelaunch() { return true; }
  sideNotesSize() { return 0; }
  sideNotesReadMark() { return ''; }
  readSideNotesFrom() { return { notes: [], newOffset: 0 }; }
  consumeFreshFlag() { return false; }
  outboxSize() { return this.lines.length; }
  activitySize() { return 0; }
  readActivityFrom() { return { lines: [], newOffset: 0 }; }
  busyMtime() { return 0; }
  clearBusy() {}
  requestRestart() {}
  stop() {}
  appendInbox(line: InboxLine) {
    this.inbox.push(line);
    this.inboxBytes += JSON.stringify(line).length + 1;
    this.offset = this.inboxBytes;
  }
  inboxSize() { return this.inboxBytes; }
  inboxOffset() { return this.offset; }
  skippedBacklog() { return null; }
  registerWaitingTurn() {}
  unregisterWaitingTurn() {}
  readOutboxFrom(offset: number) {
    if (this.inbox.length > 0 && this.onPoll) this.onPoll(this, ++this.polls);
    return { lines: this.lines.slice(offset), newOffset: this.lines.length };
  }
  say(turn: string, content: string) { this.lines.push(JSON.stringify({ turn_id: turn, content })); }
  orphans(): any[] {
    if (!existsSync(this.orphanedRepliesPath)) return [];
    return readFileSync(this.orphanedRepliesPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  }
}

const delivered: Array<{ threadId: string; contents: string[] }> = [];

beforeEach(() => {
  __resetLaneStateForTests();
  delivered.length = 0;
  __setIdleDeliveryForTests(async (_key, threadId, deliveries) => {
    delivered.push({ threadId, contents: deliveries.map((d) => d.content) });
  });
});

after(() => {
  __resetLaneStateForTests();
  shutdownAllHeartbeats();
  rmSync(ROOT, { recursive: true, force: true });
});

function turnInput(threadId: string, signal?: AbortSignal, extra: Record<string, unknown> = {}) {
  return {
    thread: { id: threadId },
    tier: 'primary',
    modelRef: { provider: 'claude-cli', model: 'claude-test' },
    platform: 'internal',
    isAutonomous: true,
    orientation: '',
    systemPrompt: '',
    messages: [{ role: 'user', content: 'hello', createdAt: new Date().toISOString() }],
    ...(signal ? { abortSignal: signal } : {}),
    ...extra,
  } as any;
}

async function runOne(key: string, session: Session, threadId: string, signal?: AbortSignal, extra: Record<string, unknown> = {}): Promise<AgentRuntimeEvent[]> {
  __setHeartbeatSessionForTests(key, session as any);
  const runtime = new InteractiveCliRuntime({ sessionKey: key });
  const events: AgentRuntimeEvent[] = [];
  for await (const event of runtime.runTurn(turnInput(threadId, signal, extra))) events.push(event);
  return events;
}
const said = (events: AgentRuntimeEvent[]) =>
  events.filter((e: any) => e.type === 'text_delta').map((e: any) => e.text).join('');
const done = (events: AgentRuntimeEvent[]) => events.find((e) => e.type === 'done') as any;

// ─── A: a held turn says it is alive ───────────────────────────────────────

test('a turn that is still being worked on sends keepalives to its consumer', async () => {
  const session = new Session('keepalive');
  session.onPoll = (s, poll) => { if (poll === 4) s.say(s.inbox[0].turn, 'finished, eventually'); };
  const events = await runOne('keepalive', session, 'thread-a');
  assert.equal(said(events), 'finished, eventually');
  assert.ok(events.filter((e) => e.type === 'keepalive').length >= 1, 'at least one keepalive while it waited');
  assert.equal(done(events)?.finishReason, 'stop');
});

// ─── B: a watchdog abort is not a retraction ───────────────────────────────

/** First turn aborted on its 2nd poll; the second turn is answered on its
 *  2nd poll, and the first turn's real reply lands just before that. */
async function abortThenLateReply(name: string, abort: (c: AbortController) => void, secondThread: string) {
  const session = new Session(name);
  const controller = new AbortController();
  session.onPoll = (_s, poll) => { if (poll === 2) abort(controller); };
  const first = await runOne(name, session, 'thread-asked', controller.signal);
  assert.equal(done(first)?.finishReason, 'aborted');
  const firstTurn = session.inbox[0].turn;

  session.polls = 0;
  session.onPoll = (s, poll) => {
    if (poll === 2) {
      s.say(firstTurn, 'the reply to the aborted turn');
      s.say(s.inbox[1].turn, 'the second answer');
    }
  };
  const second = await runOne(name, session, secondThread);
  await new Promise((r) => setTimeout(r, 20)); // let a fire-and-forget delivery land
  return { session, firstTurn, second };
}

test('a watchdog abort keeps the turn owed: its late reply is delivered, not orphaned', async () => {
  const { session, firstTurn, second } = await abortThenLateReply('watchdog', abortForWatchdog, 'thread-asked');
  assert.match(said(second), /the reply to the aborted turn/);
  assert.match(said(second), /the second answer/);
  assert.equal(session.orphans().length, 0, 'nothing set aside');
  assert.equal(__getLaneStateForTests('watchdog')?.unresolved.includes(firstTurn), false, 'ledger paid');
});

test('her own stop is still a retraction: the late line stays unsaid (orphaned, as before)', async () => {
  const { session, firstTurn, second } = await abortThenLateReply('user-stop', (c) => c.abort(), 'thread-asked');
  assert.equal(said(second), 'the second answer');
  const orphans = session.orphans();
  assert.equal(orphans.length, 1);
  assert.equal(orphans[0].turn_id, firstTurn);
  assert.equal(delivered.length, 0);
});

test('a late reply owed to another thread lands in that thread, not glued into this one', async () => {
  const { session, second } = await abortThenLateReply('other-thread', abortForWatchdog, 'thread-elsewhere');
  assert.equal(said(second), 'the second answer');
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['the reply to the aborted turn'] }]);
  assert.equal(session.orphans().length, 0);
});

test('the idle watcher sends a late reply to the thread its turn was asked in', async () => {
  const { __TEST_INTERNALS__ } = await import('./runtime.js');
  const session = new Session('idle-route');
  const controller = new AbortController();
  session.onPoll = (_s, poll) => { if (poll === 2) abortForWatchdog(controller); };
  await runOne('idle-route', session, 'thread-asked', controller.signal);
  const state = __getLaneStateForTests('idle-route')!;
  state.boundThreadId = 'thread-bound-later';
  session.onPoll = null;
  session.say(session.inbox[0].turn, 'late, between turns');
  __TEST_INTERNALS__.idleWatchTick();
  await state.idleDelivery;
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['late, between turns'] }]);
});

// ─── C: the owed list survives a restart ───────────────────────────────────

test('a restart remembers the owed turn: its reply still lands in the thread it was asked in', async () => {
  const { __TEST_INTERNALS__, resumeOwedHeartbeatLanes, OWED_TURNS_FILE } = await import('./runtime.js');
  const session = new Session('restart');
  const controller = new AbortController();
  session.onPoll = (_s, poll) => { if (poll === 2) abortForWatchdog(controller); };
  await runOne('restart', session, 'thread-asked', controller.signal);
  const owedTurn = session.inbox[0].turn;
  const onDisk = JSON.parse(readFileSync(join(session.dir, 'io', OWED_TURNS_FILE), 'utf8'));
  assert.equal(onDisk.lane_key, 'restart');
  assert.deepEqual(onDisk.turns.map((t: any) => [t.turn_id, t.thread_id]), [[owedTurn, 'thread-asked']]);

  // The backend restarts: every lane forgotten, nothing has spoken yet.
  __resetLaneStateForTests();
  __setIdleDeliveryForTests(async (_key, threadId, deliveries) => {
    delivered.push({ threadId, contents: deliveries.map((d) => d.content) });
  });
  assert.deepEqual(resumeOwedHeartbeatLanes(ROOT), ['restart']);
  const state = __getLaneStateForTests('restart')!;
  assert.deepEqual(state.unresolved, [owedTurn]);
  assert.equal(state.boundThreadId, null, 'no turn has bound a thread yet');

  session.onPoll = null;
  session.say(owedTurn, 'finished after the restart');
  __TEST_INTERNALS__.idleWatchTick();
  await state.idleDelivery;
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['finished after the restart'] }]);
  assert.equal(session.orphans().length, 0);
});

test('a turn in flight when the backend died is owed after the restart, from the offset it had read to', async () => {
  const { writeFileSync } = await import('node:fs');
  const { OWED_TURNS_FILE, __bindLaneForTests } = await import('./runtime.js');
  const session = new Session('in-flight');
  session.lines = ['{"turn_id":"older","content":"already delivered"}'];
  writeFileSync(join(session.dir, 'io', OWED_TURNS_FILE), JSON.stringify({
    lane_key: 'in-flight',
    outbox_offset: 1,
    turns: [
      { turn_id: 'mid-turn', thread_id: 'thread-x', at: new Date().toISOString(), in_flight: true },
      { turn_id: 'ancient', thread_id: 'thread-x', at: new Date(Date.now() - 25 * 3600_000).toISOString() },
    ],
  }));
  // Written while the backend was down.
  session.say('mid-turn', 'the answer that was still being written');
  __setHeartbeatSessionForTests('in-flight', session as any);
  const state = __bindLaneForTests('in-flight', 'thread-x');
  assert.deepEqual(state.unresolved, ['mid-turn'], 'in-flight is owed; the day-old entry aged out');
  assert.equal(state.consumedOffset, 1, 'reads from where it stopped, not the end');
});

test('nothing owed: a restart starts at the outbox end, exactly as before', async () => {
  const { __bindLaneForTests } = await import('./runtime.js');
  const session = new Session('nothing-owed');
  session.lines = ['{"turn_id":"a","content":"old"}', '{"turn_id":"b","content":"old"}'];
  __setHeartbeatSessionForTests('nothing-owed', session as any);
  const state = __bindLaneForTests('nothing-owed', 'thread-x');
  assert.deepEqual(state.unresolved, []);
  assert.equal(state.consumedOffset, 2);
});

// ─── D: the session says when its turn is the house's own ──────────────────

test("the session is marked autonomous only while the house's own turn runs", async () => {
  const session = new Session('autonomous-mark') as any;
  let seen: boolean | undefined;
  session.onPoll = (s: any) => { seen = s.turnAutonomous; s.say(s.inbox[0].turn, 'hi'); };
  await runOne('autonomous-mark', session, 'thread-a');
  assert.equal(seen, true, 'a wake turn is marked while it runs');
  assert.equal(session.turnAutonomous, false, 'and cleared when it ends');
});

// ─── E: a line written after the turn's final line is a follow-up ──────────

/** A turn answered normally, then a second turn during which the session
 *  writes one more line for the first one. */
async function answeredThenFollowup(name: string, secondThread: string, firstExtra: Record<string, unknown> = {}) {
  const session = new Session(name);
  session.onPoll = (s, poll) => { if (poll === 1) s.say(s.inbox[0].turn, 'first answer'); };
  const first = await runOne(name, session, 'thread-asked', undefined, firstExtra);
  assert.equal(said(first), 'first answer');
  const firstTurn = session.inbox[0].turn;
  session.polls = 0;
  session.onPoll = (s, poll) => {
    if (poll === 2) {
      s.say(firstTurn, 'one more thing, for the first turn');
      s.say(s.inbox[1].turn, 'the second answer');
    }
  };
  const second = await runOne(name, session, secondThread);
  await __getLaneStateForTests(name)?.idleDelivery;
  return { session, firstTurn, second };
}

test('a follow-up to a delivered turn lands in that turn\'s thread as its own bubble', async () => {
  const { session, second } = await answeredThenFollowup('followup-other', 'thread-elsewhere');
  assert.equal(said(second), 'the second answer', 'not glued into the answer being written');
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['one more thing, for the first turn'] }]);
  assert.equal(session.orphans().length, 0);
});

test('same thread: still its own bubble, never glued into the current answer', async () => {
  const { second } = await answeredThenFollowup('followup-same', 'thread-asked');
  assert.equal(said(second), 'the second answer');
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['one more thing, for the first turn'] }]);
});

test('a follow-up in chunks is held until its final chunk and delivered as one bubble', async () => {
  const session = new Session('followup-chunks');
  session.onPoll = (s, poll) => { if (poll === 1) s.say(s.inbox[0].turn, 'first answer'); };
  await runOne('followup-chunks', session, 'thread-asked');
  const firstTurn = session.inbox[0].turn;
  session.polls = 0;
  session.onPoll = (s, poll) => {
    if (poll === 2) s.lines.push(JSON.stringify({ turn_id: firstTurn, content: 'part one', more: true }));
    if (poll === 3) { s.say(firstTurn, 'part two'); s.say(s.inbox[1].turn, 'second'); }
  };
  await runOne('followup-chunks', session, 'thread-other');
  await __getLaneStateForTests('followup-chunks')?.idleDelivery;
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['part one', 'part two'] }]);
});

test('lines after the final line in the same read are no longer skipped', async () => {
  const session = new Session('followup-same-read');
  session.onPoll = (s, poll) => {
    if (poll === 1) { s.say(s.inbox[0].turn, 'the answer'); s.say(s.inbox[0].turn, 'and a p.s.'); }
  };
  const events = await runOne('followup-same-read', session, 'thread-asked');
  await __getLaneStateForTests('followup-same-read')?.idleDelivery;
  assert.equal(said(events), 'the answer');
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['and a p.s.'] }]);
});

test('a retracted turn\'s later line stays unsaid, in the live loop and between turns', async () => {
  const { __TEST_INTERNALS__ } = await import('./runtime.js');
  const session = new Session('retracted-idle');
  const controller = new AbortController();
  session.onPoll = (_s, poll) => { if (poll === 2) controller.abort(); };
  await runOne('retracted-idle', session, 'thread-asked', controller.signal);
  const state = __getLaneStateForTests('retracted-idle')!;
  session.onPoll = null;
  session.say(session.inbox[0].turn, 'answer to a retracted message');
  __TEST_INTERNALS__.idleWatchTick();
  await state.idleDelivery;
  assert.equal(delivered.length, 0);
  assert.equal(session.orphans().length, 1);
});

test('a follow-up is never delivered twice, not even after a restart', async () => {
  const { __TEST_INTERNALS__, __bindLaneForTests } = await import('./runtime.js');
  const session = new Session('followup-dedupe');
  session.onPoll = (s, poll) => { if (poll === 1) s.say(s.inbox[0].turn, 'first answer'); };
  await runOne('followup-dedupe', session, 'thread-asked');
  const firstTurn = session.inbox[0].turn;
  session.onPoll = null;
  session.say(firstTurn, 'the p.s.');
  session.say(firstTurn, 'the p.s.'); // written twice
  __TEST_INTERNALS__.idleWatchTick();
  await __getLaneStateForTests('followup-dedupe')!.idleDelivery;
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['the p.s.'] }]);

  // Restart, and the same line turns up again (a replayed read).
  __resetLaneStateForTests();
  const again: unknown[] = [];
  __setIdleDeliveryForTests(async (_k, threadId, d) => { again.push({ threadId, contents: d.map((x) => x.content) }); });
  const state = __bindLaneForTests('followup-dedupe', 'thread-asked');
  assert.ok(state.doneTurns.has(firstTurn), 'the delivered turn is remembered across the restart');
  state.consumedOffset = 0; // the whole outbox read again
  __TEST_INTERNALS__.idleWatchTick();
  await state.idleDelivery;
  assert.deepEqual(again, [], 'neither the answer nor the p.s. is delivered again');
});

test('a follow-up outside the window stays orphaned', async () => {
  const session = new Session('followup-window');
  session.onPoll = (s, poll) => { if (poll === 1) s.say(s.inbox[0].turn, 'first answer'); };
  await runOne('followup-window', session, 'thread-asked');
  const firstTurn = session.inbox[0].turn;
  const { FOLLOWUP_WINDOW_MS } = await import('./runtime.js');
  __getLaneStateForTests('followup-window')!.doneTurns.get(firstTurn)!.finalAt = Date.now() - FOLLOWUP_WINDOW_MS - 1000;
  session.polls = 0;
  session.onPoll = (s, poll) => {
    if (poll === 2) { s.say(firstTurn, 'far too late'); s.say(s.inbox[1].turn, 'second'); }
  };
  await runOne('followup-window', session, 'thread-asked');
  assert.equal(delivered.length, 0);
  assert.deepEqual(session.orphans().map((o) => o.content), ['far too late']);
});

test('a guest turn\'s later line stays orphaned, as before', async () => {
  const { session } = await answeredThenFollowup('followup-guest', 'thread-elsewhere', { audience: { kind: 'guest', trust: 'standard' } });
  assert.equal(delivered.length, 0);
  assert.deepEqual(session.orphans().map((o) => o.content), ['one more thing, for the first turn']);
});

// ─── Review fixes: split late replies, and a restart mid-turn ──────────────

test('a late reply in two chunks: both answer the same turn, paid only on the last', async () => {
  const { __TEST_INTERNALS__ } = await import('./runtime.js');
  const lines = [
    JSON.stringify({ turn_id: 'owed-1', content: 'part one', more: true }),
    JSON.stringify({ turn_id: 'owed-1', content: 'part two' }),
  ];
  const firstOnly = __TEST_INTERNALS__.classifyOutboxLines(lines.slice(0, 1), ['owed-1']);
  assert.deepEqual(firstOnly.unresolved, ['owed-1'], 'still owed after the first chunk');
  assert.deepEqual(firstOnly.deliveries.map((d) => [d.kind, d.answers]), [['late', 'owed-1']]);
  const both = __TEST_INTERNALS__.classifyOutboxLines(lines, ['owed-1']);
  assert.deepEqual(both.deliveries.map((d) => [d.kind, d.answers]), [['late', 'owed-1'], ['late', 'owed-1']]);
  assert.deepEqual(both.unresolved, [], 'paid on the final chunk');
  assert.deepEqual(both.paid, [{ turnId: 'owed-1', guest: false }]);
});

test('a restart mid-turn does not repeat the chunk she already saw', async () => {
  const { __TEST_INTERNALS__, __bindLaneForTests, OWED_TURNS_FILE } = await import('./runtime.js');
  const { writeFileSync } = await import('node:fs');
  const session = new Session('mid-turn-restart');
  const owedFile = join(session.dir, 'io', OWED_TURNS_FILE);
  let turn = '';
  let crashSnapshot = '';
  const controller = new AbortController();
  session.onPoll = (s, poll) => {
    if (poll === 1) {
      turn = s.inbox[0].turn;
      s.lines.push(JSON.stringify({ turn_id: turn, content: 'chunk one', more: true }));
    }
    // Chunk one is out. The backend dies here: this is the disk it leaves.
    if (poll === 2) { crashSnapshot = readFileSync(owedFile, 'utf8'); abortForWatchdog(controller); }
  };
  const events = await runOne('mid-turn-restart', session, 'thread-asked', controller.signal);
  assert.equal(said(events), 'chunk one');

  // Restart: lanes forgotten, the owed file as the crash left it.
  writeFileSync(owedFile, crashSnapshot);
  __resetLaneStateForTests();
  __setIdleDeliveryForTests(async (_k, threadId, d) => { delivered.push({ threadId, contents: d.map((x) => x.content) }); });
  session.onPoll = null;
  session.lines.push(JSON.stringify({ turn_id: turn, content: 'chunk two' }));
  const state = __bindLaneForTests('mid-turn-restart', 'thread-asked');
  assert.equal(state.consumedOffset, 0, 'the read rolled back to the turn start');
  assert.deepEqual(state.unresolved, [turn], 'the in-flight turn is owed');
  __TEST_INTERNALS__.idleWatchTick();
  await state.idleDelivery;
  assert.deepEqual(delivered, [{ threadId: 'thread-asked', contents: ['chunk two'] }], 'chunk two once, chunk one not again');
  assert.deepEqual(state.unresolved, []);
});

test('each live chunk is written to the owed file as it is delivered', async () => {
  const { OWED_TURNS_FILE, outboxLineDigest } = await import('./runtime.js');
  const session = new Session('chunk-persist');
  let seenMidTurn: string[] | null = null;
  session.onPoll = (s, poll) => {
    const turn = s.inbox[0].turn;
    if (poll === 1) s.lines.push(JSON.stringify({ turn_id: turn, content: 'chunk one', more: true }));
    if (poll === 2) {
      const f = JSON.parse(readFileSync(join(s.dir, 'io', OWED_TURNS_FILE), 'utf8'));
      seenMidTurn = f.turns.find((t: any) => t.turn_id === turn)?.seen ?? null;
      s.lines.push(JSON.stringify({ turn_id: turn, content: 'chunk two' }));
    }
  };
  const events = await runOne('chunk-persist', session, 'thread-asked');
  assert.equal(done(events)?.finishReason, 'stop');
  assert.deepEqual(seenMidTurn, [outboxLineDigest(session.inbox[0].turn, 'chunk one')]);
});
