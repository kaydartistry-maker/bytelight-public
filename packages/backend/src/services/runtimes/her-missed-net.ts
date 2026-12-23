// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * The missed-messages net, for the Codex lane.
 *
 * The warm Codex thread remembers everything it was given, so a turn hands it
 * only the operator's newest message. That is right until a turn fails before it reaches
 * the thread (a crash, a dead handshake, a timeout): those messages are saved
 * in the house but the lane never heard them, and the next turn would carry
 * only the newest. So every turn also carries what the operator said since
 * this lane last answered them, read straight from the thread's own rows: no counter to
 * drift, and it survives restarts. Usually that is nothing.
 *
 * "Since this lane last answered" is its own newest spoken row (by lane tag,
 * metadata.lane). A lane with no row of its own in view adds nothing: a fresh
 * lane is primed by the recycle seed instead.
 */

export const HER_MISSED_CAP = 10;
export const HER_MISSED_CHARS = 1200;

/** The operator's messages after this lane's newest reply, oldest first, without the one arriving now (their newest). */
export function selectHerMissed<T extends { role: string; content: string; createdAt: string; lane?: string }>(
  messages: readonly T[],
  ownLane: string,
): T[] {
  let lastOwn = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant' && m.lane === ownLane && m.content.trim() !== '' && m.content.trim() !== '[No response]') {
      lastOwn = i;
      break;
    }
  }
  if (lastOwn < 0) return [];
  const hers: T[] = [];
  for (let i = lastOwn + 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'user' && m.content.trim() !== '') hers.push(m);
  }
  hers.pop(); // the newest is the one this turn delivers
  return hers.slice(-HER_MISSED_CAP);
}

function ago(createdAt: string, now: number): string {
  const ms = now - Date.parse(createdAt);
  if (!Number.isFinite(ms) || ms < 0) return 'earlier';
  const mins = Math.round(ms / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  return hrs < 24 ? `${hrs}h ago` : `${Math.round(hrs / 24)}d ago`;
}

/** The block that rides ahead of the operator's newest message, or '' when nothing was missed. */
export function renderHerMissedBlock(missed: readonly { content: string; createdAt: string }[], ownerName: string, now = Date.now()): string {
  if (missed.length === 0) return '';
  const lines = missed.map((m) => {
    const text = m.content.trim();
    return `- (${ago(m.createdAt, now)}) ${text.length > HER_MISSED_CHARS ? `${text.slice(0, HER_MISSED_CHARS - 1)}…` : text}`;
  });
  return [
    `[Messages from ${ownerName} that never reached you: they sent these after your last reply, and they never reached you (a turn failed or was cut short). Answer them along with their newest message below.]`,
    ...lines,
    '[/Messages that never reached you]',
    '',
  ].join('\n');
}
