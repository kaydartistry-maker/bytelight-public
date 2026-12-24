// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Cold Open: improv on the Story Shelf, curtain up.
 *
 * She deals a hand on the phone (the house deck, @bytelight/shared
 * cold-open.ts) and taps Curtain up. This puts it on the shelf as an ordinary
 * book with genre COLD_OPEN_GENRE, the hand as its bible, and its first page
 * already written: the stage directions, so the first line is hers. From
 * there her lines are moves and the companions answer by improv rules
 * (buildStoryTurnPrompt in story-shelf.ts reads the genre).
 */
import {
  COLD_OPEN_GENRE,
  COLD_OPEN_NAME,
  COLD_OPEN_WORD_COUNT,
  STORY_LIMITS,
  asSentence,
  castLine,
  type ColdOpenHand,
  type StoryBook,
} from '@bytelight/shared';
import { getBytelightConfig } from '../config.js';
import { getDb } from './db/init.js';
import { StoryShelfError, addStoryScene, createStoryBook, getStoryBook } from './db/story-shelf.js';
import { notifyStory } from './story-shelf.js';

const CARD_MAX = 300;
const WORD_MAX = 30;

function card(raw: unknown, name: string): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new StoryShelfError(400, `The ${name} card is missing.`);
  const t = raw.trim().replace(/\s+/g, ' ');
  if (t.length > CARD_MAX) throw new StoryShelfError(400, `The ${name} card is too long.`);
  return t;
}

/** Read a hand from the phone. */
export function readHand(raw: unknown): ColdOpenHand {
  const h = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (!Array.isArray(h.words) || h.words.length !== COLD_OPEN_WORD_COUNT) {
    throw new StoryShelfError(400, `The words card holds ${COLD_OPEN_WORD_COUNT} words.`);
  }
  const words = h.words.map((w) => {
    if (typeof w !== 'string' || !w.trim() || w.trim().length > WORD_MAX || /\s/.test(w.trim())) {
      throw new StoryShelfError(400, 'Each word is one word.');
    }
    return w.trim().toLowerCase();
  });
  if (new Set(words).size !== words.length) throw new StoryShelfError(400, 'The three words are three different words.');
  return { where: card(h.where, 'where'), who: card(h.who, 'who'), twist: card(h.twist, 'twist'), words };
}

/** The two companions on the house's own brain, lead first. */
function onStage(): Array<{ id: string; name: string }> {
  const rows = getDb().prepare('SELECT id, display_name, brain FROM companions ORDER BY sort_order, id').all() as Array<{ id: string; display_name: string; brain: string }>;
  if (rows.length === 0) throw new StoryShelfError(503, 'There is no one in the house to play with yet.');
  const cast = rows.filter((r) => r.brain === rows[0].brain).map((r) => ({ id: r.id, name: r.display_name || r.id }));
  return cast.length > 1 ? cast.slice(0, 2) : [cast[0], cast[0]];
}

function ownerName(): string {
  try { return getBytelightConfig().identity.user_name?.trim() || 'She'; } catch { return 'She'; }
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** The stage directions: the first page, so the first line is hers. */
export function stageDirections(hand: ColdOpenHand, cast: string, owner: string): string {
  return [
    '*Lights up.*',
    '',
    `**Where:** ${asSentence(hand.where)}.`,
    '',
    `**Who:** ${asSentence(cast)}.`,
    '',
    `**The twist:** ${asSentence(hand.twist)}.`,
    '',
    `**Three words:** ${hand.words.join(' · ')}`,
    '',
    `*No script. Your line first, ${owner}. Say “End scene” when you want the curtain.*`,
  ].join('\n');
}

/** The bible the companions read: the hand, and the rules they play by. */
export function coldOpenBible(hand: ColdOpenHand, cast: string, owner: string): string {
  return [
    'COLD OPEN (improv, no script)',
    `WHERE\n${asSentence(hand.where)}.`,
    `WHO\n${asSentence(cast)}. ("You" on the card is ${owner}.)`,
    `THE TWIST\n${asSentence(hand.twist)}.`,
    `THREE WORDS\n${hand.words.join(' · ')}: work every one into the scene. The state card keeps score of who lands each.`,
    `THE RULES\nStay inside the fiction. Accept what ${owner} establishes and build on it. Add something playable every time. `
      + `Short, quick beats, not chapters. No outlining, no stepping out, until ${owner} says "End scene".`,
  ].join('\n\n');
}

/** Curtain up: shelve the hand as a cold-open book with its stage directions written. */
export function curtainUp(rawHand: unknown): StoryBook {
  const hand = readHand(rawHand);
  const [a, b] = onStage();
  const owner = ownerName();
  const cast = castLine(hand.who, a.name, b.name);
  const book = createStoryBook({
    maker: a.id,
    title: clip(`${COLD_OPEN_NAME}: ${asSentence(hand.where)}`, STORY_LIMITS.title),
    genre: COLD_OPEN_GENRE,
    spicy: false,
    blurb: clip(asSentence(hand.twist), STORY_LIMITS.blurb),
    bible: coldOpenBible(hand, cast, owner),
  });
  addStoryScene(book.id, {
    maker: a.id,
    text: stageDirections(hand, cast, owner),
    state: { badge: 'Cold open · no script', stats: hand.words.map((w) => ({ label: w, value: '—' })) },
  });
  notifyStory(book.id);
  return getStoryBook(book.id)!;
}
