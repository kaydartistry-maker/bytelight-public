// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Interactive CLI runtime — the subscription-billed Claude lane.
 *
 * Bridges byte-light's `AgentRuntime` interface onto a warm interactive
 * Claude Code session kept alive by the heartbeat supervisor. A turn is:
 * append the message to the session's inbox, wait for the matching reply
 * line in its outbox, emit it as one text delta.
 *
 * Replies arrive whole or in coarse chunks (no token streaming) — the trade
 * for flat-rate billing. A non-final chunk line carries `more: true`; each
 * chunk re-arms the reply window, so an ack-first session can work long past
 * the base timeout. Turns that still time out are ledgered and their late
 * replies delivered at the start of the next turn instead of dropped.
 * An idle outbox watcher (see `idleWatchTick`) delivers lines the session
 * writes OUTSIDE any turn — background-task findings, proactive follow-ups —
 * within seconds, instead of holding them hostage until the next knock.
 * The session itself holds conversation memory while warm; after a recycle
 * (~hourly when idle) we re-prime with recent thread history.
 *
 * H1 INERT — `CLAUDE_CLI_HEARTBEAT_ENABLED` defaults FALSE. With the flag
 * off, `runTurn` emits an `error` event immediately and never touches the
 * supervisor; nothing in `data/heartbeat/` is created and no child process
 * is spawned. The runtime is not yet wired to the dispatcher (that is H1b
 * glue) — it lands here typecheck-clean but unreachable.
 */

import { writeFileSync, appendFileSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { randomUUID, createHash } from 'crypto';
import type { ModelRef, ProviderId, RuntimeId, StatusTagUpdate } from '@bytelight/shared';
import { extractStatusTags } from '@bytelight/shared';
import type {
  AgentRuntime,
  AgentRuntimeEvent,
  AgentTurnInput,
  NormalizedMessage,
  NormalizedImage,
} from '../runtimes/types.js';
import { extractLatestUserPrompt } from '../runtimes/latest-user-prompt.js';
import { buildEmojiSightBlock } from './emoji-sight.js';
import { getEmojiByName } from '../db/emojis.js';
import { noteWarmSession } from '../db/sessions.js';
import { DATA_ROOT } from '../../config.js';
import { BUSY_FRESH_MS, laneTagFor } from './constants.js';
import { laneDirName } from './lane-dir.js';
import { thinNudgeForTurn } from './thin-nudge.js';
import { selectOtherLaneReplies, nextOtherLaneMark, renderOtherLaneBlock, clampForDelivery, speakerName } from './other-lane-net.js';
// Re-exported so existing callers and tests keep one import site.
export { OTHER_LANE_REPLY_CAP, selectOtherLaneReplies, nextOtherLaneMark } from './other-lane-net.js';
import { getHeartbeatSession, type HeartbeatSession } from './supervisor.js';
import { parseOutboxLine } from './outbox-line.js';
import { measureDelivery, MEMORY_OPEN, MEMORY_CLOSE, DELIVERY_CAP } from './provision.js';
import {
  latestTranscriptFile, readSessionUsage, contextWindowFor, logCompaction,
  computeUsageDelta, DEFAULT_CONTEXT_WINDOW_TOKENS, type UsageBaseline,
} from './transcript-usage.js';
import { unfiledNoticings, ambientRecall } from './whisper.js';
import { getBytelightConfig } from '../../config.js';
import type { PushService } from '../push.js';
import type { ThinkingInsertion } from '../agent.js';
import { errMessage } from '../../util/errors.js';
import { isWatchdogAbort } from '../agent/watchdog-abort.js';
import { atomicWrite } from './atomic-write.js';
// NOTE: `db.js` and `ws.js` are LAZY-imported inside `postSystemLine` to
// break a module-load cycle. A future dispatcher (`runtimes/index.ts`) will
// construct a singleton of this runtime at module-load time; if we eagerly
// imported `ws.js` here, the chain would be:
//   runtimes/index.ts -> heartbeat/runtime.ts -> ws.ts -> agent.ts -> runtimes/index.ts
// and the back-edge would observe `InteractiveCliRuntime` before its class
// body initialized (TDZ). Deferring those imports to call time means the
// cycle is resolved before either side actually needs the symbol.

import {
  HANDED_WATERMARK_FILE, missedInboundBanner, missedInboundReason, readHandedWatermark,
  rollbackHandedWatermark, selectMissedInbound, writeHandedWatermark,
} from './missed-inbound.js';
// Re-exported so existing callers and tests keep one import site. The
// handover rules (selection, banner, the on-disk marks and their rollback)
// live in missed-inbound.ts.
export {
  HANDED_WATERMARK_FILE, missedInboundBanner, missedInboundReason, readHandedWatermark,
  rollbackHandedWatermark, selectMissedInbound, writeHandedWatermark,
} from './missed-inbound.js';

/** A handover mark that means nothing has been handed yet, so everything in
 *  the window still counts as missed. An unset mark means the same thing. */
export const HANDED_FROM_THE_BEGINNING = '1970-01-01T00:00:00.000Z';

/**
 * Where a lane remembers when it last finished a turn.
 *
 * Same fault as the handover watermark and found the same way: lastTurnAt
 * lived only in the in-memory laneStates map, so a backend restart wiped it.
 * That is precisely the turn a resumed room is most likely to have missed
 * something, and a reopened room has no other way to date itself. Both files
 * hold exactly one ISO stamp and nothing else.
 */
export const TURN_WATERMARK_FILE = '.last-turn';

/**
 * The owed list on disk: turns whose reply is still due (timed out, aborted by
 * a watchdog, or in flight when the backend went down), with the thread each
 * was asked in, plus where this lane had read the outbox to. Without it a
 * restart emptied the ledger and a reply that landed afterwards for one of
 * those turns was set aside as an orphan instead of delivered.
 */
export const OWED_TURNS_FILE = '.owed-turns.json';
/** Owed entries older than this are dropped on load and on every write. */
export const OWED_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface OwedTurnRecord {
  turn_id: string;
  thread_id: string;
  at: string;
  guest?: boolean;
  /** The turn was still running when this was written. */
  in_flight?: boolean;
  /** Digests of the lines already delivered for it (live, chunk by chunk), so
   *  a re-read after a restart never delivers them a second time. */
  seen?: string[];
}
/** A turn whose final line was delivered. A line written for it afterwards
 *  is a follow-up, delivered as its own bubble in that turn's thread, for
 *  FOLLOWUP_WINDOW_MS after the final line. `seen` holds a digest of every
 *  line already delivered for it, so none is ever delivered twice. */
export interface DoneTurnRecord {
  turn_id: string;
  thread_id: string;
  final_at: string;
  seen: string[];
}
/** A turn she stopped or retracted: a later line for it stays unsaid. */
export interface RetractedTurnRecord { turn_id: string; at: string }
export interface OwedTurnsFile {
  lane_key: string;
  outbox_offset: number;
  turns: OwedTurnRecord[];
  done?: DoneTurnRecord[];
  retracted?: RetractedTurnRecord[];
}

/** How long after a turn's final line a further line for it is still
 *  delivered as a follow-up. Older ones stay orphaned. */
export const FOLLOWUP_WINDOW_MS = Math.max(1000, (parseInt(process.env.HEARTBEAT_FOLLOWUP_WINDOW || '7200', 10) || 7200) * 1000);
/** Most delivered turns remembered at once (newest kept). */
const MAX_DONE_TURNS = 40;

/** Digest of one delivered line: same turn and same words means the same line. */
export function outboxLineDigest(turnId: string, content: string): string {
  return createHash('sha256').update(`${turnId}\u0000${content}`).digest('hex').slice(0, 16);
}

/** Read the owed list; anything missing or damaged reads as nothing owed. */
export function readOwedTurns(path: string, nowMs = Date.now()): OwedTurnsFile | null {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.turns)) return null;
    const turns = (parsed.turns as any[]).filter((t): t is OwedTurnRecord =>
      t && typeof t.turn_id === 'string' && t.turn_id && typeof t.thread_id === 'string' && t.thread_id
      && typeof t.at === 'string' && Number.isFinite(Date.parse(t.at)) && nowMs - Date.parse(t.at) <= OWED_MAX_AGE_MS)
      .map((t) => {
        const seen = Array.isArray(t.seen) ? t.seen.filter((h: unknown) => typeof h === 'string') : [];
        const { seen: _drop, ...rest } = t;
        return seen.length > 0 ? { ...rest, seen } : rest;
      });
    const done = (Array.isArray(parsed.done) ? parsed.done as any[] : []).filter((t): t is DoneTurnRecord =>
      t && typeof t.turn_id === 'string' && t.turn_id && typeof t.thread_id === 'string' && t.thread_id
      && typeof t.final_at === 'string' && Number.isFinite(Date.parse(t.final_at))
      && nowMs - Date.parse(t.final_at) <= FOLLOWUP_WINDOW_MS)
      .map((t) => ({ ...t, seen: Array.isArray(t.seen) ? t.seen.filter((h: unknown) => typeof h === 'string') : [] }));
    const retracted = (Array.isArray(parsed.retracted) ? parsed.retracted as any[] : []).filter((t): t is RetractedTurnRecord =>
      t && typeof t.turn_id === 'string' && t.turn_id && typeof t.at === 'string'
      && Number.isFinite(Date.parse(t.at)) && nowMs - Date.parse(t.at) <= OWED_MAX_AGE_MS);
    return {
      lane_key: typeof parsed.lane_key === 'string' ? parsed.lane_key : '',
      outbox_offset: Number.isInteger(parsed.outbox_offset) && parsed.outbox_offset >= 0 ? parsed.outbox_offset : -1,
      turns,
      done,
      retracted,
    };
  } catch {
    return null;
  }
}

/**
 * Which room wrote the marks above.
 *
 * The marks belong to the LANE directory, but a lane can hold more than one
 * room over a morning. A room replaced by a fresh one, the fresh one answering
 * for an hour and moving the marks up to its own last turn, and then a restart
 * reopening the OLD room by --resume: the old room would be handed everything
 * since the fresh room's last turn, which is nothing, and come back with no
 * idea the morning had happened. When the room reading the marks is not the
 * room that wrote them, they say nothing about what this room has seen and
 * are treated as unknown. An absent file means marks from before this existed
 * and leaves them as they are.
 */
export const ROOM_WATERMARK_FILE = '.marks-room';

/**
 * Where a lane remembers, per thread, how far its other-lane net has read.
 *
 * Adapted to this house: the source's catch-up re-reads thread history through
 * a loader and dates it with the lane-wide turn mark. Here the companion
 * replies a lane never heard come through the other-lane net
 * (other-lane-net.ts), which is bounded by a per-THREAD mark, so that is the
 * mark that has to survive a restart. One file per thread, the thread id
 * hashed so arbitrary ids never reach a path name.
 */
export const OTHER_LANE_MARK_PREFIX = '.other-lane-read.';
export function otherLaneMarkPath(ioDir: string, threadId: string): string {
  return join(ioDir, `${OTHER_LANE_MARK_PREFIX}${createHash('sha256').update(threadId).digest('hex')}`);
}

/** True when the marks on disk were written by a different room than the one
 *  running now. An absent marker (marks from before the marker existed) or an
 *  unnamed room proves nothing either way and leaves the marks standing. */
export function marksFromAnotherRoom(room: string | null | undefined, marksRoom: string): boolean {
  return !!room && !!marksRoom && marksRoom !== room;
}

/**
 * Where the other-lane net starts looking on this turn.
 *
 * Adapted from the source's catch-up rule ("too much, never nothing"): a room
 * reopened by --resume after a backend restart is not handed the recycle seed,
 * so on its first turn an unknown mark must not mean "nothing missed".
 *  - marks written by another room: the whole window (capped by the net);
 *  - a reopened room's first turn: this thread's mark, else the lane-wide
 *    sight mark (any other-lane reply after the lane last finished a turn is
 *    one it never saw), else the whole window;
 *  - any other turn: this thread's mark, exactly as before (no mark, nothing).
 */
export function otherLaneSinceFor(o: {
  reopened: boolean;
  marksForeign: boolean;
  threadMark?: string;
  lastTurnAt?: string;
}): string | undefined {
  if (o.marksForeign) return HANDED_FROM_THE_BEGINNING;
  if (!o.reopened) return o.threadMark;
  return o.threadMark ?? o.lastTurnAt ?? HANDED_FROM_THE_BEGINNING;
}

// 600s default, re-armed by every chunk the session writes — only sustained
// silence times a turn out. Late lines are delivered next turn, not dropped.
const REPLY_TIMEOUT_MS = (parseInt(process.env.HEARTBEAT_REPLY_TIMEOUT || '600', 10)) * 1000;

// Declared background work (io/.busy): background jobs run hooks-dark — the
// activity mirror never sees them — so a session touches io/.busy before
// spawning one, and while the flag stays fresh the reply window holds open.
// BUSY_FRESH_MS lives in ./constants.ts, shared with the supervisor watchdog.

// Per-turn cap on BOTH holds (open tool, fresh .busy) so nothing can zombie a
// turn. Deliberately the same env var the supervisor's watchdog uses for its
// long leash: if these two ever disagree, one clock waits patiently while the
// other kills the session anyway.
const WORKING_MAX_MS = (parseInt(process.env.HEARTBEAT_WATCHDOG_WORKING_TIMEOUT || '1200', 10)) * 1000;

// Re-prime seed budget (upstream warm-lane numbers, ported whole): the seed
// is re-sent as FRESH input on every recycle, so its size is a recurring
// cache-write cost. 30 newest messages, 4K chars each, 50K total.
export const RECYCLE_SEED_MESSAGES = 30;
export const RECYCLE_SEED_MSG_CHARS = 4_000;
export const RECYCLE_SEED_TOTAL_CHARS = 50_000;
const POLL_MS = 500;
// How often a held turn tells the consumer it is still alive. The agent's
// no-activity watchdog (agent.ts, 5 minutes) only resets on runtime events,
// and one long Bash call or a stretch of declared background work forwards
// none, so a healthy held turn was aborted at the 5-minute mark (Dec 17).
// Well under that, and only from the poll loop: a runtime that is genuinely
// wedged stops polling, stops sending these, and the watchdog still fires.
const KEEPALIVE_MS = Math.max(50, parseInt(process.env.HEARTBEAT_KEEPALIVE_MS || '30000', 10) || 30000);
/** The most of her missed messages one turn lists (newest kept). The witness
 *  file still records every one; the block must never become a replay of the
 *  whole thread, which an unknown mark would otherwise make it. */
export const MISSED_INBOUND_CAP = 10;
const MAX_UNRESOLVED = 8;

// H1 inert default — flag must be explicitly set to 'true' to enable any
// supervisor activity. Anything else (undefined, 'false', '0', anything)
// keeps the lane fully off.
const FEATURE_FLAG_ENV = 'CLAUDE_CLI_HEARTBEAT_ENABLED';

function isHeartbeatEnabled(): boolean {
  return process.env[FEATURE_FLAG_ENV] === 'true';
}

