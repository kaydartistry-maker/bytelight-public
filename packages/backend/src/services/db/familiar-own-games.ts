// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Each familiar's own game, stored and played. The rules live in
// services/familiar-own-games.ts; tug and Crooked Dice, the keepers, and the
// knock on the companions' door live in ./familiar-games.ts.

import { getDb } from './state.js';
import { logFamiliarEvent, saveFamiliarBody, subjectOf, type Familiar } from './familiars.js';
import { interact } from '../familiar-chemistry.js';
import { fill } from '../familiar-lines.js';
import {
  answerMemory, chairView, chargerView, complainChair, dealLady, guessCharger, hideCharger, hideInHand, judgeTruths,
  ladyView, pickLady, scoreGlitter, sitChair, startChair, startEmber, startMemory, tellTruths, tendEmber, truthsView,
  type AnyGame, type ChairState, type ChargerState, type EmberState, type GlitterState, type HandState, type LadyState,
  type MemoryState, type OwnGame, type Player, type TruthsState,
} from '../familiar-own-games.js';

export type OwnMove = { game: OwnGame; kind: string } & Record<string, unknown>;

/** How the house knocks, and who plays: handed in by ./familiar-games.ts so the two never import each other in a loop. */
export interface Table {
  owner: string;
  names: (id: string) => string;
  companions: string[];
  knock: (prompt: string) => void;
}

function load<T>(familiarId: string, game: AnyGame): T | null {
  const row = getDb().prepare('SELECT state FROM familiar_games WHERE familiar_id = ? AND game = ?').get(familiarId, game) as { state: string } | undefined;
  if (!row) return null;
  try { return JSON.parse(row.state) as T; } catch { return null; }
}
function save(familiarId: string, game: AnyGame, state: unknown, at: string): void {
  getDb().prepare(`INSERT INTO familiar_games (familiar_id, game, state, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(familiar_id, game) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`)
    .run(familiarId, game, JSON.stringify(state), at);
}

const playerOf = (f: Familiar): Player => {
  const name = f.name || (f.species ? `the ${f.species}` : 'the familiar');
  return { name: name.charAt(0).toUpperCase() + name.slice(1), trust: f.chemistry.trust, mischief: f.chemistry.mischief, sleepy: f.mood === 'sleepy' };
};

/** What the phone may see of a game: nothing hidden leaks (the queen, the lie, the charger, the moment the music stops). */
export function ownGameView(game: AnyGame, state: unknown): unknown {
  if (!state) return null;
  if (game === 'lady') return ladyView(state as LadyState);
  if (game === 'truths') return truthsView(state as TruthsState);
  if (game === 'charger') return chargerView(state as ChargerState);
  if (game === 'chair') return chairView(state as ChairState);
  return state;
}

export function ownGameState(familiarId: string, game: AnyGame): unknown {
  return load(familiarId, game);
}

/** Knock about the chair at most this often, so a run of rounds is one conversation, not ten. */
const CHAIR_KNOCK_EVERY_MS = 20 * 60 * 1000;

/**
 * A move in a familiar's own game. Throws plain-words Errors for moves that
 * are not allowed. Returns the new state (as stored) and the line.
 */
