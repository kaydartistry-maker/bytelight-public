// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * One card, everywhere.
 *
 * Who each companion is gets written once, on his card in the app. The house
 * writes every card of its own brain into the root CLAUDE.md, between two
 * marks the owner places there, so every place the companions exist reads the
 * same words: the warm Claude lanes and any Claude Code session (walk-up),
 * and Codex, the API lanes and the SDK lane (the text the house hands them).
 *
 * Opt-in: a CLAUDE.md without the marks is never touched, and the lanes fall
 * back to carrying the cards themselves (renderCastSection).
 */
import { createHash } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { getBytelightConfig } from '../config.js';
import { renderCastSection } from './heartbeat/lane-identity.js';

export const CARDS_START = '<!-- cards:start — written by the house from the companion cards; edit the cards in the app, not here -->';
export const CARDS_END = '<!-- cards:end -->';

/** The house's root CLAUDE.md, or null when there is none. */
export function houseClaudeMdPath(): string | null {
  try {
    const p = getBytelightConfig().agent.claude_md_path;
    return p && existsSync(p) ? p : null;
  } catch {
    return null;
  }
}

/** True when this text carries the cards block (so nothing else should add them again). */
export function hasCardsBlock(text: string): boolean {
  const a = text.indexOf(CARDS_START);
  return a !== -1 && text.indexOf(CARDS_END, a) !== -1;
}

/** True when the house's CLAUDE.md carries the cards block. */
export function cardsLiveInClaudeMd(): boolean {
  const p = houseClaudeMdPath();
  if (!p) return false;
  try {
    return hasCardsBlock(readFileSync(p, 'utf8'));
  } catch {
    return false;
  }
}

/** Put the current cards between the marks. Text without the marks comes back unchanged. */
export function withCards(text: string, cards: string): string {
  if (!hasCardsBlock(text)) return text;
  const a = text.indexOf(CARDS_START);
  const b = text.indexOf(CARDS_END, a);
  return `${text.slice(0, a + CARDS_START.length)}\n${cards.trim()}\n${text.slice(b)}`;
}

/**
 * Write the cards into the house's CLAUDE.md. Returns true when the file
 * changed. Never throws: a turn or a card save must not fail over this.
 */
export function syncCardsIntoClaudeMd(path: string | null = houseClaudeMdPath()): boolean {
  if (!path) return false;
  try {
    const before = readFileSync(path, 'utf8');
    const after = withCards(before, renderCastSection());
    if (after === before) return false;
    writeFileSync(path, after, 'utf8');
    console.log(`[cards] the companion cards were written into ${path}`);
    return true;
  } catch (err) {
    console.error('[cards] could not write the cards into CLAUDE.md:', err);
    return false;
  }
}

/** A short fingerprint of the cards, so a warm lane recycles when one changes. */
export function cardsFingerprint(): string {
  return createHash('sha256').update(renderCastSection()).digest('hex').slice(0, 16);
}
