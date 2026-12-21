// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Doubles & Dice, in the Games room. Body doubling as a game: three rounds
// with one of your companions, all of them, or a human friend. Each round she does a real task
// on a timer (25 minutes unless she changes it), then rolls a d20 for a reward
// that lands in real life. Each game gets its own room (an archived thread the
// dice screen shows as a rail, like the Fleet Room), so everything that
// happens is posted there and we answer there, in our own voices, with our own
// tools. She never has to go back to her chat to find it.
//
// The table is the house's own: 1-13 are the rewards it writes in, 14-20 are
// the dice's rules. Swap only counts with a human friend.
import crypto from 'crypto';
import { createMessage, createThread, getDb, getMessages, getThread, requireThreadRoster } from './db.js';
import { listCompanions } from './db/rooms.js';
import { getConfig, setConfig } from './db/config.js';

export const ROUNDS = 3;
export const DEFAULT_MINUTES = 25;
export const HUNT_ITEMS = 5;

/** A companion's id from the roster, 'all' for every companion, or 'human'
 *  for a human friend (the house hosts as game master). */
export type Partner = string;
export const ALL = 'all';
export const HUMAN = 'human';

// ─── The table ─────────────────────────────────────────────────────
//
// Faces 1-13 are the rewards, and each house fills in its own (all but 11,
// Swap, whose rule the roll depends on). 14-20 are the rules of the dice and
// stay fixed. The defaults are blanks; the owner's words live in the house
// config under one key, and an empty face falls back to its blank.

/** The faces the owner writes. */
export const EDITABLE_FACES: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13];
export const FACE_MAX = 40;
const FACES_KEY = 'doubles.faces';

/** The table as it ships: blanks for the owner's faces, the rules fixed. */
export const D20: Readonly<Record<number, string>> = Object.freeze({
  ...Object.fromEntries(EDITABLE_FACES.map((n) => [n, `Your face ${n}`])),
  11: 'Swap',
  14: 'Reroll', 15: 'Your pick', 16: 'Our pick', 17: 'Double trouble', 18: 'Uno reverse',
  19: 'Saved for later', 20: 'Natural 20',
});

function readOverrides(): Record<number, string> {
  const raw = getConfig(FACES_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<number, string> = {};
    for (const n of EDITABLE_FACES) {
      const v = parsed?.[String(n)];
      if (typeof v === 'string' && v.trim()) out[n] = v.trim().slice(0, FACE_MAX);
    }
    return out;
  } catch {
    return {};
  }
}

/** The house's table: its own words on faces 1-13 where it has them, the blanks elsewhere, the rules on 14-20. */
export function faceTable(): Record<number, string> {
  return { ...D20, ...readOverrides() };
}

/**
 * Save the owner's faces. Replaces what was saved: a face left out or empty
 * goes back to its blank. Only the editable faces are accepted; each is
 * trimmed and at most FACE_MAX characters.
 */
export function saveFaces(input: unknown): Record<number, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DoublesError('Send faces as { "1": "...", ... }.');
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const n = Number(key);
    if (!EDITABLE_FACES.includes(n)) throw new DoublesError(`Face ${key} is not yours to change: 1-10, 12 and 13 are.`);
    if (value === null || value === undefined) continue;
    if (typeof value !== 'string') throw new DoublesError(`Face ${n} must be text.`);
    const t = value.trim();
    if (t.length > FACE_MAX) throw new DoublesError(`Face ${n} is too long (${t.length} characters, the limit is ${FACE_MAX}).`);
    if (t) out[String(n)] = t;
  }
  setConfig(FACES_KEY, JSON.stringify(out));
  return faceTable();
}

/** A face written as "Loot drop" or "Scavenger hunt" brings that game piece with it. */
function mechanicOf(label: string): 'loot' | 'hunt' | null {
  const k = label.trim().toLowerCase();
  if (k === 'loot drop') return 'loot';
  if (k === 'scavenger hunt') return 'hunt';
  return null;
}

