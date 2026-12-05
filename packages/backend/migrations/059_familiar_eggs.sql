-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 059: the Familiar House's eggs (services/db/familiar-eggs.ts).
--
-- An egg only ever gets warmer. Nothing here cools, fails or runs out: a
-- warm egg that is ready simply waits, as long as it takes, for her to open
-- it. Nothing records what is inside, either; that is dreamed at the hatch.
--   state: warming | ready | hatching | hatched
CREATE TABLE IF NOT EXISTS familiar_eggs (
  id TEXT PRIMARY KEY,
  look TEXT,
  giver TEXT,
  laid_by TEXT NOT NULL,
  warmth REAL NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'warming',
  hatched_familiar_id TEXT,
  hatch_note TEXT,
  ticked_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  hatched_at TEXT
);

-- Who warmed it, and when. actor: 'owner', a companion id, or a familiar's id.
-- kind: 'laid', 'warm', 'ready', 'hatched'.
CREATE TABLE IF NOT EXISTS familiar_egg_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  egg_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_familiar_egg_events_egg ON familiar_egg_events(egg_id, id);

-- The egg's picture, kept apart so listing the eggs stays light.
CREATE TABLE IF NOT EXISTS familiar_egg_pictures (
  egg_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  bytes BLOB NOT NULL,
  updated_at TEXT NOT NULL
);
