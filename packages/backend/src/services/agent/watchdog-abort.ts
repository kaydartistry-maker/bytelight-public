// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Telling a watchdog abort apart from a stop she asked for.
 *
 * The agent's two clocks (the 5-minute no-activity timer and the 20-minute cap)
 * and her Stop button / message edit all end a turn the same way: the turn's
 * AbortController fires. Downstream that difference matters a great deal:
 *  - her stop or edit is a RETRACTION: a late answer to it must stay unsaid;
 *  - a watchdog abort is the house giving up on waiting: the answer the warm
 *    session is still writing is owed and must still reach her.
 *
 * On Dec 17 the 5-minute timer fired during one long tool call. Nothing set
 * the turn's timed-out flag, so it logged as "Generation stopped by user", the
 * heartbeat runtime filed it as a retraction, and the real reply that landed
 * minutes later was set aside as an orphan and never delivered.
 *
 * The mark lives on the signal itself (a WeakSet, so nothing leaks), and the
 * abort keeps its plain AbortError shape: every existing `name === 'AbortError'`
 * check downstream behaves exactly as before.
 */

const watchdogSignals = new WeakSet<AbortSignal>();

/** Abort a turn because a watchdog gave up on it, not because she asked. */
export function abortForWatchdog(controller: AbortController | null | undefined): void {
  if (!controller) return;
  if (!controller.signal.aborted) watchdogSignals.add(controller.signal);
  controller.abort();
}

/** True when this signal was aborted by a watchdog (never by her). */
export function isWatchdogAbort(signal: AbortSignal | null | undefined): boolean {
  return Boolean(signal && signal.aborted && watchdogSignals.has(signal));
}

/**
 * Why an aborted turn ended: 'timeout' when either agent clock fired (the
 * turn-local flag, or the mark the module-level 5-minute timer leaves on the
 * signal), otherwise 'user'.
 */
export function abortCause(
  agentTimedOut: boolean,
  signal: AbortSignal | null | undefined,
): 'timeout' | 'user' {
  return agentTimedOut || isWatchdogAbort(signal) ? 'timeout' : 'user';
}
