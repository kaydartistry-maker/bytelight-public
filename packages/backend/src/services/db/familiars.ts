// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's storage: who lives here, their bodies, and the diary.
//
// Familiars are DATA. One exists only once someone adds it (createFamiliar);
// a lookup that misses answers null, so a typo never becomes a creature.
// The body math lives in services/familiar-chemistry.ts; this file only reads
// it, moves it forward in time, and writes it back.

import crypto from 'node:crypto';
import { getDb } from './state.js';
import {
  ACTIONS, advance, freshChemistry, interact, moodOf, parseChemistry,
  type Chemistry, type FamiliarAction, type Mood, type Outcome, type Temperament,
} from '../familiar-chemistry.js';

/** The Bestiary card, as the owner wrote it. Every field but the id is optional. */
export interface FamiliarCard {
  name?: string | null;
  aka?: string | null;
  species?: string | null;
  role?: string | null;
  temperamentWords?: string | null;
  gifts?: string[];
  favoriteOffering?: string | null;
  habitat?: string | null;
  threatLevel?: string | null;
  householdNote?: string | null;
  hatchedFrom?: string | null;
}

export interface Familiar extends Required<FamiliarCard> {
  id: string;
  temperament: Temperament;
  chemistry: Chemistry;
  mood: Mood;
  arrivedAt: string;
  tickedAt: string;
  updatedAt: string;
}

export interface FamiliarEvent {
  id: number;
  familiarId: string;
  actor: string;
  kind: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

interface Row {
  id: string; name: string | null; aka: string | null; species: string | null; role: string | null;
  temperament_words: string | null; gifts: string; favorite_offering: string | null; habitat: string | null;
  threat_level: string | null; household_note: string | null; hatched_from: string | null;
  temperament: string; chemistry: string; arrived_at: string; ticked_at: string; created_at: string; updated_at: string;
}

const text = (v: unknown, max = 400): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().slice(0, max);
  return s ? s : null;
};

