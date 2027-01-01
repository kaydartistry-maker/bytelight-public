// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What the house heard besides the words, carried with a spoken message as
// `metadata.heard` and told to whoever answers.
import type { Heard } from '@bytelight/shared';
import { plainLine } from './astra-ear.js';

/** The text of a turn that was only a laugh. It has to say something in the thread. */
export const WORDLESS_LAUGH = '*laughs*';

const SOUNDS = new Set<string>(['laughing']);

/** Reads `metadata.heard` back, keeping only what this house could have written. */
export function heardOf(metadata: unknown): Heard | null {
  const raw = metadata && typeof metadata === 'object' ? (metadata as { heard?: unknown }).heard : null;
  if (!raw || typeof raw !== 'object') return null;
  const { sounds, how } = raw as { sounds?: unknown; how?: unknown };
  const known = Array.isArray(sounds) ? [...new Set(sounds.filter((s): s is string => typeof s === 'string' && SOUNDS.has(s)))] : [];
  const line = plainLine(how);
  return known.length > 0 || line ? { ...(known.length > 0 && { sounds: known }), ...(line && { how: line }) } : null;
}

/** What goes ahead of the words, for whoever answers. Never shown in the chat. */
export function heardAside(msg: { content?: unknown; metadata?: unknown }, userName: string): string | null {
  const heard = heardOf(msg.metadata);
  if (!heard) return null;
  const lines: string[] = [];
  if (heard.sounds) lines.push(msg.content === WORDLESS_LAUGH ? `[${userName} laughed out loud just now, with no words.]` : `[You can hear ${userName} laughing in this.]`);
  if (heard.how) lines.push(`[How ${userName} sounded, from a listener that can be wrong: ${heard.how}]`);
  return lines.join('\n');
}
