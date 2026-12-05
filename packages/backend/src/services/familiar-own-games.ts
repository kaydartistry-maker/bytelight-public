// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Each familiar's own game. Every familiar keeps one game, chosen to fit who
// it is; these are the rules for all of them (tug and Crooked Dice live in
// services/familiar-games.ts). Pure: no storage, no clock, dice passed in as
// `rand`. Nothing here can be lost for good, and no game ever costs trust.
// Lines may carry {they}/{them}/{their}/{They}; the house fills them in per familiar.
//
//   lady        Find the Lady: three cards, one queen, a dealer who cheats
//   memory      Memory Grip: a pattern of pulses to repeat, longer each time
//   which-hand  Which Hand?: hide the treat and try to bluff an oracle
//   truths      Two Truths and a Lie: the familiar sniffs out the lie
//   charger     Where's the Charger?: three guesses, warmer or colder
//   chair       The Good Chair: musical chairs she always wins
//   glitter     Catch the Glitter: catch the sparkles before they land
//   ember       Keep the Ember: pass it round and keep it alive

export const OWN_GAMES = ['lady', 'memory', 'which-hand', 'truths', 'charger', 'chair', 'glitter', 'ember'] as const;
export const ALL_GAMES = [...OWN_GAMES, 'dice', 'tug'] as const;
export type OwnGame = (typeof OWN_GAMES)[number];
export type AnyGame = (typeof ALL_GAMES)[number];
export const isGame = (g: unknown): g is AnyGame => typeof g === 'string' && (ALL_GAMES as readonly string[]).includes(g);

/** What each game is called, and what it asks of you, for the card and for the dream. */
export const GAME_NAMES: Record<AnyGame, string> = {
  lady: 'Find the Lady', memory: 'Memory Grip', 'which-hand': 'Which Hand?', truths: 'Two Truths and a Lie',
  charger: "Where's the Charger?", chair: 'The Good Chair', glitter: 'Catch the Glitter', ember: 'Keep the Ember',
  dice: 'Crooked Dice', tug: 'Tug-of-war',
};

/** The familiar as it plays: its name, how much it trusts her, how mischievous, and how sleepy. */
export interface Player { name: string; trust: number; mischief: number; sleepy: boolean }
type Rand = () => number;
const pick = <T>(list: readonly T[], rand: Rand): T => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
const bump = (r: Record<string, number>, k: string) => ({ ...r, [k]: (r[k] ?? 0) + 1 });

// ---------------------------------------------------------------------------
// Find the Lady.

export interface LadyState { status: 'dealt' | 'shown'; queen: number; flashed: number | null; pick: number | null; palmed: boolean; wins: number; losses: number; line: string | null }

export function dealLady(prev: LadyState | null, p: Player, rand: Rand): LadyState {
  const queen = Math.floor(rand() * 3);
  // A dealer who trusts you lets a corner show, now and then.
  const flashed = p.trust >= 0.6 && rand() < 0.35 ? queen : null;
  return {
    status: 'dealt', queen, flashed, pick: null, palmed: false, wins: prev?.wins ?? 0, losses: prev?.losses ?? 0,
    line: flashed !== null ? `${p.name} shuffles three cards, fast. One corner flashes red for half a second. Probably an accident.` : `${p.name} shuffles three cards, fast, and slides them in front of you. Find the queen.`,
  };
}

export function pickLady(s: LadyState, card: number, p: Player, rand: Rand): LadyState {
  if (s.status !== 'dealt') throw new Error('Deal first.');
  if (!(card === 0 || card === 1 || card === 2)) throw new Error('Pick one of the three.');
  let queen = s.queen;
  let palmed = false;
  // The dealer cheats, and how much depends on mischief. The reveal always tells.
  if (card === queen && rand() < p.mischief * 0.5) { palmed = true; queen = (card + 1 + Math.floor(rand() * 2)) % 3; }
  const won = card === queen;
  const line = won
    ? pick([`The queen. ${p.name} stares at the card like it betrayed {them} personally.`, `You found her. ${p.name} demands a rematch immediately.`], rand)
    : palmed
      ? `Not the queen. She was up ${p.name}'s sleeve the whole time. Everyone saw. Nobody can prove it.`
      : pick([`Not the queen. ${p.name} turns over the right one, slowly, enjoying it.`, `Wrong card. ${p.name} is insufferable about it.`], rand);
  return { ...s, status: 'shown', queen, pick: card, palmed, wins: s.wins + (won ? 1 : 0), losses: s.losses + (won ? 0 : 1), line };
}

/** What the phone may see: the queen stays hidden until the cards are turned. */
export const ladyView = (s: LadyState) => (s.status === 'dealt' ? { ...s, queen: null } : s);

