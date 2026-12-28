// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Companion journal. With a brain connected, entries live in the brain (the
// Mind API's journals and dreams); with none, in the house (house-journal.ts).
// Ids say which: j:/d: are the brain's, h: the house's. Entries written before
// a brain was connected stay where they are and are listed with the rest.

import { memoryReceipt } from '../memory-ledger.js';
import { mindUrl, mindKey } from '../mind-secrets.js';
import { errMessage } from '../../util/errors.js';
import { anchorHouseEntry, deleteHouseEntry, editHouseEntry, houseEntry, isHouseEntry, listHouseEntries, recallHouseEntry, writeHouseEntry } from './house-journal.js';

/** Whether new entries go to a connected brain. */
export const journalInBrain = (): boolean => !!mindUrl() && !!mindKey();

export interface JournalEntry {
  id: string;
  companion_id: string;
  entry_type: 'journal' | 'dream';
  content: string;
  dream_type: string | null;
  emerged_question: string | null;
  vividness: number | null;
  anchored_at: string | null;
  last_recalled_at: string | null;
  created_at: string;
  effective_vividness: number | null;
}

interface RemoteJournal { id: number; entry_date: string; content: string; created_at: string; companion: string | null }
interface RemoteDream {
  id: number; dream_date: string; content: string; created_at: string; companion: string | null;
  vividness: number | null; anchored_at: string | null; last_recalled_at: string | null;
  dream_type: string | null; emerged_question: string | null; effective_vividness: number | null;
}

export class JournalRemoteError extends Error {
  constructor(message: string) { super(message); this.name = 'JournalRemoteError'; }
}

