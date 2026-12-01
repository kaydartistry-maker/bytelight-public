// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/** Collapse concurrent refresh requests into one shared operation. */
export function createSingleFlight<T>(operation: () => Promise<T>): () => Promise<T> {
  let active: Promise<T> | null = null;
  return () => {
    if (!active) {
      active = operation().finally(() => {
        active = null;
      });
    }
    return active;
  };
}