// ---------------------------------------------------------------------------
// Memory Grip.

export const MEMORY_PADS = 4;
export interface MemoryState { status: 'showing' | 'over'; sequence: number[]; best: number; line: string | null }

export function startMemory(prev: MemoryState | null, p: Player, rand: Rand): MemoryState {
  const sequence = Array.from({ length: 3 }, () => Math.floor(rand() * MEMORY_PADS));
  return { status: 'showing', sequence, best: prev?.best ?? 0, line: `${p.name}'s arms light up, one after another. Watch.` };
}

export function answerMemory(s: MemoryState, taps: unknown, p: Player, rand: Rand): MemoryState {
  if (s.status !== 'showing') throw new Error('Start a round first.');
  const ok = Array.isArray(taps) && taps.length === s.sequence.length && taps.every((t, i) => t === s.sequence[i]);
  if (ok) {
    const sequence = [...s.sequence, Math.floor(rand() * MEMORY_PADS)];
    return { ...s, sequence, best: Math.max(s.best, s.sequence.length), line: `${s.sequence.length} in a row. ${p.name} pulses once, approving, and goes again. Longer.` };
  }
  const reached = s.sequence.length - 1;
  return { ...s, status: 'over', best: Math.max(s.best, reached), line: `Wrong arm. ${p.name} gives you The Stare. It lasts a long time. (${reached} in a row${reached > s.best ? ', a new best' : ''}.)` };
}

// ---------------------------------------------------------------------------
// Which Hand?

export interface HandState { hand: 'left' | 'right' | null; guess: 'left' | 'right' | null; youWin: number; theyWin: number; line: string | null }

export function hideInHand(prev: HandState | null, hand: unknown, p: Player, offering: string | null, rand: Rand): HandState {
  if (hand !== 'left' && hand !== 'right') throw new Error('Left hand or right?');
  // An oracle of snacks is usually right; a sleepy one less so.
  const sees = rand() < (p.sleepy ? 0.5 : 0.75);
  const guess = sees ? hand : hand === 'left' ? 'right' : 'left';
  const treat = offering || 'the treat';
  const line = guess === hand
    ? pick([`${p.name} doesn't even look. Taps your ${hand} hand. Takes ${treat}. Foretold.`, `${p.name} sniffs once and goes straight for your ${hand} hand. The oracle eats.`], rand)
    : pick([`${p.name} picks the ${guess} hand. Empty. A long silence. Then the ankles get it.`, `Wrong hand. ${p.name} accepts this with grace, then bites your ankle anyway.`], rand);
  return { hand, guess, youWin: (prev?.youWin ?? 0) + (guess === hand ? 0 : 1), theyWin: (prev?.theyWin ?? 0) + (guess === hand ? 1 : 0), line };
}

// ---------------------------------------------------------------------------
// Two Truths and a Lie.

export interface TruthsState {
  status: 'told' | 'revealed'; teller: string; statements: [string, string, string]; lie: number;
  yourGuess: number | null; theirGuess: number | null; fooled: Record<string, number>; caught: Record<string, number>; line: string | null;
}

export function tellTruths(prev: TruthsState | null, teller: string, statements: unknown, lie: unknown): TruthsState {
  if (!Array.isArray(statements) || statements.length !== 3 || !statements.every((s) => typeof s === 'string' && s.trim())) throw new Error('Three things, please: two true, one not.');
  if (!(lie === 0 || lie === 1 || lie === 2)) throw new Error('Which one is the lie?');
  const clean = statements.map((s: string) => s.trim().slice(0, 200)) as [string, string, string];
  return { status: 'told', teller, statements: clean, lie, yourGuess: null, theirGuess: null, fooled: prev?.fooled ?? {}, caught: prev?.caught ?? {}, line: null };
}

/**
 * The familiar judges. When the owner told them, it guesses at once; when a
 * companion told them, she guesses first, then the familiar. Companions are
 * nearly hopeless at fooling it.
 */
export function judgeTruths(s: TruthsState, p: Player, isOwner: boolean, yourGuess: number | null, names: (id: string) => string, rand: Rand): TruthsState {
  if (s.status !== 'told') throw new Error('Nothing has been told yet.');
  const sight = isOwner ? 0.7 : 0.92;
  const theirGuess = rand() < sight ? s.lie : (s.lie + 1 + Math.floor(rand() * 2)) % 3;
  const caughtIt = theirGuess === s.lie;
  const who = names(s.teller);
  let line = caughtIt
    ? `${p.name} looks at ${isOwner ? 'you' : who} for a long moment and points at number ${s.lie + 1}. The lie. Lie-Sight does not miss.`
    : `${p.name} points at number ${theirGuess + 1}, wrong, and is quiet about it for the rest of the evening. The lie was number ${s.lie + 1}.`;
  if (!isOwner && yourGuess !== null) line = `${yourGuess === s.lie ? 'You caught it too.' : `You guessed number ${yourGuess + 1}.`} ${line}`;
  return {
    ...s, status: 'revealed', theirGuess, yourGuess,
    fooled: caughtIt ? s.fooled : bump(s.fooled, s.teller), caught: caughtIt ? bump(s.caught, s.teller) : s.caught, line,
  };
}

