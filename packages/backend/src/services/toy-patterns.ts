// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Plays kept by name. The owner's page and the companions' tools share this one
// shelf and these rules: anyone may play any of them, a companion changes only
// their own, and the owner may change them all.
import { randomUUID } from 'node:crypto';
import { readPlay, TOY_PARTS, TOY_PLAY_LIMITS, type ToyPartName, type ToyPattern, type ToyPhase } from '@bytelight/shared';
import { getDb } from './db/init.js';

/** A companion's id, or null for the owner. */
export type PatternMaker = string | null;
type Saved = { ok: true; pattern: ToyPattern; isNew: boolean } | { ok: false; status: number; why: string };
type Done = { ok: true } | { ok: false; status: number; why: string };

/** Enough for years of evenings, and a shelf a companion can still read. */
const MOST = 200;

interface Row { id: string; name: string; phases: string; repeat: number; part: string | null; made_by: string | null; updated_at: string }
const toPattern = (r: Row): ToyPattern => ({ id: r.id, name: r.name, phases: JSON.parse(r.phases) as ToyPhase[], repeat: r.repeat, part: readPart(r.part) ?? null, madeBy: r.made_by, updatedAt: r.updated_at });
/** Undefined when there is no such part. Vibrating is what nearly every toy does first, so that is nothing special. */
const readPart = (value: unknown): ToyPartName | null | undefined => {
  if (value === undefined || value === null || value === '' || value === 'vibrate') return null;
  return TOY_PARTS.find((part) => part === value);
};
const no = (status: number, why: string) => ({ ok: false as const, status, why });

const readName = (value: unknown): string | null => {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return name && name.length <= TOY_PLAY_LIMITS.title ? name : null;
};
const NAME = `A pattern needs a name of ${TOY_PLAY_LIMITS.title} letters at most.`;
const THEIRS = "That one isn't yours to change. Save yours under another name.";
const mayChange = (by: PatternMaker, p: ToyPattern) => by === null || p.madeBy === by;

export const listPatterns = (): ToyPattern[] =>
  (getDb().prepare('SELECT * FROM toy_patterns ORDER BY updated_at DESC, name').all() as Row[]).map(toPattern);

export function findPattern(nameOrId: unknown): ToyPattern | null {
  const wanted = typeof nameOrId === 'string' ? nameOrId.replace(/\s+/g, ' ').trim() : '';
  if (!wanted) return null;
  const row = getDb().prepare('SELECT * FROM toy_patterns WHERE id = ? OR lower(name) = lower(?)').get(wanted, wanted) as Row | undefined;
  return row ? toPattern(row) : null;
}

export function savePattern(by: PatternMaker, from: { name?: unknown; phases?: unknown; repeat?: unknown; part?: unknown }): Saved {
  const name = readName(from.name);
  if (!name) return no(400, NAME);
  const read = readPlay({ phases: from.phases, repeat: from.repeat, title: name });
  if (!read.ok) return no(400, read.why);
  const { phases, repeat } = read.play;
  const part = readPart(from.part);
  if (part === undefined) return no(400, `part is one of ${TOY_PARTS.join(', ')}.`);
  const db = getDb();
  const now = new Date().toISOString();
  const there = findPattern(name);
  if (there) {
    if (!mayChange(by, there)) return no(403, THEIRS);
    db.prepare('UPDATE toy_patterns SET name = ?, phases = ?, repeat = ?, part = ?, updated_at = ? WHERE id = ?').run(name, JSON.stringify(phases), repeat, part, now, there.id);
    return { ok: true, isNew: false, pattern: findPattern(there.id)! };
  }
  if ((db.prepare('SELECT count(*) AS n FROM toy_patterns').get() as { n: number }).n >= MOST) return no(409, `The shelf is full at ${MOST}. Take one off first.`);
  const id = randomUUID();
  db.prepare('INSERT INTO toy_patterns (id, name, phases, repeat, part, made_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, name, JSON.stringify(phases), repeat, part, by, now, now);
  return { ok: true, isNew: true, pattern: findPattern(id)! };
}

export function renamePattern(by: PatternMaker, nameOrId: unknown, next: unknown): Saved {
  const there = findPattern(nameOrId);
  if (!there) return no(404, "There's no pattern by that name.");
  if (!mayChange(by, there)) return no(403, THEIRS);
  const name = readName(next);
  if (!name) return no(400, NAME);
  const taken = findPattern(name);
  if (taken && taken.id !== there.id) return no(409, 'Another pattern has that name.');
  getDb().prepare('UPDATE toy_patterns SET name = ? WHERE id = ?').run(name, there.id);
  return { ok: true, isNew: false, pattern: findPattern(there.id)! };
}

export function dropPattern(by: PatternMaker, nameOrId: unknown): Done {
  const there = findPattern(nameOrId);
  if (!there) return no(404, "There's no pattern by that name.");
  if (!mayChange(by, there)) return no(403, THEIRS);
  getDb().prepare('DELETE FROM toy_patterns WHERE id = ?').run(there.id);
  return { ok: true };
}