export class DoublesError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// ─── The roll ──────────────────────────────────────────────────────

export interface RollOutcome {
  /** Every face that came up, in order (rerolls and double trouble included). */
  faces: number[];
  /** What she actually gets: the faces that land as rewards. */
  rewards: Array<{ face: number; name: string }>;
}

const randD20 = (): number => crypto.randomInt(1, 21);

/**
 * One roll of the d20 with the house rules: Reroll rolls again, Double
 * trouble rolls twice more and both land, and Swap rolls again unless she is
 * playing with a human friend. A runaway chain stops at a few faces and gives
 * her the pick (15), so a roll always lands on something.
 */
export function rollD20(partner: Partner, rand: () => number = randD20, table: Record<number, string> = faceTable()): RollOutcome {
  const faces: number[] = [];
  const rewards: RollOutcome['rewards'] = [];
  const land = (budget: number): void => {
    if (faces.length >= 8 || budget <= 0) { rewards.push({ face: 15, name: table[15] }); return; }
    const face = rand();
    faces.push(face);
    if (face === 14) return land(budget - 1);
    if (face === 11 && partner !== HUMAN) return land(budget - 1);
    if (face === 17) { land(budget - 1); land(budget - 1); return; }
    rewards.push({ face, name: table[face] });
  };
  land(4);
  return { faces, rewards };
}

// ─── What she can find, and what can drop ──────────────────────────

const HUNT_POOL = [
  'something purple', 'a shoe', 'something gold', 'a seashell', 'something soft', 'something older than you',
  'a heart shape', 'something that sparkles', 'a plant', 'something with a face on it', 'something red',
  'a spoon', 'something that smells good', 'a crystal', 'something a kid would love', 'a book with a blue cover',
  'something round', 'something that makes noise', 'a photo of you smiling', 'something fuzzy', 'a key',
  'something from the ocean', 'a lipstick', 'something striped', 'something tiny', 'a candle',
  'your favorite mug', 'a pet toy', 'something in a jar', 'a hair tie',
];

const LOOT_POOL: Array<{ name: string; inscription: string }> = [
  { name: 'The Lava-Proof Sock', inscription: 'Worn by one who never touched the floor.' },
  { name: 'A Jar of Bottled Thunder', inscription: 'Open only when the room gets too quiet.' },
  { name: 'The Crooked Crown', inscription: 'For the queen of getting it done anyway.' },
  { name: 'Silver Thimble of Small Victories', inscription: 'One stitch at a time still counts.' },
  { name: 'The Pocket Moon', inscription: 'Glows a little brighter every round you finish.' },
  { name: 'A Feather from the Night Mail', inscription: 'Carried home by a bird who waited for you.' },
  { name: 'The Wax Seal of Approval', inscription: 'Pressed by hand. Do not ask whose.' },
  { name: 'Badge of Excellent Chaos', inscription: 'Awarded for getting it done sideways.' },
  { name: 'A Shard of Opal Glass', inscription: 'Every color you were today.' },
  { name: 'The Unbroken Hourglass', inscription: 'Time you took back.' },
  { name: 'Tiny Brass Compass', inscription: 'It only ever points home.' },
  { name: 'A Ribbon of Wild Magic', inscription: 'Do not tie it to anything you want to keep normal.' },
  { name: 'The Velvet Dice Bag', inscription: 'Something in here is always rolling a 20.' },
  { name: 'One Gold Star (Real)', inscription: 'Not a sticker. An actual star. Handle with care.' },
  { name: 'The Lucky Hair Tie', inscription: 'Has survived three couches and a toddler.' },
];

export function pickHunt(rand: (n: number) => number = (n) => crypto.randomInt(0, n)): string[] {
  const pool = HUNT_POOL.slice();
  const out: string[] = [];
  while (out.length < HUNT_ITEMS && pool.length) out.push(pool.splice(rand(pool.length), 1)[0]);
  return out;
}

