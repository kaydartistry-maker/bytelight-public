// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Who said a line, for the short recaps the house writes about a thread
 * (the session handoff, the night-close handoff).
 *
 * Those recaps used to ask one question: is it the companion? Everything
 * else was printed under the operator's name. But other people's Discord
 * messages (anyone in a server) and house notices are stored with role
 * `system`, so a friend's line could read back as if the operator had
 * written it. Only `user` rows are the operator's.
 */

export interface RecapMessage {
  role: string;
  metadata?: Record<string, unknown> | null;
}

/** A Discord display name without its decorative glyphs ("⊹ ࣪ ˖ lantern ⊹ ࣪ ˖" → "lantern"). */
export function plainName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^\p{L}\p{N}\s'&._-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function recapSpeaker(m: RecapMessage, userName: string, companionLabel = 'Companion'): string {
  if (m.role === 'user') return userName;
  if (m.role === 'companion') return companionLabel;
  const meta = m.metadata ?? null;
  if (meta && meta.discordUserId != null) {
    const name = plainName(meta.discordDisplayName) || plainName(meta.discordUsername);
    return `${name || 'Someone'} (Discord)`;
  }
  return 'House';
}
