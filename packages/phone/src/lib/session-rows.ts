// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The house's /api/sessions returns real session_history rows (snake_case,
// joined to thread name + per-session usage totals). The Sessions screen was
// written expecting Claude SDK session files (sessionId, summary,
// fileSize), so it read `s.sessionId.slice` on undefined and took the whole
// app down. This maps the house's actual shape into what the card shows, and
// tolerates any field being absent.

export interface SessionHistoryRow {
  id: string;
  thread_id?: string | null;
  session_id?: string | null;
  session_type?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  end_reason?: string | null;
  thread_name?: string | null;
  platform?: string | null;
  usage_turns?: number | null;
  usage_input_tokens?: number | null;
  usage_output_tokens?: number | null;
  usage_cache_read_tokens?: number | null;
  usage_cache_creation_tokens?: number | null;
  usage_cost_usd?: number | null;
  last_context_tokens?: number | null;
  last_context_window?: number | null;
  /** Only on a session that serves every room: how many turns each room took. */
  rooms?: { name: string | null; turns: number }[] | null;
}

export interface SessionCard {
  key: string;
  shortId: string;
  title: string;
  platform: string | null;
  startedMs: number | null;
  endedMs: number | null;
  open: boolean;
  endReason: string | null;
  turns: number;
  outputTokens: number | null;
  costUsd: number | null;
  contextTokens: number | null;
  contextPercent: number | null;
  /** "Living Room (824), Kitchen (107)", or null for a session that is one room's own. */
  rooms: string | null;
}

// SQLite datetime('now') stores "YYYY-MM-DD HH:MM:SS" in UTC with no zone.
function parseWhen(v?: string | null): number | null {
  if (!v) return null;
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v.replace(' ', 'T')}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** "Dec 12 to Dec 21", "Dec 21 to now", or "Dec 21, 7:23 PM to 8:09 PM" inside one day. */
export function sessionSpan(startedMs: number, endedMs: number | null): string {
  const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const time = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (endedMs == null) return `${day(startedMs)} to now`;
  if (new Date(startedMs).toDateString() === new Date(endedMs).toDateString()) {
    return `${day(startedMs)}, ${time(startedMs)} to ${time(endedMs)}`;
  }
  return `${day(startedMs)} to ${day(endedMs)}`;
}

export function toSessionCard(r: SessionHistoryRow): SessionCard {
  const ctx = r.last_context_tokens ?? null;
  const win = r.last_context_window ?? null;
  const pct = ctx != null && win ? Math.max(0, Math.min(100, Math.round((ctx / win) * 100))) : null;
  const startedMs = parseWhen(r.started_at);
  const endedMs = parseWhen(r.ended_at);
  // One session serving every room has no room to be named after, so its dates are its name.
  const title = r.rooms && startedMs != null
    ? `${r.thread_name || 'Session'} · ${sessionSpan(startedMs, endedMs)}`
    : r.thread_name || 'Untitled session';
  return {
    key: r.id ?? r.session_id ?? Math.random().toString(36),
    shortId: (r.session_id ?? '').slice(0, 8),
    title,
    platform: r.platform ?? null,
    startedMs,
    endedMs,
    open: !r.ended_at,
    endReason: r.end_reason ?? null,
    turns: r.usage_turns ?? 0,
    outputTokens: r.usage_output_tokens ?? null,
    costUsd: r.usage_cost_usd ?? null,
    contextTokens: ctx,
    contextPercent: pct,
    rooms: r.rooms?.length ? r.rooms.map((x) => `${x.name || 'A deleted room'} (${x.turns})`).join(', ') : null,
  };
}