export function pickLoot(rand: (n: number) => number = (n) => crypto.randomInt(0, n)): { name: string; inscription: string } {
  return LOOT_POOL[rand(LOOT_POOL.length)];
}

// ─── What we're told in chat ───────────────────────────────────────

/** Display names by companion id, read from the roster. A companion's slug
 *  (what the phone's roster calls it) is accepted too and resolves to the id. */
function companionNames(): Map<string, string> {
  return new Map(listCompanions().map((c) => [c.id, c.display_name || c.id]));
}

function resolveCompanion(partner: string): string | null {
  if (companionNames().has(partner)) return partner;
  const row = getDb().prepare('SELECT id FROM companions WHERE slug = ?').get(partner) as { id: string } | undefined;
  return row?.id ?? null;
}

/** Who is playing, in plain words (the chat line and the prompts). */
export function partnerLabel(partner: Partner, friend: string | null): string {
  if (partner === HUMAN) return friend || 'a friend';
  if (partner === ALL) return 'all of you';
  return companionNames().get(partner) ?? partner;
}

function who(partner: Partner, friend: string | null): string {
  if (partner === ALL) return 'All of her companions are her partners this game.';
  if (partner !== HUMAN) {
    const names = companionNames();
    const name = names.get(partner) ?? partner;
    const others = [...names.entries()].filter(([id]) => id !== partner).map(([, n]) => n);
    return others.length
      ? `${name} is her partner this game; ${others.join(', ')} sit${others.length === 1 ? 's' : ''} this one out unless she calls them in.`
      : `${name} is her partner this game.`;
  }
  return `She is playing with a human friend${friend ? `, ${friend}` : ''}. You are not playing; you are the house's game master, hosting and delivering rewards for both of them.`;
}

const SPIRIT = 'This is a game she plays with people who love her: playful, warm, a little wild, and the rewards land in real life. Stay unmistakably yourselves. Never be cruel to her, never refuse to play, never walk out.';

/** The words we get when a round starts. */
export function roundPrompt(opts: { partner: Partner; friend: string | null; round: number; yourTask: string; friendTask: string | null; minutes: number }): string {
  const lines = [
    `[Doubles & Dice: round ${opts.round} of ${ROUNDS}] ${who(opts.partner, opts.friend)} ${SPIRIT}`,
    `Her task for the next ${opts.minutes} minutes: ${opts.yourTask}`,
  ];
  if (opts.partner === HUMAN) {
    lines.push(`${opts.friend ?? 'Her friend'}'s task: ${opts.friendTask ?? '(not given)'}. Kick them both off in a line or two.`);
  } else {
    lines.push('Pick a task of your own for this round and actually do it now, in this reply: a short letter to her, a note, a little world detail, or a small plan (40-180 words). Finished and real, not promised. Then one line to send her off to hers.');
  }
  return lines.join('\n');
}

/** How a reward from 1 to 13 is delivered, in the house's own words. */
function howFor(face: number, label: string): string {
  const mech = mechanicOf(label);
  if (mech === 'loot') return `${label}: present the keepsake named below, which is now in her loot bag, and offer her a real treat too if you like (a snack, a ten-minute break, a song you pick).`;
  if (mech === 'hunt') return `${label}: she has to find and photograph the five things listed below. Cheer her on; her photos will come into the game room one by one.`;
  if (/^Your face \d+$/.test(label)) {
    return `${label}: this face is still blank on her table. Invent a reward on the spot in the spirit of the game, deliver it now, and tell her she can fill the face in (Edit your table).`;
  }
  return `${label} (face ${face}): this is her reward, in her words. Deliver it now, in real life, in the spirit of the game; if it calls for a picture, draw it with your generate_image tool.`;
}

