// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Where a Portals prompt's button goes: the exact letter, not the app's
// front page. The watcher
// leaves the target here and opens the app; the app takes it once.
import { useEffect } from 'react';

export type PortalTarget =
  | { screen: 'letters'; letterId: string };

const EVENT = 'bytelight:portal-target';
let pending: PortalTarget | null = null;

export function setPortalTarget(t: PortalTarget): void {
  pending = t;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

/** Hand the waiting target to whoever it is for, once. */
export function takePortalTarget(screen: PortalTarget['screen']): PortalTarget | null {
  if (!pending || pending.screen !== screen) return null;
  const t = pending;
  pending = null;
  return t;
}

/** Calls `use` with a target for this screen now, and whenever a new one arrives while it's open. */
export function usePortalTarget(screen: PortalTarget['screen'], use: (t: PortalTarget) => void): void {
  useEffect(() => {
    const check = () => { const t = takePortalTarget(screen); if (t) use(t); };
    check();
    window.addEventListener(EVENT, check);
    return () => window.removeEventListener(EVENT, check);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);
}

/** Scroll to an element once it exists (the screen may still be loading). */
export function scrollWhenReady(id: string, tries = 20): void {
  const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (tries > 0) setTimeout(() => scrollWhenReady(id, tries - 1), 150);
}

/** The target a prompt's action points to, or null when it has none. */
export function targetFor(action: { type: string; [key: string]: unknown }): PortalTarget | null {
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  if (action.type === 'open_letter' && str(action.letter_id)) return { screen: 'letters', letterId: str(action.letter_id)! };
  return null;
}
