// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Familiars with each other: who drops in on whom, what they get up to, and
// how they feel about one another afterwards. Pure rules and words; storage
// is services/db/familiar-social.ts.
//
// This is the other half of the no-guilt rule: while she is away, they have
// each other. Rivalries here are the affectionate kind. A squabble is loud
// and brief; nothing between two familiars ever turns into harm.

import type { Chemistry, Mood } from './familiar-chemistry.js';
import { fill, type LineSubject } from './familiar-lines.js';

/** Each hour, the chance a given familiar goes and finds someone. */
export const VISIT_CHANCE_PER_HOUR = 0.03;
/** Least time between the house's social rounds for one familiar. */
export const SOCIAL_TICK_EVERY_MS = 5 * 60 * 1000;

export type VisitKind = 'nap' | 'steal' | 'squabble' | 'play' | 'trade' | 'gift' | 'company';

/** One side of a visit, as the rules see it. */
export interface Side {
  subject: LineSubject;
  mood: Mood;
  chemistry: Chemistry;
  /** Something of theirs it could part with (not a treasure), shiniest first. */
  spare: string | null;
  /** A contested treasure this one holds, that the other also claims. */
  contested: string | null;
}

/** How a bond reads, from sworn rivals to best friends. */
export function bondLabel(affinity: number): string {
  if (affinity >= 0.6) return 'best friends';
  if (affinity >= 0.25) return 'friends';
  if (affinity > -0.25) return 'housemates';
  if (affinity > -0.6) return 'rivals';
  return 'sworn rivals';
}

/** Who a familiar goes looking for: friends more often, and rivals more often too (they can't leave each other alone). */
export function whoToVisit<T>(others: Array<{ who: T; affinity: number }>, roll: number): T | null {
  if (others.length === 0) return null;
  const weights = others.map((o) => 0.5 + Math.abs(o.affinity));
  const total = weights.reduce((a, b) => a + b, 0);
  let at = roll * total;
  for (let i = 0; i < others.length; i++) { at -= weights[i]; if (at < 0) return others[i].who; }
  return others[others.length - 1].who;
}

/** What they get up to. `roll` is 0..1. */
export function chooseVisit(a: Side, b: Side, affinity: number, roll: number): VisitKind {
  if (a.mood === 'sleepy' || b.mood === 'sleepy') return 'nap';
  const rival = affinity <= -0.25;
  if (b.contested && (rival || a.chemistry.mischief > 0.5) && roll < 0.5) return 'steal';
  if (rival || (a.mood === 'grumpy' && b.mood === 'grumpy')) return roll < 0.6 ? 'squabble' : 'play';
  if (['playful', 'wired', 'mischievous'].includes(a.mood) || ['playful', 'wired', 'mischievous'].includes(b.mood)) return roll < 0.7 ? 'play' : 'company';
  if (affinity >= 0.5 && a.spare && roll < 0.35) return 'gift';
  if (affinity >= 0.2 && a.spare && b.spare && roll < 0.35) return 'trade';
  return 'company';
}

/** How a visit moves the bond. Rivals squabbling deepens the rivalry, a little; everything else draws them closer. */
export const BOND_CHANGE: Record<VisitKind, number> = { nap: 0.04, steal: -0.02, squabble: -0.03, play: 0.05, trade: 0.03, gift: 0.06, company: 0.03 };

/** What a visit does to one body. Company eases loneliness; a squabble startles, briefly. */
export function visitedBody(c: Chemistry, kind: VisitKind, lost = false): Chemistry {
  const n = { ...c };
  n.loneliness = Math.max(0, n.loneliness - 0.15);
  n.boredom = Math.max(0, n.boredom - (kind === 'play' ? 0.3 : 0.1));
  if (kind === 'play') { n.joy = Math.min(1, n.joy + 0.1); n.fatigue = Math.min(1, n.fatigue + 0.05); }
  if (kind === 'nap') { n.calm = Math.min(1, n.calm + 0.08); n.fatigue = Math.max(0, n.fatigue - 0.1); }
  if (kind === 'squabble' || lost) { n.startle = Math.min(1, n.startle + 0.1); n.stress = Math.min(0.5, n.stress + 0.04); n.mischief = Math.min(1, n.mischief + 0.03); }
  if (kind === 'company' || kind === 'gift' || kind === 'trade') { n.warmth = Math.min(1, n.warmth + 0.06); n.joy = Math.min(1, n.joy + 0.04); }
  return n;
}

const pick = (list: string[], roll: number) => list[Math.min(list.length - 1, Math.max(0, Math.floor(roll * list.length)))];

const LINES: Record<VisitKind, string[]> = {
  nap: ['{a} curled up against {b} and they both fell asleep.', '{a} came to see {b}, found {b} dozing, and joined in.'],
  steal: ['{a} stole {thing} back from {b}. {b} has noticed.', '{a} slipped off with {thing} while {b} was looking the other way. This is not over.'],
  squabble: ['{a} and {b} had words. Loud ones. Nobody won.', '{a} and {b} squabbled over nothing in particular, and then over who started it.', '{a} glared at {b} from across the room for most of the afternoon. {b} glared back.'],
  play: ['{a} and {b} chased each other around the house until something fell over.', '{a} talked {b} into a game. It got out of hand, in the best way.', '{a} and {b} played until they were both out of breath.'],
  trade: ['{a} traded {b} {thing} for {other}. Both of them think they won.'],
  gift: ['{a} gave {b} {thing}. {b} is pretending not to care.', '{a} left {thing} where {b} would find it.'],
  company: ['{a} sat with {b} for a while. Neither said anything. It was nice.', '{a} dropped in on {b} just to see what {b} was up to.', '{a} kept {b} company for a while.'],
};

/** The diary line for a visit. `invited` names whoever set it up, if someone did. */
export function visitLine(kind: VisitKind, a: LineSubject, b: LineSubject, roll: number, things: { thing?: string; other?: string } = {}, invited?: string): string {
  const t = pick(LINES[kind], roll)
    .replaceAll('{a}', a.name).replaceAll('{b}', b.name)
    .replaceAll('{thing}', things.thing ?? 'something').replaceAll('{other}', things.other ?? 'something');
  const line = fill(t, a);
  return invited ? `${invited} invited ${a.name} over to see ${b.name}. ${line}` : line;
}
