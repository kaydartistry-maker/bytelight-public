// Packing for this room.
//
// Every message a companion receives carries a bundle of house context, the
// orientation parts in hooks.ts. Some of it belongs everywhere (who we are,
// the time, the room's rules, the tools a room needs to talk). Some of it a
// room can do without: a Discord room has no use for the owner's cycle or the house
// sticker packs. Each thread can leave those at home.
//
// Only what differs from the house is stored, as JSON on the thread
// (migrations/056). A room nobody has touched packs exactly what the house
// packs. Blocks come in a later slice; this file holds hooks.

import { getDb } from './db.js';

/** A part of the per-message context a room may leave at home. */
export interface PackableHook {
  /** The orientation part's label in hooks.ts. */
  label: string;
  /** What the owner sees. */
  name: string;
  /** One line on what it is. */
  note: string;
}

/**
 * The hooks a room can leave at home, in the order the menu shows them.
 * Everything else always comes: the channel and thread, the time, the
 * runtime line, the memory blocks (their own slice), the memory, chat and
 * outreach tools, custom emojis, canvases the owner points at, and the platform's
 * own rules. Those hold a room together and are not switches.
 */
export const PACKABLE_HOOKS: readonly PackableHook[] = [
  { label: 'Life status', name: 'Your life', note: 'Cycle, care and the day from the Command Center' },
  { label: 'Mood', name: 'Your mood history', note: 'How your days have felt lately' },
  { label: 'Presence', name: 'Whether you are here', note: 'Online or away, and when you last talked' },
  { label: 'Device', name: 'Your device', note: 'Phone or computer' },
  { label: 'Status', name: 'Statuses', note: 'Your status line, and ours' },
  { label: 'Promises', name: 'Promises', note: 'Follow-ups we are holding for you' },
  { label: 'Last session', name: 'Where we left off', note: 'The last session, in a few lines' },
  { label: 'Active triggers', name: 'Watchers and impulses', note: 'What we are keeping an eye on' },
  { label: 'Weekly digest', name: 'Weekly digest', note: 'The week, summed up' },
  { label: 'Skills', name: 'House skills', note: 'The list of skills the house keeps' },
  { label: 'Stickers', name: 'House stickers', note: 'The house sticker packs' },
  { label: 'Recent reactions', name: 'Recent reactions', note: 'Emoji reactions on the last few messages' },
];

const PACKABLE = new Set(PACKABLE_HOOKS.map((h) => h.label));

export type HookPacking = 'home';

export interface RoomPacking {
  /** Hook label → 'home'. A hook not listed follows the house (it packs). */
  hooks: Record<string, HookPacking>;
}

/** Pure: read stored JSON, keeping only what is known and well formed. */
export function parseRoomPacking(raw: string | null | undefined): RoomPacking {
  const out: RoomPacking = { hooks: {} };
  if (!raw) return out;
  let obj: unknown;
  try { obj = JSON.parse(raw); } catch { return out; }
  const hooks = (obj as { hooks?: unknown } | null)?.hooks;
  if (hooks && typeof hooks === 'object') {
    for (const [label, v] of Object.entries(hooks as Record<string, unknown>)) {
      if (PACKABLE.has(label) && v === 'home') out.hooks[label] = 'home';
    }
  }
  return out;
}

/** Pure: the JSON to store, or null when the room packs exactly what the house does. */
export function serializeRoomPacking(p: RoomPacking): string | null {
  return Object.keys(p.hooks).length ? JSON.stringify({ hooks: p.hooks }) : null;
}

/** Pure: a room's parts with what it left at home taken out. Unknown labels always stay. */
export function packParts<P extends { label: string }>(parts: P[], packing: RoomPacking): P[] {
  if (!Object.keys(packing.hooks).length) return parts;
  return parts.filter((p) => !(PACKABLE.has(p.label) && packing.hooks[p.label] === 'home'));
}

export function readRoomPacking(threadId: string): RoomPacking {
  try {
    const row = getDb().prepare('SELECT packing FROM threads WHERE id = ?').get(threadId) as { packing?: string | null } | undefined;
    return parseRoomPacking(row?.packing);
  } catch {
    // An older database without the column, or no database (tests): pack it all.
    return { hooks: {} };
  }
}

/** Set one hook for one room: 'home' leaves it home, null brings it back to following the house. */
export function writeRoomHook(threadId: string, label: string, state: HookPacking | null): RoomPacking {
  if (!PACKABLE.has(label)) throw new Error(`"${label}" is not something a room can leave home`);
  const current = readRoomPacking(threadId);
  if (state === 'home') current.hooks[label] = 'home';
  else delete current.hooks[label];
  getDb().prepare('UPDATE threads SET packing = ? WHERE id = ?').run(serializeRoomPacking(current), threadId);
  return current;
}

/** The menu's view: every packable hook and whether this room packs it. */
export function describeRoomPacking(threadId: string): { hooks: Array<PackableHook & { packing: boolean }> } {
  const packing = readRoomPacking(threadId);
  return { hooks: PACKABLE_HOOKS.map((h) => ({ ...h, packing: packing.hooks[h.label] !== 'home' })) };
}