// Routing helper (for a future slice). Lets the heartbeat lane choose the
// `claude-cli` runtime over the default `claude-sdk`. Independent of the H1
// inert flag (`CLAUDE_CLI_HEARTBEAT_ENABLED`): this helper only answers
// "which lane was selected"; the runtime itself fails safe via the H1 gate
// when the flag is off. The two layers are deliberately separate so a
// misconfigured env (cli selected + flag off) surfaces as the existing
// flag-off error rather than a silent SDK fallback.
//
// Strict equality on the literal string 'cli' — no fuzzy matching, no case
// folding, no trimming. Anything else routes to the default 'sdk' lane.
export const HEARTBEAT_RUNTIME_ENV = 'HEARTBEAT_CLAUDE_RUNTIME';

export function getHeartbeatRuntimeMode(): 'sdk' | 'cli' {
  return process.env[HEARTBEAT_RUNTIME_ENV] === 'cli' ? 'cli' : 'sdk';
}

/**
 * 12-hour wall-clock label in the configured timezone for the inbox `time`
 * field. Inlined `Intl.DateTimeFormat` — byte-light has no `services/time.ts`.
 */
function localClock12(timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date());
}

// Per-session bookkeeping that outlives individual turns: how far into the
// outbox we've consumed, and which timed-out turns are still owed a reply.
// The offset starts at the current outbox end after a restart, except that a
// lane that left owed turns behind (io/.owed-turns.json) resumes them and the
// offset it had read to (hydrateOwed).
interface LaneState {
  consumedOffset: number;
  activityOffset: number;
  unresolved: string[];
  /** The ledgered turns that were a guest's (turn-audience.ts). A late reply
   *  to one of them is still delivered, but its status tags are dropped, the
   *  same as on a live guest turn: a guest never moves the Status widget. */
  guestTurns: string[];
  /** The thread each ledgered turn was asked in, so its late reply lands
   *  there and not in whichever room the lane happens to be in next. */
  owedThreads: Map<string, string>;
  /** When each owed turn went on the ledger (ages out after OWED_MAX_AGE_MS). */
  owedAt: Map<string, string>;
  /** The turn running right now, written to the owed file so a restart in the
   *  middle of it still knows its reply is due. */
  inFlight: { turnId: string; threadId: string; at: string; guest: boolean } | null;
  /** Lines already delivered for an owed or in-flight turn (digests), kept on
   *  disk as each chunk goes out, so a restart mid-turn doesn't repeat them. */
  owedSeen: Map<string, Set<string>>;
  /** The last owed file written, so an unchanged list costs no write. */
  owedWritten: string;
  /** Turns whose final line was delivered (owner's only), for follow-ups. */
  doneTurns: Map<string, { threadId: string; finalAt: number; seen: Set<string> }>;
  /** Turns she stopped or retracted, with when. */
  retracted: Map<string, number>;
  /** Consecutive routed turns that timed out with zero chunks AND zero tool
   *  activity — the mute-zombie shape (session ticks but cannot speak). */
  silentTimeouts: number;
  /** Thread this lane last delivered into — the idle watcher's target.
   *  Null until the first routed turn binds one (nothing to deliver to
   *  before that anyway). */
  boundThreadId: string | null;
  /** True from runTurn entry to return — the idle watcher stands down
   *  completely while a turn owns the outbox offset. */
  turnActive: boolean;
  /** In-flight idle delivery (persist + broadcast + push). A starting turn
   *  awaits this BEFORE its never-drop-late sweep reads, so the two
   *  consumers of `consumedOffset` never interleave. */
  idleDelivery: Promise<void> | null;
  /** When the watcher first held a batch whose last line carried
   *  `more:true` (a chunked reply mid-flight) — held up to
   *  IDLE_MORE_GRACE_MS so one reply doesn't fragment across messages. */
  idleHoldSince: number | null;
  /** Last transcript gauge read for this lane — the compaction-transition
   *  baseline (same file + higher compaction count = a compaction landed)
   *  AND the session-to-date token totals as of the last recorded turn, so
   *  the next one can be filed as a DELTA (the transcript
   *  only ever gives running totals; a usage row wants what a turn added). */
  lastUsage: (UsageBaseline & { contextTokens: number; compactions: number }) | null;
  /** How far into side-notes.jsonl has already been handed over. */
  sideNotesOffset: number;
  /**
   * The newest of her messages this lane has been HANDED — as a prompt, or by
   * the missed-inbound net. Distinct from when the lane last SPOKE; a message
   * can be stored, stamped delivered, and still have reached nobody. That is
   * the whole failure the watermark exists to catch.
   */
  lastHandedUserAt?: string;
  /**
   * When this lane last finished a turn (its sight mark). Read from and
   * written to io/.last-turn so a restart does not wipe it. Unset means this
   * lane has said nothing yet, or its marks belonged to another room.
   */
  lastTurnAt?: string;
  /**
   * Where the handover watermark stood when THIS turn began, held so a turn
   * that says nothing at all can give her message back to the net. See
   * rollbackHandedWatermark. Cleared by the rollback; meaningless between
   * turns.
   */
  handedBeforeTurn?: string;
  /** True until this lane state has run a non-guest turn on a non-fresh
   *  session. The first such turn on a REOPENED room gets the bounded
   *  catch-up (otherLaneSinceFor); a fresh launch clears it (the seed covers). */
  reopenCatchUpPending: boolean;
  /** The room that actually read this turn's inbox line, once that is known,
   *  plus what is needed to settle it at the turn's end. Only a room that read
   *  a line has been handed a turn, so only that room may be claimed in
   *  .marks-room — the supervisor reads that claim to decide whether the room
   *  is safe to reopen. */
  turnLine?: { end: number; room: string | null; consumedBy: string | null };
  /** The fresh room (launch generation) that has already been handed the
   *  history re-prime and the full manual by a re-sent line. Each fresh room
   *  gets them once, however many set-aside lines are re-sent into it. */
  primedGeneration?: number;
  /** Set when the marks on disk turned out to belong to another room: per-thread
   *  marks left on disk are then not evidence for this room. */
  diskThreadMarksUntrusted: boolean;
  /**
   * Per thread: when this lane last STARTED a turn there (when it last read
   * that thread's history). Bounds how far back the other-lane net
   * (selectOtherLaneReplies) looks in that thread. Persisted per thread
   * (otherLaneMarkPath) and hydrated lazily by otherLaneMarkFor.
   */
  lastReadThreadAt: Map<string, string>;
  /** True once this session has been handed the full orientation manual
   *  (tool docs, skills, brain, digest, stickers). Until then, and after any
   *  (re)launch or compaction, a turn carries the full [Context]; otherwise
   *  the lean one. Reset by a fresh launch and by markLaneManualDue. */
  manualDelivered: boolean;
}
const laneStates = new Map<string, LaneState>();

/** Lane dirs whose session just compacted — the manual is folded away with
 *  the rest, so the next turn re-sends it. Set by the compaction-refresh
 *  route (hooks/compacted.cjs asks there right after a squash). */
const manualDueLanes = new Set<string>();
export function markLaneManualDue(laneDir: string): void {
  if (laneDir) manualDueLanes.add(laneDir);
}

/**
 * Which orientation a warm-lane turn carries. The full one (with the manual)
 * when the session may not hold the manual yet: never delivered since the
 * backend started, a fresh (re)launch, or a compaction just folded it away.
 * Otherwise the lean one. No lean variant offered → full, unchanged.
 */
export function pickWarmOrientation(o: {
  fresh: boolean;
  compacted: boolean;
  manualDelivered: boolean;
  orientation: string;
  orientationLean?: string;
}): { text: string; full: boolean } {
  const full = o.fresh || o.compacted || !o.manualDelivered || o.orientationLean == null;
  return { text: full ? o.orientation : (o.orientationLean ?? o.orientation), full };
}

function laneStateFor(key: string, session: HeartbeatSession): LaneState {
  let state = laneStates.get(key);
  if (!state) {
    state = {
      consumedOffset: session.outboxSize(),
      activityOffset: session.activitySize(),
      unresolved: [],
      guestTurns: [],
      owedThreads: new Map(),
      owedAt: new Map(),
      inFlight: null,
      owedSeen: new Map(),
      owedWritten: '',
      doneTurns: new Map(),
      retracted: new Map(),
      silentTimeouts: 0,
      boundThreadId: null,
      turnActive: false,
      idleDelivery: null,
      idleHoldSince: null,
      lastUsage: null,
      sideNotesOffset: session.sideNotesSize(),
      lastReadThreadAt: new Map(),
      manualDelivered: false,
      reopenCatchUpPending: true,
      diskThreadMarksUntrusted: false,
      // Read from disk, because this map is empty after every restart and the
      // marks are the fields in it that must outlive the process.
      lastHandedUserAt: readHandedWatermark(join(session.dir, 'io', HANDED_WATERMARK_FILE)),
      lastTurnAt: readHandedWatermark(join(session.dir, 'io', TURN_WATERMARK_FILE)),
    };
    hydrateOwed(key, state, session);
    laneStates.set(key, state);
  }
  return state;
}

function owedPath(session: HeartbeatSession): string {
  return join(session.dir, 'io', OWED_TURNS_FILE);
}

/** A new process picks up the owed list the last one left: every turn still
 *  owed (an in-flight one too, since the backend died before it ended), and,
 *  when anything is owed, the outbox offset it had read to, so a reply written
 *  while the backend was down is still read. */
function hydrateOwed(key: string, state: LaneState, session: HeartbeatSession): void {
  const file = readOwedTurns(owedPath(session));
  if (!file) return;
  for (const d of file.done ?? []) {
    state.doneTurns.set(d.turn_id, { threadId: d.thread_id, finalAt: Date.parse(d.final_at), seen: new Set(d.seen) });
  }
  for (const r of file.retracted ?? []) state.retracted.set(r.turn_id, Date.parse(r.at));
  if (file.turns.length === 0) {
    // Nothing owed. The offset is still worth keeping when follow-ups are
    // being tracked: their digests keep a re-read from delivering twice.
    if (state.doneTurns.size > 0 && file.outbox_offset >= 0 && file.outbox_offset <= session.outboxSize()) {
      state.consumedOffset = file.outbox_offset;
    }
    state.owedWritten = JSON.stringify(file);
    return;
  }
  for (const t of file.turns.slice(-MAX_UNRESOLVED)) {
    if (state.unresolved.includes(t.turn_id)) continue;
    state.unresolved.push(t.turn_id);
    state.owedThreads.set(t.turn_id, t.thread_id);
    state.owedAt.set(t.turn_id, t.at);
    if (t.guest) state.guestTurns.push(t.turn_id);
    if (t.seen && t.seen.length > 0) state.owedSeen.set(t.turn_id, new Set(t.seen));
  }
  if (file.outbox_offset >= 0 && file.outbox_offset <= session.outboxSize()) {
    state.consumedOffset = file.outbox_offset;
  }
  state.owedWritten = JSON.stringify(file);
  console.log(`[Heartbeat:${key}] ${state.unresolved.length} owed turn(s) carried over from before the restart`);
}

/** Write the owed list (and the in-flight turn) to disk. Ages out old entries
 *  first. Fail-quiet: bookkeeping never breaks a turn. */
function persistOwed(key: string, state: LaneState, session: HeartbeatSession): void {
  try {
    const now = Date.now();
    for (const t of [...state.unresolved]) {
      const at = state.owedAt.get(t);
      if (at && now - Date.parse(at) > OWED_MAX_AGE_MS) state.unresolved = state.unresolved.filter((u) => u !== t);
    }
    pruneOwed(state);
    for (const t of [...state.owedSeen.keys()]) {
      if (!state.unresolved.includes(t) && state.inFlight?.turnId !== t) state.owedSeen.delete(t);
    }
    const seenOf = (t: string) => {
      const seen = state.owedSeen.get(t);
      return seen && seen.size > 0 ? { seen: [...seen] } : {};
    };
    const turns: OwedTurnRecord[] = [];
    for (const t of state.unresolved) {
      const thread = state.owedThreads.get(t);
      if (!thread) continue; // owed before threads were remembered; nothing to route by
      turns.push({
        turn_id: t, thread_id: thread, at: state.owedAt.get(t) ?? new Date(now).toISOString(),
        ...(state.guestTurns.includes(t) ? { guest: true } : {}), ...seenOf(t),
      });
    }
    if (state.inFlight && !state.unresolved.includes(state.inFlight.turnId)) {
      turns.push({
        turn_id: state.inFlight.turnId, thread_id: state.inFlight.threadId, at: state.inFlight.at,
        ...(state.inFlight.guest ? { guest: true } : {}), in_flight: true, ...seenOf(state.inFlight.turnId),
      });
    }
    pruneDone(state, now);
    const done: DoneTurnRecord[] = [...state.doneTurns].map(([turn_id, d]) => ({
      turn_id, thread_id: d.threadId, final_at: new Date(d.finalAt).toISOString(), seen: [...d.seen],
    }));
    const retracted: RetractedTurnRecord[] = [...state.retracted].map(([turn_id, at]) => ({ turn_id, at: new Date(at).toISOString() }));
    const body = JSON.stringify({ lane_key: key, outbox_offset: state.consumedOffset, turns, done, retracted } satisfies OwedTurnsFile);
    // Nothing tracked and nothing was: skip the write (an offset alone
    // matters only while something is tracked).
    const empty = turns.length === 0 && done.length === 0 && retracted.length === 0;
    if (empty && (!state.owedWritten || /"turns":\[\](,"done":\[\],"retracted":\[\])?\}$/.test(state.owedWritten))) return;
    if (body === state.owedWritten) return;
    atomicWrite(owedPath(session), body);
    state.owedWritten = body;
  } catch (err) {
    console.error(`[Heartbeat:${key}] could not write the owed list:`, errMessage(err));
  }
}

/**
 * At boot: bring up every lane that left owed turns behind, and start the idle
 * watcher, so a reply landing before anyone speaks is still delivered (to the
 * thread it was asked in). Lanes with nothing owed stay lazy, as before.
 */
export function resumeOwedHeartbeatLanes(root = join(DATA_ROOT, 'heartbeat')): string[] {
  if (!isHeartbeatEnabled()) return [];
  const resumed: string[] = [];
  let dirs: string[] = [];
  try { dirs = readdirSync(root); } catch { return []; }
  for (const dir of dirs) {
    const file = readOwedTurns(join(root, dir, 'io', OWED_TURNS_FILE));
    if (!file || !file.lane_key || file.turns.length === 0) continue;
    try {
      laneStateFor(file.lane_key, getHeartbeatSession(file.lane_key));
      resumed.push(file.lane_key);
    } catch (err) {
      console.error(`[Heartbeat] could not resume owed lane ${file.lane_key}:`, errMessage(err));
    }
  }
  if (resumed.length > 0) ensureIdleWatcher();
  return resumed;
}

/**
 * Put a turn on the owed ledger: its reply, whenever it lands, is delivered
 * (late) instead of set aside as an orphan. Used when the reply window closes
 * on silence and when a watchdog (not her) aborts the turn.
 */
function oweTurn(state: LaneState, turnId: string, threadId: string, guest: boolean): void {
  if (!state.unresolved.includes(turnId)) state.unresolved.push(turnId);
  while (state.unresolved.length > MAX_UNRESOLVED) state.unresolved.shift();
  if (guest && !state.guestTurns.includes(turnId)) state.guestTurns.push(turnId);
  state.owedThreads.set(turnId, threadId);
  if (!state.owedAt.has(turnId)) state.owedAt.set(turnId, new Date().toISOString());
  pruneOwed(state);
}

