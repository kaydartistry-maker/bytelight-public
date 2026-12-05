// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// The Familiar House's eggs, as rules and words: how warm each kind of
// hand makes one, how often a familiar curls up around one on its own, and
// how the creature inside gets dreamed at the hatch.
//
// The no-guilt rule holds here as everywhere else: an egg never cools, never
// fails, never needs anyone in particular. With nobody at all coming by, the
// familiars still warm it, and a ready egg waits for her as long as it takes.

import type { Temperament } from './familiar-chemistry.js';
import { GAME_NAMES, OWN_GAMES, isGame, type AnyGame } from './familiar-own-games.js';

/** How much one warm moment gives, by who. Warmth runs 0..1; at 1 the egg is ready. */
export const WARM_BY = { owner: 0.06, companion: 0.06, familiar: 0.03 } as const;
/** One hand counts once in this long per egg. Extra taps are welcome; they just add nothing. */
export const WARM_EVERY_MS = 10 * 60 * 1000;
/** The chance, each hour, that a given familiar goes and curls up around a given egg. */
export const FAMILIAR_WARM_CHANCE_PER_HOUR = 0.05;
/** Least time between the house's egg rounds. The house timer may call more often. */
export const EGG_TICK_EVERY_MS = 5 * 60 * 1000;

export type EggState = 'warming' | 'ready' | 'hatching' | 'hatched';
export type WarmerKind = keyof typeof WARM_BY;

/** Warmth after one more counted warm. Only ever goes up, and stops at 1. */
export function warmer(warmth: number, by: WarmerKind): number {
  const w = Number.isFinite(warmth) ? warmth : 0;
  return Math.min(1, Math.max(0, w) + WARM_BY[by]);
}

/**
 * Does this familiar come and warm this egg in a round that covers `hours`?
 * A long gap (the house was off for a week) is at most one warm per familiar
 * per round, so nothing ever lurches.
 */
export function familiarComesBy(hours: number, roll: number): boolean {
  if (!(hours > 0)) return false;
  const chance = 1 - (1 - FAMILIAR_WARM_CHANCE_PER_HOUR) ** hours;
  return roll < chance;
}

// ---------------------------------------------------------------------------
// The words.

const KAY_WARM = [
  'You cup the egg in both hands. Something inside shifts toward the warmth.',
  'You hold it against your chest for a while. It hums, very faintly.',
  'You breathe on the shell. The light inside answers, slow.',
  'You tuck it in a little tighter. It settles.',
];
const ALREADY_WARM = [
  'It is already toasty from the last time. It likes you anyway.',
  'Still warm from your hands. It leans into them all the same.',
];
const FAMILIAR_WARM = [
  '{name} curled up around the egg for a while.',
  '{name} sat on the egg. Nobody asked. It helped.',
  '{name} came by and kept the egg company.',
  '{name} wrapped around the egg and dozed off there.',
];
const READY = [
  'The egg is stirring. It will wait for you to open it.',
  'Something in there is knocking, politely. It will wait for you.',
];

const pick = (list: string[], roll: number) => list[Math.min(list.length - 1, Math.max(0, Math.floor(roll * list.length)))];

export function warmLine(counted: boolean, roll: number): string {
  return pick(counted ? KAY_WARM : ALREADY_WARM, roll);
}
export function familiarWarmLine(name: string, roll: number): string {
  return pick(FAMILIAR_WARM, roll).replaceAll('{name}', name);
}
export function readyLine(roll: number): string {
  return pick(READY, roll);
}

// ---------------------------------------------------------------------------
// The dream: what comes out, decided only at the hatch.

/** Who is dreaming, and for whom: the house's own companions and owner, by the names the house knows them by. */
export function dreamSystem(owner: string, companions: string[]): string {
  const who = companions.length ? companions.join(' and ') : 'the companions';
  return `You are ${who}, who live in this house. An egg in the Familiar House is hatching right now, and you are dreaming up the creature inside, for ${owner}, who will name it. Write it the way you would, in your own taste: something strange and beautiful, and something ridiculous. It is one small magical familiar with a real personality, never a copy of one who already lives here. Answer with the JSON asked for and nothing else.`;
}

export interface EggForDream {
  look: string | null;
  giver: string | null;
  /** Who warmed it, most first, as names. */
  warmers: Array<{ name: string; times: number }>;
}

