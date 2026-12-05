// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Familiars with each other, stored: the bond between each pair, the visits
// the house tick sends them on, the playdates she sets up, and the treasure
// two of them both claim. Rules and words live in services/familiar-social.ts.

import { getDb } from './state.js';
import { getFamiliar, listFamiliars, logFamiliarEvent, saveFamiliarBody, subjectOf, type Familiar } from './familiars.js';
import { across } from '../familiar-shiny.js';
import {
  BOND_CHANGE, SOCIAL_TICK_EVERY_MS, VISIT_CHANCE_PER_HOUR, chooseVisit, visitLine, visitedBody, whoToVisit,
  type Side, type VisitKind,
} from '../familiar-social.js';

const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);
const clamp = (n: number) => Math.max(-1, Math.min(1, n));

export interface Bond { otherId: string; affinity: number; note: string | null }

export function getBond(x: string, y: string): { affinity: number; note: string | null } {
  const [a, b] = pair(x, y);
  const row = getDb().prepare('SELECT affinity, note FROM familiar_bonds WHERE a = ? AND b = ?').get(a, b) as { affinity: number; note: string | null } | undefined;
  return row ?? { affinity: 0, note: null };
}

/** Sets how two familiars feel about each other. A note, if given, replaces the old one; leave it out to keep it. */
export function setBond(x: string, y: string, affinity: number, note?: string | null, now = new Date()): { affinity: number; note: string | null } {
  if (x === y) throw new Error('A familiar cannot have a bond with itself.');
  const [a, b] = pair(x, y);
  const keepNote = note === undefined;
  getDb().prepare(`INSERT INTO familiar_bonds (a, b, affinity, note, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(a, b) DO UPDATE SET affinity = excluded.affinity, note = CASE WHEN ? THEN familiar_bonds.note ELSE excluded.note END, updated_at = excluded.updated_at`)
    .run(a, b, clamp(affinity), keepNote ? null : (note ?? '').trim().slice(0, 200) || null, now.toISOString(), keepNote ? 1 : 0);
  return getBond(a, b);
}

/** How a familiar stands with everyone else in the house (housemates it has no history with read as 0). */
export function listBonds(id: string): Bond[] {
  return listFamiliars().filter((f) => f.id !== id).map((f) => ({ otherId: f.id, ...getBond(id, f.id) }));
}

// ---------------------------------------------------------------------------
// Treasures, for visits: what one could spare, and what two both claim.

function spareOf(id: string): { id: number; content: string } | null {
  return (getDb().prepare(`SELECT id, content FROM familiar_trinkets WHERE familiar_id = ? AND kept_at IS NULL AND offered_at IS NULL AND treasured = 0
    ORDER BY sparkle DESC, id DESC LIMIT 1`).get(id) as { id: number; content: string } | undefined) ?? null;
}
function contestedOf(id: string): { id: number; content: string } | null {
  return (getDb().prepare('SELECT id, content FROM familiar_trinkets WHERE familiar_id = ? AND kept_at IS NULL AND offered_at IS NULL AND contested = 1 ORDER BY id LIMIT 1')
    .get(id) as { id: number; content: string } | undefined) ?? null;
}
const moveTrinket = (trinketId: number, to: string) => getDb().prepare('UPDATE familiar_trinkets SET familiar_id = ? WHERE id = ?').run(to, trinketId);

/** Puts a treasure in a hoard (for seeding canon): never dropped, and if contested, up for stealing. */
export function placeTreasure(familiarId: string, content: string, { contested = false, now = new Date() }: { contested?: boolean; now?: Date } = {}): number | null {
  if (!getFamiliar(familiarId) || !content.trim()) return null;
  const info = getDb().prepare(`INSERT INTO familiar_trinkets (familiar_id, content, kind, sparkle, treasured, found_at, contested)
    VALUES (?, ?, 'found', 3, 1, ?, ?)`).run(familiarId, content.trim().slice(0, 160), now.toISOString(), contested ? 1 : 0);
  return Number(info.lastInsertRowid);
}

// ---------------------------------------------------------------------------
// Visits.

