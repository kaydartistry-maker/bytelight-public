// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The phone's outbox (F16), ported from the classic app's message-outbox.
//
// Every message she sends gets a clientId and sits here, saved on the phone,
// until the house answers `message_ack` for that id. On every (re)connect the
// whole outbox is sent again; the house keeps one copy per clientId (it answers
// a repeat with status 'duplicate'), so a resend can never double a message.
// Saved in localStorage, so a message typed with no signal survives Android
// closing the app. Anything older than a day is dropped rather than arriving
// out of nowhere much later.
import type { ClientMessage } from './protocol';

export type OutgoingMessage = Extract<ClientMessage, { type: 'message' }>;
export type PendingMessage = OutgoingMessage & { clientId: string; queuedAt: number };

export const OUTBOX_STORAGE_KEY = 'bytelight.phone-outbox.v1';
export const OUTBOX_MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Reader = Pick<Storage, 'getItem'>;
type Writer = Pick<Storage, 'setItem' | 'removeItem'>;

export function readOutbox(storage: Reader | undefined, now = Date.now()): PendingMessage[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((m): m is PendingMessage =>
      m?.type === 'message' && typeof m.clientId === 'string' && typeof m.threadId === 'string' &&
      typeof m.content === 'string' && typeof m.queuedAt === 'number' && now - m.queuedAt < OUTBOX_MAX_AGE_MS);
  } catch {
    return [];
  }
}

export function writeOutbox(messages: PendingMessage[], storage: Writer | undefined): void {
  if (!storage) return;
  try {
    if (messages.length === 0) storage.removeItem(OUTBOX_STORAGE_KEY);
    else storage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(messages));
  } catch {
    // Storage full or off: the in-memory outbox still covers ordinary reconnects.
  }
}

/** Give an outgoing message its clientId and the time it was queued. */
export function stamp(msg: OutgoingMessage, newId: () => string, now = Date.now()): PendingMessage {
  return { ...msg, clientId: msg.clientId || newId(), queuedAt: now };
}

export function upsertPending(messages: PendingMessage[], message: PendingMessage): PendingMessage[] {
  const i = messages.findIndex((m) => m.clientId === message.clientId);
  if (i === -1) return [...messages, message];
  return messages.map((m, j) => (j === i ? message : m));
}

export function acknowledgePending(messages: PendingMessage[], clientId: string): PendingMessage[] {
  return messages.filter((m) => m.clientId !== clientId);
}

/** What goes over the wire: the message and its clientId, not the queue time. */
export function wireFrame(m: PendingMessage): OutgoingMessage {
  const { queuedAt: _queuedAt, ...frame } = m;
  return frame;
}