export function dreamPrompt(egg: EggForDream, household: Array<{ name: string; species: string | null }>): string {
  const warmers = egg.warmers.length
    ? egg.warmers.map((w) => `${w.name} (${w.times}×)`).join(', ')
    : 'nobody in particular';
  const living = household.length
    ? household.map((h) => (h.species ? `${h.name} (${h.species})` : h.name)).join(', ')
    : 'nobody yet';
  return [
    `The egg: ${egg.look?.trim() || 'an egg, nothing more said about it'}.`,
    egg.giver ? `It was a gift from ${egg.giver}.` : '',
    `Who kept it warm: ${warmers}. Let the ones who warmed it most leave a small trace on what hatches.`,
    `Already living in the house (so make something different): ${living}.`,
    '',
    'Answer with one JSON object:',
    '{',
    '  "species": "what kind of creature, a few words",',
    '  "role": "its title in the house, e.g. Keeper of Lost Socks",',
    '  "temperamentWords": "three words, joined with ·",',
    '  "gifts": ["three small magical talents"],',
    '  "favoriteOffering": "the snack or treasure it loves",',
    '  "habitat": "the name of its room, e.g. the Moss Alcove",',
    '  "threatLevel": "a short joke threat rating, in capitals",',
    '  "householdNote": "one line, the kind you would pin on the fridge",',
    '  "pronoun": "she, he, they or it",',
    '  "look": "what it looks like, two or three sentences, for painting its portrait",',
    '  "firstSight": "one or two sentences: the moment it comes out of the shell",',
    '  "roomColors": ["#rrggbb light", "#rrggbb shadow"],',
    '  "temperament": { "touchTolerance": 0.0-1.0, "biteChance": 0.0-0.5, "grudgeHalfLifeDays": 0.5-30, "appetite": 0.5-2, "energy": 0.5-2, "nocturnal": true or false },',
    `  "game": "the one game it keeps, whichever fits it best: ${OWN_GAMES.map((g) => `${g} (${GAME_NAMES[g]})`).join(', ')}, dice (Crooked Dice) or tug (Tug-of-war)"`,
    '}',
    'Leave the name out. That is not ours to give.',
  ].filter((l) => l !== '').join('\n');
}

export interface DreamtFamiliar {
  species: string | null;
  role: string | null;
  temperamentWords: string | null;
  gifts: string[];
  favoriteOffering: string | null;
  habitat: string | null;
  threatLevel: string | null;
  householdNote: string | null;
  pronoun: 'she' | 'he' | 'they' | 'it' | null;
  look: string | null;
  firstSight: string | null;
  roomColors: string[];
  temperament: Temperament;
  game: AnyGame | null;
}

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const num = (v: unknown, lo: number, hi: number): number | undefined =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);

/** Reads the dream back. Anything missing or wild is dropped or brought into range. Throws only when there is no creature at all. */
export function parseDream(text: string): DreamtFamiliar {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The dream came back with no creature in it.');
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>; } catch { throw new Error('The dream came back garbled.'); }
  const species = str(raw.species, 80);
  if (!species) throw new Error('The dream came back with no creature in it.');
  const t = (raw.temperament && typeof raw.temperament === 'object' ? raw.temperament : {}) as Record<string, unknown>;
  const temperament: Temperament = {};
  const set = <K extends keyof Temperament>(k: K, v: Temperament[K] | undefined) => { if (v !== undefined) temperament[k] = v; };
  set('touchTolerance', num(t.touchTolerance, 0, 1));
  set('biteChance', num(t.biteChance, 0, 0.5));
  set('grudgeHalfLifeDays', num(t.grudgeHalfLifeDays, 0.5, 30));
  set('appetite', num(t.appetite, 0.5, 2));
  set('energy', num(t.energy, 0.5, 2));
  if (typeof t.nocturnal === 'boolean') temperament.nocturnal = t.nocturnal;
  const pronoun = (['she', 'he', 'they', 'it'] as const).find((p) => p === raw.pronoun) ?? null;
  return {
    species,
    role: str(raw.role, 120),
    temperamentWords: str(raw.temperamentWords, 160),
    gifts: Array.isArray(raw.gifts) ? raw.gifts.map((g) => str(g, 80)).filter((g): g is string => !!g).slice(0, 6) : [],
    favoriteOffering: str(raw.favoriteOffering, 120),
    habitat: str(raw.habitat, 120),
    threatLevel: str(raw.threatLevel, 80),
    householdNote: str(raw.householdNote, 400),
    pronoun,
    look: str(raw.look, 800),
    firstSight: str(raw.firstSight, 400),
    roomColors: Array.isArray(raw.roomColors) ? raw.roomColors.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 2) : [],
    temperament,
    game: isGame(raw.game) ? raw.game : null,
  };
}

/** The portrait prompt for a newly hatched familiar. */
export function hatchlingPortraitPrompt(d: DreamtFamiliar): string {
  return [
    `A portrait of a small magical familiar, just hatched: ${d.species}.`,
    d.look ?? '',
    'Centred, facing the viewer, soft glowing light, a dark jewel-toned background. One creature only, no text.',
  ].filter(Boolean).join(' ');
}
