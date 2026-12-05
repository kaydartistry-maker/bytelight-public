// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's storage: who lives here, their bodies, and the diary.
//
// Familiars are DATA. One exists only once someone adds it (createFamiliar);
// a lookup that misses answers null, so a typo never becomes a creature.
// The body math lives in services/familiar-chemistry.ts; this file only reads
// it, moves it forward in time, and writes it back.

import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PROJECT_ROOT } from '../../config.js';
import crypto from 'node:crypto';
import { getDb } from './state.js';
import {
  ACTIONS, MOODS, advance, freshChemistry, interact, moodOf, parseChemistry,
  type Chemistry, type FamiliarAction, type Mood, type Outcome, type Temperament,
} from '../familiar-chemistry.js';
import { careLine, reactionLine, type LineSubject, type Pronoun } from '../familiar-lines.js';
import { isGame, type AnyGame } from '../familiar-own-games.js';

/** How the reaction lines name a familiar. */
export const subjectOf = (f: Familiar): LineSubject => ({ name: f.name || (f.species ? `the ${f.species}` : 'the familiar'), offering: f.favoriteOffering, pronoun: f.flair.pronoun ?? null, lines: f.flair.lines ?? null });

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

/** The card's own words: what a mood is called on this familiar, and any name it goes by in one. */
export interface FamiliarFlair {
  moodWords?: Partial<Record<Mood, string>>;
  moodNames?: Partial<Record<Mood, string>>;
  /** For the reaction lines. Left out, the lines say 'they'. */
  pronoun?: Pronoun;
  /** Its own reaction lines, keyed 'action.outcome'. They win over the house lines. */
  lines?: Record<string, string[]>;
  /** The one game it keeps (services/familiar-own-games.ts), e.g. 'lady' or 'dice'. */
  game?: AnyGame;
}

export interface Familiar extends Required<FamiliarCard> {
  id: string;
  temperament: Temperament;
  chemistry: Chemistry;
  mood: Mood;
  /** The mood in this familiar's own words (its card's palette), else the plain mood. */
  moodWord: string;
  /** The name it goes by right now (a wired wolf is Zoom Fang), else its name. */
  shownName: string | null;
  roomColors: string[];
  flair: FamiliarFlair;
  /** ISO time the portrait was hung, or null when there is none. */
  portraitAt: string | null;
  /** ISO time the moving loop was hung, or null when there is none. */
  loopAt: string | null;
  /** What kind of loop: a video/* plays as a video, an image/* (gif, animated webp) as a picture. */
  loopType: string | null;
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
  room_colors: string; flair: string; portrait_at?: string | null;
  loop_at?: string | null; loop_type?: string | null;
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

const COLOR = /^#[0-9a-f]{6}$/i;
function cleanColors(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((c): c is string => typeof c === 'string' && COLOR.test(c)).slice(0, 2).map((c) => c.toLowerCase());
}

function cleanWords(v: unknown): Partial<Record<Mood, string>> {
  const out: Partial<Record<Mood, string>> = {};
  if (!v || typeof v !== 'object') return out;
  for (const m of MOODS) {
    const w = text((v as Record<string, unknown>)[m], 40);
    if (w) out[m] = w;
  }
  return out;
}

function cleanFlair(v: unknown): FamiliarFlair {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const pronoun = (['she', 'he', 'they', 'it'] as const).find((p) => p === o.pronoun);
  const lines = cleanLines(o.lines);
  const game = isGame(o.game) ? o.game : null;
  return {
    ...(game ? { game } : {}),
    moodWords: cleanWords(o.moodWords), moodNames: cleanWords(o.moodNames),
    ...(pronoun ? { pronoun } : {}),
    ...(Object.keys(lines).length ? { lines } : {}),
  };
}

const LINE_KEY = /^(feed|cuddle|play|talk|boop)\.(loved|tolerated|refused|bit)$/;

function cleanLines(v: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, list] of Object.entries(v as Record<string, unknown>)) {
    if (!LINE_KEY.test(k) || !Array.isArray(list)) continue;
    const kept = list.filter((l): l is string => typeof l === 'string' && !!l.trim()).map((l) => l.trim().slice(0, 240)).slice(0, 8);
    if (kept.length) out[k] = kept;
  }
  return out;
}