/** Drop guest and thread entries for turns no longer on the ledger. */
function pruneOwed(state: LaneState): void {
  state.guestTurns = state.guestTurns.filter((t) => state.unresolved.includes(t));
  for (const t of [...state.owedThreads.keys()]) {
    if (!state.unresolved.includes(t)) state.owedThreads.delete(t);
  }
  for (const t of [...state.owedAt.keys()]) {
    if (!state.unresolved.includes(t)) state.owedAt.delete(t);
  }
}

/** Age out delivered turns past the follow-up window and retractions past a day. */
function pruneDone(state: LaneState, now = Date.now()): void {
  for (const [t, d] of state.doneTurns) if (now - d.finalAt > FOLLOWUP_WINDOW_MS) state.doneTurns.delete(t);
  while (state.doneTurns.size > MAX_DONE_TURNS) state.doneTurns.delete(state.doneTurns.keys().next().value as string);
  for (const [t, at] of state.retracted) if (now - at > OWED_MAX_AGE_MS) state.retracted.delete(t);
}

/**
 * Remember a turn whose final line was delivered, with the lines it delivered.
 * A guest's turn is not remembered: a later line for it stays orphaned, as
 * before (see the follow-up notes in the live loop).
 */
function markTurnDone(state: LaneState, turnId: string, threadId: string, guest: boolean, seen: Iterable<string>): void {
  if (guest) return;
  const prev = state.doneTurns.get(turnId);
  const all = new Set([...(prev?.seen ?? []), ...(state.owedSeen.get(turnId) ?? []), ...seen]);
  state.owedSeen.delete(turnId);
  state.doneTurns.delete(turnId); // re-insert: newest last
  state.doneTurns.set(turnId, { threadId, finalAt: Date.now(), seen: all });
  pruneDone(state);
}

/** Remember one line as delivered for a turn still owed or in flight. */
function noteOwedSeen(state: LaneState, turnId: string, content: string): void {
  const set = state.owedSeen.get(turnId) ?? new Set<string>();
  set.add(outboxLineDigest(turnId, content));
  state.owedSeen.set(turnId, set);
}

/** The delivered turn a later line for `tid` is a follow-up to, if any. */
function followupTurn(state: LaneState, tid: string | null): { threadId: string; seen: Set<string> } | null {
  if (!tid) return null;
  const d = state.doneTurns.get(tid);
  if (!d || Date.now() - d.finalAt > FOLLOWUP_WINDOW_MS) return null;
  return d;
}

/** What the out-of-turn classifier needs to know about turns that are over. */
function turnMemory(state: LaneState): ClassifyTurnMemory {
  return {
    followup: (tid) => followupTurn(state, tid) !== null,
    seen: (tid, content) => followupTurn(state, tid)?.seen.has(outboxLineDigest(tid, content)) ?? false,
    retracted: (tid) => state.retracted.has(tid),
    owedSeen: (tid, content) => state.owedSeen.get(tid)?.has(outboxLineDigest(tid, content)) ?? false,
  };
}

/** Where a delivery goes: an owed turn's thread, a delivered turn's thread, else the fallback. */
function deliveryTarget(state: LaneState, owedThreads: ReadonlyMap<string, string>, d: OutboxDelivery, fallback: string | null): string | null {
  if (!d.answers) return fallback;
  return owedThreads.get(d.answers) ?? state.doneTurns.get(d.answers)?.threadId ?? fallback;
}

/** After deliveries are committed: record follow-up digests (no repeats, even
 *  after a restart) and turn each paid-off late reply into a delivered turn. */
function noteDelivered(state: LaneState, classified: OutboxClassification, owedThreadsBefore: ReadonlyMap<string, string>): void {
  const deliveries = classified.deliveries;
  const byTurn = new Map<string, { kind: OutboxDeliveryKind; guest: boolean; digests: string[] }>();
  for (const d of deliveries) {
    if (!d.answers) continue;
    const entry = byTurn.get(d.answers) ?? { kind: d.kind, guest: d.guest === true, digests: [] };
    entry.digests.push(outboxLineDigest(d.answers, d.content));
    byTurn.set(d.answers, entry);
  }
  for (const [turnId, e] of byTurn) {
    if (e.kind === 'followup') {
      const done = state.doneTurns.get(turnId);
      if (done) for (const h of e.digests) done.seen.add(h);
    } else if (e.kind === 'late' && !state.unresolved.includes(turnId)) {
      // A late reply that paid its turn off: from here on that turn is
      // delivered, and a further line for it is a follow-up.
      const thread = owedThreadsBefore.get(turnId);
      if (thread) markTurnDone(state, turnId, thread, e.guest, e.digests);
    }
  }
  // Paid off by a final line that was already delivered before a restart:
  // nothing went out this time, but the turn is just as finished.
  for (const p of classified.paid) {
    if (byTurn.has(p.turnId) || state.unresolved.includes(p.turnId)) continue;
    const thread = owedThreadsBefore.get(p.turnId);
    if (thread) markTurnDone(state, p.turnId, thread, p.guest, []);
  }
}

/**
 * Split deliveries into runs that share a target thread: a late reply goes to
 * the thread its turn was asked in; everything else (proactive lines, late
 * lines whose thread is unknown) to `fallback`. Order is kept.
 */
function groupDeliveriesByThread(
  deliveries: readonly OutboxDelivery[],
  owedThreads: ReadonlyMap<string, string>,
  fallback: string | null,
  state?: LaneState,
): Array<{ threadId: string | null; deliveries: OutboxDelivery[] }> {
  const groups: Array<{ threadId: string | null; deliveries: OutboxDelivery[]; bubble?: string }> = [];
  for (const d of deliveries) {
    const target = state
      ? deliveryTarget(state, owedThreads, d, fallback)
      : ((d.answers ? owedThreads.get(d.answers) : undefined) ?? fallback);
    // A follow-up is its own bubble: never merged with a neighbour's lines.
    const bubble = d.kind === 'followup' ? `followup:${d.answers}` : 'other';
    const last = groups[groups.length - 1];
    if (last && last.threadId === target && last.bubble === bubble) last.deliveries.push(d);
    else groups.push({ threadId: target, deliveries: [d], bubble });
  }
  return groups;
}

/**
 * The other-lane mark for one thread: memory first, then the file a previous
 * process left. Absent or damaged reads as no mark (the net hands nothing and
 * the recycle seed or resume catch-up covers the gap).
 */
function otherLaneMarkFor(state: LaneState, session: HeartbeatSession, threadId: string): string | undefined {
  const inMemory = state.lastReadThreadAt.get(threadId);
  if (inMemory) return inMemory;
  if (state.diskThreadMarksUntrusted) return undefined;
  const onDisk = readHandedWatermark(otherLaneMarkPath(join(session.dir, 'io'), threadId));
  if (onDisk) state.lastReadThreadAt.set(threadId, onDisk);
  return onDisk;
}

// ─── Outbox line classification (shared: turn-start sweep + idle watcher) ──
//
// One classifier for every out-of-turn outbox read, so the sweep and the
// watcher can never drift apart on turn_id semantics:
//   • `late`      — answers a turn on the unresolved ledger (timed-out turn),
//                   resolving it: explicit matching turn_id, or an id-less
//                   line assumed to answer the oldest owed turn. Identical to
//                   the historical never-drop-late sweep rules.
//   • `proactive` — a content line NOT owed to any turn: the session spoke of
//                   its own accord (background-task findings, follow-ups).
//                   Historically the sweep silently skipped these as "stale";
//                   that skip is exactly how the July 22 background-agent
//                   findings sat invisible until the next knock. They are
//                   deliveries now.
// Skipped entirely: non-JSON noise, content-less lines, and `silent:true`
// sentinels (a sentinel is only honored live, by the turn it names — see the
// in-turn handling in runTurn; out-of-turn it is inert by design).

export type OutboxDeliveryKind = 'late' | 'proactive' | 'followup';

/** What the classifier is told about turns that already ended. */
export interface ClassifyTurnMemory {
  /** The turn's final line was delivered and the follow-up window is open. */
  followup(tid: string): boolean;
  /** This exact line was already delivered for that turn. */
  seen(tid: string, content: string): boolean;
  /** She stopped or retracted that turn. */
  retracted(tid: string): boolean;
  /** This exact line was already delivered for that still-owed turn. */
  owedSeen?(tid: string, content: string): boolean;
}

export interface OutboxDelivery {
  content: string;
  thinking: string | null;
  more: boolean;
  kind: OutboxDeliveryKind;
  /** A late reply to a guest's turn: delivered, but its status tags never apply. */
  guest?: boolean;
  /** For a late line: the owed turn it answered (routes it to that turn's thread). */
  answers?: string;
}

export interface OutboxClassification {
  deliveries: OutboxDelivery[];
  /** The unresolved ledger AFTER the deliveries above resolved their turns. */
  unresolved: string[];
  /** True when the last deliverable line carried `more:true` — a chunked
   *  reply is mid-flight and more lines are expected shortly. */
  endsWithMore: boolean;
  /** Lines that stay unsaid: written for a turn she retracted. */
  orphans: Array<{ turnId: string; content: string }>;
  /** Owed turns whose final line was read here (the ledger entry paid). */
  paid: Array<{ turnId: string; guest: boolean }>;
}

function classifyOutboxLines(
  lines: readonly string[],
  unresolved: readonly string[],
  guestTurns: readonly string[] = [],
  memory?: ClassifyTurnMemory,
): OutboxClassification {
  const ledger = [...unresolved];
  const deliveries: OutboxDelivery[] = [];
  const orphans: Array<{ turnId: string; content: string }> = [];
  const paid: Array<{ turnId: string; guest: boolean }> = [];
  const seenHere = new Set<string>();
  let endsWithMore = false;
  // parseOutboxLine recovers replies glued onto one line by a write that
  // missed its newline — a bare JSON.parse threw and took BOTH replies with
  // it — and reports anything genuinely unreadable instead of swallowing it.
  const parsedObjects: any[] = [];
  for (const line of lines) {
    for (const obj of parseOutboxLine(line, (fragment, error) => {
      console.error(`[InteractiveCli] UNREADABLE OUTBOX LINE in out-of-turn read (a reply may be lost): ${error} :: ${fragment.slice(0, 160)}`);
    })) {
      parsedObjects.push(obj);
    }
  }
  for (const parsed of parsedObjects) {
    // Sentinels never post: even a malformed one that carries content is a
    // declaration of intentional silence, not a message.
    if (parsed.silent === true) continue;
    const content = typeof parsed.content === 'string' ? parsed.content : null;
    if (!content) continue;
    const thinking = typeof parsed.thinking === 'string' && parsed.thinking.trim()
      ? parsed.thinking
      : null;
    const tid = typeof parsed.turn_id === 'string' ? parsed.turn_id : null;
    const more = parsed.more === true;

    let kind: OutboxDeliveryKind;
    let answers: string | null = null;
    if (ledger.length > 0 && (tid === null || ledger.includes(tid))) {
      // No id: assume it answers the oldest owed turn. Pay the ledger on the
      // FINAL chunk only, as the live loop does, so every chunk of a split
      // late reply keeps the same turn and lands in the same thread.
      const owed: string = tid ?? ledger[0];
      answers = owed;
      kind = 'late';
      if (!more) {
        ledger.splice(ledger.indexOf(owed), 1);
        paid.push({ turnId: owed, guest: guestTurns.includes(owed) });
      }
      // Already delivered (live, before a restart rolled the read back).
      if (memory?.owedSeen?.(owed, content)) continue;
    } else if (tid !== null && memory?.retracted(tid)) {
      orphans.push({ turnId: tid, content }); // she retracted it: stays unsaid
      continue;
    } else if (tid !== null && memory?.followup(tid)) {
      const digest = outboxLineDigest(tid, content);
      if (memory.seen(tid, content) || seenHere.has(digest)) continue; // already delivered
      seenHere.add(digest);
      kind = 'followup';
      answers = tid;
    } else {
      kind = 'proactive';
    }
    const guest = answers !== null && guestTurns.includes(answers);
    deliveries.push({
      content, thinking, more, kind,
      ...(guest ? { guest: true } : {}),
      ...(answers !== null ? { answers } : {}),
    });
    endsWithMore = more;
  }
  return { deliveries, unresolved: ledger, endsWithMore, orphans, paid };
}

/**
 * A reply seen by the LIVE loop for a turn that is no longer owed.
 *
 * Out-of-turn reads don't need this — classifyOutboxLines delivers not-owed
 * lines as `proactive` (the July 22 decision). But the live loop advances
 * consumedOffset past everything it reads, so a line it skips is never seen
 * again by any reader. That skip used to be a bare `continue`: no log, no
 * counter, no trace — a finished reply could vanish and the only witness was
 * The operator noticing she never got an answer. Delivering it here is deliberately NOT
 * done: mid-turn it would arrive glued into the message being written. Keep
 * the text where it can be recovered by hand, and make the loss audible.
 * (The live-loop half; the sweep half is handled elsewhere.)
 */
export function recordOrphanedReply(
  path: string | undefined,
  turnId: string | null,
  content: string,
): void {
  console.error(
    `[InteractiveCli] ORPHANED OUTBOX LINE — turn ${turnId ?? '(none)'} is already resolved, so this reply was ` +
    `written after that turn's final line and is NOT being delivered. ${content.length} chars preserved ` +
    `${path ? `in ${path}` : 'nowhere — this session exposes no orphan path'}. ` +
    `First 160: ${content.slice(0, 160)}`,
  );
  if (!path) return;
  try {
    appendFileSync(
      path,
      JSON.stringify({ at: new Date().toISOString(), turn_id: turnId, content }) + '\n',
    );
  } catch (err) {
    console.error(`[InteractiveCli] could not preserve orphaned reply: ${(err as Error).message}`);
  }
}

const EXT_BY_MEDIA: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

export interface InteractiveCliOptions {
  /** Session key — one warm claude per key (companion slug, or 'primary') */
  sessionKey?: string;
  /** Display name of the human, shown as the inbox author */
  userName?: string;
  /** Companion display name, used for history rendering on a session recycle */
  companionName?: string;
}

/**
 * Module-level capability descriptor mirroring `CLAUDE_CAPABILITIES` /
 * `CODEX_CAPABILITIES`. Exported so a future dispatcher (`runtimes/index.ts`)
 * can package it into its dispatch packet.
 */
export const CLAUDE_CLI_CAPABILITIES = {
  tools: false,
  vision: true,           // images flow as files the session can Read
  reasoning: true,        // self-reported via the outbox `thinking` field
  mcp: false,
  // Both senses now. The process stays warm across turns, AND a launch after
  // a backend restart reopens the same conversation with --resume. This line
  // read "the warm session IS the resume", which sounds like the second sense
  // while only ever meaning the first.
  sessionResume: true,
  fileCheckpointing: false,
  streaming: false,       // coarse chunked replies, no token streaming
} as const;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Strip the `<core-memory>…</core-memory>` span from the orientation string.
 *
 * On this lane the core-memory blocks ride the session's CLAUDE.md (written at
 * provision/recycle — see provision.ts renderCoreMemorySection), so carrying
 * them in EVERY delivered message just burned ~150K chars of the delivery cap
 * and got the recycle bridge truncated first. reference implementation (reference implementation) delivery model.
 * Returns the cleaned text plus how many chars were stripped (for the payload
 * instrumentation). No span → pass-through with stripped=0.
 */