const RULES: Record<number, string> = {
  11: 'Swap: she and her friend trade tasks for the next round.',
  15: "Your pick: ask her which reward from 1 to 13 she wants, then deliver it.",
  16: 'Our pick: you choose one of rewards 1 to 13 for her. She gets no say. Deliver it.',
  18: 'Uno reverse: the reward lands on you instead. Pick one of rewards 1 to 13 and do it yourselves.',
  19: 'Saved for later: she banked a token in her bag, to cash in for any reward whenever she likes. Celebrate it.',
  20: 'Natural 20: she picks any reward from 1 to 13, and you draw her a surprise picture right now with your generate_image tool.',
};

function how(face: number, name: string): string {
  return RULES[face] ?? howFor(face, name);
}

/** The words we get after a roll. */
export function rollPrompt(opts: { partner: Partner; friend: string | null; round: number; outcome: RollOutcome; hunt: string[] | null; loot: { name: string; inscription: string } | null }): string {
  const table = faceTable();
  const faces = opts.outcome.faces.map((f) => `${f} (${table[f]})`).join(' → ');
  const lines = [
    `[Doubles & Dice: round ${opts.round} rolled] ${who(opts.partner, opts.friend)} ${SPIRIT}`,
    `The d20 came up: ${faces}.`,
    'Announce the roll and start the reward right away, in this reply:',
    ...opts.outcome.rewards.map((r) => `- ${how(r.face, r.name)}`),
  ];
  if (opts.loot) lines.push(`Her keepsake: "${opts.loot.name}", inscribed: "${opts.loot.inscription}"`);
  if (opts.hunt) lines.push(`Her five things to find: ${opts.hunt.join('; ')}.`);
  if (opts.round >= ROUNDS) lines.push('That was the last round. Wrap the game up with her once the reward is going.');
  return lines.join('\n');
}

// ─── The store ─────────────────────────────────────────────────────

export interface DoublesRound {
  id: string; round: number; yourTask: string; friendTask: string | null; minutes: number;
  startedAt: string; status: 'working' | 'rolled'; faces: number[]; rewards: RollOutcome['rewards'];
  hunt: Array<{ item: string; found: boolean }> | null; rolledAt: string | null;
}
export interface DoublesSession {
  id: string; partner: Partner; friend: string | null; threadId: string; status: 'active' | 'done' | 'abandoned';
  createdAt: string; endedAt: string | null; rounds: DoublesRound[];
}
export interface BagItem { id: string; kind: 'token' | 'loot'; name: string; inscription: string | null; createdAt: string; usedAt: string | null }

interface RoundRow { id: string; session_id: string; round: number; your_task: string; friend_task: string | null; minutes: number; started_at: string; status: string; faces: string | null; rewards: string | null; hunt: string | null; rolled_at: string | null }
interface SessionRow { id: string; partner: string; friend: string | null; thread_id: string; status: string; created_at: string; ended_at: string | null }

const parse = <T>(raw: string | null, fallback: T): T => { if (!raw) return fallback; try { return JSON.parse(raw) as T; } catch { return fallback; } };

function toRound(r: RoundRow): DoublesRound {
  return {
    id: r.id, round: r.round, yourTask: r.your_task, friendTask: r.friend_task, minutes: r.minutes, startedAt: r.started_at,
    status: r.status === 'rolled' ? 'rolled' : 'working', faces: parse(r.faces, []), rewards: parse(r.rewards, []),
    hunt: parse(r.hunt, null), rolledAt: r.rolled_at,
  };
}

function toSession(s: SessionRow): DoublesSession {
  const rows = getDb().prepare('SELECT * FROM doubles_rounds WHERE session_id = ? ORDER BY round').all(s.id) as RoundRow[];
  return {
    id: s.id, partner: s.partner as Partner, friend: s.friend, threadId: s.thread_id,
    status: s.status as DoublesSession['status'], createdAt: s.created_at, endedAt: s.ended_at, rounds: rows.map(toRound),
  };
}

