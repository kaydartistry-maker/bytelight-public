// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Which unreceipted messages show "Sending…" in the open room (F16).

export interface PendingSend { clientId: string; threadId: string; content: string; contentType: string; queuedAt: number }

/** A healthy send is receipted in a moment, so it shows nothing; one that
 *  has waited this long, or any while the socket is down, shows as sending. */
export const SHOW_SENDING_AFTER_MS = 1500;

export function visiblePendingSends(
  pending: PendingSend[],
  threadId: string | null,
  connected: boolean,
  now: number,
): PendingSend[] {
  if (!threadId) return [];
  return pending.filter((p) => p.threadId === threadId && (!connected || now - p.queuedAt >= SHOW_SENDING_AFTER_MS));
}

/** The words on the "Sending…" line: the text, or what kind of thing it is. */
export function pendingLabel(p: Pick<PendingSend, 'content' | 'contentType'>): string {
  if (p.contentType === 'text') return p.content.length > 140 ? p.content.slice(0, 140) + '…' : p.content;
  if (p.contentType === 'image') return 'Picture';
  if (p.contentType === 'audio') return 'Voice note';
  if (p.contentType === 'sticker') return 'Sticker';
  return 'File';
}
