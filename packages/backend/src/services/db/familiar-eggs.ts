// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's eggs: storage, warming, and the hatch's bookkeeping.
// The rules and words live in services/familiar-eggs.ts; the dreaming itself
// lives in services/familiar-hatch.ts.
//
// Eggs are DATA. One exists only once someone lays it (layEgg); a lookup that
// misses answers null. Warmth only ever goes up. Nothing here records what is
// inside: that is decided at the hatch, and not a moment before.

import crypto from 'node:crypto';
import { getDb } from './state.js';
import { listFamiliars, sniffImageType, PORTRAIT_MAX_BYTES } from './familiars.js';
import {
  EGG_TICK_EVERY_MS, WARM_EVERY_MS, familiarComesBy, familiarWarmLine, readyLine, warmLine, warmer,
  type EggState, type WarmerKind,
} from '../familiar-eggs.js';

export interface FamiliarEgg {
  id: string;
  look: string | null;
  giver: string | null;
  laidBy: string;
  warmth: number;
  state: EggState;
  hatchedFamiliarId: string | null;
  /** Why the last hatch did not finish, in plain words. Cleared on the next try. */
  hatchNote: string | null;
  pictureAt: string | null;
  createdAt: string;
  updatedAt: string;
  hatchedAt: string | null;
}

