// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Their instructions, saved word for word in the house's CLAUDE.md.
 *
 * Nothing pasted is trimmed, reworded or shortened. A CLAUDE.md that already
 * holds the owner's own words is copied into data/ before it is replaced, and
 * a cards block the owner placed there is carried over (identity-cards.ts).
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { DATA_ROOT, PROJECT_ROOT, getBytelightConfig } from '../config.js';
import { CARDS_END, CARDS_START, hasCardsBlock, syncCardsIntoClaudeMd } from './identity-cards.js';

const read = (path: string): string | null => {
  try { return existsSync(path) ? readFileSync(path, 'utf8') : null; } catch { return null; }
};

const plain = (text: string) => text.replace(/\r\n/g, '\n').trim();

/** The cards marks and what sits between them, exactly as they stand, or ''. */
export function cardsBlockOf(text: string): string {
  if (!hasCardsBlock(text)) return '';
  const a = text.indexOf(CARDS_START);
  return text.slice(a, text.indexOf(CARDS_END, a) + CARDS_END.length);
}

/**
 * Pasted text that came from another byte-light house can carry that house's
 * marks. Left in, the next card save would write over the words between them.
 * Only the two mark lines go; every word between them stays.
 */
export function withoutMarks(text: string): string {
  return text.split(CARDS_START).join('').split(CARDS_END).join('');
}

/** One section per companion, under their own name, the text untouched. */
export function sectionsFor(entries: ReadonlyArray<{ name: string; text: string }>): string {
  return entries
    .filter((e) => e.text.trim())
    .map((e) => `# ${e.name}\n\n${withoutMarks(e.text)}`)
    .join('\n\n');
}

/** True when the house's CLAUDE.md holds something other than the starter. */
export function hasOwnWords(path = getBytelightConfig().agent.claude_md_path, starterPath = join(PROJECT_ROOT, 'examples', 'CLAUDE.md')): boolean {
  const now = read(path);
  if (now === null || !now.trim()) return false;
  return plain(now) !== plain(read(starterPath) ?? '');
}

export interface SaveResult { changed: boolean; backup: string | null }

/**
 * Put this text in the house's CLAUDE.md. Throws when it can't be written, so
 * the screen can say so; the old file is still whole in that case.
 */
export function saveInstructions(
  text: string,
  path = getBytelightConfig().agent.claude_md_path,
  opts: { starterPath?: string; backupDir?: string; now?: Date } = {},
): SaveResult {
  const before = read(path);
  if (before === null && existsSync(path)) throw new Error('CLAUDE.md is there but the house could not read it.');
  const block = before ? cardsBlockOf(before) : '';
  const body = text.endsWith('\n') ? text : `${text}\n`;
  const next = block ? `${body}\n${block}\n` : body;
  if (before === next) return { changed: false, backup: null };

  let backup: string | null = null;
  if (before !== null && hasOwnWords(path, opts.starterPath)) {
    const dir = opts.backupDir ?? join(DATA_ROOT, 'claude-md-backups');
    mkdirSync(dir, { recursive: true });
    const stamp = (opts.now ?? new Date()).toISOString().replace(/[:.]/g, '-');
    backup = join(dir, `CLAUDE-${stamp}.md`);
    // 'wx': a backup is never written over.
    writeFileSync(backup, before, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  }

  // Written beside it and swapped in, so a crash can't leave half a file.
  const target = existsSync(path) ? realpathSync(path) : path;
  const tmp = `${target}.${process.pid}.tmp`;
  const mode = existsSync(target) ? statSync(target).mode & 0o777 : 0o644;
  writeFileSync(tmp, next, { encoding: 'utf8', mode });
  renameSync(tmp, target);
  if (block) syncCardsIntoClaudeMd(path);
  return { changed: true, backup };
}
