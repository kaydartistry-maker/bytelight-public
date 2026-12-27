// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The places watcher: while bytelight is open and Portals is switched on, it
// reads where she is about once a minute and asks when she seems to have
// arrived at, or left, a place she saved. The reading lives in this function's
// memory for one check and is never stored or sent; the house only hears
// "arrive" or "leave" for a place, after she taps to confirm.
//
// With the app closed, Android's own geofencing does the watching
// (bytelight/portals-arrivals.ts). This hands Android the watch list,
// marks a place noticed when the card shows so she never gets both, and opens
// the same card when she taps a notice.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { ThemeConfig } from '../../lib/theme';
import { cn } from '../../lib/utils';
import { checkPosition, clientKey, loadNotNow, localDay, saveNotNow, type NotNowList, type WatchedPlace } from '../../lib/places';
import { placesCall, placesStyles, readPosition, type PlacePrompt } from './places-ui';
import { setPortalTarget, targetFor } from '../../lib/portal-target';
import { nativeArrivals, placeForTap, type ArrivalTap, type ArrivalsDriver, type WatchList } from '../../bytelight/portals-arrivals';

const CHECK_EVERY_MS = 60_000;
const REFRESH_LIST_MS = 5 * 60_000;

/** The screens a prompt's button can open. */
export type PlacesTarget = 'letters' | 'portals';

interface Props {
  themeConfig: ThemeConfig;
  themeMode: 'light' | 'dark';
  /** True while the phone is locked: no checks, no card. */
  paused?: boolean;
  onOpen: (screen: PlacesTarget) => void;
  /** Android's side; a test hands in a stand-in. */
  arrivals?: ArrivalsDriver;
}

interface Card {
  place: WatchedPlace;
  kind: 'arrive' | 'leave';
  visit: number;
  prompts: PlacePrompt[];
  key: string;
  stage: 'ask' | 'done';
  busy?: boolean;
  note?: string;
}

/** What a prompt's button says; a prompt the phone doesn't know gets none. */
export function actionLabel(type: string): string | null {
  switch (type) {
    case 'open_letter': return 'Open the letter';
    default: return null;
  }
}

