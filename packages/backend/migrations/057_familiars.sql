-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 057: the Familiar House. One row per familiar, and the diary of what happened.
--
-- The card fields (species, role, temperament words, gifts, favorite offering,
-- habitat, threat level, household note) are the Bestiary card,
-- kept as the owner wrote them. `temperament` is the engine's numbers for the
-- same creature (services/familiar-chemistry.ts), and `chemistry` is its body
-- right now. Nothing here ever deletes a familiar for being left alone.
CREATE TABLE IF NOT EXISTS familiars (
  id TEXT PRIMARY KEY,
  name TEXT,
  aka TEXT,
  species TEXT,
  role TEXT,
  temperament_words TEXT,
  gifts TEXT NOT NULL DEFAULT '[]',
  favorite_offering TEXT,
  habitat TEXT,
  threat_level TEXT,
  household_note TEXT,
  hatched_from TEXT,
  temperament TEXT NOT NULL DEFAULT '{}',
  chemistry TEXT NOT NULL,
  arrived_at TEXT NOT NULL,
  ticked_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- The diary. actor: 'owner', a companion id, 'house', or another familiar's id.
-- kind: an action (feed, cuddle, play, talk, boop), 'care' for something the
-- house looked after, or 'arrived'. detail is a small JSON object.
CREATE TABLE IF NOT EXISTS familiar_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  familiar_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_familiar_events_familiar ON familiar_events(familiar_id, id);
