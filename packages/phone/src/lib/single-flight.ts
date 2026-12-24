// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * One at a time: while a call is still on its way, another call is dropped
 * instead of started. Studio's Generate uses it so a double tap can't send
 * two paid generations before the first one answers. Once it answers (or
 * fails), the next tap runs again, so "Queue another" still works.
 */
export function createSingleFlight(): <T>(fn: () => Promise<T>) => Promise<T | undefined> {
  let busy = false;
  return async (fn) => {
    if (busy) return undefined;
    busy = true;
    try {
      return await fn();
    } finally {
      busy = false;
    }
  };
}
