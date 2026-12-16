// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The places module's phone calls and look. The look is built only from the
// house theme (themeConfig classes, the glass classes in index.css and the
// accent).
import { ThemeConfig } from '../../lib/theme';
import { cn } from '../../lib/utils';
import { apiFetch } from '../../bytelight';

export const PLACES_API = '/api/places';

export interface PlaceTrigger {
  id: string; place_id: string; kind: 'arrive' | 'leave' | 'visit' | 'date';
  visit_n: number | null; on_date: string | null; message: string; fired_at: string | null;
}
export interface PlaceEvent { id: string; place_id: string; kind: 'arrive' | 'leave'; at: string }
export interface PlaceSummary {
  id: string; name: string; kind: 'place' | 'home'; lat: number; lng: number; radius_m: number;
  note: string | null; visits: number; here: boolean; notify?: boolean; last_event: PlaceEvent | null; triggers: PlaceTrigger[];
}
export interface PlacePrompt {
  source: string; kind: string; text: string;
  action?: { type: string; [key: string]: unknown };
  items?: string[];
  /** Who it is from, by name, when a companion left it (a letter). */
  from?: string;
}

export function placesStyles(themeConfig: ThemeConfig, themeMode: 'light' | 'dark') {
  const colors = themeConfig[themeMode];
  return {
    colors,
    panel: cn('bytelight-theme-panel rounded-2xl border p-3 mb-3 backdrop-blur-md', colors.panelBg, colors.panelBorder),
    label: cn('text-[11px] font-bold uppercase tracking-[0.12em]', colors.textMuted),
    title: cn('text-base font-semibold', colors.textMain),
    body: cn('text-sm', colors.textMain),
    muted: cn('text-xs', colors.textMuted),
    field: cn('bytelight-field rounded-lg px-3 py-2 text-sm bg-transparent w-full', colors.textMain),
    button: cn('bytelight-glass-button rounded-lg px-3 py-1.5 text-xs font-medium'),
    chip: 'bytelight-glass-chip rounded-full border px-2 py-0.5 text-[11px] font-medium',
    primary: 'rounded-lg px-4 py-2 text-sm font-semibold',
    primaryStyle: { background: colors.accent, color: 'var(--bytelight-on-accent)' },
  };
}

/** One call to the places API. Throws the house's own words when it says no. */
export async function placesCall<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await apiFetch(`${PLACES_API}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data && typeof data.error === 'string' && data.error) || `The house said ${res.status}.`);
  return data as T;
}

/** One reading of where she is, for this moment only. */
export function readPosition(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('This phone has no location to read.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? 'Location is turned off for bytelight.' : 'The phone could not find where you are.')),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  });
}
