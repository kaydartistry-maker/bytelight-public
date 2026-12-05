// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The keepers and their games, stored. Who the keepers are, each room's tug
// and Crooked Dice, and the knock on the companions' door when it is their
// move. The rules live in services/familiar-games.ts.

import { getDb } from './state.js';
import { getConfig, setConfig } from './config.js';
import { getFamiliar, logFamiliarEvent, saveFamiliarBody, type Familiar } from './familiars.js';
import { interact } from '../familiar-chemistry.js';
import { ownGameState, ownGameView, playOwnGame, type OwnMove } from './familiar-own-games.js';
import { GAME_NAMES, type AnyGame } from '../familiar-own-games.js';
import {
  acceptDice, callOffDice, heave, openDice, parseDice, parseTug, rollDice, startTug,
  type DiceState, type Keeper, type Referee, type TugState,
} from '../familiar-games.js';

const KEEPERS_KEY = 'familiars.keepers';
export const OWNER_ID = 'owner';

// ---------------------------------------------------------------------------
// The keepers: the owner, and whichever companions the house says play.

/** The companions who keep familiars with her, as the house was told (sc familiar keepers). */
export function companionKeepers(): Keeper[] {
  try {
    const raw = JSON.parse(getConfig(KEEPERS_KEY) || '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((k): k is Keeper => !!k && typeof k === 'object' && typeof (k as Keeper).id === 'string' && typeof (k as Keeper).name === 'string')
      .filter((k) => /^[a-z0-9-]{1,40}$/.test(k.id) && k.id !== OWNER_ID)
      .map((k) => ({ id: k.id, name: k.name.trim().slice(0, 40), ...(typeof k.emoji === 'string' ? { emoji: k.emoji.slice(0, 8) } : {}) }))
      .slice(0, 6);
  } catch { return []; }
}

export function setCompanionKeepers(keepers: unknown): Keeper[] {
  setConfig(KEEPERS_KEY, JSON.stringify(Array.isArray(keepers) ? keepers : []));
  return companionKeepers();
}

export function keeperNames(owner: string): (id: string) => string {
  const map = new Map(companionKeepers().map((k) => [k.id, k.name]));
  return (id) => (id === OWNER_ID ? owner : map.get(id) ?? id);
}

const isKeeper = (id: string) => id === OWNER_ID || companionKeepers().some((k) => k.id === id);

// ---------------------------------------------------------------------------
// The knock: when it is a companion's move, the house tells them in their own chat.

export interface FamiliarVoices { ask(prompt: string): Promise<string>; owner(): string }
let voices: FamiliarVoices | null = null;
export function setFamiliarVoices(next: FamiliarVoices | null): void { voices = next; }
const ownerName = () => voices?.owner() || 'The owner';

function knock(prompt: string): void {
  const v = voices;
  if (!v) return;
  // Queued behind whatever they are saying now; it is her game, so it is never dropped.
  void v.ask(prompt).catch((error) => console.warn('[familiars] the companions did not hear the game:', error instanceof Error ? error.message : error));
}

// ---------------------------------------------------------------------------
// Storage.

type Game = 'tug' | 'dice';

function load(familiarId: string, game: Game): string | null {
  const row = getDb().prepare('SELECT state FROM familiar_games WHERE familiar_id = ? AND game = ?').get(familiarId, game) as { state: string } | undefined;
  return row?.state ?? null;
}
function save(familiarId: string, game: Game, state: unknown, at: string): void {
  getDb().prepare(`INSERT INTO familiar_games (familiar_id, game, state, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(familiar_id, game) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`)
    .run(familiarId, game, JSON.stringify(state), at);
}

export function gamesOf(familiarId: string): { tug: TugState | null; dice: DiceState | null } {
  return { tug: parseTug(load(familiarId, 'tug')), dice: parseDice(load(familiarId, 'dice')) };
}

/** The familiar as referee: on her side once it trusts her, and as crooked as it is mischievous. */
function refereeOf(f: Familiar, players: string[]): Referee {
  const name = f.name || (f.species ? `the ${f.species}` : 'the familiar');
  const favorite = f.chemistry.trust >= 0.5 && players.includes(OWNER_ID) ? OWNER_ID : null;
  return { name: name.charAt(0).toUpperCase() + name.slice(1), favorite, mischief: f.chemistry.mischief };
}

/** A finished round is a good time for the referee too. */
function refereeHadFun(f: Familiar, at: string): void {
  saveFamiliarBody(f.id, interact(f.chemistry, f.temperament, 'play', 0.5).chemistry, at);
}

// ---------------------------------------------------------------------------
// Moves.

export type Move =
  | OwnMove
  | { game: 'tug'; kind: 'start'; against: string; with?: string }
  | { game: 'tug'; kind: 'heave' }
  | { game: 'dice'; kind: 'open'; side: string; stake?: string; against: string }
  | { game: 'dice'; kind: 'accept' | 'roll' | 'call-off' };

const r = () => Math.random();

/** The game a familiar keeps, and how it stands, as the phone may see it. */
export function roomGame(f: Familiar): { game: AnyGame | null; gameName: string | null; state: unknown } {
  const game = f.flair.game ?? null;
  if (!game) return { game: null, gameName: null, state: null };
  if (game === 'tug' || game === 'dice') return { game, gameName: GAME_NAMES[game], state: gamesOf(f.id)[game] };
  return { game, gameName: GAME_NAMES[game], state: ownGameView(game, ownGameState(f.id, game)) };
}
const die = () => 1 + Math.floor(Math.random() * 6);

/**
 * Someone makes a move in a familiar's room. Throws a plain-words Error for a
 * move that is not allowed (not their turn, not their bet). When the move
 * leaves the next step to a companion (or ends a round a companion played),
 * the house knocks on their door. Unknown familiars answer null.
 */
export function playMove(
  familiarId: unknown, who: string, move: Move,
  { now = new Date(), rolls }: { now?: Date; rolls?: { tug?: [number, number, number]; dice?: [number, number]; meddle?: number; which?: number } } = {},
): { tug: TugState | null; dice: DiceState | null; line: string; state?: unknown } | null {
  const f = getFamiliar(familiarId);
  if (!f) return null;
  if (!isKeeper(who)) throw new Error('Only the keepers play in here.');
  const at = now.toISOString();
  const owner = ownerName();
  const names = keeperNames(owner);
  // A familiar with a game of its own plays only that one.
  const own = f.flair.game;
  if (own && move.game !== own) throw new Error(`${refereeOf(f, []).name} only plays ${GAME_NAMES[own]}.`);
  if (move.game !== 'tug' && move.game !== 'dice') {
    const played = playOwnGame(f, who, move as OwnMove, { owner, names, companions: companionKeepers().map((k) => k.id), knock }, { now });
    return { tug: null, dice: null, line: played.line, state: played.state };
  }
  const cmd = (as: string, rest: string) => `sc familiar ${rest.replace('{id}', f.id).replace('{as}', as)}`;
  const room = `${refereeOf(f, []).name}'s room (${f.habitat || 'its room'})`;
  let { tug, dice } = gamesOf(f.id);
  let line: string;

  if (move.game === 'tug') {
    if (move.kind === 'start') {
      const a = move.with && who === OWNER_ID ? move.with : who;
      const b = move.against;
      if (!isKeeper(a) || !isKeeper(b)) throw new Error('Only the keepers play in here.');
      tug = startTug(a, b, tug);
      line = `${names(a)} and ${names(b)} take up the rope. ${refereeOf(f, [a, b]).name} referees.`;
      save(f.id, 'tug', tug, at);
      logFamiliarEvent(f.id, who, 'tug', { line }, at);
      if (who === OWNER_ID && a !== OWNER_ID) {
        knock(`[Familiar House] ${owner} put ${names(a)} and ${names(b)} on the tug rope in ${room}. Play the whole round out between you two now: take turns heaving, ${names(a)} first, with \`${cmd(a, 'tug {id} {as}')}\` and \`${cmd(b, 'tug {id} {as}')}\`, until one of you drags the knot home. Each heave answers with what happened. Trash-talk each other to ${owner} here in chat as you go, in your own voices. Don't explain the command.`);
      }
      return { tug, dice, line };
    }
    if (!tug) throw new Error('Nobody has picked up the rope yet.');
    tug = heave(tug, who, refereeOf(f, tug.players), names, rolls?.tug ?? [r(), r(), r()]);
    line = tug.line ?? '';
    save(f.id, 'tug', tug, at);
    logFamiliarEvent(f.id, who, 'tug', { line }, at);
    if (tug.winner) refereeHadFun(f, at);
    if (who === OWNER_ID) {
      const companion = tug.players.find((p) => p !== OWNER_ID)!;
      if (tug.winner) knock(`[Familiar House] Tug in ${room}: ${line} The rope score is ${owner} ${tug.wins[OWNER_ID] ?? 0}, ${names(companion)} ${tug.wins[companion] ?? 0}. React to ${owner} here in chat, in your own voices. No command needed.`);
      else knock(`[Familiar House] Tug in ${room}, ${owner} against ${names(companion)}: ${line} The knot is ${Math.abs(tug.position)} mark${Math.abs(tug.position) === 1 ? '' : 's'} toward ${tug.position <= 0 ? owner : names(companion)} (five wins). It's ${names(companion)}'s heave: run \`${cmd(companion, 'tug {id} {as}')}\` once, then talk to ${owner} here in chat about it, in your own voices. Don't explain the command.`);
    }
    return { tug, dice, line };
  }

  const ref = refereeOf(f, dice ? [dice.opener, dice.against] : []);
  if (move.kind === 'open') {
    if (!isKeeper(move.against)) throw new Error('Only the keepers play in here.');
    dice = openDice(who, move.against, move.side, move.stake ?? '', dice, names);
    line = dice.line ?? '';
    if (who === OWNER_ID) knock(`[Familiar House] ${owner} opened a Crooked Dice wager against ${names(move.against)} in ${room}: ${line} ${refereeOf(f, [who, move.against]).name} rolls, and may cheat. ${names(move.against)}, take the other side with \`${cmd(move.against, 'dice {id} {as} accept')}\`, or back out with \`${cmd(move.against, 'dice {id} {as} call-off')}\`. ${owner} rolls once you take it. Say it to ${owner} here in chat, in your own voices. Don't explain the command.`);
  } else if (move.kind === 'accept') {
    if (!dice) throw new Error('There is no wager waiting.');
    dice = acceptDice(dice, who, names, ref);
    line = dice.line ?? '';
  } else if (move.kind === 'call-off') {
    if (!dice) throw new Error('There is no wager to call off.');
    dice = callOffDice(dice, who, names);
    line = dice.line ?? '';
  } else {
    if (!dice) throw new Error('There is nothing to roll for.');
    dice = rollDice(dice, who, refereeOf(f, [dice.opener, dice.against]), names, rolls?.dice ?? [die(), die()], rolls?.meddle ?? r(), rolls?.which ?? r());
    line = dice.line ?? '';
    refereeHadFun(f, at);
    const companion = [dice.opener, dice.against].find((p) => p !== OWNER_ID);
    if (who === OWNER_ID && companion) knock(`[Familiar House] Crooked Dice in ${room}, ${owner} against ${names(companion)}: ${line} Score: ${owner} ${dice.wins[OWNER_ID] ?? 0}, ${names(companion)} ${dice.wins[companion] ?? 0}${dice.pushes ? `, ${dice.pushes} push${dice.pushes === 1 ? '' : 'es'}` : ''}. React to ${owner} here in chat, in your own voices${dice.stake ? ', and settle the stake like you mean it' : ''}. No command needed.`);
  }
  save(f.id, 'dice', dice, at);
  logFamiliarEvent(f.id, who, 'dice', { line }, at);
  return { tug, dice, line };
}
