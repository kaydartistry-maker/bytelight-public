-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 060: shiny things (services/db/familiar-shiny.ts).
--
-- One row per thing a familiar has: a word it overheard, something it found,
-- or something it was given. familiar_id is whose it is (or, once she keeps a
-- gift, who gave it to her).
--   kind:        overheard | found | given
--   from_actor:  who gave it ('owner', a companion id), for kind 'given'
--   offered_at:  left out for her; waiting for her to look
--   kept_at:     she kept it; it lives in her cabinet now
--   treasured:   1 for things it will never drop (gifts, and gifts she let it keep)
CREATE TABLE IF NOT EXISTS familiar_trinkets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  familiar_id TEXT NOT NULL,
  content TEXT NOT NULL,
  kind TEXT NOT NULL,
  from_actor TEXT,
  sparkle REAL NOT NULL DEFAULT 1,
  treasured INTEGER NOT NULL DEFAULT 0,
  found_at TEXT NOT NULL,
  offered_at TEXT,
  kept_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_familiar_trinkets_familiar ON familiar_trinkets(familiar_id, id);

-- When the house last looked in on each familiar's shiny business.
CREATE TABLE IF NOT EXISTS familiar_shiny_clock (
  familiar_id TEXT PRIMARY KEY,
  ticked_at TEXT NOT NULL,
  overheard_at TEXT
);
