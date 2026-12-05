// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Shiny things, stored: each familiar's hoard, the gifts waiting for the
// owner, and her cabinet of the ones she kept. Rules and words live in
// services/familiar-shiny.ts.

import { getDb } from './state.js';
import { getFamiliar, listFamiliars, logFamiliarEvent, saveFamiliarBody, subjectOf, type Familiar } from './familiars.js';
import {
  FIND_CHANCE_PER_HOUR, FOUND_THINGS, GIFTS_WAITING_MAX, GIFT_CHANCE_PER_HOUR, GIFT_TRUST, HOARD_MAX,
  OVERHEAR_CHANCE, OVERHEAR_EVERY_MS, SHINY_TICK_EVERY_MS,
  across, foundLine, giftedBody, keptLine, leftForYouLine, letKeepLine, overheardLine, shiniestWord, takeGift, takeLine,
  whoOverhears, type GiftOutcome,
} from '../familiar-shiny.js';

export type TrinketKind = 'overheard' | 'found' | 'given';

export interface Trinket {
  id: number;
  familiarId: string;
  content: string;
  kind: TrinketKind;
  fromActor: string | null;
  sparkle: number;
  treasured: boolean;
  foundAt: string;
  offeredAt: string | null;
  keptAt: string | null;
}

interface Row {
  id: number; familiar_id: string; content: string; kind: string; from_actor: string | null; sparkle: number;
  treasured: number; found_at: string; offered_at: string | null; kept_at: string | null;
}

const toTrinket = (r: Row): Trinket => ({
  id: r.id, familiarId: r.familiar_id, content: r.content,
  kind: (['overheard', 'found', 'given'] as const).find((k) => k === r.kind) ?? 'found',
  fromActor: r.from_actor, sparkle: r.sparkle, treasured: !!r.treasured,
  foundAt: r.found_at, offeredAt: r.offered_at, keptAt: r.kept_at,
});

/** What a familiar still has (not counting what she kept), newest first. */
export function listHoard(familiarId: string, limit = HOARD_MAX): Trinket[] {
  const rows = getDb().prepare('SELECT * FROM familiar_trinkets WHERE familiar_id = ? AND kept_at IS NULL ORDER BY id DESC LIMIT ?')
    .all(familiarId, Math.max(1, Math.min(200, limit))) as Row[];
  return rows.map(toTrinket);
}

/** Gifts left out for her and not looked at yet, oldest first. */
export function listGiftsWaiting(): Trinket[] {
  const rows = getDb().prepare('SELECT * FROM familiar_trinkets WHERE offered_at IS NOT NULL AND kept_at IS NULL ORDER BY offered_at, id').all() as Row[];
  return rows.map(toTrinket);
}

/** Her cabinet: everything she kept, newest first. */
export function listCabinet(limit = 100): Trinket[] {
  const rows = getDb().prepare('SELECT * FROM familiar_trinkets WHERE kept_at IS NOT NULL ORDER BY kept_at DESC, id DESC LIMIT ?')
    .all(Math.max(1, Math.min(500, limit))) as Row[];
  return rows.map(toTrinket);
}

export function getTrinket(id: unknown): Trinket | null {
  const n = typeof id === 'number' ? id : typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : NaN;
  if (!Number.isInteger(n)) return null;
  const row = getDb().prepare('SELECT * FROM familiar_trinkets WHERE id = ?').get(n) as Row | undefined;
  return row ? toTrinket(row) : null;
}