/** The game in play, if there is one. */
export function activeSession(): DoublesSession | null {
  const s = getDb().prepare("SELECT * FROM doubles_sessions WHERE status = 'active' ORDER BY created_at DESC LIMIT 1").get() as SessionRow | undefined;
  return s ? toSession(s) : null;
}

export function getSession(id: string): DoublesSession | null {
  const s = getDb().prepare('SELECT * FROM doubles_sessions WHERE id = ?').get(id) as SessionRow | undefined;
  return s ? toSession(s) : null;
}

const cleanText = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Start a game. With no threadId the game gets a room of its own; a threadId
 * is still accepted (and older games stored one: her chat at the time), and
 * those keep posting where they always did.
 */
export function startSession(input: { partner: unknown; friend?: unknown; threadId?: string }): DoublesSession {
  if (activeSession()) throw new DoublesError('A game is already going. Finish it or abandon it first.', 409);
  const asked = typeof input.partner === 'string' ? input.partner : '';
  const partner = asked === ALL || asked === HUMAN ? asked : resolveCompanion(asked);
  if (!partner) throw new DoublesError('Pick a companion, all of them, or a human friend.');
  const friend = partner === HUMAN ? cleanText(input.friend, 40) || null : null;
  const id = crypto.randomUUID();
  const now = new Date();
  const threadId = input.threadId ?? openGameRoom(id, now);
  getDb().prepare("INSERT INTO doubles_sessions (id, partner, friend, thread_id, status, created_at) VALUES (?, ?, ?, ?, 'active', ?)")
    .run(id, partner, friend, threadId, now.toISOString());
  return getSession(id) as DoublesSession;
}

// ─── The game room ─────────────────────────────────────────────────

const ROOM_KEY = (threadId: string) => `doubles.room.${threadId}`;

/** "Doubles & Dice · Dec 20", in the house's own clock. */
export function roomName(at: Date): string {
  const day = at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  return `Doubles & Dice · ${day}`;
}

/**
 * A thread for this one game, built the way the Fleet Room's is: every
 * companion seated and nobody primary (so it shares the warm lane), then
 * archived so it stays out of the chat list and lives on the dice screen.
 * A config row marks it as a game room, so only a room's own lines are ever
 * shown on the dice screen, never her ordinary chat.
 */
function openGameRoom(sessionId: string, at: Date): string {
  const id = crypto.randomUUID();
  const now = at.toISOString();
  createThread({
    id, name: roomName(at), type: 'named', createdAt: now, sessionType: 'v2',
    companionIds: requireThreadRoster(listCompanions().map((c) => c.id)),
  });
  const db = getDb();
  db.prepare('UPDATE threads SET archived_at = ? WHERE id = ?').run(now, id);
  db.prepare('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)').run(ROOM_KEY(id), sessionId);
  createMessage({
    id: crypto.randomUUID(), threadId: id, role: 'system', platform: 'api', createdAt: now,
    content: 'The dice table is set. Three rounds, one d20, and everything said tonight stays in this room.',
  });
  return id;
}

/** True when this thread is a game's own room (not her chat from an older game). */
export function isGameRoom(threadId: string): boolean {
  const row = getDb().prepare('SELECT value FROM config WHERE key = ?').get(ROOM_KEY(threadId));
  return Boolean(row) && Boolean(getThread(threadId));
}

/** One line in the room, the same shape the Fleet Room hands the phone. */
export interface RoomMessage {
  id: string; role: 'user' | 'companion' | 'system'; content: string; companionSlug: string | null; createdAt: string;
}

/** The room's recent lines, oldest first. A photo comes through as a picture. */
export function roomConversation(threadId: string, limit = 100): RoomMessage[] {
  const slugs = new Set(listCompanions().map((c) => c.id));
  return getMessages({ threadId, limit }).map((m) => ({
    id: m.id,
    role: m.role as RoomMessage['role'],
    content: m.content_type === 'image' ? `![photo](${m.content})` : m.content,
    companionSlug: m.companion_id && slugs.has(m.companion_id) ? m.companion_id : null,
    createdAt: m.created_at,
  }));
}

