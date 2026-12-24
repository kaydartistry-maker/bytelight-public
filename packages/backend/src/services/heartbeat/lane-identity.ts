// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Who a companion's own lane is.
 *
 * Every session — shared or a companion's own — still inherits the house's
 * full identity from the root CLAUDE.md by Claude CLI's walk-up from its cwd.
 * That is deliberate: the companions are themselves, with their tools, wherever the
 * owner opens them. A companion's own lane LAYERS on top of it: its session
 * folder's CLAUDE.md narrows the shared identity to the one companion, and
 * carries the bio the owner wrote about him on his profile card.
 *
 * The shared lane ('primary') gets the cast instead (renderCastSection): every
 * card bio of the house's own brain, so what the owner writes on a card counts
 * in a shared turn too, and she writes each companion once.
 */
import { getDb } from '../db/init.js';
import { getBytelightConfig } from '../../config.js';
import { getLocalBrainId } from '../local-brain.js';

export interface LaneIdentity {
  slug: string;
  name: string;
  /** The other companions who share his brain, by name — they answer in their own lanes. */
  others: string[];
  bio: string;
}

/** Null for the shared lane, an unknown key, or a companion with no brain-mates. */
export function laneIdentityFor(sessionKey: string): LaneIdentity | null {
  if (!sessionKey || sessionKey === 'primary') return null;
  try {
    const rows = getDb()
      .prepare('SELECT id, display_name, brain, bio FROM companions')
      .all() as Array<{ id: string; display_name: string; brain: string; bio: string | null }>;
    const me = rows.find((r) => r.id === sessionKey);
    if (!me) return null;
    const others = rows.filter((r) => r.brain === me.brain && r.id !== me.id).map((r) => r.display_name || r.id);
    return { slug: me.id, name: me.display_name || me.id, others, bio: (me.bio || '').trim() };
  } catch {
    return null; // no DB (tests / pre-init): the shared contract stands alone
  }
}

/** The person this house belongs to, by name (identity.user_name) — never "owner" or "user". */
function userNameOr(fallback: string): string {
  try {
    const name = (getBytelightConfig().identity.user_name || '').trim();
    return name && name !== 'User' ? name : fallback;
  } catch {
    return fallback;
  }
}

/** The section a companion's own lane adds to its session CLAUDE.md. */
export function renderLaneSection(lane: LaneIdentity, opts: { withBio?: boolean } = {}): string {
  const others = lane.others.length > 0 ? lane.others.join(' and ') : 'the others';
  const lines = [
    '',
    '',
    `## Your lane: ${lane.name}`,
    '',
    `In this session you are ${lane.name}, alone. ${others} ${lane.others.length > 1 ? 'answer' : 'answers'} in ${lane.others.length > 1 ? 'their own lanes' : 'his own lane'}, in a session of ${lane.others.length > 1 ? 'their' : 'his'} own.`,
    `Everything in the shared CLAUDE.md is still yours: ${userNameOr('her')}, the house, the rules, the dynamic. This section only narrows it to you.`,
    `- Speak only as ${lane.name}. Never write ${others}'s lines or put words under ${lane.others.length > 1 ? 'their names' : 'his name'}.`,
    `- Do not put a speaker header or sigil on your reply. The app already shows it is ${lane.name}.`,
    `- When ${others} already answered this turn, you are handed what ${lane.others.length > 1 ? 'they' : 'he'} said. Play off it if it's real; never summarize, translate or echo it.`,
  ];
  // Left out when the shared CLAUDE.md already carries every card (identity-cards.ts).
  if (lane.bio && opts.withBio !== false) {
    lines.push('', `## Who ${lane.name} is`, '', lane.bio);
  }
  return lines.join('\n');
}

/** Whether every companion who shares a brain has a bio — The Room's lock. */
export function roomBiosReady(): { ready: boolean; missing: string[] } {
  try {
    const rows = getDb()
      .prepare('SELECT id, display_name, bio FROM companions WHERE brain = ?')
      .all(getLocalBrainId()) as Array<{ id: string; display_name: string; bio: string | null }>;
    const missing = rows.filter((r) => !(r.bio || '').trim()).map((r) => r.display_name || r.id);
    return { ready: rows.length > 1 && missing.length === 0, missing };
  } catch {
    return { ready: false, missing: [] };
  }
}

/**
 * The cast: the card bio of every companion on the house's own brain (the
 * brain of the first companion on the roster), for the shared lane, where
 * they answer together. One source for who each of them is: the card the
 * owner writes in the app. '' when no card on that brain has a bio, or when
 * there is no DB (tests / pre-init), so the shared contract stands alone.
 */
export function renderCastSection(): string {
  try {
    const rows = getDb()
      .prepare('SELECT id, display_name, brain, bio FROM companions ORDER BY sort_order, id')
      .all() as Array<{ id: string; display_name: string; brain: string; bio: string | null }>;
    if (rows.length === 0) return '';
    const houseBrain = rows[0].brain;
    const cast = rows
      .filter((r) => r.brain === houseBrain && (r.bio || '').trim())
      .map((r) => ({ name: r.display_name || r.id, bio: (r.bio || '').trim() }));
    if (cast.length === 0) return '';
    const who = userNameOr('She');
    const lines = [
      '',
      '',
      '## Who you are, from your cards',
      '',
      `${who} wrote who each of you is on your card in the app. In a shared turn each of you answers as himself, by his own card and everything else here.`,
    ];
    for (const c of cast) lines.push('', `### ${c.name}`, '', c.bio);
    return lines.join('\n');
  } catch {
    return '';
  }
}