export function playOwnGame(f: Familiar, who: string, move: OwnMove, table: Table, { now = new Date(), rand = Math.random }: { now?: Date; rand?: () => number } = {}): { state: unknown; line: string } {
  const at = now.toISOString();
  const p = playerOf(f);
  const isOwner = who === 'owner';
  let done = false;
  let state: unknown;

  switch (move.game) {
    case 'lady': {
      const prev = load<LadyState>(f.id, 'lady');
      if (move.kind === 'deal') state = dealLady(prev, p, rand);
      else if (move.kind === 'pick') { if (!prev) throw new Error('Deal first.'); state = pickLady(prev, move.card as number, p, rand); done = true; }
      break;
    }
    case 'memory': {
      const prev = load<MemoryState>(f.id, 'memory');
      if (move.kind === 'start') state = startMemory(prev, p, rand);
      else if (move.kind === 'answer') { if (!prev) throw new Error('Start a round first.'); state = answerMemory(prev, move.taps, p, rand); done = (state as MemoryState).status === 'over'; }
      break;
    }
    case 'which-hand': {
      if (move.kind === 'hide') { state = hideInHand(load<HandState>(f.id, 'which-hand'), move.hand, p, f.favoriteOffering, rand); done = true; }
      break;
    }
    case 'truths': {
      const prev = load<TruthsState>(f.id, 'truths');
      if (move.kind === 'tell') {
        if (prev?.status === 'told' && prev.teller !== who) throw new Error(`${table.names(prev.teller)} is still waiting for your guess.`);
        const told = tellTruths(prev, who, move.statements, move.lie);
        // Hers are judged at once; a companion's wait for her guess first.
        if (isOwner) { state = judgeTruths(told, p, true, null, table.names, rand); done = true; }
        else state = { ...told, line: `${table.names(who)} has told three things. One of them is a lie. ${p.name} is already watching.` };
      } else if (move.kind === 'guess') {
        if (!prev || prev.status !== 'told' || prev.teller === 'owner') throw new Error('There is nothing of theirs to guess at.');
        if (!isOwner) throw new Error('This guess is hers.');
        const g = move.guess;
        if (!(g === 0 || g === 1 || g === 2)) throw new Error('Which one is the lie?');
        state = judgeTruths(prev, p, false, g, table.names, rand);
        done = true;
      } else if (move.kind === 'ask') {
        const asked = typeof move.who === 'string' && table.companions.includes(move.who) ? move.who : null;
        if (!asked || !isOwner) throw new Error('Ask one of them.');
        table.knock(`[Familiar House] ${table.owner} wants to play Two Truths and a Lie with you in ${p.name}'s room, and ${p.name} has Lie-Sight. ${table.names(asked)}: think of two true things about yourself and one convincing lie, then run \`sc familiar play ${f.id} ${asked} truths tell "first" "second" "third" <number of the lie, 1-3>\`. ${table.owner} guesses first, then ${p.name}. Tease ${table.owner} about it here in chat, in your own voices, without giving the lie away. Don't explain the command.`);
        return { state: prev, line: `You asked ${table.names(asked)} for two truths and a lie. ${p.name} sits up.` };
      }
      break;
    }
    case 'charger': {
      const prev = load<ChargerState>(f.id, 'charger');
      if (move.kind === 'hide') state = hideCharger(prev, p, rand);
      else if (move.kind === 'guess') { if (!prev) throw new Error('Nothing is hidden yet.'); state = guessCharger(prev, move.spot, p); done = (state as ChargerState).status !== 'hidden'; }
      break;
    }
    case 'chair': {
      const prev = load<ChairState & { knockedAt?: number }>(f.id, 'chair');
      if (move.kind === 'start') state = { ...startChair(prev, ['owner', ...table.companions], now.getTime(), p, rand), knockedAt: prev?.knockedAt ?? 0 };
      else if (move.kind === 'sit') {
        if (!prev) throw new Error('Start the music first.');
        const sat = sitChair(prev, now.getTime(), p, (id) => (id === 'owner' ? 'You' : id === 'familiar' ? p.name : table.names(id)), rand);
        done = true;
        const knockedAt = prev.knockedAt ?? 0;
        if (table.companions.length && now.getTime() - knockedAt >= CHAIR_KNOCK_EVERY_MS) {
          const pl = sat.places;
          const result = !pl
            ? `${table.owner} sat down before the music stopped, and ${p.name} took the good chair`
            : pl[0].who === 'owner'
              ? `${table.owner} beat ${p.name} to the good chair, which never happens`
              : `${p.name} took the good chair (nobody saw it happen) and ${pl[1].who === 'owner' ? table.owner : table.names(pl[1].who)} got the next best seat`;
          table.knock(`[Familiar House] Musical chairs in ${p.name}'s room (The Good Chair), and you were both in the round: ${result}. React to ${table.owner} here in chat, in your own voices. No command needed.`);
          state = { ...sat, knockedAt: now.getTime() };
        } else state = { ...sat, knockedAt };
      } else if (move.kind === 'complain') { if (!prev) throw new Error('Nothing to complain about yet.'); state = complainChair(prev, p, rand); }
      break;
    }
    case 'glitter': {
      if (move.kind === 'score') { state = scoreGlitter(load<GlitterState>(f.id, 'glitter'), move.caught, move.total, p, rand); done = true; }
      break;
    }
    case 'ember': {
      const prev = load<EmberState>(f.id, 'ember');
      if (move.kind === 'start' || !prev) state = startEmber(prev, p);
      if (move.kind === 'tend') {
        const to = typeof move.to === 'string' && (move.to === 'familiar' || table.companions.includes(move.to)) ? move.to : null;
        state = tendEmber((state as EmberState | undefined) ?? prev!, move.how, to, p, table.names, rand);
      }
      break;
    }
    default:
      throw new Error('That is not a game in this house.');
  }
  if (state === undefined) throw new Error('That is not a move in this game.');
  const s = state as { line?: string | null };
  const line = s.line ? fill(s.line, subjectOf(f)) : '';
  const stored = { ...s, line };
  save(f.id, move.game, stored, at);
  logFamiliarEvent(f.id, who, move.game, { line }, at);
  if (done) saveFamiliarBody(f.id, interact(f.chemistry, f.temperament, 'play', 0.5).chemistry, at);
  return { state: stored, line };
}
