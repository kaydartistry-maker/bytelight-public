// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The move-in screens' small helpers, kept apart from the drawing.
import { HOUSE_WORDS } from '@bytelight/shared';
import { splitBySpeaker, type SpeakerRoster } from './speakers';

export const MOVE_IN_STEPS = ['who', 'faces', 'look', 'hello'] as const;
export type MoveInStep = (typeof MOVE_IN_STEPS)[number];
/** The bar counts the tour question as the fifth. */
export const MOVE_IN_TOTAL = 5;

/** What GET /api/move-in says: a moved-in house answers { open: false } and nothing more. */
export type MoveInView = { open: false } | OpenView;

export interface OpenView {
  open: true;
  step: MoveInStep;
  mode: 'each' | 'whole';
  drafts: Record<string, string>;
  whole: string;
  companions: Array<{ id: string; name: string }>;
  ownWords: boolean;
  hello: {
    status: 'idle' | 'running' | 'done' | 'failed';
    trouble: keyof typeof HOUSE_WORDS.trouble | null;
    detail: string | null;
    threadId: string | null;
    messages: Array<{ id: string; content: string }>;
  };
}

/**
 * A text file's words as they were written. Most are UTF-8; older Windows
 * editors save UTF-16 or Windows-1252, and reading those as UTF-8 would turn
 * accents into boxes. Null when it isn't text at all.
 */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export const isTextFileName = (name: string): boolean => /\.(md|markdown|txt)$/i.test(name);

/** Who has nothing in their box. Spaces are nothing. */
export function emptyBoxes<C extends { id: string }>(companions: readonly C[], drafts: Record<string, string>): C[] {
  return companions.filter((c) => !drafts[c.id]?.trim());
}

/** What is in the box already, then the new file, each whole. */
export function addTo(existing: string, added: string): string {
  return existing.trim() ? `${existing}\n\n${added}` : added;
}

/** A cropped picture as a file. Not fetch(): the house's security policy refuses data: addresses there. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',', 2);
  const raw = atob(body);
  const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
  return new Blob([bytes], { type: /^data:([^;,]+)/.exec(head)?.[1] ?? 'image/png' });
}

export interface HelloBubble { speaker: string | null; text: string }

/** The hello as bubbles, split by the same rule the chat uses. */
export function helloBubbles(messages: ReadonlyArray<{ content: string }>, roster: SpeakerRoster): HelloBubble[] {
  const only = roster.length === 1 ? roster[0].slug : null;
  return messages.flatMap((m) =>
    splitBySpeaker(m.content, roster).map((s) => ({ speaker: s.speaker === 'fallback' ? only : s.speaker, text: s.text })));
}
