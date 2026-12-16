// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Portals background notices: the Android shell's half (PortalsArrivalsPlugin.java).
//
// The page hands Android the house's watch list; Android's own geofencing
// watches her saved places and posts one notice on an arrival or departure,
// with the app closed. Tapping a notice opens the app, and the places watcher
// opens that place's card. Nothing is confirmed from a notice.
//
// On the web, in a browser, or in an older build without the plugin, every
// call here is a quiet no-op and Portals works as before: the open-app card
// and the manual buttons.

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { WatchedPlace } from '../lib/places';

export interface ArrivalsStatus {
  /** Google Play services is on this phone (Android's geofencing needs it). */
  available: boolean;
  fine: boolean;
  /** "Allow all the time". */
  background: boolean;
  notifications: boolean;
  /** How many places Android is watching. */
  fences: number;
  /** Why notices are paused, or null. */
  paused: 'location_off' | 'location_permission' | 'background_permission' | 'unavailable' | string | null;
  enabled: boolean;
  /** Android 11+ grants "all the time" only on its own settings page. */
  settingsOnly?: boolean;
}

export interface ArrivalTap {
  placeId: string;
  kind: 'arrive' | 'leave';
  at?: number;
}

/** The house's GET /api/places/watch. */
export interface WatchList {
  enabled: boolean;
  places: WatchedPlace[];
  zone?: string;
  quiet?: unknown;
  work_days?: unknown;
}

interface PortalsArrivalsPlugin {
  status(): Promise<ArrivalsStatus>;
  sync(options: { watch: WatchList }): Promise<ArrivalsStatus>;
  stop(): Promise<ArrivalsStatus>;
  requestBackground(): Promise<ArrivalsStatus>;
  requestNotifications(): Promise<ArrivalsStatus>;
  openSettings(): Promise<void>;
  mark(options: { placeId: string; kind: 'arrive' | 'leave' }): Promise<void>;
  takeTap(): Promise<Partial<ArrivalTap>>;
  addListener(eventName: 'tapped', listenerFunc: (tap: Partial<ArrivalTap>) => void): Promise<PluginListenerHandle>;
}

const PortalsArrivals = registerPlugin<PortalsArrivalsPlugin>('PortalsArrivals');

/** Whether this build can post background notices at all (the Android shell with the plugin). */
export function hasPortalsArrivals(): boolean {
  try {
    return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('PortalsArrivals');
  } catch {
    return false;
  }
}

/** A tap read from Android, or null when it isn't one. */
export function readTap(raw: Partial<ArrivalTap> | null | undefined): ArrivalTap | null {
  if (!raw || typeof raw.placeId !== 'string' || !raw.placeId) return null;
  if (raw.kind !== 'arrive' && raw.kind !== 'leave') return null;
  return { placeId: raw.placeId, kind: raw.kind, at: typeof raw.at === 'number' ? raw.at : undefined };
}

/** The place a tapped notice was for, if the house still has it. */
export function placeForTap(tap: ArrivalTap, places: WatchedPlace[]): WatchedPlace | null {
  return places.find((p) => p.id === tap.placeId) ?? null;
}

/** How many of her places would get a notice. */
export function noticePlaces(places: Array<{ notify?: boolean }>): number {
  return places.filter((p) => p.notify !== false).length;
}

/** One plain line for Portals: are background notices working, and if not, why. */
export function statusLine(s: ArrivalsStatus | null, places: Array<{ notify?: boolean }>): string {
  if (!s) return 'Background notices work in the bytelight app on Android.';
  if (!s.available) return 'Background notices need Google Play services, which this phone does not have.';
  if (!s.fine || !s.background) return 'Background notices are off. They need location set to "Allow all the time".';
  if (!s.notifications) return 'Background notices are off because notifications are off for bytelight.';
  if (s.paused === 'location_off') return 'Paused: location is switched off on this phone.';
  if (!s.enabled) return 'Portals is switched off, so there are no background notices.';
  const n = noticePlaces(places);
  if (n === 0) return 'No place has "Tell me when I get here" on.';
  if (s.paused) return 'Paused. Open Portals again to retry.';
  const watched = Math.min(n, s.fences || n);
  return `On for ${watched} ${watched === 1 ? 'place' : 'places'}.`;
}

/** What the watcher and Portals reach Android through; a test hands in a stand-in. */
export interface ArrivalsDriver {
  status(): Promise<ArrivalsStatus | null>;
  sync(watch: WatchList): Promise<ArrivalsStatus | null>;
  requestBackground(): Promise<ArrivalsStatus | null>;
  requestNotifications(): Promise<ArrivalsStatus | null>;
  openSettings(): Promise<void>;
  mark(placeId: string, kind: 'arrive' | 'leave'): Promise<void>;
  takeTap(): Promise<ArrivalTap | null>;
  onTapped(listener: (tap: ArrivalTap) => void): () => void;
}

/** The real one. Every call is quiet: a refusal reads as null, never a throw. */
export const nativeArrivals: ArrivalsDriver = {
  async status() {
    if (!hasPortalsArrivals()) return null;
    try { return await PortalsArrivals.status(); } catch { return null; }
  },
  async sync(watch) {
    if (!hasPortalsArrivals()) return null;
    try { return await PortalsArrivals.sync({ watch }); } catch { return null; }
  },
  async requestBackground() {
    if (!hasPortalsArrivals()) return null;
    try { return await PortalsArrivals.requestBackground(); } catch { return null; }
  },
  async requestNotifications() {
    if (!hasPortalsArrivals()) return null;
    try { return await PortalsArrivals.requestNotifications(); } catch { return null; }
  },
  async openSettings() {
    if (!hasPortalsArrivals()) return;
    try { await PortalsArrivals.openSettings(); } catch { /* nothing to open */ }
  },
  async mark(placeId, kind) {
    if (!hasPortalsArrivals()) return;
    try { await PortalsArrivals.mark({ placeId, kind }); } catch { /* a missed mark costs one extra notice at most */ }
  },
  async takeTap() {
    if (!hasPortalsArrivals()) return null;
    try { return readTap(await PortalsArrivals.takeTap()); } catch { return null; }
  },
  onTapped(listener) {
    if (!hasPortalsArrivals()) return () => {};
    let handle: PluginListenerHandle | null = null;
    let gone = false;
    void PortalsArrivals.addListener('tapped', (raw) => {
      const tap = readTap(raw);
      if (tap) listener(tap);
    }).then((h) => { if (gone) void h.remove(); else handle = h; }).catch(() => {});
    return () => { gone = true; if (handle) void handle.remove(); };
  },
};
