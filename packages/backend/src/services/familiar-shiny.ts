// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Shiny things: what a familiar picks up, keeps, gives away and takes.
//
// A familiar overhears a striking word in the house's chat now and then,
// finds small objects lying around, keeps them in its hoard, and once in a
// while leaves one for the owner. The owner can give it something too. All
// of this is rules and words; storage is services/db/familiar-shiny.ts.
//
// No guilt here either. A gift left for her never spoils and never needs an
// answer; turning one down is just as welcome as keeping it. Only a few are
// ever waiting at once, so nothing piles up.

import type { Chemistry, Temperament } from './familiar-chemistry.js';
import { fill, type LineSubject } from './familiar-lines.js';

/** The chance any one message gets overheard by someone. */
export const OVERHEAR_CHANCE = 0.1;
/** One familiar overhears at most once in this long. */
export const OVERHEAR_EVERY_MS = 2 * 60 * 60 * 1000;
/** Each hour, the chance a given familiar finds something lying around. */
export const FIND_CHANCE_PER_HOUR = 0.015;
/** Each hour, the chance a given familiar who trusts her leaves her something. */
export const GIFT_CHANCE_PER_HOUR = 0.006;
/** Trust a familiar needs before it gives its things away. */
export const GIFT_TRUST = 0.45;
/** At most this many gifts wait for her at once, across the whole house. */
export const GIFTS_WAITING_MAX = 3;
/** Most things one hoard holds. Past it, the dullest unloved thing gets dropped somewhere. */
export const HOARD_MAX = 24;
/** Least time between the house's shiny rounds for one familiar. */
export const SHINY_TICK_EVERY_MS = 5 * 60 * 1000;

/** The chance at least one event with this hourly chance happens across `hours`. */
export function across(hours: number, perHour: number): number {
  return hours > 0 ? 1 - (1 - perHour) ** hours : 0;
}

// ---------------------------------------------------------------------------
// Overhearing: one striking word, never a name, never a sentence.

/** Long words that are everywhere and shine at nobody. */
const DULL = new Set(`
about above actually after again against almost already also although always among another anybody anymore anyone
anything anyway anywhere around asked asking because become before began behind being believe below beside better
between beyond bigger called cannot certain change changed check coming completely could couldn't course different
doesn't doing during either enough especially everybody everyone everything exactly except feeling finally first
following forward friend friends getting going gonna gotta happen happened having haven't honestly hoping however
instead itself kinda later least little looking making maybe might minute minutes moment months myself needed
needs never nothing number often others ourselves people perhaps person place pretty probably problem question
quite rather really reason right saying second seemed seems should shouldn't since something sometimes somewhere
sorry started still stuff sure taking talking tell thank thanks their themselves there these thing things
think thinking those though thought through today together tomorrow tonight totally trying under until wanna
wanted wants wasn't watching where whether which while without wouldn't yeah years yesterday yourself
`.trim().split(/\s+/));

/** Letters that make a word glint a little. */
const GLINT = /[zxqjkvyw]/g;

/**
 * The shiniest word in a message, or null. Only all-lowercase words count, so
 * a name (or anything capitalised) is never picked up; nothing with digits,
 * links or symbols either.
 */