export function stripCoreMemoryFromOrientation(orientation: string): { text: string; stripped: number } {
  const open = orientation.indexOf(MEMORY_OPEN);
  if (open === -1) return { text: orientation, stripped: 0 };
  const close = orientation.indexOf(MEMORY_CLOSE, open);
  if (close === -1) return { text: orientation, stripped: 0 };
  const end = close + MEMORY_CLOSE.length;
  // Collapse the seam the removal leaves (the memory part arrives newline-
  // padded on both sides) without touching newlines elsewhere.
  const before = orientation.slice(0, open).replace(/\n+$/, '\n');
  const after = orientation.slice(end).replace(/^\n+/, '\n');
  return { text: before + after, stripped: end - open };
}

/**
 * Hard ceiling on ALL recall content riding one turn — the whisper (ambient
 * recall) card plus the Archivist's unfiled-noticings card, combined.
 *
 * whisper.ts already budgets each half small (RECALL_MAX_CHARS + a 3-item
 * noticings list), so under normal load recall is a few hundred to ~1.5K
 * chars. This is the delivery-side backstop: even if both cards run long,
 * recall as a whole may not exceed this. Order of a few K — a handful of
 * small cards, never a memory payload. Kept well under the delivery cap so
 * recall stays the optional passenger, not a co-driver.
 */
export const RECALL_BUDGET_CHARS = 8000;

/**
 * Fit the two recall cards to the turn's headroom, recall-trims-first.
 *
 * Two guards, in this order:
 *   1. Combined recall may never exceed RECALL_BUDGET_CHARS. The whisper card
 *      is the first to go, then the noticings card (recall before bookkeeping).
 *   2. If the WHOLE assembled payload would still exceed the delivery cap,
 *      recall is dropped entirely BEFORE the hook gets to touch the bridge or
 *      the conversation middle. Recall is the optional passenger; the bridge
 *      floor and the owner's message are not.
 *
 * `base` is everything that is NOT recall (context + orientation + the user's
 * message) — the mass recall has to make room around. Returns the two cards
 * as they should actually ride, plus a note of what was dropped for the log.
 */
export function fitRecallToCap(
  whisper: string,
  unfiled: string,
  baseChars: number,
): { whisper: string; unfiled: string; trimmed: 'none' | 'budget' | 'cap' } {
  let w = whisper;
  let u = unfiled;
  let trimmed: 'none' | 'budget' | 'cap' = 'none';

  // Guard 1 — combined recall budget. Drop whisper first, then unfiled.
  if (w.length + u.length > RECALL_BUDGET_CHARS) {
    trimmed = 'budget';
    w = '';
    if (u.length > RECALL_BUDGET_CHARS) u = '';
  }

  // Guard 2 — delivery-cap headroom. If the base alone plus recall would blow
  // the cap, recall yields entirely (whisper first, then unfiled) so the
  // bridge floor and the conversation survive the hook untouched.
  if (baseChars + w.length + u.length > DELIVERY_CAP) {
    trimmed = 'cap';
    if (baseChars + u.length <= DELIVERY_CAP) {
      w = ''; // dropping the whisper alone fits
    } else {
      w = '';
      u = ''; // even the noticings can't ride; base is on its own
    }
  }

  return { whisper: w, unfiled: u, trimmed };
}

/**
 * Validate-but-do-not-mutate model id helper.
 *
 * The bracket suffix `[1m]` is a legitimate Anthropic 1M-context request
 * marker. This helper is INTENTIONALLY a pass-through: it never strips the
 * suffix and never silent-downgrades a 1M model to the default-context
 * variant.
 *
 * The open question (H1b-deferred): does `claude --model <model>[1m]` actually
 * parse at the CLI surface? The SDK accepts the bracket syntax natively, but
 * the CLI's `--model` arg parser is a different code path and brackets are
 * shell glob characters. The spawn-site fix lives in `supervisor.ts` (see the
 * `TODO(H1b)` there). Until verified, we pass through.
 */
export function prepareClaudeCliModelId(modelId: string): string {
  return modelId;
}

export class InteractiveCliRuntime implements AgentRuntime {
  // H1b: 'claude-cli' is now a member of the shared `RuntimeId` union
  // (model-manifest.ts), so the H1a cast is gone. The provider that maps
  // here is the pickable 'claude-cli' provider (providerToRuntime).
  readonly id: RuntimeId = 'claude-cli';
  readonly providerId: ProviderId = 'claude-cli';

  private options: InteractiveCliOptions;
  private aborted = false;

  constructor(options: InteractiveCliOptions = {}) {
    this.options = options;
  }

  abort(): void {
    this.aborted = true;
  }

  /**
   * Post a visible system line into the bound thread (supervisor incidents).
   *
   * `db.js` and `ws.js` are imported lazily here to break a module-load
   * cycle — see the import-comment at the top of this file for the trace.
   */
  private async postSystemLine(threadId: string, text: string): Promise<void> {
    try {
      const [{ createMessage }, { registry }] = await Promise.all([
        import('../db.js'),
        import('../ws.js'),
      ]);
      const msg = createMessage({
        id: randomUUID(),
        threadId,
        role: 'system',
        content: text,
        createdAt: new Date().toISOString(),
      });
      registry.broadcast({ type: 'message', message: msg });
    } catch (err) {
      console.error('[InteractiveCli] failed to post system line:', err);
    }
  }

