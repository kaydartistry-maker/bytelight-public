// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Keeper games in a familiar's room: tug-of-war and Crooked Dice, played by
// the owner and the companions, with the familiar as referee (and not an
// honest one). Pure rules: no storage, no clock, dice passed in.
//
// Tug is turn by turn: each heave drags the knot one or two marks; first to
// drag it five marks their way wins the round. Crooked Dice: one player takes
// over or under seven with a stake, the other takes the other side, and the
// familiar rolls two dice. Seven is a push. A mischievous familiar may lean
// on the rope, or breathe on a die, for whoever it likes best.

export const TUG_GOAL = 5;

/** A keeper: the owner ('owner') or a companion who plays. */
export interface Keeper { id: string; name: string; emoji?: string }

export interface TugState {
  /** players[0] pulls toward negative, players[1] toward positive. */
  players: [string, string];
  position: number;
  turn: string;
  wins: Record<string, number>;
  line: string | null;
  /** Set when a round is won; the next heave starts a fresh round between the same two. */
  winner: string | null;
}

export type DiceStatus = 'open' | 'ready' | 'resolved' | 'called-off';
export interface DiceState {
  status: DiceStatus;
  opener: string;
  side: 'over' | 'under';
  against: string;
  stake: string;
  dice: [number, number] | null;
  total: number | null;
  winner: string | null;
  crooked: boolean;
  line: string | null;
  wins: Record<string, number>;
  pushes: number;
}

/** How the referee feels: whose side it is on, and how likely it is to cheat. */
export interface Referee { name: string; favorite: string | null; mischief: number }

const pick = (list: string[], roll: number) => list[Math.min(list.length - 1, Math.max(0, Math.floor(roll * list.length)))];

// ---------------------------------------------------------------------------
// Tug.

export function startTug(a: string, b: string, previous: TugState | null): TugState {
  if (a === b) throw new Error('Tug needs two different people.');
  const same = previous && previous.players.includes(a) && previous.players.includes(b);
  return { players: [a, b], position: 0, turn: a, wins: same ? { ...previous.wins } : { [a]: 0, [b]: 0 }, line: null, winner: null };
}

/**
 * One heave. `rolls` are three numbers in 0..1: how hard, whether the referee
 * meddles, and which line. Throws if it is not this player's turn.
 */
export function heave(state: TugState, who: string, ref: Referee, names: (id: string) => string, rolls: [number, number, number]): TugState {
  if (state.winner) state = { ...state, position: 0, winner: null, turn: who };
  if (!state.players.includes(who)) throw new Error('Only the two on the rope can pull.');
  if (state.turn !== who) throw new Error(`It is ${names(state.turn)}'s pull.`);
  const dir = who === state.players[0] ? -1 : 1;
  const strength = rolls[0] < 0.35 ? 2 : 1;
  let position = state.position + dir * strength;
  let line = strength === 2
    ? pick(['{who} plants their feet and hauls. Two marks.', '{who} throws their whole weight back. Two marks.'], rolls[2]).replace('{who}', names(who))
    : pick(['{who} pulls the knot one mark closer.', '{who} heaves. One mark.', '{who} gains a little ground.'], rolls[2]).replace('{who}', names(who));
  if (ref.favorite && state.players.includes(ref.favorite) && rolls[1] < ref.mischief * 0.3) {
    position += ref.favorite === state.players[0] ? -1 : 1;
    line += ` ${ref.name} grabs the rope and pulls for ${names(ref.favorite)}. Shameless.`;
  }
  const other = state.players[0] === who ? state.players[1] : state.players[0];
  if (Math.abs(position) >= TUG_GOAL) {
    const winner = position < 0 ? state.players[0] : state.players[1];
    const wins = { ...state.wins, [winner]: (state.wins[winner] ?? 0) + 1 };
    line += ` ${names(winner)} drags the knot home and wins the round. ${ref.name} declares this was obviously the plan.`;
    return { ...state, position: position < 0 ? -TUG_GOAL : TUG_GOAL, wins, winner, turn: winner === state.players[0] ? state.players[1] : state.players[0], line };
  }
  return { ...state, position, turn: other, line };
}

// ---------------------------------------------------------------------------
// Crooked Dice.

