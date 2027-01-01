// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
import { randomUUID } from 'crypto';
import type { SessionRecord } from '@bytelight/shared';
import { getDb } from './init.js';

// Session operations
export function createSessionRecord(params: {
  id: string;
  threadId: string;
  sessionId: string;
  sessionType: 'v1' | 'v2';
  startedAt: string;
}): void {
  const stmt = getDb().prepare(`
    INSERT INTO session_history (id, thread_id, session_id, session_type, started_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(params.id, params.threadId, params.sessionId, params.sessionType, params.startedAt);
}

export function endSessionRecord(params: {
  sessionId: string;
  endedAt: string;
  endReason: 'compaction' | 'reaper' | 'daily_rotation' | 'error' | 'manual' | 'resumed';
}): void {
  const stmt = getDb().prepare(`
    UPDATE session_history
    SET ended_at = ?, end_reason = ?
    WHERE session_id = ?
  `);
  stmt.run(params.endedAt, params.endReason, params.sessionId);
}

/**
 * File the warm Claude session a turn just ran in. That lane serves every room
 * from one session and emits no `session` event (nothing may resume it per
 * thread), so the Sessions page never heard of it. Called every turn: a session
 * already on file changes nothing, and a new one closes the lane's last.
 */
export function noteWarmSession(params: { lane: string; threadId: string; sessionId: string; at: string }): void {
  const db = getDb();
  if (db.prepare('SELECT 1 FROM session_history WHERE session_id = ?').get(params.sessionId)) return;
  db.transaction(() => {
    db.prepare('UPDATE session_history SET ended_at = ? WHERE lane = ? AND ended_at IS NULL').run(params.at, params.lane);
    db.prepare(`
      INSERT INTO session_history (id, thread_id, session_id, session_type, started_at, lane)
      VALUES (?, ?, ?, 'v2', ?, ?)
    `).run(randomUUID(), params.threadId, params.sessionId, params.at, params.lane);
  })();
}

// What a session's recorded turns cost, summed from usage_events. Sums are
// null (not zero) when no rows fell inside the session's window — "no usage
// recorded" and "recorded zero" must stay distinguishable, so the UI never
// dresses an absence up as a number. `last_context_*` is the window occupancy
// of the session's final recorded turn — an endpoint, never a sum: every turn
// re-sends the whole conversation, so accumulating context would count the
// same conversation once per turn (the endpoint is the honest unit).
export interface SessionUsageTotals {
  usage_turns: number;
  usage_input_tokens: number | null;
  usage_output_tokens: number | null;
  usage_cache_read_tokens: number | null;
  usage_cache_creation_tokens: number | null;
  usage_cost_usd: number | null;
  last_context_tokens: number | null;
  last_context_window: number | null;
}

/** A room's share of one warm session. */
export interface SessionRoom { name: string | null; turns: number }

// Session lifecycle log: real session_history rows joined to their thread name
// and the thread's channel (latest message platform). Newest-first.
// Per-turn cost/token rows live in usage_events (Usage tab); each session row
// here carries their per-session totals, attributed by thread + time window
// (usage_events has no session id). Half-open window [started_at, ended_at)
// so a row landing exactly on a resume boundary is counted once, in the
// session that started on it.
//
// A warm session (`lane` set) serves every room, so its totals are the warm
// Claude turns in its window whatever the thread, `rooms` says where they were
// (busiest first), and it is named for the lane.
// A thread's own session leaves those turns out: without that, a session left
// open when the thread moved to Claude went on collecting Claude's numbers.
export function listSessionHistory(
  limit = 50,
): (SessionRecord & { thread_name: string | null; platform: string | null; rooms?: SessionRoom[] } & SessionUsageTotals)[] {
  const stmt = getDb().prepare(`
    SELECT
      sh.*,
      t.name AS thread_name,
      (SELECT m.platform FROM messages m
       WHERE m.thread_id = sh.thread_id
       ORDER BY m.created_at DESC LIMIT 1) AS platform
    FROM session_history sh
    LEFT JOIN threads t ON t.id = sh.thread_id
    ORDER BY sh.started_at DESC
    LIMIT ?
  `);
  const rows = stmt.all(limit) as (SessionRecord & {
    thread_name: string | null;
    platform: string | null;
    lane: string | null;
  })[];

  const totals = (mine: string) => getDb().prepare(`
    SELECT
      COUNT(*) AS usage_turns,
      SUM(input_tokens) AS usage_input_tokens,
      SUM(output_tokens) AS usage_output_tokens,
      SUM(cache_read_tokens) AS usage_cache_read_tokens,
      SUM(cache_creation_tokens) AS usage_cache_creation_tokens,
      SUM(cost_usd) AS usage_cost_usd
    FROM usage_events
    WHERE ${mine}
      AND created_at >= ?
      AND (? IS NULL OR created_at < ?)
  `);
  const endpoint = (mine: string) => getDb().prepare(`
    SELECT context_tokens AS last_context_tokens,
           context_window AS last_context_window
    FROM usage_events
    WHERE ${mine}
      AND created_at >= ?
      AND (? IS NULL OR created_at < ?)
    ORDER BY created_at DESC
    LIMIT 1
  `);

  const inThread = "thread_id = ? AND COALESCE(provider, '') <> 'claude-cli'";
  const inLane = "? IS NOT NULL AND provider = 'claude-cli'";
  const thread = { totals: totals(inThread), endpoint: endpoint(inThread) };
  const warm = { totals: totals(inLane), endpoint: endpoint(inLane) };
  const roomsOf = getDb().prepare(`
    SELECT t.name AS name, COUNT(*) AS turns
    FROM usage_events u
    LEFT JOIN threads t ON t.id = u.thread_id
    WHERE u.provider = 'claude-cli'
      AND u.created_at >= ?
      AND (? IS NULL OR u.created_at < ?)
    GROUP BY t.name
    ORDER BY turns DESC, name
  `);

  return rows.map((row) => {
    const read = row.lane ? warm : thread;
    const window = [row.lane ?? row.thread_id, row.started_at, row.ended_at, row.ended_at];
    const sums = read.totals.get(...window) as Omit<SessionUsageTotals, 'last_context_tokens' | 'last_context_window'>;
    const last = (read.endpoint.get(...window) ?? { last_context_tokens: null, last_context_window: null }) as
      Pick<SessionUsageTotals, 'last_context_tokens' | 'last_context_window'>;
    if (!row.lane) return { ...row, ...sums, ...last };
    const rooms = roomsOf.all(row.started_at, row.ended_at, row.ended_at) as SessionRoom[];
    return { ...row, thread_name: row.lane === 'primary' ? 'Claude' : `Claude, ${row.lane}`, rooms, ...sums, ...last };
  });
}