export function PlacesWatcher({ themeConfig, themeMode, paused, onOpen, arrivals = nativeArrivals }: Props) {
  const s = placesStyles(themeConfig, themeMode);
  const [card, setCard] = useState<Card | null>(null);
  const places = useRef<WatchedPlace[]>([]);
  const enabled = useRef(false);
  // "Not now" holds across app reopens until the operator is clearly outside or the day turns.
  const dismissed = useRef<NotNowList>(loadNotNow());
  const checking = useRef(false);
  const cardOpen = useRef(false);
  cardOpen.current = card !== null;

  const loadList = useCallback(async () => {
    try {
      const w = await placesCall<WatchList>('/watch');
      enabled.current = w.enabled;
      places.current = w.places;
      // Android keeps its own copy for when the app is closed. When the house
      // can't be reached, the copy it already has stays as it is.
      void arrivals.sync(w);
    } catch {
      enabled.current = false;
      places.current = [];
    }
  }, [arrivals]);

  const check = useCallback(async () => {
    if (paused || checking.current || cardOpen.current) return;
    if (!enabled.current || places.current.length === 0) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    checking.current = true;
    try {
      const pos = await readPosition();
      const result = checkPosition(places.current, pos);
      const today = localDay();
      const kept: NotNowList = {};
      for (const [k, day] of Object.entries(dismissed.current)) {
        if (day !== today) continue;
        if (result.clearlyOutside.some((id) => k === `${id}:arrive`)) continue;
        kept[k] = day;
      }
      if (Object.keys(kept).length !== Object.keys(dismissed.current).length) {
        dismissed.current = kept;
        saveNotNow(kept);
      }
      const next = result.transitions.find((t) => !(`${t.place.id}:${t.kind}` in dismissed.current));
      if (!next) return;
      const preview = await placesCall<{ visit: number; prompts: PlacePrompt[] }>(`/${encodeURIComponent(next.place.id)}/preview?kind=${next.kind}`);
      setCard({ place: next.place, kind: next.kind, visit: preview.visit, prompts: preview.prompts, key: clientKey(next.place.id, next.kind), stage: 'ask' });
      void arrivals.mark(next.place.id, next.kind);
    } catch {
      // No reading, or the house is away: try again next time, quietly.
    } finally {
      checking.current = false;
    }
  }, [paused, arrivals]);

  // She tapped a background notice: open that place's card, the same one the
  // open app would have shown. Nothing is confirmed until she taps here.
  const openFromTap = useCallback(async (tap: ArrivalTap) => {
    await loadList();
    const place = placeForTap(tap, places.current);
    if (!place || !enabled.current) return;
    try {
      const preview = await placesCall<{ visit: number; prompts: PlacePrompt[] }>(`/${encodeURIComponent(place.id)}/preview?kind=${tap.kind}`);
      setCard({ place, kind: tap.kind, visit: preview.visit, prompts: preview.prompts, key: clientKey(place.id, tap.kind), stage: 'ask' });
      void arrivals.mark(place.id, tap.kind);
    } catch {
      // The house is away; the notice said what it could.
    }
  }, [loadList, arrivals]);

  useEffect(() => {
    let gone = false;
    // A cold start from a notice, then any later tap while the app is open.
    void arrivals.takeTap().then((tap) => { if (tap && !gone) void openFromTap(tap); });
    const off = arrivals.onTapped((tap) => { if (!gone) void openFromTap(tap); });
    return () => { gone = true; off(); };
  }, [arrivals, openFromTap]);

  useEffect(() => {
    let alive = true;
    loadList().then(() => { if (alive) void check(); });
    const listTimer = window.setInterval(() => { void loadList(); }, REFRESH_LIST_MS);
    const checkTimer = window.setInterval(() => { void check(); }, CHECK_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadList().then(() => { if (alive) void check(); });
    };
    // Portals tells the watcher when she changes a place or flips the switch.
    const onChanged = () => { void loadList(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('bytelight:places-changed', onChanged);
    return () => {
      alive = false;
      window.clearInterval(listTimer);
      window.clearInterval(checkTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('bytelight:places-changed', onChanged);
    };
  }, [loadList, check]);

  const notNow = () => {
    if (card) {
      dismissed.current = { ...dismissed.current, [`${card.place.id}:${card.kind}`]: localDay() };
      saveNotNow(dismissed.current);
    }
    setCard(null);
  };

  const confirm = async () => {
    if (!card) return;
    setCard({ ...card, busy: true, note: undefined });
    try {
      const r = await placesCall<{ visit: number; prompts: PlacePrompt[] }>(`/${encodeURIComponent(card.place.id)}/events`, 'POST', { kind: card.kind, client_key: card.key });
      await loadList();
      const withButtons = r.prompts.filter((p) => p.action && actionLabel(p.action.type));
      if (r.prompts.length === 0) {
        setCard(null);
        return;
      }
      setCard({ ...card, visit: r.visit, prompts: r.prompts, stage: 'done', busy: false, note: withButtons.length ? undefined : 'Saved.' });
    } catch (err) {
      setCard({ ...card, busy: false, note: err instanceof Error ? err.message : 'That did not save.' });
    }
  };

  const act = async (p: PlacePrompt) => {
    if (!card || !p.action) return;
    const a = p.action;
    // Every button opens its exact place: that letter.
    const target = targetFor(a);
    if (target) { setPortalTarget(target); setCard(null); onOpen(target.screen); }
  };

  if (!card || paused) return null;

  const heading = card.kind === 'arrive'
    ? `You're at ${card.place.name}`
    : `Leaving ${card.place.name}?`;
  const sub = card.kind === 'arrive'
    ? (card.stage === 'ask' ? `This would be visit ${card.visit}.` : `Visit ${card.visit} counted.`)
    : (card.stage === 'ask' ? 'You left the area you saved.' : 'Noted that you left.');

  return (
    <div className="fixed inset-x-0 bottom-0 z-[150] flex justify-center p-3" style={{ paddingBottom: 'calc(var(--sab, 0px) + 0.75rem)' }}>
      <div role="dialog" aria-live="polite" aria-label={heading} className={cn(s.panel, 'mb-0 w-full max-w-sm shadow-xl')}>
        <div className="flex items-start gap-2">
          <MapPin size={18} className={cn('mt-0.5 shrink-0', s.colors.textMuted)} />
          <div className="min-w-0 flex-1">
            <div className={s.title}>{heading}</div>
            <div className={s.muted}>{sub}</div>
          </div>
          <button type="button" onClick={notNow} aria-label="Close" className={cn('rounded-full p-1', s.colors.textMuted)}><X size={16} /></button>
        </div>

        {card.prompts.length > 0 && (
          <ul className="mt-3 space-y-2">
            {card.prompts.map((p, i) => {
              const label = card.stage === 'done' && p.action ? actionLabel(p.action.type) : null;
              return (
                <li key={`${p.kind}-${i}`} className={cn('rounded-xl border p-2', s.colors.panelBorder)}>
                  <div className={s.body}>{p.text}</div>
                  {p.items && p.items.length > 0 && (
                    <ul className={cn('mt-1 list-disc pl-5', s.muted)}>
                      {p.items.map((it, j) => <li key={j}>{it}</li>)}
                    </ul>
                  )}
                  {label && (
                    <button type="button" disabled={card.busy} onClick={() => act(p)} className={cn(s.button, 'mt-2')}>{label}</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {card.note && <div className={cn('mt-2', s.muted)} role="status">{card.note}</div>}

        <div className="mt-3 flex gap-2">
          {card.stage === 'ask' ? (
            <>
              <button type="button" disabled={card.busy} onClick={confirm} className={s.primary} style={s.primaryStyle}>
                {card.kind === 'arrive' ? 'Count this visit' : 'Yes, I left'}
              </button>
              <button type="button" onClick={notNow} className={s.button}>Not now</button>
            </>
          ) : (
            <button type="button" onClick={() => setCard(null)} className={s.button}>Done</button>
          )}
        </div>
      </div>
    </div>
  );
}
