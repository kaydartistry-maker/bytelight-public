// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Which apps are on, read from the house so every device agrees. Kept on this
// phone too, so the first paint doesn't flash an app she turned off. A house
// that can't answer (an older backend) has everything on and its usual Home.
import { useEffect, useSyncExternalStore } from 'react';
import { apiFetch } from '../bytelight/api';
import type { HomeWidget } from './home-widgets';

export interface HouseApps {
  off: string[];
  /** 'rooms' for a house that came in through the move-in screens. */
  home: 'classic' | 'rooms';
  /** Her place on the tour; null when it was never offered. */
  tour: { status: 'open' | 'done'; at: string } | null;
}

const KEPT = 'bytelight_house_apps';
const everything: HouseApps = { off: [], home: 'classic', tour: null };

export function readHouseApps(raw: unknown): HouseApps {
  const v = raw as Partial<HouseApps> | null;
  return {
    off: Array.isArray(v?.off) ? v.off.filter((id): id is string => typeof id === 'string') : [],
    home: v?.home === 'rooms' ? 'rooms' : 'classic',
    tour: v?.tour && (v.tour.status === 'open' || v.tour.status === 'done') && typeof v.tour.at === 'string' ? { status: v.tour.status, at: v.tour.at } : null,
  };
}

let state: HouseApps = (() => {
  try { return readHouseApps(JSON.parse(localStorage.getItem(KEPT) || 'null')); } catch { return everything; }
})();
const listeners = new Set<() => void>();

function take(raw: unknown): void {
  const next = readHouseApps(raw);
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  try { localStorage.setItem(KEPT, JSON.stringify(next)); } catch { /* it is read again next time */ }
  listeners.forEach((l) => l());
}

export async function loadHouseApps(): Promise<void> {
  try {
    const res = await apiFetch('/api/house-apps');
    if (res.ok) take(await res.json());
  } catch { /* the house is away: what we knew stands */ }
}

async function put(path: string, body: unknown): Promise<boolean> {
  try {
    const res = await apiFetch(path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok) return false;
    take(await res.json());
    return true;
  } catch {
    return false;
  }
}

export const setHouseApp = (id: string, on: boolean) => put(`/api/house-apps/${encodeURIComponent(id)}`, { on });
export const tourStart = () => put('/api/house-tour', { start: true });
export const tourGo = (at: string) => put('/api/house-tour', { at });
/** Done with this stop: on to the next. */
export const tourNext = (done: string) => put('/api/house-tour', { done });

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useHouseApps(): HouseApps {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Read once she's in, and again whenever the app comes back to the front. */
export function useHouseAppsSync(ready: boolean): void {
  useEffect(() => {
    if (!ready) return;
    void loadHouseApps();
    const seen = () => { if (document.visibilityState === 'visible') void loadHouseApps(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [ready]);
}

/** The widget goes with its app. Its place stays saved for when it's back. */
const WIDGET_APP: Partial<Record<HomeWidget, string>> = { note: 'notes', weather: 'weather', letter: 'letters', soundtrack: 'spotify' };
export const widgetsOn = (widgets: HomeWidget[], off: readonly string[]): HomeWidget[] =>
  widgets.filter((w) => !WIDGET_APP[w] || !off.includes(WIDGET_APP[w]!));

export const appsOn = <A extends { id: string }>(apps: readonly A[], off: readonly string[]): A[] => apps.filter((a) => !off.includes(a.id));
