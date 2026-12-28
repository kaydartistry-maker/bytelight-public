// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The journal kept in the house itself, for a house with no brain connected.
 *
 * journal.ts decides where an entry goes; this only keeps them. Dreams follow
 * the brain's own rule: they start at 100, fade four points a day since they
 * were written or last read, gain fifteen when read, and stop fading once
 * anchored. Entries stay here if a brain is connected later, and still show.
 */
import crypto from 'node:crypto';
import { getDb } from './init.js';
import type { JournalEntry } from './journal.js';

const DAY_MS = 86_400_000;
const FADES_PER_DAY = 4;
const RECALL_GAIN = 15;

type Row = Omit<JournalEntry, 'effective_vividness'>;

export const isHouseEntry = (id: string): boolean => id.startsWith('h:');

function vividnessNow(row: Row, now: number): number | null {
  if (row.entry_type !== 'dream') return null;
  const from = row.vividness ?? 100;
  if (row.anchored_at) return from;
  const since = Date.parse(row.last_recalled_at ?? row.created_at);
  return Math.max(0, Math.round(from - Math.max(0, (now - since) / DAY_MS) * FADES_PER_DAY));
}

const shown = (row: Row, now = Date.now()): JournalEntry => ({ ...row, effective_vividness: vividnessNow(row, now) });

export function houseEntry(id: string, now = Date.now()): JournalEntry | null {
  const row = getDb().prepare('SELECT * FROM house_journal WHERE id = ?').get(id) as Row | undefined;
  return row ? shown(row, now) : null;
}

export function writeHouseEntry(e: {
  companionId: string; entryType: 'journal' | 'dream'; content: string; dreamType?: string | null; emergedQuestion?: string | null;
}, now = new Date()): JournalEntry {
  const id = `h:${crypto.randomUUID()}`;
  const dream = e.entryType === 'dream';
  getDb().prepare(
    `INSERT INTO house_journal (id, companion_id, entry_type, content, dream_type, emerged_question, vividness, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, e.companionId, e.entryType, e.content, dream ? e.dreamType || 'processing' : null, dream ? e.emergedQuestion || null : null, dream ? 100 : null, now.toISOString());
  return houseEntry(id, now.getTime())!;
}

export function listHouseEntries(opts: { companionId?: string; entryType?: 'journal' | 'dream' } = {}): JournalEntry[] {
  const where: string[] = [];
  const args: string[] = [];
  if (opts.companionId) { where.push('companion_id = ?'); args.push(opts.companionId); }
  if (opts.entryType) { where.push('entry_type = ?'); args.push(opts.entryType); }
  const rows = getDb().prepare(`SELECT * FROM house_journal ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC`).all(...args) as Row[];
  return rows.map((r) => shown(r));
}

export function recallHouseEntry(id: string, now = new Date()): JournalEntry | null {
  const e = houseEntry(id, now.getTime());
  if (!e || e.entry_type !== 'dream' || e.anchored_at) return e;
  getDb().prepare('UPDATE house_journal SET vividness = ?, last_recalled_at = ? WHERE id = ?')
    .run(Math.min(100, (e.effective_vividness ?? 0) + RECALL_GAIN), now.toISOString(), id);
  return houseEntry(id, now.getTime());
}

export function anchorHouseEntry(id: string, now = new Date()): JournalEntry | null {
  const e = houseEntry(id, now.getTime());
  if (!e || e.entry_type !== 'dream' || e.anchored_at) return e;
  getDb().prepare('UPDATE house_journal SET vividness = ?, anchored_at = ? WHERE id = ?').run(e.effective_vividness, now.toISOString(), id);
  return houseEntry(id, now.getTime());
}

export function editHouseEntry(id: string, content: string): JournalEntry | null {
  getDb().prepare('UPDATE house_journal SET content = ? WHERE id = ?').run(content, id);
  return houseEntry(id);
}

export function deleteHouseEntry(id: string): boolean {
  return getDb().prepare('DELETE FROM house_journal WHERE id = ?').run(id).changes > 0;
}
