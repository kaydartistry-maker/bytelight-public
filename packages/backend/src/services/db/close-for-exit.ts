// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
// Clean restarts (F23). On shutdown the house folds its write-ahead log back
// into bytelight.db and closes it, so a restart leaves one complete file and a
// copy of it taken right after is whole. pm2 must give the house longer than
// SHUTDOWN_SAFETY_MS before it kills it, or this never gets to run: the
// ecosystem template in scripts/setup.mjs sets kill_timeout above it.
import type Database from 'better-sqlite3';

/** How long the house waits for a clean shutdown before it forces its exit. */
export const SHUTDOWN_SAFETY_MS = 8000;

/** Checkpoint the WAL into the main file and close. Never throws; safe to call twice. */
export function closeDbForExit(db: Database.Database): void {
  try {
    if (!db.open) return;
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch { /* best-effort: closing still keeps every committed write */ }
  try {
    if (db.open) db.close();
  } catch { /* best-effort */ }
}