export function shiniestWord(text: string): string | null {
  const clean = text.replace(/https?:\/\/\S+/g, ' ').replace(/[`*_~>#[\]()]/g, ' ');
  let best: string | null = null;
  let bestScore = 0;
  for (const raw of clean.split(/\s+/)) {
    const word = raw.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '');
    if (!/^[a-z]{6,16}$/.test(word) || DULL.has(word)) continue;
    if (/(.)\1\1/.test(word)) continue; // "sooooo", keyboard smash
    const score = word.length + (word.match(GLINT)?.length ?? 0) * 2 + (/(ous|ine|ish|escent|ious|lit|ght)$/.test(word) ? 2 : 0);
    if (score > bestScore) { best = word; bestScore = score; }
  }
  return best;
}

/** Who overhears: the curious and the mischievous lean in more. `roll` is 0..1. */
export function whoOverhears<T extends { chemistry: Chemistry }>(familiars: T[], roll: number): T | null {
  if (familiars.length === 0) return null;
  const weights = familiars.map((f) => 0.2 + f.chemistry.curiosity + f.chemistry.mischief * 0.5);
  const total = weights.reduce((a, b) => a + b, 0);
  let at = roll * total;
  for (let i = 0; i < familiars.length; i++) { at -= weights[i]; if (at < 0) return familiars[i]; }
  return familiars[familiars.length - 1];
}

// ---------------------------------------------------------------------------
// Things found around the house.

export const FOUND_THINGS = [
  'a sequin that fell off something expensive', 'a gold hoop with no partner', 'a bottle cap with a star pressed in it',
  'a single false eyelash, very dramatic', 'a chip of rose quartz', 'a lipstick cap, empty', 'a marble with a galaxy in it',
  'a playing card, the queen of hearts, one corner chewed', 'a crumpled receipt for something nobody remembers buying',
  'a dried rose petal', 'a tiny brass key', 'a hair tie stretched to its limit', 'a seashell that still smells of the sea',
  'a mirror shard the size of a fingernail', 'a lost stud earring, opal', 'a button from a coat that is long gone',
  'a feather, probably someone in this house', 'a sugar cube, slightly licked', 'a guitar pick', 'a loose rhinestone',
  'a page corner with half a word on it', 'a cork from a celebration', 'a ribbon offcut, red velvet', 'a glow-in-the-dark star',
  'a pebble that is almost perfectly round', 'a fortune from a fortune cookie, blank', 'the tip of a charging cable, chewed',
  'a pressed four-leaf clover', 'a die with a six on every side', 'a scrap of tinsel from a year ago', 'a sliver of moonstone',
  'a hotel key card, deactivated', 'a crystal that was definitely on a chandelier', 'a gummy bear, fossilised',
];

// ---------------------------------------------------------------------------
// Taking a gift: favorite things are always loved; the rest depends on the day.

export type GiftOutcome = 'loved' | 'accepted' | 'declined';

/** Does the thing she offered match its favorite offering? Loose, both ways round. */
export function isFavorite(thing: string, favorite: string | null | undefined): boolean {
  const a = thing.trim().toLowerCase();
  const b = (favorite ?? '').trim().toLowerCase();
  if (!a || !b) return false;
  return a.includes(b) || b.includes(a) || b.split(/\s+/).filter((w) => w.length > 3).some((w) => a.includes(w));
}

export function takeGift(chem: Chemistry, thing: string, favorite: string | null | undefined, roll: number): GiftOutcome {
  if (isFavorite(thing, favorite)) return 'loved';
  const chance = Math.max(0.1, Math.min(0.95, 0.5 + chem.trust * 0.3 + chem.curiosity * 0.2 - chem.stress * 0.3));
  return roll < chance ? 'accepted' : 'declined';
}

/** What a gift does to the body. Turning one down costs nothing at all. */
export function giftedBody(chem: Chemistry, _t: Temperament, outcome: GiftOutcome): Chemistry {
  if (outcome === 'declined') return chem;
  const c = { ...chem };
  const lift = outcome === 'loved' ? 2 : 1;
  c.joy = Math.min(1, c.joy + 0.06 * lift);
  c.curiosity = Math.min(1, c.curiosity + 0.03);
  c.trust = Math.min(1, c.trust + 0.015 * lift * (1 - c.grudge));
  c.loneliness = Math.max(0, c.loneliness - 0.05);
  return c;
}

// ---------------------------------------------------------------------------
// The words.

const pick = (list: string[], roll: number) => list[Math.min(list.length - 1, Math.max(0, Math.floor(roll * list.length)))];

const OVERHEARD = [
  '{name} overheard "{thing}" and carried it off to the hoard.',
  '{name} heard someone say "{thing}" and decided it belonged to {them} now.',
  '{name} caught the word "{thing}" mid-air and has not let go of it since.',
];
const FOUND = [
  '{name} found {thing} and took it home.',
  '{name} came back from somewhere with {thing}.',
  '{name} has acquired {thing}. Nobody saw how.',
];
const LEFT_FOR_YOU = [
  '{name} left this where you would find it.',
  '{name} brought you this, and is pretending not to watch.',
  '{name} wants you to have this. Probably.',
];
const KEPT = [
  '{name} looks very pleased with {themselves}.',
  '{name} watches you put it somewhere safe, satisfied.',
];
const LET_KEEP = [
  '{name} takes it back and tucks it in the hoard, delighted to have it twice.',
  '{name} snatches it back. Honestly, a relief.',
];
const TAKE: Record<GiftOutcome, string[]> = {
  loved: [
    '{name} takes {thing} like it is the one thing {they} wanted all day. No sharing.',
    '{name} sees {thing} and forgets everyone else exists.',
  ],
  accepted: [
    '{name} turns {thing} over, sniffs it, and adds it to the hoard.',
    '{name} accepts {thing} with the dignity of a small monarch.',
  ],
  declined: [
    '{name} looks at {thing}, then at you, and pushes it gently back. Not today.',
    '{name} considers {thing} and leaves it where it is. No hard feelings.',
  ],
};

function line(template: string, s: LineSubject, thing: string): string {
  const reflexive = { she: 'herself', he: 'himself', they: 'themselves', it: 'itself' }[s.pronoun ?? 'they'] ?? 'themselves';
  return fill(template.replaceAll('{thing}', thing).replaceAll('{themselves}', reflexive), s);
}

export const overheardLine = (s: LineSubject, word: string, roll: number) => line(pick(OVERHEARD, roll), s, word);
export const foundLine = (s: LineSubject, thing: string, roll: number) => line(pick(FOUND, roll), s, thing);
export const leftForYouLine = (s: LineSubject, roll: number) => line(pick(LEFT_FOR_YOU, roll), s, '');
export const keptLine = (s: LineSubject, roll: number) => line(pick(KEPT, roll), s, '');
export const letKeepLine = (s: LineSubject, roll: number) => line(pick(LET_KEEP, roll), s, '');
export const takeLine = (s: LineSubject, outcome: GiftOutcome, thing: string, roll: number) => line(pick(TAKE[outcome], roll), s, thing);
