-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 064: Doubles & Dice (services/doubles.ts), in the Games room. A session is
-- three rounds with one companion, all of them, or a human friend; each round is her
-- real task on a timer, then a d20 roll. The bag keeps what she wins to keep:
-- saved-for-later tokens and loot-drop keepsakes.
CREATE TABLE IF NOT EXISTS doubles_sessions (
  id TEXT PRIMARY KEY,
  partner TEXT NOT NULL,
  friend TEXT,
  thread_id TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE TABLE IF NOT EXISTS doubles_rounds (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  round INTEGER NOT NULL,
  your_task TEXT NOT NULL,
  friend_task TEXT,
  minutes INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  status TEXT NOT NULL,
  faces TEXT,
  rewards TEXT,
  hunt TEXT,
  rolled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_doubles_rounds_session ON doubles_rounds(session_id, round);
CREATE TABLE IF NOT EXISTS doubles_bag (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  inscription TEXT,
  created_at TEXT NOT NULL,
  used_at TEXT
);
