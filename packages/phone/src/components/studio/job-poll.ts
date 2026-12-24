// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * How long Studio waits before it asks for its jobs again. A failed ask (a
 * network blip, the house restarting) still gets a next ask, just slower, so
 * the spinner can't stick and finished pictures still land.
 */
export function nextJobPollDelay({ ok, activeCount }: { ok: boolean; activeCount: number }): number {
  if (!ok) return 5000;
  return activeCount > 0 ? 500 : 2000;
}
