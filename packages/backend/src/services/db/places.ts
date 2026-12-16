// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * places — the places she saves, and what happens when she gets there.
 *
 * A plain module with no feature names in it. bytelight calls it Portals
 * (letters that open at a place, the Nth visit).
 *
 * The rules:
 *   - Her phone works out where she is, in the foreground, and never sends it.
 *     The house keeps each saved place's centre and radius, so a new phone
 *     doesn't lose them, and only the events she confirmed: which place,
 *     arrive or leave, and when. Never her position, never a trail.
 *   - One switch turns it all off. Off, no place is handed to the phone to
 *     watch, nothing can be confirmed, and no prompt comes from a place. Her
 *     saved places stay, and she can still name, edit or delete them.
 *
 * Each place may carry triggers, each with her own words:
 *   arrive   every arrival she confirms
 *   leave    every departure she confirms
 *   visit    the arrival that is her Nth visit, once
 *   date     her first arrival on or after a date, once
 *
 * Other modules add what an arrival or departure brings through
 * registerPlaceHook (letters that open there). A hook only reads; confirming is done here, once.
 */
import crypto from 'node:crypto';
import { getDb } from './init.js';
import { getConfigBool, setConfig } from './config.js';
import { getBytelightConfig } from '../../config.js';
import { followUpQuiet, setFollowUpQuiet, doNotDisturb, type QuietWindow } from './quiet-hours.js';

export const PLACE_KINDS = ['place', 'home'] as const;
export type PlaceKind = typeof PLACE_KINDS[number];
export const TRIGGER_KINDS = ['arrive', 'leave', 'visit', 'date'] as const;
export type TriggerKind = typeof TRIGGER_KINDS[number];
export type EventKind = 'arrive' | 'leave';

export interface SavedPlace {
  id: string; name: string; kind: PlaceKind; lat: number; lng: number; radius_m: number;
  note: string | null; created_at: string; updated_at: string;
  /** "Tell me when I get here": 1 (the default) or 0. Off, her phone posts no notice for this place. */
  notify?: number;
}
export interface PlaceTrigger {
  id: string; place_id: string; kind: TriggerKind; visit_n: number | null; on_date: string | null;
  message: string; fired_at: string | null; created_at: string; updated_at: string;
}
export interface PlaceEvent { id: string; place_id: string; kind: EventKind; at: string; client_key: string | null; created_at: string }

export interface PlaceSummary extends Omit<SavedPlace, 'notify'> {
  /** "Tell me when I get here". */
  notify: boolean;
  visits: number;
  /** True when her last confirmed event here was an arrival. */
  here: boolean;
  last_event: PlaceEvent | null;
  triggers: PlaceTrigger[];
}

/** Something an arrival or departure brings, shown on her phone. */
export interface PlacePrompt {
  source: string;
  kind: string;
  text: string;
  /** What a button on the prompt does; the phone knows each type. */
  action?: { type: string; [key: string]: unknown };
  /** A short list to show with it (e.g. a checklist). */
  items?: string[];
  /** Who it is from, by name, when a companion left it (a letter). The lock screen shows only this. */
  from?: string;
}

export interface PlaceMoment {
  place: SavedPlace;
  kind: EventKind;
  /** For an arrival, the visit this is (or would be); for a departure, the visits so far. */
  visit: number;
  at: Date;
  /** False in a preview: nothing has been stored. */
  confirmed: boolean;
}

export type PlaceHook = (moment: PlaceMoment) => PlacePrompt[];

/** A day with work booked, and the saved places it is at (by id). */
export interface WorkDay { date: string; place_ids: string[] }
/** Who can say which days have work booked (a module that books work, if the house has one). Dates only, never what the work is. */
export type WorkDaysSource = (fromDate: string, days: number) => WorkDay[];

export class PlaceError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const ENABLED_KEY = 'places.enabled';
const NAME_MAX = 80;
const TEXT_MAX = 500;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const hooks = new Map<string, PlaceHook>();
let workDaysSource: WorkDaysSource | null = null;

/** Add (or replace, by name) what an arrival or departure brings. */
export function registerPlaceHook(name: string, hook: PlaceHook): void {
  hooks.set(name, hook);
}

/** Tell the places module which days have work booked, for her phone's quiet-hours rule. */
export function registerWorkDays(source: WorkDaysSource | null): void {
  workDaysSource = source;
}

// ---------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------

/** Off until she turns it on. */
export function placesEnabled(): boolean {
  return getConfigBool(ENABLED_KEY, false);
}

