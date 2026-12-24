// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A screen whose code loads the first time it opens instead of at startup (F17).
//
// The phone app used to load every app screen up front, one 3.2 MB script,
// before showing anything. Each wrapped screen now comes in its own file; the
// wrapper carries its own Suspense, so opening one never blanks the screens
// already showing, and the same JSX keeps working where the screen is used.
import React, { Suspense, lazy, type ComponentType } from 'react';

type Loader<P> = () => Promise<ComponentType<P>>;

const warmers: Array<() => Promise<unknown>> = [];

export function lazyScreen<P extends object>(load: Loader<P>): ComponentType<P> {
  let pending: Promise<{ default: ComponentType<P> }> | null = null;
  const fetchIt = () => (pending ??= load().then((C) => ({ default: C })).catch((err) => { pending = null; throw err; }));
  warmers.push(fetchIt);
  const Lazy = lazy(fetchIt);
  function Screen(props: P) {
    return (
      <Suspense fallback={null}>
        <Lazy {...(props as P & React.JSX.IntrinsicAttributes)} />
      </Suspense>
    );
  }
  return Screen;
}

/** Fetch every lazy screen's code in the background once the phone is idle,
 *  so the first open of a screen is as quick as before. Returns how many. */
export function warmLazyScreens(schedule: (fn: () => void) => void = idle): number {
  const all = [...warmers];
  let i = 0;
  const next = () => {
    const w = all[i++];
    if (!w) return;
    w().catch(() => { /* it loads again when opened */ }).finally(() => schedule(next));
  };
  schedule(next);
  return all.length;
}

function idle(fn: () => void): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (ric) ric(fn, { timeout: 2000 });
  else setTimeout(fn, 200);
}