/** The room the dice screen shows: the game in play, or else the last one. */
export function shownRoom(): { sessionId: string; threadId: string } | null {
  const db = getDb();
  const row = (db.prepare("SELECT id, thread_id FROM doubles_sessions WHERE status = 'active' ORDER BY created_at DESC LIMIT 1").get()
    ?? db.prepare("SELECT id, thread_id FROM doubles_sessions ORDER BY COALESCE(ended_at, created_at) DESC LIMIT 1").get()) as { id: string; thread_id: string } | undefined;
  if (!row || !isGameRoom(row.thread_id)) return null;
  return { sessionId: row.id, threadId: row.thread_id };
}

/** What we're told when she speaks into the room; her words ride ahead of it. */
export function sayPrompt(): string {
  return `[Doubles & Dice: she said this in the game room] ${SPIRIT} Answer her here, in the room.`;
}

export function beginRound(sessionId: string, input: { yourTask: unknown; friendTask?: unknown; minutes?: unknown }): { session: DoublesSession; round: DoublesRound } {
  const session = getSession(sessionId);
  if (!session || session.status !== 'active') throw new DoublesError('No game is going.', 404);
  if (session.rounds.some((r) => r.status === 'working')) throw new DoublesError('Roll for this round before starting the next.', 409);
  if (session.rounds.length >= ROUNDS) throw new DoublesError('All three rounds are played.', 409);
  const yourTask = cleanText(input.yourTask, 300);
  if (!yourTask) throw new DoublesError('Write what you are doing this round.');
  const friendTask = session.partner === HUMAN ? cleanText(input.friendTask, 300) || null : null;
  const minutes = Math.round(Number(input.minutes ?? DEFAULT_MINUTES));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) throw new DoublesError('Set the timer between 1 and 180 minutes.');
  const id = crypto.randomUUID();
  getDb().prepare("INSERT INTO doubles_rounds (id, session_id, round, your_task, friend_task, minutes, started_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'working')")
    .run(id, sessionId, session.rounds.length + 1, yourTask, friendTask, minutes, new Date().toISOString());
  const next = getSession(sessionId) as DoublesSession;
  return { session: next, round: next.rounds[next.rounds.length - 1] };
}

export function rollRound(sessionId: string, rand?: () => number): { session: DoublesSession; round: DoublesRound; outcome: RollOutcome; loot: { name: string; inscription: string } | null; hunt: string[] | null } {
  const session = getSession(sessionId);
  if (!session || session.status !== 'active') throw new DoublesError('No game is going.', 404);
  const round = session.rounds.find((r) => r.status === 'working');
  if (!round) throw new DoublesError('Start a round before rolling.', 409);
  const outcome = rollD20(session.partner, rand);
  const db = getDb();
  const now = new Date().toISOString();
  let loot: { name: string; inscription: string } | null = null;
  let hunt: string[] | null = null;
  db.transaction(() => {
    for (const r of outcome.rewards) {
      if (r.face === 19) addBag('token', 'Saved for later', 'Cash in for any reward, any time.');
      const mech = mechanicOf(r.name);
      if (mech === 'loot' && !loot) { loot = pickLoot(); addBag('loot', loot.name, loot.inscription); }
      if (mech === 'hunt' && !hunt) hunt = pickHunt();
    }
    db.prepare("UPDATE doubles_rounds SET status = 'rolled', faces = ?, rewards = ?, hunt = ?, rolled_at = ? WHERE id = ?")
      .run(JSON.stringify(outcome.faces), JSON.stringify(outcome.rewards), hunt ? JSON.stringify((hunt as string[]).map((item) => ({ item, found: false }))) : null, now, round.id);
    if (round.round >= ROUNDS) db.prepare("UPDATE doubles_sessions SET status = 'done', ended_at = ? WHERE id = ?").run(now, sessionId);
  })();
  const next = getSession(sessionId) as DoublesSession;
  return { session: next, round: next.rounds.find((r) => r.id === round.id) as DoublesRound, outcome, loot, hunt };
}

