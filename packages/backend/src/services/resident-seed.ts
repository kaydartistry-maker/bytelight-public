// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * Residents named at setup (the wizard writes `identity.residents` in
 * bytelight.yaml) become companions rows on boot.
 *
 * Phase 1 retired the old fixed seed, so a fresh house starts empty. This is
 * how the companions the owner actually named move in: one row each, on the
 * house's own brain (local-brain.ts), in the order she listed them.
 *
 * INSERT OR IGNORE only. A row that already exists is never renamed, re-brained
 * or deleted from here, so editing the yaml later can add a resident but never
 * rewrites history. Removing someone is a deliberate act elsewhere, not a
 * side effect of a config line going missing.
 */
import type Database from 'better-sqlite3';

export interface ResidentEntry {
  id?: string;
  name: string;
}

/** A display name turned into a stable companion id: "River" → "river". */
export function residentIdFor(name: string): string {
  return String(name)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** Clean the yaml list: names trimmed, ids derived, blanks and repeats dropped. */
export function normalizeResidents(raw: unknown): Array<{ id: string; name: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ id: string; name: string }> = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const name = typeof item === 'string' ? item.trim()
      : item && typeof item === 'object' && typeof (item as ResidentEntry).name === 'string' ? (item as ResidentEntry).name.trim()
      : '';
    if (!name) continue;
    const given = item && typeof item === 'object' && typeof (item as ResidentEntry).id === 'string' ? (item as ResidentEntry).id!.trim() : '';
    const id = given || residentIdFor(name);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out;
}

/** Seat the configured residents as companions rows. Returns how many were new. */
export function seedResidentsFromConfig(db: Database.Database, raw: unknown, brain: string): number {
  const list = normalizeResidents(raw);
  if (!list.length || !brain) return 0;
  const insert = db.prepare(
    "INSERT OR IGNORE INTO companions (id, display_name, avatar, brain, model, sort_order, created_at) VALUES (?, ?, NULL, ?, NULL, ?, datetime('now'))",
  );
  let added = 0;
  db.transaction(() => {
    list.forEach((r, i) => { added += insert.run(r.id, r.name, brain, i).changes; });
  })();
  return added;
}

/** Ids that already mean something else in the house. */
const RESERVED_IDS = new Set(['user', 'owner', 'fallback', 'shared', 'all', 'human']);

/** The most companions a house seats, the same as the setup wizard's. */
export const MAX_COMPANIONS = 12;

export class MoveInError extends Error {}

/**
 * Move one companion in from the app: the same row the wizard's list makes, on
 * the house's own brain, last in the order. Returns the new id. Throws a
 * MoveInError with plain words when the name can't be used.
 */
export function moveInCompanion(
  db: Database.Database,
  input: { name: string; emoji?: string | null; color?: string | null },
  brain: string,
  taken: readonly string[] = [],
): string {
  const name = input.name.trim();
  if (!name) throw new MoveInError('They need a name to move in.');
  if (name.length > 80) throw new MoveInError('That name is longer than 80 characters.');
  return db.transaction(() => {
    const rows = db.prepare('SELECT id, display_name, sort_order FROM companions').all() as Array<{ id: string; display_name: string; sort_order: number | null }>;
    if (rows.length >= MAX_COMPANIONS) throw new MoveInError(`This house is full (${MAX_COMPANIONS} companions).`);
    const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
    if (rows.some((r) => same(r.display_name || r.id, name))) throw new MoveInError(`${name} already lives here.`);
    // A name with no Latin letters makes no id, and a renamed companion keeps
    // their old one, so the id gets a number when it is empty or in use.
    const used = new Set([...rows.map((r) => r.id), ...RESERVED_IDS, ...taken, brain]);
    const base = residentIdFor(name) || 'companion';
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    const last = rows.reduce((max, r) => Math.max(max, r.sort_order ?? 0), -1);
    db.prepare(
      "INSERT INTO companions (id, display_name, avatar, brain, model, sort_order, emoji, color, created_at) VALUES (?, ?, NULL, ?, NULL, ?, ?, ?, datetime('now'))",
    ).run(id, name, brain, last + 1, input.emoji?.trim() || null, input.color?.trim() || null);
    return id;
  })();
}
