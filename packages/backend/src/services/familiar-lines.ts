// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// What a familiar does, in words: the reaction to a moment, and the diary
// line for whatever the house looked after. The tone is the no-guilt rule in
// prose: nothing here ever scolds anyone for being away.

import type { FamiliarAction, Need, Outcome } from './familiar-chemistry.js';

export type Pronoun = 'she' | 'he' | 'they' | 'it';

export interface LineSubject {
  name: string;
  offering?: string | null;
  pronoun?: Pronoun | null;
  /** This familiar's own lines, keyed 'action.outcome' (e.g. 'cuddle.tolerated'). They win over the house lines. */
  lines?: Partial<Record<string, string[]>> | null;
}

const P: Record<Pronoun, { they: string; them: string; their: string; is: string }> = {
  she: { they: 'she', them: 'her', their: 'her', is: 'is' },
  he: { they: 'he', them: 'him', their: 'his', is: 'is' },
  they: { they: 'they', them: 'them', their: 'their', is: 'are' },
  it: { they: 'it', them: 'it', their: 'its', is: 'is' },
};

export function fill(template: string, s: LineSubject): string {
  const p = P[s.pronoun ?? 'they'] ?? P.they;
  const out = template
    .replaceAll('{name}', s.name)
    .replaceAll('{offering}', s.offering?.trim() || 'the snack')
    .replaceAll('{they}', p.they)
    .replaceAll('{them}', p.them)
    .replaceAll('{their}', p.their)
    .replaceAll('{is}', p.is)
    .replaceAll('{They}', p.they.charAt(0).toUpperCase() + p.they.slice(1));
  return out.charAt(0).toUpperCase() + out.slice(1);
}

const REACTIONS: Record<FamiliarAction, Partial<Record<Outcome, string[]>>> = {
  feed: {
    loved: [
      '{name} accepts {offering} with grave ceremonial focus.',
      '{name} takes {offering}, inspects it, and eats it like it was owed.',
      '{name} eats {offering} in one bite and looks at your hands for more.',
    ],
  },
  cuddle: {
    loved: [
      '{name} melts into you and goes heavy, the way only the very safe do.',
      '{name} tucks in close and makes a small contented sound.',
      '{name} settles against you like {they} {is} staying a while.',
    ],
    tolerated: [
      '{name} permits proximity. Barely. {They} {is} counting.',
      '{name} allows it, stiffly, and does not leave.',
    ],
    refused: [
      '{name} declines to be held, and makes that very clear.',
      '{name} slips out of your hands and sits just out of reach, judging.',
    ],
  },
  play: {
    loved: [
      '{name} pounces, misses on purpose, and pounces again.',
      '{name} plays until {they} {is} breathless and pleased with {them}self.',
      '{name} invents a game with rules you are not allowed to know.',
    ],
  },
  talk: {
    loved: [
      '{name} listens with {their} whole face.',
      '{name} answers with a small noise that is definitely an opinion.',
      '{name} tilts {their} head like {they} understood every word, and maybe {they} did.',
    ],
  },
  boop: {
    loved: [
      '{name} wiggles all over and boops back.',
      '{name} blinks, sneezes, and looks delighted about it.',
      '{name} goes boing.',
    ],
    tolerated: [
      '{name} accepts the boop the way royalty accepts a petition.',
      '{name} flinches, then pretends {they} didn’t.',
    ],
    refused: [
      '{name} is not available for booping at this time.',
      '{name} gives you The Stare. You feel seen.',
    ],
    bit: [
      '{name} bit. Small, but committed.',
      'Chomp. {name} regrets nothing.',
      '{name} bit you with tremendous precision and zero remorse.',
    ],
  },
};

const FALLBACK: Record<Outcome, string> = {
  loved: '{name} seems pleased.',
  tolerated: '{name} puts up with it.',
  refused: '{name} would rather not.',
  bit: '{name} bit.',
};

/** The reaction to a moment. `roll` (0..1) picks which line, so tests can pin it. */
export function reactionLine(action: FamiliarAction, outcome: Outcome, subject: LineSubject, roll = Math.random()): string {
  const own = subject.lines?.[`${action}.${outcome}`]?.filter((l) => typeof l === 'string' && l.trim()) ?? [];
  const pool = own.length ? own : REACTIONS[action]?.[outcome] ?? [];
  const template = pool.length ? pool[Math.min(pool.length - 1, Math.floor(Math.max(0, roll) * pool.length))] : FALLBACK[outcome];
  return fill(template, subject);
}

const CARE: Record<Need, string> = {
  hunger: 'The house left out {offering}. {name} ate every bit.',
  fatigue: '{name} curled up somewhere soft and slept it off.',
  boredom: '{name} found something to bat around, and won.',
  loneliness: '{name} found a warm spot near the others.',
};

/** The diary line for something the house looked after. */
export function careLine(need: Need, subject: LineSubject): string {
  return fill(CARE[need] ?? '{name} was looked after.', subject);
}