function toFamiliar(r: Row): Familiar {
  const temperament = parseJson<Temperament>(r.temperament, {});
  const chemistry = parseChemistry(r.chemistry, temperament);
  const flair = cleanFlair(parseJson<unknown>(r.flair, {}));
  const mood = moodOf(chemistry);
  return {
    id: r.id,
    name: r.name, aka: r.aka, species: r.species, role: r.role,
    temperamentWords: r.temperament_words,
    gifts: cleanGifts(parseJson<unknown>(r.gifts, [])),
    favoriteOffering: r.favorite_offering, habitat: r.habitat, threatLevel: r.threat_level,
    householdNote: r.household_note, hatchedFrom: r.hatched_from,
    temperament, chemistry, mood,
    moodWord: flair.moodWords?.[mood] ?? mood,
    shownName: flair.moodNames?.[mood] ?? r.name,
    roomColors: cleanColors(parseJson<unknown>(r.room_colors, [])),
    flair,
    portraitAt: r.portrait_at ?? null,
    loopAt: r.loop_at ?? null,
    loopType: r.loop_type ?? null,
    arrivedAt: r.arrived_at, tickedAt: r.ticked_at, updatedAt: r.updated_at,
  };
}

/** Writes one line in a familiar's diary. */
export function logFamiliarEvent(familiarId: string, actor: string, kind: string, detail: Record<string, unknown>, at: string): FamiliarEvent {
  return logEvent(familiarId, actor, kind, detail, at);
}