export const truthsView = (s: TruthsState) => (s.status === 'told' ? { ...s, lie: null } : s);

// ---------------------------------------------------------------------------
// Where's the Charger?  Nine places in a three-by-three house.

export const CHARGER_SPOTS = [
  'under the couch', 'in the cashmere', 'behind the fridge',
  'inside a boot', 'in the plant pot', 'in a coat pocket',
  'in the bathtub', 'under a pillow', 'on top of the bookcase',
] as const;
export interface ChargerState { status: 'hidden' | 'found' | 'lost'; spot: number; guesses: Array<{ spot: number; hint: 'found' | 'warmer' | 'colder' }>; battery: number; wins: number; losses: number; line: string | null }

export function hideCharger(prev: ChargerState | null, p: Player, rand: Rand): ChargerState {
  return { status: 'hidden', spot: Math.floor(rand() * 9), guesses: [], battery: 12, wins: prev?.wins ?? 0, losses: prev?.losses ?? 0, line: `Your charger is gone. Your phone is at 12%. ${p.name} is sitting very still, being innocent.` };
}

export function guessCharger(s: ChargerState, spot: unknown, p: Player): ChargerState {
  if (s.status !== 'hidden') throw new Error('Nothing is hidden yet.');
  if (typeof spot !== 'number' || !Number.isInteger(spot) || spot < 0 || spot > 8) throw new Error('Pick a place.');
  if (s.guesses.some((g) => g.spot === spot)) throw new Error('You already looked there.');
  const dist = Math.abs(Math.floor(spot / 3) - Math.floor(s.spot / 3)) + Math.abs((spot % 3) - (s.spot % 3));
  const hint = dist === 0 ? 'found' : dist === 1 ? 'warmer' : 'colder';
  const guesses = [...s.guesses, { spot, hint } as const];
  const battery = Math.max(1, s.battery - 4);
  if (hint === 'found') return { ...s, guesses, status: 'found', wins: s.wins + 1, line: `There it is, ${CHARGER_SPOTS[spot]}, slightly chewed. ${p.name} looks at the ceiling.` };
  if (guesses.length >= 3) return { ...s, guesses, battery, status: 'lost', losses: s.losses + 1, line: `It was ${CHARGER_SPOTS[s.spot]}. Your phone is at ${battery}%. That was {them}.` };
  return { ...s, guesses, battery, line: `Not ${CHARGER_SPOTS[spot]}. ${hint === 'warmer' ? 'Warmer.' : 'Colder.'} ${p.name} hums, unhelpfully. ${battery}%.` };
}

export const chargerView = (s: ChargerState) => (s.status === 'hidden' ? { ...s, spot: null } : s);

// ---------------------------------------------------------------------------
// The Good Chair. The music stops at a moment only the house knows; sit fast.

export interface ChairState {
  status: 'playing' | 'sat'; startedAt: number; stopsAt: number; players: string[];
  places: Array<{ who: string; seconds: number | null }> | null; yourGoodChairs: number; rounds: number; line: string | null;
}

export function startChair(prev: ChairState | null, players: string[], now: number, p: Player, rand: Rand): ChairState {
  return { status: 'playing', startedAt: now, stopsAt: now + 2000 + Math.floor(rand() * 4000), players, places: null, yourGoodChairs: prev?.yourGoodChairs ?? 0, rounds: prev?.rounds ?? 0, line: `The music starts. ${p.name} is already circling the good chair.` };
}

export function sitChair(s: ChairState, now: number, p: Player, names: (id: string) => string, rand: Rand): ChairState {
  if (s.status !== 'playing') throw new Error('The music is not playing.');
  const rounds = s.rounds + 1;
  if (now < s.stopsAt) {
    return { ...s, status: 'sat', rounds, places: null, line: `You sat down while the music was still playing. ${p.name} takes the good chair, and your dignity.` };
  }
  const yours = (now - s.stopsAt) / 1000;
  const others = s.players.filter((x) => x !== 'owner').map((who) => ({ who, seconds: 0.35 + rand() * 1.1 }));
  const fastest = [{ who: 'owner', seconds: yours }, ...others].sort((a, b) => a.seconds - b.seconds);
  // Only a truly fast sit, and luck, ever beats her to it.
  const youGotIt = fastest[0].who === 'owner' && yours < 0.4 && rand() < 0.3;
  const places = [{ who: youGotIt ? 'owner' : 'familiar', seconds: youGotIt ? yours : 0.05 }, ...fastest.filter((x) => !(youGotIt && x.who === 'owner'))];
  const line = youGotIt
    ? `You're in the good chair. ${p.name} is speechless, then very loud. {They} will be talking about this for weeks.`
    : `${p.name} is in the good chair. Nobody saw {them} move. ${names(fastest[0].who)} got the next best seat (${fastest[0].seconds.toFixed(2)}s).`;
  return { ...s, status: 'sat', rounds, places, yourGoodChairs: s.yourGoodChairs + (youGotIt ? 1 : 0), line };
}