  /**
   * Write image attachments from a normalized user message to the session's
   * `io/images` directory. Returns the absolute paths so the inbox JSON can
   * list them and the warm session can `Read` each file.
   *
   * byte-light's `NormalizedImage` carries `{base64, mimeType}` (no `data:`
   * prefix); the upstream lane read pi-ai-shaped `b.source.data` /
   * `b.source.media_type`. The shape translation is the only delta.
   */
  private writeImages(session: HeartbeatSession, images: readonly NormalizedImage[] | undefined): string[] {
    const paths: string[] = [];
    if (!images || images.length === 0) return paths;
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      const data = img?.base64;
      if (typeof data !== 'string' || !data) continue;
      const ext = EXT_BY_MEDIA[img?.mimeType ?? ''] || 'png';
      const file = join(session.imagesDir, `${Date.now()}-${i}.${ext}`);
      try {
        writeFileSync(file, Buffer.from(data, 'base64'));
        paths.push(file);
      } catch { /* skip unwritable image */ }
    }
    return paths;
  }

  /**
   * Clamp one seed message to `cap` chars: keep the head (85%) and the tail
   * (10%) with a visible truncation marker between. Ported whole from the
   * upstream lane's `clampForInbox` (minus its file-block pre-pass, which has
   * no byte-light equivalent) — the seed rides the same hook payload as the
   * live message, so one pasted log must not eat the whole budget.
   */
  private clampForSeed(content: string, cap: number): string {
    return clampForDelivery(content, cap);
  }

  /**
   * Build the re-prime seed from `input.messages`.
   *
   * The upstream lane took a `loadHistory` closure + `threadId` and queried
   * the DB. byte-light passes the full history via `input.messages`, so we
   * read from that directly — no DB closure, no thread-id round-trip.
   *
   * Budgeted (upstream numbers, ported whole): at most the newest
   * RECYCLE_SEED_MESSAGES messages, each clamped to RECYCLE_SEED_MSG_CHARS,
   * under a RECYCLE_SEED_TOTAL_CHARS total that drops OLDEST first with a
   * visible omitted-count marker. Every recycle used to re-send up to ~49
   * unclamped messages as fresh input — a repeated cache-write tax this
   * budget bounds.
   */
  private buildRecycleContext(messages: NormalizedMessage[]): string {
    const { companionName, userName } = this.options;

    // Exclude the latest user message — it's the one we're about to deliver
    // via the inbox; including it twice would echo. The upstream `loadHistory`
    // call returned only prior turns; byte-light's `input.messages` may
    // include the in-flight user message at the tail.
    const history: NormalizedMessage[] = [...messages];
    while (history.length > 0 && history[history.length - 1].role === 'user') {
      history.pop();
    }
    if (history.length === 0) return '';

    const windowed = history.slice(-RECYCLE_SEED_MESSAGES);
    const lines = windowed.map(m =>
      `${m.role === 'assistant' ? speakerName(m.companionId, companionName || 'Companion') : (userName || 'User')}: ${this.clampForSeed(typeof m.content === 'string' ? m.content : '', RECYCLE_SEED_MSG_CHARS)}`,
    );
    let dropped = history.length - windowed.length;
    while (lines.length > 1 && lines.reduce((n, s) => n + s.length + 1, 0) > RECYCLE_SEED_TOTAL_CHARS) {
      lines.shift();
      dropped++;
    }
    if (dropped > 0) {
      lines.unshift(`[${dropped} older message${dropped === 1 ? '' : 's'} omitted from this seed for size]`);
    }
    const header = '[Session recycled — recent conversation, oldest first, for continuity:]';
    return [
      header,
      ...lines,
      '[End of context. The message below continues this conversation — respond to it in character.]',
      '',
    ].join('\n');
  }

  /**
   * Render the other-lane net (see selectOtherLaneReplies), labelled by who
   * actually spoke. Returns '' when nothing was said elsewhere. The mark moves
   * when the turn finishes, so the same reply is not offered twice.
   */
  private buildOtherLaneBlock(
    state: LaneState,
    key: string,
    threadId: string,
    messages: readonly { role: string; content: string; createdAt: string; lane?: string; companionId?: string }[],
    session?: HeartbeatSession,
    reopen?: { reopened: boolean; marksForeign: boolean },
  ): string {
    const threadMark = session ? otherLaneMarkFor(state, session, threadId) : state.lastReadThreadAt.get(threadId);
    const since = otherLaneSinceFor({
      reopened: reopen?.reopened ?? false,
      marksForeign: reopen?.marksForeign ?? false,
      threadMark,
      lastTurnAt: state.lastTurnAt,
    });
    const theirs = selectOtherLaneReplies(messages, since, laneTagFor('claude-cli', key));
    return renderOtherLaneBlock(theirs, this.options.companionName || 'Companion');
  }

  /**
   * Her messages that reached nobody.
   *
   * There were two nets and a seam between them. The recycle seed is
   * assembled at the START of a turn, so anything arriving during one is
   * already too late for it. Side notes are only written while a turn is
   * active and exactly one lane is busy. A message that lands in between is
   * stored, stamped delivered, and handed to no window at all.
   *
   * So this runs on EVERY turn and asks the plainest possible question: is
   * there anything of hers newer than the last thing this lane was handed,
   * that is not the thing it is being handed right now? Anything found is
   * given over late and written to io/missed-inbound.jsonl, so there is a
   * witness on disk even if the window never mentions it.
   *
   * Deliberately one-way: it can hand a message over twice, never zero times.
   * A doubled answer is visible and annoying; a lost one is neither.
   */
  private buildMissedInboundBlock(
    state: LaneState,
    messages: readonly { role: string; content: string; createdAt: string }[],
    currentPrompt: string,
    afterRestart: boolean,
    missedPath: string,
    handedPath: string,
  ): string {
    // Strictly per-turn. A turn that never reaches the advance below must not
    // leave a previous turn's stamp standing for the rollback to restore.
    state.handedBeforeTurn = undefined;
    const since = state.lastHandedUserAt || state.lastTurnAt;
    // Read before anything below can move it: the end of the PREVIOUS turn is
    // what separates a message that landed mid-turn from one that landed into
    // an idle lane, and those are different faults.
    const lastTurnBefore = state.lastTurnAt;

    const users = messages.filter(m => m.role === 'user');
    const newestAt = users.reduce((a, m) => (m.createdAt > a ? m.createdAt : a), '');

    const mine = selectMissedInbound(users, since, currentPrompt, newestAt);

    // Advance the watermark past everything of hers we can see, including the
    // message arriving now — otherwise the same one is offered again forever.
    // Written to disk in the same breath: forever has to mean across restarts,
    // or the net re-reports an afternoon she has already been answered on.
    if (newestAt) {
      // Held for the rollback: if this turn says nothing at all, the advance
      // about to happen is what would swallow her message.
      state.handedBeforeTurn = since;
      state.lastHandedUserAt = newestAt > (since || '') ? newestAt : (since || newestAt);
      writeHandedWatermark(handedPath, state.lastHandedUserAt);
    }

    if (mine.length === 0) return '';
    const shown = mine.slice(-MISSED_INBOUND_CAP);
    const omitted = mine.length - shown.length;

    // How late each one is. A miss found seconds after it was sent is the
    // handover working; one found an hour later is the seam this exists for,
    // and reading them the same way is what let a mislabel hide a real loss.
    const now = Date.now();
    const lateness = (m: { createdAt: string }): string => {
      const ms = now - Date.parse(m.createdAt);
      if (!Number.isFinite(ms) || ms < 0) return 'unknown';
      const mins = Math.round(ms / 60_000);
      return mins < 1 ? `${Math.round(ms / 1000)}s late` : `${mins}m late`;
    };

    try {
      for (const m of mine) {
        appendFileSync(missedPath, JSON.stringify({
          found_at: new Date().toISOString(),
          sent_at: m.createdAt,
          late: lateness(m),
          // Why it was late: the lane was being born, a turn was in flight
          // (a side-note gap), or it landed into an idle lane. Averaging those
          // together is what made a healthy median out of an outage.
          reason: missedInboundReason(afterRestart, m.createdAt, lastTurnBefore),
          content: m.content,
        }) + '\n', 'utf8');
      }
    } catch { /* the handover below is the point; the log is the backup */ }

    const userName = this.options.userName || 'User';
    return [
      '',
      missedInboundBanner(shown.length, afterRestart),
      ...(omitted > 0 ? [`[${omitted} older message${omitted === 1 ? '' : 's'} of hers omitted here; they are older than the ones below.]`] : []),
      ...shown.map(m => `${userName} (${m.createdAt}, ${lateness(m)}): ${this.clampForSeed(m.content, 4_000)}`),
      '[End of missed messages.]',
      '',
    ].join('\n');
  }

  async *runTurn(input: AgentTurnInput): AsyncIterable<AgentRuntimeEvent> {
    this.aborted = false;

    // Required first event by byte-light's runtime contract (types.ts).
    yield { type: 'start', runtimeId: this.id, modelRef: input.modelRef };

    // H1 inert gate. Flag-off short-circuits BEFORE any supervisor call,
    // so no session dir is provisioned and no child process is spawned.
    if (!isHeartbeatEnabled()) {
      yield {
        type: 'error',
        message:
          'The Claude CLI lane is switched off in this house. Add ' +
          `${FEATURE_FLAG_ENV}=true to the .env file (or run npm run setup ` +
          'again), then restart the house.',
        recoverable: false,
      };
      return;
    }

    const key = this.options.sessionKey || 'primary';
    const session = getHeartbeatSession(key);
    const state = laneStateFor(key, session);

    // Turn-active fence for the idle outbox watcher: while a turn runs the
    // watcher stands down entirely (`turnActive` is checked synchronously at
    // every tick), and any delivery already in flight is drained here BEFORE
    // the never-drop-late sweep reads — the shared `consumedOffset` only ever
    // has one consumer at a time. Cleared in `finally`, which also fires when
    // the consumer abandons the generator mid-stream (.return()).
    state.turnActive = true;
    // The other-lane mark is the newest row this turn's history read (see
    // nextOtherLaneMark): a reply another lane writes after the snapshot is
    // newer than it and is offered next turn. Own rows are excluded by lane
    // tag, so the earlier mark cannot echo them.
    const turnStartedIso = new Date().toISOString();
    let turnCompleted = false;
    state.turnLine = undefined;
    // Mirror onto the session so the supervisor's watchdog can measure a live
    // turn from its own start instead of a file older than it is.
    session.turnActive = true;
    session.turnStartedAt = Date.now();
    session.turnThreadId = input.thread.id;
    session.turnAudience = input.audience ?? null;
    session.turnAutonomous = input.isAutonomous === true;
    try {
      if (state.idleDelivery) {
        try { await state.idleDelivery; } catch { /* watcher logs its own failures */ }
      }
      // Intercept the terminal 'done' so the context gauge rides every
      // completed turn, ahead of it (the runtime contract keeps 'done'
      // terminal). The gauge is observation-only and fail-quiet — a missing
      // or unreadable transcript costs the turn its meter and nothing else.
      for await (const event of this.runTurnBody(input, key, session, state)) {
        if (event.type === 'done') {
          if (event.finishReason !== 'aborted' && event.finishReason !== 'error') turnCompleted = true;
          // Tell the Sessions page which session this was (its start is the
          // turn's, so the usage row below falls inside it).
          try {
            const sessionId = session.currentSessionId;
            if (sessionId) noteWarmSession({ lane: key, threadId: input.thread.id, sessionId, at: turnStartedIso });
          } catch (err) { console.warn(`[Heartbeat:${key}] session not filed: ${errMessage(err)}`); }
          try {
            yield* this.emitLaneGauge(key, state);
          } catch { /* never let the gauge break a finished turn */ }
        }
        yield event;
      }
    } finally {
      // A guest's turn, or one that failed before delivering, does not move
      // the mark: those replies are still owed to the owner's next turn.
      const mark = nextOtherLaneMark({
        prev: state.lastReadThreadAt.get(input.thread.id),
        read: input.messages,
        completed: turnCompleted,
        guest: input.audience?.kind === 'guest',
        fallback: turnStartedIso,
      });
      if (mark) {
        const prevMark = state.lastReadThreadAt.get(input.thread.id);
        state.lastReadThreadAt.set(input.thread.id, mark);
        // On disk too, so a reopened room still knows where it stopped reading.
        if (mark !== prevMark) {
          writeHandedWatermark(otherLaneMarkPath(join(session.dir, 'io'), input.thread.id), mark);
        }
      }
      state.inFlight = null;
      persistOwed(key, state, session);
      state.turnActive = false;
      session.turnActive = false;
      session.turnStartedAt = 0;
      session.turnThreadId = null;
      session.turnAudience = null;
      session.turnAutonomous = false;
      // Mark where this lane's sight ends. Written to disk as well, because the
      // map it lives in is empty after every restart and a reopened room has
      // no other way to date itself. The room that wrote it goes beside it.
      const sightEndsAt = new Date().toISOString();
      state.lastTurnAt = sightEndsAt;
      writeHandedWatermark(join(session.dir, 'io', TURN_WATERMARK_FILE), sightEndsAt);
      // The room that READ this turn's line, not whichever room is running
      // now: a relaunch after the read must not claim a room that never got
      // a turn (and never got its prime).
      const line = state.turnLine as LaneState['turnLine'];
      let room = line?.consumedBy ?? null;
      if (line && !room && line.room && session.inboxOffset() >= line.end) room = line.room;
      if (room) writeHandedWatermark(join(session.dir, 'io', ROOM_WATERMARK_FILE), room);
      state.turnLine = undefined;
    }
  }

  /**
   * Read the lane's live CLI transcript and surface the same signals the SDK
   * lane reports: a `context_usage` runtime event (the shared consumer in
   * agent.ts broadcasts it to the existing ContextIndicator), a `usage`
   * event carrying the DELTA this turn added (so the turn's usage_events row
   * gets real numbers instead of zeros), and — when the
   * transcript shows a NEW native compaction since the last look — a
   * system-labeled `compaction_notice` WS banner plus a durable line in
   * logs/compaction.log. The compaction itself is Claude Code's own in-place
   * auto-compaction; nothing here (and nothing anywhere in this lane) writes
   * summary content into the app DB or any thread.
   */
  private async *emitLaneGauge(key: string, state: LaneState): AsyncIterable<AgentRuntimeEvent> {
    const file = latestTranscriptFile(key);
    if (!file) return;
    const usage = await readSessionUsage(file.path, file.size, file.mtime);
    if (!usage) return;

    const contextWindow = usage.model ? contextWindowFor(usage.model) : DEFAULT_CONTEXT_WINDOW_TOKENS;
    yield { type: 'context_usage', used: usage.contextTokens, max: contextWindow };

    const prev = state.lastUsage;
    const sameFile = prev !== null && prev.path === file.path;
    if (sameFile && usage.compactions > prev.compactions) {
      const preTokens = prev.contextTokens || usage.contextTokens;
      void logCompaction(key, preTokens, usage.contextTokens);
      try {
        const { registry } = await import('../ws.js');
        registry.broadcast({
          type: 'compaction_notice',
          preTokens,
          message: `Context compacted in place (was ${Math.round(preTokens / 1000)}K tokens) — warm session continues`,
          isComplete: true,
        });
      } catch { /* banner is best-effort; the log line above is durable */ }
      console.log(`[Heartbeat:${key}] native compaction observed — ${preTokens} → ${usage.contextTokens} tokens, same session`);
    }

    // File what this turn actually cost. This lane reports nothing per
    // request — no streaming counts, no API response to read — so it filed
    // no usage rows at all while every API lane had real figures.
    // The numbers were never missing: Claude Code writes them into the
    // transcript we already read for the gauge above. What goes on the row
    // is the DELTA since this lane's last turn. Input and
    // cache reads are the whole conversation re-sent — the same measure
    // every API lane on the Usage dashboard already reports as Input.
    const delta = computeUsageDelta(prev ?? undefined, usage, file.path);
    state.lastUsage = {
      path: file.path,
      contextTokens: usage.contextTokens,
      compactions: usage.compactions,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
    };
    // A turn that grew nothing (silent timeout, abort before any reply) files
    // no row — an all-zeros row is the exact noise this event exists to end.
    if (!delta.inputTokens && !delta.outputTokens && !delta.cacheReadTokens && !delta.cacheWriteTokens) return;
    yield {
      type: 'usage',
      input: delta.inputTokens,
      output: delta.outputTokens,
      cacheRead: delta.cacheReadTokens,
      cacheWrite: delta.cacheWriteTokens,
      // Explicit null: this lane is subscription-billed — no per-turn dollar
      // measurement exists, and estimating API-equivalent cost would invent
      // one. The consumer files NULL, never a guess.
      cost: null,
    };
  }

  private async *runTurnBody(
    input: AgentTurnInput,
    key: string,
    session: HeartbeatSession,
    state: LaneState,
  ): AsyncIterable<AgentRuntimeEvent> {

    // Validate-but-do-not-strip the model id (preserves `[1m]`).
    // No identity flows through provisioning — the written CLAUDE.md is
    // operational-only (see provision.ts). Identity for the warm session
    // comes from Claude CLI's CLAUDE.md walk-up from cwd (the H2 surface).
    const modelId = prepareClaudeCliModelId(input.modelRef.model);

    let modelRecycle = false;
    try {
      modelRecycle = session.ensure(modelId);
    } catch (err) {
      yield {
        type: 'error',
        message: `heartbeat session failed to start: ${errMessage(err)}`,
        recoverable: false,
      };
      return;
    }

    // Supervisor incidents (cap/auth backoff, watchdog recycles) become
    // visible system lines in this thread — dead air is the bug.
    const threadId = input.thread.id;
    // Bind the lane to this thread for out-of-turn delivery, and make sure
    // the idle outbox watcher is running now that there is somewhere to
    // deliver to.
    state.boundThreadId = threadId;
    ensureIdleWatcher();
    session.onIncident = (text) => {
      // Fire-and-forget — supervisor's `reportIncident` is sync and ignores
      // return; postSystemLine surfaces its own errors via console on failure.
      void this.postSystemLine(threadId, text);
    };

    // Recycle-in-progress: the old session is being torn down. Hold this turn
    // until the NEW session has launched — appending to the inbox now would let
    // the dying session's hook consume the message (advancing the shared inbox
    // offset), leaving the fresh session with nothing to answer and the turn
    // dead on the reply timeout.
    if (modelRecycle) {
      // Slice 3 (thought semantics): runtime seams (recycle/timeout notes)
      // are byte-light's own notices, not anyone's voice → kind 'system'.
      const note = '[Recycling the warm session before delivering this message…]';
      yield { type: 'thinking_delta', text: note, kind: 'system' };
      const relaunched = await session.waitForRelaunch();
      if (!relaunched) {
        const warn = '[Recycle is taking longer than expected — delivering the message anyway; it will be picked up when the session comes back.]';
        yield { type: 'thinking_delta', text: warn, kind: 'system' };
      }
    }

    const fresh = session.consumeFreshFlag();
    // Marks written by another room say nothing about what this room has seen.
    // Too much, never nothing: a reopened room that missed another room's hour
    // is handed the window rather than an empty diff.
    let marksForeign = false;
    if (!fresh) {
      let marksRoom = '';
      try { marksRoom = readFileSync(join(session.dir, 'io', ROOM_WATERMARK_FILE), 'utf8').trim(); } catch { /* none yet */ }
      if (marksFromAnotherRoom(session.currentSessionId, marksRoom)) {
        marksForeign = true;
        state.lastTurnAt = undefined;
        state.lastHandedUserAt = undefined;
        state.lastReadThreadAt.clear();
        state.diskThreadMarksUntrusted = true;
      }
    }
    if (fresh) state.reopenCatchUpPending = false;
    // A room reopened by --resume, on its first real turn since the backend
    // started: no recycle seed rides, so this turn is its only chance to learn
    // what the restart swallowed.
    const reopened = !fresh && (marksForeign || (state.reopenCatchUpPending && session.resumedLaunch));
    if (fresh) {
      // A relaunched session has NOT lost its in-flight work — the relaunch
      // resumes the transcript, so a session killed mid-turn finishes the
      // thought it was holding and writes that line to the outbox afterwards.
      // The ledger used to be cleared here on the opposite reasoning, which
      // made exactly those finished replies unrecoverable: no owed turn, both
      // readers skipped the line, offset advanced past it.
      // Keep the ledger; stale ids age out at MAX_UNRESOLVED and delivery
      // still requires a real matching outbox line. The offset clamps stay —
      // a truncated outbox would make a stale offset read garbage.
      state.consumedOffset = Math.min(state.consumedOffset, session.outboxSize());
      state.activityOffset = Math.min(state.activityOffset, session.activitySize());
    }
    const guestTurn = input.audience?.kind === 'guest';
    const contextBlock = fresh ? this.buildRecycleContext(input.messages) : '';
    // The think-and-thin nudge rides ahead of the bridge, as it did at the
    // source: the bridge's last line says the next thing is the owner's message.
    const thinBlock = thinNudgeForTurn({ fresh, guest: guestTurn, autonomous: input.isAutonomous, laneKey: key });

    // Orientation cheat-sheet — agent.ts assembles it per-turn into
    // `input.orientation` with LIVE data (sticker catalog, mood, life status,
    // gap/time, plus first-message static: skills, chat-tools, image-gen
    // manifest). The Claude SDK lane injects it as a [Context] block on every
    // turn; the warm CLI session needs the same wrap or it loses the sticker
    // catalog and the rest of the cheat-sheet on turn 1+ (substrate parity).
    // EXCEPT core memory: on this lane the blocks ride the session's CLAUDE.md
    // (provision/recycle), not the pipe — strip them so the delivery cap is
    // spent on the conversation, not on re-sending memory every turn.
    // The manual (tool docs, skills, brain, digest, stickers) lives in the warm
    // session once handed over, so it rides only when the session might not
    // hold it: first turn since the backend started, a fresh (re)launch, or
    // right after a compaction. Every other turn gets the lean context — live
    // state only — so her words are not buried under the same pages each time.
    const picked = pickWarmOrientation({
      fresh,
      compacted: manualDueLanes.delete(laneDirName(key)),
      manualDelivered: state.manualDelivered,
      orientation: input.orientation,
      orientationLean: input.orientationLean,
    });
    const orientationSource = picked.text;
    if (picked.full && input.orientation) state.manualDelivered = true;
    const orientationStrip = orientationSource
      ? stripCoreMemoryFromOrientation(orientationSource)
      : { text: '', stripped: 0 };
    const orientationBlock = orientationStrip.text.trim()
      ? `[Context]\n${orientationStrip.text}\n[/Context]\n\n`
      : '';

    // Surface the recycle seam in the UI — the warm session restarted and is
    // being re-primed, which is otherwise invisible to the user.
    if (fresh) {
      yield {
        type: 'thinking_delta',
        text: '[Session recycled — warm CLI session restarted; re-primed with recent thread history.]',
        kind: 'system',
      };
    } else if (reopened) {
      yield {
        type: 'thinking_delta',
        text: '[Session reopened — the backend restarted and this lane resumed the same conversation; no history re-prime needed.]',
        kind: 'system',
      };
    }

    const turnId = randomUUID().slice(0, 8);

    // Pull the latest user message — content + any attached images.
    const lastUser = [...input.messages].reverse().find((m) => m.role === 'user');
    const userImages = lastUser?.images;
    const userContent = extractLatestUserPrompt(input.messages);
    const images = this.writeImages(session, userImages);

    let emittedText = false;
    const joined = (content: string) => (emittedText ? '\n\n' + content : content);

    // Never-drop-late: sweep outbox lines written since the last turn ended.
    // Replies that belong to timed-out turns are delivered now, ahead of the
    // new reply, instead of being silently skipped. Proactive lines (not owed
    // to any turn — background-task findings the idle watcher didn't get to
    // first, e.g. written mid-hold or before the watcher's next tick) are
    // delivered here too, never dropped. Classification is shared with the
    // idle watcher (`classifyOutboxLines`) so the two paths cannot drift.
    {
      const swept = session.readOutboxFrom(state.consumedOffset);
      state.consumedOffset = swept.newOffset;
      const classified = classifyOutboxLines(swept.lines, state.unresolved, state.guestTurns, turnMemory(state));
      const owedThreadsBefore = new Map(state.owedThreads);
      state.unresolved = classified.unresolved;
      pruneOwed(state);
      noteDelivered(state, classified, owedThreadsBefore);
      for (const o of classified.orphans) recordOrphanedReply(session.orphanedRepliesPath, o.turnId, o.content);
      state.idleHoldSince = null; // whatever the watcher was holding for, we own it now
      // A late reply owed to ANOTHER thread goes to that thread as its own
      // message, not glued into this room's answer. A follow-up to a finished
      // turn is always its own bubble, in its own turn's thread.
      const deliverNow: OutboxDelivery[] = [];
      for (const group of groupDeliveriesByThread(classified.deliveries, owedThreadsBefore, input.thread.id, state)) {
        const isFollowup = group.deliveries.every((d) => d.kind === 'followup');
        if (group.threadId && (group.threadId !== input.thread.id || isFollowup)) {
          try { await idleDeliver(key, group.threadId, group.deliveries); } catch (err) {
            console.error(`[Heartbeat:${key}] late delivery to thread ${group.threadId} failed:`, err);
          }
        } else {
          deliverNow.push(...group.deliveries);
        }
      }
      if (deliverNow.length > 0) {
        const lateCount = deliverNow.filter((d) => d.kind === 'late').length;
        const noteHead =
          lateCount === deliverNow.length
            ? `Late repl${lateCount === 1 ? 'y' : 'ies'} from an earlier turn that outran its window`
            : lateCount === 0
              ? 'Output the session wrote between turns'
              : `Late repl${lateCount === 1 ? 'y' : 'ies'} from an earlier turn, plus output the session wrote between turns`;
        yield {
          type: 'thinking_delta',
          text: `[${noteHead} — delivered now, ahead of the current reply.]`,
          kind: 'system',
        };
        for (const l of deliverNow) {
          if (l.thinking) {
            // The `thinking` reply field is written by the companion itself
            // (see provision.ts prompt contract) → kind 'authored'.
            yield { type: 'thinking_delta', text: l.thinking, kind: 'authored' };
          }
          // A late reply to a guest's turn rides into THIS turn, whose
          // audience decides whether tags apply. Drop its tags here so a
          // guest's reply never moves the Status widget through the owner's turn.
          yield { type: 'text_delta', text: joined(l.guest ? extractStatusTags(l.content).text : l.content) };
          emittedText = true;
        }
      }
    }

    // Stamp the user-visible time label in the configured timezone — the hook
    // has no tz config, so a raw `ts` would render in server time (UTC).
    let timeLabel: string | undefined;
    try { timeLabel = localClock12(getBytelightConfig().identity.timezone); } catch { /* config not loaded */ }

    // Tool activity from between turns (idle-tick work) isn't this turn's —
    // fast-forward so the live tool feed below only shows what THIS turn does.
    state.activityOffset = session.activitySize();

    // The Archivist's noticings, handed over rather than written onto the
    // walls. Fail-quiet by construction (see whisper.ts) — bookkeeping must
    // never delay or drop a turn — but wrapped again here because this now
    // sits on the delivery path. Placed INSIDE deliveredContent deliberately,
    // so slice 1's payload instrumentation counts it like everything else.
    // Not on a guest's turn (turn-audience.ts): the noticings are about the
    // owner, and a guest's answer lands in a room the guest reads.
    let unfiledBlock = '';
    if (!guestTurn) {
      try { unfiledBlock = unfiledNoticings(); } catch { /* never delay a turn */ }
    }

    // Ambient recall — archived memories resembling this message ride in ahead
    // of it. Timeboxed and fail-quiet inside ambientRecall(); a slow or
    // unreachable Cortex costs this turn its recall and nothing else. This is
    // the half that lets the blocks shrink: what is retrievable no longer has
    // to be carried on every turn.
    let whisperBlock = '';
    let recallSurfaced: import('./whisper.js').SurfacedRecall | null = null;
    // A guest's turn gets no recall at all: the guest's own words would choose
    // which memories surfaced, into a room the guest reads.
    if (!guestTurn) try {
      // Old windows (imported chats) only on the person's own live turns, never a wake.
      const recall = await ambientRecall(userContent, key, fresh, { oldWindows: !input.isAutonomous });
      whisperBlock = recall.block;
      recallSurfaced = recall.surfaced;
    } catch { /* never delay a turn */ }

    // Runs on every turn, autonomous or not — the seam it closes is exactly
    // the one a recycle opens, and a live turn is the next chance to notice.
    // A guest's turn is answered in the guest's room, and this block tells the
    // lane to answer the owner's missed messages now. So on a guest's turn it
    // hands none over and leaves the watermark where it is: they come with the
    // owner's own next turn instead, late and never lost.
    const handedPath = join(session.dir, 'io', HANDED_WATERMARK_FILE);
    if (guestTurn && !state.lastHandedUserAt) {
      // With no handover mark the net starts from the end of the lane's last
      // turn, and this guest turn's end is about to move that past her
      // messages. So the start it would have used is pinned as the mark, on
      // disk too, before that happens.
      state.lastHandedUserAt = state.lastTurnAt || HANDED_FROM_THE_BEGINNING;
      writeHandedWatermark(handedPath, state.lastHandedUserAt);
    }
    if (guestTurn) state.handedBeforeTurn = undefined;
    const missedBlock = guestTurn ? '' : this.buildMissedInboundBlock(
      // A reopened room's first turn is also a session birth: what it finds was
      // missed while no window was alive, and its own transcript is "above".
      state, input.messages, userContent, fresh || reopened, session.missedInboundPath, handedPath,
    );

    // Same net, other half: what the room said that this lane never heard.
    // Not on a fresh session (the recycle seed already carries the history)
    // and not on a guest's turn (household words do not ride into a guest's
    // room).
    const otherLaneBlock = (guestTurn || fresh) ? '' : this.buildOtherLaneBlock(
      state, key, input.thread.id, input.messages, session, { reopened, marksForeign },
    );
    // The catch-up debt is paid by the first turn that actually built the
    // block; a guest's turn leaves it owed to the owner's next turn.
    if (!guestTurn && !fresh) state.reopenCatchUpPending = false;

    // Side notes sent while the last turn was working. The session may read
    // them live from io/side-notes.jsonl, but nothing guarantees it looked —
    // so whatever is still unread is handed over here. Late, never lost.
    let sideNoteBlock = '';
    // The owner's notes are the owner's. On a guest's turn they stay unread and
    // the offset does not move, so they come with the owner's next turn
    // instead, and an answer to one never lands in a guest's room.
    if (!guestTurn) try {
      const pending = session.readSideNotesFrom(state.sideNotesOffset);
      state.sideNotesOffset = pending.newOffset;
      if (pending.notes.length > 0) {
        // The session may have read a note live and already answered it. That
        // never suppresses the handover — the whole worth of this path is that
        // her note does not depend on the session's judgement — but it should
        // not come back dressed as unread either, or the session repeats
        // itself and she cannot tell an echo from a miss. So: hand over every
        // note exactly as before, and label the ones it says it already had.
        // ISO-8601 UTC stamps compare lexicographically; an empty stamp on
        // either side means no claim, which reads as unseen. Anything that
        // goes wrong reading the mark degrades to an empty mark — every note
        // unlabelled, i.e. exactly the blind-handover behaviour.
        let readMark = '';
        try { readMark = session.sideNotesReadMark?.() ?? ''; } catch { readMark = ''; }
        const alreadySeen = (at: string): boolean => Boolean(readMark && at && at <= readMark);
        const noteLines = pending.notes
          .map((note) => `- ${note.text}${alreadySeen(note.at) ? '  [you picked this up live — already answered, no need to repeat it]' : ''}`)
          .join('\n');
        const anyUnseen = pending.notes.some((note) => !alreadySeen(note.at));
        const header = anyUnseen
          ? '[Sent to you while you were working and not read at the time — answer these too:]'
          : '[Sent to you while you were working — you already picked these up live, so they are here for the record only:]';
        sideNoteBlock = `${header}\n${noteLines}\n\n`;
      }
    } catch { /* a missing or unreadable file must never delay the turn */ }

    // Recall is the optional passenger. Everything else — the recycle bridge,
    // the orientation cheat-sheet, the owner's message, her side notes — has
    // priority. Fit the two recall cards to the turn's headroom BEFORE
    // assembly: if the payload would blow the delivery cap, recall trims FIRST
    // (whisper, then noticings) so the hook never has to reach for the bridge
    // floor or the conversation middle on recall's account.
    const baseChars = (thinBlock + contextBlock + orientationBlock + otherLaneBlock + missedBlock + sideNoteBlock + userContent).length;
    const fitted = fitRecallToCap(whisperBlock, unfiledBlock, baseChars);
    whisperBlock = fitted.whisper;
    unfiledBlock = fitted.unfiled;
    const recallChars = whisperBlock.length + unfiledBlock.length;

    // Her custom emojis arrive as shortcode text; name the file so we can look.
    const emojiBlock = buildEmojiSightBlock(userContent, getEmojiByName, join(DATA_ROOT, 'emojis'));
    // The turn's content around two swappable parts: the history re-prime and
    // the orientation. A line re-sent to a fresh room is rebuilt from the same
    // parts as a fresh turn (see the set-aside handling below).
    const assemble = (seed: string, orientation: string): string =>
      thinBlock + seed + orientation + otherLaneBlock + missedBlock + whisperBlock + unfiledBlock + sideNoteBlock + userContent + emojiBlock;
    const deliveredContent = assemble(contextBlock, orientationBlock);
    const fullOrientationBlock = (): string => {
      if (picked.full || !input.orientation) return orientationBlock;
      const t = stripCoreMemoryFromOrientation(input.orientation).text;
      return t.trim() ? `[Context]\n${t}\n[/Context]\n\n` : '';
    };

    // The shiver — tell the reply message what recall surfaced, but only when
    // the whisper actually SURVIVED the cap fit. If fitRecallToCap trimmed the
    // block away to protect the payload, the memory never rode the turn, so the
    // owner must not see a shimmer claiming it did. (Receipts already fired
    // inside ambientRecall; the ledger records the attempt regardless — the
    // shimmer is specifically "this reply carried recall.")
    if (recallSurfaced && whisperBlock.length > 0) {
      yield {
        type: 'memory_surface',
        cards: recallSurfaced.cards,
        dejavu: recallSurfaced.dejavu,
      };
    }

    // Payload instrumentation — observation only, no behaviour change. The
    // delivery cap is enforced inside the session's hook, where it is invisible
    // from here: a turn that loses its recycle bridge to memory bloat looks
    // identical in the logs to one that didn't. `measureDelivery` mirrors the
    // hook's arithmetic (see provision.ts) so the real numbers are on the
    // record every turn. Core memory no longer rides the payload (it lives in
    // the session's CLAUDE.md), so `memory` now reads 0 by design; the
    // stripped size is logged alongside so the CLAUDE.md-side number stays on
    // the record too.
    try {
      const m = measureDelivery(deliveredContent);
      const bridgeNote = m.bridgeChars > 0 ? `bridge ${m.bridgeChars}` : 'bridge none';
      const memNote = orientationStrip.stripped > 0
        ? `memory ${m.memoryChars} in payload (${orientationStrip.stripped} chars ride CLAUDE.md)`
        : `memory ${m.memoryChars}`;
      // Recall rides the payload as small cards; report its weight every turn
      // alongside memory and bridge. A `trimmed` note is appended when recall
      // yielded its seat so a shrunk-to-nothing recall isn't read as "nothing
      // matched."
      const recallNote = fitted.trimmed === 'none'
        ? `recall ${recallChars}`
        : `recall ${recallChars} (trimmed:${fitted.trimmed})`;
      if (m.stage === 'none') {
        console.log(
          `[Heartbeat:${key}] payload ${m.payloadChars}/${m.cap} chars ` +
          `(${memNote}, ${bridgeNote}, ${recallNote}) — under cap, delivered whole`,
        );
      } else {
        const cuts = [
          m.bridgeDropped > 0 ? `bridge -${m.bridgeDropped}` : null,
          m.middleDropped > 0 ? `middle -${m.middleDropped}` : null,
        ].filter(Boolean).join(', ');
        console.warn(
          `[Heartbeat:${key}] payload ${m.payloadChars}/${m.cap} chars ` +
          `(${memNote}, ${bridgeNote}, ${recallNote}) — TRUNCATED at stage '${m.stage}': ` +
          `${cuts || 'no chars dropped'} — delivering ${m.deliveredChars}`,
        );
      }
    } catch (err) {
      console.warn(`[Heartbeat:${key}] payload measurement failed:`, err);
    }

    const inboxLine = (content: string, primed: boolean) => ({
      ts: new Date().toISOString(),
      ...(timeLabel ? { time: timeLabel } : {}),
      channel: 'bytelight',
      author: this.options.userName || 'user',
      content,
      turn: turnId,
      // Whether this line carries the re-prime a fresh room needs. A fresh
      // launch sets unprimed unread lines aside (supervisor
      // setAsideUnprimedBacklog) so they are re-sent primed.
      primed,
      // Where the handover mark stood before this turn advanced it. If the
      // line is ever set aside and the backend dies before re-sending it, the
      // next process rewinds the mark to this (supervisor
      // settleSetAsideBacklog), so the message is not lost.
      handed_before: state.handedBeforeTurn ?? null,
      ...(images.length > 0 ? { images } : {}),
      // Read by the Stop hook into io/.turn-audience, where the tool gate
      // looks before every tool call. See services/turn-audience.ts.
      ...(input.audience ? { audience: input.audience } : {}),
    });
    // Where this turn's line sits in the inbox. The hook's read offset passing
    // its end is the only proof a room actually read it.
    session.registerWaitingTurn(turnId);
    // On disk before the line goes out: if the backend dies mid-turn, the next
    // process still knows this turn's reply is due, and where.
    state.inFlight = { turnId, threadId: input.thread.id, at: new Date().toISOString(), guest: guestTurn };
    persistOwed(key, state, session);
    let lineStart = session.inboxSize();
    session.appendInbox(inboxLine(deliveredContent, fresh));
    let lineEnd = session.inboxSize();
    state.turnLine = { end: lineEnd, room: session.currentSessionId, consumedBy: null };

    const turnStartedAt = Date.now();
    let deadline = turnStartedAt + REPLY_TIMEOUT_MS;
    let offset = state.consumedOffset;
    let chunks = 0;
    let activitySeq = 0;
    // Synthesized tool-use ids per tool name, for hook payloads without one.
    const pendingTools: Record<string, string[]> = {};
    // Tools that sent a `pre` and haven't reported back — a running tool holds
    // its turn open (bounded by WORKING_MAX_MS below).
    const openTools = new Set<string>();

    // Wire abort-signal to the internal flag so byte-light's plumbing
    // (AbortSignal) can cancel a turn the same as an explicit abort() call.
    const abortHandler = () => { this.aborted = true; };
    input.abortSignal?.addEventListener('abort', abortHandler);

    /**
     * Which spawn this turn is speaking into.
     *
     * A relaunch while a turn is open hands the new (or reopened) room its
     * launch prompt. What happens to this turn depends on whether the room
     * that died had READ the line:
     *  - it had (the hook's offset passed the line): the answer died with it,
     *    and the new room was told to wait silently for a turn that already
     *    went. The turn ends and says so.
     *  - it had not, and the new room is a reopened one: the line is still
     *    waiting in the inbox and that room reads it. Keep waiting.
     *  - it had not, and the new room is fresh: the launch set the unprimed
     *    line aside, so it is handed over again here with the re-prime, under
     *    the same turn id. No room ever answers a line it was not primed for.
     */
    let launchGeneration = session.launchGeneration;
    let relaunchedMidTurn = false;
    let resentFor = 0;

    let lastKeepaliveAt = Date.now();
    // Digests of this turn's own delivered chunks, and of late chunks per
    // owed turn, kept when the turn is marked delivered (no line twice).
    const ownDigests: string[] = [];
    const lateDigests = new Map<string, string[]>();
    // Follow-up chunks for finished turns, held until their final chunk.
    const followupsHeld = new Map<string, { threadId: string; items: OutboxDelivery[] }>();
    // Delivery work started mid-turn is chained on idleDelivery, which the
    // next turn awaits before its sweep, so nothing interleaves.
    const chainDelivery = (work: () => Promise<void>): void => {
      const prev = state.idleDelivery ?? Promise.resolve();
      const next: Promise<void> = prev.catch(() => {}).then(work).catch((err) => {
        console.error(`[Heartbeat:${key}] out-of-turn delivery failed:`, err);
      }).finally(() => {
        if (state.idleDelivery === next) state.idleDelivery = null;
      });
      state.idleDelivery = next;
    };
    const flushFollowup = (tid: string): void => {
      const held = followupsHeld.get(tid);
      followupsHeld.delete(tid);
      if (!held || held.items.length === 0) return;
      chainDelivery(() => idleDeliver(key, held.threadId, held.items));
    };
    /** The rest of a read after this turn's final line: classified like any
     *  out-of-turn read (late, follow-up, proactive, retracted) and delivered
     *  to their own threads as their own messages. */
    const deliverLeftovers = (rest: any[]): void => {
      if (rest.length === 0) return;
      const classified = classifyOutboxLines(rest.map((o) => JSON.stringify(o)), state.unresolved, state.guestTurns, turnMemory(state));
      const owedThreadsBefore = new Map(state.owedThreads);
      state.unresolved = classified.unresolved;
      pruneOwed(state);
      noteDelivered(state, classified, owedThreadsBefore);
      for (const o of classified.orphans) recordOrphanedReply(session.orphanedRepliesPath, o.turnId, o.content);
      const groups = groupDeliveriesByThread(classified.deliveries, owedThreadsBefore, input.thread.id, state);
      chainDelivery(async () => {
        for (const g of groups) if (g.threadId) await idleDeliver(key, g.threadId, g.deliveries);
      });
    };
    // Late chunks owed to another thread, held until their final chunk.
    const crossThreadLate = new Map<string, OutboxDelivery[]>();
    const flushCrossThreadLate = (target: string): void => {
      const held = crossThreadLate.get(target);
      crossThreadLate.delete(target);
      if (!held || held.length === 0) return;
      idleDeliver(key, target, held).catch((err) => {
        console.error(`[Heartbeat:${key}] late delivery to thread ${target} failed:`, err);
      });
    };
    try {
      while (Date.now() < deadline) {
        // Still inside our own window (open tool, fresh io/.busy, reply
        // window): say so, so the consumer's watchdog never mistakes a held
        // turn for a hung one. The loop condition above is the bound: when
        // our own window closes these stop with it.
        if (Date.now() - lastKeepaliveAt >= KEEPALIVE_MS) {
          lastKeepaliveAt = Date.now();
          yield { type: 'keepalive' };
        }
        // Checked first: nothing this loop does afterwards can be answered by a
        // room that is no longer there, and the old turn id went with it.
        {
          const gen = session.launchGeneration;
          const aside = session.skippedBacklog();
          if (aside && aside.generation === gen && resentFor !== gen
            && aside.from <= lineStart && aside.to >= lineEnd) {
            resentFor = gen;
            launchGeneration = gen;
            // Take the prime this fresh room armed, so the next turn does not
            // send it again, and rebuild the line as a fresh turn: the history
            // re-prime and the full manual, each handed to this room once.
            const armed = session.consumeFreshFlag();
            const firstIntoRoom = state.primedGeneration !== gen;
            const primedContent = firstIntoRoom
              ? assemble(contextBlock || this.buildRecycleContext(input.messages), fullOrientationBlock())
              : assemble('', orientationBlock);
            if (firstIntoRoom) {
              state.primedGeneration = gen;
              if (input.orientation) state.manualDelivered = true;
            }
            lineStart = session.inboxSize();
            session.appendInbox(inboxLine(primedContent, true));
            lineEnd = session.inboxSize();
            state.turnLine = { end: lineEnd, room: session.currentSessionId, consumedBy: null };
            deadline = Date.now() + REPLY_TIMEOUT_MS;
            console.log(`[Heartbeat:${key}] turn ${turnId} re-sent primed to the fresh room (its line was set aside unread${armed ? '' : '; no prime flag was armed'})`);
            yield { type: 'thinking_delta', text: '[The warm session restarted before reading this message — handed to the new session again, with recent history.]', kind: 'system' };
          } else if (gen !== launchGeneration) {
            if (session.inboxOffset() >= lineEnd) {
              // The room that died had read it. Claim that room, not the new one.
              if (state.turnLine && !state.turnLine.consumedBy) state.turnLine.consumedBy = state.turnLine.room;
              relaunchedMidTurn = true;
              break;
            }
            // Unread, and the room now launching reads it.
            launchGeneration = gen;
            if (state.turnLine) state.turnLine.room = session.currentSessionId;
          } else if (state.turnLine && !state.turnLine.consumedBy && session.inboxOffset() >= lineEnd) {
            state.turnLine.consumedBy = state.turnLine.room;
          }
        }
        if (this.aborted) {
          state.consumedOffset = offset;
          if (isWatchdogAbort(input.abortSignal)) {
            // NOT a retraction: the house's own clock gave up waiting while
            // the session was still working (Dec 17: one long tool call). The
            // reply it is still writing is owed — ledger it exactly like a
            // reply-window timeout, so it is delivered late, in this thread,
            // instead of being set aside as an orphan.
            oweTurn(state, turnId, input.thread.id, input.audience?.kind === 'guest');
            if (!emittedText) rollbackHandedWatermark(state, join(session.dir, 'io', HANDED_WATERMARK_FILE));
            console.warn(`[Heartbeat:${key}] turn ${turnId} aborted by a watchdog — still owed; its reply will be delivered late`);
          }
          // Otherwise an intentional retraction (her stop, a message edit) —
          // do NOT ledger this turn: a late answer to a retracted message
          // should stay retracted. Remembered, so no reader delivers it.
          else state.retracted.set(turnId, Date.now());
          yield { type: 'done', finishReason: 'aborted' };
          return;
        }
        if (session.status === 'unavailable') {
          state.consumedOffset = offset;
          yield {
            type: 'error',
            message: session.lastError || 'heartbeat session unavailable',
            recoverable: false,
          };
          return;
        }

        // Tool-activity tail — surface the session's tool calls live, and treat
        // them as liveness: a session deep in tool work is not silent, so every
        // activity line re-arms the reply window just like a chunk does.
        {
          const act = session.readActivityFrom(state.activityOffset);
          state.activityOffset = act.newOffset;
          let sawActivity = false;
          for (const actLine of act.lines) {
            let ev: any;
            try { ev = JSON.parse(actLine); } catch { continue; }
            const tool = typeof ev.tool === 'string' && ev.tool ? ev.tool : 'tool';
            if (ev.phase === 'pre') {
              sawActivity = true;
              let id: string;
              if (typeof ev.id === 'string' && ev.id) {
                id = ev.id;
              } else {
                id = `cli-${turnId}-${activitySeq++}`;
                (pendingTools[tool] ||= []).push(id);
              }
              openTools.add(id);
              const detail = typeof ev.detail === 'string' && ev.detail ? ev.detail : '';
              yield { type: 'tool_start', id, name: tool, input: detail ? { detail } : {} };
            } else if (ev.phase === 'post') {
              sawActivity = true;
              const id = typeof ev.id === 'string' && ev.id ? ev.id : pendingTools[tool]?.shift();
              if (id) openTools.delete(id);
              // Fill from the PostToolUse-captured tool_response when present;
              // old-format lines (no output/isError) fall back to empty/false.
              const output = typeof ev.output === 'string' ? ev.output : '';
              const isError = ev.isError === true;
              if (id) yield { type: 'tool_result', id, name: tool, output, isError };
            }
          }
          if (sawActivity) deadline = Date.now() + REPLY_TIMEOUT_MS;
        }

        // A running tool holds its turn open: one command that blocks for
        // twenty minutes pings the activity mirror once — at the start — so
        // without this the window closes on a session that is visibly
        // mid-task. Bounded by the same per-turn cap as io/.busy, so a tool
        // that never reports back can't zombie a turn.
        if (openTools.size > 0 && Date.now() - turnStartedAt < WORKING_MAX_MS) {
          const held = Date.now() + REPLY_TIMEOUT_MS;
          if (held > deadline) deadline = held;
        }

        // Declared background work: a fresh io/.busy re-arms the window each
        // poll while the flag stays fresh (background jobs run hooks-dark, so
        // the activity mirror never sees them).
        {
          const busy = session.busyMtime();
          if (
            busy > 0 &&
            Date.now() - busy < BUSY_FRESH_MS &&
            Date.now() - turnStartedAt < WORKING_MAX_MS
          ) {
            const held = Date.now() + REPLY_TIMEOUT_MS;
            if (held > deadline) deadline = held;
          }
        }

        const { lines, newOffset } = session.readOutboxFrom(offset);
        offset = newOffset;
        let fallback: { content: string; thinking: string | null; more: boolean } | null = null;

        // parseOutboxLine recovers replies glued onto one line by a write that
        // missed its newline — that used to throw and take BOTH replies with
        // it — and reports anything genuinely unreadable instead of swallowing
        // it. A dropped reply and a slow one look identical from her side, so
        // silence here is the expensive kind.
        const liveParsed: any[] = [];
        for (const line of lines) {
          const objs = parseOutboxLine(line, (fragment, error) => {
            console.error(`[InteractiveCli] UNREADABLE OUTBOX LINE (a reply may be lost): ${error} :: ${fragment.slice(0, 160)}`);
          });
          if (objs.length === 0 && line.trim()) {
            // Nothing readable at all — keep the old behaviour of offering the
            // raw line rather than nothing, now logged on the way past.
            if (chunks === 0) fallback = { content: line, thinking: null, more: false };
            continue;
          }
          for (const obj of objs) liveParsed.push(obj);
        }

        for (let pi = 0; pi < liveParsed.length; pi++) {
          const parsed = liveParsed[pi];
          // Silent-completion sentinel: a turn that genuinely warrants no
          // visible output (rare — internal wakes still narrate) can end the
          // turn cleanly instead of stalling into a timeout by writing
          // {"turn_id":"<id>","silent":true} with no content. Only honor it
          // for THIS turn — a matching turn_id — so stale/other-turn sentinels
          // don't cut a live turn short. Yield done with no text_delta.
          if (parsed.silent === true && parsed.turn_id === turnId) {
            state.consumedOffset = offset;
            state.silentTimeouts = 0;
            session.clearBusy();
            deliverLeftovers(liveParsed.slice(pi + 1));
            yield { type: 'done', finishReason: 'stop', silent: true };
            return;
          }
          const content = typeof parsed.content === 'string' ? parsed.content : null;
          if (!content) continue;
          const thinking = typeof parsed.thinking === 'string' && parsed.thinking.trim()
            ? parsed.thinking
            : null;
          const tid = typeof parsed.turn_id === 'string' ? parsed.turn_id : null;
          const more = parsed.more === true;

          // Our reply — or a continuation chunk whose turn_id the model dropped.
          if (tid === turnId || (tid === null && chunks > 0)) {
            if (thinking) {
              yield { type: 'thinking_delta', text: thinking, kind: 'authored' };
            }
            yield { type: 'text_delta', text: joined(content) };
            emittedText = true;
            chunks++;
            ownDigests.push(outboxLineDigest(turnId, content));
            // On disk as it goes: a restart mid-turn rolls the read back to
            // the turn's start, and these must not be delivered again.
            noteOwedSeen(state, turnId, content);
            persistOwed(key, state, session);
            if (more) {
              deadline = Date.now() + REPLY_TIMEOUT_MS; // every chunk re-arms the window
              continue;
            }
            state.consumedOffset = offset;
            state.silentTimeouts = 0;
            // The final line landing ends the declared-busy window.
            session.clearBusy();
            // Delivered: a line written for this turn from now on is a
            // follow-up, not an orphan. Then the rest of this read, which
            // used to be skipped for good once the final line returned.
            markTurnDone(state, turnId, input.thread.id, guestTurn, ownDigests);
            deliverLeftovers(liveParsed.slice(pi + 1));
            yield { type: 'done', finishReason: 'stop' };
            return;
          }

          if (tid !== null) {
            // A different turn_id: if it's a turn we timed out on, deliver it
            // late rather than dropping it; anything else is stale — skip.
            if (state.unresolved.includes(tid)) {
              const owedThread = state.owedThreads.get(tid);
              if (owedThread && owedThread !== input.thread.id) {
                // Owed to another room: collect it and post it THERE once its
                // final chunk lands (or at the end of this turn), never glued
                // into the answer being written here.
                const guestLate = state.guestTurns.includes(tid);
                const held = crossThreadLate.get(owedThread) ?? [];
                held.push({ content, thinking, more, kind: 'late', answers: tid, ...(guestLate ? { guest: true } : {}) });
                crossThreadLate.set(owedThread, held);
                lateDigests.set(tid, [...(lateDigests.get(tid) ?? []), outboxLineDigest(tid, content)]);
                if (!more) {
                  state.unresolved = state.unresolved.filter((t) => t !== tid);
                  pruneOwed(state);
                  markTurnDone(state, tid, owedThread, guestLate, lateDigests.get(tid) ?? []);
                  lateDigests.delete(tid);
                  flushCrossThreadLate(owedThread);
                }
                continue;
              }
              // Pay the ledger on the FINAL chunk only. A late reply is as
              // likely to be five lines as one, and clearing the entry on the
              // first of them made every chunk after it read as owed to nobody
              // and get dropped — five chunks written, one delivered.
              // A late reply that never sends its
              // final chunk leaves the entry behind, which costs one extra
              // delivery attempt and never a drop.
              const guestLate = state.guestTurns.includes(tid);
              const alreadySaid = state.owedSeen.get(tid)?.has(outboxLineDigest(tid, content)) ?? false;
              lateDigests.set(tid, [...(lateDigests.get(tid) ?? []), outboxLineDigest(tid, content)]);
              if (!alreadySaid) { noteOwedSeen(state, tid, content); persistOwed(key, state, session); }
              if (!more) {
                const owedThreadNow = state.owedThreads.get(tid) ?? input.thread.id;
                state.unresolved = state.unresolved.filter((t) => t !== tid);
                pruneOwed(state);
                markTurnDone(state, tid, owedThreadNow, guestLate, lateDigests.get(tid) ?? []);
                lateDigests.delete(tid);
              }
              if (alreadySaid) continue;
              if (thinking) {
                yield { type: 'thinking_delta', text: thinking, kind: 'authored' };
              }
              // A guest's late reply never carries its status tags into this turn.
              yield { type: 'text_delta', text: joined(guestLate ? extractStatusTags(content).text : content) };
              emittedText = true;
            } else {
              // Not owed, so it was written after that turn's final line.
              // A turn whose final line was delivered within the window: a
              // follow-up, posted as its own bubble in that turn's thread
              // (never glued into this answer), once its final chunk lands.
              // A turn she retracted, a guest's turn, one past the window or
              // one this lane never saw: set aside, exactly as before.
              const fu = state.retracted.has(tid) ? null : followupTurn(state, tid);
              if (fu) {
                const digest = outboxLineDigest(tid, content);
                if (fu.seen.has(digest)) {
                  console.log(`[Heartbeat:${key}] follow-up for ${tid} already delivered; not delivering it twice`);
                } else {
                  fu.seen.add(digest);
                  const held = followupsHeld.get(tid) ?? { threadId: fu.threadId, items: [] };
                  held.items.push({ content, thinking, more, kind: 'followup', answers: tid });
                  followupsHeld.set(tid, held);
                  if (!more) flushFollowup(tid);
                }
              } else {
                recordOrphanedReply(session.orphanedRepliesPath, tid, content);
              }
            }
            continue;
          }

          // No turn_id before any chunk landed (model forgot) — usable if
          // nothing better shows up in this batch.
          fallback = { content, thinking, more };
        }

        if (fallback !== null && chunks === 0) {
          if (fallback.thinking) {
            yield { type: 'thinking_delta', text: fallback.thinking, kind: 'authored' };
          }
          yield { type: 'text_delta', text: joined(fallback.content) };
          emittedText = true;
          chunks++;
          if (fallback.more) {
            deadline = Date.now() + REPLY_TIMEOUT_MS;
          } else {
            state.consumedOffset = offset;
            state.silentTimeouts = 0;
            session.clearBusy();
            markTurnDone(state, turnId, input.thread.id, guestTurn, [outboxLineDigest(turnId, fallback.content)]);
            yield { type: 'done', finishReason: 'stop' };
            return;
          }
        }

        await sleep(POLL_MS);
      }
    } finally {
      input.abortSignal?.removeEventListener('abort', abortHandler);
      session.unregisterWaitingTurn(turnId);
      // Anything still held for another room goes now, partial or not:
      // late, never lost.
      for (const target of [...crossThreadLate.keys()]) flushCrossThreadLate(target);
      for (const tid of [...followupsHeld.keys()]) flushFollowup(tid);
    }

    // Window closed on sustained silence. Ledger the turn so its reply is
    // delivered with the next turn instead of dropped.
    state.consumedOffset = offset;
    oweTurn(state, turnId, input.thread.id, input.audience?.kind === 'guest');

    if (emittedText) {
      // Something already reached the UI — end the turn gracefully; the
      // remainder arrives with the next message via the ledger.
      state.silentTimeouts = 0; // chunks flowed — the session can speak
      const why = relaunchedMidTurn
        ? 'The warm session was replaced mid-delivery'
        : `Reply window closed after ${REPLY_TIMEOUT_MS / 1000}s of silence mid-delivery`;
      const note = `[${why} — any remaining chunks will arrive with the next message.]`;
      yield { type: 'thinking_delta', text: note, kind: 'system' };
      yield { type: 'done', finishReason: 'stop' };
      return;
    }

    // Nothing reached her at all, so the message this turn was carrying was
    // never answered — and the net has already stepped past it. Put the mark
    // back where it stood when this turn began so the next one hands it over
    // and writes a row for it. One-way, as ever: twice rather than never.
    const restored = rollbackHandedWatermark(state, join(session.dir, 'io', HANDED_WATERMARK_FILE));

    // The room went out from under this turn. Say so and stop — do NOT spend
    // the rest of the window, and do NOT count it toward the mute-zombie
    // heuristic below: this silence is fully explained, and the session now
    // running has done nothing wrong. Counting it would answer a crash by
    // recycling the room that replaced it.
    if (relaunchedMidTurn) {
      state.silentTimeouts = 0;
      yield {
        type: 'error',
        message: 'the warm session was replaced while this turn was open, so the room it was speaking into is gone — '
          + 'the room now running (a new conversation, or the same one reopened) was handed its launch prompt rather than this message.'
          + (restored ? ' Nothing was said, so the handover mark was rewound and her message goes to the next turn.' : '')
          + ` Session status: ${session.status}${session.lastError ? ` (${session.lastError})` : ''}.`,
        recoverable: true,
      };
      return;
    }

    // Fully silent turn: no chunks AND no tool activity for the whole window.
    // One could be a stall; two in a row is the mute-zombie shape — a session
    // whose every reply is being refused can tick forever without speaking.
    // Recycle it for a fresh window.
    state.silentTimeouts++;
    let recycleNote = '';
    if (state.silentTimeouts >= 2) {
      state.silentTimeouts = 0;
      session.requestRestart();
      recycleNote = ' Two consecutive turns were fully silent — recycling the warm session.';
    }

    yield {
      type: 'error',
      message:
        `heartbeat reply timeout after ${REPLY_TIMEOUT_MS / 1000}s — if the reply lands late it will be delivered with the next message.${restored ? ' Nothing was said, so the handover mark was rewound and her message goes back to the next turn.' : ''}${recycleNote} ` +
        `Session status: ${session.status}${session.lastError ? ` (${session.lastError})` : ''}. ` +
        `Check data/heartbeat/${key}/session.log`,
      recoverable: true,
    };
  }
}

