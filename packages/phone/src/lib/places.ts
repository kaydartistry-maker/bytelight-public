// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// places, the phone's side: is she inside a saved place, and did that change?
// Portals on the phone (backend services/db/places.ts).
//
// Her position stays in the phone's memory for the length of one check. Nothing
// here stores it or sends it anywhere; only the place's id and "arrive" or
// "leave" go to the house, and only after she taps to confirm.

export interface WatchedPlace {
  id: string;
  name: string;
  kind: 'place' | 'home';
  lat: number;
  lng: number;
  radius_m: number;
  /** The house's word: her last confirmed event here was an arrival. */
  here: boolean;
  /** "Tell me when I get here": a background notice for this place (on unless she turned it off). */
  notify?: boolean;
}

export interface Position {
  lat: number;
  lng: number;
  /** Metres, as the phone reports it. */
  accuracy: number;
}

export interface Transition {
  place: WatchedPlace;
  kind: 'arrive' | 'leave';
}

/** A reading coarser than this says nothing useful about a single building. */
export const MAX_USEFUL_ACCURACY_M = 500;

const EARTH_M = 6_371_000;
const rad = (d: number): number => (d * Math.PI) / 180;

/** Metres between two points on the earth (haversine). */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** How far past the edge she has to be before it counts as leaving. */
export function exitMargin(accuracy: number): number {
  return Math.max(50, accuracy);
}

export interface Check {
  /** Places to ask about: she seems to have arrived or left. */
  transitions: Transition[];
  /** Places she is plainly outside of, so a "Not now" there can be forgotten. */
  clearlyOutside: string[];
}

/**
 * Compare one reading with what the house knows. Arriving means inside the
 * radius while the house has her elsewhere. Leaving means well past the edge
 * (the radius plus a margin) while the house has her there, so a wobbling
 * reading at the doorway doesn't ask twice. A coarse reading changes nothing.
 */
export function checkPosition(places: WatchedPlace[], pos: Position): Check {
  const out: Check = { transitions: [], clearlyOutside: [] };
  if (!Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return out;
  if (!(pos.accuracy >= 0) || pos.accuracy > MAX_USEFUL_ACCURACY_M) return out;
  for (const place of places) {
    const d = distanceMeters(pos, place);
    const outside = d > place.radius_m + exitMargin(pos.accuracy);
    if (outside) out.clearlyOutside.push(place.id);
    if (!place.here && d <= place.radius_m) out.transitions.push({ place, kind: 'arrive' });
    else if (place.here && outside) out.transitions.push({ place, kind: 'leave' });
  }
  // The nearest arrival first, so overlapping places ask about the closest one.
  out.transitions.sort((a, b) => distanceMeters(pos, a.place) - distanceMeters(pos, b.place));
  return out;
}

/** One key per arrival or departure she's asked about, so a double tap stores one event. */
export function clientKey(placeId: string, kind: 'arrive' | 'leave', now = Date.now()): string {
  return `${placeId}:${kind}:${now.toString(36)}`;
}

export const RADIUS_CHOICES = [75, 150, 300, 500] as const;

/**
 * "Not now" answers that outlive a closed app. Each one holds until the operator is
 * clearly outside that place, or until the end of the day it was given on
 * (the phone's own day), whichever comes first.
 */
export type NotNowList = Record<string, string>; // `${placeId}:${kind}` -> YYYY-MM-DD

const NOT_NOW_KEY = 'bytelight.places.notNow';

export function localDay(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Keeps only today's answers. */
export function freshNotNow(list: NotNowList, today = localDay()): NotNowList {
  const out: NotNowList = {};
  for (const [k, day] of Object.entries(list)) if (day === today) out[k] = day;
  return out;
}

export function loadNotNow(store: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage, today = localDay()): NotNowList {
  try {
    const raw = store?.getItem(NOT_NOW_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? freshNotNow(parsed as NotNowList, today) : {};
  } catch {
    return {};
  }
}

export function saveNotNow(list: NotNowList, store: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try { store?.setItem(NOT_NOW_KEY, JSON.stringify(list)); } catch { /* private mode or full: it lives for this session only */ }
}
