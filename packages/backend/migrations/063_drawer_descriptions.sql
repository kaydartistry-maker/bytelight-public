-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 063: a written physical description for a reference drawer
-- (services/drawer-descriptions.ts). One per drawer, beside its photos, so a
-- person can be sent as words when an image engine can't take pictures.
CREATE TABLE IF NOT EXISTS studio_drawer_descriptions (
  slug TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