function logEvent(familiarId: string, actor: string, kind: string, detail: Record<string, unknown>, at: string): FamiliarEvent {
  const info = getDb()
    .prepare('INSERT INTO familiar_events (familiar_id, actor, kind, detail, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(familiarId, actor, kind, JSON.stringify(detail), at);
  return { id: Number(info.lastInsertRowid), familiarId, actor, kind, detail, createdAt: at };
}

/** Somebody moves a familiar in. Returns it, already resting on its own baseline. */
export function createFamiliar(
  actor: string, card: FamiliarCard, temperament: Temperament = {}, now = new Date(),
  extra: { roomColors?: string[]; flair?: FamiliarFlair; arrival?: { kind: 'hatched'; detail: Record<string, unknown> } } = {},
): Familiar {
  const id = crypto.randomUUID();
  const at = now.toISOString();
  getDb().prepare(`INSERT INTO familiars
    (id, name, aka, species, role, temperament_words, gifts, favorite_offering, habitat, threat_level,
     household_note, hatched_from, room_colors, flair, temperament, chemistry, arrived_at, ticked_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, text(card.name, 80), text(card.aka, 80), text(card.species, 80), text(card.role, 120),
    text(card.temperamentWords, 160), JSON.stringify(cleanGifts(card.gifts)), text(card.favoriteOffering, 120),
    text(card.habitat, 120), text(card.threatLevel, 80), text(card.householdNote, 400), text(card.hatchedFrom, 160),
    JSON.stringify(cleanColors(extra.roomColors)), JSON.stringify(cleanFlair(extra.flair)),
    JSON.stringify(temperament ?? {}), JSON.stringify(freshChemistry(temperament)), at, at, at, at,
  );
  if (extra.arrival) logEvent(id, actor, extra.arrival.kind, extra.arrival.detail, at);
  else logEvent(id, actor, 'arrived', {}, at);
  return getFamiliar(id)!;
}

const SELECT = `SELECT f.*,
  (SELECT p.updated_at FROM familiar_portraits p WHERE p.familiar_id = f.id) AS portrait_at,
  (SELECT l.updated_at FROM familiar_loops l WHERE l.familiar_id = f.id) AS loop_at,
  (SELECT l.type FROM familiar_loops l WHERE l.familiar_id = f.id) AS loop_type
  FROM familiars f`;

export function getFamiliar(id: unknown): Familiar | null {
  if (typeof id !== 'string' || !id) return null;
  const row = getDb().prepare(`${SELECT} WHERE f.id = ?`).get(id) as Row | undefined;
  return row ? toFamiliar(row) : null;
}

export function listFamiliars(): Familiar[] {
  const rows = getDb().prepare(`${SELECT} ORDER BY f.arrived_at, f.rowid`).all() as Row[];
  return rows.map(toFamiliar);
}

export function listFamiliarEvents(familiarId: string, limit = 20): FamiliarEvent[] {
  const n = Math.max(1, Math.min(200, Math.floor(limit) || 20));
  const rows = getDb()
    // A familiar's diary includes the visits others paid it, as well as its own.
    .prepare("SELECT * FROM familiar_events WHERE familiar_id = ? OR (kind = 'visit' AND json_extract(detail, '$.with') = ?) ORDER BY id DESC LIMIT ?")
    .all(familiarId, familiarId, n) as Array<{ id: number; familiar_id: string; actor: string; kind: string; detail: string; created_at: string }>;
  return rows.map((r) => ({
    id: r.id, familiarId: r.familiar_id, actor: r.actor, kind: r.kind,
    detail: parseJson<Record<string, unknown>>(r.detail, {}), createdAt: r.created_at,
  }));
}

/** Changes the body without moving its clock (the next tick catches it up as usual). */
export function saveFamiliarBody(id: string, chemistry: Chemistry, updatedAt: string): void {
  getDb().prepare('UPDATE familiars SET chemistry = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(chemistry), updatedAt, id);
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
    for (const c of cared) logEvent(f.id, 'house', 'care', { need: c.need, line: careLine(c.need, subjectOf(f)) }, at);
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
  { now = new Date(), timezone, roll = Math.random(), lineRoll = Math.random() }: { now?: Date; timezone?: string; roll?: number; lineRoll?: number } = {},
): { familiar: Familiar; outcome: Outcome; line: string; event: FamiliarEvent } | null {
  const f = getFamiliar(id);
  if (!f) return null;
  const at = now.toISOString();
  const since = Math.max(0, now.getTime() - new Date(f.tickedAt).getTime());
  const caught = advance(f.chemistry, f.temperament, since / 3_600_000, houseHour(now, timezone));
  for (const c of caught.cared) logEvent(f.id, 'house', 'care', { need: c.need, line: careLine(c.need, subjectOf(f)) }, at);
  const { chemistry, outcome } = interact(caught.chemistry, f.temperament, action, roll);
  saveBody(f.id, chemistry, at, at);
  const line = reactionLine(action, outcome, subjectOf(f), lineRoll);
  const event = logEvent(f.id, actor, action, { outcome, mood: moodOf(chemistry), line }, at);
  return { familiar: getFamiliar(f.id)!, outcome, line, event };
}

/** The owner renames a familiar's room or repaints its walls. Leaves anything not given alone. */
export function setFamiliarRoom(id: unknown, room: { habitat?: unknown; roomColors?: unknown }, now = new Date()): Familiar | null {
  const f = getFamiliar(id);
  if (!f) return null;
  const habitat = room.habitat === undefined ? f.habitat : text(room.habitat, 120);
  const colors = room.roomColors === undefined ? f.roomColors : cleanColors(room.roomColors);
  getDb().prepare('UPDATE familiars SET habitat = ?, room_colors = ?, updated_at = ? WHERE id = ?')
    .run(habitat, JSON.stringify(colors), now.toISOString(), f.id);
  return getFamiliar(f.id);
}

/** Edits the card. Only the fields given change; the body is never touched here. */
export function updateFamiliarCard(id: unknown, card: FamiliarCard & { flair?: FamiliarFlair; temperament?: Temperament }, now = new Date()): Familiar | null {
  const f = getFamiliar(id);
  if (!f) return null;
  const has = (k: string) => Object.prototype.hasOwnProperty.call(card, k);
  const pick = (k: keyof FamiliarCard, max: number) => (has(k) ? text(card[k], max) : f[k]);
  getDb().prepare(`UPDATE familiars SET name = ?, aka = ?, species = ?, role = ?, temperament_words = ?, gifts = ?,
    favorite_offering = ?, threat_level = ?, household_note = ?, hatched_from = ?, flair = ?, temperament = ?, updated_at = ? WHERE id = ?`).run(
    pick('name', 80), pick('aka', 80), pick('species', 80), pick('role', 120), pick('temperamentWords', 160),
    JSON.stringify(has('gifts') ? cleanGifts(card.gifts) : f.gifts), pick('favoriteOffering', 120),
    pick('threatLevel', 80), pick('householdNote', 400), pick('hatchedFrom', 160),
    JSON.stringify(has('flair') ? cleanFlair(card.flair) : f.flair),
    JSON.stringify(has('temperament') && card.temperament && typeof card.temperament === 'object' ? card.temperament : f.temperament),
    now.toISOString(), f.id,
  );
  return getFamiliar(f.id);
}

export const PORTRAIT_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const PORTRAIT_MAX_BYTES = 6 * 1024 * 1024;

/** What the bytes say they are, whatever the caller claimed. */
export function sniffImageType(bytes: Buffer): (typeof PORTRAIT_TYPES)[number] | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Hangs a portrait (replacing any old one). Refuses anything that is not a png, jpeg or webp. */
export function setFamiliarPortrait(id: unknown, bytes: Buffer, now = new Date()): Familiar | null {
  const f = getFamiliar(id);
  if (!f) return null;
  const type = sniffImageType(bytes);
  if (!type || bytes.length > PORTRAIT_MAX_BYTES) throw new Error('A portrait must be a png, jpeg or webp under 6 MB.');
  getDb().prepare(`INSERT INTO familiar_portraits (familiar_id, type, bytes, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(familiar_id) DO UPDATE SET type = excluded.type, bytes = excluded.bytes, updated_at = excluded.updated_at`)
    .run(f.id, type, bytes, now.toISOString());
  return getFamiliar(f.id);
}

export function getFamiliarPortrait(id: unknown): { type: string; bytes: Buffer } | null {
  if (typeof id !== 'string' || !id) return null;
  const row = getDb().prepare('SELECT type, bytes FROM familiar_portraits WHERE familiar_id = ?').get(id) as { type: string; bytes: Buffer } | undefined;
  return row ?? null;
}

// ---------------------------------------------------------------------------
// The moving loop: a short silent clip (or animated picture) of them at play.

export const LOOP_TYPES = ['video/mp4', 'video/webm', 'image/gif', 'image/webp'] as const;
export type LoopType = (typeof LOOP_TYPES)[number];
export const LOOP_MAX_BYTES = 40 * 1024 * 1024;
const LOOP_EXT: Record<LoopType, string> = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'image/gif': '.gif', 'image/webp': '.webp' };

/** Where loops live. A function so tests can point it somewhere temporary. */
let loopsDir = join(PROJECT_ROOT, 'data', 'familiar-loops');
export function setFamiliarLoopsDir(dir: string): void { loopsDir = dir; }

/** What the bytes say they are: an mp4 or webm clip, or a gif or webp picture. */
export function sniffLoopType(bytes: Buffer): LoopType | null {
  if (bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (bytes.length > 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/webm';
  if (bytes.length > 6 && bytes.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Hangs a loop, replacing any old one (whose file is cleared away). */
export function setFamiliarLoop(id: unknown, bytes: Buffer, now = new Date()): Familiar | null {
  const f = getFamiliar(id);
  if (!f) return null;
  const type = sniffLoopType(bytes);
  if (!type || bytes.length > LOOP_MAX_BYTES) throw new Error('A loop must be an mp4, webm, gif or webp under 40 MB.');
  mkdirSync(loopsDir, { recursive: true });
  const filename = `${f.id}-${now.getTime()}${LOOP_EXT[type]}`;
  writeFileSync(join(loopsDir, filename), bytes);
  const old = getDb().prepare('SELECT filename FROM familiar_loops WHERE familiar_id = ?').get(f.id) as { filename: string } | undefined;
  getDb().prepare(`INSERT INTO familiar_loops (familiar_id, type, filename, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(familiar_id) DO UPDATE SET type = excluded.type, filename = excluded.filename, updated_at = excluded.updated_at`)
    .run(f.id, type, filename, now.toISOString());
  if (old && old.filename !== filename) removeLoopFile(old.filename);
  return getFamiliar(f.id);
}

/** Takes the loop down; the still portrait is what shows again. */
export function clearFamiliarLoop(id: unknown): Familiar | null {
  const f = getFamiliar(id);
  if (!f) return null;
  const old = getDb().prepare('SELECT filename FROM familiar_loops WHERE familiar_id = ?').get(f.id) as { filename: string } | undefined;
  getDb().prepare('DELETE FROM familiar_loops WHERE familiar_id = ?').run(f.id);
  if (old) removeLoopFile(old.filename);
  return getFamiliar(f.id);
}

/** The loop's file on disk and its kind, for serving (in pieces, for video). */
export function getFamiliarLoop(id: unknown): { type: string; path: string } | null {
  if (typeof id !== 'string' || !id) return null;
  const row = getDb().prepare('SELECT type, filename FROM familiar_loops WHERE familiar_id = ?').get(id) as { type: string; filename: string } | undefined;
  if (!row) return null;
  const path = join(loopsDir, basename(row.filename));
  return existsSync(path) ? { type: row.type, path } : null;
}

function removeLoopFile(filename: string): void {
  try { unlinkSync(join(loopsDir, basename(filename))); } catch { /* already gone */ }
}