// ─── Idle outbox watcher ─────────────────────────────────────────────
//
// The never-drop-late sweep only runs at the START of a turn — so a line the
// session writes with nobody talking (a spawned background task finishing,
// a proactive follow-up) used to sit in the outbox until the operator's next
// message knocked. The operator was the delivery mechanism (July 22
// incident). This watcher is the fix: a cheap poller that, while NO turn is
// active for a lane, delivers new outbox lines within seconds via the same
// out-of-turn companion-message path the reminder timers use
// (orchestrator.ts deliverDueTimers): persist → thread activity → ws
// broadcast → push.
//
// Race safety around the shared `consumedOffset` (one per lane, also used by
// the turn-start sweep):
//   • the tick skips any lane with `turnActive` or an `idleDelivery` in
//     flight — checked synchronously, and the offset advance below happens
//     synchronously in the same tick, so a turn starting later can never
//     double-read those bytes;
//   • runTurn sets `turnActive` BEFORE its first await and drains
//     `idleDelivery` before its sweep reads — a watcher batch always lands
//     ahead of the new turn, never interleaved with it.
// Net: every outbox byte is consumed exactly once, by exactly one of the two
// consumers.

const IDLE_WATCH_INTERVAL_MS = (parseInt(process.env.HEARTBEAT_IDLE_WATCH_INTERVAL || '3', 10)) * 1000;
// A batch whose last line says `more:true` is a chunked reply mid-flight —
// hold up to this long for the final chunk so one reply doesn't fragment
// into several thread messages. After the grace, deliver what we have
// (the rest arrives with a later tick — late, never lost).
const IDLE_MORE_GRACE_MS = (parseInt(process.env.HEARTBEAT_IDLE_MORE_GRACE || '20', 10)) * 1000;

