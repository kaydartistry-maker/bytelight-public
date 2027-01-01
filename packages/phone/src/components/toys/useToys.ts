// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What the house knows about the toy, for the screens that don't hold it: the
// STOP button and the Toys page read the same thing. The house sends every
// change; this also asks again when the app comes back, and while something is on.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { toyActive, type ToyPerson, type ToyView } from '@bytelight/shared';
import { apiFetch } from '../../bytelight';

interface Held { view: ToyView | null; at: number; companions: ToyPerson[] }

let held: Held = { view: null, at: 0, companions: [] };
const watching = new Set<() => void>();
const hold = (next: { view?: ToyView; companions?: ToyPerson[] }) => {
  const view = next.view && next.view.rev >= (held.view?.rev ?? 0) ? next.view : null;
  held = { view: view ?? held.view, at: view ? performance.now() : held.at, companions: next.companions ?? held.companions };
  watching.forEach((tell) => tell());
};

export async function toysCall<T extends { view?: ToyView }>(path = '', method = 'GET', body?: unknown): Promise<T> {
  const res = await apiFetch(`/api/toys${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `The house said ${res.status}.`);
  if (data.view) hold({ view: data.view });
  return data as T;
}

export const readToys = async () => {
  const data = await toysCall<{ view: ToyView; companions: ToyPerson[] }>();
  hold({ companions: data.companions });
};

function watch(tell: () => void): () => void {
  watching.add(tell);
  return () => { watching.delete(tell); };
}

/** Mounted once, by the STOP button. */
export function useToysListening(): void {
  useEffect(() => {
    const heard = (e: Event) => hold({ view: (e as CustomEvent<ToyView>).detail });
    const read = () => { if (!document.hidden) void readToys().catch(() => {}); };
    read();
    window.addEventListener('bytelight:toys', heard);
    window.addEventListener('online', read);
    document.addEventListener('visibilitychange', read);
    const again = window.setInterval(() => { if (!held.view || toyActive(held.view)) read(); }, 5_000);
    return () => {
      window.removeEventListener('bytelight:toys', heard);
      window.removeEventListener('online', read);
      document.removeEventListener('visibilitychange', read);
      window.clearInterval(again);
    };
  }, []);
}

/** What the house last said, with the time that has passed since taken off. */
export function useToys(): { view: ToyView | null; companions: ToyPerson[] } {
  const { view, at, companions } = useSyncExternalStore(watch, () => held);
  const [, tick] = useState(0);
  const counting = !!(view?.control || view?.running);
  useEffect(() => {
    if (!counting) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 500);
    return () => window.clearInterval(timer);
  }, [counting]);
  if (!view) return { view, companions };
  const passed = performance.now() - at;
  const left = <T extends { msLeft: number | null }>(x: T | null): T | null => (x ? { ...x, msLeft: x.msLeft === null ? null : Math.max(0, x.msLeft - passed) } : null);
  return { view: { ...view, control: left(view.control), running: left(view.running) }, companions };
}
