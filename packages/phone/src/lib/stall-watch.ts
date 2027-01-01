// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Notices a voice clip that has stopped getting anywhere, so a call can move on
// instead of sitting on "speaking" until it is hung up.

/** How long a clip may take to load, counted from the last sign of progress. */
export const CLIP_LOAD_MS = 60_000;
/** How long a clip that is playing may stand still. */
export const CLIP_STILL_MS = 15_000;

export class VoiceStalledError extends Error {
  constructor() {
    super('The voice audio stopped partway');
    this.name = 'VoiceStalledError';
  }
}

export function isVoiceStalled(error: unknown): boolean {
  return error instanceof VoiceStalledError;
}

export interface StallWatch {
  /** It moved: start counting again, with this long to move next. */
  moved(withinMs: number): void;
  stop(): void;
}

export function watchForStall(withinMs: number, onStall: () => void): StallWatch {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const moved = (ms: number) => {
    stop();
    timer = setTimeout(onStall, ms);
  };
  moved(withinMs);
  return { moved, stop };
}

/** The promise, or a VoiceStalledError if it takes longer than this. */
export function orStall<T>(promise: Promise<T>, withinMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const watch = watchForStall(withinMs, () => reject(new VoiceStalledError()));
    promise.then(resolve, reject).finally(watch.stop);
  });
}