// Wired from server.ts at boot (same pattern as agentService.setPushService).
// Null → deliveries still persist + broadcast, just no push.
let idlePushService: PushService | null = null;
export function setHeartbeatPushService(service: PushService): void {
  idlePushService = service;
}

let idleWatcherTimer: ReturnType<typeof setInterval> | null = null;

/** Start the idle watcher once — called when a turn first binds a thread.
 *  unref'd so it never holds the process open. */
function ensureIdleWatcher(): void {
  if (idleWatcherTimer) return;
  idleWatcherTimer = setInterval(idleWatchTick, IDLE_WATCH_INTERVAL_MS);
  idleWatcherTimer.unref?.();
}

/** One watcher pass over every lane. Everything before the delivery promise
 *  is SYNCHRONOUS on purpose — see the race-safety note above. */
function idleWatchTick(): void {
  if (!isHeartbeatEnabled()) return;
  for (const [key, state] of laneStates) {
    if (state.turnActive || state.idleDelivery) continue;
    if (!state.boundThreadId && state.owedThreads.size === 0) continue;
    const session = getHeartbeatSession(key);

    // Cheap stat-only gate before any parsing.
    const size = session.outboxSize();
    if (size < state.consumedOffset) {
      // Outbox shrank (manual cleanup / reset) — clamp, same as the fresh-
      // flag clamp in runTurnBody, so we never read garbage at a stale offset.
      state.consumedOffset = size;
      state.idleHoldSince = null;
      continue;
    }
    if (size === state.consumedOffset) {
      state.idleHoldSince = null;
      continue;
    }

    const { lines, newOffset } = session.readOutboxFrom(state.consumedOffset);
    if (lines.length === 0) continue; // partial line — wait for its newline

    // Classify WITHOUT committing: if we end up holding for a mid-flight
    // chunked reply, the next tick re-reads and re-classifies from the same
    // offset (the classifier is pure).
    const classified = classifyOutboxLines(lines, state.unresolved, state.guestTurns, turnMemory(state));
    if (classified.endsWithMore) {
      if (state.idleHoldSince === null) {
        state.idleHoldSince = Date.now();
        continue;
      }
      if (Date.now() - state.idleHoldSince < IDLE_MORE_GRACE_MS) continue;
      // Grace expired — deliver the partial reply rather than sit on it.
    }
    state.idleHoldSince = null;

    // Commit synchronously BEFORE any async delivery work: offset + ledger
    // move together, and no other consumer can interleave a read in between.
    // Late replies go to the thread their turn was asked in; anything else to
    // the bound thread. With no bound thread yet (right after a restart, only
    // owed turns known) a line with nowhere to go leaves the whole batch
    // unread for the next turn's sweep, exactly as before.
    const groups = groupDeliveriesByThread(classified.deliveries, state.owedThreads, state.boundThreadId, state);
    if (groups.some((g) => !g.threadId)) continue;

    const owedThreadsBefore = new Map(state.owedThreads);
    state.consumedOffset = newOffset;
    state.unresolved = classified.unresolved;
    pruneOwed(state);
    noteDelivered(state, classified, owedThreadsBefore);
    for (const o of classified.orphans) recordOrphanedReply(session.orphanedRepliesPath, o.turnId, o.content);
    persistOwed(key, state, session);
    if (classified.deliveries.length === 0) continue;

    state.idleDelivery = (async () => {
      for (const group of groups) {
        await idleDeliver(key, group.threadId as string, group.deliveries);
      }
    })()
      .catch((err) => {
        // Bytes are consumed but delivery failed — log loudly; same
        // best-effort posture as postSystemLine.
        console.error(`[Heartbeat:${key}] idle outbox delivery failed:`, err);
      })
      .finally(() => {
        state.idleDelivery = null;
      });
  }
}

