-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 062: familiars with each other (services/db/familiar-social.ts).
--
-- One row per pair (a < b, so a pair is never stored twice): how they feel
-- about each other, from -1 (sworn rivals) to 1 (best friends), and an
-- optional note in the owner's words ("both claim the brass key").
CREATE TABLE IF NOT EXISTS familiar_bonds (
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  affinity REAL NOT NULL DEFAULT 0,
  note TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (a, b)
);

-- When the house last looked in on each familiar's social life.
CREATE TABLE IF NOT EXISTS familiar_social_clock (
  familiar_id TEXT PRIMARY KEY,
  ticked_at TEXT NOT NULL
);

-- A treasure two familiars both claim, which changes paws now and then, is
-- marked by familiar_trinkets.contested. That column is added in init.ts,
-- guarded, because SQLite has no ADD COLUMN IF NOT EXISTS.
