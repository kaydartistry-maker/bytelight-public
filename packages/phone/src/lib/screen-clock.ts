// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The screen's half of what wakes the speech detector. The audio thread is the
// other half and only looks: when it also asked for the next screen frame, every
// one of its fifty wake-ups a second started another chain of frames, and a call
// was up to thousands of looks a second within a few seconds.

export interface FrameSource {
  request(callback: () => void): number;
  cancel(id: number): void;
}

/** Looks once a frame until `look` says it is over. Returns how to stop it. */
export function startScreenClock(look: () => boolean, frames: FrameSource): () => void {
  let next: number | null = null;
  let stopped = false;
  const onFrame = () => {
    next = null;
    if (stopped || !look() || stopped) return;
    next = frames.request(onFrame);
  };
  next = frames.request(onFrame);
  return () => {
    stopped = true;
    if (next !== null) frames.cancel(next);
    next = null;
  };
}