async function remoteFetch(path: string, init?: RequestInit): Promise<unknown | null> {
  try {
    const response = await fetch(`${mindUrl()}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${mindKey()}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new JournalRemoteError(`Mind API request failed with status ${response.status}.`);
    if (response.status === 204) return null;
    return response.json();
  } catch (error) {
    if (error instanceof JournalRemoteError) throw error;
    throw new JournalRemoteError(`Could not reach the Mind API: ${errMessage(error)}`);
  }
}

function parseId(id: string): { kind: 'journal' | 'dream'; remoteId: number } | null {
  const match = /^(j|d):([1-9]\d*)$/.exec(id);
  if (!match) return null;
  return { kind: match[1] === 'j' ? 'journal' : 'dream', remoteId: Number(match[2]) };
}

function mapJournal(row: RemoteJournal): JournalEntry {
  return { id: `j:${row.id}`, companion_id: row.companion || '', entry_type: 'journal', content: row.content,
    dream_type: null, emerged_question: null, vividness: null, anchored_at: null, last_recalled_at: null,
    created_at: row.entry_date || row.created_at, effective_vividness: null };
}

function mapDream(row: RemoteDream): JournalEntry {
  return { id: `d:${row.id}`, companion_id: row.companion || '', entry_type: 'dream', content: row.content,
    dream_type: row.dream_type, emerged_question: row.emerged_question, vividness: row.vividness,
    anchored_at: row.anchored_at, last_recalled_at: row.last_recalled_at,
    created_at: row.dream_date || row.created_at, effective_vividness: row.effective_vividness };
}

export function effectiveVividness(entry: JournalEntry): number | null {
  return entry.entry_type === 'dream' ? entry.effective_vividness : null;
}

export async function createJournalEntry(entry: {
  id: string; companionId: string; entryType?: 'journal' | 'dream'; content: string;
  dreamType?: string | null; emergedQuestion?: string | null;
}): Promise<JournalEntry> {
  const entryType = entry.entryType === 'dream' ? 'dream' : 'journal';
  if (!journalInBrain()) {
    const kept = writeHouseEntry({ ...entry, entryType });
    memoryReceipt({ actor: entry.companionId, action: `journal.${entryType}.create`, subjectType: 'journal_entry', subjectId: kept.id, detail: `Created a ${entryType} entry.` });
    return kept;
  }
  const path = entryType === 'dream' ? '/api/dreams' : '/api/journals';
  const body = entryType === 'dream'
    ? { content: entry.content, companion: entry.companionId, dream_type: entry.dreamType || 'processing', emerged_question: entry.emergedQuestion || null }
    : { content: entry.content, companion: entry.companionId };
  const row = await remoteFetch(path, { method: 'POST', body: JSON.stringify(body) });
  const created = entryType === 'dream' ? mapDream(row as RemoteDream) : mapJournal(row as RemoteJournal);
  memoryReceipt({ actor: entry.companionId, action: `journal.${entryType}.create`, subjectType: 'journal_entry', subjectId: created.id, detail: `Created a ${entryType} entry.` });
  return created;
}

export async function getJournalEntry(id: string): Promise<JournalEntry | null> {
  if (isHouseEntry(id)) return houseEntry(id);
  if (!journalInBrain()) return null;
  const parsed = parseId(id);
  if (!parsed) return null;
  const family = parsed.kind === 'journal' ? 'journals' : 'dreams';
  const row = await remoteFetch(`/api/${family}/${parsed.remoteId}`);
  if (!row) return null;
  return parsed.kind === 'journal' ? mapJournal(row as RemoteJournal) : mapDream(row as RemoteDream);
}

export async function listJournalEntries(opts?: {
  companionId?: string; entryType?: 'journal' | 'dream'; limit?: number; offset?: number;
}): Promise<{ entries: JournalEntry[]; total: number }> {
  const query = opts?.companionId ? `?companion=${encodeURIComponent(opts.companionId)}` : '';
  // The remote API supplies at most 100 rows per family; pagination is local after the merge.
  const brain = journalInBrain();
  const [journals, dreams] = await Promise.all([
    !brain || opts?.entryType === 'dream' ? Promise.resolve([]) : remoteFetch(`/api/journals${query}`),
    !brain || opts?.entryType === 'journal' ? Promise.resolve([]) : remoteFetch(`/api/dreams${query}`),
  ]);
  const entries = [...listHouseEntries(opts), ...(journals as RemoteJournal[]).map(mapJournal), ...(dreams as RemoteDream[]).map(mapDream)]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const offset = opts?.offset ?? 0;
  return { entries: entries.slice(offset, offset + (opts?.limit ?? 50)), total: entries.length };
}

export async function recallJournalEntry(id: string): Promise<JournalEntry | null> {
  const entry = await getJournalEntry(id);
  if (!entry) return null;
  const parsed = parseId(id);
  const recalled = !parsed ? recallHouseEntry(id)! : parsed.kind === 'journal' ? entry
    : mapDream(await remoteFetch(`/api/dreams/${parsed.remoteId}/recall`, { method: 'POST' }) as RemoteDream);
  memoryReceipt({ actor: entry.companion_id, action: 'journal.recall', subjectType: 'journal_entry', subjectId: id, detail: 'Recalled a journal entry.' });
  return recalled;
}

export async function anchorJournalEntry(id: string): Promise<JournalEntry | null> {
  const entry = await getJournalEntry(id);
  if (!entry) return null;
  const parsed = parseId(id);
  const anchored = !parsed ? anchorHouseEntry(id)! : parsed.kind === 'journal' ? entry
    : mapDream(await remoteFetch(`/api/dreams/${parsed.remoteId}/anchor`, { method: 'POST' }) as RemoteDream);
  memoryReceipt({ actor: entry.companion_id, action: 'journal.anchor', subjectType: 'journal_entry', subjectId: id, detail: 'Anchored a journal entry.' });
  return anchored;
}

export async function updateJournalEntry(id: string, content: string): Promise<JournalEntry | null> {
  const entry = await getJournalEntry(id);
  if (!entry) return null;
  const parsed = parseId(id);
  let updated: JournalEntry;
  if (parsed) {
    const family = parsed.kind === 'journal' ? 'journals' : 'dreams';
    const row = await remoteFetch(`/api/${family}/${parsed.remoteId}`, { method: 'PUT', body: JSON.stringify({ content }) });
    updated = parsed.kind === 'journal' ? mapJournal(row as RemoteJournal) : mapDream(row as RemoteDream);
  } else updated = editHouseEntry(id, content)!;
  memoryReceipt({ actor: entry.companion_id, action: 'journal.update', subjectType: 'journal_entry', subjectId: id, detail: 'Updated a journal entry.' });
  return updated;
}

export async function deleteJournalEntry(id: string): Promise<boolean> {
  const entry = await getJournalEntry(id);
  if (!entry) return false;
  const parsed = parseId(id);
  if (parsed) await remoteFetch(`/api/${parsed.kind === 'journal' ? 'journals' : 'dreams'}/${parsed.remoteId}`, { method: 'DELETE' });
  else deleteHouseEntry(id);
  memoryReceipt({ actor: entry.companion_id || 'house', action: 'journal.delete', subjectType: 'journal_entry', subjectId: id, detail: 'Deleted a journal entry.' });
  return true;
}