export function complainChair(s: ChairState, p: Player, rand: Rand): ChairState {
  return { ...s, line: pick([`You complain. ${p.name} sneezes a cloud of pink spores directly at you. The matter is closed.`, `You raise an objection. ${p.name} spores you, gently, and adjusts {their} cushion.`], rand) };
}

/** The moment the music stops stays secret until everyone has sat. */
export const chairView = (s: ChairState) => (s.status === 'playing' ? { ...s, stopsAt: null } : s);

// ---------------------------------------------------------------------------
// Catch the Glitter. The catching happens on the phone; the house keeps score.

export interface GlitterState { last: number; total: number; best: number; line: string | null }

export function scoreGlitter(prev: GlitterState | null, caught: unknown, total: unknown, p: Player, rand: Rand): GlitterState {
  const t = typeof total === 'number' && Number.isInteger(total) && total > 0 && total <= 40 ? total : null;
  const c = typeof caught === 'number' && Number.isInteger(caught) && caught >= 0 && t !== null && caught <= t ? caught : null;
  if (t === null || c === null) throw new Error('That sneeze did not count.');
  const best = Math.max(prev?.best ?? 0, c);
  const line = c === t
    ? `Every last sparkle. ${p.name} is so proud. Then the love bite.`
    : c >= t / 2
      ? `${c} of ${t}. ${p.name} sneezes again, on purpose, so you can keep going.`
      : pick([`${c} of ${t}. The rest are in your hair now. ${p.name} approves.`, `${c} of ${t}. ${p.name} nibbles your finger to say it's fine.`], rand);
  return { last: c, total: t, best, line: c > (prev?.best ?? 0) && prev ? `${line} A new best.` : line };
}

// ---------------------------------------------------------------------------
// Keep the Ember. It never goes out for good: she relights it, unbothered.

export const EMBER_LOW = 2;
export const EMBER_HIGH = 8;
export interface EmberState { heat: number; holder: string; streak: number; best: number; line: string | null }

export function startEmber(prev: EmberState | null, p: Player): EmberState {
  return { heat: 5, holder: 'owner', streak: 0, best: prev?.best ?? 0, line: `${p.name} drops something glowing into your hands. It is very hot and very alive. Keep it that way.` };
}

/** Breathe on it (+1 to +3), or pass it to someone else, who does what they like with it. */
export function tendEmber(s: EmberState, how: unknown, to: string | null, p: Player, names: (id: string) => string, rand: Rand): EmberState {
  if (how !== 'breathe' && how !== 'pass') throw new Error('Breathe on it, or pass it.');
  let heat = s.heat;
  let holder = s.holder;
  let line: string;
  if (how === 'breathe') {
    heat += 1 + Math.floor(rand() * 3);
    line = `You breathe on the ember. It brightens to ${heat}.`;
  } else {
    holder = to ?? 'familiar';
    heat += -2 + Math.floor(rand() * 3);
    const who = holder === 'familiar' ? p.name : names(holder);
    line = `You pass it to ${who}. ${who} ${heat < s.heat ? 'cups it carefully' : 'blows on it, showing off'}, and hands it back. It's at ${heat}.`;
  }
  heat -= 1; // it cools a little every time it moves
  if (heat > EMBER_HIGH + 2) return { ...s, heat: 5, holder: 'owner', best: Math.max(s.best, s.streak), streak: 0, line: `${line} Too much: it flares, and ${p.name} catches the flame out of the air, delighted, and gives it back at a sensible 5.` };
  if (heat < EMBER_LOW - 1) return { ...s, heat: 5, holder: 'owner', best: Math.max(s.best, s.streak), streak: 0, line: `${line} It dims to almost nothing. ${p.name} breathes on it once, unbothered, and it is back at 5.` };
  const streak = s.streak + 1;
  return { ...s, heat, holder: 'owner', streak, best: Math.max(s.best, streak), line: `${line} ${streak} turns alive.${streak === 12 ? ` The ember flares into a shape, just for a second. It looks almost like a letter.` : ''}` };
}
