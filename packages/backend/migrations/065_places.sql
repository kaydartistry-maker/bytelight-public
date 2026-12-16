-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 065: places — the places she saves, an optional trigger on each, and the
-- arrivals and departures she confirmed (services/db/places.ts).
--
-- On the phone this is Portals. The module itself uses no feature name.
--
-- Privacy: her phone works out where she is and never
-- sends it. The house keeps each saved place's centre (so a new phone doesn't
-- lose them) and only the events she confirmed: which place, arrive or leave,
-- and when. No position of hers, no trail. Deleting a place deletes its
-- triggers and events with it.
--
-- New tables only; nothing existing changes. CREATE IF NOT EXISTS, safe on
-- every boot. Rollback: back up the data folder first, then drop place_events,
-- place_triggers and saved_places (in that order).

CREATE TABLE IF NOT EXISTS saved_places (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'place' CHECK (kind IN ('place', 'home')),
  lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m INTEGER NOT NULL DEFAULT 150 CHECK (radius_m BETWEEN 50 AND 2000),
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS place_triggers (
  id TEXT PRIMARY KEY,
  place_id TEXT NOT NULL REFERENCES saved_places(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('arrive', 'leave', 'visit', 'date')),
  visit_n INTEGER CHECK (visit_n IS NULL OR visit_n >= 1),   -- kind 'visit': on this visit
  on_date TEXT,                                               -- kind 'date': YYYY-MM-DD, the first visit on or after it
  message TEXT NOT NULL,
  fired_at TEXT,                                              -- 'visit' and 'date' happen once
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_place_triggers_place ON place_triggers(place_id);

CREATE TABLE IF NOT EXISTS place_events (
  id TEXT PRIMARY KEY,
  place_id TEXT NOT NULL REFERENCES saved_places(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('arrive', 'leave')),
  at TEXT NOT NULL,
  client_key TEXT UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_place_events_place ON place_events(place_id, at);