const sideOf = (f: Familiar, claims: boolean): Side => ({
  subject: subjectOf(f), mood: f.mood, chemistry: f.chemistry,
  spare: spareOf(f.id)?.content ?? null,
  contested: claims ? contestedOf(f.id)?.content ?? null : null,
});

/**
 * One familiar goes to see another. Returns what happened, or null for an
 * unknown or identical pair. `invitedBy` is a display name ('You') when she
 * set it up.
 */
export function visit(
  fromId: unknown, toId: unknown,
  { now = new Date(), rand = Math.random, invitedBy }: { now?: Date; rand?: () => number; invitedBy?: string } = {},
): { kind: VisitKind; line: string; affinity: number } | null {
  const a = getFamiliar(fromId);
  const b = getFamiliar(toId);
  if (!a || !b || a.id === b.id) return null;
  const at = now.toISOString();
  const bond = getBond(a.id, b.id);
  // A contested treasure only counts if the visitor is one of its claimants: it was stolen from them once, or they are rivals.
  const sa = sideOf(a, false);
  const sb = sideOf(b, bond.affinity <= -0.25 || !!bond.note);
  const kind = chooseVisit(sa, sb, bond.affinity, rand());
  const things: { thing?: string; other?: string } = {};
  if (kind === 'steal') {
    const t = contestedOf(b.id);
    if (t) { moveTrinket(t.id, a.id); things.thing = t.content; }
  } else if (kind === 'gift') {
    const t = spareOf(a.id);
    if (t) { moveTrinket(t.id, b.id); things.thing = t.content; }
  } else if (kind === 'trade') {
    const ta = spareOf(a.id);
    const tb = spareOf(b.id);
    if (ta && tb) { moveTrinket(ta.id, b.id); moveTrinket(tb.id, a.id); things.thing = ta.content; things.other = tb.content; }
  }
  const settled: VisitKind = (kind === 'steal' || kind === 'gift' || kind === 'trade') && !things.thing ? 'company' : kind;
  const affinity = setBond(a.id, b.id, bond.affinity + BOND_CHANGE[settled], undefined, now).affinity;
  saveFamiliarBody(a.id, visitedBody(a.chemistry, settled), at);
  saveFamiliarBody(b.id, visitedBody(b.chemistry, settled, settled === 'steal'), at);
  const line = visitLine(settled, subjectOf(a), subjectOf(b), rand(), things, invitedBy);
  logFamiliarEvent(a.id, invitedBy ? 'owner' : a.id, 'visit', { with: b.id, visit: settled, line }, at);
  return { kind: settled, line, affinity };
}

function clockOf(id: string): string | null {
  return (getDb().prepare('SELECT ticked_at FROM familiar_social_clock WHERE familiar_id = ?').get(id) as { ticked_at: string } | undefined)?.ticked_at ?? null;
}
const setClock = (id: string, at: string) => getDb().prepare(`INSERT INTO familiar_social_clock (familiar_id, ticked_at) VALUES (?, ?)
  ON CONFLICT(familiar_id) DO UPDATE SET ticked_at = excluded.ticked_at`).run(id, at);

/** The house's social round: now and then, a familiar goes and finds someone. */
export function socialRound(now = new Date(), rand: () => number = Math.random): { visits: number } {
  const at = now.toISOString();
  const everyone = listFamiliars();
  if (everyone.length < 2) return { visits: 0 };
  let visits = 0;
  for (const f of everyone) {
    const last = clockOf(f.id);
    if (!last) { setClock(f.id, at); continue; }
    const since = now.getTime() - new Date(last).getTime();
    if (!(since >= SOCIAL_TICK_EVERY_MS)) continue;
    setClock(f.id, at);
    if (rand() >= across(Math.min(since / 3_600_000, 24 * 7), VISIT_CHANCE_PER_HOUR)) continue;
    const others = everyone.filter((o) => o.id !== f.id).map((o) => ({ who: o.id, affinity: getBond(f.id, o.id).affinity }));
    const to = whoToVisit(others, rand());
    if (to && visit(f.id, to, { now, rand })) visits++;
  }
  return { visits };
}
