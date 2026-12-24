// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
/**
 * An artifact's own saved space. A page in the sealed frame can't keep
 * anything, so it asks the phone, and the phone asks here, always for that one
 * artifact. Values are JSON text. Small on purpose: this is a page's memory
 * (a score, a checklist, which doors are open), not a file store.
 */
import { getDb } from './init.js';

export const ARTIFACT_KEY_MAX = 120;
export const ARTIFACT_VALUE_MAX = 100_000;
export const ARTIFACT_KEYS_MAX = 200;

export class ArtifactDataRefused extends Error {}

function exists(artifactId: string): boolean {
  return !!getDb().prepare('SELECT 1 FROM artifacts WHERE id = ?').get(artifactId);
}

function checkKey(key: unknown): string {
  if (typeof key !== 'string' || !key.trim()) throw new ArtifactDataRefused('A key is required.');
  if (key.length > ARTIFACT_KEY_MAX) throw new ArtifactDataRefused(`A key can be at most ${ARTIFACT_KEY_MAX} characters.`);
  return key;
}

/** Save one value (any JSON) under a key. */
export function saveArtifactValue(artifactId: string, key: unknown, value: unknown): void {
  const k = checkKey(key);
  if (!exists(artifactId)) throw new ArtifactDataRefused('No artifact with that id.');
  if (value === undefined) throw new ArtifactDataRefused('A value is required (use remove to clear one).');
  const text = JSON.stringify(value);
  if (text === undefined) throw new ArtifactDataRefused('That value cannot be saved.');
  if (text.length > ARTIFACT_VALUE_MAX) throw new ArtifactDataRefused(`A value can be at most ${ARTIFACT_VALUE_MAX} characters once saved.`);
  const db = getDb();
  const had = db.prepare('SELECT 1 FROM artifact_data WHERE artifact_id = ? AND key = ?').get(artifactId, k);
  if (!had) {
    const n = (db.prepare('SELECT count(*) AS n FROM artifact_data WHERE artifact_id = ?').get(artifactId) as { n: number }).n;
    if (n >= ARTIFACT_KEYS_MAX) throw new ArtifactDataRefused(`A page can keep at most ${ARTIFACT_KEYS_MAX} keys.`);
  }
  db.prepare(
    `INSERT INTO artifact_data (artifact_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(artifact_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(artifactId, k, text, new Date().toISOString());
}

/** The value under a key, or null when nothing was saved there. */
export function loadArtifactValue(artifactId: string, key: unknown): unknown {
  const k = checkKey(key);
  const row = getDb().prepare('SELECT value FROM artifact_data WHERE artifact_id = ? AND key = ?').get(artifactId, k) as { value: string } | undefined;
  if (!row) return null;
  try { return JSON.parse(row.value); } catch { return null; }
}

/** Every key this artifact saved, oldest first. */
export function listArtifactKeys(artifactId: string): string[] {
  return (getDb().prepare('SELECT key FROM artifact_data WHERE artifact_id = ? ORDER BY updated_at, key').all(artifactId) as Array<{ key: string }>).map((r) => r.key);
}

export function removeArtifactValue(artifactId: string, key: unknown): void {
  getDb().prepare('DELETE FROM artifact_data WHERE artifact_id = ? AND key = ?').run(artifactId, checkKey(key));
}

/** When an artifact is deleted, its saved space goes with it. */
export function forgetArtifactData(artifactId: string): void {
  getDb().prepare('DELETE FROM artifact_data WHERE artifact_id = ?').run(artifactId);
}
