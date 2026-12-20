// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The math behind the Sound player's waveform. Each take gets its own
// silhouette from its id, the bars sway while it plays, and the bars behind
// the playhead fill in. Kept apart from the component so it can be tested.

export const WAVE_BARS = 36;

/** A small, steady hash so the same take always gets the same shape. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Bar heights between 0.18 and 1: a soft swell in the middle, with texture. */
export function waveShape(seed: string, count = WAVE_BARS): number[] {
  const h = hash(seed || 'bytelight');
  return Array.from({ length: count }, (_, i) => {
    const x = count > 1 ? i / (count - 1) : 0.5;
    const swell = 0.45 + 0.55 * Math.sin(Math.PI * x);
    const ripple = 0.5 + 0.5 * Math.sin(i * 0.9 + (h % 97));
    const grain = ((h >>> (i % 24)) & 7) / 7;
    const v = swell * (0.55 + 0.3 * ripple + 0.15 * grain);
    return Math.round(Math.min(1, Math.max(0.18, v)) * 1000) / 1000;
  });
}

/** How tall bar i stands at time t (seconds) while playing. */
export function waveLevel(base: number, i: number, t: number): number {
  const pulse = Math.abs(Math.sin(t * (2.1 + (i % 5) * 0.37) + i * 0.8));
  return Math.min(1, Math.max(0.12, base * (0.45 + 0.55 * pulse)));
}

/** How many bars sit behind the playhead. */
export function playedBars(currentTime: number, duration: number, count = WAVE_BARS): number {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime)) return 0;
  return Math.min(count, Math.max(0, Math.round((currentTime / duration) * count)));
}