export function openDice(opener: string, against: string, side: string, stake: string, previous: DiceState | null, names: (id: string) => string): DiceState {
  if (opener === against) throw new Error('Crooked Dice needs two different people.');
  if (previous && (previous.status === 'open' || previous.status === 'ready')) throw new Error('A wager is already on the table.');
  const s = side === 'over' || side === 'under' ? side : null;
  if (!s) throw new Error('Take over or under seven.');
  const clean = stake.trim().slice(0, 140);
  const same = previous && [previous.opener, previous.against].includes(opener) && [previous.opener, previous.against].includes(against);
  return {
    status: 'open', opener, side: s, against, stake: clean, dice: null, total: null, winner: null, crooked: false,
    line: `${names(opener)} takes ${s} seven. ${clean ? `The stake: ${clean}.` : 'Pride is the only collateral.'}`,
    wins: same ? { ...previous.wins } : { [opener]: 0, [against]: 0 }, pushes: same ? previous.pushes : 0,
  };
}

export function acceptDice(state: DiceState, who: string, names: (id: string) => string, ref: Referee): DiceState {
  if (state.status !== 'open') throw new Error('There is no wager waiting.');
  if (who !== state.against) throw new Error(`This one is ${names(state.against)}'s to take.`);
  const other = state.side === 'over' ? 'under' : 'over';
  return { ...state, status: 'ready', line: `${names(who)} takes ${other} seven. ${ref.name} has both dice and an unreliable expression.` };
}

export function callOffDice(state: DiceState, who: string, names: (id: string) => string): DiceState {
  if (state.status !== 'open' && state.status !== 'ready') throw new Error('There is no wager to call off.');
  if (who !== state.opener && who !== state.against) throw new Error('Only the two at the table can call it off.');
  return { ...state, status: 'called-off', line: `${names(who)} calls it off. The dice go back in the pouch.` };
}

/**
 * The roll. `dice` are two fair dice; `meddle` and `which` are 0..1 for
 * whether the referee breathes on one, and which one. A crooked die only ever
 * moves one pip, toward its favorite's side, and the line always says so.
 */
export function rollDice(state: DiceState, who: string, ref: Referee, names: (id: string) => string, dice: [number, number], meddle: number, which: number): DiceState {
  if (state.status !== 'ready') throw new Error(state.status === 'open' ? `${names(state.against)} has not taken the bet yet.` : 'There is nothing to roll for.');
  if (who !== state.opener && who !== state.against) throw new Error('Only the two at the table can call the roll.');
  const d: [number, number] = [dice[0], dice[1]];
  let crooked = false;
  const favoriteSide = ref.favorite === state.opener ? state.side : ref.favorite === state.against ? (state.side === 'over' ? 'under' : 'over') : null;
  if (favoriteSide && meddle < ref.mischief * 0.4) {
    const i = which < 0.5 ? 0 : 1;
    const nudged = favoriteSide === 'over' ? Math.min(6, d[i] + 1) : Math.max(1, d[i] - 1);
    if (nudged !== d[i]) { d[i] = nudged; crooked = true; }
  }
  const total = d[0] + d[1];
  const lead = `${ref.name} rolls ${d[0]} and ${d[1]}.${crooked ? ` (${ref.name} breathed on one of them first. Everyone saw.)` : ''}`;
  if (total === 7) {
    return { ...state, status: 'resolved', dice: d, total, winner: null, crooked, pushes: state.pushes + 1, line: `${lead} Seven exactly. A push. ${ref.name} keeps the moral victory.` };
  }
  const side = total > 7 ? 'over' : 'under';
  const winner = side === state.side ? state.opener : state.against;
  return {
    ...state, status: 'resolved', dice: d, total, winner, crooked,
    wins: { ...state.wins, [winner]: (state.wins[winner] ?? 0) + 1 },
    line: `${lead} ${total}, ${side} seven. ${names(winner)} wins.${state.stake ? ` The stake stands: ${state.stake}.` : ''}`,
  };
}

/** Parses a stored game, or null when there is none or it is junk. */
export function parseTug(raw: string | null | undefined): TugState | null {
  try { const s = raw ? JSON.parse(raw) : null; return s && Array.isArray(s.players) && s.players.length === 2 ? s as TugState : null; } catch { return null; }
}
export function parseDice(raw: string | null | undefined): DiceState | null {
  try { const s = raw ? JSON.parse(raw) : null; return s && typeof s.opener === 'string' ? s as DiceState : null; } catch { return null; }
}
