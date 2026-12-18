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
  InteractiveCliRuntime, __resetLaneStateForTests, __setIdleDeliveryForTests,
} = await import('./runtime.js');
const { __setHeartbeatSessionForTests, shutdownAllHeartbeats } = await import('./supervisor.js');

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

function turnInput(threadId: string, signal?: AbortSignal) {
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
  } as any;
}

async function runOne(key: string, session: Session, threadId: string, signal?: AbortSignal): Promise<AgentRuntimeEvent[]> {
  __setHeartbeatSessionForTests(key, session as any);
  const runtime = new InteractiveCliRuntime({ sessionKey: key });
  const events: AgentRuntimeEvent[] = [];
  for await (const event of runtime.runTurn(turnInput(threadId, signal))) events.push(event);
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