function parseJson<T>(raw: string, fallback: T): T {
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

function cleanGifts(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((g) => text(g, 80)).filter((g): g is string => !!g).slice(0, 12);
}

function toFamiliar(r: Row): Familiar {
  const temperament = parseJson<Temperament>(r.temperament, {});
  const chemistry = parseChemistry(r.chemistry, temperament);
  return {
    id: r.id,
    name: r.name, aka: r.aka, species: r.species, role: r.role,
    temperamentWords: r.temperament_words,
    gifts: cleanGifts(parseJson<unknown>(r.gifts, [])),
    favoriteOffering: r.favorite_offering, habitat: r.habitat, threatLevel: r.threat_level,
    householdNote: r.household_note, hatchedFrom: r.hatched_from,
    temperament, chemistry, mood: moodOf(chemistry),
    arrivedAt: r.arrived_at, tickedAt: r.ticked_at, updatedAt: r.updated_at,
  };
}

function logEvent(familiarId: string, actor: string, kind: string, detail: Record<string, unknown>, at: string): FamiliarEvent {
  const info = getDb()
    .prepare('INSERT INTO familiar_events (familiar_id, actor, kind, detail, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(familiarId, actor, kind, JSON.stringify(detail), at);
  return { id: Number(info.lastInsertRowid), familiarId, actor, kind, detail, createdAt: at };
}

/** Somebody moves a familiar in. Returns it, already resting on its own baseline. */
export function createFamiliar(actor: string, card: FamiliarCard, temperament: Temperament = {}, now = new Date()): Familiar {
  const id = crypto.randomUUID();
  const at = now.toISOString();
  getDb().prepare(`INSERT INTO familiars
    (id, name, aka, species, role, temperament_words, gifts, favorite_offering, habitat, threat_level,
     household_note, hatched_from, temperament, chemistry, arrived_at, ticked_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, text(card.name, 80), text(card.aka, 80), text(card.species, 80), text(card.role, 120),
    text(card.temperamentWords, 160), JSON.stringify(cleanGifts(card.gifts)), text(card.favoriteOffering, 120),
    text(card.habitat, 120), text(card.threatLevel, 80), text(card.householdNote, 400), text(card.hatchedFrom, 160),
    JSON.stringify(temperament ?? {}), JSON.stringify(freshChemistry(temperament)), at, at, at, at,
  );
  logEvent(id, actor, 'arrived', {}, at);
  return getFamiliar(id)!;
}

export function getFamiliar(id: unknown): Familiar | null {
  if (typeof id !== 'string' || !id) return null;
  const row = getDb().prepare('SELECT * FROM familiars WHERE id = ?').get(id) as Row | undefined;
  return row ? toFamiliar(row) : null;
}

export function listFamiliars(): Familiar[] {
  const rows = getDb().prepare('SELECT * FROM familiars ORDER BY arrived_at, rowid').all() as Row[];
  return rows.map(toFamiliar);
}

export function listFamiliarEvents(familiarId: string, limit = 20): FamiliarEvent[] {
  const n = Math.max(1, Math.min(200, Math.floor(limit) || 20));
  const rows = getDb()
    .prepare('SELECT * FROM familiar_events WHERE familiar_id = ? ORDER BY id DESC LIMIT ?')
    .all(familiarId, n) as Array<{ id: number; familiar_id: string; actor: string; kind: string; detail: string; created_at: string }>;
  return rows.map((r) => ({
    id: r.id, familiarId: r.familiar_id, actor: r.actor, kind: r.kind,
    detail: parseJson<Record<string, unknown>>(r.detail, {}), createdAt: r.created_at,
  }));
}

function saveBody(id: string, chemistry: Chemistry, tickedAt: string, updatedAt: string): void {
  getDb()
    .prepare('UPDATE familiars SET chemistry = ?, ticked_at = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(chemistry), tickedAt, updatedAt, id);
}

/** The hour on the house clock, for night-time sleepiness. */
export function houseHour(now: Date, timezone: string | undefined): number {
  try {
    const h = new Intl.DateTimeFormat('en-US', { timeZone: timezone || 'UTC', hour: 'numeric', hourCycle: 'h23' }).format(now);
    const n = parseInt(h, 10);
    return Number.isFinite(n) ? n % 24 : now.getUTCHours();
  } catch {
    return now.getUTCHours();
  }
}

/** Least time between ticks for one familiar. The house timer may call more often. */
const TICK_EVERY_MS = 5 * 60 * 1000;

/**
 * The house tick: brings every familiar's body up to now. Whatever the house
 * looked after along the way goes in the diary as 'care' by 'house'.
 */
export function tickFamiliars(now = new Date(), timezone?: string): { ticked: number; cared: number } {
  const at = now.toISOString();
  const hour = houseHour(now, timezone);
  let ticked = 0;
  let caredCount = 0;
  for (const f of listFamiliars()) {
    const since = now.getTime() - new Date(f.tickedAt).getTime();
    if (!(since >= TICK_EVERY_MS)) continue;
    const { chemistry, cared } = advance(f.chemistry, f.temperament, since / 3_600_000, hour);
    saveBody(f.id, chemistry, at, f.updatedAt);
    for (const c of cared) logEvent(f.id, 'house', 'care', { need: c.need }, at);
    ticked++;
    caredCount += cared.length;
  }
  return { ticked, cared: caredCount };
}

export function isFamiliarAction(a: unknown): a is FamiliarAction {
  return typeof a === 'string' && (ACTIONS as readonly string[]).includes(a);
}

/**
 * Somebody does something with a familiar. The body is brought up to now
 * first, so the moment lands on how it feels right now. Unknown ids answer
 * null; unknown actions are the caller's to refuse (isFamiliarAction).
 */
export function actOnFamiliar(
  id: unknown, actor: string, action: FamiliarAction,
  { now = new Date(), timezone, roll = Math.random() }: { now?: Date; timezone?: string; roll?: number } = {},
): { familiar: Familiar; outcome: Outcome; event: FamiliarEvent } | null {
  const f = getFamiliar(id);
  if (!f) return null;
  const at = now.toISOString();
  const since = Math.max(0, now.getTime() - new Date(f.tickedAt).getTime());
  const caught = advance(f.chemistry, f.temperament, since / 3_600_000, houseHour(now, timezone));
  for (const c of caught.cared) logEvent(f.id, 'house', 'care', { need: c.need }, at);
  const { chemistry, outcome } = interact(caught.chemistry, f.temperament, action, roll);
  saveBody(f.id, chemistry, at, at);
  const event = logEvent(f.id, actor, action, { outcome, mood: moodOf(chemistry) }, at);
  return { familiar: getFamiliar(f.id)!, outcome, event };
}