export function setPlacesEnabled(on: unknown): boolean {
  if (typeof on !== 'boolean') throw new PlaceError('enabled must be true or false.');
  setConfig(ENABLED_KEY, on ? 'true' : 'false');
  return on;
}

export interface PlacesSettings {
  enabled: boolean;
  /** Quiet hours as her phone keeps them: the follow-up window (editable here) and do-not-disturb. */
  quiet: { follow_up: QuietWindow; dnd: QuietWindow };
}

export function placesSettings(): PlacesSettings {
  return { enabled: placesEnabled(), quiet: { follow_up: followUpQuiet(), dnd: doNotDisturb() } };
}

/** { enabled?, quiet_start?, quiet_end? }: the switch, and the follow-up quiet window (the intentions' own). */
export function setPlacesSettings(input: Record<string, unknown>): PlacesSettings {
  const has = (k: string) => k in input && input[k] !== undefined;
  if (!has('enabled') && !has('quiet_start') && !has('quiet_end')) throw new PlaceError('Send enabled, quiet_start or quiet_end.');
  if (has('enabled') && typeof input.enabled !== 'boolean') throw new PlaceError('enabled must be true or false.');
  if (has('quiet_start') || has('quiet_end')) {
    try {
      setFollowUpQuiet({ start: input.quiet_start, end: input.quiet_end });
    } catch (err) {
      throw new PlaceError(err instanceof Error ? err.message : 'Quiet hours could not be saved.');
    }
  }
  if (has('enabled')) setPlacesEnabled(input.enabled);
  return placesSettings();
}

function requireEnabled(): void {
  if (!placesEnabled()) throw new PlaceError('Places are switched off.', 409);
}

// ---------------------------------------------------------------------------
// Places
// ---------------------------------------------------------------------------

function nowIso(): string { return new Date().toISOString(); }

function text(v: unknown, field: string, max: number, required: boolean): string | null {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
    if (required) throw new PlaceError(`${field} is required.`);
    return null;
  }
  if (typeof v !== 'string') throw new PlaceError(`${field} must be text.`);
  const t = v.trim();
  if (t.length > max) throw new PlaceError(`${field} is longer than ${max} characters.`);
  return t;
}

function coord(v: unknown, field: 'lat' | 'lng'): number {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  const limit = field === 'lat' ? 90 : 180;
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > limit) throw new PlaceError(`${field} must be a number between -${limit} and ${limit}.`);
  return n;
}

function radius(v: unknown): number {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 50 || n > 2000) throw new PlaceError('radius_m must be a whole number of metres from 50 to 2000.');
  return n;
}

function flag(v: unknown, field: string): number {
  if (typeof v !== 'boolean') throw new PlaceError(`${field} must be true or false.`);
  return v ? 1 : 0;
}

function kindOf(v: unknown): PlaceKind {
  if (v === undefined || v === null || v === '') return 'place';
  if (typeof v !== 'string' || !(PLACE_KINDS as readonly string[]).includes(v)) throw new PlaceError(`kind must be one of: ${PLACE_KINDS.join(', ')}.`);
  return v as PlaceKind;
}

export function getPlace(id: string): SavedPlace | null {
  return (getDb().prepare('SELECT * FROM saved_places WHERE id = ?').get(id) as SavedPlace | undefined) ?? null;
}

function mustPlace(id: string): SavedPlace {
  const p = getPlace(id);
  if (!p) throw new PlaceError('No such place.', 404);
  return p;
}

export function visitCount(placeId: string): number {
  return (getDb().prepare("SELECT count(*) AS n FROM place_events WHERE place_id = ? AND kind = 'arrive'").get(placeId) as { n: number }).n;
}

/** Arrivals she confirmed after a moment (a letter's sealing). Lifetime visits stay in visitCount. */
export function visitCountSince(placeId: string, sinceIso: string): number {
  return (getDb().prepare("SELECT count(*) AS n FROM place_events WHERE place_id = ? AND kind = 'arrive' AND at > ?").get(placeId, sinceIso) as { n: number }).n;
}

function lastEvent(placeId: string): PlaceEvent | null {
  return (getDb().prepare('SELECT * FROM place_events WHERE place_id = ? ORDER BY at DESC, created_at DESC LIMIT 1').get(placeId) as PlaceEvent | undefined) ?? null;
}

export function listTriggers(placeId: string): PlaceTrigger[] {
  return getDb().prepare('SELECT * FROM place_triggers WHERE place_id = ? ORDER BY created_at').all(placeId) as PlaceTrigger[];
}

