// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Everyone's status from /api/status, for the home widget, the lock card and
// every companion's mood ring alike. ONE read feeds them all: the first face
// on screen starts a once-a-minute read, the last one gone stops it, and her
// sheet saving a status reads again the moment it lands. A hundred bubbles
// still make one request a minute.
import { useSyncExternalStore } from 'react';
import { apiFetch } from '../bytelight';
import { ringColor, snapshotOf, type OwnerPresence, type StatusSnapshot } from '../lib/statuses';

const CHANGED = 'bytelight:status-changed';
const EMPTY: StatusSnapshot = { owner: null, companions: [] };

let current: StatusSnapshot = EMPTY;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function load() {
  apiFetch('/api/status')
    .then((r) => (r.ok ? r.json() : null))
    .then((body) => {
      if (!body) return;
      current = snapshotOf(body);
      listeners.forEach((l) => l());
    })
    .catch(() => {});
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    load();
    timer = setInterval(load, 60_000);
    window.addEventListener(CHANGED, load);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (timer) clearInterval(timer);
      timer = null;
      window.removeEventListener(CHANGED, load);
    }
  };
}

const read = () => current;

/** The house's one shared status snapshot. */
export function useStatuses(): StatusSnapshot {
  return useSyncExternalStore(subscribe, read, read);
}

/** One companion's ring color from the shared snapshot: his mood, else his
 *  identity color. */
export function useMoodRing(slug: string | null | undefined, identity: string | null | undefined) {
  return ringColor(useStatuses(), slug, identity);
}

/** Save her status (presence null clears it). True when it was kept. */
export async function saveOwnerStatus(body: { presence: OwnerPresence | null; line?: string; tags?: string[]; clearsAt?: string | null }): Promise<boolean> {
  try {
    const r = await apiFetch('/api/status/me', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.ok) window.dispatchEvent(new Event(CHANGED));
    return r.ok;
  } catch {
    return false;
  }
}