/** Adds a thing to a hoard. A full hoard drops its dullest unloved thing to make room. A duplicate is ignored. */
function addToHoard(familiarId: string, content: string, kind: TrinketKind, at: string, opts: { from?: string; sparkle?: number; treasured?: boolean } = {}): Trinket | null {
  const db = getDb();
  const dup = db.prepare('SELECT id FROM familiar_trinkets WHERE familiar_id = ? AND kept_at IS NULL AND lower(content) = lower(?)').get(familiarId, content);
  if (dup) return null;
  const count = (db.prepare('SELECT COUNT(*) AS n FROM familiar_trinkets WHERE familiar_id = ? AND kept_at IS NULL').get(familiarId) as { n: number }).n;
  if (count >= HOARD_MAX) {
    const dullest = db.prepare(`SELECT id FROM familiar_trinkets WHERE familiar_id = ? AND kept_at IS NULL AND offered_at IS NULL AND treasured = 0
      ORDER BY sparkle ASC, id ASC LIMIT 1`).get(familiarId) as { id: number } | undefined;
    if (!dullest) return null; // a hoard of nothing but treasures keeps them all
    db.prepare('DELETE FROM familiar_trinkets WHERE id = ?').run(dullest.id);
  }
  const info = db.prepare(`INSERT INTO familiar_trinkets (familiar_id, content, kind, from_actor, sparkle, treasured, found_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(familiarId, content.slice(0, 160), kind, opts.from ?? null, opts.sparkle ?? 1, opts.treasured ? 1 : 0, at);
  return getTrinket(Number(info.lastInsertRowid));
}

function clockOf(familiarId: string): { ticked_at: string; overheard_at: string | null } | null {
  return (getDb().prepare('SELECT ticked_at, overheard_at FROM familiar_shiny_clock WHERE familiar_id = ?').get(familiarId) as { ticked_at: string; overheard_at: string | null } | undefined) ?? null;
}

function setClock(familiarId: string, fields: { ticked_at?: string; overheard_at?: string }, at: string): void {
  getDb().prepare(`INSERT INTO familiar_shiny_clock (familiar_id, ticked_at, overheard_at) VALUES (?, ?, ?)
    ON CONFLICT(familiar_id) DO UPDATE SET ticked_at = COALESCE(?, ticked_at), overheard_at = COALESCE(?, overheard_at)`)
    .run(familiarId, fields.ticked_at ?? at, fields.overheard_at ?? null, fields.ticked_at ?? null, fields.overheard_at ?? null);
}

/**
 * A message was said in the house. Now and then a familiar overhears its
 * shiniest word and carries it off. Cheap to call on every message: the dice
 * roll before anything is read. Returns what was taken, if anything.
 */
export function overhear(text: string, { now = new Date(), rng = Math.random }: { now?: Date; rng?: () => number } = {}): Trinket | null {
  if (rng() >= OVERHEAR_CHANCE) return null;
  const word = shiniestWord(text);
  if (!word) return null;
  const at = now.toISOString();
  const listening = listFamiliars().filter((f) => {
    const c = clockOf(f.id);
    return f.mood !== 'sleepy' && (!c?.overheard_at || now.getTime() - new Date(c.overheard_at).getTime() >= OVERHEAR_EVERY_MS);
  });
  const f = whoOverhears(listening, rng());
  if (!f) return null;
  const t = addToHoard(f.id, word, 'overheard', at, { sparkle: 1.2 });
  if (!t) return null;
  setClock(f.id, { overheard_at: at }, at);
  logFamiliarEvent(f.id, f.id, 'overheard', { thing: word, line: overheardLine(subjectOf(f), word, rng()) }, at);
  return t;
}

/**
 * The house's shiny round: now and then a familiar finds something lying
 * around, and one who trusts her may leave her something from its hoard.
 */
export function shinyRound(now = new Date(), rng: () => number = Math.random): { found: number; offered: number } {
  const at = now.toISOString();
  let found = 0;
  let offered = 0;
  for (const f of listFamiliars()) {
    const c = clockOf(f.id);
    if (!c) { setClock(f.id, { ticked_at: at }, at); continue; }
    const since = now.getTime() - new Date(c.ticked_at).getTime();
    if (!(since >= SHINY_TICK_EVERY_MS)) continue;
    const hours = Math.min(since / 3_600_000, 24 * 7);
    if (rng() < across(hours, FIND_CHANCE_PER_HOUR)) {
      const thing = FOUND_THINGS[Math.floor(rng() * FOUND_THINGS.length) % FOUND_THINGS.length];
      if (addToHoard(f.id, thing, 'found', at, { sparkle: 0.8 + rng() * 0.6 })) {
        logFamiliarEvent(f.id, f.id, 'found', { thing, line: foundLine(subjectOf(f), thing, rng()) }, at);
        found++;
      }
    }
    if (f.chemistry.trust >= GIFT_TRUST && listGiftsWaiting().length < GIFTS_WAITING_MAX && rng() < across(hours, GIFT_CHANCE_PER_HOUR)) {
      if (offerSomething(f, at, rng)) offered++;
    }
    setClock(f.id, { ticked_at: at }, at);
  }
  return { found, offered };
}

/** Leaves her the shiniest thing it can bear to part with (never a treasure, never her own gift back). */
function offerSomething(f: Familiar, at: string, rng: () => number): Trinket | null {
  const row = getDb().prepare(`SELECT * FROM familiar_trinkets WHERE familiar_id = ? AND kept_at IS NULL AND offered_at IS NULL AND treasured = 0
    ORDER BY sparkle DESC, id DESC LIMIT 1`).get(f.id) as Row | undefined;
  if (!row) return null;
  getDb().prepare('UPDATE familiar_trinkets SET offered_at = ? WHERE id = ?').run(at, row.id);
  logFamiliarEvent(f.id, f.id, 'left-a-gift', { thing: row.content, line: leftForYouLine(subjectOf(f), rng()) }, at);
  return getTrinket(row.id);
}

/**
 * She answers a gift: keep it (it goes in her cabinet) or let them keep it
 * (it goes back in the hoard as a treasure, never to be dropped). Either
 * answer is a good one. Unknown or already-answered gifts answer null.
 */
export function answerGift(id: unknown, keep: boolean, { now = new Date(), roll = Math.random() }: { now?: Date; roll?: number } = {}): { trinket: Trinket; line: string } | null {
  const t = getTrinket(id);
  if (!t || !t.offeredAt || t.keptAt) return null;
  const f = getFamiliar(t.familiarId);
  const at = now.toISOString();
  if (keep) getDb().prepare('UPDATE familiar_trinkets SET kept_at = ? WHERE id = ?').run(at, t.id);
  else getDb().prepare('UPDATE familiar_trinkets SET offered_at = NULL, treasured = 1 WHERE id = ?').run(t.id);
  const line = f ? (keep ? keptLine(subjectOf(f), roll) : letKeepLine(subjectOf(f), roll)) : '';
  if (f) logFamiliarEvent(f.id, 'owner', keep ? 'gift-kept' : 'gift-returned', { thing: t.content, line }, at);
  return { trinket: getTrinket(t.id)!, line };
}

/**
 * Someone gives a familiar something: the owner ('owner') or a companion.
 * Its favorite thing is always loved; anything else depends on how it feels.
 * Turned down costs nothing. Unknown familiars answer null.
 */
export function giveToFamiliar(
  id: unknown, actor: string, thing: string,
  { now = new Date(), roll = Math.random(), lineRoll = Math.random() }: { now?: Date; roll?: number; lineRoll?: number } = {},
): { familiar: Familiar; outcome: GiftOutcome; line: string } | null {
  const f = getFamiliar(id);
  const what = thing.trim().slice(0, 160);
  if (!f || !what) return null;
  const at = now.toISOString();
  const outcome = takeGift(f.chemistry, what, f.favoriteOffering, roll);
  if (outcome !== 'declined') {
    addToHoard(f.id, what, 'given', at, { from: actor, sparkle: outcome === 'loved' ? 2 : 1.5, treasured: true });
    saveFamiliarBody(f.id, giftedBody(f.chemistry, f.temperament, outcome), at);
  }
  const line = takeLine(subjectOf(f), outcome, what, lineRoll);
  logFamiliarEvent(f.id, actor, 'gave', { thing: what, outcome, line }, at);
  return { familiar: getFamiliar(f.id)!, outcome, line };
}
