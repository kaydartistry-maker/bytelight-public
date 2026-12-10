// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// A written physical description beside a reference drawer's photos
// (migration 063). Photos stay the default for every picture; in Studio she
// can tap "words" on a person she has cast, and that person is sent as their
// description instead of their photos. Handy for an image engine that can't
// take pictures.
import { getDb } from './db.js';
import { ImageGenError, listDrawers } from './image-gen.js';

export const MAX_DESCRIPTION = 1200;

export function getDrawerDescription(slug: string): string {
  const row = getDb().prepare('SELECT description FROM studio_drawer_descriptions WHERE slug = ?').get(slug) as { description: string } | undefined;
  return row?.description ?? '';
}

/** Every saved description, by drawer slug. */
export function listDrawerDescriptions(): Map<string, string> {
  const rows = getDb().prepare('SELECT slug, description FROM studio_drawer_descriptions').all() as Array<{ slug: string; description: string }>;
  return new Map(rows.map((r) => [r.slug, r.description]));
}

/** Save (or, when blank, clear) a drawer's description. Returns what is saved. */
export function saveDrawerDescription(slug: string, input: unknown): string {
  if (!listDrawers().some((d) => d.slug === slug)) throw new ImageGenError('Drawer not found.');
  if (typeof input !== 'string' || input.length > MAX_DESCRIPTION) throw new ImageGenError(`Enter a description of up to ${MAX_DESCRIPTION.toLocaleString('en-US')} characters.`);
  const description = input.trim();
  if (!description) {
    deleteDrawerDescription(slug);
    return '';
  }
  getDb().prepare(
    `INSERT INTO studio_drawer_descriptions (slug, description, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET description = excluded.description, updated_at = excluded.updated_at`,
  ).run(slug, description, new Date().toISOString());
  return description;
}

export function deleteDrawerDescription(slug: string): void {
  getDb().prepare('DELETE FROM studio_drawer_descriptions WHERE slug = ?').run(slug);
}

/**
 * Send some of the cast as words. Each slug in `wordSlugs` must be a person
 * she cast (in `subjects`) with a saved description; those people are taken
 * out of the photo list and their descriptions go under the scene. Nobody is
 * sent both ways. With no word picks, nothing changes.
 */
export function applyWordSubjects(scene: string, subjects: string[] | undefined, wordSlugs: unknown): { scene: string; subjects: string[] | undefined } {
  if (wordSlugs === undefined || wordSlugs === null) return { scene, subjects };
  if (!Array.isArray(wordSlugs) || wordSlugs.some((s) => typeof s !== 'string')) throw new ImageGenError('Word picks must be a list of drawer names.');
  const words = [...new Set(wordSlugs as string[])];
  if (!words.length) return { scene, subjects };
  const cast = subjects ?? [];
  const labels = new Map(listDrawers().map((d) => [d.slug, d.label]));
  const lines = words.map((slug) => {
    if (!cast.includes(slug)) throw new ImageGenError('Only someone cast as a person can be sent as words.');
    const label = labels.get(slug);
    if (!label) throw new ImageGenError('A drawer picked for words no longer exists.');
    const description = getDrawerDescription(slug);
    if (!description) throw new ImageGenError(`Save a description for ${label} first.`);
    return `${label}: ${description}`;
  });
  const photos = cast.filter((s) => !words.includes(s));
  return {
    scene: `${scene.trim()}\n\nWritten subject references (appearance):\n${lines.join('\n\n')}`,
    subjects: photos.length ? photos : undefined,
  };
}