export function summarize(place: SavedPlace): PlaceSummary {
  const last = lastEvent(place.id);
  return { ...place, notify: place.notify !== 0, visits: visitCount(place.id), here: last?.kind === 'arrive', last_event: last, triggers: listTriggers(place.id) };
}

export function listPlaces(): PlaceSummary[] {
  const rows = getDb().prepare('SELECT * FROM saved_places ORDER BY kind DESC, name COLLATE NOCASE').all() as SavedPlace[];
  return rows.map(summarize);
}

/** How many days ahead her phone is told which days have work booked. */
export const WORK_DAYS_AHEAD = 14;

export interface WatchList {
  enabled: boolean;
  places: Array<Pick<SavedPlace, 'id' | 'name' | 'kind' | 'lat' | 'lng' | 'radius_m'> & { here: boolean; notify: boolean }>;
  /** The house's time zone, so her phone reads "today" and quiet hours the same way. */
  zone: string;
  /** The follow-up quiet window and her do-not-disturb window. Personal notices are silent inside either. */
  quiet: { follow_up: QuietWindow; dnd: QuietWindow };
  /** Days with work booked, today on, and where; on these days work notices ring through quiet hours. */
  work_days: WorkDay[];
}

/**
 * Only what her phone needs to notice she has arrived, and to post a notice
 * when the app is closed. Empty when switched off.
 */
export function watchList(now = new Date()): WatchList {
  const zone = getBytelightConfig().identity.timezone;
  const quiet = { follow_up: followUpQuiet(), dnd: doNotDisturb() };
  if (!placesEnabled()) return { enabled: false, places: [], zone, quiet, work_days: [] };
  let work_days: WorkDay[] = [];
  try {
    work_days = workDaysSource ? workDaysSource(localDay(now), WORK_DAYS_AHEAD) : [];
  } catch (err) {
    console.error('[places] Work days could not be read:', err instanceof Error ? err.message : err);
  }
  return {
    enabled: true,
    places: listPlaces().map((p) => ({ id: p.id, name: p.name, kind: p.kind, lat: p.lat, lng: p.lng, radius_m: p.radius_m, here: p.here, notify: p.notify })),
    zone,
    quiet,
    work_days,
  };
}

export function createPlace(input: Record<string, unknown>): PlaceSummary {
  const at = nowIso();
  const place: SavedPlace = {
    id: crypto.randomUUID(),
    name: text(input.name, 'name', NAME_MAX, true)!,
    kind: kindOf(input.kind),
    lat: coord(input.lat, 'lat'),
    lng: coord(input.lng, 'lng'),
    radius_m: input.radius_m === undefined ? 150 : radius(input.radius_m),
    note: text(input.note, 'note', TEXT_MAX, false),
    notify: input.notify === undefined ? 1 : flag(input.notify, 'notify'),
    created_at: at,
    updated_at: at,
  };
  getDb().prepare(`INSERT INTO saved_places (id, name, kind, lat, lng, radius_m, note, notify, created_at, updated_at)
    VALUES (@id, @name, @kind, @lat, @lng, @radius_m, @note, @notify, @created_at, @updated_at)`).run(place);
  return summarize(place);
}

export function updatePlace(id: string, patch: Record<string, unknown>): PlaceSummary {
  const p = mustPlace(id);
  const next: SavedPlace = { ...p };
  if ('name' in patch) next.name = text(patch.name, 'name', NAME_MAX, true)!;
  if ('kind' in patch) next.kind = kindOf(patch.kind);
  if ('radius_m' in patch) next.radius_m = radius(patch.radius_m);
  if ('note' in patch) next.note = text(patch.note, 'note', TEXT_MAX, false);
  if ('notify' in patch) next.notify = flag(patch.notify, 'notify');
  // Moving a place takes both halves, so a typo can't move it to the sea.
  if ('lat' in patch || 'lng' in patch) {
    if (!('lat' in patch && 'lng' in patch)) throw new PlaceError('Moving a place needs both lat and lng.');
    next.lat = coord(patch.lat, 'lat');
    next.lng = coord(patch.lng, 'lng');
  }
  next.updated_at = nowIso();
  next.notify = next.notify === 0 ? 0 : 1;
  getDb().prepare(`UPDATE saved_places SET name = @name, kind = @kind, lat = @lat, lng = @lng, radius_m = @radius_m, note = @note, notify = @notify, updated_at = @updated_at WHERE id = @id`).run(next);
  return summarize(next);
}