export interface EggEvent {
  id: number;
  eggId: string;
  actor: string;
  kind: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

interface Row {
  id: string; look: string | null; giver: string | null; laid_by: string; warmth: number; state: string;
  hatched_familiar_id: string | null; hatch_note: string | null; picture_at: string | null;
  ticked_at: string; created_at: string; updated_at: string; hatched_at: string | null;
}

/** A hatch that has said nothing for this long died with the house (a restart mid-dream). The egg is ready again. */
const HATCH_GIVES_UP_MS = 10 * 60 * 1000;

const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

function toEgg(r: Row, now = Date.now()): FamiliarEgg {
  let state = (['warming', 'ready', 'hatching', 'hatched'] as const).find((s) => s === r.state) ?? 'warming';
  if (state === 'hatching' && now - new Date(r.updated_at).getTime() > HATCH_GIVES_UP_MS) state = 'ready';
  return {
    id: r.id, look: r.look, giver: r.giver, laidBy: r.laid_by,
    warmth: Math.min(1, Math.max(0, r.warmth)), state,
    hatchedFamiliarId: r.hatched_familiar_id, hatchNote: r.hatch_note, pictureAt: r.picture_at ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at, hatchedAt: r.hatched_at,
  };
}

const SELECT = `SELECT e.*, (SELECT p.updated_at FROM familiar_egg_pictures p WHERE p.egg_id = e.id) AS picture_at FROM familiar_eggs e`;

export function getEgg(id: unknown): FamiliarEgg | null {
  if (typeof id !== 'string' || !id) return null;
  const row = getDb().prepare(`${SELECT} WHERE e.id = ?`).get(id) as Row | undefined;
  return row ? toEgg(row) : null;
}

/** The eggs still in the nest (not yet hatched), oldest first. */
export function listEggs(): FamiliarEgg[] {
  const rows = getDb().prepare(`${SELECT} WHERE e.state != 'hatched' ORDER BY e.created_at, e.rowid`).all() as Row[];
  return rows.map((r) => toEgg(r));
}

function logEggEvent(eggId: string, actor: string, kind: string, detail: Record<string, unknown>, at: string): EggEvent {
  const info = getDb()
    .prepare('INSERT INTO familiar_egg_events (egg_id, actor, kind, detail, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(eggId, actor, kind, JSON.stringify(detail), at);
  return { id: Number(info.lastInsertRowid), eggId, actor, kind, detail, createdAt: at };
}

export function listEggEvents(eggId: string, limit = 40): EggEvent[] {
  const n = Math.max(1, Math.min(200, Math.floor(limit) || 40));
  const rows = getDb()
    .prepare('SELECT * FROM familiar_egg_events WHERE egg_id = ? ORDER BY id DESC LIMIT ?')
    .all(eggId, n) as Array<{ id: number; egg_id: string; actor: string; kind: string; detail: string; created_at: string }>;
  return rows.map((r) => {
    let detail: Record<string, unknown> = {};
    try { detail = JSON.parse(r.detail) as Record<string, unknown>; } catch { /* stays empty */ }
    return { id: r.id, eggId: r.egg_id, actor: r.actor, kind: r.kind, detail, createdAt: r.created_at };
  });
}

/** Somebody brings an egg into the house. */
export function layEgg(actor: string, egg: { look?: unknown; giver?: unknown }, now = new Date()): FamiliarEgg {
  const id = crypto.randomUUID();
  const at = now.toISOString();
  getDb().prepare(`INSERT INTO familiar_eggs (id, look, giver, laid_by, warmth, state, ticked_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, 0, 'warming', ?, ?, ?)`).run(id, text(egg.look, 600), text(egg.giver, 80), actor.slice(0, 40), at, at, at);
  logEggEvent(id, actor, 'laid', {}, at);
  return getEgg(id)!;
}

/** Adds one counted warm and, if that makes it ready, says so. Returns the new warmth. */
function addWarmth(e: FamiliarEgg, actor: string, by: WarmerKind, line: string, at: string): number {
  const warmth = warmer(e.warmth, by);
  const ready = warmth >= 1;
  getDb().prepare('UPDATE familiar_eggs SET warmth = ?, state = ?, updated_at = ? WHERE id = ?')
    .run(warmth, ready ? 'ready' : 'warming', at, e.id);
  logEggEvent(e.id, actor, 'warm', line ? { line } : {}, at);
  if (ready) logEggEvent(e.id, 'house', 'ready', { line: readyLine(Math.random()) }, at);
  return warmth;
}

/**
 * Someone warms an egg by hand: the owner ('owner') or a companion. Each hand
 * counts once per WARM_EVERY_MS; an extra tap still gets a kind word. A ready
 * egg just says it is waiting. Unknown ids answer null.
 */
export function warmEgg(
  id: unknown, actor: string, by: Exclude<WarmerKind, 'familiar'>,
  { now = new Date(), roll = Math.random() }: { now?: Date; roll?: number } = {},
): { egg: FamiliarEgg; counted: boolean; line: string } | null {
  const e = getEgg(id);
  if (!e) return null;
  if (e.state !== 'warming') {
    const line = e.state === 'ready' ? readyLine(roll) : e.state === 'hatching' ? 'It is coming. Hold on.' : 'This one has already hatched.';
    return { egg: e, counted: false, line };
  }
  const at = now.toISOString();
  const last = getDb()
    .prepare("SELECT created_at FROM familiar_egg_events WHERE egg_id = ? AND actor = ? AND kind = 'warm' ORDER BY id DESC LIMIT 1")
    .get(e.id, actor) as { created_at: string } | undefined;
  const counted = !last || now.getTime() - new Date(last.created_at).getTime() >= WARM_EVERY_MS;
  const line = warmLine(counted, roll);
  // Her own warm keeps its line ("You cup the egg..."); a companion's is written in the diary as theirs, by name.
  if (counted) addWarmth(e, actor, by, by === 'owner' ? line : '', at);
  return { egg: getEgg(e.id)!, counted, line };
}

/**
 * The house's egg round: every so often, each familiar may go and curl up
 * around an egg on its own. This is why an egg never needs anyone in
 * particular. `rng` is for tests.
 */
export function warmEggsByFamiliars(now = new Date(), rng: () => number = Math.random): { warmed: number } {
  const at = now.toISOString();
  const eggs = listEggs().filter((e) => e.state === 'warming');
  if (eggs.length === 0) return { warmed: 0 };
  const familiars = listFamiliars();
  let warmed = 0;
  for (const e of eggs) {
    const row = getDb().prepare('SELECT ticked_at FROM familiar_eggs WHERE id = ?').get(e.id) as { ticked_at: string };
    const since = now.getTime() - new Date(row.ticked_at).getTime();
    if (!(since >= EGG_TICK_EVERY_MS)) continue;
    const hours = since / 3_600_000;
    let current = e;
    for (const f of familiars) {
      if (current.state !== 'warming') break;
      if (!familiarComesBy(hours, rng())) continue;
      const name = f.name || (f.species ? `The ${f.species}` : 'A familiar');
      addWarmth(current, f.id, 'familiar', familiarWarmLine(name, rng()), at);
      current = getEgg(e.id)!;
      warmed++;
    }
    getDb().prepare('UPDATE familiar_eggs SET ticked_at = ? WHERE id = ?').run(at, e.id);
  }
  return { warmed };
}

/** Who warmed this egg and how often, most first. */
export function eggWarmers(id: string): Array<{ actor: string; times: number }> {
  const rows = getDb()
    .prepare("SELECT actor, COUNT(*) AS n FROM familiar_egg_events WHERE egg_id = ? AND kind = 'warm' GROUP BY actor ORDER BY n DESC, MIN(id)")
    .all(id) as Array<{ actor: string; n: number }>;
  return rows.map((r) => ({ actor: r.actor, times: r.n }));
}

/** Marks a ready egg as hatching. Answers null unless it was ready (so two taps never hatch twice). */
export function beginHatch(id: unknown, now = new Date()): FamiliarEgg | null {
  const e = getEgg(id);
  if (!e || e.state !== 'ready') return null;
  // A stale 'hatching' row reads as ready (see toEgg), so both states may be taken here.
  const done = getDb().prepare("UPDATE familiar_eggs SET state = 'hatching', hatch_note = NULL, updated_at = ? WHERE id = ? AND state IN ('ready', 'hatching')")
    .run(now.toISOString(), e.id);
  return done.changes ? getEgg(e.id) : null;
}

/** The hatch finished: the egg is open, and who came out of it is on record. */
export function finishHatch(id: string, familiarId: string, line: string | null, now = new Date()): FamiliarEgg | null {
  const at = now.toISOString();
  getDb().prepare("UPDATE familiar_eggs SET state = 'hatched', hatched_familiar_id = ?, hatched_at = ?, updated_at = ? WHERE id = ?")
    .run(familiarId, at, at, id);
  logEggEvent(id, 'house', 'hatched', { familiarId, ...(line ? { line } : {}) }, at);
  return getEgg(id);
}

/** The hatch did not finish. The egg is ready again, with a plain note saying why. */
export function hatchDidNotFinish(id: string, note: string, now = new Date()): FamiliarEgg | null {
  getDb().prepare("UPDATE familiar_eggs SET state = 'ready', hatch_note = ?, updated_at = ? WHERE id = ? AND state = 'hatching'")
    .run(note.slice(0, 300), now.toISOString(), id);
  return getEgg(id);
}

/** Hangs the egg's picture (replacing any old one). png, jpeg or webp only. */
export function setEggPicture(id: unknown, bytes: Buffer, now = new Date()): FamiliarEgg | null {
  const e = getEgg(id);
  if (!e) return null;
  const type = sniffImageType(bytes);
  if (!type || bytes.length > PORTRAIT_MAX_BYTES) throw new Error('An egg picture must be a png, jpeg or webp under 6 MB.');
  getDb().prepare(`INSERT INTO familiar_egg_pictures (egg_id, type, bytes, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(egg_id) DO UPDATE SET type = excluded.type, bytes = excluded.bytes, updated_at = excluded.updated_at`)
    .run(e.id, type, bytes, now.toISOString());
  return getEgg(e.id);
}

export function getEggPicture(id: unknown): { type: string; bytes: Buffer } | null {
  if (typeof id !== 'string' || !id) return null;
  return (getDb().prepare('SELECT type, bytes FROM familiar_egg_pictures WHERE egg_id = ?').get(id) as { type: string; bytes: Buffer } | undefined) ?? null;
}
