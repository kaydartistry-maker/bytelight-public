-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 058: a moving picture per familiar (a short silent loop of them at play).
-- The loop itself lives on disk under data/familiar-loops, because a video
-- has to be served in pieces; this row only says which file and what kind.
CREATE TABLE IF NOT EXISTS familiar_loops (
  familiar_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  filename TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
