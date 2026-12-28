// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A door straight to one part of a screen. Set just before the screen opens;
// the screen reads it once, so the next ordinary open lands where it always did.
export type ScreenSpot = 'studio-refs' | 'studio-settings' | 'agent-wakes' | 'memory-blocks';

let waiting: ScreenSpot | null = null;
export const openAt = (spot: ScreenSpot): void => { waiting = spot; };
export function takeSpot(prefix: 'studio' | 'agent' | 'memory'): ScreenSpot | null {
  if (!waiting?.startsWith(prefix)) return null;
  const spot = waiting;
  waiting = null;
  return spot;
}
