// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Notes wall, from the companions' side. A note she sticks up reaches
// the companions' context ONCE, on the next turn after she writes it, and
// then stops riding along, so the wall never turns into a pile they carry
// every turn. The wall itself is always there: `sc note list` reads it.
// A companion's note is signed with the name her Notes app knows, so it
// shows as theirs and not hers.

import { getDb } from './init.js';
import { getConfig, setConfig } from './config.js';

export interface NoteRow {
  id: string;
  text: string;
  color: string;
  timestamp: string;
  /** null = hers (the app never sends one); otherwise a companion's display name. */
  sender: string | null;
}

/** The newest note id already handed to the companions. */
const SEEN_KEY = 'notes.seenThrough';
/** How many new notes one turn carries; more than that waits for `sc note list`. */
export const NOTES_CONTEXT_MAX = 8;
/** How much of one note the context shows. */
export const NOTE_CONTEXT_CHARS = 240;

export function listNotes(): NoteRow[] {
  return getDb()
    .prepare('SELECT id, text, color, timestamp, sender FROM notes ORDER BY id DESC')
    .all() as NoteRow[];
}

/**
 * The name a companion's note is signed with: their display name, found by
 * their id (which is their slug). Her Notes app tells notes apart by these
 * names. Null when no companion here answers to it.
 */
export function noteSenderFor(slug: string): string | null {
  const key = slug.trim();
  if (!key) return null;
  const row = getDb()
    .prepare('SELECT display_name FROM companions WHERE id = ? LIMIT 1')
    .get(key) as { display_name?: string } | undefined;
  return row?.display_name?.trim() || null;
}

const idNum = (id: string) => Number(id) || 0;

/**
 * Pure: whether this turn may see (and use up) her new notes. "The very next
 * turn" means the next turn in her own rooms: a Discord or Telegram turn, a
 * guest's turn, or a room that left Notes at home skips them and leaves them
 * unseen, so they wait for a room that's hers.
 */
export function notesRideAlong(turn: {
  platform: string;
  audience?: { kind: string } | null;
  packedHome?: boolean;
}): boolean {
  if (turn.platform === 'discord' || turn.platform === 'telegram') return false;
  if (turn.audience?.kind === 'guest') return false;
  return !turn.packedHome;
}

/** Pure: her notes newer than `seenThrough`, oldest first. */
export function newNotesSince(notes: readonly NoteRow[], seenThrough: number): NoteRow[] {
  return notes
    .filter((n) => !n.sender && idNum(n.id) > seenThrough)
    .sort((a, b) => idNum(a.id) - idNum(b.id));
}

/**
 * Her notes the companions haven't been handed yet, and marks them handed.
 * Each note comes through once; the wall keeps them all.
 */
export function takeNewNotes({ peek = false }: { peek?: boolean } = {}): NoteRow[] {
  const seen = Number(getConfig(SEEN_KEY)) || 0;
  const fresh = newNotesSince(listNotes(), seen);
  if (fresh.length && !peek) setConfig(SEEN_KEY, fresh[fresh.length - 1].id);
  return fresh;
}

function ago(fromIso: string, now: Date): string {
  const minutes = Math.round((now.getTime() - Date.parse(fromIso)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > NOTE_CONTEXT_CHARS ? `${flat.slice(0, NOTE_CONTEXT_CHARS - 1)}…` : flat;
}

/** Pure: the lines for new notes, or '' when there are none (nothing to carry). */
export function notesContext(fresh: readonly NoteRow[], userName: string, now: Date): string {
  if (fresh.length === 0) return '';
  const shown = fresh.slice(-NOTES_CONTEXT_MAX);
  const lines = [`New on ${userName}'s Notes wall since you last looked${fresh.length > shown.length ? ` (latest ${shown.length} of ${fresh.length}; \`sc note list\` has the rest)` : ''}:`];
  for (const n of shown) lines.push(`- ${ago(n.timestamp, now)} · id ${n.id}: "${clip(n.text)}"`);
  lines.push('You see each note once. Answer it here, or leave one back with `sc note "<text>" --as <your slug>`.');
  return lines.join('\n');
}