/**
 * Persist one companion message for a watcher batch and fan it out — the
 * exact out-of-turn delivery shape the reminder timers use, plus the
 * thinking-segment metadata a heartbeat turn would have produced (system
 * note + authored `thinking` fields), so the UI renders it like any other
 * companion reply. Lazy imports for the same module-cycle reason as
 * postSystemLine.
 */
async function deliverIdleOutbox(
  key: string,
  threadId: string,
  deliveries: readonly OutboxDelivery[],
): Promise<void> {
  const [{ createMessage, updateThreadActivity }, { registry }, { buildSegments, extractThinkingSummary }, { applyStatusTagUpdates }] =
    await Promise.all([
      import('../db.js'),
      import('../ws.js'),
      import('../agent.js'),
      import('../db/statuses.js'),
    ]);

  const lateCount = deliveries.filter((d) => d.kind === 'late').length;
  const note =
    lateCount === deliveries.length
      ? `[Late repl${lateCount === 1 ? 'y' : 'ies'} from an earlier turn that outran its window — delivered as soon as ${lateCount === 1 ? 'it' : 'they'} landed.]`
      : '[Written by the warm session between turns — delivered proactively, without waiting for the next message.]';

  let content = '';
  const thinkingBlocks: ThinkingInsertion[] = [
    { textOffset: 0, content: note, summary: extractThinkingSummary(note), kind: 'system' },
  ];
  // Status tags ([companion-a mood: playful]) come out here the same way they do
  // on a live turn (agent.ts), so a line written between turns still
  // updates her Status widget and never shows as raw text. Taken out of
  // each delivery before it's joined, so the offsets below stay true.
  const statusUpdates: StatusTagUpdate[] = [];
  for (let d of deliveries) {
    const tagged = extractStatusTags(d.content);
    // A late reply to a guest's turn: tags are taken out, never applied.
    if (!d.guest) statusUpdates.push(...tagged.updates);
    if (tagged.updates.length > 0) d = { ...d, content: tagged.text };
    // A delivery that was only a tag leaves nothing to show.
    if (!d.content && !d.thinking) continue;
    if (content) content += '\n\n';
    if (d.thinking) {
      // Authored by the companion itself (provision.ts prompt contract).
      thinkingBlocks.push({
        textOffset: content.length,
        content: d.thinking,
        summary: extractThinkingSummary(d.thinking),
        kind: 'authored',
      });
    }
    content += d.content;
  }

  if (statusUpdates.length > 0) {
    try { applyStatusTagUpdates(statusUpdates); } catch (err) { console.error(`[Heartbeat:${key}] status tags not applied:`, err); }
  }
  // Only tags came in: the status changed, and there's no bubble to post.
  if (!content) {
    console.log(`[Heartbeat:${key}] idle outbox watcher applied ${statusUpdates.length} status tag(s), nothing to post`);
    return;
  }

  const segments = buildSegments(content, [], thinkingBlocks);
  const now = new Date().toISOString();
  const message = createMessage({
    id: randomUUID(),
    threadId,
    role: 'companion',
    content,
    contentType: 'text',
    metadata: {
      source: 'heartbeat-idle-watcher',
      lane: laneTagFor('claude-cli', key),
      ...(segments.length > 0 ? { segments } : {}),
    },
    createdAt: now,
  });
  updateThreadActivity(threadId, now, true);
  registry.broadcast({ type: 'message', message });

  if (idlePushService) {
    let title = 'Companion';
    try { title = getBytelightConfig().identity.companion_name; } catch { /* config not loaded */ }
    const preview = content.substring(0, 120).replace(/\n/g, ' ');
    idlePushService
      .sendIfOffline({ title, body: preview, threadId, tag: `msg-${message.id}`, url: '/chat' })
      .catch((err) => console.error(`[Heartbeat:${key}] idle push error:`, err));
  }

  console.log(`[Heartbeat:${key}] idle outbox watcher delivered ${deliveries.length} line(s) to thread ${threadId}`);
}

// Injectable seam so watcher-tick tests can capture batches without a live
// DB / websocket registry. Production never touches this.
type IdleDeliverFn = typeof deliverIdleOutbox;
let idleDeliver: IdleDeliverFn = deliverIdleOutbox;

// ─── Test surface ────────────────────────────────────────────────────

/**
 * Test-only: reset the in-memory lane-state map. Lets tests run multiple
 * runTurn invocations against the same session key without stale ledger
 * state from a previous case. Also stops the idle watcher interval so a
 * later case can observe a clean start.
 */
export function __resetLaneStateForTests(): void {
  laneStates.clear();
  if (idleWatcherTimer) {
    clearInterval(idleWatcherTimer);
    idleWatcherTimer = null;
  }
  idleDeliver = deliverIdleOutbox;
}

/** Test-only: swap the idle-delivery function so tick tests can capture
 *  batches without a live DB/websocket. Reset by __resetLaneStateForTests. */
export function __setIdleDeliveryForTests(fn: IdleDeliverFn): void {
  idleDeliver = fn;
}

/** Test-only: peek at a lane's state (offset/ledger/flags). */
export function __getLaneStateForTests(key: string): LaneState | undefined {
  return laneStates.get(key);
}

/** Test-only: create/fetch a lane bound to a thread, as a routed turn would. */
export function __bindLaneForTests(key: string, threadId: string): LaneState {
  const state = laneStateFor(key, getHeartbeatSession(key));
  state.boundThreadId = threadId;
  return state;
}

export const __TEST_INTERNALS__ = {
  isHeartbeatEnabled,
  localClock12,
  extractLatestUserPrompt,
  FEATURE_FLAG_ENV,
  HEARTBEAT_RUNTIME_ENV,
  getHeartbeatRuntimeMode,
  classifyOutboxLines,
  idleWatchTick,
  IDLE_MORE_GRACE_MS,
};
