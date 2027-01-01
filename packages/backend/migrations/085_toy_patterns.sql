-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 085: plays kept by name, to be played again.
--
-- phases is the play itself as JSON (packages/shared/src/toy-play.ts), repeat how
-- many times through, 0 for on and on. made_by is a companion's id, or NULL for
-- the owner. Names are one whatever their case: saving under a taken name
-- changes the one that is there.
CREATE TABLE IF NOT EXISTS toy_patterns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phases TEXT NOT NULL,
  repeat INTEGER NOT NULL DEFAULT 0,
  made_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_toy_patterns_name ON toy_patterns(lower(name));
