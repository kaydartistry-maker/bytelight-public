-- Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
-- 061: keeper games in a familiar's room (services/db/familiar-games.ts).
-- One row per room per game ('tug' or 'dice'): the game as it stands, as JSON,
-- including the running score. Who the keepers are lives in config
-- ('familiars.keepers'); the owner is always one.
CREATE TABLE IF NOT EXISTS familiar_games (
  familiar_id TEXT NOT NULL,
  game TEXT NOT NULL,
  state TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (familiar_id, game)
);
