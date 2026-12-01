-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 029: sticky notes for the phone's Notes app.
-- Numbered 029, not 028: 028 is held by the Scribe branch, still unmerged.
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#fef08a',
  timestamp TEXT NOT NULL,
  sender TEXT
);
