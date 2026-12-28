-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- The journal of a house with no brain connected (services/db/house-journal.ts).
CREATE TABLE IF NOT EXISTS house_journal (
  id TEXT PRIMARY KEY,
  companion_id TEXT NOT NULL,
  entry_type TEXT NOT NULL DEFAULT 'journal' CHECK (entry_type IN ('journal', 'dream')),
  content TEXT NOT NULL,
  dream_type TEXT,
  emerged_question TEXT,
  vividness INTEGER,
  anchored_at TEXT,
  last_recalled_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_house_journal_created ON house_journal(created_at);