export function abandonSession(sessionId: string): void {
  getDb().prepare("UPDATE doubles_sessions SET status = 'abandoned', ended_at = ? WHERE id = ? AND status = 'active'").run(new Date().toISOString(), sessionId);
}

/** Tick one scavenger-hunt item found. Returns the item and how many are found. */
export function markFound(roundId: string, index: number): { item: string; found: number; total: number } {
  const row = getDb().prepare('SELECT * FROM doubles_rounds WHERE id = ?').get(roundId) as RoundRow | undefined;
  const hunt = row ? parse<Array<{ item: string; found: boolean }> | null>(row.hunt, null) : null;
  if (!row || !hunt) throw new DoublesError('There is no scavenger hunt on that round.', 404);
  if (!Number.isInteger(index) || index < 0 || index >= hunt.length) throw new DoublesError('That is not on the list.');
  hunt[index].found = true;
  getDb().prepare('UPDATE doubles_rounds SET hunt = ? WHERE id = ?').run(JSON.stringify(hunt), roundId);
  return { item: hunt[index].item, found: hunt.filter((h) => h.found).length, total: hunt.length };
}

// ─── Her bag ───────────────────────────────────────────────────────

function addBag(kind: BagItem['kind'], name: string, inscription: string | null): void {
  getDb().prepare('INSERT INTO doubles_bag (id, kind, name, inscription, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), kind, name, inscription, new Date().toISOString());
}

export function listBag(): BagItem[] {
  const rows = getDb().prepare('SELECT * FROM doubles_bag ORDER BY created_at DESC').all() as Array<{ id: string; kind: string; name: string; inscription: string | null; created_at: string; used_at: string | null }>;
  return rows.map((r) => ({ id: r.id, kind: r.kind === 'token' ? 'token' : 'loot', name: r.name, inscription: r.inscription, createdAt: r.created_at, usedAt: r.used_at }));
}

/** Cash a saved-for-later token in for one of rewards 1-13. A face written
 *  "Loot drop" drops its keepsake into the bag; "Scavenger hunt" hands her five things to find. */
export function useToken(id: string, face: unknown): { face: number; name: string; loot: { name: string; inscription: string } | null; hunt: string[] | null } {
  const n = Number(face);
  if (!Number.isInteger(n) || n < 1 || n > 13) throw new DoublesError('Pick a reward from 1 to 13.');
  const row = getDb().prepare("SELECT id FROM doubles_bag WHERE id = ? AND kind = 'token' AND used_at IS NULL").get(id);
  if (!row) throw new DoublesError('That token is already spent.', 404);
  const name = faceTable()[n];
  const mech = mechanicOf(name);
  let loot: { name: string; inscription: string } | null = null;
  getDb().transaction(() => {
    getDb().prepare('UPDATE doubles_bag SET used_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    if (mech === 'loot') { loot = pickLoot(); addBag('loot', loot.name, loot.inscription); }
  })();
  return { face: n, name, loot, hunt: mech === 'hunt' ? pickHunt() : null };
}

export function tokenPrompt(reward: { face: number; name: string; loot: { name: string; inscription: string } | null; hunt: string[] | null }): string {
  const lines = [`[Doubles & Dice: token cashed in] ${SPIRIT}`, `She cashed in a saved-for-later token for ${reward.face} (${reward.name}). Deliver it now:`, `- ${how(reward.face, reward.name)}`];
  if (reward.loot) lines.push(`Her keepsake: "${reward.loot.name}", inscribed: "${reward.loot.inscription}"`);
  if (reward.hunt) lines.push(`Her five things to find (she'll send photos in the game room): ${reward.hunt.join('; ')}.`);
  return lines.join('\n');
}