/** Deletes the place with its triggers and every event she confirmed there. */
export function deletePlace(id: string): { deleted: string; events: number } {
  mustPlace(id);
  const db = getDb();
  let events = 0;
  db.transaction(() => {
    events = db.prepare('DELETE FROM place_events WHERE place_id = ?').run(id).changes;
    db.prepare('DELETE FROM place_triggers WHERE place_id = ?').run(id);
    db.prepare('DELETE FROM saved_places WHERE id = ?').run(id);
  })();
  return { deleted: id, events };
}

// ---------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------

function triggerFields(input: Record<string, unknown>, base?: PlaceTrigger): Pick<PlaceTrigger, 'kind' | 'visit_n' | 'on_date' | 'message'> {
  const kindRaw = 'kind' in input ? input.kind : base?.kind;
  if (typeof kindRaw !== 'string' || !(TRIGGER_KINDS as readonly string[]).includes(kindRaw)) throw new PlaceError(`kind must be one of: ${TRIGGER_KINDS.join(', ')}.`);
  const kind = kindRaw as TriggerKind;
  const message = 'message' in input ? text(input.message, 'message', TEXT_MAX, true)! : base?.message;
  if (!message) throw new PlaceError('message is required.');
  let visit_n: number | null = null;
  let on_date: string | null = null;
  if (kind === 'visit') {
    const n = 'visit_n' in input ? input.visit_n : base?.visit_n;
    const v = typeof n === 'string' && n.trim() ? Number(n) : n;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 10000) throw new PlaceError('visit_n must be a whole number, 1 or more.');
    visit_n = v;
  }
  if (kind === 'date') {
    const d = 'on_date' in input ? input.on_date : base?.on_date;
    if (typeof d !== 'string' || !DAY.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) throw new PlaceError('on_date must be a day, YYYY-MM-DD.');
    on_date = d;
  }
  return { kind, visit_n, on_date, message };
}

function getTrigger(id: string): PlaceTrigger {
  const t = getDb().prepare('SELECT * FROM place_triggers WHERE id = ?').get(id) as PlaceTrigger | undefined;
  if (!t) throw new PlaceError('No such trigger.', 404);
  return t;
}

export function addTrigger(placeId: string, input: Record<string, unknown>): PlaceTrigger {
  mustPlace(placeId);
  const at = nowIso();
  const t: PlaceTrigger = { id: crypto.randomUUID(), place_id: placeId, ...triggerFields(input), fired_at: null, created_at: at, updated_at: at };
  getDb().prepare(`INSERT INTO place_triggers (id, place_id, kind, visit_n, on_date, message, fired_at, created_at, updated_at)
    VALUES (@id, @place_id, @kind, @visit_n, @on_date, @message, @fired_at, @created_at, @updated_at)`).run(t);
  return t;
}

/** Changing a once-only trigger arms it again. */
export function updateTrigger(id: string, patch: Record<string, unknown>): PlaceTrigger {
  const t = getTrigger(id);
  const next: PlaceTrigger = { ...t, ...triggerFields(patch, t), fired_at: null, updated_at: nowIso() };
  getDb().prepare('UPDATE place_triggers SET kind = @kind, visit_n = @visit_n, on_date = @on_date, message = @message, fired_at = @fired_at, updated_at = @updated_at WHERE id = @id').run(next);
  return next;
}

export function deleteTrigger(id: string): { deleted: string } {
  getTrigger(id);
  getDb().prepare('DELETE FROM place_triggers WHERE id = ?').run(id);
  return { deleted: id };
}

function localDay(at: Date): string {
  // House time, the same zone the rest of the house uses for "today".
  const zone = getBytelightConfig().identity.timezone;
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

function dueTriggers(m: PlaceMoment): PlaceTrigger[] {
  const today = localDay(m.at);
  return listTriggers(m.place.id).filter((t) => {
    if (t.kind === 'arrive') return m.kind === 'arrive';
    if (t.kind === 'leave') return m.kind === 'leave';
    if (t.fired_at) return false;
    if (t.kind === 'visit') return m.kind === 'arrive' && t.visit_n !== null && m.visit >= t.visit_n;
    if (t.kind === 'date') return m.kind === 'arrive' && t.on_date !== null && today >= t.on_date;
    return false;
  });
}

function promptsFor(m: PlaceMoment, triggers: PlaceTrigger[]): PlacePrompt[] {
  const out: PlacePrompt[] = triggers.map((t) => ({ source: 'places', kind: `trigger_${t.kind}`, text: t.message }));
  for (const [name, hook] of hooks) {
    try {
      out.push(...hook(m));
    } catch (err) {
      console.error(`[places] The ${name} hook failed:`, err instanceof Error ? err.message : err);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Arriving and leaving
// ---------------------------------------------------------------------------

function eventKind(v: unknown): EventKind {
  if (v !== 'arrive' && v !== 'leave') throw new PlaceError("kind must be 'arrive' or 'leave'.");
  return v;
}

function moment(place: SavedPlace, kind: EventKind, at: Date, confirmed: boolean): PlaceMoment {
  const visits = visitCount(place.id);
  return { place, kind, visit: kind === 'arrive' ? visits + (confirmed ? 0 : 1) : visits, at, confirmed };
}

/** What an arrival or departure would bring, without storing anything. */
export function previewPlace(placeId: string, kindRaw: unknown, now = new Date()): { place: PlaceSummary; kind: EventKind; visit: number; prompts: PlacePrompt[] } {
  requireEnabled();
  const place = mustPlace(placeId);
  const kind = eventKind(kindRaw);
  const m = moment(place, kind, now, false);
  return { place: summarize(place), kind, visit: m.visit, prompts: promptsFor(m, dueTriggers(m)) };
}

/**
 * She confirmed it: store the event, use up any once-only trigger it met, and
 * say what it brings. The same client_key twice stores one event.
 */
export function confirmPlaceEvent(placeId: string, input: { kind?: unknown; client_key?: unknown; at?: unknown }, now = new Date()): {
  event: PlaceEvent; visit: number; prompts: PlacePrompt[]; duplicate: boolean;
} {
  requireEnabled();
  const place = mustPlace(placeId);
  const kind = eventKind(input.kind);
  const key = typeof input.client_key === 'string' && input.client_key.trim() ? input.client_key.trim().slice(0, 120) : null;
  const db = getDb();
  if (key) {
    const seen = db.prepare('SELECT * FROM place_events WHERE client_key = ?').get(key) as PlaceEvent | undefined;
    if (seen) return { event: seen, visit: visitCount(seen.place_id), prompts: [], duplicate: true };
  }
  let at = now;
  if (input.at !== undefined && input.at !== null && input.at !== '') {
    const t = typeof input.at === 'string' ? Date.parse(input.at) : NaN;
    if (Number.isNaN(t)) throw new PlaceError('at must be a date and time.');
    if (t > now.getTime() + 5 * 60_000) throw new PlaceError('at cannot be in the future.');
    at = new Date(t);
  }
  const event: PlaceEvent = { id: crypto.randomUUID(), place_id: place.id, kind, at: at.toISOString(), client_key: key, created_at: now.toISOString() };
  let prompts: PlacePrompt[] = [];
  let visit = 0;
  db.transaction(() => {
    db.prepare('INSERT INTO place_events (id, place_id, kind, at, client_key, created_at) VALUES (@id, @place_id, @kind, @at, @client_key, @created_at)').run(event);
    const m = moment(place, kind, at, true);
    visit = m.visit;
    const due = dueTriggers(m);
    const fire = db.prepare('UPDATE place_triggers SET fired_at = ? WHERE id = ? AND fired_at IS NULL');
    for (const t of due) if (t.kind === 'visit' || t.kind === 'date') fire.run(event.at, t.id);
    prompts = promptsFor(m, due);
  })();
  return { event, visit, prompts, duplicate: false };
}

export function listEvents(placeId: string, limit = 50): PlaceEvent[] {
  mustPlace(placeId);
  const n = Math.max(1, Math.min(500, Math.floor(limit) || 50));
  return getDb().prepare('SELECT * FROM place_events WHERE place_id = ? ORDER BY at DESC, created_at DESC LIMIT ?').all(placeId, n) as PlaceEvent[];
}

/** Take one back; she keeps the say over what is kept. */
export function deleteEvent(id: string): { deleted: string } {
  const r = getDb().prepare('DELETE FROM place_events WHERE id = ?').run(id);
  if (!r.changes) throw new PlaceError('No such event.', 404);
  return { deleted: id };
}

/** Names only, for the companions: what a place is, never where. */
export function placeNames(): Array<{ id: string; name: string; kind: PlaceKind; visits: number }> {
  return listPlaces().map((p) => ({ id: p.id, name: p.name, kind: p.kind, visits: p.visits }));
}
